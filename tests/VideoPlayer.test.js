import assert from 'node:assert/strict';
import test from 'node:test';
import VideoPlayer from '../src/components/VideoPlayer/VideoPlayer.js';

const episode = 'https://example.invalid/episode.mkv?token=demo';

function setup(t) {
    const player = new VideoPlayer();
    const loads = [];
    const timers = new Map();
    t.mock.method(globalThis, 'setTimeout', (fn, delay) => {
        timers.set(fn, delay);
        return fn;
    });
    t.mock.method(globalThis, 'clearTimeout', id => timers.delete(id));
    const video = Object.assign(new EventTarget(), {
        currentTime: 714, duration: 2360, readyState: 4, error: null,
        buffered: { length: 1, start: () => 701, end: () => 740 },
        load() {
            loads.push(this.src);
            this.currentTime = 0;
            this.error = null;
        },
        play: async () => {},
        pause() {},
    });
    const el = { classList: { remove() {}, add() {}, toggle() {} }, style: {} };
    player._els = { video, root: el, errorWrap: el, errorText: {}, timeTotal: {}, progressFill: el, timeCurrent: {} };
    player._isMounted = true;
    player._currentInfo = { url: episode };
    t.mock.method(player, '_isWebOSHttp', () => true);
    player._bindVideoEvents();
    function fail(code) {
        video.error = { code };
        video.dispatchEvent(new Event('error'));
    }
    function retry() {
        assert.deepEqual([...timers.values()], [2000]);
        const [callback] = timers.keys();
        timers.delete(callback);
        callback();
        video.dispatchEvent(new Event('loadedmetadata'));
    }
    return { player, video, loads, timers, fail, retry };
}

test('remote and Continue use native seeking even outside the buffer', t => {
    const { player, video, loads, timers } = setup(t);
    player._seek(-30);
    assert.equal(video.currentTime, 684);
    player._seek(10);
    assert.equal(video.currentTime, 694);
    player.seekTo(100);
    assert.equal(video.currentTime, 100);
    player._seek(-200);
    assert.equal(video.currentTime, 0);
    assert.deepEqual(loads, []);
    assert.equal(timers.size, 0);
});

test('webOS retries a source failure at startup and during playback', t => {
    const { player, video, loads, fail, retry } = setup(t);
    video.currentTime = 0;
    video.readyState = 0;
    fail(4);
    assert.doesNotMatch(player._els.errorText.textContent, /not supported/i);
    retry();
    video.readyState = 4;
    video.dispatchEvent(new Event('playing'));
    video.currentTime = 120;
    video.readyState = 2; // Already decoded some video before the source error.
    fail(4);
    retry();
    assert.equal(video.currentTime, 120);
    assert.deepEqual(loads, [episode, episode]);
});

for (const code of [2, 4]) {
    test('seek failure ' + code + ' retries the original URL and restores the target', t => {
        const { player, video, loads, fail, retry } = setup(t);
        player.seekTo(654);
        video.currentTime = 0; // The decoder lost its position on error.
        fail(code);
        retry();
        assert.deepEqual(loads, [episode]);
        assert.equal(video.currentTime, 654);
    });
}

test('metadata alone does not reset the retry budget, then OK retries manually', t => {
    const { player, video, loads, timers, fail, retry } = setup(t);
    video.readyState = 0;
    for (let i = 0; i < 2; i++) {
        fail(4);
        retry();
    }
    fail(4);
    assert.equal(timers.size, 0);
    assert.match(player._els.errorText.textContent, /OK to retry/);
    player._onKeyDown({ key: 'Enter', preventDefault() {}, stopPropagation() {} });
    assert.deepEqual(loads, [episode, episode, episode]);
});

test('a recovered stream cancels its scheduled retry without blocking later errors', t => {
    const { video, timers, fail, retry } = setup(t);
    fail(4);
    video.error = null;
    video.dispatchEvent(new Event('loadedmetadata'));
    assert.equal(timers.size, 0);
    video.dispatchEvent(new Event('playing'));
    fail(2);
    retry();
});

test('a failed seek cannot save an unconfirmed position as watched', t => {
    const { player, video, timers, fail } = setup(t);
    player.seekTo(2340);
    video.seeking = true;
    assert.notEqual(player.getCurrentTime(), 2340);
    fail(3);
    video.seeking = false;
    assert.notEqual(player.getCurrentTime(), 2340);
    assert.equal(timers.size, 0);
});

test('live playback ignores seek and keeps its normal unsupported-source handling', t => {
    const { player, video, loads, timers, fail } = setup(t);
    player._isLive = true;
    player.seekTo(654);
    fail(4);
    assert.equal(video.currentTime, 714);
    assert.deepEqual(loads, []);
    assert.equal(timers.size, 0);
});

test('webOS bounds repeated source errors even when playing fires before the clock moves', t => {
    const { video, loads, timers, fail, retry, player } = setup(t);
    video.currentTime = 0;
    for (let attempt = 0; attempt < 2; attempt++) {
        video.dispatchEvent(new Event('playing'));
        fail(4);
        retry();
    }
    video.dispatchEvent(new Event('playing'));
    fail(4);
    assert.equal(loads.length, 2);
    assert.match(player._els.errorText.textContent, /OK to retry/);
    assert.equal(timers.size, 0);
});

test('sustained media time restores the retry budget after a successful reconnect', t => {
    const { player, video, fail, retry } = setup(t);
    video.currentTime = 0;
    fail(4);
    retry();
    video.dispatchEvent(new Event('playing'));
    for (const time of [0.26, 0.75, 1.25, 1.75, 2.25, 2.75]) {
        video.currentTime = time;
        video.dispatchEvent(new Event('timeupdate'));
    }
    fail(4);
    assert.match(player._els.errorText.textContent, /Retrying \(1\/2\)/);
});

test('webOS retries an HTTP live HLS source error without seeking into a previous channel', t => {
    const { player, video, fail, retry, loads, timers } = setup(t);
    player._isLive = true;
    player._currentInfo = { url: 'https://example.invalid/channel.m3u8', live: true };
    for (let i = 0; i < 2; i++) {
        fail(4);
        retry();
        assert.equal(video.currentTime, 0);
    }
    fail(4);
    assert.equal(timers.size, 0);
    assert.equal(loads.length, 2);
    assert.match(player._els.errorText.textContent, /OK to retry/);
});

test('scoped video with unknown duration stays VOD and defers seeking until playable', t => {
    const { player, video } = setup(t);
    player._reader = {};
    video.duration = NaN;
    video.dispatchEvent(new Event('loadedmetadata'));
    assert.equal(player._isLive, false);
    assert.equal(player.seekTo(600), false);
    const notify = t.mock.fn();
    const unsubscribe = player.onSeekReady(notify);
    video.dispatchEvent(new Event('canplay'));
    assert.equal(notify.mock.callCount(), 0);
    video.duration = 2360;
    video.seekable = { length: 1, start: () => 100, end: () => 200 };
    video.dispatchEvent(new Event('progress'));
    assert.equal(notify.mock.callCount(), 1);
    assert.equal(player.seekTo(600, { exact: true }), false);
    assert.equal(player.seekTo(600), true);
    assert.equal(video.currentTime, 200);
    unsubscribe();
    video.dispatchEvent(new Event('canplay'));
    assert.equal(notify.mock.callCount(), 1);
});

test('manual Live policy still offers OK for eligible errors without scheduling a retry', t => {
    const { player, loads, timers, fail } = setup(t);
    player._isLive = true;
    player._currentInfo = { url: episode, liveOutput: { format: 'hls', reason: 'auto-hls' }, retry: 'manual' };
    fail(4);
    assert.equal(timers.size, 0);
    assert.match(player._els.errorText.textContent, /OK to retry/);
    assert.equal(player.retryIfFailed(), true);
    assert.deepEqual(loads, [episode]);
    fail(3);
    assert.equal(player.retryIfFailed(), false);
});

test('one-retry policy keeps an eligible manual retry after automatic exhaustion', t => {
    const { player, timers, fail, retry } = setup(t);
    player._currentInfo.retry = 'once';
    fail(2);
    retry();
    fail(2);
    assert.equal(timers.size, 0);
    assert.equal(player.retryIfFailed(), true);
});

test('Back cancels a scheduled retry, including a callback already queued for delivery', t => {
    globalThis.document = {};
    t.after(() => { delete globalThis.document; });
    const { player, loads, timers, fail } = setup(t);
    fail(2);
    const [queued] = timers.keys();
    player._onKeyDown({ key: 'Escape', preventDefault() {}, stopPropagation() {} });
    assert.equal(timers.size, 0);
    queued();
    assert.deepEqual(loads, []);
    assert.equal(player.retryIfFailed(), true);
    assert.deepEqual(loads, [episode]);
});

for (const intent of ['foreground', 'manual', 'automatic']) {
    test('Live ' + intent + ' reopen refuses a newly expired session', async t => {
        const { default: LiveService } = await import('../src/api/LiveService.js');
        const { player, loads, timers, fail } = setup(t);
        globalThis.document = { hidden: false };
        t.after(() => { delete globalThis.document; });
        let expired = false;
        const session = { userInfo: { isExpired: () => expired } };
        const fetch = t.mock.method(LiveService, 'getPlaybackStreams', async () => [{ stream_id: 10 }]);
        player._isLive = true;
        player._currentInfo = {
            url: episode,
            retry: intent === 'manual' ? 'manual' : 'once',
            authorizeReopen: current => LiveService.checkReopen(10, { current, session, output: 'hls' }),
        };
        if (intent === 'foreground') player.pause();
        else fail(2);
        expired = true;
        if (intent === 'foreground') player.resume();
        else if (intent === 'manual') player.retryIfFailed();
        else {
            const [queued] = timers.keys();
            timers.delete(queued);
            queued();
        }
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(fetch.mock.callCount(), 0);
        assert.deepEqual(loads, []);
        assert.match(player._els.errorText.textContent, /channel is unavailable/);
    });
}

test('Back retires a Live reopen awaiting fresh admission', async t => {
    const { player, loads, timers, fail } = setup(t);
    globalThis.document = { hidden: false };
    t.after(() => { delete globalThis.document; });
    let admit;
    player._isLive = true;
    player._currentInfo = {
        url: episode, authorizeReopen: () => new Promise(resolve => { admit = resolve; }),
    };
    fail(2);
    const [queued] = timers.keys();
    timers.delete(queued);
    queued();
    player._onKeyDown({ key: 'Escape', preventDefault() {}, stopPropagation() {} });
    admit({ format: 'hls' });
    await Promise.resolve();
    assert.deepEqual(loads, []);
});

test('a temporary catalogue failure keeps manual OK available until fresh access succeeds', async t => {
    const { default: LiveService } = await import('../src/api/LiveService.js');
    const { player, loads, timers, fail } = setup(t);
    globalThis.document = { hidden: false };
    t.after(() => { delete globalThis.document; });
    let available = false;
    t.mock.method(LiveService, 'getPlaybackStreams', async () => {
        if (!available) throw new TypeError('fixture catalogue temporarily unavailable');
        return [{ stream_id: 10 }];
    });
    const session = { userInfo: {} };
    player._isLive = true;
    player._currentInfo = {
        url: episode, authorizeReopen: current => LiveService.checkReopen(10, { session, current, output: 'hls' }),
    };
    fail(2);
    const [queued] = timers.keys();
    timers.delete(queued);
    queued();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(loads, []);
    assert.equal(timers.size, 0);
    assert.match(player._els.errorText.textContent, /check channel availability.*OK to retry/i);
    available = true;
    assert.equal(player.retryIfFailed(), true);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(loads, [episode]);
});

test('a proven alternate opens only once after the automatic retry is exhausted', async t => {
    const { player, video, loads, timers, fail, retry } = setup(t);
    player._isLive = true;
    player._retryPolicy = 'once';
    player._currentInfo.liveOutput = { format: 'hls', reason: 'auto-hls' };
    const resolve = t.mock.fn(async () => ({
        format: 'ts', reason: 'alternate-output', url: 'https://example.invalid/alternate.ts',
    }));
    player._currentInfo.resolveAlternate = resolve;
    fail(2);
    retry();
    fail(2);
    const callback = [...timers.keys()][0];
    timers.delete(callback);
    callback?.();
    await Promise.resolve();
    assert.equal(resolve.mock.callCount(), 1);
    assert.equal(loads.at(-1), 'https://example.invalid/alternate.ts');
    video.error = { code: 2 };
    fail(2);
    assert.equal(timers.size, 0);
    assert.equal(player._retryOnOK, true);
});

test('returning Live waits with the source released until a user resumes', t => {
    const { player, video, loads } = setup(t);
    player._isLive = true;
    video.src = 'https://example.invalid/channel.m3u8';
    video.removeAttribute = () => { delete video.src; };
    player.pause();
    assert.equal(player.releaseLiveSource(), true);
    player.waitForLive();
    assert.deepEqual(loads, [undefined]);
    player.resume();
    assert.equal(loads.length, 2);
});

test('successful fullscreen Live reconnect restores playback control focus', async t => {
    const { player, video, loads } = setup(t);
    player._isLive = true;
    player._isFullscreen = true;
    player._paused = true;
    player._currentInfo.authorizeReopen = async () => ({ format: 'hls' });
    video.removeAttribute = () => { delete video.src; };
    const focused = [];
    player._els.liveReconnect = { hidden: true, focus: () => focused.push('reconnect') };
    t.mock.method(player, 'showControls', () => focused.push('playback'));
    player.waitForLive();
    focused.length = 0;
    player._confirmLiveReturn();
    assert.deepEqual(focused, []);
    await Promise.resolve();
    assert.equal(player._els.liveReconnect.hidden, true);
    assert.deepEqual(loads, [undefined, episode]);
    assert.deepEqual(focused, ['playback']);
});

test('scoped mounted playback applies defaults, renders plain timed captions and resets delay on item change', t => {
    const { player, video, loads } = setup(t);
    const previousDocument = globalThis.document;
    t.after(() => { globalThis.document = previousDocument; });
    video.style = {};
    const text = { style: {}, dataset: {}, textContent: '' };
    globalThis.document = {
        documentElement: { lang: 'ar' }, hidden: false, createElement: () => text,
    };
    player._reader = { getSnapshot: () => ({ ready: true, effective: {
        'audio.language': 'ui', 'captions.mode': 'preferred', 'captions.position': 'top',
        'captions.size': 150, 'captions.color': 'yellow',
    } }) };
    player._quick = { refresh() {}, close() {} };
    Object.assign(player._els.root, { append() {} });
    Object.assign(player._els, { subtitle: {}, title: {}, overlay: {}, captionText: text, loading: player._els.root });
    for (const method of ['_showOverlay', '_showLoading', '_syncPlayState', 'setEpisodeNavigation', 'refreshChannelNavigation', 'enterFullscreen']) {
        t.mock.method(player, method, () => {});
    }
    const selected = {};
    let videoSeen;
    player._createTrackAdapter = (element, { live }) => {
        videoSeen = element;
        assert.equal(live, false);
        return {
            verified: true, managedCues: true,
            read: kind => ({
                selected: selected[kind] ?? 'initial',
                forcedKnown: true,
                options: [{ id: 'initial', language: 'en' },
                    { id: 'arabic', language: 'ar', managed: kind === 'captions' }],
            }),
            select(kind, id) { selected[kind] = id; return true; },
            readCues: () => [{ startTime: 1, endTime: 2, text: '<img> سطر ١\nسطر ٢' }],
        };
    };
    const load = () => player.load({ url: episode, mode: 'fullscreen', startPaused: true });
    load();
    video.dispatchEvent(new Event('loadedmetadata'));
    assert.equal(videoSeen, video);
    assert.deepEqual(selected, { audio: 'arabic', captions: 'arabic' });
    const delay = player._quickRows('ar', () => true).find(row => row.id === 'caption-delay');
    assert.ok(delay);
    assert.equal(delay.confirm(500).ok, true);
    video.currentTime = 1;
    video.dispatchEvent(new Event('seeked'));
    assert.equal(text.textContent, '');
    video.currentTime = 1.5;
    video.dispatchEvent(new Event('seeked'));
    assert.equal(text.textContent, '<img> سطر ١\nسطر ٢');
    assert.equal(text.dataset.position, 'top');
    assert.equal(text.dataset.color, 'yellow');
    assert.equal(text.dataset.size, '150');
    load();
    video.dispatchEvent(new Event('loadedmetadata'));
    video.currentTime = 1;
    video.dispatchEvent(new Event('seeked'));
    assert.match(text.textContent, /سطر ١/);
    assert.equal(player._quickRows('ar', () => true).find(row => row.id === 'caption-delay').value, 0);
    assert.equal(loads.length, 2);
});

test('managed cues render between timeupdate events and play rejection clears visual state and frame callbacks', async t => {
    const { player, video } = setup(t);
    const previousDocument = globalThis.document;
    t.after(() => { globalThis.document = previousDocument; });
    globalThis.document = { hidden: false, documentElement: { lang: 'en' } };
    player._reader = { getSnapshot: () => ({ ready: true, effective: {} }) };
    player._els.overlay = player._els.root;
    player._els.root.classList.contains = () => false;
    player._els.captionText = { hidden: true, textContent: '', dataset: {} };
    player._tracks = { canDelay: true, captionText: time => time >= 1 && time < 1.07 ? 'Short cue' : '' };
    t.mock.method(player, '_showLoading', () => {});
    t.mock.method(player, '_showOverlay', () => {});
    t.mock.method(player, '_afterInformationCloses', () => {});
    let frame;
    let cancelled;
    video.requestVideoFrameCallback = callback => { frame = callback; return callback; };
    video.cancelVideoFrameCallback = id => { cancelled = id; frame = null; };
    video.paused = false;
    video.currentTime = .98;
    video.dispatchEvent(new Event('playing'));
    assert.equal(typeof frame, 'function');
    video.currentTime = 1.02;
    frame(0, { mediaTime: 1.02 });
    assert.equal(player._els.captionText.textContent, 'Short cue');
    const queued = frame;
    video.play = async () => { throw new Error('simulated rejection'); };
    player._playVideo();
    await Promise.resolve();
    assert.equal(cancelled, queued);
    assert.equal(player._els.captionText.hidden, true);
    queued(0, { mediaTime: 1.04 });
    assert.equal(player._els.captionText.textContent, '');
});

test('Live alternate creates a fresh track adapter and discards coincident IDs from the outgoing transport', async t => {
    const { player, video } = setup(t);
    const previousDocument = globalThis.document;
    t.after(() => { globalThis.document = previousDocument; });
    globalThis.document = { hidden: false, documentElement: { lang: 'en' } };
    video.style = {};
    Object.assign(player._els, { subtitle: {}, title: {}, overlay: player._els.root });
    player._reader = { getSnapshot: () => ({ ready: true, effective: { 'audio.language': 'ar' } }) };
    player._quick = { refresh() {}, close() {} };
    for (const method of ['_showOverlay', '_showLoading', '_syncPlayState', 'setEpisodeNavigation', 'refreshChannelNavigation', 'enterFullscreen']) {
        t.mock.method(player, method, () => {});
    }
    const formats = [];
    const retired = [];
    let selected = 'default';
    player._createTrackAdapter = (element, facts) => {
        assert.equal(element, video);
        formats.push(facts.requestedTransport);
        return {
            verified: true,
            read: kind => kind === 'audio' ? { selected, options: [
                { id: 'default', language: 'en' }, { id: 'arabic', language: 'ar' },
            ] } : null,
            select(kind, id) { selected = id; return true; },
            subscribe() { return () => retired.push(facts.requestedTransport); },
        };
    };
    player.load({
        url: episode, mode: 'fullscreen', startPaused: true, live: true, liveOutput: { format: 'hls', reason: 'auto-hls' },
        resolveAlternate: async () => ({ url: episode, format: 'ts', reason: 'alternate-output' }),
    });
    video.dispatchEvent(new Event('loadedmetadata'));
    assert.equal(player._tracks.select('audio', 'default'), true);
    player._paused = false;
    player._retrySource(true, true);
    await Promise.resolve();
    video.dispatchEvent(new Event('loadedmetadata'));
    assert.deepEqual(formats, ['hls', 'ts']);
    assert.deepEqual(retired, ['hls']);
    assert.equal(selected, 'arabic');
    player._reloadCurrentSource(true);
    assert.deepEqual(formats, ['hls', 'ts']);
});
