import assert from 'node:assert/strict';
import test from 'node:test';
import PlayerPage from '../src/pages/player/PlayerPage.js';
import TemplateEngine from '../src/utils/templateEngine.js';
import WatchHistoryService from '../src/services/WatchHistoryService.js';
import PlaybackProgressService from '../src/services/PlaybackProgressService.js';
import SeriesService from '../src/api/SeriesService.js';
import WebOSBackHandler from '../src/utils/WebOSBackHandler.js';

const movie = { contentId: '123', contentType: 'movie', url: 'https://example.invalid/movie.mp4' };

// A document-target key event exercises the registration order seen on older TVs.
class Element extends EventTarget {
    constructor() {
        super();
        const classes = new Set();
        this.classList = {
            add: name => classes.add(name),
            remove: name => classes.delete(name),
            toggle: (name, on) => on ? classes.add(name) : classes.delete(name),
            contains: name => classes.has(name),
        };
        this.style = {};
        this.nodes = {};
        this.dataset = {};
        this.children = [];
    }
    querySelector(selector) { return this.nodes[selector] ??= new Element(); }
    focus() {
        document.activeElement = this;
        this.send('focus');
    }
    blur() { if (document.activeElement === this) document.activeElement = null; }
    appendChild(el) { this.child = el; el.parentNode = this; }
    append(...nodes) {
        for (const node of nodes) {
            node.parentNode = this;
            this.children.push(node);
        }
    }
    set innerHTML(value) { this.firstElementChild = value ? new Element() : null; }
    set textContent(value) { this.text = value; this.children = []; }
    get textContent() { return this.text; }
    contains(node) {
        return this === node || !!node && (
            this.children.some(child => child.contains(node)) ||
            Object.values(this.nodes).some(child => child.contains(node)));
    }
    getAttribute(name) { return this[name] ?? null; }
    matches() { return false; }
    click() { this.send('click'); }
    remove() {
        if (!this.parentNode) return;
        if (this.parentNode.child === this) this.parentNode.child = null;
        this.parentNode.children = this.parentNode.children.filter(node => node !== this);
        this.parentNode = null;
    }
    setAttribute(name, value) { this[name] = value; }
    removeAttribute(name) { delete this[name]; }
    send(type, data = {}) { return this.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), data)); }
}

async function mount(t, { savedTime = 0, stream = movie, ready = true, hidden = false, values, navigation, saveFit, language = 'en', backPage = 'details' } = {}) {
    const timers = new Map();
    const back = t.mock.fn();
    const document = Object.assign(new Element(), { hidden, documentElement: { lang: language }, createElement: () => new Element() });
    const window = Object.assign(new Element(), { location: { href: 'https://example.invalid/' } });
    const entries = [];
    let entry = -1;
    const history = {
        get state() { return entries[entry]; },
        pushState(state) { entries.splice(++entry, entries.length, state); },
        back,
    };
    window.history = history;
    const globals = {
        document, window, history, getComputedStyle: el => ({ direction: el.dir || 'ltr' }), requestAnimationFrame: () => 1, cancelAnimationFrame() {},
    };
    Object.assign(globalThis, globals);
    if (navigation) {
        navigation.install();
        navigation.pushPageState(backPage);
        navigation.pushPageState('player');
    }
    const pop = () => window.send('popstate', { state: entries[--entry] });
    let publish;
    const reader = values && {
        getSnapshot: () => ({ ready: true, effective: values, revisions: { account: 3 } }),
        subscribe(callback) { publish = callback; return () => { publish = undefined; }; },
    };
    const update = next => { values = next; publish?.(); };
    const page = new PlayerPage({ reader, navigation, saveFit });
    t.after(() => {
        if (!page._isDestroyed) page.destroy();
        navigation?.uninstall();
        for (const name of Object.keys(globals)) delete globalThis[name];
    });
    t.mock.method(TemplateEngine, 'load', async () => {});
    t.mock.method(TemplateEngine, 'fetch', async () => 'template');
    t.mock.method(WatchHistoryService, 'add', () => {});
    t.mock.method(PlaybackProgressService, 'get', () => savedTime ? { currentTime: savedTime } : null);
    const save = t.mock.method(PlaybackProgressService, 'saveImmediate', () => {});
    t.mock.method(globalThis, 'setTimeout', (fn, ms) => { timers.set(fn, ms); return fn; });
    t.mock.method(globalThis, 'clearTimeout', id => timers.delete(id));

    const container = new Element();
    const root = container.querySelector('#player-page');
    const controls = root.querySelector('.vplayer');
    const node = name => controls.querySelector('.vplayer__' + name);
    const video = Object.assign(node('video'), {
        duration: 300, readyState: 3, seekable: { length: 1, start: () => 0, end: () => 300 }, paused: true, currentTime: 0, error: null,
        load() { this.currentTime = 0; this.error = null; },
        async play() { this.paused = false; this.send('play'); },
        pause() { this.paused = true; this.send('pause'); },
    });
    const seek = t.mock.method(page._player, 'seekTo');
    const load = t.mock.method(video, 'load');
    const play = t.mock.method(video, 'play');
    const key = key => {
        if (window.send('keydown', { key })) document.send('keydown', { key });
    };
    const runTimer = ms => {
        const fn = [...timers.keys()].find(fn => timers.get(fn) === ms);
        assert.ok(fn, 'Expected a timer of ' + ms + 'ms');
        timers.delete(fn);
        fn();
    };
    await page.mount(container, stream);
    if (ready) {
        video.send('loadedmetadata');
        if (values) video.send('canplay');
        else root.send('canplay'); // Simulate capture of a non-bubbling media event.
    }
    await Promise.resolve();
    return { page, root, node, video, key, timers, runTimer, back, save, seek, play, controls, load, update, pop, history };
}

for (const action of ['Yes', 'No', 'Back', 'history Back', 'timeout']) {
    test('resume ' + action + ' closes only the prompt and leaves playback running', async t => {
        const { page, root, key, video, runTimer, back, seek, node } = await mount(t, { savedTime: 62 });
        assert.equal(root.child.querySelector('.resume-alert__time').textContent, '1:02');
        video.currentTime = 3;
        if (action === 'history Back') assert.equal(page.onHistoryBack(), true);
        else if (action === 'timeout') runTimer(8000);
        else if (action === 'Back') key('Back');
        else {
            key('ArrowRight');
            if (action === 'Yes') key('ArrowLeft');
            key('Enter');
        }
        await Promise.resolve();
        assert.equal(root.child, null);
        assert.equal(back.mock.callCount(), 0);
        assert.equal(video.paused, false);
        assert.equal(video.currentTime, action === 'Yes' ? 62 : 3);
        assert.equal(seek.mock.callCount(), action === 'Yes' ? 1 : 0);
        assert.equal(page.onHistoryBack(), false);
        key('ArrowUp');
        assert.equal(document.activeElement, node('progress-track'));
        key('Enter');
        assert.equal(video.paused, true);
    });
}

test('destroy removes the prompt, its timer and the document key handler', async t => {
    const { page, root, key, timers, back } = await mount(t, { savedTime: 62 });
    page.destroy();
    assert.equal(root.child, null);
    assert.equal(timers.size, 0);
    key('Back');
    assert.equal(back.mock.callCount(), 0);
});

test('holding OK to confirm Yes does not pass repeats to the playback button', async t => {
    const { key, video } = await mount(t, { savedTime: 62 });
    key('Enter');
    await Promise.resolve();
    document.send('keydown', { key: 'Enter', repeat: true });
    assert.equal(video.paused, false);
    key('Enter');
    assert.equal(video.paused, true);
});

test('OK reveals hidden controls without toggling play and remote seeks once per press', async t => {
    const { runTimer, key, video, node } = await mount(t);
    video.currentTime = 42;
    runTimer(4000);
    assert.equal(node('overlay').classList.contains('vplayer__overlay--visible'), false);
    key('Enter');
    assert.equal(document.activeElement, node('play-btn'));
    assert.equal(video.paused, false);
    key('ArrowUp');
    key('ArrowRight');
    assert.equal(video.currentTime, 52);
    key('ArrowLeft');
    assert.equal(video.currentTime, 42);
    key('ArrowDown');
    key('Enter');
    assert.equal(video.paused, true);
});

async function mountWebOS(t, options = {}) {
    const platform = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: 'webOS' } });
    t.after(() => {
        if (platform) Object.defineProperty(globalThis, 'navigator', platform);
        else delete globalThis.navigator;
    });
    const view = await mount(t, { values: {}, ...options });
    view.key('ArrowUp');
    return view;
}

function pendingSeekTimer(timers) {
    const scheduled = [...timers].filter(([, delay]) => delay === 5000);
    assert.equal(scheduled.length, 1);
    return scheduled[0][0];
}

for (const [keyName, target] of [['ArrowRight', 110], ['ArrowLeft', 90]]) {
    test('webOS VOD ' + keyName + ' lands once before playback resumes', async t => {
        const { video, play, key, load, page, node } = await mountWebOS(t);
        const writes = [];
        let position = 100;
        let landing;
        // Model the observed difference between the immediate reading and the moving decoder's landing.
        Object.defineProperty(video, 'currentTime', {
            get: () => position,
            set(value) {
                writes.push(value);
                position = value;
                landing = video.paused ? value : value - 4.95;
                video.seeking = true;
            },
        });
        key(keyName);
        assert.equal(video.currentTime, target);
        assert.equal(page._player.getCurrentTime(), 0);
        assert.equal(page.getRecoveryState().currentTime, target);
        assert.equal(node('play-btn').classList.contains('vplayer__play-btn--paused'), true);
        position = landing;
        video.seeking = false;
        video.readyState = 2;
        video.send('seeked');
        assert.equal(video.currentTime, target);
        assert.equal(video.paused, true);
        video.readyState = 3;
        video.send('canplay');
        video.send('seeked');
        assert.equal(video.paused, false);
        assert.equal(play.mock.callCount(), 2);
        assert.equal(load.mock.callCount(), 1);
        assert.deepEqual(writes, [target]);
    });
}

// Native currentTime starts seeking synchronously, while the decoder may keep reporting the old clock.
async function mountSeekingVideo(t, start = 100, startPaused = false) {
    const view = await mountWebOS(t, { stream: { ...movie, startPaused } });
    const { video } = view;
    const writes = [];
    let position = start;
    Object.defineProperty(video, 'currentTime', {
        get: () => position,
        set(time) {
            writes.push(time);
            video.seeking = true;
            video.readyState = 1;
        },
    });
    const settle = time => {
        position = time;
        video.seeking = false;
        video.readyState = 3;
        video.send('seeked');
    };
    return { ...view, writes, settle };
}

for (const [name, start, inputs, expected] of [
    ['reverse to the first target', 100, ['ArrowRight', 'ArrowRight', 'ArrowLeft'], [110]],
    ['round-trip a fractional position', 19.123456, ['ArrowRight', 'ArrowRight', 'ArrowLeft'], [19.123456 + 10]],
    ['reverse to the original position', 100, ['ArrowRight', 'ArrowLeft'], [110, 100]],
    ['accumulate fast and normal steps', 100, ['ArrowRight', 'PageUp', 'PageUp', 'ArrowLeft'], [110, 160]],
    ['reach the end', 285, ['ArrowRight', 'ArrowRight', 'ArrowRight'], [295, 300]],
    ['stay at the end', 295, ['ArrowRight', 'ArrowRight'], [300]],
]) {
    test('webOS VOD coalesces a synchronous burst to ' + name, async t => {
        const { key, writes, play, settle, page } = await mountSeekingVideo(t, start);
        inputs.forEach(key);
        assert.deepEqual(writes, [expected[0]]);
        assert.equal(page.getRecoveryState().currentTime, expected.at(-1));
        await Promise.resolve();
        assert.deepEqual(writes, expected);
        settle(expected.at(-1));
        assert.equal(play.mock.callCount(), start === 295 ? 1 : 2);
    });
}

for (const startPaused of [false, true]) {
    test('webOS VOD keeps a paused burst target across pointer and keys, startPaused ' + startPaused, async t => {
        const { key, node, writes, video, play, settle } = await mountSeekingVideo(t, 100, startPaused);
        key('ArrowRight');
        const track = node('progress-track');
        track.getBoundingClientRect = () => ({ left: 0, width: 300 });
        track.send('click', { clientX: 150 });
        key('PageDown');
        if (!startPaused) key('Enter');
        await Promise.resolve();
        assert.deepEqual(writes, [110, 120]);
        settle(120);
        assert.equal(video.paused, true);
        assert.equal(play.mock.callCount(), startPaused ? 0 : 1);
    });
}

for (const [name, retire] of [
    ['Back', ({ key }) => key('Back')],
    ['background', ({ page }) => { page.onBackground(); page.onForeground(); }],
    ['access verification', ({ page }) => { page._player.setAccessPending(true); page._player.setAccessPending(false); }],
    ['expired account', ({ page }) => { page._accountCurrent = () => false; }],
    ['source replacement', ({ page }) => page._player.load({ ...movie, startPaused: true, mode: 'fullscreen' })],
    ['a media error', ({ video }) => { video.error = { code: 2 }; video.send('error'); }],
    ['destroy', ({ page }) => page.destroy()],
]) {
    test('webOS VOD retires a queued burst on ' + name, async t => {
        const view = await mountSeekingVideo(t);
        const { key, writes, play } = view;
        key('ArrowRight');
        key('ArrowRight');
        retire(view);
        const before = writes.slice();
        await Promise.resolve();
        assert.deepEqual(writes, before);
        assert.ok(!writes.includes(120));
        assert.equal(play.mock.callCount(), 1);
    });
}

test('webOS VOD pause inside a burst keeps the last target without replaying an intermediate seek', async t => {
    const { key, writes, play, video } = await mountSeekingVideo(t);
    ['ArrowRight', 'ArrowRight', 'Enter', 'ArrowLeft'].forEach(key);
    await Promise.resolve();
    assert.deepEqual(writes, [110]);
    assert.equal(play.mock.callCount(), 1);
    assert.equal(video.paused, true);
});

test('webOS VOD pausing a burst at the duration boundary suppresses replay', async t => {
    const { key, writes, play, video } = await mountSeekingVideo(t, 285);
    ['ArrowRight', 'ArrowRight', 'Enter'].forEach(key);
    await Promise.resolve();
    assert.deepEqual(writes, [295, 300]);
    assert.equal(play.mock.callCount(), 1);
    assert.equal(video.paused, true);
});

test('webOS VOD explicit play starts once at the final paused burst target', async t => {
    const { key, writes, play, settle, video } = await mountSeekingVideo(t, 100, true);
    ['ArrowRight', 'ArrowRight', 'Enter'].forEach(key);
    await Promise.resolve();
    settle(120);
    assert.deepEqual(writes, [110, 120]);
    assert.equal(play.mock.callCount(), 1);
    assert.equal(video.paused, false);
});

test('webOS VOD rapid keys and pointer supersede stale positions and queued completions', async t => {
    const { video, play, key, timers, node, seek } = await mountWebOS(t, {
        values: { 'player.seekSeconds': 15, 'player.fastSeekSeconds': 60 },
    });
    video.currentTime = 10;
    key('ArrowRight');
    const stale = pendingSeekTimer(timers);
    video.currentTime = 10;
    key('PageUp');
    assert.equal(video.currentTime, 85);
    const track = node('progress-track');
    track.getBoundingClientRect = () => ({ left: 100, width: 600 });
    track.send('click', { clientX: 400 });
    assert.equal(video.currentTime, 150);
    stale();
    video.currentTime = 85;
    video.send('seeked');
    assert.equal(play.mock.callCount(), 1);
    video.currentTime = 150;
    video.seeking = true;
    video.send('canplay');
    assert.equal(play.mock.callCount(), 1);
    video.seeking = false;
    video.send('seeked');
    assert.equal(play.mock.callCount(), 2);
    assert.equal(seek.mock.callCount(), 3);
});

test('webOS VOD missing seeked releases the pause once without repeating the seek', async t => {
    const { video, key, play, timers, runTimer, seek } = await mountWebOS(t);
    key('ArrowRight');
    const queued = pendingSeekTimer(timers);
    video.seeking = true;
    runTimer(5000);
    assert.equal(video.paused, false);
    queued();
    video.seeking = false;
    video.send('seeked');
    assert.equal(play.mock.callCount(), 2);
    assert.equal(seek.mock.callCount(), 1);
});

for (const [name, interrupt] of [
    ['OK', ({ key }) => key('Enter')],
    ['Back', ({ key }) => key('Back')],
    ['background and foreground', ({ page }) => { page.onBackground(); page.onForeground(); }],
    ['hidden document', () => { document.hidden = true; }],
    ['expired account', ({ page }) => { page._accountCurrent = () => false; }],
    ['access verification', ({ page }) => { page._player.setAccessPending(true); page._player.setAccessPending(false); }],
    ['a changed native source', ({ video }) => { video.src = 'https://example.invalid/other.mp4'; }],
    ['source replacement', ({ page }) => page._player.load({ ...movie, startPaused: true, mode: 'fullscreen' })],
    ['stop', ({ page }) => page._player.stop()],
    ['destroy', ({ page }) => page.destroy()],
    ['end', ({ video }) => { video.ended = true; video.send('ended'); }],
    ['error', ({ video }) => { video.error = { code: 2 }; video.send('error'); }],
    ['sleep expiry', ({ page }, t) => {
        const deadline = page.getSleepCheckpoint().deadline;
        t.mock.method(Date, 'now', () => deadline);
    }],
]) {
    test('webOS VOD cancels pending seek playback on ' + name, async t => {
        const view = await mountWebOS(t, { values: { 'player.sleep': 15 } });
        const { key, video, timers, play } = view;
        key('ArrowRight');
        const queued = pendingSeekTimer(timers);
        interrupt(view, t);
        video.send('seeked');
        queued();
        video.send('canplay');
        assert.equal(timers.has(queued), false);
        assert.equal(play.mock.callCount(), 1);
        assert.equal(video.paused, true);
        if (name === 'OK') {
            key('Enter');
            assert.equal(play.mock.callCount(), 2);
        }
    });
}

test('webOS VOD fallback keeps watching a decoder frozen on a forward seek jump', async t => {
    const { video, key, page, runTimer, save, play, timers } = await mountWebOS(t);
    video.currentTime = 100;
    key('ArrowRight');
    video.seeking = true;
    video.currentTime = 100;
    runTimer(5000);
    video.seeking = false;
    for (const time of [100, 100, 110, 110]) {
        video.currentTime = time;
        video.send('timeupdate');
    }
    assert.ok([...timers.values()].includes(12000));
    page._saveCurrentProgress(true);
    assert.equal(save.mock.callCount(), 0);
    assert.equal(page.getRecoveryState().currentTime, 110);
    runTimer(12000);
    runTimer(2000);
    video.send('loadedmetadata');
    assert.equal(video.currentTime, 110);
    assert.equal(play.mock.callCount(), 3);
});

for (const order of ['seeked first', 'timeupdate first', 'no seeked', 'seeked only']) {
    test('webOS VOD fallback watches for a stall at the fast seek target, ' + order, async t => {
        const { key, video, page, play, timers, runTimer } = await mountWebOS(t);
        video.currentTime = 71;
        key('PageUp');
        assert.equal(video.currentTime, 101);
        video.currentTime = 71;
        video.seeking = true;
        runTimer(5000);
        video.seeking = false;
        video.send('timeupdate');
        if (order === 'no seeked') {
            video.currentTime = 71.1;
            video.send('timeupdate');
            assert.equal(page.getRecoveryState().currentTime, 101);
        }
        video.currentTime = 101;
        if (order === 'timeupdate first' || order === 'no seeked') video.send('timeupdate');
        if (order !== 'no seeked') video.send('seeked');
        if (order !== 'seeked only') video.send('timeupdate');
        assert.equal(play.mock.callCount(), 2);
        assert.ok([...timers.values()].includes(12000));
        runTimer(12000);
        runTimer(2000);
        video.send('loadedmetadata');
        assert.equal(video.currentTime, 101);
        assert.equal(play.mock.callCount(), 3);
    });
}

test('webOS VOD fallback accepts sustained playback after a small pre-seek clock advance', async t => {
    const { key, video, page, timers, runTimer } = await mountWebOS(t);
    video.currentTime = 71;
    key('PageUp');
    video.currentTime = 71;
    video.seeking = true;
    runTimer(5000);
    video.seeking = false;
    for (const time of [71, 71.1, 101, 101]) {
        video.currentTime = time;
        video.send('timeupdate');
    }
    assert.ok([...timers.values()].includes(12000));
    assert.equal(page._player.getCurrentTime(), 0);
    for (const time of [101.5, 102, 103]) {
        video.currentTime = time;
        video.send('timeupdate');
    }
    assert.equal(page._player.getCurrentTime(), 103);
    assert.ok(![...timers.values()].includes(12000));
});

for (const growing of [false, true]) {
    test('webOS VOD fallback retries a metadata-only stall with buffer growth ' + growing, async t => {
        const { video, key, runTimer, play, timers } = await mountWebOS(t);
        video.currentTime = 100;
        key('ArrowRight');
        video.currentTime = 100;
        video.seeking = true;
        runTimer(5000);
        video.seeking = false;
        video.currentTime = 110;
        video.readyState = 1;
        if (growing) video.buffered = { length: 1, start: () => 100, end: () => 115 };
        runTimer(25000);
        if (growing) {
            assert.ok(![...timers.values()].includes(2000));
            video.buffered.end = () => 120;
            runTimer(12000);
        }
        runTimer(2000);
        video.send('loadedmetadata');
        assert.equal(video.currentTime, 110);
        assert.equal(play.mock.callCount(), 3);
    });
}

for (const staleSample of [false, true]) {
    test('webOS VOD confirms backward seek progress without seeked, stale sample ' + staleSample, async t => {
        const { video, key, page, runTimer, save, play } = await mountWebOS(t);
        video.currentTime = 100;
        key('ArrowLeft');
        video.seeking = true;
        video.currentTime = 100;
        runTimer(5000);
        video.send('timeupdate');
        video.seeking = false;
        if (staleSample) {
            video.send('timeupdate');
            assert.equal(page.getRecoveryState().currentTime, 90);
        }
        video.currentTime = 90;
        video.send('timeupdate');
        video.send('timeupdate');
        page._saveCurrentProgress(true);
        assert.equal(save.mock.callCount(), 0);
        assert.equal(page.getRecoveryState().currentTime, 90);
        for (const time of [90.1, 91, 92, 100, 101, 125]) {
            video.currentTime = time;
            video.send('timeupdate');
        }
        assert.equal(page._player.getCurrentTime(), 125);
        assert.equal(page.getRecoveryState().currentTime, 125);
        page.onBackground();
        assert.deepEqual(save.mock.calls[0].arguments, ['movie:123', 125, 300]);
        assert.equal(play.mock.callCount(), 2);
    });
}

test('webOS VOD ignores a stale ended event while the current seek settles', async t => {
    const { key, video, play, timers } = await mountWebOS(t);
    key('ArrowRight');
    const queued = pendingSeekTimer(timers);
    video.ended = false;
    video.send('ended');
    assert.equal(timers.has(queued), true);
    video.send('seeked');
    assert.equal(video.paused, false);
    assert.equal(play.mock.callCount(), 2);
    assert.equal(timers.has(queued), false);
});

test('webOS VOD popstate-only Back cancels seek playback before the page is destroyed', async t => {
    const { page, key, video, play, timers, pop, history } = await mountWebOS(t, { navigation: WebOSBackHandler });
    const back = t.mock.fn(() => page.onHistoryBack());
    document.addEventListener('webos:back', back);
    key('ArrowRight');
    const queued = pendingSeekTimer(timers);
    pop();
    assert.equal(history.state.page, 'details');
    assert.equal(back.mock.callCount(), 1);
    assert.equal(back.mock.calls[0].result, false);
    video.send('seeked');
    queued();
    video.send('canplay');
    assert.equal(play.mock.callCount(), 1);
    assert.equal(video.paused, true);
    assert.equal(timers.has(queued), false);
});

test('webOS VOD rechecks the landing at canplay before resuming or saving progress', async t => {
    const { page, video, key, play, save, timers } = await mountWebOS(t);
    video.currentTime = 100;
    key('ArrowRight');
    const queued = pendingSeekTimer(timers);
    video.readyState = 2;
    video.send('seeked');
    video.currentTime = 105.05;
    video.readyState = 3;
    video.send('canplay');
    assert.equal(video.paused, true);
    assert.equal(timers.has(queued), true);
    page._saveCurrentProgress(true);
    assert.equal(save.mock.callCount(), 0);
    assert.equal(page.getRecoveryState().currentTime, 110);
    video.currentTime = 110;
    video.send('canplay');
    assert.equal(page._player.getCurrentTime(), 110);
    assert.equal(play.mock.callCount(), 2);
    assert.equal(timers.has(queued), false);
});

for (const startPaused of [false, true]) {
    test('webOS VOD accumulates pending targets while paused, startPaused ' + startPaused, async t => {
        const { page, video, key, play, timers } = await mountWebOS(t, { stream: { ...movie, startPaused } });
        video.currentTime = 100;
        key('ArrowRight');
        assert.equal(video.currentTime, 110);
        video.currentTime = 100;
        if (!startPaused) key('Enter');
        key('ArrowRight');
        assert.equal(video.currentTime, 120);
        for (const stale of [100, 110]) {
            video.currentTime = stale;
            video.send('seeked');
            assert.equal(page._player.getCurrentTime(), 0);
            assert.equal(page.getRecoveryState().currentTime, 120);
        }
        video.currentTime = 120;
        video.send('seeked');
        assert.equal(page._player.getCurrentTime(), 120);
        assert.equal(video.paused, true);
        assert.equal(play.mock.callCount(), startPaused ? 0 : 1);
        assert.equal(timers.size, 0);
    });
}

test('webOS VOD keeps the requested recovery time while the decoder is unsettled', async t => {
    const { video, key, save, page, runTimer, play } = await mountWebOS(t);
    video.currentTime = 90;
    key('ArrowRight');
    video.currentTime = 90;
    page._saveCurrentProgress(true);
    assert.equal(save.mock.callCount(), 0);
    assert.equal(page.getRecoveryState().currentTime, 100);
    video.error = { code: 2 };
    video.send('error');
    runTimer(2000);
    video.send('loadedmetadata');
    assert.equal(video.currentTime, 100);
    video.send('seeked');
    assert.equal(play.mock.callCount(), 2);
});

test('webOS VOD failed writes release the pause and invalid ranges skip it', async t => {
    const { video, key, play, timers } = await mountWebOS(t);
    const pause = t.mock.method(video, 'pause');
    video.seekable = { length: 0 };
    key('ArrowRight');
    assert.equal(pause.mock.callCount(), 0);
    video.seekable = { length: 1, start: () => 0, end: () => 300 };
    Object.defineProperty(video, 'currentTime', {
        configurable: true, get: () => 60,
        set() { throw new DOMException('Seek failed', 'InvalidStateError'); },
    });
    key('ArrowRight');
    assert.equal(pause.mock.callCount(), 1);
    assert.equal(play.mock.callCount(), 2);
    assert.equal(video.paused, false);
    assert.ok(![...timers.values()].includes(5000));
    delete video.currentTime;
});

test('webOS VOD background while awaiting a seek result saves only a recovery target', async t => {
    const { video, key, page, save } = await mountWebOS(t);
    video.currentTime = 50;
    key('ArrowRight');
    page.onBackground();
    assert.equal(page.getRecoveryState().currentTime, 60);
    assert.equal(save.mock.callCount(), 0);
    video.send('seeked');
    assert.equal(video.paused, true);
    assert.equal(page._player.getCurrentTime(), 60);
});

test('webOS VOD ignores a queued playing event during a manual seek', async t => {
    const { video, key, play } = await mountWebOS(t);
    key('ArrowRight');
    video.paused = false;
    video.send('playing');
    assert.equal(video.paused, true);
    video.send('seeked');
    assert.equal(play.mock.callCount(), 2);
});

test('webOS VOD leaves native end-of-stream handling intact at the duration boundary', async t => {
    const { video, key, play, timers } = await mountWebOS(t);
    video.currentTime = video.duration - 5;
    key('ArrowRight');
    assert.equal(video.currentTime, video.duration);
    assert.equal(video.paused, false);
    video.ended = true;
    video.send('ended');
    video.send('seeked');
    assert.equal(play.mock.callCount(), 1);
    assert.ok(![...timers.values()].includes(5000));
});

test('webOS VOD coalesces resume during a seek and ignores delayed pause notifications', async t => {
    const { page, video, play, key, node } = await mountWebOS(t);
    key('ArrowRight');
    page._player.resume();
    assert.equal(play.mock.callCount(), 1);
    video.send('seeked');
    video.send('pause');
    assert.equal(play.mock.callCount(), 2);
    assert.equal(video.paused, false);
    assert.equal(node('play-btn').classList.contains('vplayer__play-btn--paused'), true);
});

test('webOS VOD does not persist a retired seek when pause cancels automatic replay', async t => {
    const { page, video, key } = await mountWebOS(t);
    key('ArrowRight');
    key('ArrowRight');
    key('Enter');
    video.currentTime = 10;
    video.send('seeked');
    assert.equal(page._player.getCurrentTime(), 0);
    assert.equal(page.getRecoveryState().currentTime, 20);
    video.currentTime = 20;
    video.send('seeked');
    assert.equal(page._player.getCurrentTime(), 20);
    assert.equal(video.paused, true);
});

test('webOS VOD intentional seek pause retires the interrupted play promise', async t => {
    const { video, key, play, node } = await mountWebOS(t);
    key('Enter');
    let rejectPlay;
    play.mock.mockImplementationOnce(() => {
        video.paused = false;
        video.send('play');
        return new Promise((resolve, reject) => { rejectPlay = reject; });
    });
    key('Enter');
    key('ArrowRight');
    rejectPlay(new DOMException('Paused', 'AbortError'));
    await Promise.resolve();
    assert.equal(node('error-retry').hidden, true);
    video.send('seeked');
    assert.equal(play.mock.callCount(), 3);
});

test('webOS VOD paused seeks and automatic resume keep their original play state', async t => {
    const { video, key, play, timers } = await mountWebOS(t, { savedTime: 62, values: { 'player.resume': 'auto' } });
    assert.equal(video.currentTime, 62);
    assert.equal(video.paused, false);
    key('Enter');
    key('ArrowLeft');
    video.send('seeked');
    assert.equal(video.currentTime, 52);
    assert.equal(video.paused, true);
    assert.equal(play.mock.callCount(), 1);
    assert.equal(timers.size, 0);
});

test('pointer activates play and seeks by track position, then arrows retain focus', async t => {
    const { video, node, key } = await mount(t);
    node('play-btn').send('click');
    assert.equal(video.paused, true);
    const track = node('progress-track');
    track.getBoundingClientRect = () => ({ left: 100, width: 600 });
    track.send('click', { clientX: 250 });
    assert.equal(video.currentTime, 75);
    assert.equal(node('time-current').textContent, '1:15');
    assert.equal(document.activeElement, track);
    key('ArrowRight');
    assert.equal(video.currentTime, 85);
    node('play-btn').send('click');
    assert.equal(video.paused, false);
});

test('pointer movement reveals controls while video keeps playing', async t => {
    const { controls, node, video, runTimer } = await mount(t);
    runTimer(4000);
    controls.send('mousemove');
    assert.equal(node('overlay').classList.contains('vplayer__overlay--visible'), true);
    assert.equal(video.paused, false);
});

test('a pause event keeps controls visible even after the previous hide deadline', async t => {
    const { video, timers, key } = await mount(t);
    key('Enter');
    assert.equal(video.paused, true);
    assert.ok(![...timers.values()].includes(4000));
    key('Enter');
    assert.equal(video.paused, false);
    assert.ok([...timers.values()].includes(4000));
});

test('background pauses the player, saves progress and exposes only safe recovery data', async t => {
    const { page, video, save, key } = await mount(t);
    video.currentTime = 42.5;
    page.onBackground();
    assert.equal(video.paused, true);
    assert.deepEqual(save.mock.calls[0].arguments, ['movie:123', 42.5, 300]);
    assert.deepEqual(page.getRecoveryState(), {
        historyId: 'movie:123', progressKey: 'movie:123', currentTime: 42.5,
    });
    key('Enter');
    assert.equal(video.paused, false);
    page.destroy();
    assert.doesNotThrow(() => page.onBackground());
    assert.equal(page.getRecoveryState(), null);
});

test('background cancels automatic retry and OK resumes the interrupted stream once', async t => {
    const { video, page, timers, key, play } = await mount(t);
    video.currentTime = 42;
    video.error = { code: 2 };
    video.send('error');
    assert.ok([...timers.values()].includes(2000));
    page.onBackground();
    assert.ok(![...timers.values()].includes(2000));
    video.send('error');
    assert.ok(![...timers.values()].includes(2000));
    assert.equal(play.mock.callCount(), 1);
    key('Enter');
    video.send('loadedmetadata');
    assert.equal(play.mock.callCount(), 2);
    assert.equal(video.currentTime, 42);
});

test('cold recovery starts paused at the specified time without a second resume prompt', async t => {
    const { video, root, key, play, seek } = await mount(t, {
        stream: { ...movie, startPaused: true, startTime: 33 }, savedTime: 62,
    });
    assert.equal(play.mock.callCount(), 0);
    assert.equal(video.paused, true);
    assert.equal(video.currentTime, 33);
    assert.equal(seek.mock.callCount(), 1);
    assert.ok(!root.child);
    key('Enter');
    assert.equal(video.paused, false);
});

test('live pause suppresses a late play event and foreground resume reconnects once', async t => {
    const { page, video, play } = await mount(t, { stream: { ...movie, contentType: 'live' } });
    const player = page._player;
    player.pause();
    video.paused = false;
    video.send('play');
    assert.equal(video.paused, true);
    const load = t.mock.method(video, 'load');
    player.resume();
    player.resume();
    assert.equal(play.mock.callCount(), 2);
    assert.equal(load.mock.callCount(), 1);
    assert.equal(video.paused, false);
});

test('pause reports whether live TV should resume, including an interrupted retry', async t => {
    const { page, video } = await mount(t, { stream: { ...movie, contentType: 'live' } });
    const player = page._player;
    assert.equal(player.pause(), true);
    assert.equal(player.pause(), false);
    player.resume();
    video.error = { code: 2 };
    video.send('error');
    assert.equal(player.pause(), true);
    player.destroy();
    assert.equal(player.pause(), false);
    assert.doesNotThrow(() => player.resume());
});

test('a late error while suspended cannot stop the selected live channel', async t => {
    const { root, page, video, timers, play } = await mount(t, { stream: { ...movie, contentType: 'live' } });
    root.addEventListener('player:error', () => page._player.stop());
    page._player.pause();
    video.error = { code: 2 };
    video.send('error');
    assert.equal(page._player.isActive(), true);
    assert.ok(![...timers.values()].includes(2000));
    page._player.resume();
    assert.equal(play.mock.callCount(), 2);
});

test('loading stays visible until ready, and Back during a retry prevents a restart', async t => {
    const { node, video, back, key, page, play, timers } = await mount(t);
    page._player.load({ url: movie.url, mode: 'fullscreen' });
    const loading = () => node('loading').classList.contains('vplayer__loading--active');
    assert.equal(loading(), true);
    video.send('loadedmetadata');
    assert.equal(loading(), true);
    video.send('canplay');
    assert.equal(loading(), false);
    video.error = { code: 2 };
    video.send('error');
    assert.match(node('error-text').textContent, /Retrying/);
    back.mock.mockImplementation(() => page.destroy());
    key('Back');
    assert.equal(back.mock.callCount(), 1);
    assert.equal(timers.size, 0);
    assert.equal(play.mock.callCount(), 2);
});

test('a live stream opened from Last Watched reconnects exactly once on return', async t => {
    const { page, video, play } = await mount(t, { stream: { ...movie, contentType: 'live' } });
    page.onBackground();
    assert.equal(video.paused, true);
    page.onForeground();
    page.onForeground();
    assert.equal(play.mock.callCount(), 2);
});

test('a restored Last Watched live player mounted while hidden waits for its first foreground', async t => {
    const { page, video, play } = await mount(t, { stream: { ...movie, contentType: 'live' }, hidden: true });
    assert.equal(play.mock.callCount(), 0);
    document.hidden = false;
    page.onForeground();
    page.onForeground();
    assert.equal(play.mock.callCount(), 1);
    assert.equal(video.paused, false);
});

test('cold episode recovery restores channel navigation from the matching season', async t => {
    const { default: service } = await import('../src/api/SeriesService.js');
    const episodes = [{ id: '123' }, { id: '124' }];
    t.mock.method(service, 'getInfo', async () => ({ episodes: { 1: episodes } }));
    const { page, controls } = await mount(t, {
        stream: { ...movie, contentType: 'episode', seriesId: '12', season: '1', startPaused: true },
    });
    assert.ok(controls.classList.contains('vplayer--has-nav'));
    assert.equal(page._episodes, episodes);
    assert.equal(page._episodeIdx, 0);
});

test('while episode controls are being restored the Play button stays selected', async t => {
    const { default: service } = await import('../src/api/SeriesService.js');
    t.mock.method(service, 'getInfo', async () => ({ episodes: { 1: [{ id: '123' }] } }));
    const { key, video } = await mount(t, {
        stream: { ...movie, contentType: 'episode', seriesId: '12', season: '1', startPaused: true },
    });
    key('Enter');
    assert.equal(video.paused, false);
});

test('a second suspension before metadata keeps the restored time without saving watched progress', async t => {
    const { page, save, play } = await mount(t, {
        stream: { ...movie, startPaused: true, startTime: 81.5 }, ready: false,
    });
    page.onBackground();
    assert.equal(page.getRecoveryState().currentTime, 81.5);
    assert.equal(save.mock.callCount(), 0);
    assert.equal(play.mock.callCount(), 0);
});

test('suspending during a seek or decoder retry keeps the target separate from watched progress', async t => {
    const { page, video, save } = await mount(t);
    page._player.seekTo(57.25);
    video.seeking = true;
    assert.equal(page.getRecoveryState().currentTime, 57.25);
    video.currentTime = 0;
    video.seeking = false;
    video.error = { code: 2 };
    video.send('error');
    page.onBackground();
    assert.equal(page.getRecoveryState().currentTime, 57.25);
    assert.equal(save.mock.callCount(), 0);
});

test('returning before the first canplay does not put a stale resume prompt over the paused movie', async t => {
    const { page, video, root, key, play } = await mount(t, { savedTime: 63, ready: false });
    page.onBackground();
    page.onForeground();
    video.send('loadedmetadata');
    root.send('canplay');
    await Promise.resolve();
    assert.ok(!root.child);
    assert.equal(video.paused, true);
    key('Enter');
    assert.equal(play.mock.callCount(), 2);
});

test('return from suspension puts OK on Play even when Next episode had focus', async t => {
    const { page, video, key, play, node } = await mount(t, {
        stream: { ...movie, contentType: 'episode', seriesId: '12', season: '1', episodes: [{ id: 123 }, { id: 124 }] },
    });
    key('ArrowRight');
    video.currentTime = 42;
    page.onBackground();
    page.onForeground();
    assert.equal(document.activeElement, node('play-btn'));
    key('Enter');
    assert.equal(play.mock.callCount(), 2);
    assert.equal(page._episodeIdx, 0);
    assert.equal(video.currentTime, 42);
});

test('a play rejection without a media error leaves a working OK retry', async t => {
    const { page, video, node, key, play } = await mount(t);
    play.mock.mockImplementationOnce(async () => {
        video.paused = true;
        throw new DOMException('User action required', 'NotAllowedError');
    });
    page._player.load({ ...movie, mode: 'fullscreen' });
    await Promise.resolve();
    assert.equal(node('loading').classList.contains('vplayer__loading--active'), false);
    assert.match(node('error-text').textContent, /OK to retry/);
    key('Enter');
    assert.equal(play.mock.callCount(), 3);
    assert.equal(video.paused, false);
});

test('an older play rejection cannot cancel the controls for a newer channel', async t => {
    const { page, play, video, node } = await mount(t);
    const player = page._player;
    let rejectOld;
    play.mock.mockImplementationOnce(() => new Promise((_, reject) => { rejectOld = reject; }));
    player.load({ url: 'https://example.invalid/old.m3u8', live: true });
    player.load({ url: 'https://example.invalid/current.m3u8', live: true });
    video.paused = true; // The replacement decoder has queued play but is not advancing yet.
    rejectOld(new DOMException('Source changed', 'AbortError'));
    await Promise.resolve();
    assert.equal(node('play-btn').classList.contains('vplayer__play-btn--paused'), true);
    assert.equal(node('error').classList.contains('vplayer__error--active'), false);
});

test('a movie waiting at 0.26 seconds after playing gets a bounded startup retry', async t => {
    const { video, play, runTimer, node, key, timers } = await mount(t);
    for (let attempt = 0; attempt < 3; attempt++) {
        video.send('playing');
        video.currentTime = 0.26;
        video.send('timeupdate');
        video.send('waiting');
        runTimer(300);
        assert.equal(node('loading').classList.contains('vplayer__loading--active'), true);
        runTimer(12000);
        if (attempt < 2) runTimer(2000);
    }
    assert.equal(play.mock.callCount(), 3);
    assert.match(node('error-text').textContent, /OK to retry/);
    assert.equal(timers.size, 0);
    key('Enter');
    assert.equal(play.mock.callCount(), 4);
});

test('a silent live start can be cancelled by selecting another source during retry', async t => {
    const { page, video, play, runTimer, timers, node } = await mount(t, {
        stream: { ...movie, contentType: 'live' }, ready: false,
    });
    runTimer(25000);
    assert.match(node('error-text').textContent, /Retrying/);
    page._player.load({ url: 'https://example.invalid/other.m3u8', live: true });
    assert.equal([...timers.values()].includes(2000), false);
    video.send('playing');
    for (const position of [1, 2, 3]) {
        video.currentTime = position;
        video.send('timeupdate');
    }
    assert.equal([...timers.values()].some(ms => ms === 25000 || ms === 12000), false);
    assert.equal(play.mock.callCount(), 2);
});

test('late metadata and playing from a timed-out request cannot cancel its replacement', async t => {
    const { video, play, runTimer, node } = await mount(t, { ready: false });
    runTimer(25000);
    video.send('loadedmetadata');
    video.send('playing');
    video.send('waiting');
    assert.equal(node('error').classList.contains('vplayer__error--active'), true);
    runTimer(2000);
    assert.equal(play.mock.callCount(), 2);
});

test('explicit pause, stop and Back disarm startup checks without replaying the source', async t => {
    const { page, timers, play, video } = await mount(t);
    const player = page._player;
    const watching = () => [...timers.values()].includes(25000);
    assert.equal(watching(), true);
    player.pause();
    assert.equal(watching(), false);
    player.resume();
    assert.equal(watching(), true);
    player.stop();
    video.send('waiting');
    assert.equal(watching(), false);
    assert.equal([...timers.values()].includes(300), false);
    page.destroy();
    assert.equal(timers.size, 0);
    assert.equal(play.mock.callCount(), 2);
});

test('a slow HLS connection gets time to open and a moving clock cancels the shorter stall timer', async t => {
    const { video, play, timers, runTimer } = await mount(t, {
        stream: { ...movie, contentType: 'live' }, ready: false,
    });
    video.send('stalled');
    assert.equal([...timers.values()].includes(12000), false);
    assert.equal([...timers.values()].includes(25000), true);
    video.send('playing');
    video.currentTime = 0.04;
    video.send('timeupdate');
    video.send('waiting');
    runTimer(300);
    assert.equal([...timers.values()].includes(12000), true);
    video.send('playing');
    video.currentTime = 1;
    video.send('timeupdate');
    video.currentTime = 2.1;
    video.send('timeupdate');
    assert.equal([...timers.values()].some(ms => ms === 12000 || ms === 25000), false);
    assert.equal(play.mock.callCount(), 1);
});

test('a timed-out source keeps its retry prompt until one explicit restart', async t => {
    const { page, play, video, runTimer, node } = await mount(t, { ready: false });
    const player = page._player;
    const failed = t.mock.fn();
    page._rootEl.addEventListener('player:error', failed);
    for (let attempt = 0; attempt < 3; attempt++) {
        runTimer(25000);
        if (attempt < 2) runTimer(2000);
    }
    assert.equal(failed.mock.calls[0].arguments[0].detail.retryable, true);
    assert.equal(player.retryIfFailed(), true);
    assert.equal(player.retryIfFailed(), false);
    assert.equal(play.mock.callCount(), 4);
    assert.equal(video.paused, false);
    assert.equal(node('error').classList.contains('vplayer__error--active'), false);
});

test('opening a stalled movie gives a growing native buffer one extra interval', async t => {
    const { video, runTimer, play, node } = await mount(t);
    let end = 2;
    video.buffered = { length: 1, start: () => 0, end: () => end };
    video.send('playing');
    video.currentTime = 0.26;
    video.send('timeupdate');
    video.send('waiting');
    end = 3;
    runTimer(12000);
    assert.equal(node('error').classList.contains('vplayer__error--active'), false);
    end = 4;
    runTimer(12000);
    runTimer(2000);
    assert.equal(play.mock.callCount(), 2);
});

test('a live-edge jump to 19.28 seconds is not sustained playback', async t => {
    const { video, runTimer, node } = await mount(t, { stream: { ...movie, contentType: 'live' } });
    video.send('playing');
    video.currentTime = 19.28;
    video.send('timeupdate');
    video.send('waiting');
    runTimer(12000);
    assert.match(node('error-text').textContent, /Retrying/);
});

test('OK on a failed mini-player reconnects once and keeps the selected channel', async t => {
    const { default: LiveTVPage } = await import('../src/pages/livetv/LiveTVPage.js');
    const { page, play, root, runTimer, key } = await mount(t, {
        stream: { ...movie, contentType: 'live' }, ready: false,
    });
    const live = new LiveTVPage();
    live._player = page._player;
    live._player.enterMini();
    live._container = new Element();
    live._cache();
    live._el.playerMount = root;
    live._playingId = 7;
    live._region = 4;
    live._viewStreams = [{ stream_id: 7 }];
    const stop = t.mock.method(live, '_stop', () => {});
    live._bind();
    for (let attempt = 0; attempt < 3; attempt++) {
        runTimer(25000);
        if (attempt < 2) runTimer(2000);
    }
    assert.equal(stop.mock.callCount(), 0);
    key('Enter');
    assert.equal(live._playingId, 7);
    assert.equal(live._isFS, false);
    assert.equal(play.mock.callCount(), 4);
    root.send('player:error', { detail: { retryable: false } });
    assert.equal(stop.mock.callCount(), 1);
});

test('scoped automatic resume waits for canplay and never shows a question', async t => {
    const { root, video } = await mount(t, { savedTime: 62, values: { 'player.resume': 'auto' } });
    assert.equal(video.currentTime, 62);
    assert.equal(root.child, undefined);
});

test('paused recovery wins over scoped auto resume', async t => {
    const { root, video, seek } = await mount(t, {
        savedTime: 62, values: { 'player.resume': 'auto' }, stream: { ...movie, startPaused: true, startTime: 25 },
    });
    assert.equal(video.paused, true);
    assert.equal(video.currentTime, 25);
    assert.equal(root.child, undefined);
    assert.equal(seek.mock.callCount(), 1);
});

test('an untimed resume question pauses until Back dismisses it', async t => {
    const { root, video, key, timers } = await mount(t, {
        savedTime: 62, values: { 'player.resumePromptSeconds': 'until-answered' },
    });
    assert.ok(root.child);
    assert.equal(video.paused, true);
    assert.equal(timers.size, 0);
    key('Back');
    await Promise.resolve();
    assert.equal(root.child, null);
    assert.equal(video.paused, false);
});

test('scoped controls use configured seek steps, fit, and always remains visible', async t => {
    const { key, video, node, timers } = await mount(t, { values: {
        'player.controlsSeconds': 'always', 'player.seekSeconds': 15, 'player.fastSeekSeconds': 60, 'player.fit': 'cover',
    } });
    assert.equal(video.style.objectFit, 'cover');
    assert.ok(![...timers.values()].some(delay => delay <= 10000));
    key('ArrowUp');
    key('ArrowRight');
    assert.equal(video.currentTime, 15);
    key('PageUp');
    assert.equal(video.currentTime, 75);
    assert.ok(node('overlay').classList.contains('vplayer__overlay--visible'));
});

test('timed controls maintain one timer and an image fit commit leaves the decoder intact', async t => {
    const { key, video, node, timers, runTimer, load, update } = await mount(t, {
        values: { 'player.controlsSeconds': 2 },
    });
    key('ArrowUp');
    assert.equal([...timers.values()].filter(delay => delay === 2000).length, 1);
    video.currentTime = 67;
    update({ 'player.controlsSeconds': 6, 'player.fit': 'fill' });
    assert.equal(video.style.objectFit, 'fill');
    assert.equal(video.currentTime, 67);
    assert.equal(load.mock.callCount(), 1);
    assert.equal([...timers.values()].filter(delay => delay === 6000).length, 1);
    runTimer(6000);
    assert.equal(node('overlay').classList.contains('vplayer__overlay--visible'), false);
    video.pause();
    assert.equal(node('overlay').classList.contains('vplayer__overlay--visible'), true);
});

test('stream information samples only while open and Back leaves the player loaded', async t => {
    const { page, key, video, node, load, back } = await mount(t, { values: {} });
    const samples = new Map();
    t.mock.method(globalThis, 'setInterval', (fn, delay) => { samples.set(fn, delay); return fn; });
    const clearInterval = globalThis.clearInterval;
    t.mock.method(globalThis, 'clearInterval', id => {
        if (!samples.delete(id) && typeof id !== 'function') clearInterval(id);
    });
    video.videoWidth = 1920;
    video.videoHeight = 1080;
    video.buffered = { length: 1, start: () => 0, end: () => 30 };
    assert.equal(page._player.openStreamInformation(), true);
    assert.equal(page._player.openStreamInformation(), false);
    assert.deepEqual([...samples.values()], [1000]);
    assert.match(node('stream-values').textContent, /1920 × 1080/);
    assert.doesNotMatch(node('stream-values').textContent, /example|https|bitrate|transport/i);
    key('Back');
    assert.equal(samples.size, 0);
    assert.equal(node('stream-info').hidden, true);
    assert.equal(back.mock.callCount(), 0);
    assert.equal(load.mock.callCount(), 1);
});

test('scoped Start over ignores saved progress and never clears it', async t => {
    const clear = t.mock.method(PlaybackProgressService, 'clear');
    const { video, root, seek } = await mount(t, { savedTime: 62, values: { 'player.resume': 'start-over' } });
    assert.equal(video.currentTime, 0);
    assert.equal(root.child, undefined);
    assert.equal(seek.mock.callCount(), 0);
    assert.equal(clear.mock.callCount(), 0);
});

test('manual episode load cancels the previous observer and uses the new episode position', async t => {
    const episodes = [{ id: '1' }, { id: '2' }];
    const stream = { ...movie, contentType: 'episode', contentId: '1', seriesId: '7', season: '1', episodes };
    t.mock.method(SeriesService, 'getEpisodeUrl', () => 'https://example.invalid/replay.mp4');
    const { page, video, seek, load } = await mount(t, { stream, savedTime: 46, values: { 'player.resume': 'auto' }, ready: false });
    const access = t.mock.method(SeriesService, 'getEpisodeAccess', () => assert.fail('Unexpected plain playback access read'));
    const info = t.mock.method(SeriesService, 'getInfo', () => assert.fail('Unexpected season lookup'));
    const before = load.mock.callCount();
    page._nextEpisode();
    assert.equal(load.mock.callCount(), before + 1);
    assert.equal(access.mock.callCount(), 0);
    assert.equal(info.mock.callCount(), 0);
    video.send('loadedmetadata');
    video.send('canplay');
    video.send('progress');
    assert.equal(seek.mock.callCount(), 1);
    assert.equal(video.currentTime, 46);
    assert.deepEqual(page.getDetailsFocus({ episodeId: '1', scrollTop: 125 }), { season: '1', episodeId: '2', scrollTop: 0 });
});

test('backgrounding an untimed question leaves the video paused and releases the modal', async t => {
    const { page, root, video, seek } = await mount(t, {
        savedTime: 62, values: { 'player.resumePromptSeconds': 'until-answered' },
    });
    document.hidden = true;
    page.onBackground();
    await Promise.resolve();
    document.hidden = false;
    page.onForeground();
    video.send('canplay');
    assert.equal(video.paused, true);
    assert.equal(root.child, null);
    assert.equal(seek.mock.callCount(), 0);
});

test('History keeps Info and the resume prompt exclusive through asynchronous dismissal', async t => {
    const { page, node, root, video, key, back, pop, history } = await mount(t, {
        ready: false, savedTime: 62, values: {}, navigation: WebOSBackHandler,
    });
    assert.equal(page._player.openStreamInformation(), true);
    const infoLayer = history.state.layerId;
    video.send('canplay');
    await Promise.resolve();
    assert.equal(root.child, undefined);
    assert.equal(history.state.layerId, infoLayer);
    key('Escape');
    video.send('progress');
    assert.equal(back.mock.callCount(), 1);
    assert.equal(node('stream-info').hidden, true);
    assert.equal(history.state.layerId, infoLayer);
    pop();
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(root.child);
    assert.notEqual(history.state.layerId, infoLayer);
    assert.equal(page._player.openStreamInformation(), false);
    key('Escape');
    assert.equal(page._player.openStreamInformation(), false);
    pop();
    await Promise.resolve();
    assert.equal(root.child, null);
    assert.equal(history.state.layerId, undefined);
    assert.equal(history.state.page, 'player');
    assert.equal(back.mock.callCount(), 2);
    key('Enter');
    assert.equal(video.paused, true);
});

test('backgrounding during deferred resume closes only Info and returns controls to the player', async t => {
    const { page, root, video, key, back, pop, history } = await mount(t, {
        ready: false, savedTime: 62, values: {}, navigation: WebOSBackHandler,
    });
    assert.equal(page._player.openStreamInformation(), true);
    video.send('canplay');
    await Promise.resolve();
    document.hidden = true;
    page.onBackground();
    assert.equal(back.mock.callCount(), 1);
    pop();
    document.hidden = false;
    page.onForeground();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(history.state.layerId, undefined);
    assert.equal(history.state.page, 'player');
    assert.equal(root.child, undefined);
    assert.equal(video.paused, true);
    key('Enter');
    assert.equal(video.paused, false);
});

test('paused scoped recovery waits for the exact position while the seekable range expands', async t => {
    const { page, video, seek, play } = await mount(t, {
        ready: false, values: {}, stream: { ...movie, startPaused: true, startTime: 60 },
    });
    let end = 10;
    video.seekable = { length: 1, start: () => 0, end: () => end };
    video.send('loadedmetadata');
    video.send('canplay');
    assert.equal(video.currentTime, 0);
    assert.equal(page._player.getRecoveryTime(), 60);
    end = 50;
    video.send('progress');
    assert.equal(video.currentTime, 0);
    end = 80;
    video.send('progress');
    video.send('canplay');
    assert.equal(video.currentTime, 60);
    assert.equal(video.paused, true);
    assert.equal(play.mock.callCount(), 0);
    assert.equal(seek.mock.calls.filter(call => call.result === true).length, 1);
});

test('switching VOD clears the old timeline until the new duration is known', async t => {
    const { page, video, node } = await mount(t, { values: {} });
    video.currentTime = 120;
    page._player.seekTo(120);
    assert.equal(node('time-total').textContent, '5:00');
    video.duration = NaN;
    page._player.load({ ...movie, mode: 'fullscreen' });
    video.send('loadedmetadata');
    assert.equal(node('time-current').textContent, '0:00');
    assert.equal(node('time-total').textContent, '--:--');
    assert.equal(node('progress-fill').style.width, '0%');
    video.duration = 420;
    video.send('durationchange');
    assert.equal(node('time-total').textContent, '7:00');
});

test('a late paired native pop repairs the Info Back before Resume can open', async t => {
    let now = 10_000;
    t.mock.method(Date, 'now', () => now);
    const { page, root, video, key, runTimer, back, pop, history } = await mount(t, {
        ready: false, savedTime: 62, values: {}, navigation: WebOSBackHandler,
    });
    assert.equal(page._player.openStreamInformation(), true);
    video.send('canplay');
    key('Back');
    assert.equal(back.mock.callCount(), 0);
    runTimer(100);
    pop();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(history.state.layerId, undefined);
    assert.equal(root.child, undefined);
    video.send('progress');
    assert.equal(history.state.layerId, undefined);

    now += 50;
    pop();
    assert.equal(history.state.page, 'player');
    assert.equal(history.state.layerId, undefined);
    assert.equal(back.mock.callCount(), 1);

    now += 351;
    runTimer(401);
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(root.child);
    assert.ok(history.state.layerId);
    assert.equal(history.state.page, 'player');
});

test('shorter known media retires an impossible recovery target and saves subsequent progress', async t => {
    const { page, video, key, save, seek } = await mount(t, {
        ready: false, values: {}, stream: { ...movie, startPaused: true, startTime: 120 },
    });
    video.duration = NaN;
    video.send('loadedmetadata');
    assert.equal(page._player.getRecoveryTime(), 120);

    video.duration = 90;
    video.seekable = { length: 1, start: () => 0, end: () => 90 };
    video.send('durationchange');
    assert.equal(page._player.getRecoveryTime(), 0);
    assert.equal(video.currentTime, 0);
    assert.equal(seek.mock.calls.filter(call => call.result === true).length, 0);

    key('Enter');
    video.currentTime = 21;
    page.onBackground();
    assert.deepEqual(save.mock.calls[0].arguments, ['movie:123', 21, 90]);
    assert.equal(page.getRecoveryState().currentTime, 21);
});

for (const timing of ['before', 'after']) {
    test('terminal fullscreen Live error ' + timing + ' Info pop waits for native Back repair', async t => {
        let now = 10_000;
        t.mock.method(Date, 'now', () => now);
        const { default: LiveTVPage } = await import('../src/pages/livetv/LiveTVPage.js');
        const { page, root, video, key, runTimer, back, pop, history } = await mount(t, {
            stream: { ...movie, contentType: 'live' }, ready: false, values: {}, navigation: WebOSBackHandler,
        });
        const live = new LiveTVPage();
        live._player = page._player;
        live._player.enterMini();
        live._container = new Element();
        live._cache();
        live._el.playerMount = root;
        live._el.chList.querySelectorAll = () => [];
        live._playingId = 7;
        live._region = 4;
        t.mock.method(live, '_focusTo', () => {});
        live._bind();
        const stop = t.mock.method(live, '_stop');
        WebOSBackHandler.pushPageState('livetv');
        live._goFullscreen();
        document.addEventListener('webos:back', event => {
            if (event.detail.state?.page === 'livetv') live.onHistoryBack();
        });

        const fail = () => {
            video.error = { code: 3 };
            video.send('error');
        };
        assert.equal(live._player.openStreamInformation(), true);
        key('Back');
        runTimer(100);
        if (timing === 'before') fail();
        pop();
        if (timing === 'after') fail();
        assert.equal(back.mock.callCount(), 1);
        assert.equal(stop.mock.callCount(), 0);
        assert.equal(history.state.fullscreen, true);

        now += 50;
        pop();
        assert.equal(history.state.fullscreen, true);
        assert.equal(live._isFS, true);
        now += 351;
        runTimer(401);
        assert.equal(back.mock.callCount(), 2);
        assert.equal(stop.mock.callCount(), 1);
        pop();
        assert.equal(history.state.fullscreen, undefined);
        assert.equal(live._isFS, false);
        assert.equal(live._player.isActive(), false);
    });
}

for (const replacement of ['retune', 'destroy']) {
    test(replacement + ' discards a terminal notification deferred after Info closes', async t => {
        t.mock.method(Date, 'now', () => 10_000);
        const { page, root, video, key, runTimer, pop, timers } = await mount(t, {
            ready: false, values: {}, navigation: WebOSBackHandler,
        });
        const terminal = t.mock.fn();
        root.addEventListener('player:error', terminal);
        assert.equal(page._player.openStreamInformation(), true);
        key('Back');
        runTimer(100);
        video.error = { code: 3 };
        video.send('error');
        pop();
        assert.equal(terminal.mock.callCount(), 0);
        const deferred = [...timers.entries()].find(([, delay]) => delay === 401)?.[0];
        assert.ok(deferred);

        if (replacement === 'retune') page._player.load({ ...movie, mode: 'fullscreen' });
        else page.destroy();

        assert.equal(timers.has(deferred), false);
        deferred(); // Simulate a task already queued despite cancellation.
        assert.equal(terminal.mock.callCount(), 0);
    });
}

test('confirmed playback retires a recovery target that remains inside a seekable gap', async t => {
    const { page, video, key, save, seek } = await mount(t, {
        ready: false, values: {}, stream: { ...movie, startPaused: true, startTime: 60 },
    });
    video.duration = 90;
    video.seekable = { length: 2, start: index => [0, 75][index], end: index => [45, 90][index] };
    video.send('loadedmetadata');
    video.send('canplay');
    assert.equal(page._player.getRecoveryTime(), 60);
    assert.equal(video.currentTime, 0);
    key('Enter');
    video.currentTime = 21;
    video.send('timeupdate');
    assert.equal(page._player.getCurrentTime(), 21);

    video.seekable = { length: 1, start: () => 0, end: () => 90 };
    video.send('progress');
    assert.equal(video.currentTime, 21);
    assert.equal(seek.mock.calls.filter(call => call.result === true).length, 0);
    page.onBackground();
    assert.deepEqual(save.mock.calls[0].arguments, ['movie:123', 21, 90]);
    assert.equal(page.getRecoveryState().currentTime, 21);
});

test('decoder failure cannot be restarted by focused Play or a foreground OK', async t => {
    const { page, video, key, play } = await mount(t, {
        stream: { ...movie, contentType: 'live' }, values: {},
    });
    video.error = { code: 3 };
    video.send('error');
    key('Enter');
    page.onBackground();
    page.onForeground();
    key('Enter');
    assert.equal(play.mock.callCount(), 1);
});

for (const order of ['key-first', 'pop-first', 'late-pop']) {
    test('paired standalone Live Back preserves Home in ' + order + ' order', async t => {
        t.mock.method(Date, 'now', () => 10_000);
        const { key, runTimer, back, pop, history } = await mount(t, {
            stream: { ...movie, contentType: 'live' }, values: {}, navigation: WebOSBackHandler, backPage: 'home',
        });
        if (order === 'pop-first') {
            pop();
            key('Back');
            assert.equal(back.mock.callCount(), 0);
        } else {
            key('Back');
            assert.equal(back.mock.callCount(), 0);
            if (order === 'late-pop') runTimer(100);
            pop();
            if (order === 'late-pop') pop();
        }
        assert.equal(history.state.page, 'home');
    });
}

test('Info History Back cancels retry and ignores an already queued callback', async t => {
    const { page, video, pop, timers, play, history } = await mount(t, {
        stream: { ...movie, contentType: 'live' }, values: {}, navigation: WebOSBackHandler,
    });
    assert.equal(page._player.openStreamInformation(), true);
    video.error = { code: 2 };
    video.send('error');
    const queued = [...timers.entries()].find(([, delay]) => delay === 2000)?.[0];
    assert.ok(queued);
    pop();
    assert.equal(history.state.page, 'player');
    assert.equal(timers.has(queued), false);
    queued();
    assert.equal(play.mock.callCount(), 1);
});

for (const order of ['key-first', 'pop-first', 'late-pop']) {
    test('paired embedded Live Back preserves the same preview in ' + order + ' order', async t => {
        t.mock.method(Date, 'now', () => 10_000);
        const { default: LiveTVPage } = await import('../src/pages/livetv/LiveTVPage.js');
        const { page, root, video, key, runTimer, back, pop, history, timers, load } = await mount(t, {
            stream: { ...movie, contentType: 'live' }, values: {}, navigation: WebOSBackHandler, backPage: 'home',
        });
        root.removeEventListener('player:back', page._backHandler);
        const live = new LiveTVPage(undefined, page._reader, () => ({}));
        live._player = page._player;
        live._player.enterMini();
        live._container = new Element();
        live._cache();
        live._el.playerMount = root;
        live._el.chList.querySelectorAll = () => [];
        live._playingId = 7;
        live._region = 4;
        t.mock.method(live, '_focusTo', () => {});
        WebOSBackHandler.pushPageState('livetv');
        live._bind();
        live._goFullscreen();
        document.addEventListener('webos:back', event => {
            if (event.detail.state?.page === 'livetv') live.onHistoryBack(event.detail.state);
        });
        video.error = { code: 2 };
        video.send('error');
        const queued = [...timers.entries()].find(([, delay]) => delay === 2000)?.[0];
        assert.ok(queued);
        if (order === 'pop-first') {
            pop();
            key('Back');
            assert.equal(back.mock.callCount(), 0);
        } else {
            key('Back');
            assert.equal(back.mock.callCount(), 0);
            if (order === 'late-pop') runTimer(100);
            pop();
            if (order === 'late-pop') pop();
        }
        assert.equal(history.state.page, 'livetv');
        assert.equal(history.state.fullscreen, undefined);
        assert.equal(live._isFS, false);
        assert.equal(live._player.isActive(), true);
        assert.equal(live._playingId, 7);
        assert.equal(timers.has(queued), false);
        queued();
        assert.equal(load.mock.callCount(), 1);
        live.destroy();
    });
}

test('decoder failure reported while hidden remains terminal after foreground and pointer Play', async t => {
    const { page, video, node, play } = await mount(t, {
        stream: { ...movie, contentType: 'live' }, values: {},
    });
    document.hidden = true;
    page.onBackground();
    video.error = { code: 3 };
    video.send('error');
    assert.doesNotMatch(node('error-text').textContent, /OK to retry/i);
    document.hidden = false;
    page.onForeground();
    node('play-btn').send('click');
    assert.equal(play.mock.callCount(), 1);
});

for (const presentation of ['standalone', 'embedded']) {
    test(presentation + ' Live foreground restores intent after Info and a queued retry', async t => {
        const { page, video, pop, timers, play } = await mount(t, {
            stream: { ...movie, contentType: 'live' }, values: {}, navigation: WebOSBackHandler,
        });
        let view = page;
        if (presentation === 'embedded') {
            const { default: LiveTVPage } = await import('../src/pages/livetv/LiveTVPage.js');
            view = new LiveTVPage();
            view._player = page._player;
        }
        assert.equal(page._player.openStreamInformation(), true);
        video.error = { code: 2 };
        video.send('error');
        const queued = [...timers.entries()].find(([, delay]) => delay === 2000)?.[0];
        assert.ok(queued);
        document.hidden = true;
        view.onBackground();
        pop();
        assert.equal(timers.has(queued), false);
        queued();
        assert.equal(play.mock.callCount(), 1);
        document.hidden = false;
        view.onForeground();
        view.onForeground();
        assert.equal(play.mock.callCount(), 2);
    });
}

test('a late Info pop leaves a foreground Live access check in progress', async t => {
    const { page, video, pop, play } = await mount(t, {
        stream: { ...movie, contentType: 'live' }, values: {}, navigation: WebOSBackHandler,
    });
    let admit;
    page._player._currentInfo.authorizeReopen = () => new Promise(resolve => { admit = resolve; });
    assert.equal(page._player.openStreamInformation(), true);
    video.error = { code: 2 };
    video.send('error');
    document.hidden = true;
    page.onBackground();
    document.hidden = false;
    page.onForeground();
    assert.equal(typeof admit, 'function');
    pop();
    admit({ format: 'hls' });
    await Promise.resolve();
    assert.equal(play.mock.callCount(), 2);
});

test('Quick settings repeats 20 cycles without retiring playback or retaining modal resources', async t => {
    const { page, key, node, load, controls, pop, history, timers, video, play } = await mount(t, {
        values: {}, navigation: WebOSBackHandler,
    });
    const samples = new Map();
    t.mock.method(globalThis, 'setInterval', fn => { samples.set(fn, true); return fn; });
    const clearInterval = globalThis.clearInterval;
    t.mock.method(globalThis, 'clearInterval', id => {
        if (!samples.delete(id) && typeof id !== 'function') clearInterval(id);
    });
    video.currentTime = 80;
    const gear = node('quick-btn');
    const quick = page._player._quick;
    let peakTimers = 0;
    for (let cycle = 0; cycle < 20; cycle++) {
        key('ArrowRight');
        key('ArrowRight');
        if (cycle % 2) gear.click();
        else key('Enter');
        await Promise.resolve();
        assert.equal(quick.active, true);
        assert.equal(history.state.page, 'player');
        assert.equal(quick.state.buttons.length, 2);
        assert.equal(samples.size, 1);
        assert.equal(node('overlay').inert, true);
        assert.equal([...timers.values()].includes(4000), false);
        key('ChannelUp');
        key('Enter');
        await Promise.resolve();
        assert.equal(WebOSBackHandler._layers.length, 2);
        if (cycle % 2) key('Escape');
        pop();
        assert.equal(quick.active, true);
        await Promise.resolve();
        if (cycle % 2) quick.state.close.click();
        pop();
        assert.equal(quick.active, false);
        assert.equal(WebOSBackHandler._layers.length, 0);
        assert.equal(document.activeElement, gear);
        assert.equal(controls.children.length, 0);
        assert.equal(samples.size, 0);
        peakTimers = Math.max(peakTimers, timers.size);
    }
    assert.ok(peakTimers <= 2);
    assert.equal(page._player._els.video, video);
    assert.equal(video.paused, false);
    assert.equal(video.currentTime, 80);
    assert.equal(load.mock.callCount(), 1);
    assert.equal(play.mock.callCount(), 1);
});

test('Arabic Quick settings previews and restores fit on background, then explicitly saves the default', async t => {
    const saveFit = t.mock.fn(async () => ({ ok: true }));
    const { page, key, node, pop, video, play, load } = await mount(t, {
        values: {}, language: 'ar', navigation: WebOSBackHandler, saveFit,
        stream: { ...movie, startPaused: true },
    });
    const quick = page._player._quick;
    node('quick-btn').click();
    await Promise.resolve();
    assert.equal(quick.state.root.dir, 'rtl');
    assert.match(quick.state.buttons[0].children[0].textContent, /[؀-ۿ]/);
    key('Enter');
    await Promise.resolve();
    key('ArrowDown');
    assert.equal(video.style.objectFit, 'cover');
    assert.equal(saveFit.mock.callCount(), 0);
    document.hidden = true;
    page.onBackground();
    assert.equal(video.style.objectFit, 'contain');
    pop();
    await Promise.resolve();
    pop();
    document.hidden = false;
    page.onForeground();
    assert.equal(quick.active, false);

    node('quick-btn').click();
    await Promise.resolve();
    key('ArrowDown');
    key('Enter');
    await Promise.resolve();
    key('ArrowDown');
    key('Enter');
    await Promise.resolve();
    assert.deepEqual(saveFit.mock.calls.map(call => call.arguments), [['cover', 3]]);
    pop();
    pop();
    assert.equal(load.mock.callCount(), 1);
    assert.equal(play.mock.callCount(), 0);
    assert.equal(video.paused, true);
});

test('Quick settings holds delayed resume until the panel closes', async t => {
    const { page, key, node, root, pop, video, history } = await mount(t, {
        ready: false, savedTime: 62, values: {}, navigation: WebOSBackHandler,
    });
    node('quick-btn').click();
    await Promise.resolve();
    const quickLayer = history.state.layerId;
    video.send('canplay');
    await Promise.resolve();
    assert.equal(root.child, undefined);
    key('Escape');
    pop();
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(root.child);
    assert.notEqual(history.state.layerId, quickLayer);
    pop();
});

test('terminal error cancels the queued fit preview and nested layer before notification', async t => {
    const { key, node, root, pop, video, history } = await mount(t, {
        values: {}, navigation: WebOSBackHandler,
    });
    const failure = t.mock.fn();
    root.addEventListener('player:error', failure);
    node('quick-btn').click();
    await Promise.resolve();
    key('Enter');
    await Promise.resolve();
    key('ArrowDown');
    assert.equal(video.style.objectFit, 'cover');
    video.error = { code: 3 };
    video.send('error');
    assert.equal(video.style.objectFit, 'contain');
    assert.equal(failure.mock.callCount(), 0);
    pop();
    await Promise.resolve();
    pop();
    await Promise.resolve();
    assert.equal(history.state.layerId, undefined);
    assert.equal(failure.mock.callCount(), 1);
});

test('fullscreen Live Quick settings consumes remote and native Back without retuning', async t => {
    const { default: LiveTVPage } = await import('../src/pages/livetv/LiveTVPage.js');
    const { page, root, video, node, key, pop, history, load } = await mount(t, {
        stream: { ...movie, contentType: 'live' }, values: {}, navigation: WebOSBackHandler,
    });
    const live = new LiveTVPage();
    live._player = page._player;
    live._player.enterMini();
    live._container = new Element();
    live._cache();
    live._el.playerMount = root;
    live._el.chList.querySelectorAll = () => [];
    live._playingId = 7;
    live._region = 4;
    t.mock.method(live, '_focusTo', () => {});
    live._bind();
    const switchChannel = t.mock.method(live, '_switchChannel');
    WebOSBackHandler.pushPageState('livetv');
    live._goFullscreen();

    key('ArrowRight');
    key('ArrowRight');
    key('ArrowRight');
    key('Enter');
    await Promise.resolve();
    assert.equal(page._player._quick.active, true);
    key('ChannelUp');
    key('ArrowDown');
    key('Back');
    pop();
    assert.equal(page._player._quick.active, false);
    assert.equal(document.activeElement, node('quick-btn'));
    assert.equal(history.state.fullscreen, true);
    assert.equal(switchChannel.mock.callCount(), 0);
    assert.equal(load.mock.callCount(), 1);
    assert.equal(video.paused, false);
});

test('closing Quick settings keeps an already queued retry for the current item', async t => {
    const { key, node, pop, video, load, runTimer } = await mount(t, {
        values: {}, navigation: WebOSBackHandler,
    });
    node('quick-btn').click();
    await Promise.resolve();
    video.error = { code: 2 };
    video.send('error');
    key('Escape');
    pop();
    runTimer(2000);
    assert.equal(load.mock.callCount(), 2);
});

test('terminal error after a nested native Back fallback waits for the paired pop repair', async t => {
    let now = 10_000;
    t.mock.method(Date, 'now', () => now);
    const { key, node, root, pop, video, history, back, runTimer } = await mount(t, {
        values: {}, navigation: WebOSBackHandler,
    });
    const failure = t.mock.fn();
    root.addEventListener('player:error', failure);
    node('quick-btn').click();
    await Promise.resolve();
    const panel = history.state.layerId;
    key('Enter');
    await Promise.resolve();
    key('Back');
    runTimer(100);
    pop();
    assert.equal(history.state.layerId, panel);
    video.error = { code: 3 };
    video.send('error');
    assert.equal(back.mock.callCount(), 1);
    now += 50;
    pop();
    assert.equal(history.state.layerId, panel);
    assert.equal(failure.mock.callCount(), 0);
    now += 351;
    runTimer(401);
    assert.equal(back.mock.callCount(), 2);
    pop();
    await Promise.resolve();
    assert.equal(history.state.page, 'player');
    assert.equal(failure.mock.callCount(), 1);
});

test('track removal closes the stale picker and focuses the nearest Quick settings row', async t => {
    const { page, node, key, pop, history, back } = await mount(t, { values: {}, navigation: WebOSBackHandler });
    const { _player: player } = page;
    let notify;
    let available = true;
    player.load({
        ...movie, mode: 'fullscreen',
        trackAdapter: {
            verified: true,
            read: kind => available && kind === 'audio' ? {
                selected: 'a', options: [{ id: 'a', language: 'en' }, { id: 'b', language: 'ar' }],
            } : null,
            select: () => true,
            subscribe(callback) { notify = callback; return () => { notify = null; }; },
        },
    });
    player._els.video.send('loadedmetadata');
    node('quick-btn').click();
    await Promise.resolve();
    key('ArrowDown');
    key('Enter');
    await Promise.resolve();
    assert.equal(player._quick.state.picker.root.hidden, undefined);
    available = false;
    notify();
    assert.equal(back.mock.callCount(), 1);
    pop();
    assert.ok(history.state.layerId);
    assert.deepEqual(player._quick.state.buttons.map(button => button.dataset.choice), ['fit', undefined]);
    assert.equal(document.activeElement, player._quick.state.close);
    pop();
});

test('embedded Live blocks its Quick settings gear during channel admission', async t => {
    const { default: LiveTVPage } = await import('../src/pages/livetv/LiveTVPage.js');
    const { default: LiveService } = await import('../src/api/LiveService.js');
    const { page, root, node, video, pop, back, history } = await mount(t, { values: {}, navigation: WebOSBackHandler });
    const session = {};
    const live = new LiveTVPage(undefined, page._reader, () => session);
    live._container = new Element();
    live._cache();
    live._el.playerMount = root;
    live._el.chList.querySelectorAll = () => [];
    live._playingId = 7;
    live._region = 4;
    t.mock.method(live, '_focusTo', () => {});
    live._bind();
    page.destroy();
    await live._player.mount(root);
    WebOSBackHandler.pushPageState('livetv');
    live._player.load({ ...movie, mode: 'mini', live: true });
    video.send('loadedmetadata');
    live._goFullscreen();
    let deny;
    t.mock.method(LiveService, 'getPlaybackChannel', () => new Promise(resolve => { deny = resolve; }));
    try {
        const tune = live._requestTune({ stream_id: 8 });
        node('quick-btn').click();
        assert.equal(live._player._quick.active, false);
        assert.equal(history.state.layerId, undefined);
        deny({ reason: 'channel-unavailable' });
        assert.equal(await tune, false);
        assert.equal(back.mock.callCount(), 1);
        pop();
        assert.equal(history.state.fullscreen, undefined);
        assert.equal(live._outputDecision.reason, 'channel-unavailable');
    } finally {
        live._player.destroy();
    }
});

for (const interruption of ['error', 'ended']) {
    test('playback ' + interruption + ' after nested pop-first Back consumes the trailing native key', async t => {
        let now = 10_000;
        t.mock.method(Date, 'now', () => now);
        const { back, history, key, node, pop, video } = await mount(t, {
            values: {}, navigation: WebOSBackHandler,
        });
        node('quick-btn').click();
        await Promise.resolve();
        const panel = history.state.layerId;
        key('Enter');
        await Promise.resolve();
        pop();
        assert.equal(history.state.layerId, panel);
        if (interruption === 'error') video.error = { code: 3 };
        video.send(interruption);
        assert.equal(back.mock.callCount(), 1);
        pop();
        await Promise.resolve();
        assert.equal(history.state.page, 'player');
        assert.equal(history.state.layerId, undefined);
        now += 50;
        key('Back');
        assert.equal(back.mock.callCount(), 1);
        now += 401;
        key('Escape');
        assert.equal(back.mock.callCount(), 2);
    });
}

test('Arabic player generates a missing movie name without storing display copy', async t => {
    const { node, page } = await mount(t, { language: 'ar', stream: { ...movie, startPaused: true } });
    assert.equal(node('title').textContent, 'فيلم');
    assert.equal(page._historyEntry.name, '');
});

test('Arabic player preserves a provider episode title that matches the legacy fallback shape', async t => {
    const stream = {
        contentId: '5', contentType: 'episode', seriesId: '1', season: '2', episodeIdx: 4,
        url: movie.url, title: 'Series', episodeTitle: 'Episode 5', episodeNumber: 5,
    };
    t.mock.method(SeriesService, 'getInfo', async () => ({}));
    const { node } = await mount(t, { language: 'ar', stream });
    assert.equal(node('title').textContent, 'Series');
    assert.match(node('subtitle').textContent, /Episode 5/);
});

test('cold replay displays a provider title when the existing season read returns without reloading video', async t => {
    let resolve;
    t.mock.method(SeriesService, 'getInfo', () => new Promise(done => { resolve = done; }));
    const { node, load } = await mount(t, {
        language: 'ar',
        stream: { ...movie, contentType: 'episode', seriesId: '12', season: '1', episodeIdx: 4, startPaused: true },
    });
    assert.match(node('subtitle').textContent, /الحلقة ٥/);
    resolve({ episodes: { 1: [{ id: movie.contentId, title: 'Episode 5' }] } });
    await Promise.resolve();
    assert.match(node('subtitle').textContent, /Episode 5/);
    assert.equal(load.mock.callCount(), 1);
});

test('cold replay refreshes a missing-title label from the provider number without reloading', async t => {
    let resolve;
    t.mock.method(SeriesService, 'getInfo', () => new Promise(done => { resolve = done; }));
    const { node, load, page } = await mount(t, {
        language: 'ar',
        stream: { ...movie, contentType: 'episode', seriesId: '12', season: '1', episodeIdx: 0, startPaused: true },
    });
    assert.match(node('subtitle').textContent, /الحلقة ١/);
    resolve({ episodes: { 1: [{ id: movie.contentId, sort: 5 }] } });
    await Promise.resolve();
    assert.match(node('subtitle').textContent, /الحلقة ٥/);
    assert.equal(page._episodeIdx, 0);
    assert.equal(page._historyEntry.contentId, movie.contentId);
    assert.equal(load.mock.callCount(), 1);
});

const automationEpisode = {
    contentId: '7', contentType: 'episode', seriesId: '3', season: '1', episodeIdx: 0,
    url: 'https://example.invalid/episode.mp4', title: 'Synthetic series',
    episodes: [{ id: '7', season: 1 }, { id: '8', season: 1 }],
};

test('genuine episode end offers Play now once and commits playback after the managed layer closes', async t => {
    const url = t.mock.method(SeriesService, 'getEpisodeUrl', () => 'https://example.invalid/next.mp4');
    const { page, node, video, back, history, pop, load } = await mount(t, {
        stream: automationEpisode, values: { 'player.nextEpisode': 'ask' }, navigation: WebOSBackHandler,
    });
    video.send('ended');
    assert.equal(history.state.layerId, undefined);
    video.ended = true;
    video.send('ended');
    const layer = history.state.layerId;
    assert.ok(layer);
    video.send('ended');
    assert.equal(history.state.layerId, layer);
    assert.equal(node('next-prompt').hidden, false);
    assert.equal(page._player.openQuickSettings(), false);
    node('next-play').click();
    node('next-play').click();
    assert.equal(back.mock.callCount(), 1);
    assert.equal(url.mock.callCount(), 0);
    pop();
    await Promise.resolve();
    assert.equal(url.mock.callCount(), 1);
    assert.equal(load.mock.callCount(), 2);
    assert.equal(page._historyEntry.contentId, '8');
});

test('automatic next waits ten seconds and Back cancels it without leaving the player', async t => {
    let now = 10_000;
    t.mock.method(Date, 'now', () => now);
    const url = t.mock.method(SeriesService, 'getEpisodeUrl', () => 'https://example.invalid/next.mp4');
    const { key, back, pop, node, video, runTimer, history } = await mount(t, {
        stream: automationEpisode, values: { 'player.nextEpisode': 'auto' }, navigation: WebOSBackHandler,
    });
    video.ended = true;
    video.send('ended');
    assert.equal(node('next-countdown').textContent, 'Playing in 10s');
    now += 9_000;
    runTimer(1000);
    assert.equal(node('next-countdown').textContent, 'Playing in 1s');
    key('Escape');
    assert.equal(back.mock.callCount(), 1);
    pop();
    assert.equal(history.state.page, 'player');
    assert.equal(history.state.layerId, undefined);
    assert.equal(url.mock.callCount(), 0);
    assert.equal(node('next-prompt').hidden, true);
});

test('timer and VOD end stop playback once, save progress and take precedence over automatic next', async t => {
    let now = 10_000;
    t.mock.method(Date, 'now', () => now);
    const url = t.mock.method(SeriesService, 'getEpisodeUrl', () => 'https://example.invalid/next.mp4');
    const { page, root, video, save, load, history } = await mount(t, {
        stream: automationEpisode, values: { 'player.nextEpisode': 'auto', 'player.sleep': 15 },
        navigation: WebOSBackHandler,
    });
    const deadline = page.getSleepCheckpoint().deadline;
    now = deadline - 1;
    page._player.checkSleep();
    assert.equal(root.querySelector('.vplayer__sleep-text').textContent, 'Playback stops in 0:01');
    now = deadline;
    video.currentTime = video.duration;
    video.ended = true;
    video.send('ended');
    video.send('ended');
    assert.equal(load.mock.callCount(), 2);
    assert.equal(url.mock.callCount(), 0);
    assert.equal(save.mock.callCount(), 1);
    assert.equal(history.state.layerId, undefined);
    assert.equal(page.getRecoveryState(), null);
    assert.equal(root.querySelector('.vplayer__sleep-text').textContent, 'Playback stopped by sleep timer');
});

test('sleep deadline survives a Live source change and must be checked before foreground resume', async t => {
    let now = 10_000;
    t.mock.method(Date, 'now', () => now);
    const { page, play, load, root } = await mount(t, {
        stream: { ...movie, contentType: 'live' }, values: { 'player.sleep': 15 },
    });
    const original = page.getSleepCheckpoint();
    now += 60_000;
    page._player.load({ url: 'https://example.invalid/channel.m3u8', mode: 'fullscreen', live: true });
    assert.deepEqual(page.getSleepCheckpoint(), original);
    document.hidden = true;
    page.onBackground();
    now = original.deadline;
    document.hidden = false;
    page.onForeground();
    assert.equal(play.mock.callCount(), 2);
    assert.equal(load.mock.callCount(), 3);
    assert.equal(root.querySelector('.vplayer__sleep-text').textContent, 'Playback stopped by sleep timer');
});

test('sleep modes use the session picker and omit end of video on Live', async t => {
    const { page } = await mount(t, {
        stream: { ...movie, contentType: 'live' }, values: { 'player.sleep': 'off' }, language: 'ar',
    });
    const sleep = page._player._quickRows('ar', () => true).find(row => row.id === 'sleep');
    assert.deepEqual(sleep.items.map(item => item.value), ['off', 15, 30, 45, 60, 90]);
    assert.equal(sleep.title, 'مؤقت النوم');
    assert.equal(sleep.confirm(30).ok, true);
    assert.equal(page.getSleepCheckpoint().value, 30);
});

for (const suspend of [false, true]) {
    test('automatic selection ' + (suspend ? 'is invalidated by suspension after its timer fires' : 'starts one episode at the deadline'), async t => {
        let now = 10_000;
        t.mock.method(Date, 'now', () => now);
        const url = t.mock.method(SeriesService, 'getEpisodeUrl', () => 'https://example.invalid/next.mp4');
        const { page, pop, back, runTimer, video, load } = await mount(t, {
            stream: automationEpisode, values: { 'player.nextEpisode': 'auto' }, navigation: WebOSBackHandler,
        });
        video.ended = true;
        video.send('ended');
        now += 10_000;
        runTimer(1000);
        assert.equal(back.mock.callCount(), 1);
        if (suspend) {
            document.hidden = true;
            page.onBackground();
            document.hidden = false;
            page.onForeground();
        }
        pop();
        await Promise.resolve();
        assert.equal(url.mock.callCount(), suspend ? 0 : 1);
        assert.equal(load.mock.callCount(), suspend ? 1 : 2);
    });
}

test('Back cancels Play now even after it requests its layer traversal', async t => {
    const url = t.mock.method(SeriesService, 'getEpisodeUrl', () => 'https://example.invalid/next.mp4');
    const { node, key, back, pop, video } = await mount(t, {
        stream: automationEpisode, values: { 'player.nextEpisode': 'ask' }, navigation: WebOSBackHandler,
    });
    video.ended = true;
    video.send('ended');
    node('next-play').click();
    key('Back');
    assert.equal(back.mock.callCount(), 1);
    pop();
    await Promise.resolve();
    assert.equal(url.mock.callCount(), 0);
});

test('episode end during Resume dismissal waits for the parent History entry', async t => {
    const { node, root, back, pop, history, video } = await mount(t, {
        stream: automationEpisode, savedTime: 62, values: { 'player.nextEpisode': 'ask' }, navigation: WebOSBackHandler,
    });
    const resume = history.state.layerId;
    assert.ok(resume);
    root.child.querySelector('#resume-no').click();
    video.ended = true;
    video.send('ended');
    assert.equal(history.state.layerId, resume);
    assert.equal(back.mock.callCount(), 1);
    pop();
    await Promise.resolve();
    await Promise.resolve();
    assert.notEqual(history.state.layerId, resume);
    assert.ok(history.state.layerId);
    assert.equal(node('next-prompt').hidden, false);
    pop();
    assert.equal(history.state.page, 'player');
    assert.equal(history.state.layerId, undefined);
});

test('a genuine replay end fires a newly armed end-of-video timer without loading the source twice', async t => {
    const { page, root, video, load } = await mount(t, {
        stream: movie, values: { 'player.sleep': 'off' },
    });
    video.ended = true;
    video.send('ended');
    video.ended = false;
    video.send('playing');
    const sleep = page._player._quickRows('en', () => true).find(row => row.id === 'sleep');
    assert.equal(sleep.confirm('end').ok, true);
    video.ended = true;
    video.send('ended');
    assert.equal(load.mock.callCount(), 2);
    assert.equal(page._player.isActive(), false);
    assert.equal(root.querySelector('.vplayer__sleep-text').textContent, 'Playback stopped by sleep timer');
});

test('a miniature Live expiry announces the stop outside the discarded preview', async t => {
    const { default: LiveTVPage } = await import('../src/pages/livetv/LiveTVPage.js');
    let now = 10_000;
    t.mock.method(Date, 'now', () => now);
    const { page, root } = await mount(t, { values: { 'player.sleep': 15 } });
    page.destroy();
    const live = new LiveTVPage(undefined, page._reader, () => ({}));
    live._container = new Element();
    live._cache();
    live._el.playerMount = root;
    live._el.chList.querySelectorAll = () => [];
    live._playingId = 7;
    live._region = 4;
    try {
        await live._player.mount(root);
        live._el.playerPanel.classList.add('info-panel--active');
        live._player.load({ ...movie, mode: 'mini', live: true });
        now = live.getSleepCheckpoint().deadline;
        live.onForeground();
        assert.equal(live._playingId, null);
        assert.equal(live._el.playerPanel.classList.contains('info-panel--active'), false);
        assert.equal(live._el.outputStatus.hidden, false);
        assert.equal(live._el.outputStatus.textContent, 'Playback stopped by sleep timer');
    } finally {
        live._player.destroy();
    }
});

test('a cold sleep deadline crossed during restore stops once before opening a source', async t => {
    const { default: SleepTimer } = await import('../src/services/SleepTimer.js');
    const restore = SleepTimer.prototype.restore;
    const now = Date.now();
    t.mock.method(Date, 'now', () => now);
    t.mock.method(SleepTimer.prototype, 'restore', function (checkpoint, live) {
        let reads = 0;
        this.now = () => ++reads === 1 ? now : checkpoint.deadline;
        return restore.call(this, checkpoint, live);
    });
    const { page, play, load, root, video } = await mount(t, {
        ready: false, values: { 'player.sleep': 15 },
        stream: { ...movie, sleepCheckpoint: { value: 15, deadline: now + 1 } },
    });
    assert.equal(play.mock.callCount(), 0);
    assert.equal(load.mock.callCount(), 1);
    assert.equal(video.src, undefined);
    assert.equal(page._player.isActive(), false);
    assert.equal(root.querySelector('.vplayer__sleep-text').textContent, 'Playback stopped by sleep timer');
});

test('an end waiting on Resume allows native Back repair before opening Next', async t => {
    let now = 10_000;
    t.mock.method(Date, 'now', () => now);
    const { key, node, history, pop, runTimer, back, video } = await mount(t, {
        stream: automationEpisode, savedTime: 62, values: { 'player.nextEpisode': 'ask' }, navigation: WebOSBackHandler,
    });
    assert.ok(history.state.layerId);
    key('Back');
    video.ended = true;
    video.send('ended');
    runTimer(100);
    assert.equal(back.mock.callCount(), 1);
    pop();
    await Promise.resolve();
    assert.equal(history.state.layerId, undefined);
    now += 401;
    runTimer(401);
    assert.ok(history.state.layerId);
    assert.equal(node('next-prompt').hidden, false);
    pop();
    assert.equal(history.state.layerId, undefined);
});

test('embedded Live applies injected track preferences and keeps a manual choice through a paused reconnect', async t => {
    const { default: LiveTVPage } = await import('../src/pages/livetv/LiveTVPage.js');
    const { page, root, video, node, key, pop, history } = await mount(t, {
        values: { 'audio.language': 'ar' }, navigation: WebOSBackHandler,
    });
    let selected = 'source';
    let notify;
    let ready = false;
    const live = new LiveTVPage(undefined, page._reader, undefined, undefined, undefined, (element, facts) => {
        assert.equal(element, video);
        assert.equal(facts.live, true);
        return {
            verified: true,
            read: kind => ready && kind === 'audio' ? {
                selected, options: [{ id: 'source', language: 'en' }, { id: 'other', language: 'ar' }],
            } : null,
            select(kind, id) { selected = id; return true; },
            subscribe(callback) { notify = callback; return () => { notify = null; }; },
        };
    });
    page.destroy();
    await live._player.mount(root);
    try {
        WebOSBackHandler.pushPageState('livetv');
        live._player.load({ ...movie, mode: 'fullscreen', live: true, startPaused: true });
        video.send('loadedmetadata');
        ready = true;
        notify();
        assert.equal(selected, 'other');
        assert.equal(video.paused, true);
        node('quick-btn').click();
        await Promise.resolve();
        key('ArrowDown');
        key('Enter');
        await Promise.resolve();
        const quick = live._player._quick;
        quick.state.picker.choices[0].button.click();
        quick.state.picker.keep.click();
        await Promise.resolve();
        await Promise.resolve();
        pop();
        assert.equal(selected, 'source');
        quick.state.close.click();
        pop();
        assert.equal(history.state.page, 'livetv');

        ready = false;
        live._player._loadSource(movie.url);
        selected = 'other';
        ready = true;
        notify();
        assert.equal(selected, 'source');
        assert.equal(video.paused, true);
    } finally {
        live._player.destroy();
    }
    assert.equal(notify, null);
});

test('fullscreen recovery presents a focused retry button and reuses the media element', async t => {
    const { page, key, node, video, load } = await mount(t, {
        stream: { ...movie, startPaused: true },
    });
    const retry = node('error-retry');
    assert.equal(retry.hidden, true);
    video.error = { code: 2 };
    video.send('error');
    assert.equal(retry.hidden, false);
    assert.equal(document.activeElement, retry);

    for (const arrow of ['ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight']) {
        key(arrow);
        assert.equal(document.activeElement, retry);
    }
    key('Enter');
    assert.equal(retry.hidden, true);
    assert.equal(load.mock.callCount(), 2);
    assert.equal(page._player._els.video, video);
    assert.equal(video.src, movie.url);
    assert.equal(document.activeElement, node('play-btn'));

    video.error = { code: 3 };
    video.send('error');
    assert.equal(retry.hidden, true);
    retry.click();
    assert.equal(load.mock.callCount(), 2);
});

for (const outcome of ['success', 'failure', 'Back', 'replacement']) {
    test('fullscreen retry pending admission handles ' + outcome, async t => {
        const { page, key, node, video, load, controls } = await mount(t, {
            stream: { ...movie, startPaused: true },
        });
        const player = page._player;
        const retry = node('error-retry');
        const play = node('play-btn');
        const verifying = () => controls.classList.contains('vplayer--verifying-source');
        const assignedWhileMasked = [];
        let source = video.src;
        Object.defineProperty(video, 'src', {
            configurable: true,
            get: () => source,
            set(value) {
                assignedWhileMasked.push(verifying());
                source = value;
            },
        });
        const focus = play.focus.bind(play);
        const focusWhileMasked = [];
        t.mock.method(play, 'focus', () => {
            focusWhileMasked.push(verifying());
            focus();
        });
        let settle;
        let admissionCurrent;
        const authorizeReopen = t.mock.fn(current => new Promise(resolve => {
            admissionCurrent = current;
            settle = resolve;
        }));
        Object.assign(player._currentInfo, { maskReopen: true, authorizeReopen });

        video.error = { code: 2 };
        video.send('error');
        retry.click();
        assert.equal(verifying(), true);
        assert.equal(retry.hidden, true);
        assert.match(node('error-text').textContent, /checking playback access/i);
        key('ArrowUp');
        key('Enter');
        retry.click();
        assert.equal(authorizeReopen.mock.callCount(), 1);
        assert.equal(load.mock.callCount(), 1);
        assert.deepEqual(focusWhileMasked, []);

        if (outcome === 'Back') {
            const dispatch = t.mock.method(player, '_dispatchEvent');
            key('Escape');
            assert.equal(dispatch.mock.calls.filter(call => call.arguments[0] === 'player:back').length, 1);
            assert.equal(admissionCurrent(), false);
        } else if (outcome === 'replacement') {
            player.load({ mode: 'fullscreen', url: 'https://example.invalid/replacement.mp4', startPaused: true });
            assert.equal(admissionCurrent(), false);
        }
        settle(outcome === 'failure' ? { reason: 'catalogue-unavailable', retryable: true } : { allowed: true });
        await Promise.resolve();

        if (outcome === 'success') {
            assert.equal(verifying(), false);
            assert.equal(load.mock.callCount(), 2);
            assert.equal(retry.hidden, true);
            assert.equal(document.activeElement, play);
            assert.deepEqual(assignedWhileMasked, [true]);
            assert.deepEqual(focusWhileMasked, [false]);
        } else if (outcome === 'failure') {
            assert.equal(verifying(), true);
            assert.equal(load.mock.callCount(), 1);
            assert.equal(retry.hidden, false);
            assert.equal(document.activeElement, retry);
        } else if (outcome === 'Back') {
            assert.equal(verifying(), true);
            assert.equal(load.mock.callCount(), 1);
            assert.deepEqual(focusWhileMasked, []);
        } else {
            assert.equal(verifying(), false);
            assert.equal(load.mock.callCount(), 2);
            assert.equal(video.src, 'https://example.invalid/replacement.mp4');
        }
    });
}

test('fullscreen Live recovery preserves explicit channel and Back actions', async t => {
    const { page, key, node, video } = await mount(t, {
        stream: { ...movie, contentType: 'live', startPaused: true },
    });
    const player = page._player;
    const dispatch = t.mock.method(player, '_dispatchEvent', () => {});
    const retry = node('error-retry');
    video.error = { code: 2 };
    video.send('error');
    assert.equal(document.activeElement, retry);
    key('ArrowLeft');
    assert.equal(document.activeElement, retry);
    for (const action of ['ArrowUp', 'ArrowDown', 'ChannelUp', 'ChannelDown', 'Escape']) key(action);
    assert.deepEqual(dispatch.mock.calls.map(call => call.arguments[0]), [
        'player:channel-up', 'player:channel-down', 'player:channel-up', 'player:channel-down', 'player:back',
    ]);
});

for (const [language, immediate, item] of [
    ['en', /immediately/i, /current item/i],
    ['ar', /فورًا/, /العنصر الحالي/],
]) {
    test('default Video Fit help matches active item precedence in ' + language, async t => {
        const { page, update, video, load } = await mount(t, {
            values: {}, language, saveFit: async () => ({ ok: true }),
        });
        const rows = page._player._quickRows(language, () => true);
        const defaultFit = rows.find(row => row.id === 'default');
        const itemFit = rows.find(row => row.id === 'fit');

        update({ 'player.fit': 'fill' });
        assert.equal(video.style.objectFit, 'fill');
        assert.equal(itemFit.confirm('cover').ok, true);
        update({ 'player.fit': 'contain' });
        assert.equal(video.style.objectFit, 'cover');
        assert.equal(load.mock.callCount(), 1);

        assert.match(defaultFit.detail, immediate);
        assert.match(defaultFit.detail, item);
    });
}
