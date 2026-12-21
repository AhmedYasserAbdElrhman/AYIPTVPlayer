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
