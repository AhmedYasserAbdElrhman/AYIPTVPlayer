import test from 'node:test';
import assert from 'node:assert/strict';
import { createCatalog } from '../src/settings/index.js';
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
    const { default: task } = await import('../src/tasks/EpisodeCheckTask.js');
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
    const execute = t.mock.method(client, 'execute', async ({ params }) => params.series_id === '6' ?
        { failure: true } : { episodes: { 1: [{ id: 1 }, { id: 2 }] } });
    assert.equal(await task.run({ clock: () => 9 }), 'partial');
    assert.deepEqual(notifications.getNewEpisodes().map(result => result.episodeId), ['2', '4']);
    assert.equal(notifications.lastSuccess(), 8);
    execute.mock.mockImplementation(async () => ({ episodes: { 1: [{ id: 1 }, { id: 3 }] } }));
    assert.equal(await task.run({ clock: () => 10 }), 'complete');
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
