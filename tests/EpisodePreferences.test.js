import test from 'node:test';
import assert from 'node:assert/strict';
import { createCatalog } from '../src/settings/index.js';
import { checkFollowedSeries } from '../src/services/EpisodeChecks.js';
import EpisodeNotificationsService from '../src/services/EpisodeNotificationsService.js';
import { advanceAccountEpoch } from '../src/services/AccountScope.js';

test('the owner can opt into daily-on-use or manual episode checks', () => {
    const definition = createCatalog().definitions.find(item => item.id === 'notifications.check');
    assert.equal(definition?.owner, 'account');
    assert.equal(definition.defaultValue, 'startup');
    assert.deepEqual(definition.allowed, ['startup', 'daily', 'manual']);
});

test('subscription removal is reviewed and an old check cannot revive a removed and re-added subscription', t => {
    const notifications = EpisodeNotificationsService;
    t.mock.method(notifications, '_load', () => state);
    t.mock.method(notifications, '_save', next => { state = next; return true; });
    t.mock.method(notifications, '_dispatch', () => {});
    let state = { enabled: true, subscriptions: {}, results: [] };
    notifications.subscribe({ id: 7, name: 'Synthetic' }, ['1']);
    const reviewed = notifications.reviewRemoval('7');
    const capture = notifications.captureCheck();
    assert.equal(notifications.removeReviewed(reviewed).ok, true);
    notifications.subscribe({ id: 7, name: 'Synthetic' }, ['1']);
    assert.equal(capture.current(), false);
    assert.equal(notifications.removeReviewed(reviewed).ok, false);
    assert.equal(notifications.isSubscribed(7), true);
});

test('scheduler coalesces manual and daily opportunities and skips hidden or replaced sessions', async () => {
    const { EpisodeCheckScheduler } = await import('../src/tasks/EpisodeCheckScheduler.js');
    let visible = true;
    let started = 0;
    let finish;
    let now = 86_400_000;
    let last = 0;
    const scheduler = new EpisodeCheckScheduler({
        visible: () => visible,
        clock: () => now,
        settings: () => ({ enabled: true, check: 'daily', lastSuccess: last }),
        run: async ({ current }) => {
            started++;
            await new Promise(resolve => { finish = resolve; });
            if (current()) last = now;
            return current() ? 'complete' : 'cancelled';
        },
    });
    scheduler.start({});
    const pending = scheduler.opportunity();
    assert.equal(scheduler.checkNow(), pending);
    assert.equal(started, 1);
    visible = false;
    scheduler.hide();
    finish();
    assert.equal(await pending, 'cancelled');
    assert.equal(last, 0);
    assert.equal(await scheduler.checkNow(), 'unavailable');
    visible = true;
    const next = scheduler.opportunity();
    advanceAccountEpoch();
    finish();
    assert.equal(await next, 'cancelled');
    assert.equal(last, 0);
});

test('failed individual checks retain prior results and daily time advances after a complete check', async t => {
    const { fixture } = await import('./helpers/SettingsDom.js');
    const { AccountScope, configureAccountScope } = await import('../src/services/AccountScope.js');
    const { accountDataKey } = await import('../src/services/AccountMigration.js');
    const { default: auth } = await import('../src/api/XtreamAuth.js');
    const { default: client } = await import('../src/api/XtreamClient.js');
    fixture(t);
    const binding = { ownerId: 'episodes-fixture', sourceId: 'episode-source', styleId: 'episode-style', generation: 1 };
    const records = new Map();
    const scope = new AccountScope({ storage: {
        getItem: key => records.get(key) ?? null, setItem: (key, value) => records.set(key, value),
    } });
    scope.bind(binding, () => true);
    scope.attachBridge({ reader: { getSnapshot: () => ({ ready: true, saved: { 'privacy.record': 'save-neither' } }) }, dispose() {} });
    configureAccountScope(scope);
    t.after(() => configureAccountScope(null));
    t.mock.method(auth, 'isAuthenticated', () => true);
    const notifications = EpisodeNotificationsService;
    notifications.subscribe({ id: 5, name: 'First' }, ['1']);
    notifications.subscribe({ id: 6, name: 'Second' }, ['1']);
    const earlier = { seriesId: '6', seriesName: 'Second', episodeId: '4', season: '1',
        episodeIdx: 1, episodeNum: 2, containerExtension: 'mp4' };
    assert.equal(notifications.setCheckResults([earlier], () => true, 8), true);
    const { default: series } = await import('../src/api/SeriesService.js');
    t.mock.method(series, 'getEpisodeAccess', async () => new Map([['5', {}], ['6', {}]]));
    const execute = t.mock.method(client, 'execute', async ({ params }) => params.series_id === '6' ?
        { failure: true } : { episodes: { 1: [{ id: 1 }, { id: 2 }] } });
    assert.equal(await checkFollowedSeries({ clock: () => 9 }), 'partial');
    assert.deepEqual(notifications.getNewEpisodes().map(result => result.episodeId), ['2', '4']);
    assert.equal(notifications.lastSuccess(), 8);
    execute.mock.mockImplementation(async () => ({ episodes: { 1: [{ id: 1 }, { id: 3 }] } }));
    assert.equal(await checkFollowedSeries({ clock: () => 10 }), 'complete');
    assert.equal(JSON.parse(records.get(accountDataKey(binding.ownerId))).collections.notifications.lastSuccess, 10);
    assert.deepEqual(notifications.getNewEpisodes().map(result => result.episodeId), ['3', '3']);
});

test('daily-on-use offers the first foreground check at the inclusive 24-hour boundary', async () => {
    const { EpisodeCheckScheduler } = await import('../src/tasks/EpisodeCheckScheduler.js');
    let now = 200 + 86_400_000 - 1;
    let checks = 0;
    const scheduler = new EpisodeCheckScheduler({
        visible: () => true,
        clock: () => now,
        settings: () => ({ enabled: true, check: 'daily', lastSuccess: 200 }),
        run: async () => { checks++; return 'complete'; },
    });
    scheduler.start({});
    assert.equal(await scheduler.opportunity(), 'not-due');
    now++;
    assert.equal(await scheduler.opportunity(), 'complete');
    assert.equal(checks, 1);
});

test('Arabic Settings preserves a migrated Off value and confirms removal without clearing progress', async t => {
    const { fixture } = await import('./helpers/SettingsDom.js');
    const { AccountScope, configureAccountScope } = await import('../src/services/AccountScope.js');
    const { accountDataKey, initialEpisodeChecks } = await import('../src/services/AccountMigration.js');
    const { createSettingsBridge } = await import('../src/integrations/settings/SettingsBridge.js');
    const { default: nav } = await import('../src/utils/WebOSBackHandler.js');
    const { default: SettingsPage } = await import('../src/pages/settings/SettingsPage.js');
    let page;
    const { app, doc, pop, key } = fixture(t, { beforeCleanup: () => page?.destroy() });
    const binding = { ownerId: 'episodes-settings-fixture', sourceId: 'episode-settings-source',
        styleId: 'episode-settings-style', generation: 1 };
    const records = new Map();
    const storage = { getItem: k => records.get(k) ?? null, setItem: (k, value) => records.set(k, value) };
    const scope = new AccountScope({ storage });
    const keyForData = accountDataKey(binding.ownerId);
    const progress = { 'episode:7:1:1': { currentTime: 20, duration: 90, updatedAt: 100, percentage: 22 } };
    const subscription = { seriesId: '7', seriesName: 'Synthetic', baselineEpisodeIds: ['1'] };
    storage.setItem(keyForData, JSON.stringify({ version: 1, ownerId: binding.ownerId, sourceId: binding.sourceId, revision: 1,
        collections: { notifications: { enabled: false, subscriptions: { 7: subscription }, results: [] }, progress } }));
    const bridge = createSettingsBridge({
        session: binding, isCurrent: () => scope.isCurrent(binding), storage,
        notificationDefault: initialEpisodeChecks(storage, binding),
        capabilities: { 'locale.language': true, 'guide.zone': true, 'notifications.enabled': true, 'notifications.check': true },
    });
    scope.bind(binding, () => true);
    scope.attachBridge(bridge);
    configureAccountScope(scope);
    t.after(() => configureAccountScope(null));
    await bridge.initialize();
    await bridge.writer.commit({ scope: 'account', expectedRevision: 0, values: { 'locale.language': 'ar' } });
    doc.documentElement.lang = 'ar';
    const checkNow = t.mock.fn(async () => 'empty');
    page = new SettingsPage({ ...bridge, guideContext: { checkNow, providerZone: () => undefined, catchup: () => null } });
    nav.pushPageState('settings');
    await page.mount(app);
    page.sectionButtons.find(button => button.textContent === 'التحقق من الحلقات').click();
    const row = label => page.rowButtons.find(button => button.children[0].children[0].textContent === label);
    const toggle = row('التحقق من الحلقات الجديدة');
    assert.equal(toggle.getAttribute('aria-pressed'), 'false');
    toggle.click();
    const settle = () => new Promise(resolve => setImmediate(resolve));
    await settle();
    assert.equal(bridge.reader.getSnapshot().saved['notifications.enabled'], true);
    assert.equal(EpisodeNotificationsService.getSubscriptions().length, 1);
    row('التحقق الآن').click();
    await settle();
    assert.equal(checkNow.mock.callCount(), 1);
    assert.match(page.status.textContent, /لا تتابع/);

    const manage = row('إدارة المسلسلات المتابَعة');
    manage.focus();
    manage.click();
    await settle();
    const selectAll = async () => {
        page.picker.choices.find(choice => choice.value === 'all').button.click();
        await settle();
        pop();
        await settle();
        assert.equal(doc.activeElement, page.picker.cancel);
        assert.match(page.picker.detail.textContent, /١/);
    };
    await selectAll();
    key('Enter');
    pop();
    assert.equal(EpisodeNotificationsService.isSubscribed(7), true);

    row('إدارة المسلسلات المتابَعة').click();
    await settle();
    await selectAll();
    page.picker.keep.click();
    await settle();
    pop();
    assert.equal(EpisodeNotificationsService.isSubscribed(7), false);
    assert.deepEqual(JSON.parse(records.get(keyForData)).collections.progress, progress);
});

test('an interrupted authenticated startup resumes on the first foreground opportunity', async () => {
    const { EpisodeCheckScheduler } = await import('../src/tasks/EpisodeCheckScheduler.js');
    let visible = true;
    let release;
    let checks = 0;
    const scheduler = new EpisodeCheckScheduler({
        visible: () => visible,
        settings: () => ({ enabled: true, check: 'startup' }),
        run: async ({ current }) => {
            checks++;
            if (checks === 1) await new Promise(resolve => { release = resolve; });
            return current() ? 'complete' : 'cancelled';
        },
    });
    scheduler.start({});
    const pending = scheduler.opportunity();
    visible = false;
    scheduler.hide();
    release();
    assert.equal(await pending, 'cancelled');
    visible = true;
    assert.equal(await scheduler.opportunity(), 'complete');
    assert.equal(await scheduler.opportunity(), 'not-due');
    assert.equal(checks, 2);
});

test('an invalid provider season or container preserves the previous result and timestamp', async t => {
    const { fixture } = await import('./helpers/SettingsDom.js');
    const { default: auth } = await import('../src/api/XtreamAuth.js');
    const { default: client } = await import('../src/api/XtreamClient.js');
    fixture(t);
    const notifications = EpisodeNotificationsService;
    t.mock.method(auth, 'isAuthenticated', () => true);
    t.mock.method(notifications, 'isEnabled', () => true);
    t.mock.method(notifications, 'getSubscriptions', () => [{ seriesId: '3', baselineEpisodeIds: [] }]);
    t.mock.method(notifications, 'getNewEpisodes', () => [{ seriesId: '3', episodeId: '4' }]);
    const publish = t.mock.method(notifications, 'setCheckResults', () => true);
    const { default: series } = await import('../src/api/SeriesService.js');
    t.mock.method(series, 'getEpisodeAccess', async () => new Map([['3', {}]]));
    let episodes = { invalid: [{ id: 6 }] };
    t.mock.method(client, 'execute', async () => ({ episodes }));
    assert.equal(await checkFollowedSeries({ clock: () => 5 }), 'failed');
    episodes = { 1: [{ id: 6, container_extension: '.invalid/ext' }] };
    assert.equal(await checkFollowedSeries({ clock: () => 6 }), 'failed');
    assert.equal(publish.mock.callCount(), 0);
});

test('access uses the fresh category and series documents and rejects missing or malformed locks', async t => {
    const { default: service } = await import('../src/api/SeriesService.js');
    const { default: client } = await import('../src/api/XtreamClient.js');
    service.clearCache();
    t.after(() => service.clearCache());
    const series = [{ series_id: '3', category_id: '1' }, { series_id: '4', category_id: '2', locked: 'unknown' }];
    let groups = [{ category_id: '1' }, { category_id: '2' }];
    t.mock.method(client, 'execute', async endpoint => endpoint.action === 'get_series_categories' ? groups : series);
    await service.getCategories();
    assert.deepEqual([...await service.getEpisodeAccess({ current: () => true })], [['3', series[0]]]);
    groups = [{ category_id: '1', locked: 1 }, { category_id: '2' }];
    assert.equal((await service.getEpisodeAccess({ current: () => true })).size, 0);
    groups = { denied: true };
    await assert.rejects(service.getEpisodeAccess({ current: () => true }), /Invalid/);
});

test('episode publishing excludes a series locked during lookup and skips already denied series', async t => {
    const { fixture } = await import('./helpers/SettingsDom.js');
    const { default: auth } = await import('../src/api/XtreamAuth.js');
    const { default: client } = await import('../src/api/XtreamClient.js');
    fixture(t);
    const service = EpisodeNotificationsService;
    t.mock.method(auth, 'isAuthenticated', () => true);
    t.mock.method(service, 'isEnabled', () => true);
    t.mock.method(service, 'getSubscriptions', () => ['3', '4', '5'].map(seriesId => ({ seriesId, baselineEpisodeIds: [] })));
    t.mock.method(service, 'getNewEpisodes', () => []);
    const published = t.mock.method(service, 'setCheckResults', () => true);
    const visited = [];
    let changed = false;
    t.mock.method(client, 'execute', async endpoint => {
        if (endpoint.action === 'get_series_categories') {
            return [{ category_id: '1' }, { category_id: '2', locked: changed }, { category_id: '3', locked: true }];
        }
        if (endpoint.action === 'get_series') return [
            { series_id: '3', category_id: '1' }, { series_id: '4', category_id: '2' }, { series_id: '5', category_id: '3' },
        ];
        visited.push(endpoint.params.series_id);
        changed = true;
        return { episodes: { 1: [{ id: 6 }] } };
    });
    await checkFollowedSeries();
    assert.deepEqual(visited.sort(), ['3', '4']);
    assert.deepEqual(published.mock.calls[0].arguments[0].map(result => result.seriesId), ['3']);
});

test('cancelling a shared reader releases it while browsing continues and a later admission checks fresh locks', async t => {
    const { default: client } = await import('../src/api/XtreamClient.js');
    const { default: series } = await import('../src/api/SeriesService.js');
    series.clearCache();
    t.after(() => series.clearCache());
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    let locked = false;
    t.mock.method(client, 'execute', async ({ action }) => {
        if (action === 'get_series_categories') return [{ category_id: 1 }];
        const item = { series_id: 3, category_id: 1, locked };
        if (!locked) await pending;
        return [item];
    });
    const controller = new AbortController();
    const current = () => true;
    const browse = series.getSeries();
    const initial = series.getEpisodeAccess({ current, signal: controller.signal, sharePending: true });
    controller.abort();
    locked = true;
    const resumed = await series.getEpisodeAccess({ current });
    assert.equal(resumed.size, 0);
    const cancelled = await Promise.race([initial, new Promise(resolve => setImmediate(() => resolve(null)))]);
    release();
    assert.equal((await browse)[0].locked, false);
    assert.deepEqual(cancelled, new Map());
});

test('the final check ignores a browse transfer started before the episode lookup finished', async t => {
    const { default: auth } = await import('../src/api/XtreamAuth.js');
    const { default: client } = await import('../src/api/XtreamClient.js');
    const { default: series } = await import('../src/api/SeriesService.js');
    series.clearCache();
    t.after(() => series.clearCache());
    t.mock.method(auth, 'isAuthenticated', () => true);
    t.mock.method(EpisodeNotificationsService, 'isEnabled', () => true);
    t.mock.method(EpisodeNotificationsService, 'getSubscriptions', () => [{ seriesId: '3', baselineEpisodeIds: [] }]);
    t.mock.method(EpisodeNotificationsService, 'getNewEpisodes', () => []);
    const publish = t.mock.method(EpisodeNotificationsService, 'setCheckResults', () => true);
    let locked = false;
    let browse;
    t.mock.method(client, 'execute', async ({ action }) => {
        if (action === 'get_series_categories') return [{ category_id: '1' }];
        if (action === 'get_series') {
            const snapshot = [{ series_id: '3', category_id: '1', locked }];
            await new Promise(resolve => setImmediate(resolve));
            return snapshot;
        }
        browse = series.getSeries();
        locked = true;
        return { episodes: { 1: [{ id: 1 }] } };
    });
    const status = await checkFollowedSeries();
    assert.equal((await browse)[0].locked, false);
    assert.equal(status, 'empty');
    assert.equal(publish.mock.callCount(), 0);
});

test('Home revalidates old notification cards and Details does not open a newly locked series', async t => {
    const { register } = await import('node:module');
    const { fixture } = await import('./helpers/SettingsDom.js');
    const { default: auth } = await import('../src/api/XtreamAuth.js');
    const { default: MediaDetailsPage } = await import('../src/pages/details/MediaDetailsPage.js');
    const { default: HomePage } = await import('../src/pages/home/home.js');
    const { default: SeriesService } = await import('../src/api/SeriesService.js');
    const { default: RecentCard } = await import('../src/components/RecentCard/RecentCard.js');
    register(new URL('./helpers/AppAssetsLoader.js', import.meta.url));
    const { App } = await import('../src/main.js');
    const { element, app } = fixture(t);
    const result = { seriesId: '3', seriesName: 'Synthetic', season: '1', episodeNum: 2, episodeId: '2' };
    t.mock.method(EpisodeNotificationsService, 'isEnabled', () => true);
    t.mock.method(EpisodeNotificationsService, 'isSubscribed', () => true);
    t.mock.method(EpisodeNotificationsService, 'getNewEpisodes', () => [result]);
    t.mock.method(RecentCard, 'create', () => element());
    t.mock.method(auth, 'isAuthenticated', () => true);
    t.mock.method(auth, 'getSession', () => session);
    const session = {};
    const access = t.mock.method(SeriesService, 'getEpisodeAccess', async () => new Map([['3', { series_id: '3', name: 'Synthetic' }]]));
    const home = new HomePage();
    home._container = app;
    home._els = { newEpisodesSection: element(), newEpisodesList: element() };
    home._buildFocusGrid();
    await home._renderNewEpisodes();
    assert.deepEqual(home._newEpisodeItems, [{ ...result, thumbnail: '' }]);

    access.mock.mockImplementation(async () => new Map());
    const nav = new App();
    nav._container = app;
    nav._currentPage = home;
    const mount = t.mock.method(MediaDetailsPage.prototype, 'mount', async () => {});
    await nav._showDetails({ notificationSeriesId: '3', type: 'series' });
    assert.equal(mount.mock.callCount(), 0);
    await home._renderNewEpisodes();
    assert.equal(home._newEpisodeItems.length, 0);
    assert.equal(home._els.newEpisodesSection.style.display, 'none');
});

test('an already verified Home notification checks categories without repeating the full list', async t => {
    const { register } = await import('node:module');
    register(new URL('./helpers/AppAssetsLoader.js', import.meta.url));
    const { fixture } = await import('./helpers/SettingsDom.js');
    const { default: auth } = await import('../src/api/XtreamAuth.js');
    const { default: client } = await import('../src/api/XtreamClient.js');
    const { default: HomePage } = await import('../src/pages/home/home.js');
    const { default: MediaDetailsPage } = await import('../src/pages/details/MediaDetailsPage.js');
    const { App } = await import('../src/main.js');
    const { element, app } = fixture(t);
    const session = {};
    t.mock.method(auth, 'isAuthenticated', () => true);
    t.mock.method(auth, 'getSession', () => session);
    t.mock.method(EpisodeNotificationsService, 'isEnabled', () => true);
    t.mock.method(EpisodeNotificationsService, 'isSubscribed', () => true);
    t.mock.method(EpisodeNotificationsService, 'getNewEpisodes', () => [
        { seriesId: '3', episodeId: '5', season: '1' },
    ]);
    const requests = t.mock.method(client, 'execute', async endpoint => {
        await Promise.resolve();
        if (endpoint.action === 'get_series_categories') return [{ category_id: '2' }];
        assert.equal(endpoint.action, 'get_series');
        return [{ series_id: '3', category_id: '2', name: 'Verified title' }];
    });
    const home = new HomePage();
    home._container = app;
    home._els = { newEpisodesSection: element(), newEpisodesList: element() };
    home._buildFocusGrid();
    await home._renderNewEpisodes();

    const nav = new App();
    nav._container = app;
    nav._currentPage = home;
    const details = t.mock.method(MediaDetailsPage.prototype, 'mount', async () => {});
    await nav._showDetails({ notificationSeriesId: '3', type: 'series' });
    assert.equal(details.mock.callCount(), 1);
    assert.equal(details.mock.calls[0].arguments[1].item.name, 'Verified title');
    assert.deepEqual(requests.mock.calls.map(call => call.arguments[0].action), [
        'get_series_categories', 'get_series', 'get_series_categories',
    ]);
});

test('repeated notification activation shares the pending read and moving focus cancels it', async t => {
    const { register } = await import('node:module');
    register(new URL('./helpers/AppAssetsLoader.js', import.meta.url));
    const { fixture } = await import('./helpers/SettingsDom.js');
    const { default: auth } = await import('../src/api/XtreamAuth.js');
    const { default: HomePage } = await import('../src/pages/home/home.js');
    const { default: MediaDetailsPage } = await import('../src/pages/details/MediaDetailsPage.js');
    const { default: SeriesService } = await import('../src/api/SeriesService.js');
    const { App } = await import('../src/main.js');
    const { element, app } = fixture(t);
    const session = {};
    const mount = t.mock.method(MediaDetailsPage.prototype, 'mount', async () => {});
    t.mock.method(auth, 'isAuthenticated', () => true);
    t.mock.method(auth, 'getSession', () => session);
    t.mock.method(EpisodeNotificationsService, 'isEnabled', () => true);
    t.mock.method(EpisodeNotificationsService, 'isSubscribed', () => true);
    t.mock.method(EpisodeNotificationsService, 'getNewEpisodes', () => [{ seriesId: '3' }, { seriesId: '4' }]);
    const requests = [];
    t.mock.method(SeriesService, 'getEpisodeAccess', options => new Promise(resolve => requests.push({ options, resolve })));

    const home = new HomePage();
    const previous = Object.assign(element('button'), { dataset: { newSeriesId: '3' } });
    const next = Object.assign(element('button'), { dataset: { newSeriesId: '4' } });
    const status = element('span');
    home._container = app;
    home._els = { episodeOpeningStatus: status };
    home._buildFocusGrid();
    home._rows[3] = [previous, next];
    home._setFocus(3, 0);
    const nav = new App();
    nav._container = app;
    nav._currentPage = home;

    const first = nav._showDetails({ notificationSeriesId: '3', type: 'series' });
    const repeat = nav._showDetails({ notificationSeriesId: '3', type: 'series' });
    assert.equal(requests.length, 1);
    assert.ok(status.textContent);
    assert.equal(requests[0].options.signal.aborted, false);
    home._setFocus(3, 1);
    assert.equal(status.textContent, '');
    assert.equal(requests[0].options.signal.aborted, true);
    const second = nav._showDetails({ notificationSeriesId: '4', type: 'series' });
    assert.equal(requests.length, 2);
    requests[0].resolve(new Map([['3', { series_id: '3' }]]));
    await Promise.all([first, repeat]);
    assert.equal(mount.mock.callCount(), 0);
    assert.ok(status.textContent);
    home._onKeyDown({ key: 'Escape' });
    assert.equal(status.textContent, '');
    assert.equal(requests[1].options.signal.aborted, true);
    const retry = nav._showDetails({ notificationSeriesId: '4', type: 'series' });
    assert.equal(requests.length, 3);
    requests[1].resolve(new Map([['4', { series_id: '4' }]]));
    await second;
    assert.equal(mount.mock.callCount(), 0);
    assert.ok(status.textContent);
    requests[2].resolve(new Map([['4', { series_id: '4' }]]));
    await retry;
    assert.equal(status.textContent, '');
    assert.equal(mount.mock.callCount(), 1);
    assert.equal(mount.mock.calls[0].arguments[1].item.series_id, '4');
});

test('Home counts and saved cards use one fresh catalogue while a check requests only followed series info', async t => {
    const { fixture } = await import('./helpers/SettingsDom.js');
    const { default: auth } = await import('../src/api/XtreamAuth.js');
    const { default: client } = await import('../src/api/XtreamClient.js');
    const { default: HomePage } = await import('../src/pages/home/home.js');
    const { default: RecentCard } = await import('../src/components/RecentCard/RecentCard.js');
    let page;
    const { app, element, doc } = fixture(t, { beforeCleanup: () => page?.destroy() });
    const { default: seriesService } = await import('../src/api/SeriesService.js');
    seriesService.clearCache();
    t.after(() => seriesService.clearCache());
    const notifications = EpisodeNotificationsService;
    const first = { id: 1 };
    const second = { id: 2, episode_num: 2 };
    let next = second;
    let state = { enabled: true, subscriptions: {}, results: [] };
    t.mock.method(notifications, '_load', () => state);
    t.mock.method(notifications, '_save', value => { state = value; return true; });
    t.mock.method(auth, 'isAuthenticated', () => true);
    t.mock.method(RecentCard, 'create', () => element());
    const categories = [{ category_id: '1' }];
    const series = [
        { series_id: '3', category_id: '1', name: 'Black Clover' },
        { series_id: '4', category_id: '1', name: 'Not followed' },
    ];
    const requests = [];
    const events = [];
    doc.addEventListener('episodes:new', event => events.push(event.detail));
    t.mock.method(client, 'execute', async ({ action, params }) => {
        if (!action.startsWith('get_series')) return [];
        requests.push([action, params.series_id]);
        if (action === 'get_series_categories') return categories;
        if (action === 'get_series') return series;
        return { episodes: { 1: [first, next] } };
    });
    notifications.subscribe({ id: 3, name: 'Black Clover' }, [1]);
    notifications.setCheckResults([{
        seriesId: '3', seriesName: 'Black Clover', thumbnail: '', season: '1',
        episodeId: '2', episodeNum: 2, episodeIdx: 1, episodeTitle: '', containerExtension: 'mp4',
    }]);
    page = new HomePage({ browse: {} });
    t.mock.method(page, '_startClock', () => {});
    t.mock.method(page, '_loadRecentItems', () => {});
    await page.mount(app, {});
    await new Promise(resolve => setImmediate(resolve));
    const catalogue = [['get_series_categories', undefined], ['get_series', undefined]];
    assert.deepEqual(requests, catalogue);
    assert.equal(page._els.seriesCount.textContent, '2 series');
    const section = page._els.newEpisodesSection;
    const card = page._newEpisodeCards[0];
    assert.equal(section.style.display, 'flex');
    const displays = [];
    Object.defineProperty(section.style, 'display', {
        set: value => displays.push(value), get: () => displays.at(-1) ?? 'flex',
    });

    assert.equal(await checkFollowedSeries(), 'complete');
    assert.equal(section.style.display, 'flex');
    assert.equal(page._newEpisodeCards[0], card);
    assert.deepEqual(requests, [...catalogue, ...catalogue, ['get_series_info', '3'], ...catalogue]);

    next = { id: 3, episode_num: 3 };
    requests.length = 0;
    assert.equal(await checkFollowedSeries(), 'complete');
    assert.equal(section.style.display, 'flex');
    assert.equal(page._newEpisodeItems[0].episodeId, '3');
    assert.deepEqual(requests, [...catalogue, ['get_series_info', '3'], ...catalogue]);
    assert.ok(!displays.includes('none'));
    assert.ok(events.every(detail => detail == null));
    series[0].locked = true;
    assert.equal(await checkFollowedSeries(), 'empty');
    assert.equal(section.style.display, 'none');
    assert.equal(page._rows[3].length, 0);
    series[0].locked = false;
    await page._renderNewEpisodes();
    assert.equal(section.style.display, 'flex');
    assert.equal(notifications.unsubscribe('3'), true);
    assert.equal(section.style.display, 'none');
});

test('restored startup shares the Home catalogue during splash dismissal and verifies again after details', async t => {
    const { register } = await import('node:module');
    const { fixture } = await import('./helpers/SettingsDom.js');
    const { default: SplashPage } = await import('../src/pages/splash/SplashPage.js');
    const { default: auth } = await import('../src/api/XtreamAuth.js');
    const { default: client } = await import('../src/api/XtreamClient.js');
    const { default: series } = await import('../src/api/SeriesService.js');
    const { default: HomePage } = await import('../src/pages/home/home.js');
    const { default: RecentCard } = await import('../src/components/RecentCard/RecentCard.js');
    const { element } = fixture(t, { beforeCleanup: () => nav._currentPage?.destroy() });
    register(new URL('./helpers/AppAssetsLoader.js', import.meta.url));
    const { App } = await import('../src/main.js');
    const session = {};
    const nav = new App();
    const previousHandler = auth.onConnectionChanged;
    series.clearCache();
    t.after(() => {
        auth.onConnectionChanged = previousHandler;
        series.clearCache();
    });
    t.mock.method(auth, 'isAuthenticated', () => true);
    t.mock.method(auth, 'getSession', () => session);
    t.mock.method(SplashPage.prototype, 'run', async () => session);
    t.mock.method(SplashPage.prototype, 'mount', async () => {});
    t.mock.method(RecentCard, 'create', () => element());
    const subscription = { seriesId: '3', seriesName: 'Black Clover', baselineEpisodeIds: ['1'] };
    let state = { enabled: true, subscriptions: { 3: subscription },
        results: [{ seriesId: '3', episodeId: '2', season: '1', episodeNum: 2 }] };
    t.mock.method(EpisodeNotificationsService, '_load', () => structuredClone(state));
    t.mock.method(EpisodeNotificationsService, '_save', saved => { state = saved; return true; });

    const actions = [];
    let allowResponse;
    const network = new Promise(resolve => { allowResponse = resolve; });
    t.mock.method(client, 'execute', async ({ action, params }) => {
        if (!action.startsWith('get_series')) return [];
        actions.push(action);
        await network;
        if (action === 'get_series_categories') return [{ category_id: 1 }];
        if (action === 'get_series') return [{ series_id: 3, name: 'Black Clover', category_id: 1 }];
        assert.equal(params.series_id, '3');
        return { episodes: { 1: [{ id: 1 }, { id: 2, episode_num: 2 }] } };
    });
    t.mock.method(HomePage.prototype, '_startClock', () => {});
    t.mock.method(HomePage.prototype, '_loadRecentItems', () => {});
    t.mock.method(SplashPage.prototype, 'dismiss', async () => {
        allowResponse();
        await new Promise(resolve => setImmediate(resolve));
    });
    await nav.init();
    await nav._episodes.pending?.promise;
    const pair = ['get_series_categories', 'get_series'];
    assert.deepEqual(actions, [...pair, 'get_series_info', ...pair]);
    assert.equal(nav._currentPage._newEpisodeItems[0].seriesName, 'Black Clover');
});

test('same-page remote and pointer inputs offer a due foreground daily check', async t => {
    const { register } = await import('node:module');
    const { fixture } = await import('./helpers/SettingsDom.js');
    const { default: auth } = await import('../src/api/XtreamAuth.js');
    const { EpisodeCheckScheduler } = await import('../src/tasks/EpisodeCheckScheduler.js');
    const { app, doc, key } = fixture(t);
    register(new URL('./helpers/AppAssetsLoader.js', import.meta.url));
    const { App } = await import('../src/main.js');
    let now = 86_399_999;
    let lastSuccess = 0;
    let calls = 0;
    const session = {};
    t.mock.method(auth, 'getSession', () => session);
    const nav = new App();
    nav._episodes = new EpisodeCheckScheduler({
        visible: () => !doc.hidden,
        clock: () => now,
        settings: () => ({ enabled: true, check: 'daily', lastSuccess }),
        run: async () => { calls++; lastSuccess = now; return 'complete'; },
    });
    nav._container = app;
    nav._bindGlobalEvents();
    nav._episodes.start(session);
    key('ArrowRight');
    assert.equal(calls, 0);
    now++;
    key('ChannelUp');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls, 1);
    now += 86_400_000;
    doc.dispatchEvent({ type: 'click', target: app });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls, 2);
});

test('Home keeps focus on a surviving notification across an access recheck with no stale activation', async t => {
    const { fixture } = await import('./helpers/SettingsDom.js');
    const { default: HomePage } = await import('../src/pages/home/home.js');
    const { default: SeriesService } = await import('../src/api/SeriesService.js');
    const { default: RecentCard } = await import('../src/components/RecentCard/RecentCard.js');
    const { element, app } = fixture(t);
    const results = [
        { seriesId: '3', season: '1', episodeNum: 2, episodeId: '2' },
        { seriesId: '4', season: '1', episodeNum: 2, episodeId: '2' },
    ];
    const catalogue = new Map([['3', { name: 'First' }], ['4', { name: 'Second' }]]);
    t.mock.method(EpisodeNotificationsService, 'isEnabled', () => true);
    t.mock.method(EpisodeNotificationsService, 'getNewEpisodes', () => results);
    const open = t.mock.method(app, 'dispatchEvent', () => {});
    const create = t.mock.method(RecentCard, 'create', () => element());
    const access = t.mock.method(SeriesService, 'getEpisodeAccess', async () => catalogue);
    const page = new HomePage();
    page._container = app;
    const section = element();
    page._els = { newEpisodesSection: section, newEpisodesList: element(), tabRecent: element() };
    page._buildFocusGrid();
    await page._renderNewEpisodes();
    page._setFocus(3, 1);
    const selected = page._prevFocused;
    let resolve;
    access.mock.mockImplementation(() => new Promise(done => { resolve = done; }));

    const verify = page._renderNewEpisodes();
    assert.equal(section.style.display, 'none');
    page._openNewSeries('4');
    assert.equal(open.mock.callCount(), 0);
    resolve(catalogue);
    await verify;
    assert.equal(section.style.display, 'flex');
    assert.equal(page._prevFocused, selected);
    assert.equal(create.mock.callCount(), 2);
    assert.equal(page._prevFocused.classList.contains('focused'), true);

    const refresh = page._renderNewEpisodes();
    resolve(new Map([['4', { name: 'Second' }]]));
    await refresh;
    assert.equal(page._focusRow, 3);
    assert.equal(page._focusCol, 0);
    assert.equal(page._prevFocused.dataset.newSeriesId, '4');

    const navigation = page._renderNewEpisodes();
    page._setFocus(1, 0);
    resolve(new Map([['4', { name: 'Second' }]]));
    await navigation;
    assert.equal(page._prevFocused, page._els.tabRecent);

    page._setFocus(3, 0);
    const deny = page._renderNewEpisodes();
    resolve(new Map());
    await deny;
    assert.equal(section.style.display, 'none');
    assert.equal(page._prevFocused, page._els.tabRecent);
    assert.equal(page._newEpisodeCards.length, 0);
});
