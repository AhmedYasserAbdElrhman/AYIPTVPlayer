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

test('a removed restored channel leaves the list safe with a localized reason', t => {
    globalThis.localStorage = { getItem: () => null };
    t.after(() => { delete globalThis.localStorage; });
    const page = fixture(t, [10, 20]);
    page._liveSession = () => ({});
    const status = t.mock.method(page, '_setOutputInfo', () => {});
    page._restoreState = { activeCat: '4', region: 4, focusedId: 20, playingId: 30, fullscreen: true };
    page._applyRestoredState();
    assert.equal(page._playingId, null);
    assert.equal(page._isFS, false);
    assert.equal(page._viewStreams[page._chIdx].stream_id, 20);
    assert.deepEqual(status.mock.calls[0].arguments, [{ reason: 'channel-unavailable' }, null]);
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
