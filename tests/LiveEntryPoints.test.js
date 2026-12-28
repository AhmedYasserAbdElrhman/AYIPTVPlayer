import assert from 'node:assert/strict';
import test from 'node:test';
import LiveService from '../src/api/LiveService.js';
import LiveTVPage from '../src/pages/livetv/LiveTVPage.js';
import PlayerPage from '../src/pages/player/PlayerPage.js';
import WatchHistoryService from '../src/services/WatchHistoryService.js';

const channels = [
    { stream_id: 10, name: 'Ten', container_extension: 'ts' },
    { stream_id: 20, name: 'Twenty' },
];
const verified = { userInfo: { allowedOutputFormats: ['.M3U8', 'ts'] } };
const session = () => verified;

test('remote channel activation opens fullscreen once and CH changes the source in place', async t => {
    globalThis.document = { hidden: false };
    t.after(() => { delete globalThis.document; });
    const reader = { getSnapshot: () => ({ ready: true, saved: { 'live.openMode': 'fullscreen' } }) };
    const page = new LiveTVPage(undefined, reader, session);
    const el = { classList: { add() {} } };
    page._el = { infoName: {}, playerPanel: el, chList: { querySelectorAll: () => [] } };
    page._viewStreams = channels;
    t.mock.method(LiveService, 'getPlaybackStreams', async () => channels);
    page._region = 4;
    const load = t.mock.method(page._player, 'load', () => {});
    const enter = t.mock.method(page, '_goFullscreen', () => { page._isFS = true; });
    const history = t.mock.method(WatchHistoryService, 'add', () => {});
    await page._enter();
    await page._switchChannel(1);
    assert.equal(enter.mock.callCount(), 1);
    assert.equal(history.mock.callCount(), 2);
    assert.deepEqual(load.mock.calls.map(call => [call.arguments[0].mode, call.arguments[0].liveOutput.format]),
        [['mini', 'hls'], ['fullscreen', 'hls']]);
});

test('standalone live resolves current catalogue for a legacy URL or a favorite without history', async t => {
    globalThis.document = { hidden: false };
    t.after(() => { delete globalThis.document; });
    const reader = { getSnapshot: () => ({ ready: true, saved: {} }) };
    const page = new PlayerPage({ reader, liveSession: session });
    t.mock.method(LiveService, 'getStreams', async () => channels);
    const play = t.mock.method(page, '_preparePlayback', () => {});
    for (const url of [undefined, 'https://example.invalid/old.ts']) {
        await page._prepareLivePlayback({ contentType: 'live', contentId: '10', url });
    }
    assert.deepEqual(play.mock.calls.map(call => [call.arguments[0].liveOutput, call.arguments[0].url.endsWith('/10.m3u8')]),
        [[{ format: 'hls', reason: 'auto-hls' }, true], [{ format: 'hls', reason: 'auto-hls' }, true]]);
});

test('standalone live rejects late catalogue results after the owner changes', async t => {
    const reader = { getSnapshot: () => ({ ready: true, saved: {} }) };
    const page = new PlayerPage({ reader, liveSession: session });
    let release;
    t.mock.method(LiveService, 'getStreams', () => new Promise(resolve => { release = resolve; }));
    const play = t.mock.method(page, '_preparePlayback', () => {});
    const opening = page._prepareLivePlayback({ contentType: 'live', contentId: 10 });
    page._accountCurrent = () => false;
    release(channels);
    await opening;
    assert.equal(play.mock.callCount(), 0);
});

test('a locked or stale Live entry is rejected before URL construction', t => {
    const build = t.mock.method(LiveService, 'getStreamUrl', () => 'unexpected');
    assert.equal(LiveService.resolvePlayback({ stream_id: 10, is_locked: 1 },
        { current: () => true, session: session() }).reason, 'channel-unavailable');
    assert.equal(LiveService.resolvePlayback({ stream_id: 10 },
        { current: () => false, session: session() }).reason, 'channel-unavailable');
    assert.equal(build.mock.callCount(), 0);
});

test('an explicit conflict requires Auto consent and keeps the original preference', async t => {
    globalThis.document = { hidden: false };
    t.after(() => { delete globalThis.document; });
    const saved = Object.freeze({ 'live.output': 'ts' });
    const reader = { getSnapshot: () => ({ ready: true, saved }) };
    const page = new PlayerPage({ reader, liveSession: session });
    t.mock.method(LiveService, 'getStreams', async () => channels);
    const blocked = t.mock.method(page, '_showLiveBlocked', () => {});
    const play = t.mock.method(page, '_preparePlayback', () => {});
    await page._prepareLivePlayback({ contentType: 'live', contentId: 10 });
    assert.equal(play.mock.callCount(), 0);
    const [decision, consent] = blocked.mock.calls[0].arguments;
    assert.deepEqual(decision, { reason: 'ts-unverified', autoAvailable: true });
    await consent();
    assert.equal(play.mock.calls[0].arguments[0].liveOutput.reason, 'auto-once');
    assert.equal(saved['live.output'], 'ts');
});

test('activating a denied channel repeatedly never consents to Auto', async t => {
    globalThis.document = { hidden: false };
    t.after(() => { delete globalThis.document; });
    const reader = { getSnapshot: () => ({ ready: true, saved: { 'live.output': 'ts' } }) };
    const page = new LiveTVPage(undefined, reader, session);
    page._el = { infoName: {}, playerPanel: { classList: { add() {} } }, chList: { querySelectorAll: () => [] } };
    page._viewStreams = channels;
    t.mock.method(LiveService, 'getPlaybackStreams', async () => channels);
    t.mock.method(page, '_focusTo', () => {});
    t.mock.method(WatchHistoryService, 'add', () => {});
    const load = t.mock.method(page._player, 'load', () => {});
    await page._activateChannel(channels[0]);
    await page._activateChannel(channels[0]);
    assert.equal(load.mock.callCount(), 0);
    await page._useAutoOnce();
    assert.equal(load.mock.callCount(), 1);
});

test('Auto consent on blocked CH preserves fullscreen from the original tune intent', async t => {
    globalThis.document = { hidden: false };
    t.after(() => { delete globalThis.document; });
    const reader = { getSnapshot: () => ({ ready: true, saved: { 'live.output': 'ts', 'live.openMode': 'mini' } }) };
    const page = new LiveTVPage(undefined, reader, session);
    page._el = { infoName: {}, playerPanel: { classList: { add() {} } }, chList: { querySelectorAll: () => [] } };
    page._viewStreams = channels;
    t.mock.method(LiveService, 'getPlaybackStreams', async () => channels);
    page._playingId = 10;
    page._isFS = true;
    t.mock.method(page, '_focusTo', () => {});
    t.mock.method(WatchHistoryService, 'add', () => {});
    t.mock.method(page, '_goBack', () => { page._isFS = false; });
    const fullscreen = t.mock.method(page, '_goFullscreen', () => {});
    const load = t.mock.method(page._player, 'load', () => {});
    await page._switchChannel(1);
    assert.equal(load.mock.callCount(), 0);
    await page._useAutoOnce();
    assert.equal(load.mock.callCount(), 1);
    assert.equal(fullscreen.mock.callCount(), 1);
});

test('playback catalogue bypasses warm Home data and reuses an active fetch', async t => {
    const { default: client } = await import('../src/api/XtreamClient.js');
    LiveService.clearCache();
    t.after(() => LiveService.clearCache());
    let resolve;
    const request = t.mock.method(client, 'execute', async () => channels);
    assert.deepEqual(await LiveService.getStreams(), channels);
    request.mock.mockImplementation(() => new Promise(fulfill => { resolve = fulfill; }));
    const first = LiveService.getPlaybackStreams();
    const second = LiveService.getPlaybackStreams();
    resolve([{ ...channels[1], is_locked: 1 }]);
    assert.deepEqual(await first, await second);
    assert.equal((await first)[0].is_locked, 1);
    assert.equal(request.mock.callCount(), 2);
});

test('standalone Auto rechecks access after the provider locks the channel while consent is pending', async t => {
    globalThis.document = { hidden: false };
    t.after(() => { delete globalThis.document; });
    const reader = { getSnapshot: () => ({ ready: true, saved: { 'live.output': 'ts' } }) };
    const page = new PlayerPage({ reader, liveSession: session });
    let catalogue = channels;
    t.mock.method(LiveService, 'getPlaybackStreams', async () => catalogue);
    const blocked = t.mock.method(page, '_showLiveBlocked', () => {});
    const load = t.mock.method(page, '_preparePlayback', () => {});
    await page._prepareLivePlayback({ contentType: 'live', contentId: 10 });
    catalogue = [{ ...channels[0], is_locked: 1 }];
    await blocked.mock.calls[0].arguments[1]();
    assert.equal(load.mock.callCount(), 0);
    assert.equal(blocked.mock.calls.at(-1).arguments[0].reason, 'channel-unavailable');
});

test('embedded CH rechecks the currently listed channel after removal', async t => {
    globalThis.document = { hidden: false };
    t.after(() => { delete globalThis.document; });
    const reader = { getSnapshot: () => ({ ready: true, saved: {} }) };
    const page = new LiveTVPage(undefined, reader, session);
    page._el = { infoName: {}, playerPanel: { classList: { add() {} } }, chList: { querySelectorAll: () => [] } };
    page._viewStreams = channels;
    page._playingId = 10;
    t.mock.method(LiveService, 'getPlaybackStreams', async () => [channels[0]]);
    const status = t.mock.method(page, '_setOutputInfo', () => {});
    const load = t.mock.method(page._player, 'load', () => {});
    t.mock.method(WatchHistoryService, 'add', () => {});
    await page._switchChannel(1);
    assert.equal(load.mock.callCount(), 0);
    assert.equal(status.mock.calls.at(-1).arguments[0].reason, 'channel-unavailable');
});

test('a superseded embedded lookup cannot retune after the latest selection', async t => {
    globalThis.document = { hidden: false };
    t.after(() => { delete globalThis.document; });
    const reader = { getSnapshot: () => ({ ready: true, saved: {} }) };
    const page = new LiveTVPage(undefined, reader, session);
    page._el = { infoName: {}, playerPanel: { classList: { add() {} } }, chList: { querySelectorAll: () => [] } };
    page._viewStreams = channels;
    let release;
    t.mock.method(LiveService, 'getPlaybackStreams', () => new Promise(resolve => { release ??= resolve; })
        .then(() => channels));
    // Feed both simultaneous provider checks with the same in-flight promise.
    const shared = LiveService.getPlaybackStreams();
    LiveService.getPlaybackStreams.mock.mockImplementation(() => shared);
    const load = t.mock.method(page._player, 'load', () => {});
    const record = t.mock.method(WatchHistoryService, 'add', () => {});
    const first = page._activateChannel(channels[0]);
    const second = page._activateChannel(channels[1]);
    release();
    await Promise.all([first, second]);
    assert.equal(page._playingId, 20);
    assert.equal(load.mock.callCount(), 1);
    assert.equal(record.mock.callCount(), 1);
});

for (const interruption of ['background', 'back']) {
    test('canceling a pending Live availability check via ' + interruption + ' restores the stable status', async t => {
        const { default: navigation } = await import('../src/utils/WebOSBackHandler.js');
        globalThis.document = { hidden: false };
        t.after(() => { delete globalThis.document; });
        t.mock.method(navigation, 'requestBack', () => {});
        const reader = { getSnapshot: () => ({ ready: true, saved: {} }) };
        const page = new LiveTVPage(undefined, reader, session);
        const outputStatus = {};
        page._el = { outputStatus, outputAuto: {} };
        page._viewStreams = channels;
        if (interruption === 'back') {
            page._isFS = true;
            page._playingId = 10;
            page._setOutputInfo({ format: 'hls', reason: 'auto-hls' }, null);
        }
        const stable = outputStatus.textContent ?? '';
        let release;
        t.mock.method(LiveService, 'getPlaybackStreams', () => new Promise(resolve => { release = resolve; }));
        const play = t.mock.method(page._player, 'load', () => {});
        const request = interruption === 'back' ? page._switchChannel(1) : page._activateChannel(channels[0]);
        assert.match(outputStatus.textContent, /Checking channel/);
        if (interruption === 'back') page._goBack();
        else {
            page.onBackground();
            page.onForeground();
        }
        assert.equal(outputStatus.textContent, stable);
        release(channels);
        await request;
        assert.equal(outputStatus.textContent, stable);
        assert.equal(play.mock.callCount(), 0);
        assert.equal(page._playingId, interruption === 'back' ? 10 : null);
    });
}

test('a malformed warm response remains retryable while a provider access denial is definitive', async t => {
    const { default: client } = await import('../src/api/XtreamClient.js');
    LiveService.clearCache();
    t.after(() => LiveService.clearCache());
    let reply;
    const fetch = t.mock.method(client, 'execute', () => new Promise((resolve, reject) => { reply = { resolve, reject }; }));
    const options = { session: session(), current: () => true, output: 'hls' };
    const home = LiveService.getStreams();
    const fresh = LiveService.checkReopen(10, options);
    reply.resolve({ unexpected: true });
    assert.deepEqual(await home, []);
    assert.deepEqual(await fresh, { reason: 'catalogue-unavailable', retryable: true });
    assert.equal(fetch.mock.callCount(), 1);

    const denied = LiveService.checkReopen(10, options);
    reply.reject(Object.assign(new Error('fixture provider denied access'), { statusCode: 403 }));
    assert.deepEqual(await denied, { reason: 'channel-unavailable' });
    assert.equal(fetch.mock.callCount(), 2);
});

test('standalone Live return waits and resumes only through the offered action', async t => {
    globalThis.document = { hidden: false };
    t.after(() => { delete globalThis.document; });
    const reader = { getSnapshot: () => ({ ready: true, effective: { 'live.onReturn': 'wait' } }) };
    const page = new PlayerPage({ reader, liveSession: session });
    const info = { contentType: 'live', contentId: '10' };
    page._suspendedLiveTune = { info, autoOnce: false };
    const play = t.mock.method(page, '_prepareLivePlayback', async () => {});
    const status = t.mock.method(page, '_showLiveBlocked', () => {});
    page.onForeground();
    assert.equal(play.mock.callCount(), 0);
    const [notice, confirm] = status.mock.calls[0].arguments;
    assert.equal(notice.reason, 'wait-for-ok');
    globalThis.document.hidden = true;
    confirm();
    assert.equal(play.mock.callCount(), 0);
    globalThis.document.hidden = false;
    confirm();
    confirm();
    assert.equal(play.mock.callCount(), 1);
    assert.equal(play.mock.calls[0].arguments[0], info);
});

test('a denied explicit embedded reopen releases the old source', async t => {
    globalThis.document = { hidden: false };
    t.after(() => { delete globalThis.document; });
    const reader = { getSnapshot: () => ({ ready: true, effective: {}, saved: {} }) };
    const page = new LiveTVPage(undefined, reader, session);
    page._el = { infoName: {}, playerPanel: { classList: { add() {} } }, chList: { querySelectorAll: () => [] } };
    t.mock.method(WatchHistoryService, 'add', () => {});
    const load = t.mock.method(page._player, 'load', () => {});
    const stop = t.mock.method(page, '_stop', () => {});
    t.mock.method(LiveService, 'getPlaybackChannel', async () => ({ reason: 'channel-unavailable' }));
    assert.equal(page._play(channels[0]), true);
    await load.mock.calls[0].arguments[0].reopenLive('hls');
    assert.equal(load.mock.callCount(), 1);
    assert.equal(stop.mock.callCount(), 1);
});

test('an active standalone return puts consent in the fullscreen player', t => {
    globalThis.document = { hidden: false };
    t.after(() => { delete globalThis.document; });
    const reader = { getSnapshot: () => ({ ready: true, effective: { 'live.onReturn': 'wait' } }) };
    const page = new PlayerPage({ reader, liveSession: session });
    page._suspendedLiveTune = { info: { contentType: 'live', contentId: '10' }, record: false };
    t.mock.method(page._player, 'isActive', () => true);
    const wait = t.mock.method(page._player, 'waitForLive', () => {});
    t.mock.method(page, '_showLiveBlocked', () => {});
    page.onForeground();
    assert.equal(wait.mock.callCount(), 1);
    assert.equal(typeof wait.mock.calls[0].arguments[0], 'function');
});

test('standalone explicit reopen uses the active sleep checkpoint and carries consent', async t => {
    globalThis.document = { hidden: false };
    t.after(() => { delete globalThis.document; });
    const page = new PlayerPage({ reader: { getSnapshot: () => ({ ready: true, effective: {} }) }, liveSession: session });
    t.mock.method(LiveService, 'getPlaybackChannel', async () => ({ channel: channels[0] }));
    const request = t.mock.method(page, '_preparePlayback', () => {});
    const recoveredSleep = { value: 15, deadline: Date.now() + 60_000 };
    const activeSleep = { value: 'off', deadline: null };
    t.mock.method(page._player, 'getSleepCheckpoint', () => activeSleep);
    await page._prepareLivePlayback({ contentType: 'live', contentId: '10', sleepCheckpoint: recoveredSleep });
    const reopen = request.mock.calls[0].arguments[0].reopenLive;
    await reopen('hls');
    const [info, , , record] = request.mock.calls[1].arguments;
    assert.equal(info.sleepCheckpoint, activeSleep);
    assert.equal(info.liveOutput.reason, 'channel-preference');
    assert.equal(record, false);
});

test('verified synthetic alternate passes later admission in embedded and standalone players', async t => {
    globalThis.document = { hidden: false };
    t.after(() => { delete globalThis.document; });
    const reader = {
        getSnapshot: () => ({ ready: true, effective: { 'live.alternate': true }, saved: {} }),
        listSections: () => [{ items: [{ id: 'live.output', allowed: ['auto', 'hls', 'ts'] }] }],
    };
    const embedded = new LiveTVPage(undefined, reader, session);
    embedded._el = { infoName: {}, playerPanel: { classList: { add() {} } }, chList: { querySelectorAll: () => [] } };
    const mini = t.mock.method(embedded._player, 'load', () => {});
    const standalone = new PlayerPage({ reader, liveSession: session });
    const full = t.mock.method(standalone, '_preparePlayback', () => {});
    t.mock.method(LiveService, 'getPlaybackStreams', async () => channels);
    assert.equal(embedded._play(channels[1], false), true);
    await standalone._prepareLivePlayback({ contentType: 'live', contentId: '20' });
    for (const mock of [mini, full]) {
        const info = mock.mock.calls[0].arguments[0];
        assert.equal(info.liveOutput.format, 'hls');
        const alternate = await info.resolveAlternate(() => true);
        assert.equal(alternate.format, 'ts');
        assert.equal((await info.authorizeReopen(() => true, 'ts')).format, 'ts');
    }
});
