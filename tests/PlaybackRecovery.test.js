import assert from 'node:assert/strict';
import test from 'node:test';
import WatchHistoryEntry from '../src/models/WatchHistoryEntry.js';
import WatchHistoryService from '../src/services/WatchHistoryService.js';
import VodService from '../src/api/VodService.js';
import LiveService from '../src/api/LiveService.js';
import SeriesService from '../src/api/SeriesService.js';
import Settings from '../src/config/settings.js';
import PlayerPage from '../src/pages/player/PlayerPage.js';
import MoviesPage from '../src/pages/movies/MoviesPage.js';
import SeriesPage from '../src/pages/series/SeriesPage.js';
import { savePlayback, takePlayback, clearPlayback } from '../src/services/PlaybackRecovery.js';

function fixture(t, type = 'movie') {
    const store = new Map();
    globalThis.localStorage = {
        getItem: key => store.get(key), setItem: (key, value) => store.set(key, value),
        removeItem: key => store.delete(key),
    };
    t.after(() => { delete globalThis.localStorage; });
    Settings.server = { host: 'example.invalid', port: '1234' };
    Settings.credentials = { username: 'demo', password: 'secret' };
    const entry = WatchHistoryEntry.fromPlayRequest({
        contentId: '7', title: 'Movie name', contentType: type,
        url: type === 'live' ? LiveService.getStreamUrl('7') :
            type === 'episode' ? SeriesService.getEpisodeUrl('7', 'mp4') : VodService.getStreamUrl('7', 'mp4'),
        ...(type === 'episode' && { seriesId: '12', season: '1', episodeIdx: 2 }),
    });
    t.mock.method(WatchHistoryService, 'getById', id => id === entry.id ? entry : null);
    const player = {
        constructor: { PAGE_ID: 'player' },
        getRecoveryState: () => ({ historyId: entry.id, progressKey: entry.getProgressKey(), currentTime: 62.5 }),
    };
    return { store, entry, player };
}

test('a fresh launch can resume a paused movie once and return to the same grid', t => {
    const { store, player } = fixture(t);
    const grid = { gridRow: 5, gridCol: 1, scrollTop: 1920, searchQ: 'adventure' };
    savePlayback(player, { fromDetails: true, listPage: 'movies', listState: grid });
    assert.doesNotMatch([...store.values()][0], /demo|secret|example.invalid|Movie name/);
    const state = takePlayback();
    assert.equal(state.streamInfo.startPaused, true);
    assert.equal(state.streamInfo.startTime, 62.5);
    assert.equal(state.itemInfo.item.stream_id, '7');
    assert.equal(state.listPage, 'movies');
    assert.deepEqual(state.listState, { ...grid, focusedId: '7' });
    assert.equal(takePlayback(), null);
});

test('suspended Live TV restores the channel, filters and fullscreen flag', t => {
    fixture(t, 'live');
    const liveState = { playingId: 7, activeCat: '4', chIdx: 20, chQ: 'TV', fullscreen: true };
    savePlayback({ constructor: { PAGE_ID: 'livetv' }, getState: () => liveState });
    assert.deepEqual(takePlayback().liveState, liveState);
});

test('expired, dismissed, malformed and different-account recovery records are ignored', t => {
    const { store, player } = fixture(t);
    savePlayback(player);
    clearPlayback();
    assert.equal(takePlayback(), null);
    savePlayback(player);
    const clock = t.mock.method(Date, 'now', () => Date.parse('2100-01-01T00:00:00Z'));
    assert.equal(takePlayback(), null);
    clock.mock.restore();
    savePlayback(player);
    store.set([...store.keys()][0], '{broken');
    assert.equal(takePlayback(), null);
    savePlayback(player);
    Settings.credentials.username = 'different';
    assert.equal(takePlayback(), null);
    globalThis.localStorage.setItem = () => { throw new Error('full'); };
    assert.doesNotThrow(() => savePlayback(player));
});

test('an episode can be restored but a different episode from the same series never plays', t => {
    const { player, entry } = fixture(t, 'episode');
    savePlayback(player, { fromDetails: true });
    const state = takePlayback();
    assert.equal(state.itemInfo.type, 'series');
    assert.equal(state.streamInfo.contentId, '7');
    assert.equal(state.streamInfo.season, '1');
    savePlayback(player);
    entry.contentId = '8';
    assert.equal(takePlayback(), null);
});

test('a recovery expires at 30 minutes, and even a rejected record is consumed', t => {
    const { player, store } = fixture(t);
    let now = 1000;
    t.mock.method(Date, 'now', () => now);
    savePlayback(player);
    now += 30 * 60 * 1000 - 1;
    assert.equal(takePlayback().streamInfo.startTime, 62.5);
    savePlayback(player);
    now += 30 * 60 * 1000;
    assert.equal(takePlayback(), null);
    assert.equal(store.size, 0);
});

test('a launch cannot reuse a record when storage refuses to consume it', t => {
    const { player } = fixture(t);
    savePlayback(player);
    localStorage.removeItem = () => { throw new Error('read-only storage'); };
    assert.equal(takePlayback(), null);
    assert.equal(takePlayback(), null);
});

test('replaying an earlier episode survives a fresh history read without replacing Continue', t => {
    const { entry, store } = fixture(t, 'episode');
    WatchHistoryService.getById.mock.restore();
    WatchHistoryService._cache = null;
    t.after(() => { WatchHistoryService._cache = null; });
    WatchHistoryService.add(entry);
    const page = new PlayerPage();
    t.mock.method(page._player, 'isActive', () => true);
    t.mock.method(page._player, 'getCurrentTime', () => 41.75);
    page._recordHistory({
        contentId: '5', contentType: 'episode', seriesId: '12', season: '1', episodeIdx: 0, episodeNumber: '5',
        url: SeriesService.getEpisodeUrl('5', 'mkv'), title: 'Test series', subtitle: 'Earlier episode',
    });
    const grid = { activeCatId: '4', gridRow: 6, gridCol: 2, scrollTop: 1240, searchQ: 'test' };
    const save = () => savePlayback(page, { fromDetails: true, listPage: 'series', listState: grid });
    save();
    assert.doesNotMatch(store.get('iptv_suspended_playback'), /secret|demo|example.invalid|Test series|Earlier episode/);
    WatchHistoryService._cache = null;
    assert.equal(WatchHistoryService.getById('series:12').contentId, '7');
    const restored = takePlayback();
    assert.ok(restored, 'expected the currently playing episode, even when Continue is ahead');
    assert.equal(restored.streamInfo.url, SeriesService.getEpisodeUrl('5', 'mkv'));
    assert.equal(restored.streamInfo.startTime, 41.75);
    assert.equal(restored.streamInfo.startPaused, true);
    assert.equal(restored.streamInfo.episodeIdx, 0);
    assert.equal(restored.streamInfo.subtitle, '');
    const previous = globalThis.document;
    globalThis.document = { documentElement: { lang: 'ar' } };
    try {
        assert.match(page._displaySubtitle(restored.streamInfo), /الحلقة ٥/);
    } finally {
        globalThis.document = previous;
    }
    assert.equal(restored.itemInfo.detailsFocus.episodeId, '5');
    assert.deepEqual(restored.listState, { ...grid, focusedId: '12' });
    assert.equal(takePlayback(), null);
    save();
    Settings.credentials.username = 'other';
    assert.equal(takePlayback(), null);
    Settings.credentials.username = 'demo';
    save();
    WatchHistoryService.remove('series:12');
    assert.equal(takePlayback(), null);
});

for (const [Page, field, type] of [[MoviesPage, 'stream_id', 'movie'], [SeriesPage, 'series_id', 'episode']]) {
    test(Page.PAGE_ID + ' Back keeps the selected card if the catalogue changes during restart', t => {
        const { player } = fixture(t, type);
        const first = new Page();
        const items = Array.from({ length: 18 }, (_, i) => ({ [field]: i + 1, name: 'Test ' + i, category_id: 4 }));
        first._viewItems = items;
        first._activeCatId = '4';
        first._searchQ = 'Test';
        first._region = 3;
        first._gridRow = 1;
        first._gridCol = type === 'movie' ? 0 : 5;
        const selected = items[6 + first._gridCol][field];
        savePlayback(player, { fromDetails: true, listPage: Page.PAGE_ID, listState: first.getState() });

        const fresh = new Page();
        fresh._restoreState = takePlayback().listState;
        fresh._els = { search: {}, categoryList: {} };
        fresh._allItems = [{ [field]: 99, name: 'Test new', category_id: 4 }, ...items];
        fresh._buildIndex();
        t.mock.method(fresh, '_renderGrid', () => {});
        t.mock.method(fresh, '_setFocus', () => {});
        fresh._applyRestoredState();
        assert.equal(fresh._els.search.value, 'Test');
        assert.equal(fresh._viewItems[fresh._gridRow * 6 + fresh._gridCol][field], selected);
    });
}

test('scoped replay restores the same source and omits search and signed values from the marker', async t => {
    const { AccountScope, configureAccountScope } = await import('../src/services/AccountScope.js');
    const { entry, store } = fixture(t, 'episode');
    WatchHistoryService.getById.mock.restore();
    const scope = new AccountScope({ storage: localStorage });
    const binding = { ownerId: 'owner', styleId: 'style', sourceId: 'source', generation: 4 };
    scope.bind(binding, () => true);
    configureAccountScope(scope);
    t.after(() => configureAccountScope(null));
    WatchHistoryService.add(entry);
    const page = new PlayerPage();
    t.mock.method(page._player, 'isActive', () => true);
    t.mock.method(page._player, 'getCurrentTime', () => 45);
    page._recordHistory({
        contentId: '5', contentType: 'episode', seriesId: '12', season: '1', episodeIdx: 0,
        url: SeriesService.getEpisodeUrl('5', 'mkv'), title: 'Sample series',
    });
    savePlayback(page, { fromDetails: true, listPage: 'series', listState: { gridRow: 4, searchQ: 'private term' } });
    const marker = [...store.entries()].find(([key]) => key.startsWith('iptv_suspended_playback.'));
    assert.ok(marker);
    assert.doesNotMatch(marker[1], /https?:|secret|private term|Sample series/);
    const state = takePlayback();
    assert.equal(state.streamInfo.url, SeriesService.getEpisodeUrl('5', 'mkv'));
    assert.equal(state.streamInfo.startTime, 45);
    assert.equal(state.listState.gridRow, 4);
    assert.equal(WatchHistoryService.getById('series:12').contentId, '7');
    savePlayback(page);
    scope.bind({ ...binding, generation: binding.generation + 1 }, () => true);
    assert.equal(takePlayback(), null);
});

test('an obsolete producer cannot clear a current scoped recovery marker', async t => {
    const { AccountScope, configureAccountScope } = await import('../src/services/AccountScope.js');
    const { entry, store } = fixture(t);
    WatchHistoryService.getById.mock.restore();
    const scope = new AccountScope({ storage: localStorage });
    const ownerA = { ownerId: 'owner-a', styleId: 'style-a', sourceId: 'source-a', generation: 1 };
    const ownerB = { ownerId: 'owner-b', styleId: 'style-b', sourceId: 'source-b', generation: 2 };
    scope.bind(ownerA, () => true);
    configureAccountScope(scope);
    t.after(() => configureAccountScope(null));
    const old = new PlayerPage();
    scope.bind(ownerB, () => true);
    WatchHistoryService.add(entry);
    const active = new PlayerPage();
    t.mock.method(active._player, 'isActive', () => true);
    t.mock.method(active._player, 'getCurrentTime', () => 20);
    active._recordHistory({ contentId: entry.contentId, contentType: entry.contentType, url: entry.url });
    assert.equal(savePlayback(active), true);
    const marker = store.get('iptv_suspended_playback.owner-b');
    assert.equal(savePlayback(old), false);
    assert.equal(store.get('iptv_suspended_playback.owner-b'), marker);
    assert.equal(takePlayback().streamInfo.startTime, 20);
});

test('a scoped marker cannot substitute a prior container after the current history write fails', async t => {
    const { AccountScope, configureAccountScope } = await import('../src/services/AccountScope.js');
    const { entry, store } = fixture(t);
    WatchHistoryService.getById.mock.restore();
    const scope = new AccountScope({ storage: localStorage });
    scope.bind({ ownerId: 'owner', sourceId: 'source', styleId: 'style', generation: 1 }, () => true);
    configureAccountScope(scope);
    t.after(() => configureAccountScope(null));
    WatchHistoryService.add(entry);
    const write = localStorage.setItem;
    localStorage.setItem = (key, value) => {
        if (key.startsWith('iptv_account_data.')) throw new Error('quota');
        write(key, value);
    };
    const page = new PlayerPage();
    t.mock.method(page._player, 'isActive', () => true);
    t.mock.method(page._player, 'getCurrentTime', () => 20);
    page._recordHistory({
        contentId: entry.contentId, contentType: entry.contentType,
        url: VodService.getStreamUrl(entry.contentId, 'mkv'),
    });
    assert.equal(WatchHistoryService.getById(entry.id).reference.extension, 'mp4');
    assert.equal(savePlayback(page), false);
    assert.equal(store.has('iptv_suspended_playback.owner'), false);
    assert.equal(takePlayback(), null);
});

test('scoped Live TV keeps a pending reference across repeated suspension and refuses a changed container', async t => {
    const { AccountScope, configureAccountScope } = await import('../src/services/AccountScope.js');
    const { default: LiveTVPage } = await import('../src/pages/livetv/LiveTVPage.js');
    const { default: TemplateEngine } = await import('../src/utils/templateEngine.js');
    const { store } = fixture(t, 'live');
    WatchHistoryService.getById.mock.restore();
    const scope = new AccountScope({ storage: localStorage });
    scope.bind({ ownerId: 'owner', sourceId: 'source', styleId: 'style', generation: 1 }, () => true);
    configureAccountScope(scope);
    globalThis.document = { hidden: false };
    t.after(() => { configureAccountScope(null); delete globalThis.document; });
    t.mock.method(TemplateEngine, 'load', async () => {});
    const channel = ext => ({ stream_id: '7', category_id: '4', name: 'Fixture live', container_extension: ext });
    const fixturePage = ext => {
        const page = new LiveTVPage();
        page._allStreams = [channel(ext)];
        page._buildIndex();
        page._el = {
            playerMount: {}, count: {}, catSearch: {}, chSearch: {}, catList: {},
            chList: { querySelectorAll: () => [] }, catEmpty: { style: {} },
            infoName: {}, playerPanel: { classList: { add() {} } },
        };
        for (const name of ['_cache', '_bind', '_clockStart', '_setupImgObserver', '_loadData', '_focusTo', '_renderCh']) {
            t.mock.method(page, name, () => {});
        }
        t.mock.method(page._player, 'mount', async () => {});
        const load = t.mock.method(page._player, 'load', () => {});
        return { page, load };
    };
    const original = fixturePage('m3u8');
    original.page._play(channel('m3u8'));
    assert.equal(savePlayback(original.page), true);

    const recovered = takePlayback();
    const matching = fixturePage('m3u8');
    const mounted = matching.page.mount({ style: {} }, recovered.liveState, recovered.liveReference);
    matching.page.onBackground();
    assert.equal(savePlayback(matching.page), true);
    assert.match(store.get('iptv_suspended_playback.owner'), /m3u8/);
    await mounted;
    matching.page._applyRestoredState();
    assert.equal(matching.load.mock.callCount(), 1);
    assert.equal(matching.load.mock.calls[0].arguments[0].url, LiveService.getStreamUrl('7', 'm3u8'));

    const pending = takePlayback();
    const changed = fixturePage('ts');
    await changed.page.mount({ style: {} }, pending.liveState, pending.liveReference);
    changed.page._applyRestoredState();
    assert.equal(changed.load.mock.callCount(), 0);
    assert.equal(changed.page.getRecoveryReference(), null);
    assert.equal(changed.page.getState().playingId, null);
});

test('scoped Live recovery accepts a verified channel reference across output changes', async t => {
    const { AccountScope, configureAccountScope } = await import('../src/services/AccountScope.js');
    const { capturePlaybackReference } = await import('../src/services/PlaybackReference.js');
    const { entry, store } = fixture(t, 'live');
    WatchHistoryService.getById.mock.restore();
    const binding = { ownerId: 'owner', styleId: 'style', sourceId: 'source', generation: 1 };
    const scope = new AccountScope({ storage: localStorage });
    scope.bind(binding, () => true);
    configureAccountScope(scope);
    t.after(() => configureAccountScope(null));
    WatchHistoryService.add(entry);
    let reference = capturePlaybackReference({ ...entry, url: LiveService.getStreamUrl(entry.contentId, 'ts') }, binding, Settings);
    const page = {
        constructor: { PAGE_ID: 'livetv' },
        isAccountCurrent: () => true,
        getState: () => ({ playingId: entry.contentId, fullscreen: true }),
        getRecoveryReference: () => reference,
    };
    assert.equal(savePlayback(page), true);
    assert.doesNotMatch(store.get('iptv_suspended_playback.owner'), /https?:|secret|example.invalid/);
    assert.equal(takePlayback().liveReference.extension, 'ts');
    reference = { ...reference, sourceId: 'other-source' };
    assert.equal(savePlayback(page), false);
    assert.equal(takePlayback(), null);
});

test('scoped Live history and recovery never derive the recorded URL before tune admission', async t => {
    const { AccountScope, configureAccountScope } = await import('../src/services/AccountScope.js');
    const { default: Router } = await import('../src/api/router.js');
    const { capturePlaybackReference } = await import('../src/services/PlaybackReference.js');
    const { entry } = fixture(t, 'live');
    WatchHistoryService.getById.mock.restore();
    const binding = { ownerId: 'owner', styleId: 'style', sourceId: 'source', generation: 1 };
    const scope = new AccountScope({ storage: localStorage });
    scope.bind(binding, () => true);
    configureAccountScope(scope);
    t.after(() => configureAccountScope(null));
    WatchHistoryService.add(entry);
    const reference = capturePlaybackReference(entry, binding, Settings);
    const build = t.mock.method(Router, 'stream');
    const page = {
        constructor: { PAGE_ID: 'player' }, isAccountCurrent: () => true,
        getRecoveryState: () => ({ historyId: entry.id, progressKey: entry.id, currentTime: 0, reference }),
    };
    assert.equal(WatchHistoryService.getById(entry.id).url, '');
    assert.equal(savePlayback(page), true);
    assert.equal(takePlayback().streamInfo.url, undefined);
    assert.equal(build.mock.callCount(), 0);
});

test('scoped sleep checkpoint preserves the deadline and suppresses expired cold replay', async t => {
    const { AccountScope, configureAccountScope } = await import('../src/services/AccountScope.js');
    const { entry } = fixture(t, 'movie');
    WatchHistoryService.getById.mock.restore();
    const scope = new AccountScope({ storage: localStorage });
    scope.bind({ ownerId: 'owner', styleId: 'style', sourceId: 'source', generation: 4 }, () => true);
    configureAccountScope(scope);
    t.after(() => configureAccountScope(null));
    const page = new PlayerPage();
    let now = Date.now();
    t.mock.method(Date, 'now', () => now);
    t.mock.method(page._player, 'isActive', () => true);
    t.mock.method(page._player, 'getCurrentTime', () => 40);
    const sleep = { value: 15, deadline: now + 60_000 };
    t.mock.method(page, 'getSleepCheckpoint', () => sleep);
    page._recordHistory({
        contentId: entry.contentId, contentType: 'movie', url: VodService.getStreamUrl(entry.contentId, 'mp4'),
    });
    assert.equal(savePlayback(page), true);
    now += 10_000;
    assert.deepEqual(takePlayback()?.streamInfo.sleepCheckpoint, sleep);
    assert.equal(savePlayback(page), true);
    now = sleep.deadline;
    assert.equal(takePlayback(), null);
    assert.equal(takePlayback(), null);
});

async function sleepRecoveryFixture(t) {
    const { AccountScope, configureAccountScope } = await import('../src/services/AccountScope.js');
    const { default: SleepTimer } = await import('../src/services/SleepTimer.js');
    const { entry, store } = fixture(t);
    WatchHistoryService.getById.mock.restore();
    const scope = new AccountScope({ storage: localStorage });
    scope.bind({ ownerId: 'owner-a', styleId: 'style-a', sourceId: 'source-a', generation: 1 }, () => true);
    configureAccountScope(scope);
    t.after(() => configureAccountScope(null));

    function player() {
        const page = new PlayerPage();
        page._recordHistory({ contentId: entry.contentId, contentType: entry.contentType, url: entry.url });
        const video = { ended: false, currentTime: 120, duration: 120 };
        Object.assign(page._player._els, { video });
        page._player._currentInfo = { url: entry.url };
        t.mock.method(page._player, 'isActive', () => !!page._player._currentInfo);
        t.mock.method(page._player, 'pause', () => true);
        t.mock.method(page._player, '_syncPlayState', () => {});
        t.mock.method(page._player, '_showOverlay', () => {});
        t.mock.method(page._player, '_renderSleep', () => {});
        const stop = t.mock.method(page._player, 'stop', () => { page._player._currentInfo = null; });
        page._player._accountCurrent = () => page.isAccountCurrent();
        page._player._sleep = new SleepTimer({ change: () => {}, expire: () => page._player._expireSleep() });
        page._player._sleep.start('end', false);
        return { page, video, stop };
    }
    globalThis.document = { hidden: false };
    t.after(() => { delete globalThis.document; });
    return { store, scope, player };
}

test('hide before the queued ended event never stages an already-ended VOD item', async t => {
    const { player } = await sleepRecoveryFixture(t);
    const { page, video, stop } = player();
    video.ended = true;
    document.hidden = true;
    page.onBackground();
    assert.ok(!savePlayback(page));
    page._player._handleEnded();
    assert.equal(stop.mock.callCount(), 1);
    assert.equal(takePlayback(), null);
});

test('an end event delivered after hide removes the same viewing session recovery marker', async t => {
    const { player, store } = await sleepRecoveryFixture(t);
    const { page, video, stop } = player();
    document.hidden = true;
    page.onBackground();
    assert.equal(savePlayback(page), true);
    assert.ok(store.has('iptv_suspended_playback.owner-a'));
    video.ended = true;
    page._player._handleEnded();
    assert.equal(stop.mock.callCount(), 1);
    assert.equal(takePlayback(), null);
});

test('late sleep expiry from another owner leaves the current recovery marker intact', async t => {
    const { player, scope, store } = await sleepRecoveryFixture(t);
    const old = player();
    document.hidden = true;
    old.page.onBackground();
    assert.equal(savePlayback(old.page), true);
    scope.bind({ ownerId: 'owner-b', styleId: 'style-b', sourceId: 'source-b', generation: 2 }, () => true);
    const active = player();
    assert.equal(savePlayback(active.page), true);
    const key = 'iptv_suspended_playback.owner-b';
    const marker = store.get(key);
    old.video.ended = true;
    old.page._player._handleEnded();
    assert.equal(store.get(key), marker);
    assert.equal(takePlayback().streamInfo.sleepCheckpoint.value, 'end');
});

test('late expiry cannot remove an identical marker staged by a replacement player', async t => {
    const now = Date.now();
    t.mock.method(Date, 'now', () => now);
    const { player, store } = await sleepRecoveryFixture(t);
    const old = player();
    const active = player();
    document.hidden = true;
    assert.equal(savePlayback(old.page), true);
    const key = 'iptv_suspended_playback.owner-a';
    const marker = store.get(key);
    assert.equal(savePlayback(active.page), true);
    assert.equal(store.get(key), marker);
    old.video.ended = true;
    old.page._player._handleEnded();
    assert.equal(store.get(key), marker);
    assert.equal(takePlayback().streamInfo.sleepCheckpoint.value, 'end');
});
