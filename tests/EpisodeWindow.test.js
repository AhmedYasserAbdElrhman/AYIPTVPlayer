import assert from 'node:assert/strict';
import test from 'node:test';

const pendingFrames = new Set();
globalThis.requestAnimationFrame = callback => {
    pendingFrames.add(callback);
    return callback;
};
globalThis.cancelAnimationFrame = callback => pendingFrames.delete(callback);

class Element extends EventTarget {
    children = [];
    clientHeight = 360;
    scrollTop = 0;
    direction = 'ltr';
    style = {
        setProperty(name, value) { this[name] = value; },
        removeProperty(name) { delete this[name]; },
    };

    appendChild(child) { this.insertBefore(child, null); }

    insertBefore(child, next) {
        this.children.splice(next ? this.children.indexOf(next) : this.children.length, 0, child);
        child.parentNode = this;
    }

    remove() {
        const siblings = this.parentNode.children;
        siblings.splice(siblings.indexOf(this), 1);
        this.parentNode = null;
    }
}

globalThis.document = { createElement: () => new Element() };
globalThis.getComputedStyle = element => ({ direction: element.direction });

const { layoutMetrics } = await import('../src/utils/LayoutMetrics.js');
const { createEpisodeWindow } = await import('../src/pages/details/EpisodeWindow.js');

function setup(t, style, size, count, options = {}) {
    const { height = 360, scrollTop = 0, direction = 'ltr' } = options;
    const container = Object.assign(new Element(), { clientHeight: height, direction });
    const focused = [];
    const rendered = [];
    const disposed = [];
    const episodeWindow = createEpisodeWindow({
        style, metrics: layoutMetrics(size), container, scrollTop,
        items: Array.from({ length: count }, (_, i) => ({ id: 'episode-' + i })),
        renderItem(episode, index) {
            const button = Object.assign(new Element(), { id: episode.id, index });
            button.disposeArtwork = () => disposed.push(button);
            rendered.push(button);
            return button;
        },
        onWheel(index) {
            const target = episodeWindow.focusTarget(index);
            assert.equal(target?.index, index);
            focused.push(index);
        },
    });
    t.after(() => episodeWindow.destroy());
    return { container, focused, rendered, disposed, ...episodeWindow };
}

function wheel(container, deltaY, deltaX = 0, deltaMode = 0) {
    const event = Object.assign(new Event('wheel', { cancelable: true }), { deltaX, deltaY, deltaMode });
    container.dispatchEvent(event);
    assert.equal(event.defaultPrevented, true);
}

for (const [style, size, columns, rowHeight] of [
    ['sidebar', 100, 1, 110], ['sidebar', 130, 1, 143],
    ['quick-browse', 100, 4, 118], ['quick-browse', 115, 3, 136], ['quick-browse', 130, 3, 153],
]) {
    test(style + ' at ' + size + '% bounds long seasons and reaches a short final row synchronously', t => {
        const window = setup(t, style, size, 1001, { height: rowHeight });
        assert.equal(window.columns, columns);
        assert.equal(window.container.style['--episode-columns'], String(columns));
        assert.equal(window.container.style['--episode-row-height'], rowHeight + 'px');
        assert.equal(window.focusTarget(0).id, 'episode-0');
        assert.equal(window.focusTarget(1000).id, 'episode-1000');
        assert.equal(window.focusTarget(-1), undefined);
        assert.equal(window.focusTarget(1001), undefined);
        assert.equal(window.focusTarget(2.5), undefined);
        const viewport = window.container.children[0];
        assert.ok(viewport.children.length <= 2);
        assert.equal(window.focusTarget(1000).parentNode.children.length, 1 + 1000 % columns);
    });
}

for (const [size, columns] of [[100, 5], [115, 4], [130, 3]]) {
    test('cinematic at ' + size + '% mounts a contiguous strip around distant episodes', t => {
        const window = setup(t, 'cinematic', size, 1001);
        const strip = window.container.children[0];
        const indexes = () => strip.children.map(child => child.index);
        assert.equal(window.columns, columns);
        assert.deepEqual(indexes(), Array.from({ length: columns }, (_, index) => index));
        for (const target of [503, 504, 1000]) {
            assert.equal(window.focusTarget(target)?.id, 'episode-' + target);
            assert.deepEqual(indexes(), Array.from({ length: columns }, (_, index) => target - columns + 1 + index));
        }
        assert.equal(window.focusTarget(800)?.index, 800);
        assert.deepEqual(indexes(), Array.from({ length: columns }, (_, index) => 800 + index));
    });
}

test('restoring the vertical viewport preserves its offset for an already visible episode', t => {
    const window = setup(t, 'quick-browse', 100, 85, { height: 360, scrollTop: 1180 + 11 });
    assert.equal(window.focusTarget(44).id, 'episode-44');
    assert.equal(window.container.scrollTop, 1191);
});

test('rapid vertical wheel events preserve selection in a visible row and clamp a partial final row', t => {
    const window = setup(t, 'quick-browse', 100, 42, { height: 236 });
    window.focusTarget(3);
    wheel(window.container, 480);
    assert.equal(window.container.scrollTop, 118 * 9);
    assert.deepEqual(window.focused, [39]);
    wheel(window.container, 48);
    assert.deepEqual(window.focused, [39]);
    window.focusTarget(41);
    wheel(window.container, -3, 0, 1);
    assert.equal(window.container.scrollTop, 118 * 8);
    assert.deepEqual(window.focused, [39, 37]);
});

test('trackpad deltas accumulate and each cinematic wheel selection resolves before the next event', t => {
    const window = setup(t, 'cinematic', 100, 1001);
    window.focusTarget(4);
    for (let i = 0; i < 3; i++) wheel(window.container, 12);
    assert.deepEqual(window.focused, []);
    wheel(window.container, 12);
    wheel(window.container, 96);
    assert.deepEqual(window.focused, [5, 7]);
    assert.deepEqual(window.container.children[0].children.map(child => child.index), [3, 4, 5, 6, 7]);
});

test('cinematic horizontal wheel follows RTL, with vertical wheel retaining episode order', t => {
    const window = setup(t, 'cinematic', 130, 20, { direction: 'rtl' });
    window.focusTarget(8);
    wheel(window.container, 5, -48);
    wheel(window.container, 48);
    assert.deepEqual(window.focused, [9, 10]);
});

test('destroy releases recycled artwork once and removes the previous season wheel handler', t => {
    const window = setup(t, 'cinematic', 115, 500);
    window.focusTarget(199);
    assert.equal(window.disposed.length, 4);
    window.destroy();
    window.destroy();
    const event = Object.assign(new Event('wheel', { cancelable: true }), { deltaY: 120, deltaX: 0, deltaMode: 0 });
    window.container.dispatchEvent(event);
    assert.equal(event.defaultPrevented, false);
    assert.equal(window.focusTarget(199), undefined);
    assert.deepEqual(window.focused, []);
    assert.equal(window.container.children.length, 0);
    assert.equal(window.container.style['--episode-columns'], undefined);
    assert.equal(window.disposed.length, window.rendered.length);
    assert.equal(new Set(window.disposed).size, window.rendered.length);
});

test('destroy cancels the vertical window pending scroll and buffer work', t => {
    const window = setup(t, 'sidebar', 100, 500);
    window.container.dispatchEvent(new Event('scroll'));
    assert.ok(pendingFrames.size > 0);
    window.destroy();
    assert.equal(pendingFrames.size, 0);
    assert.equal(window.disposed.length, window.rendered.length);
});
