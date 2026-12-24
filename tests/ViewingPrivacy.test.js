import test from 'node:test';
import assert from 'node:assert/strict';
import { createAccountRetention, createCatalog } from '../src/settings/index.js';
import { AccountScope, configureAccountScope } from '../src/services/AccountScope.js';
import { accountDataKey } from '../src/services/AccountMigration.js';
import WatchHistoryService from '../src/services/WatchHistoryService.js';
import PlaybackProgressService from '../src/services/PlaybackProgressService.js';
import { createScopedViewingActions } from '../src/services/ScopedViewingData.js';
import { captureViewingWrite } from '../src/services/ViewingPrivacy.js';
import { savePlayback } from '../src/services/PlaybackRecovery.js';

const owner = Object.freeze({
    ownerId: 'owner_privacy_test', styleId: 'style_privacy_test', sourceId: 'source_privacy_test',
    activationId: 'activation_privacy_test', generation: 1,
});
const other = { ...owner, ownerId: 'owner_other_fixture', styleId: 'style_other_fixture', sourceId: 'source_other_fixture' };

function scoped(t, mode = 'history-progress') {
    const records = new Map();
    const storage = {
        getItem: key => records.get(key) ?? null,
        setItem: (key, value) => records.set(key, value),
        removeItem: key => records.delete(key),
    };
    const scope = new AccountScope({ storage, retention: { isEligible: () => true } });
    scope.bind(owner, () => true);
    scope.attachBridge({
        reader: { getSnapshot: () => ({ ready: true, errors: {}, saved: { 'privacy.record': mode } }) },
        dispose() {},
    });
    configureAccountScope(scope);
    t.after(() => configureAccountScope(null));
    return { records, storage, scope };
}

test('scoped privacy choices have explicit defaults and all supported recording modes', () => {
    const record = createCatalog().definitions.find(item => item.id === 'privacy.record');
    const hide = createCatalog().definitions.find(item => item.id === 'privacy.hideRecent');
    assert.equal(record?.defaultValue, 'history-progress');
    assert.deepEqual(record.allowed, ['history-progress', 'progress-only', 'save-neither']);
    assert.equal(hide?.defaultValue, false);
});

test('save-neither refuses an immediate progress write without deleting existing progress', t => {
    const { storage } = scoped(t, 'save-neither');
    const key = accountDataKey(owner.ownerId);
    const initial = JSON.stringify({ version: 1, ownerId: owner.ownerId, sourceId: owner.sourceId, revision: 1,
        collections: { progress: { 'movie:7': { currentTime: 15, duration: 100, percentage: 15, updatedAt: Date.now() } } } });
    storage.setItem(key, initial);
    assert.equal(PlaybackProgressService.saveImmediate('movie:7', 25, 100), false);
    assert.equal(storage.getItem(key), initial);
    assert.equal(WatchHistoryService.getRecent().length, 0);
});

test('progress-only denies a recovery marker before reading stale history or playback metadata', t => {
    const { records } = scoped(t, 'progress-only');
    let playbackReads = 0;
    const page = { constructor: { PAGE_ID: 'player' }, isAccountCurrent: () => true,
        getRecoveryState() { playbackReads++; return null; } };
    assert.equal(savePlayback(page), false);
    assert.equal(playbackReads, 0);
    assert.equal(records.size, 0);
    assert.equal(PlaybackProgressService.saveImmediate('movie:7', 25, 100), true);
});

test('deliberate erasure blocks restore without a deadline, retries after interruption, and preserves another owner', () => {
    let records = [];
    let permit = false;
    const removed = [];
    const port = {
        read: () => structuredClone(records),
        write: value => { records = structuredClone(value); },
        removeCredentials: record => { assert.equal(record.ownerId, owner.ownerId); return true; },
        purge: record => { if (permit) removed.push(record.ownerId); return permit; },
    };
    const fixture = () => createAccountRetention({ port, clock: () => NaN });
    const retention = fixture();
    assert.equal(retention.beginErase?.(owner)?.ok, true);
    assert.equal(retention.isEligible(owner), false);
    assert.equal(retention.canRestore(owner), false);
    assert.equal(retention.recover().pendingPurge, true);
    assert.equal(records[0].deadline, null);
    const restarted = fixture();
    assert.equal(restarted.admit(owner).current(), false);
    permit = true;
    restarted.recover();
    assert.deepEqual(removed, [owner.ownerId]);
    assert.deepEqual(records, []);
    assert.equal(restarted.isEligible(other), true);
});

test('selective scoped deletion clears related recovery and invalidates a pending save for only the matching scope', t => {
    const { scope, storage } = scoped(t);
    const ensureProgress = id => assert.equal(PlaybackProgressService.saveImmediate(id, 20, 100), true);
    ensureProgress('movie:7');
    ensureProgress('episode:7:1:3');
    ensureProgress('episode:7:2:3');
    ensureProgress('episode:70:2:3');
    const otherKey = accountDataKey(other.ownerId);
    storage.setItem(otherKey, 'independent');
    const marker = 'iptv_suspended_playback.' + owner.ownerId;
    storage.setItem(marker, JSON.stringify({ binding: owner, historyId: 'series:7', progressKey: 'episode:7:2:3' }));
    const pending = captureViewingWrite('progress', 'episode:7:2:3');
    const unrelated = captureViewingWrite('progress', 'episode:70:2:3');
    const actions = createScopedViewingActions(scope);
    const review = actions.review('progress', { scope: 'series', id: '7' });
    assert.equal(review.count, 2);
    assert.equal(actions.remove(review).ok, true);
    assert.equal(storage.getItem(marker), null);
    assert.equal(PlaybackProgressService.get('episode:7:2:3'), null);
    assert.equal(PlaybackProgressService.get('episode:70:2:3').currentTime, 20);
    assert.equal(PlaybackProgressService.get('movie:7').currentTime, 20);
    assert.equal(PlaybackProgressService.saveImmediate('episode:7:2:3', 40, 100, pending), false);
    assert.equal(PlaybackProgressService.saveImmediate('episode:70:2:3', 40, 100, unrelated), true);
    assert.equal(storage.getItem(otherKey), 'independent');
});

test('a denied marker delete keeps progress and a stale confirmation cannot delete a newer snapshot', t => {
    const { scope, storage } = scoped(t);
    const actions = createScopedViewingActions(scope);
    PlaybackProgressService.saveImmediate('movie:7', 20, 100);
    const review = actions.review('progress', { scope: 'item', id: 'movie:7' });
    const marker = 'iptv_suspended_playback.' + owner.ownerId;
    storage.setItem(marker, JSON.stringify({ binding: owner, historyId: 'movie:7', progressKey: 'movie:7' }));
    t.mock.method(storage, 'removeItem', () => {});
    assert.equal(actions.remove(review).error, 'remove-failed');
    assert.equal(PlaybackProgressService.get('movie:7').currentTime, 20);
    PlaybackProgressService.saveImmediate('movie:7', 40, 100);
    assert.equal(actions.remove(review).error, 'conflict');
    assert.equal(PlaybackProgressService.get('movie:7').currentTime, 40);
});

test('Arabic scoped Settings offers deliberate erase as a separate confirmation and can cancel from the default action', async () => {
    const { default: SettingsPage } = await import('../src/pages/settings/SettingsPage.js');
    let invoked = 0;
    const page = new SettingsPage({ reviewSignOut() {}, viewingActions: {}, eraseLocal: () => (++invoked, { ok: true }) });
    page.language = 'ar';
    const dialogs = [];
    page.openPicker = options => { dialogs.push(options); };
    const erase = page._accountItems('account').find(item => item.id === 'account.eraseLocal');
    assert.equal(typeof erase?.run, 'function');
    const invoker = {};
    erase.run(invoker);
    assert.equal(invoked, 0);
    assert.equal(dialogs[0].invoker, invoker);
    assert.equal(dialogs[0].items, undefined);
    assert.match(dialogs[0].detail, /اشتراك/);
    assert.equal((await dialogs[0].confirm()).ok, true);
    assert.equal(invoked, 1);
    assert.deepEqual(page._accountItems('privacy').map(item => item.id),
        ['privacy.clearHistory', 'privacy.clearProgress', 'favourites.manage']);
});

test('screen privacy hides Home recent items and revealing episode cards while preserving saves and favorites', async t => {
    const { default: HomePage } = await import('../src/pages/home/home.js');
    const { default: FavouritesService } = await import('../src/services/FavouritesService.js');
    const { default: EpisodeNotificationsService } = await import('../src/services/EpisodeNotificationsService.js');
    const { scope, storage } = scoped(t);
    scope.attachBridge({ reader: { getSnapshot: () => ({ ready: true, saved: { 'privacy.hideRecent': true } }) }, dispose() {} });
    const key = accountDataKey(owner.ownerId);
    storage.setItem(key, JSON.stringify({ version: 1, ownerId: owner.ownerId, sourceId: owner.sourceId,
        revision: 1, collections: { favourites: [{ id: 'movie:7', name: 'Synthetic favorite', type: 'movie' }] } }));
    const page = new HomePage();
    const tabRecent = {};
    const tabFavourites = {};
    page._els = { tabRecent, tabFavourites, newEpisodesSection: {}, newEpisodesList: {} };
    t.mock.method(page, '_switchTab', value => { page._showFavourites = value; });
    t.mock.method(page, '_renderFavourites', () => {});
    t.mock.method(page, '_renderRecentItems', () => {});
    const history = t.mock.method(WatchHistoryService, 'getRecent', () => [{ id: 'movie:8' }]);
    const episodes = t.mock.method(EpisodeNotificationsService, 'getNewEpisodes', () => [{ seriesId: '7', episodeId: '4' }]);
    page._buildFocusGrid();
    page._loadRecentItems();
    page._renderNewEpisodes();
    assert.deepEqual(page._rows[1], [tabFavourites]);
    assert.equal(tabRecent.hidden, true);
    assert.equal(page._showFavourites, true);
    assert.deepEqual(page._recentItems, []);
    assert.equal(history.mock.callCount(), 0);
    assert.equal(episodes.mock.callCount(), 0);
    assert.equal(FavouritesService.has('movie:7'), true);
    assert.equal(PlaybackProgressService.saveImmediate('movie:7', 30, 100), true);
});

test('history and favorite removal scopes preserve independent collections', t => {
    const { scope, storage } = scoped(t);
    const key = accountDataKey(owner.ownerId);
    const entry = (contentType, contentId) => ({
        id: contentType + ':' + contentId, contentType, contentId, name: 'Synthetic item',
        reference: { ownerId: owner.ownerId, sourceId: owner.sourceId, type: contentType, mediaId: contentId,
            extension: contentType === 'live' ? 'm3u8' : 'mp4' },
    });
    storage.setItem(key, JSON.stringify({ version: 1, ownerId: owner.ownerId, sourceId: owner.sourceId,
        revision: 1, collections: {
            history: [entry('movie', '7'), entry('live', '7'), entry('live', '8')],
            favourites: [{ id: 'movie:7', type: 'movie' }, { id: 'series:7', type: 'series' },
                { id: 'series:8', type: 'series' }],
            notifications: { subscriptions: { 7: { seriesId: '7' } } },
        } }));
    PlaybackProgressService.saveImmediate('movie:7', 20, 100);
    const marker = 'iptv_suspended_playback.' + owner.ownerId;
    const retainedMarker = JSON.stringify({ binding: owner, historyId: 'movie:7', progressKey: 'movie:7' });
    storage.setItem(marker, retainedMarker);
    const changes = [];
    const actions = createScopedViewingActions(scope, change => changes.push(change));
    for (const [kind, target, expected] of [
        ['history', { scope: 'item', id: 'live:7' }, 1],
        ['history', { scope: 'type', id: 'live' }, 1],
        ['favourites', { scope: 'item', id: 'series:7' }, 1],
        ['favourites', { scope: 'type', id: 'series' }, 1],
        ['favourites', { scope: 'all' }, 1],
    ]) {
        const review = actions.review(kind, target);
        assert.equal(review.count, expected);
        assert.equal(actions.remove(review).ok, true);
    }
    assert.deepEqual(changes, ['history', 'history', 'favourites', 'favourites', 'favourites']);
    assert.equal(storage.getItem(marker), retainedMarker);
    assert.equal(actions.remove(actions.review('history', { scope: 'all' })).ok, true);
    assert.equal(storage.getItem(marker), null);
    assert.equal(PlaybackProgressService.get('movie:7').currentTime, 20);
    assert.deepEqual(JSON.parse(storage.getItem(key)).collections.notifications.subscriptions, { 7: { seriesId: '7' } });
});

test('the Arabic destructive dialog opens with actual Cancel focus, and pointer cancel keeps its data', async t => {
    const { default: SettingsPage } = await import('../src/pages/settings/SettingsPage.js');
    const { fixture } = await import('./helpers/SettingsDom.js');
    let page;
    const { doc, app, pop } = fixture(t, { beforeCleanup: () => page?.destroy() });
    doc.documentElement.lang = 'ar';
    const { scope } = scoped(t);
    PlaybackProgressService.saveImmediate('movie:7', 20, 100);
    const viewingActions = createScopedViewingActions(scope);
    const reader = {
        getSnapshot: () => ({ ready: true, effective: {}, saved: {}, errors: {} }),
        listSections: () => [{ id: 'privacy', items: [] }],
        subscribe: () => () => {},
    };
    page = new SettingsPage({ reader, viewingActions });
    await page.mount(app);
    page.rowButtons[1].click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(page.picker.root.dir, 'rtl');
    assert.equal(doc.activeElement, page.picker.cancel);
    page.picker.choices[0].button.click();
    await new Promise(resolve => setImmediate(resolve));
    pop();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(doc.activeElement, page.picker.cancel);
    assert.match(page.picker.detail.textContent, /١/);
    page.picker.cancel.click();
    pop();
    assert.equal(PlaybackProgressService.get('movie:7').currentTime, 20);
});

test('episode checks honor deliberate subscriptions and disregard viewing inference in save-neither mode', async t => {
    const { fixture } = await import('./helpers/SettingsDom.js');
    fixture(t);
    const { default: EpisodeCheckTask } = await import('../src/tasks/EpisodeCheckTask.js');
    const { default: EpisodeNotificationsService } = await import('../src/services/EpisodeNotificationsService.js');
    const { default: auth } = await import('../src/api/XtreamAuth.js');
    const { default: client } = await import('../src/api/XtreamClient.js');
    const { storage } = scoped(t, 'save-neither');
    const key = accountDataKey(owner.ownerId);
    storage.setItem(key, JSON.stringify({
        version: 1, ownerId: owner.ownerId, sourceId: owner.sourceId, revision: 1, collections: {
            notifications: { enabled: true, subscriptions: {
                7: { seriesId: '7', seriesName: 'Synthetic series', baselineEpisodeIds: ['1'] },
            }, results: [] },
            progress: { 'episode:7:1:2': { currentTime: 20, duration: 100, percentage: 20, updatedAt: Date.now() } },
        },
    }));
    const { default: series } = await import('../src/api/SeriesService.js');
    t.mock.method(series, 'getEpisodeAccess', async () => new Map([['7', {}]]));
    t.mock.method(auth, 'isAuthenticated', () => true);
    t.mock.method(client, 'execute', async () => ({ episodes: { 1: [
        { id: 1, episode_num: 1 }, { id: 2, episode_num: 2 }, { id: 3, episode_num: 3 },
    ] } }));
    const reads = t.mock.method(PlaybackProgressService, 'getLatestByPrefix', () => {
        throw new Error('Viewing activity should not be inferred');
    });
    await EpisodeCheckTask.run();
    assert.equal(reads.mock.callCount(), 0);
    assert.equal(EpisodeNotificationsService.getSubscriptions().length, 1);
    assert.equal(EpisodeNotificationsService.getNewEpisodes()[0]?.episodeId, '2');
});

test('a deletion with an unverified write cannot be undone by a late playback save', t => {
    const { scope, storage } = scoped(t);
    PlaybackProgressService.saveImmediate('movie:7', 20, 100);
    const pending = captureViewingWrite('progress', 'movie:7');
    const actions = createScopedViewingActions(scope);
    const review = actions.review('progress', { scope: 'item', id: 'movie:7' });
    const setItem = storage.setItem;
    t.mock.method(storage, 'setItem', (key, value) => {
        setItem(key, value);
        throw new Error('Synthetic write interruption after persistence');
    });
    assert.equal(actions.remove(review).error, 'partial-remove');
    assert.equal(PlaybackProgressService.get('movie:7'), null);
    assert.equal(pending(), false);
});

test('a favorite from Home viewing history never renders or retains episode activity metadata', async t => {
    const { fixture } = await import('./helpers/SettingsDom.js');
    const { default: HomePage } = await import('../src/pages/home/home.js');
    const { default: RecentCard } = await import('../src/components/RecentCard/RecentCard.js');
    fixture(t);
    const { scope, storage } = scoped(t);
    const key = accountDataKey(owner.ownerId);
    const favourite = { id: 'series:7', type: 'series', name: 'Synthetic series', meta: 'S1 · E3', progress: 20 };
    storage.setItem(key, JSON.stringify({ version: 1, ownerId: owner.ownerId, sourceId: owner.sourceId,
        revision: 1, collections: { favourites: [favourite] } }));
    scope.attachBridge({ reader: { getSnapshot: () => ({ ready: true, saved: { 'privacy.hideRecent': true } }) }, dispose() {} });

    const { default: FavouritesService } = await import('../src/services/FavouritesService.js');
    const home = new HomePage();
    const create = t.mock.method(RecentCard, 'create', () => ({}));
    home._createRecentCard(FavouritesService.getAll()[0]);
    assert.equal(create.mock.calls[0].arguments[0].meta, '');
    home._toggleFavourite(favourite);
    home._toggleFavourite(favourite);
    const stored = JSON.parse(storage.getItem(key)).collections.favourites[0];
    assert.equal(stored.meta, '');
    assert.equal(stored.progress, undefined);
});

test('Home leaves a deliberate new-episode result visible under Save neither despite old activity', async t => {
    const { fixture } = await import('./helpers/SettingsDom.js');
    const { default: HomePage } = await import('../src/pages/home/home.js');
    const { default: EpisodeNotificationsService } = await import('../src/services/EpisodeNotificationsService.js');
    const { default: RecentCard } = await import('../src/components/RecentCard/RecentCard.js');
    const { element } = fixture(t);
    scoped(t, 'save-neither');
    const result = { seriesId: '7', seriesName: 'Synthetic series', season: '1', episodeNum: 2, episodeId: '2' };
    const { default: series } = await import('../src/api/SeriesService.js');
    t.mock.method(series, 'getEpisodeAccess', async () => new Map([['7', { name: 'Synthetic series' }]]));
    t.mock.method(EpisodeNotificationsService, 'getNewEpisodes', () => [result]);
    const history = t.mock.method(WatchHistoryService, 'getById', () => ({ contentId: '2' }));
    const progress = t.mock.method(PlaybackProgressService, 'getLatestByPrefix', () => ({ key: 'episode:7:1:2' }));
    t.mock.method(RecentCard, 'create', () => element());
    const page = new HomePage();
    page._els = { newEpisodesSection: element(), newEpisodesList: element() };
    page._buildFocusGrid();
    await page._renderNewEpisodes();
    assert.deepEqual(page._newEpisodeItems, [{ ...result, thumbnail: '' }]);
    assert.equal(history.mock.callCount(), 0);
    assert.equal(progress.mock.callCount(), 0);
});

test('progress reviews include migrated series and Live keys, and erase exactly what was counted', t => {
    const { scope, storage } = scoped(t);
    const key = accountDataKey(owner.ownerId);
    const position = { currentTime: 20, duration: 100, percentage: 20, updatedAt: Date.now() };
    storage.setItem(key, JSON.stringify({ version: 1, ownerId: owner.ownerId, sourceId: owner.sourceId, revision: 1,
        collections: { progress: { 'series:7': position, 'episode:7:1:3': position, 'live:8': position } } }));
    const actions = createScopedViewingActions(scope);
    const series = actions.review('progress', { scope: 'series', id: '7' });
    assert.equal(series.count, 2);
    assert.deepEqual(actions.remove(series), { ok: true, count: 2 });
    assert.deepEqual(actions.list('progress'), [{ id: 'live:8' }]);
    const all = actions.review('progress', { scope: 'all' });
    assert.equal(all.count, 1);
    assert.deepEqual(actions.remove(all), { ok: true, count: 1 });
    assert.deepEqual(JSON.parse(storage.getItem(key)).collections.progress, {});
});
