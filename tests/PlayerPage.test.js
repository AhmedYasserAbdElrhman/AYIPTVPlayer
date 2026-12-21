import assert from 'node:assert/strict';
import test from 'node:test';
import PlayerPage from '../src/pages/player/PlayerPage.js';
import TemplateEngine from '../src/utils/templateEngine.js';
import WatchHistoryService from '../src/services/WatchHistoryService.js';
import PlaybackProgressService from '../src/services/PlaybackProgressService.js';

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
    }
    querySelector(selector) { return this.nodes[selector] ??= new Element(); }
    focus() { document.activeElement = this; }
    blur() { if (document.activeElement === this) document.activeElement = null; }
    appendChild(el) { this.child = el; el.parentNode = this; }
    remove() { this.parentNode.child = null; this.parentNode = null; }
    removeAttribute(name) { delete this[name]; }
    send(type, data = {}) { this.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), data)); }
}

async function mount(t, { savedTime = 0, stream = movie, ready = true, hidden = false } = {}) {
    const timers = new Map();
    const back = t.mock.fn();
    const document = Object.assign(new Element(), { hidden, createElement: () => new Element() });
    const globals = {
        document, window: { history: { back } },
        requestAnimationFrame: () => 1, cancelAnimationFrame() {},
    };
    Object.assign(globalThis, globals);
    const page = new PlayerPage();
    t.after(() => {
        if (!page._isDestroyed) page.destroy();
        for (const name of Object.keys(globals)) delete globalThis[name];
    });
    t.mock.method(TemplateEngine, 'load', async () => {});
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
        duration: 300, paused: true, currentTime: 0, error: null,
        load() { this.currentTime = 0; this.error = null; },
        async play() { this.paused = false; this.send('play'); },
        pause() { this.paused = true; this.send('pause'); },
    });
    const seek = t.mock.method(page._player, 'seekTo');
    const play = t.mock.method(video, 'play');
    const key = key => document.send('keydown', { key });
    const runTimer = ms => {
        const fn = [...timers.keys()].find(fn => timers.get(fn) === ms);
        assert.ok(fn, 'Expected a timer of ' + ms + 'ms');
        timers.delete(fn);
        fn();
    };
    await page.mount(container, stream);
    if (ready) {
        video.send('loadedmetadata');
        root.send('canplay'); // Simulate capture on the parent of a non-bubbling media event.
    }
    await Promise.resolve();
    return { page, root, node, video, key, timers, runTimer, back, save, seek, play, controls };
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
