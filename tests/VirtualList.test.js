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
    style = { setProperty(name, value) { this[name] = value; } };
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
    replaceChild(next, previous) {
        this.children[this.children.indexOf(previous)] = next;
        previous.parentElement = previous.parentNode = null;
        next.parentElement = next.parentNode = this;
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
const { default: MoviesPage } = await import('../src/pages/movies/MoviesPage.js');
const { default: SeriesPage } = await import('../src/pages/series/SeriesPage.js');
const { default: LiveTVPage } = await import('../src/pages/livetv/LiveTVPage.js');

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

const items = Array.from({ length: 621 }, (_, i) => ({
    name: 'قناة • A long title with the same opening words Part ' + i,
    stream_id: i + 1, series_id: i + 1, category_id: i % 2 ? 2 : 3,
}));

function key(page, key) {
    page._onKey({ key, preventDefault() {}, stopPropagation() {} });
}

function input(el, text) {
    el.focus();
    el.value = text;
    el.dispatchEvent(new Event('input'));
}

function gridFixture(t, Page, metrics) {
    const page = new Page(metrics);
    page._container = new Element();
    page._els = {
        contentGrid: new Element(), gridEmpty: new Element(), itemCount: new Element(),
        categoryList: new Element(), search: new Element(), btnBack: new Element(), selection: new Element(),
    };
    new Element().appendChild(page._els.search);
    page._categories = [{ category_id: 2, category_name: 'Test' }];
    page._allItems = page._catItems = page._viewItems = items;
    page._buildIndex();
    page._renderCategories();
    page._renderGrid();
    page._bindEvents();
    page._setFocus(2, 0);
    t.after(() => page.destroy());
    return page;
}

for (const Page of [MoviesPage, SeriesPage]) {
    test(Page.PAGE_ID + ' measures the viewport before changing the expanded card title', t => {
        const page = gridFixture(t, Page);
        key(page, 'ArrowRight');
        const first = page._prev;
        const reads = [];
        Object.defineProperty(page._els.contentGrid, 'clientHeight', {
            get() { reads.push(first.className.includes('focused')); return 850; },
        });
        key(page, 'ArrowDown');
        assert.ok(reads.length > 0 && reads.every(Boolean));
        assert.doesNotMatch(first.className, /focused/);
        assert.match(page._prev.className, /focused/);
    });

    test(Page.PAGE_ID + ' handles TV input and Down even when focus and blur events are missing', t => {
        const page = gridFixture(t, Page);
        key(page, 'ArrowRight');
        const search = page._els.search;
        search.blur = () => {};
        search.value = 'Part 61';
        search.dispatchEvent(new Event('input'));
        key(page, 'ArrowDown');
        key(page, 'ArrowRight');
        assert.equal(page._searchTid, null);
        assert.equal(page._viewItems.length, 11);
        assert.equal(page.getState().gridRow, 0);
        assert.match(page._vlist.getCellElement(0, 0).className, /focused/);
        assert.equal(page._els.selection.textContent, page._viewItems[0].name);
    });

    test(Page.PAGE_ID + ' wheel jump → Down → OK opens a fully visible card before the next frame', t => {
        const page = gridFixture(t, Page);
        key(page, 'ArrowRight');
        key(page, 'ArrowRight');
        const box = page._els.contentGrid;
        const height = page._vlist._itemHeight;
        box.scrollTop = 42 * height + 12;
        box.dispatchEvent(new Event('scroll'));
        key(page, 'ArrowDown');
        const { gridRow, gridCol } = page.getState();
        assert.ok(gridRow * height >= 42 * height + 12);
        assert.ok((gridRow + 1) * height <= box.scrollTop + box.clientHeight);
        assert.equal(gridCol, 1);
        flush(frames);
        flush(idle);
        const card = page._vlist.getCellElement(gridRow, gridCol);
        assert.match(card.className, /focused/);
        const open = t.mock.method(page, '_showDetail', () => {});
        key(page, 'Enter');
        assert.equal(open.mock.calls[0].arguments[0].stream_id, card.dataset.id);
        assert.equal(page._els.selection.textContent, open.mock.calls[0].arguments[0].name);
    });

    test(Page.PAGE_ID + ' restores the filtered grid, exact scroll offset and focused column on Back', t => {
        const page = gridFixture(t, Page);
        const state = { activeCatId: '2', sidebarIdx: 1, gridRow: 10, gridCol: 4, searchQ: 'Part',
            region: 3, scrollTop: 9 * page._vlist._itemHeight + 19, catScrollTop: 7 };
        page._restoreState = state;
        page._applyRestoredState();
        assert.equal(page._viewItems.length, 310);
        assert.deepEqual(page.getState(), state);
        const card = page._vlist.getCellElement(10, 4);
        assert.match(card?.className || '', /focused/);
        assert.equal(card.dataset.id, page._viewItems[64].stream_id);
        flush(idle);
        assert.equal(page._vlist.getCellElement(10, 4), card);
    });

    test(Page.PAGE_ID + ' keyboard dismissal applies the latest query before Right and clamps the last column', t => {
        const page = gridFixture(t, Page);
        input(page._els.search, 'no-such-movie');
        input(page._els.search, 'Part 61');
        page._els.search.blur();
        key(page, 'ArrowDown');
        key(page, 'ArrowRight');
        assert.equal(page._viewItems.length, 11);
        for (let i = 0; i < 5; i++) key(page, 'ArrowRight');
        key(page, 'ArrowDown');
        assert.equal(page.getState().gridCol, 4);
        assert.match(page._vlist.getCellElement(1, 4).className, /focused/);
        key(page, 'ArrowUp');
        assert.match(page._vlist.getCellElement(0, 4).className, /focused/);
    });
}

for (const Page of [MoviesPage, SeriesPage]) {
    test(Page.PAGE_ID + ' fresh Back to a filtered grid leaves no extra category highlight', t => {
        const page = gridFixture(t, Page);
        // A fresh page restoring a non-default category has no previously highlighted DOM node.
        page._prev = null;
        page._renderCategories();
        page._restoreState = { activeCatId: '2', sidebarIdx: 1, gridRow: 4, gridCol: 2, region: 3 };
        page._applyRestoredState();
        assert.equal(page._visCatEls.filter(el => el.className.includes('focused')).length, 0);
        assert.match(page._vlist.getCellElement(4, 2).className, /focused/);
    });
}

function liveFixture(t) {
    const page = new LiveTVPage();
    const ids = ['count', 'back', 'catList', 'chList', 'empty', 'catEmpty', 'catSearch', 'chSearch',
        'infoName', 'infoStop', 'infoFs', 'playerMount', 'playerPanel'];
    page._el = Object.fromEntries(ids.map(id => [id, new Element()]));
    new Element().appendChild(page._el.catSearch);
    new Element().appendChild(page._el.chSearch);
    page._cats = [{ category_id: 2, category_name: 'Travel' }];
    page._allStreams = page._catStreams = page._viewStreams = items;
    page._buildIndex();
    page._renderCats();
    page._renderCh();
    page._bind();
    page._focusTo(2, 0);
    t.after(() => page.destroy());
    return page;
}

test('Live TV wheel → Down → OK plays a visible channel and Up reverses direction', t => {
    const page = liveFixture(t);
    const play = t.mock.method(page, '_play', () => {});
    key(page, 'ArrowRight');
    const box = page._el.chList;
    const height = page._vlist._itemHeight;
    box.scrollTop = 42 * height + 16;
    box.dispatchEvent(new Event('scroll'));
    flush(frames);
    key(page, 'ArrowDown');
    const row = page.getState().chIdx;
    assert.ok(row >= 43 && row <= 51);
    assert.match(page._vlist.getCellElement(row, 0).className, /focused/);
    key(page, 'Enter');
    assert.equal(play.mock.calls[0].arguments[0], items[row]);
    key(page, 'ArrowUp');
    assert.match(page._vlist.getCellElement(row - 1, 0).className, /focused/);
});

test('Live TV remote reaches Fullscreen and Stop separately, then returns to the channel', t => {
    const page = liveFixture(t);
    page._playingId = 1;
    t.mock.method(page._player, 'isActive', () => page._playingId !== null);
    const fullscreen = t.mock.method(page, '_goFullscreen', () => {});
    const stop = t.mock.method(page._player, 'stop', () => {});
    key(page, 'ArrowRight');
    key(page, 'ArrowRight');
    assert.match(page._el.infoFs.className, /focused/);
    key(page, 'Enter');
    assert.equal(fullscreen.mock.callCount(), 1);
    key(page, 'ArrowDown');
    assert.match(page._el.infoStop.className, /focused/);
    assert.doesNotMatch(page._el.infoFs.className, /focused/);
    key(page, 'ArrowUp');
    assert.match(page._el.infoFs.className, /focused/);
    key(page, 'ArrowDown');
    key(page, 'Enter');
    assert.equal(stop.mock.callCount(), 1);
    assert.equal(fullscreen.mock.callCount(), 1);
    assert.doesNotMatch(page._el.infoStop.className, /focused/);
    assert.match(page._vlist.getCellElement(0, 0).className, /focused/);
    key(page, 'ArrowRight');
    assert.match(page._vlist.getCellElement(0, 0).className, /focused/);
});

test('Live TV cannot leave focus on a hidden action after a filter or missing channel', t => {
    const page = liveFixture(t);
    page._playingId = 1;
    t.mock.method(page._player, 'isActive', () => page._playingId !== null);
    input(page._el.chSearch, 'no matching channel');
    key(page, 'ArrowDown');
    key(page, 'ArrowRight');
    key(page, 'Escape');
    assert.match(page._el.chSearch.parentElement.className, /focused/);
    page._focusTo(5, 0);
    assert.match(page._el.chSearch.parentElement.className, /focused/);
});

test('Live TV empty category search keeps a usable input until matching categories return', t => {
    const page = liveFixture(t);
    const { catSearch, catEmpty } = page._el;
    input(catSearch, 'not a category');
    key(page, 'ArrowDown');
    assert.equal(catEmpty.style.display, 'block');
    assert.match(catSearch.parentElement.className, /focused/);
    input(catSearch, 'Travel');
    key(page, 'ArrowDown');
    assert.equal(catEmpty.style.display, 'none');
    assert.match(page._visCatEls[0].className, /focused/);
    assert.equal(page._visCatEls[0].dataset.cid, '2');
});

test('Live TV applies a pending channel filter before moving down from the keyboard', t => {
    const page = liveFixture(t);
    input(page._el.chSearch, 'Part 61');
    key(page, 'ArrowDown');
    assert.equal(page._viewStreams.length, 11);
    assert.match(page._vlist.getCellElement(0, 0).className, /focused/);
    assert.equal(page._vlist.getCellElement(0, 0).dataset.sid, '62');
});

test('Live TV restores both filters before restoring the channel and scroll position', t => {
    const page = liveFixture(t);
    const state = { activeCat: '2', catIdx: 0, chIdx: 25, region: 4, catQ: 'Travel',
        chQ: 'Part', chScrollTop: 21 * page._vlist._itemHeight + 20, catScrollTop: 0 };
    page._restoreState = state;
    page._applyRestoredState();
    assert.equal(page._viewStreams.length, 310);
    assert.equal(page.getState().chIdx, 25);
    assert.equal(page.getState().chScrollTop, state.chScrollTop);
    assert.match(page._vlist.getCellElement(25, 0).className, /focused/);
});

test('Live TV reconnects once after suspension and leaves an already paused stream paused', t => {
    const page = liveFixture(t);
    let playing = true;
    page._player.pause = () => { const active = playing; playing = false; return active; };
    page._player.resume = t.mock.fn();
    page.onBackground();
    page.onBackground();
    page.onForeground();
    page.onForeground();
    assert.equal(page._player.resume.mock.calls.length, 1);
    page.onBackground();
    page.onForeground();
    assert.equal(page._player.resume.mock.calls.length, 1);
});

test('Live TV can restore fullscreen even if its channel is outside the current filter', async t => {
    const { default: historyService } = await import('../src/services/WatchHistoryService.js');
    const { default: liveService } = await import('../src/api/LiveService.js');
    const page = liveFixture(t);
    t.mock.method(liveService, 'getStreamUrl', id => 'mock:' + id);
    const save = t.mock.method(historyService, 'add', () => {});
    const load = t.mock.method(page._player, 'load', () => {});
    const fullscreen = t.mock.method(page, '_goFullscreen', () => { page._isFS = true; });
    page._restoreState = { playingId: 1, activeCat: '2', chQ: 'Part 61', fullscreen: true };
    page._applyRestoredState();
    assert.equal(load.mock.calls[0]?.arguments[0].url, 'mock:1');
    assert.equal(save.mock.calls.length, 0);
    assert.equal(fullscreen.mock.calls.length, 1);
    assert.equal(page.getState().fullscreen, true);
});

test('a second pointer click on the playing channel opens fullscreen and consumes one Back entry', async t => {
    const { default: historyService } = await import('../src/services/WatchHistoryService.js');
    const { default: liveService } = await import('../src/api/LiveService.js');
    const page = liveFixture(t);
    t.mock.method(liveService, 'getStreamUrl', () => 'mock:live');
    t.mock.method(historyService, 'add', () => {});
    const load = t.mock.method(page._player, 'load', () => {});
    t.mock.method(page._player, 'isActive', () => load.mock.calls.length > 0);
    globalThis.history = { pushState(state) { this.state = state; }, back: t.mock.fn() };
    globalThis.window = { location: {}, history };
    const channel = page._vlist.getCellElement(0, 0);
    channel.dispatchEvent(new Event('click'));
    channel.dispatchEvent(new Event('click'));
    assert.equal(load.mock.calls.length, 1);
    assert.equal(page.getState().fullscreen, true);
    page._el.playerMount.dispatchEvent(new Event('player:back'));
    assert.equal(history.back.mock.calls.length, 1);
    page.onHistoryBack();
    assert.equal(page.getState().fullscreen, false);
    assert.match(channel.className, /focused/);
});

test('large-text rows preserve the final short row and reject out-of-row cells', async t => {
    const { layoutMetrics } = await import('../src/utils/LayoutMetrics.js');
    const { gridColumns, gridRow } = layoutMetrics(130);
    const { list, container } = listFixture(t, 11, gridColumns, gridRow);
    list.ensureRowVisible(2);
    assert.equal(container.children[0].style.height, gridRow * 3 + 'px');
    assert.equal(list.getColumnsInRow(2), 3);
    assert.equal(list.getCellElement(2, 2).id, 10);
    assert.equal(list.getItemAtGrid(0, 4), null);
    assert.equal(list.getItemAtGrid(2, 3), null);
});

for (const Page of [MoviesPage, SeriesPage]) {
    test(Page.PAGE_ID + ' restores by ID from a six-column state into a four-column final row', async t => {
        const { layoutMetrics } = await import('../src/utils/LayoutMetrics.js');
        const metrics = layoutMetrics(130, 5);
        const page = gridFixture(t, Page, metrics);
        page._restoreState = {
            activeCatId: '2', gridRow: 1, gridCol: 4, focusedId: '620',
            searchQ: 'Part 61', region: 3, scrollTop: 0,
        };
        page._applyRestoredState();
        assert.equal(page._vlist._columns, 4);
        const css = page._els.contentGrid.style;
        assert.equal(css['--grid-columns'], '4');
        assert.equal(css['--grid-poster-height'], metrics.gridPoster + 'px');
        assert.equal(css['--text-scale'], '1.3');
        assert.equal(page.getState().focusedId, '620');
        assert.equal(page.getState().gridRow, 1);
        assert.equal(page.getState().gridCol, 1);
        assert.match(page._prev.className, /focused/);
        assert.equal(String(page._prev.dataset.id), '620');
        assert.equal(page._vlist._itemHeight, metrics.gridRow);

        const reopened = gridFixture(t, Page, layoutMetrics(100, 5));
        reopened._restoreState = page.getState();
        reopened._applyRestoredState();
        assert.equal(reopened._vlist._columns, 5);
        assert.equal(reopened.getState().focusedId, '620');
        assert.equal(reopened.getState().gridRow, 1);
        assert.equal(reopened.getState().gridCol, 0);
    });
}

test('row disposal releases evicted and remaining work exactly once', () => {
    const container = new Element();
    const releases = [];
    const list = new VirtualList({
        container, columns: 1, itemHeight: 100,
        items: Array.from({ length: 100 }, (_, i) => i),
        renderItem: id => Object.assign(new Element(), { id }),
        disposeRow: row => releases.push(row.children[0].id),
    });
    const first = list.getCellElement(0, 0);
    list.scrollToRow(50);
    assert.equal(list.getCellElement(0, 0), null);
    assert.ok(releases.includes(first.id));
    const next = list.getCellElement(50, 0);
    assert.equal(releases.includes(next.id), false);
    list.destroy();
    assert.ok(releases.includes(next.id));
    assert.equal(releases.length, new Set(releases).size);
});

for (const [Page, serviceFile, getItems] of [
    [MoviesPage, 'VodService', 'getStreams'],
    [SeriesPage, 'SeriesService', 'getSeries'],
]) {
    test(Page.PAGE_ID + ' legacy catalogue retains provider groups and items', async t => {
        const { default: service } = await import('../src/api/' + serviceFile + '.js');
        const page = gridFixture(t, Page);
        page._els.gridLoading = new Element();
        const groups = [{ category_id: 2, category_name: 'Synthetic group', is_locked: 1 }];
        const catalogue = [{ stream_id: 10, series_id: 10, name: 'Synthetic item', category_id: 2, locked: 1 }];
        t.mock.method(service, 'getCategories', async () => groups);
        t.mock.method(service, getItems, async () => catalogue);
        await page._loadData();
        assert.equal(page._categories, groups);
        assert.equal(page._viewItems, catalogue);
    });

    test(Page.PAGE_ID + ' Back keeps sidebar focus distinct from the active category', t => {
        const page = gridFixture(t, Page);
        page._selectCategory('__all__', false);
        for (const scoped of [false, true]) {
            page._browse = scoped ? { values: {} } : undefined;
            page._restoreState = { activeCatId: '__all__', sidebarIdx: 1, region: 2 };
            page._applyRestoredState();
            assert.equal(page._activeCatId, '__all__');
            assert.equal(page._prev.dataset.catId, '2');
        }
        page._restoreState = { activeCatId: '__all__', sidebarIdx: 0, focusedCatId: '2', region: 2 };
        page._applyRestoredState();
        assert.equal(page._prev.dataset.catId, '2');
    });
}

test('in-place updates preserve a scrolled viewport and refresh only affected visible and buffered cells', t => {
    const container = new Element();
    const items = Array.from({ length: 200 }, (_, i) => i);
    const disposed = [];
    const list = new VirtualList({
        container, items, columns: 2, itemHeight: 100, buffer: 2,
        renderItem: id => Object.assign(new Element(), { id }),
        disposeRow: node => disposed.push(node),
    });
    t.after(() => list.destroy());
    list.scrollToRow(20);
    flush(idle);
    disposed.length = 0;
    const viewport = container.children[0];
    const before = [list.getCellElement(18, 0), list.getCellElement(20, 1)];
    const stable = list.getCellElement(20, 0);
    list.updateItems(items, id => id === 36 || id === 41);
    assert.equal(disposed.length, 2);
    for (const cell of before) assert.ok(disposed.includes(cell));
    assert.equal(container.children[0], viewport);
    assert.equal(container.scrollTop, 2000);
    assert.equal(list.getCellElement(20, 0), stable);
    assert.notEqual(list.getCellElement(18, 0), before[0]);
    assert.notEqual(list.getCellElement(20, 1), before[1]);
    list.updateItems(items.slice(0, 45), () => false);
    assert.equal(list.getCellElement(22, 1), null);
    assert.equal(list.getCellElement(22, 0).id, 44);
    list.updateItems(items, () => false);
    assert.equal(list.getCellElement(22, 1).id, 45);
    assert.equal(list.getCellElement(20, 0), stable);
});
