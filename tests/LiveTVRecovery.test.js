import assert from 'node:assert/strict';
import test from 'node:test';
import LiveTVPage from '../src/pages/livetv/LiveTVPage.js';

function fixture(t, ids) {
    const page = new LiveTVPage();
    page._allStreams = ids.map(stream_id => ({ stream_id, name: 'TV ' + stream_id, category_id: 4 }));
    page._buildIndex();
    page._catEls = ['__all__', '4'].map(cid => ({ dataset: { cid }, style: {} }));
    page._catNameLC = ['all', 'news'];
    page._el = {
        catSearch: {}, chSearch: {}, catList: {}, chList: {}, catEmpty: { style: {} },
    };
    t.mock.method(page, '_renderCh', offset => { page._el.chList.scrollTop = offset; });
    t.mock.method(page, '_play', stream => { page._playingId = stream.stream_id; return true; });
    t.mock.method(page, '_goFullscreen', () => { page._isFS = true; });
    t.mock.method(page, '_focusTo', region => { page._region = region; });
    return page;
}

for (const fullscreen of [false, true]) {
    test('restoring live ' + (fullscreen ? 'Fullscreen' : 'mini') + ' keeps focus distinct from playback after reordering', t => {
        globalThis.localStorage = { getItem: () => null };
        t.after(() => { delete globalThis.localStorage; });
        const first = fixture(t, [10, 20, 30]);
        first._restoreState = {
            activeCat: '4', catIdx: 0, chIdx: 1, region: 4, catQ: 'news', chQ: 'TV',
            playingId: 30, fullscreen, catScrollTop: 12, chScrollTop: 84,
        };
        first._applyRestoredState();
        const fresh = fixture(t, [20, 30, 10]);
        fresh._restoreState = JSON.parse(JSON.stringify(first.getState()));
        fresh._applyRestoredState();
        assert.equal(fresh._viewStreams[fresh._chIdx].stream_id, 20);
        assert.equal(fresh._playingId, 30);
        assert.equal(fresh._play.mock.callCount(), 1);
        assert.equal(fresh._play.mock.calls[0].arguments[1], false);
        assert.equal(fresh._isFS, fullscreen);
        assert.equal(fresh._el.catSearch.value, 'news');
        assert.equal(fresh._el.chSearch.value, 'TV');
        assert.equal(fresh._activeCat, '4');
        assert.equal(fresh._el.chList.scrollTop, 84);
        assert.equal(fresh._el.catList.scrollTop, 12);
    });
}

test('suspending while the replacement catalogue loads keeps the pending live selection', () => {
    const page = new LiveTVPage();
    const state = { activeCat: '4', chIdx: 12, chQ: 'TV', playingId: 30, fullscreen: true };
    page._restoreState = state;
    page.onBackground();
    assert.deepEqual(page.getState(), state);
});

test('a removed restored channel leaves the list safe with a localized reason', async t => {
    const { default: service } = await import('../src/api/LiveService.js');
    t.mock.method(service, 'getRecoveryChannel', async () => ({ reason: 'channel-unavailable' }));
    globalThis.localStorage = { getItem: () => null };
    t.after(() => { delete globalThis.localStorage; });
    const page = fixture(t, [10, 20]);
    const session = {};
    page._liveSession = () => session;
    const status = t.mock.method(page, '_setOutputInfo', () => {});
    page._restoreState = { activeCat: '4', region: 4, focusedId: 20, playingId: 30, fullscreen: true };
    await page._applyRestoredState();
    assert.equal(page._playingId, null);
    assert.equal(page._isFS, false);
    assert.equal(page._viewStreams[page._chIdx].stream_id, 20);
    assert.deepEqual(status.mock.calls.at(-1).arguments, [{ reason: 'channel-unavailable' }, null]);
});

test('channel switching wraps in the filtered list and skips singleton loads', async t => {
    const page = new LiveTVPage(undefined, { getSnapshot: () => ({ effective: { 'live.wrap': true } }) }, () => ({}));
    page._viewStreams = [{ stream_id: 20 }, { stream_id: 10 }];
    page._playingId = 10;
    const tune = t.mock.method(page, '_requestTune', async () => true);
    await page._switchChannel(1);
    assert.equal(tune.mock.calls[0]?.arguments[0].stream_id, 20);
    page._viewStreams = [{ stream_id: 20 }];
    await page._switchChannel(-1);
    assert.equal(tune.mock.callCount(), 1);
});

test('recreated Live preview waits for OK before calling playback', t => {
    globalThis.localStorage = { getItem: () => null };
    t.after(() => { delete globalThis.localStorage; });
    const page = fixture(t, [10, 20]);
    page._liveSession = () => ({});
    page._reader = { getSnapshot: () => ({ effective: { 'live.onReturn': 'wait' } }) };
    page._restoreState = { activeCat: '4', region: 4, focusedId: 20, playingId: 10, fullscreen: true };
    page._applyRestoredState();
    assert.equal(page._play.mock.callCount(), 0);
    assert.equal(page.getState().playingId, 10);
});

test('an interrupted cold Live admission retains the channel for the next suspension', async t => {
    globalThis.document = { hidden: false };
    t.after(() => { delete globalThis.document; });
    const { default: service } = await import('../src/api/LiveService.js');
    const page = new LiveTVPage(undefined, { getSnapshot: () => ({ ready: true, effective: {} }) }, () => session);
    const session = {};
    const reference = { channel: 10 };
    const wait = page._returnTune = { stream: { stream_id: 10 }, fullscreen: true, reference };
    let resolve;
    const lookup = t.mock.method(service, 'getPlaybackChannel', () => new Promise(complete => { resolve = complete; }));
    const resumed = page._resumeReturnedTune();
    globalThis.document.hidden = true;
    page.onBackground();
    assert.equal(page.getState().playingId, 10);
    assert.equal(page.getRecoveryReference(), reference);
    resolve({ channel: wait.stream });
    await resumed;
    assert.equal(lookup.mock.callCount(), 1);
    assert.equal(page._returnTune, wait);
});

test('cold Live retains and refocuses Reconnect after temporary admission failure and another wake', async t => {
    globalThis.document = { hidden: false, documentElement: {} };
    t.after(() => { delete globalThis.document; });
    const { default: service } = await import('../src/api/LiveService.js');
    const session = {};
    const reader = { getSnapshot: () => ({ ready: true, effective: { 'live.onReturn': 'wait' } }) };
    const page = new LiveTVPage(undefined, reader, () => session);
    const returned = { stream: { stream_id: 10 }, fullscreen: true, reference: { channel: 10 } };
    page._returnTune = returned;
    page._viewStreams = [{ stream_id: 20 }];
    page._el = { outputAuto: {}, outputStatus: {} };
    t.mock.method(page, '_focusTo', region => { page._region = region; });
    const ids = [];
    t.mock.method(service, 'getPlaybackChannel', async id => {
        ids.push(id);
        return { reason: 'catalogue-unavailable', retryable: true };
    });
    page.onForeground();
    assert.equal(page._region, 7);
    await page._enter();
    assert.deepEqual(ids, [10]);
    assert.equal(page.getState().playingId, 10);
    assert.equal(page._el.outputAuto.hidden, false);
    assert.equal(page._region, 7);
    page._region = 4;
    globalThis.document.hidden = true;
    page.onBackground();
    globalThis.document.hidden = false;
    page.onForeground();
    assert.equal(page._region, 7);
    assert.deepEqual(ids, [10]);
    await page._enter();
    assert.deepEqual(ids, [10, 10]);
});

test('a hidden Live category does not remove an admitted channel from recovery', async t => {
    globalThis.localStorage = { getItem: () => null };
    globalThis.document = { hidden: false, documentElement: {} };
    t.after(() => { delete globalThis.localStorage; delete globalThis.document; });
    const { default: service } = await import('../src/api/LiveService.js');
    const { default: history } = await import('../src/services/WatchHistoryService.js');
    const { default: favourites } = await import('../src/services/FavouritesService.js');
    const page = fixture(t, []);
    const channels = [
        { stream_id: 10, name: 'Synthetic hidden channel', category_id: 4 },
        { stream_id: 20, name: 'Synthetic visible channel', category_id: 5 },
        { stream_id: 30, name: 'Synthetic locked-group channel', category_id: 6 },
        { stream_id: 40, name: 'Synthetic locked channel', category_id: 5, is_locked: 1 },
    ];
    const groups = [{ category_id: 4 }, { category_id: 5 }, { category_id: 6, locked: 1 }];
    const watched = [{ contentId: 10, contentType: 'live' }];
    const saved = [{ id: 'live:10', type: 'live' }];
    t.mock.method(history, 'getRecent', () => watched);
    t.mock.method(favourites, 'getAll', () => saved);
    t.mock.method(service, 'getPlaybackStreams', async () => channels);
    t.mock.method(service, 'getCategories', async () => groups);
    const { default: client } = await import('../src/api/XtreamClient.js');
    t.mock.method(client, 'execute', async ({ action }) => action === 'get_live_categories' ? groups : channels);
    const unavailable = t.mock.method(page, '_setOutputInfo', () => {});
    t.mock.method(page, '_renderCats', () => {
        page._catEls = ['__all__', ...page._cats.map(group => String(group.category_id))]
            .map(cid => ({ dataset: { cid }, style: {} }));
        page._catNameLC = page._catEls.map(el => el.dataset.cid);
    });
    const session = {};
    page._liveSession = () => session;
    page._browse = { values: { 'browse.hiddenCategories.live': '4' } };
    page._el.count = {};
    page._restoreState = { activeCat: '4', region: 4, playingId: 10, focusedId: 20, fullscreen: true };
    await page._loadData();
    assert.deepEqual(page._viewStreams, [channels[1]]);
    assert.deepEqual(page._lastWatchedList, []);
    assert.deepEqual(page._favChannelList, []);
    assert.deepEqual(watched, [{ contentId: 10, contentType: 'live' }]);
    assert.deepEqual(saved, [{ id: 'live:10', type: 'live' }]);
    assert.equal(page._play.mock.callCount(), 1);
    assert.deepEqual(page._play.mock.calls[0].arguments.slice(0, 4), [channels[0], false, false, true]);
    assert.equal(page._isFS, true);
    for (const playingId of [30, 40]) {
        page._isFS = false;
        page._restoreState = { playingId, region: 4 };
        await page._loadData();
    }
    assert.equal(page._play.mock.callCount(), 1);
    assert.deepEqual(unavailable.mock.calls.map(call => call.arguments[0]?.reason), [
        'channel-loading', 'channel-loading', 'channel-unavailable', 'channel-loading', 'channel-unavailable',
    ]);
});

test('legacy Live catalogue retains provider groups and channels before existing tune checks', async t => {
    globalThis.localStorage = { getItem: () => null };
    globalThis.document = { documentElement: {} };
    t.after(() => { delete globalThis.localStorage; delete globalThis.document; });
    const { default: service } = await import('../src/api/LiveService.js');
    const page = fixture(t, []);
    const groups = [{ category_id: 4, is_locked: 1 }];
    const channels = [{ stream_id: 10, name: 'Synthetic channel', category_id: 4, locked: true }];
    t.mock.method(service, 'getCategories', async () => groups);
    t.mock.method(service, 'getStreams', async () => channels);
    t.mock.method(page, '_renderCats', () => {});
    page._el.count = {};
    await page._loadData();
    assert.equal(page._cats, groups);
    assert.equal(page._viewStreams, channels);
    assert.equal(page._play.mock.callCount(), 0);
});

test('restored scoped Live playback never opens a source from a warm or failed timed browse refresh', async t => {
    const { configureAccountScope } = await import('../src/services/AccountScope.js');
    const { default: service } = await import('../src/api/LiveService.js');
    const session = {};
    configureAccountScope({
        capture: () => session, isCurrent: value => value === session, dispose() {},
        bridge: { reader: { getSnapshot: () => ({ ready: true, effective: { 'catalogue.refresh': '6-hours', 'network.apiRetries': 0 } }) } },
    });
    globalThis.document = { hidden: false, documentElement: {} };
    const originalFetch = globalThis.fetch;
    service.clearCache();
    t.after(() => {
        service.clearCache(); configureAccountScope(null);
        delete globalThis.document; globalThis.fetch = originalFetch;
    });
    const before = [{ stream_id: 10, category_id: 4, name: 'Fixture channel' }];
    let now = 100;
    t.mock.method(Date, 'now', () => now);
    const groups = [{ category_id: 4 }];
    let phase = 'warm';
    const fetch = globalThis.fetch = t.mock.fn(async url => {
        const category = url.includes('get_live_categories');
        if (phase === 'warm') return new Response(JSON.stringify(category ? groups : before));
        if (phase === 'locked') return new Response(JSON.stringify(category ? [{ category_id: 4, locked: 1 }] : before));
        return new Response(null, { status: 503 });
    });
    await service.getStreams();

    for (const status of ['locked', 'offline']) {
        phase = status;
        if (status === 'offline') now += 6 * 3_600_000;
        const page = fixture(t, []);
        page._liveSession = () => session;
        page._reader = { getSnapshot: () => ({ ready: true, effective: {} }) };
        page._browse = { values: {} };
        page._el.count = {};
        page._restoreState = { playingId: 10, region: 4, fullscreen: true };
        t.mock.method(page, '_renderCats', () => {});
        await page._loadData();
        assert.equal(page._play.mock.callCount(), 0);
        assert.equal(page._isFS, false);
    }
    assert.equal(fetch.mock.callCount(), 8);
    assert.ok(fetch.mock.calls.every(call => call.arguments[1].cache === 'no-store'));
});

test('hide cancels a fresh restoration and preserves intent while Back cancels the resumed lookup', async t => {
    globalThis.document = { hidden: false, documentElement: {} };
    t.after(() => { delete globalThis.document; });
    const { default: service } = await import('../src/api/LiveService.js');
    const page = fixture(t, [10]);
    const session = {};
    page._liveSession = () => session;
    page._reader = { getSnapshot: () => ({ ready: true, effective: {} }) };
    const requests = [];
    t.mock.method(service, 'getRecoveryChannel', (id, options) => new Promise(resolve => requests.push({ id, options, resolve })));
    page._restoreState = { playingId: 10, region: 4, fullscreen: true };
    const started = page._applyRestoredState();
    assert.equal(requests.length, 1);
    globalThis.document.hidden = true;
    page.onBackground();
    assert.equal(requests[0].options.signal.aborted, true);
    assert.equal(page.getState().playingId, 10);
    requests[0].resolve({ channel: { stream_id: 10 } });
    await started;
    assert.equal(page._play.mock.callCount(), 0);

    globalThis.document.hidden = false;
    page.onForeground();
    assert.equal(requests.length, 2);
    page.onHistoryBack({ fullscreen: false });
    assert.equal(requests[1].options.signal.aborted, true);
    requests[1].resolve({ channel: { stream_id: 10 } });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(page.getState().playingId, null);
    assert.equal(page._play.mock.callCount(), 0);
    assert.equal(page._isFS, false);
});

test('wait-for-OK restoration requires the fresh output container and honors sleep expiry', async t => {
    const { configureAccountScope } = await import('../src/services/AccountScope.js');
    const { default: service } = await import('../src/api/LiveService.js');
    const binding = { ownerId: 'fixture-owner', sourceId: 'fixture-source', styleId: 'fixture-style', generation: 1 };
    configureAccountScope({ capture: () => binding, isCurrent: entry => entry === binding,
        storage: { getItem: () => null }, dispose() {} });
    globalThis.document = { hidden: false, documentElement: {} };
    t.after(() => { configureAccountScope(null); delete globalThis.document; });
    let now = 100;
    t.mock.method(Date, 'now', () => now);
    const requests = [];
    t.mock.method(service, 'getRecoveryChannel', (id, options) => new Promise(resolve => requests.push({ id, options, resolve })));
    const session = { userInfo: { allowedOutputFormats: ['hls'] } };
    const channel = { stream_id: 10, name: 'Fixture channel', container_extension: 'm3u8', category_id: 4 };
    for (const [extension, expire, shouldLoad] of [['ts', false, false], ['m3u8', true, false], ['m3u8', false, true]]) {
        const page = fixture(t, [10]);
        page._play.mock.restore();
        page._liveSession = () => session;
        page._reader = { getSnapshot: () => ({ ready: true, effective: { 'live.onReturn': 'wait' } }) };
        page._el.infoName = {};
        page._el.playerPanel = { classList: { add() {} } };
        page._el.chList.querySelectorAll = () => [];
        const load = t.mock.method(page._player, 'load', () => {});
        const expired = t.mock.method(page._player, 'stopExpiredRecovery', () => {});
        const reference = { type: 'live', ownerId: binding.ownerId, sourceId: binding.sourceId, mediaId: '10', extension };
        page._restoreState = { playingId: 10, region: 4, fullscreen: true };
        page._recoveryReference = reference;
        page._restoreSleep = { value: 15, deadline: now + 100 };
        const count = requests.length;
        await page._applyRestoredState();
        assert.equal(requests.length, count);
        assert.equal(page.getRecoveryReference(), reference);
        const confirmed = page._resumeReturnedTune();
        assert.equal(requests.length, count + 1);
        if (expire) now += 100;
        requests.at(-1).resolve({ channel });
        await confirmed;
        assert.equal(load.mock.callCount(), shouldLoad ? 1 : 0);
        assert.equal(expired.mock.callCount(), expire ? 1 : 0);
        assert.equal(page._isFS, shouldLoad);
        if (shouldLoad) assert.match(load.mock.calls[0].arguments[0].url, /\.m3u8$/);
    }
});
