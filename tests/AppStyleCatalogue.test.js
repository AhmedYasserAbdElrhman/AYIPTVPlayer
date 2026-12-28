import assert from 'node:assert/strict';
import test from 'node:test';
import MoviesPage from '../src/pages/movies/MoviesPage.js';
import SeriesPage from '../src/pages/series/SeriesPage.js';
import { EVENTS } from '../src/config/AppConstants.js';
import { REGION } from '../src/pages/catalogue/CatalogueView.js';
import { layoutMetrics } from '../src/utils/LayoutMetrics.js';

for (const [Page, idKey, type] of [[MoviesPage, 'stream_id', 'movie'], [SeriesPage, 'series_id', 'series']]) {
    test(Page.PAGE_ID + ' emits the correct styled Details target without provider URLs', t => {
        const page = new Page(layoutMetrics(), { values: {} }, undefined, 'cinematic');
        const original = globalThis.CustomEvent;
        globalThis.CustomEvent = class {
            constructor(eventType, options) { Object.assign(this, options, { type: eventType }); }
        };
        t.after(() => { globalThis.CustomEvent = original; });
        const dispatchEvent = t.mock.fn();
        page._container = { dispatchEvent };
        page._showDetail({
            [idKey]: 7, category_id: 4, name: 'Programme', plot: 'Synopsis',
            cover: 'https://synthetic.invalid/signed-cover', stream_icon: 'https://synthetic.invalid/icon',
            backdrop_path: ['https://synthetic.invalid/signed-background'],
            direct_source: 'https://synthetic.invalid/provider-stream',
        });
        const { detail } = dispatchEvent.mock.calls[0].arguments[0];
        assert.equal(detail.type, type);
        assert.equal(String(detail.item[idKey]), '7');
        assert.equal(String(detail.item.category_id), '4');
        assert.equal(detail.item.name, 'Programme');
        assert.doesNotMatch(JSON.stringify(detail), /synthetic\.invalid/);
    });

    test(Page.PAGE_ID + ' uses a rail grid, a one-row filmstrip and a full-width grid', () => {
        const normal = layoutMetrics();
        const large = layoutMetrics(130);
        const columns = (metrics, style) => new Page(metrics, { values: {} }, undefined, style)._metrics.gridColumns;
        assert.equal(columns(normal, undefined), 6);
        assert.equal(columns(normal, 'sidebar'), 5);
        assert.equal(columns(normal, 'cinematic'), 6);
        assert.equal(columns(normal, 'quick-browse'), 6);
        assert.ok(columns(large, 'sidebar') <= 4);
        assert.ok(columns(large, 'cinematic') <= 4);
        assert.ok(columns(large, 'quick-browse') <= 4);
    });
}

test('Catalogue shortcuts join saved IDs to current visible items and never use retained metadata', async () => {
    const { catalogueShortcuts, SHORTCUTS } = await import('../src/pages/catalogue/CatalogueData.js');
    const now = Date.UTC(2027, 0, 5);
    const items = [
        { series_id: '1', name: 'Current title', added: now - 1000 },
        { series_id: '2', name: 'No timestamp' },
        { series_id: '3', name: 'Protected title', added: now - 1000 },
        { series_id: '4', name: 'Future timestamp', added: now + 1000 },
    ];
    const opts = {
        type: 'series', id: item => item.series_id,
        favourites: [{ id: 'series:3' }, { id: 'series:1', name: 'Retained title' }, { id: 'movie:2' }],
        history: [{ contentType: 'episode', seriesId: '1' }, { contentType: 'episode', seriesId: '9' }],
        masked: item => item.series_id === '3', now,
    };
    let shortcuts = catalogueShortcuts(items, opts);
    assert.deepEqual(shortcuts.get(SHORTCUTS.favourites), [items[0]]);
    assert.deepEqual(shortcuts.get(SHORTCUTS.watched), [items[0]]);
    assert.deepEqual(shortcuts.get(SHORTCUTS.recent), [items[0]]);
    shortcuts = catalogueShortcuts(items, { ...opts, hideRecent: true });
    assert.equal(shortcuts.has(SHORTCUTS.watched), false);
    assert.deepEqual(shortcuts.get(SHORTCUTS.recent), [items[0]]);
});

test('Cinematic strip bounds mounted cells, reuses overlap and can reach the last card', async () => {
    const { default: CatalogueStrip } = await import('../src/pages/catalogue/CatalogueStrip.js');
    const original = globalThis.document;
    const disposed = [];
    function element(id) {
        return {
            id, children: [], appendChild(child) {
                child.remove();
                child.parent = this;
                this.children.push(child);
            },
            insertBefore(child, next) {
                if (!next) return this.appendChild(child);
                child.remove();
                child.parent = this;
                this.children.splice(this.children.indexOf(next), 0, child);
            },
            remove() {
                if (!this.parent) return;
                this.parent.children.splice(this.parent.children.indexOf(this), 1);
                this.parent = null;
            },
        };
    }
    globalThis.document = { createElement: () => element() };
    try {
        const host = element();
        const items = Array.from({ length: 10000 }, (_, i) => i);
        const strip = new CatalogueStrip({
            container: host, items, columns: 6, renderItem: element, disposeRow: cell => disposed.push(cell.id),
        });
        const firstOverlap = strip.getCellElement(0, 4);
        strip.ensureColumnVisible(6);
        assert.equal(host.children[0].children.length, 6);
        assert.equal(strip.getCellElement(0, 4), firstOverlap);
        assert.deepEqual(disposed, [0]);
        strip.ensureColumnVisible(items.length - 1);
        assert.equal(host.children[0].children.length, 6);
        assert.equal(strip.getCellElement(0, items.length - 1).id, items.length - 1);
        strip.destroy();
        assert.equal(host.children.length, 0);
        assert.ok(disposed.includes(items.length - 1));
    } finally {
        globalThis.document = original;
    }
});

test('Movies and Series mount styled controls and restore the selected title across layouts', async t => {
    const { fixture } = await import('./helpers/SettingsDom.js');
    const { default: TemplateEngine } = await import('../src/utils/templateEngine.js');
    const catalogueFixture = fixture(t);
    const { doc, element, key } = catalogueFixture;
    const { default: WatchHistoryService } = await import('../src/services/WatchHistoryService.js');
    const { default: FavouritesService } = await import('../src/services/FavouritesService.js');
    t.mock.method(WatchHistoryService, 'getRecent', () => [{ contentType: 'episode', seriesId: 9 }]);
    t.mock.method(FavouritesService, 'getAll', () => [{ id: 'movie:9' }]);
    const originalObserver = globalThis.IntersectionObserver;
    const originalFrame = globalThis.requestAnimationFrame;
    const originalCancel = globalThis.cancelAnimationFrame;
    globalThis.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
    globalThis.requestAnimationFrame = () => 1;
    globalThis.cancelAnimationFrame = () => {};
    t.after(() => {
        globalThis.IntersectionObserver = originalObserver;
        globalThis.requestAnimationFrame = originalFrame;
        globalThis.cancelAnimationFrame = originalCancel;
    });

    const makeNode = doc.createElement;
    doc.createElement = tag => Object.assign(makeNode(tag), {
        getBoundingClientRect: () => ({ top: 0, bottom: 400, left: 0, right: 400 }),
        insertBefore(child, next) {
            child.remove();
            child.parent = this;
            this.children.splice(next ? this.children.indexOf(next) : this.children.length, 0, child);
        },
    });
    t.mock.method(TemplateEngine, 'load', async (_, app) => {
        const nodes = new Map();
        const add = (selector, parent = app) => {
            const child = doc.createElement('div');
            parent.append(child);
            nodes.set(selector, child);
            return child;
        };
        const root = add('.media-page');
        const layout = add('.media-layout', root);
        const header = add('.media-topbar', layout);
        const leading = add('.media-topbar__left', header);
        add('#btn-back', leading);
        add('#item-count', leading);
        add('#grid-selection', header);
        add('#topbar-time', add('.media-topbar__right', header));
        const body = add('.media-body', layout);
        add('#category-list', add('#sidebar', body));
        const content = add('.media-grid-wrap', body);
        add('#grid-search', add('#grid-search-wrap', content));
        add('#content-grid', content).clientHeight = 400;
        add('#grid-empty', content);
        add('#grid-loading', content);
        for (const node of [header, leading, nodes.get('#category-list'), nodes.get('#grid-search')]) {
            node.querySelectorAll = () => [];
        }
        for (const node of nodes.values()) {
            Object.defineProperties(node, {
                parentElement: { get() { return this.parent; } },
                firstChild: { get() { return this.children[0]; } },
                lastElementChild: { get() { return this.children.at(-1); } },
            });
        }
        app.querySelector = selector => nodes.get(selector);
    });

    await t.test('delayed Movies data preserves a header move until the user returns to the toolbar', async () => {
        const page = new MoviesPage(layoutMetrics(), { values: {} }, undefined, 'cinematic');
        let finish;
        page._adapter = { ...page._adapter, load: () => new Promise(resolve => { finish = resolve; }) };
        try {
            await page.mount(element());
            key('ArrowRight');
            const header = page._prev;
            assert.equal(page._region, REGION.NAV);
            finish([[{ category_id: 1, category_name: 'Group One' }], [{ stream_id: 1, category_id: 1, name: 'Title' }]]);
            await new Promise(resolve => setImmediate(resolve));
            assert.equal(page._region, REGION.NAV);
            assert.equal(page._prev, header);
            key('ArrowDown');
            key('ArrowDown');
            assert.equal(page._prev, page._view.chooser);
        } finally {
            page.destroy();
        }
    });

    await t.test('Details return restores the catalogue anchor after a newer header choice', async () => {
        const items = [
            { stream_id: 1, category_id: 1, name: 'Other title' },
            { stream_id: 2, category_id: 1, name: 'Second match' },
            { stream_id: 3, category_id: 1, name: 'First match' },
        ];
        const state = { activeCatId: '1', searchQ: 'match', sort: 'name', focusedId: '2', region: REGION.GRID };
        const page = new MoviesPage(layoutMetrics(), { values: {} }, undefined, 'cinematic');
        let finish;
        page._adapter = { ...page._adapter, load: () => new Promise(resolve => { finish = resolve; }) };
        try {
            await page.mount(element(), state);
            key('ArrowRight');
            const header = page._prev;
            finish([[{ category_id: 1, category_name: 'Group One' }], items]);
            await new Promise(resolve => setImmediate(resolve));
            const restored = page.getState();
            assert.equal(restored.activeCatId, state.activeCatId);
            assert.equal(restored.searchQ, state.searchQ);
            assert.equal(restored.sort, state.sort);
            assert.equal(restored.focusedId, state.focusedId);
            assert.equal(page._prev, header);
        } finally {
            page.destroy();
        }
    });

    await t.test('Cinematic toolbar skips and rejects disabled strip arrows at both ends', async () => {
        const page = new MoviesPage(layoutMetrics(), { values: {} }, undefined, 'cinematic');
        const items = Array.from({ length: 10 }, (_, i) => ({ stream_id: i + 1, category_id: 1, name: 'Title ' + i }));
        page._adapter = { ...page._adapter, load: async () => [[{ category_id: 1, category_name: 'Group One' }], items] };
        try {
            await page.mount(element());
            await new Promise(resolve => setImmediate(resolve));
            const [previous, next] = page._view.stripButtons;
            assert.equal(previous.hidden, false);
            assert.equal(previous.getAttribute('aria-disabled'), 'true');
            key('ArrowRight');
            key('ArrowRight');
            key('ArrowRight');
            assert.equal(page._prev, next);
            page._setFocus(REGION.STRIP, 0);
            assert.equal(page._prev, next);
            page._setGridIndex(items.length - 1);
            page._updateFeature();
            assert.equal(next.hidden, false);
            assert.equal(next.getAttribute('aria-disabled'), 'true');
            assert.equal(page._prev, previous);
            key('ArrowRight');
            assert.equal(page._prev, previous);
            page._els.search.value = 'no matching titles';
            page._els.search.dispatchEvent({ type: 'input' });
            await new Promise(resolve => setTimeout(resolve, 230));
            assert.equal(page._view.stripButtons.every(button => button.hidden), true);
            assert.ok(!page._view.stripButtons.includes(page._prev));
        } finally {
            page.destroy();
        }
    });

    for (const style of ['sidebar', 'quick-browse', 'cinematic']) {
        await t.test(style + ' editors dismiss before the catalogue route', async () => {
            const { default: navigation } = await import('../src/utils/WebOSBackHandler.js');
            const { pop, popEvents } = catalogueFixture;
            navigation.resetNavigation();
            navigation.pushPageState('home');
            navigation.pushPageState('movies');
            const page = new MoviesPage(layoutMetrics(), { values: {} }, undefined, style);
            const items = [{ stream_id: 1, category_id: 1, name: 'Title' }];
            page._adapter = { ...page._adapter, load: async () => [[{ category_id: 1, category_name: 'Group One' }], items] };
            try {
                await page.mount(element());
                await new Promise(resolve => setImmediate(resolve));
                for (const editor of [page._els.search, page._view.categoryInput]) {
                    if (editor === page._view.categoryInput && page._view.drawer) page._openDrawer();
                    const nativeBack = repeat => key('Unidentified', { keyCode: 461, repeat });
                    editor.focus();
                    assert.equal(page._inputActive, editor);
                    pop();
                    assert.equal(history.state.page, 'movies');
                    assert.equal(page._inputActive, null);
                    nativeBack(false);
                    await new Promise(resolve => setTimeout(resolve, 120));
                    assert.equal(history.state.page, 'movies');
                    editor.focus();
                    nativeBack(true);
                    assert.equal(page._inputActive, editor);
                    nativeBack(false);
                    pop();
                    assert.equal(history.state.page, 'movies');
                    assert.equal(page._inputActive, null);
                    editor.focus();
                    key('Escape');
                    assert.equal(page._inputActive, null);
                    assert.equal(history.state.page, 'movies');
                }
                if (page._view.drawer) {
                    assert.equal(page._view.drawer.hidden, false);
                    pop();
                    assert.equal(page._view.drawer.hidden, true);
                    assert.equal(history.state.page, 'movies');
                }
                pop();
                assert.equal(history.state.page, 'home');
                assert.equal(popEvents.at(-1)?.page, 'home');
            } finally {
                page.destroy();
            }
        });
    }

    for (const [Page, idKey] of [[MoviesPage, 'stream_id'], [SeriesPage, 'series_id']]) {
        const page = new Page(layoutMetrics(), { values: {}, remember() {} }, undefined, 'cinematic');
        const items = Array.from({ length: 20 }, (_, i) => ({
            [idKey]: i + 1, category_id: 1, name: 'Title ' + (i + 1), added: i + 1,
        }));
        page._adapter = { ...page._adapter, load: async () => [[{ category_id: 1, category_name: 'Group One' }], items] };
        const container = element();
        try {
            await page.mount(container);
            await new Promise(resolve => setImmediate(resolve));
            assert.equal(container.querySelector('.media-page').dataset.catalogueStyle, 'cinematic');
            assert.equal(page._vlist.getRowCount(), 1);
            assert.equal(page._view.feature.title.textContent, 'Title 1');
            assert.ok(page._view.chooser, 'Cinematic has an explicit category button');
            assert.equal(page._view.drawer.hidden, true);
            assert.equal(page._prev, page._view.chooser);
            key('Enter');
            assert.equal(page._view.drawer.hidden, false);
            assert.equal(page._region, REGION.CATEGORY);
            key('ArrowUp');
            assert.equal(page._prev, page._view.categorySearch);
            key('ArrowDown');
            assert.equal(page._region, REGION.CATEGORY);
            key('Escape');
            assert.equal(page._view.drawer.hidden, true);
            assert.equal(page._region, REGION.GRID);
            key('ArrowUp');
            assert.equal(page._prev, page._view.chooser);
            key('ArrowRight');
            assert.equal(page._region, REGION.SEARCH);
            key('ArrowLeft');
            assert.equal(page._prev, page._view.chooser);
            key('ArrowDown');
            for (let i = 0; i < 8; ++i) key('ArrowRight');
            assert.equal(page.getState().focusedId, '9');
            assert.equal(page._view.feature.title.textContent, 'Title 9');
            const selected = page._vlist.getCellElement(0, 8);
            assert.equal(selected.children.some(child => child.className === 'catalogue-badge'), Page === SeriesPage);
            assert.deepEqual(page._shortcuts.get('__favourites__').map(item => item.name), Page === MoviesPage ? ['Title 9'] : []);
            page._view.sort.click();
            assert.equal(page._viewItems[0].name, 'Title 20');
            assert.equal(page.getState().focusedId, '9');
            page._view.chooser.click();
            key('Escape');
            assert.equal(page.getState().focusedId, '9');
            assert.equal(page._region, REGION.GRID);
            page._view.chooser.click();
            key('ArrowDown');
            const row = page._prev;
            key('ArrowRight');
            assert.equal(page._region, REGION.CATEGORY_SEARCH, 'jump to search from any category');
            assert.equal(page._view.position.textContent, '2 / ' + page._visCatEls.length);
            key('ArrowDown');
            assert.equal(page._prev, row);
            key('ArrowRight');
            const categoryInput = page._view.categoryInput;
            categoryInput.value = 'not found';
            categoryInput.dispatchEvent({ type: 'input' });
            assert.equal(page._visCatEls.length, 0);
            assert.equal(page._view.noCategories.hidden, false);
            assert.equal(page._view.position.textContent, '0 / 0');
            categoryInput.value = 'Group One';
            categoryInput.dispatchEvent({ type: 'input' });
            assert.deepEqual(page._visCatEls.map(row => row.dataset.catId), ['1']);
            key('ArrowDown');
            key('Enter');
            assert.equal(page._view.drawer.hidden, true);
            assert.equal(page._activeCatId, '1');
            assert.equal(page._view.chooser.textContent, 'Group One');
            assert.equal(page._categoryQ, '');
            const restored = new Page(layoutMetrics(), { values: {} }, undefined, 'quick-browse');
            restored._adapter = page._adapter;
            const state = { ...page.getState(), region: 3 };
            page.destroy();
            try {
                await restored.mount(element(), state);
                await new Promise(resolve => setImmediate(resolve));
                assert.equal(restored.getState().focusedId, '9');
                assert.ok(restored._vlist.getRowCount() > 1);
            } finally {
                restored.destroy();
            }
        } finally {
            if (!page._isDestroyed) page.destroy();
        }
    }

    doc.documentElement.lang = 'ar';
    const { default: VodService } = await import('../src/api/VodService.js');
    t.mock.method(VodService, 'getCategories', async () => [
        { category_id: 1, category_name: 'Group One' },
        { category_id: 2, category_name: 'Unavailable', locked: 1 },
    ]);
    t.mock.method(VodService, 'getStreams', async () => [
        { stream_id: 1, category_id: 1, name: 'First film' },
        { stream_id: 2, category_id: 1, name: 'Second film' },
        { stream_id: 3, category_id: 2, name: 'Provider-protected film' },
        { stream_id: 4, category_id: 1, name: 'Duplicate One' },
        { stream_id: 4, category_id: 1, name: 'Duplicate Two' },
    ]);
    let locked = false;
    let lockedFirst = false;
    const isLocked = target => locked || (lockedFirst && !target.category && target.id === '1');
    const access = { sourceId: 'synthetic', isLocked, captureMask: () => isLocked };
    const rtl = new MoviesPage(layoutMetrics(130), { values: { 'browse.artwork': 'none' } }, { access }, 'cinematic');
    try {
        await rtl.mount(element());
        await new Promise(resolve => setImmediate(resolve));
        assert.deepEqual(rtl._viewItems.map(item => item.name), ['First film', 'Second film']);
        key('ArrowDown');
        key('ArrowLeft');
        assert.equal(rtl.getState().focusedId, '2');
        assert.equal(rtl._view.feature.title.textContent, 'Second film');

        const detailRequests = [];
        rtl._container.addEventListener(EVENTS.SHOW_DETAILS, event => {
            detailRequests.push({ details: event.detail, state: rtl.getState() });
        });
        await t.test('Pointer opening the hero remembers the hero action', () => {
            rtl._view.featureAction.click();
            assert.equal(detailRequests[0].state.region, REGION.FEATURE);
            assert.equal(detailRequests[0].details.item.stream_id, 2);
        });
        await t.test('Details return keeps the allowed hero focused when the first card is protected', async () => {
            rtl._setFocus(REGION.FEATURE);
            key('Enter');
            const { details, state } = detailRequests.at(-1);
            assert.equal(details.item.stream_id, 2);
            assert.equal(state.focusedId, '2');
            assert.equal(state.region, REGION.FEATURE);
            lockedFirst = true;
            const restored = new MoviesPage(layoutMetrics(130), { values: { 'browse.artwork': 'none' } },
                { access }, 'cinematic');
            try {
                await restored.mount(element(), state);
                await new Promise(resolve => setImmediate(resolve));
                assert.equal(restored._vlist.getCellElement(0, 0).dataset.familyProtected, 'true');
                assert.equal(restored._view.feature.title.textContent, 'Second film');
                assert.equal(restored.getState().focusedId, '2');
                assert.equal(restored.getState().region, REGION.FEATURE);
                assert.ok(restored._view.featureAction.classList.contains('focused'));
            } finally {
                restored.destroy();
                lockedFirst = false;
            }
        });

        const group = rtl._catEls.find(row => row.dataset.catId === '1');
        rtl._view.chooser.click();
        rtl._setFocus(2, rtl._visCatEls.indexOf(group));
        key('ArrowRight');
        assert.equal(rtl._categorySidebar.lockFocus, group);
        key('ArrowLeft');
        assert.equal(rtl._categorySidebar.lockFocus, null);
        locked = true;
        assert.equal(rtl._heroAllowed(rtl._viewItems[1]), false);
        rtl._updateFamilyLock({ id: '1', row: group, label: 'Protected group', locked: true });
        assert.equal(rtl._view.feature.title.textContent, '');
        assert.equal(rtl._view.feature.root.hidden, true);
        assert.equal(rtl._vlist.getCellElement(0, 1).dataset.familyProtected, 'true');
        rtl.onBackground();
        assert.equal(rtl._vlist, null);
        assert.equal(rtl._viewItems.length, 0);
    } finally {
        rtl.destroy();
    }
});
