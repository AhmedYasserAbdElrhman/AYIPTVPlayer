import assert from 'node:assert/strict';
import test from 'node:test';

// Deterministic scroll/idle scheduling lets a remote key arrive before the next frame.
const frames = new Set();
const idle = new Set();
globalThis.requestAnimationFrame = fn => { frames.add(fn); return fn; };
globalThis.cancelAnimationFrame = fn => frames.delete(fn);
globalThis.requestIdleCallback = fn => { idle.add(fn); return fn; };
globalThis.cancelIdleCallback = fn => idle.delete(fn);

function flush(queue) {
    for (const fn of queue) {
        queue.delete(fn);
        fn({ timeRemaining: () => 8 });
    }
}

class Element extends EventTarget {
    children = [];
    style = {};
    dataset = {};
    className = '';
    classList = {
        add: name => { this.className += ' ' + name; },
        remove: name => { this.className = this.className.replace(' ' + name, ''); },
        toggle: (name, on) => {
            this.className = this.className.replace(' ' + name, '') + (on ? ' ' + name : '');
        },
    };
    clientHeight = 850;
    scrollTop = 0;
    value = '';
    appendChild(child) {
        this.children.push(child);
        child.parentElement = child.parentNode = this;
    }
    remove() {
        const siblings = this.parentNode.children;
        siblings.splice(siblings.indexOf(this), 1);
        this.parentElement = this.parentNode = null;
    }
    getBoundingClientRect() { return { top: 0, bottom: 100 }; }
    setAttribute(name, value) { this[name] = value; }
    querySelector() { return null; }
    querySelectorAll(selector) {
        return this.children.flatMap(child => [
            ...(child.className.split(' ').includes(selector.slice(1)) ? [child] : []),
            ...child.querySelectorAll(selector),
        ]);
    }
    focus() { this.dispatchEvent(new Event('focus')); }
    blur() { this.dispatchEvent(new Event('blur')); }
}

globalThis.localStorage = { getItem: () => null };
globalThis.document = Object.assign(new EventTarget(), { createElement: () => new Element() });
const { default: VirtualList } = await import('../src/components/VirtualList/VirtualList.js');

function listFixture(t, count, columns, itemHeight) {
    const container = new Element();
    const list = new VirtualList({
        container, columns, itemHeight, items: Array.from({ length: count }, (_, i) => i),
        renderItem: id => Object.assign(new Element(), { id }),
    });
    t.after(() => list.destroy());
    return { list, container };
}

for (const [count, columns, height] of [[10980, 1, 84], [32742, 6, 410], [16000, 6, 410]]) {
    test('scroll limit shows the last of ' + count + ' items', t => {
        const { list, container } = listFixture(t, count, columns, height);
        const scrollHeight = container.children.reduce((sum, el) => sum + parseInt(el.style.height || 0), 0);
        container.scrollTop = scrollHeight - container.clientHeight;
        container.dispatchEvent(new Event('scroll'));
        flush(frames);
        const end = list.getRowCount() - 1;
        assert.equal(list.getCellElement(end, list.getColumnsInRow(end) - 1)?.id, count - 1);
        assert.equal(scrollHeight, list.getRowCount() * height);
        assert.equal(list.getCellElement(end, 0).parentNode.style.height, height + 'px');
    });
}

test('a remote jump draws every visible channel immediately and cancels obsolete buffer work', t => {
    const { list, container } = listFixture(t, 1000, 1, 84);
    list.ensureRowVisible(120);
    for (let row = Math.floor(container.scrollTop / 84); row <= 120; row++) {
        assert.equal(list.getCellElement(row, 0)?.id, row);
    }
    flush(idle);
    assert.equal(list.getCellElement(5, 0), null);
    list.refresh(['one']);
    flush(idle);
    assert.equal(list.getCellElement(0, 0)?.id, 'one');
    assert.equal(container.children[0].children.length, 1);
});

test('a busy frame builds at most one offscreen row and cancels the rest on a jump', t => {
    const { list, container } = listFixture(t, 600, 6, 410);
    const viewport = container.children[0];
    const visible = viewport.children.length;
    const [run] = idle;
    idle.delete(run);
    run({ timeRemaining: () => 0 });
    assert.equal(viewport.children.length, visible + 1);
    assert.equal(idle.size, 1);
    list.scrollToRow(50);
    flush(idle);
    assert.equal(list.getCellElement(4, 0), null);
    assert.equal(list.getCellElement(50, 0).id, 300);
});

test('destroy cancels pending scroll and buffer callbacks', t => {
    const { list, container } = listFixture(t, 1000, 1, 84);
    container.dispatchEvent(new Event('scroll'));
    list.destroy();
    assert.equal(frames.size, 0);
    assert.equal(idle.size, 0);
});
