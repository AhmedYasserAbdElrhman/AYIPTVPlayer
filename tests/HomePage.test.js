import test from 'node:test';
import assert from 'node:assert/strict';
import HomePage from '../src/pages/home/home.js';
import WatchHistoryEntry from '../src/models/WatchHistoryEntry.js';
import RecentCard from '../src/components/RecentCard/RecentCard.js';
import FavouritesService from '../src/services/FavouritesService.js';
import LiveService from '../src/api/LiveService.js';
import VodService from '../src/api/VodService.js';
import SeriesService from '../src/api/SeriesService.js';

function button(itemId) {
    const classes = new Set();
    return {
        dataset: { itemId }, style: {}, classList: {
            add: c => classes.add(c), remove: c => classes.delete(c),
            contains: c => classes.has(c),
            toggle: (c, on) => on ? classes.add(c) : classes.delete(c),
        },
        focus() {}, remove() {}, setAttribute(name, value) { this[name] = value; },
    };
}

function home() {
    const page = new HomePage();
    page._els = {
        favouritesList: { ...button(), appendChild() {} }, favouritesEmpty: button(),
        tabRecent: button(), tabFavourites: button(), btnSettings: button(),
        recentList: button(), liveCount: {}, moviesCount: {}, seriesCount: {},
    };
    page._buildFocusGrid();
    page._showFavourites = true;
    page._createRecentCard = ({ id }) => button(id);
    page._favouriteItems = Array.from({ length: 100 }, (_, i) => ({ id: String(i) }));
    page._renderFavourites();
    return page;
}

test('favourite removal keeps the same card or moves to the nearest card, then the active tab', () => {
    const page = home();
    page._setFocus(2, 99);
    page._favouriteItems.pop();
    page._renderFavourites();
    assert.equal(page._focusCol, 98);
    assert.ok(page._rows[2][98].classList.contains('focused'));
    page._setFocus(2, 12);
    page._favouriteItems.shift();
    page._renderFavourites();
    assert.equal(page._prevFocused, page._rows[2][11]);
    page._favouriteItems = [];
    page._renderFavourites();
    assert.equal(page._prevFocused, page._els.tabFavourites);
    assert.ok(page._els.tabFavourites.classList.contains('focused'));
});

test('Settings opens from one OK and restores the saved tab and Settings button', t => {
    const page = home();
    const events = [];
    const oldEvent = globalThis.CustomEvent;
    globalThis.CustomEvent = class {
        constructor(type, { detail }) { Object.assign(this, { type, detail }); }
    };
    t.after(() => { globalThis.CustomEvent = oldEvent; });
    page._container = { dispatchEvent: event => events.push(event) };
    page._setFocus(4, 0);
    page._onKeyDown({ key: 'Enter', preventDefault() {}, stopPropagation() {} });
    assert.deepEqual(events.map(e => [e.type, e.detail.target]), [['home:navigate', 'settings']]);
    const returned = home();
    returned._showFavourites = false;
    let focused;
    returned._els.btnSettings.focus = () => { focused = returned._els.btnSettings; };
    returned.restoreSettingsReturn(events[0].detail.homeReturn);
    assert.equal(returned._showFavourites, true);
    assert.equal(returned._prevFocused, focused);
    assert.equal(focused, returned._els.btnSettings);
});

test('Home counts render independently while another catalogue is slow or unavailable', async t => {
    const page = home();
    for (const service of [LiveService, VodService, SeriesService]) {
        t.mock.method(service, 'getCategories', async () => []);
        t.mock.method(service, 'getCachedCount', () => null);
    }
    let finish;
    t.mock.method(LiveService, 'getStreams', async () => [{}]);
    t.mock.method(VodService, 'getStreams', async () => { throw new Error('offline'); });
    t.mock.method(SeriesService, 'getSeries', () => new Promise(resolve => { finish = resolve; }));
    page._loadCounts();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(page._els.liveCount.textContent, '1 channel');
    assert.equal(page._els.moviesCount.textContent, 'Unavailable');
    assert.equal(page._els.seriesCount.textContent, 'Loading…');
    finish([]);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(page._els.seriesCount.textContent, '0 series');
});

test('removing one favourite does not recreate the remaining posters', t => {
    const page = home();
    page._setFocus(2, 25);
    const before = page._favouriteCards.slice();
    const create = t.mock.method(page, '_createRecentCard');
    page._favouriteItems.splice(25, 1);
    page._renderFavourites();
    assert.equal(create.mock.callCount(), 0);
    assert.equal(page._prevFocused, before[26]);
    assert.equal(page._favouriteCards.length, 99);
    page._favouriteItems.pop();
    page._renderFavourites();
    assert.equal(create.mock.callCount(), 0);
    assert.equal(page._prevFocused, before[26]);
});

test('rapid arrows measure and scroll only the final Home card before paint', t => {
    const page = home();
    const frames = new Set();
    globalThis.requestAnimationFrame = callback => {
        frames.add(callback);
        return callback;
    };
    globalThis.cancelAnimationFrame = callback => frames.delete(callback);
    globalThis.document = new EventTarget();
    t.after(() => {
        delete globalThis.requestAnimationFrame;
        delete globalThis.cancelAnimationFrame;
        delete globalThis.document;
    });
    const list = { clientWidth: 1776, scrollLeft: 0 };
    let measurements = 0;
    for (const card of page._favouriteCards) {
        card.parentElement = list;
        Object.defineProperty(card, 'offsetWidth', { get() { measurements++; return 260; } });
    }

    page._setFocus(2, 0);
    for (let i = 1; i < 100; i++) {
        page._onKeyDown({ key: 'ArrowRight', preventDefault() {}, stopPropagation() {} });
    }
    assert.equal(page._prevFocused, page._favouriteCards[99]);
    assert.equal(measurements, 0);
    assert.equal(frames.size, 1);
    const [draw] = frames;
    frames.clear();
    draw();
    assert.equal(measurements, 1);
    assert.ok(list.scrollLeft + list.clientWidth >= 99 * 280 + 260);

    page._setFocus(2, 1);
    page.destroy();
    assert.equal(frames.size, 0);
});

test('Down works with three pending catalogues and late counts cannot update a new Home', async t => {
    const page = home();
    const complete = [];
    for (const [service, method] of [[LiveService, 'getStreams'], [VodService, 'getStreams'], [SeriesService, 'getSeries']]) {
        t.mock.method(service, 'getCategories', async () => []);
        t.mock.method(service, 'getCachedCount', () => null);
        t.mock.method(service, method, () => new Promise(resolve => complete.push(resolve)));
    }
    page._loadCounts();
    assert.equal(complete.length, 3);
    page._onKeyDown({ key: 'ArrowDown', preventDefault() {}, stopPropagation() {} });
    assert.equal(page._prevFocused, page._els.tabRecent);
    complete[2]([{}, {}]);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(page._els.seriesCount.textContent, '2 series');
    assert.equal(page._els.moviesCount.textContent, 'Loading…');
    assert.equal(page._prevFocused, page._els.tabRecent);

    page._els = { liveCount: {}, moviesCount: {} };
    complete[0]([{}]);
    complete[1]([{}]);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(page._els.liveCount.textContent, undefined);
    assert.equal(page._els.moviesCount.textContent, undefined);
});

test('Home sign-out pairs native Back with one pop and restores pointer cancel to the remote grid', async t => {
    const { fixture } = await import('./helpers/SettingsDom.js');
    const { default: WebOSBackHandler } = await import('../src/utils/WebOSBackHandler.js');
    const { doc, element, key, pop, popEvents, requests } = fixture(t);
    const signOut = t.mock.fn(async () => false);
    const page = new HomePage({ signOut });
    page._container = element();
    page._els.btnLogout = element();
    page._rows[4] = [page._els.btnSettings = element(), page._els.btnLogout];
    document.addEventListener('keydown', page._keyHandler);
    WebOSBackHandler.pushPageState('login');
    WebOSBackHandler.pushPageState('home');
    page._setFocus(4, 0);

    await page._handleLogout();
    assert.equal(doc.activeElement, page.signOutPicker.cancel);
    key('GoBack', { keyCode: 461 });
    assert.equal(requests(), 0);
    pop();
    assert.equal(page.signOutPicker.root, null);
    assert.deepEqual(popEvents, []);
    assert.equal(page._prevFocused, page._els.btnLogout);
    assert.equal(doc.activeElement, page._els.btnLogout);

    await page._handleLogout();
    pop();
    assert.equal(key('GoBack', { keyCode: 461 }).stopped, true);
    assert.deepEqual(popEvents, []);
    await page._handleLogout();
    page.signOutPicker.cancel.click();
    pop();
    assert.equal(page._prevFocused, page._els.btnLogout);
    key('Enter');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(doc.activeElement, page.signOutPicker.cancel);
    assert.equal(signOut.mock.callCount(), 0);
});

test('Settings return restores the wheel-scrolled visible anchor after the preceding cards change', t => {
    const list = { clientWidth: 500, scrollLeft: 1700 };
    function attach(page) {
        for (const [index, card] of page._favouriteCards.entries()) {
            card.parentElement = list;
            card.getBoundingClientRect = () => ({
                left: index * 280 - list.scrollLeft, right: index * 280 + 260 - list.scrollLeft,
            });
        }
    }
    list.getBoundingClientRect = () => ({ left: 0, right: 500 });
    const previousStyle = globalThis.getComputedStyle;
    globalThis.getComputedStyle = () => ({ direction: 'ltr' });
    t.after(() => { globalThis.getComputedStyle = previousStyle; });
    const page = home();
    attach(page);
    const saved = page.getSettingsReturn();
    assert.deepEqual(saved.position, { id: '6', col: 6, offset: -20 });

    const returned = home();
    returned._favouriteItems.shift();
    returned._renderFavourites();
    list.scrollLeft = 0;
    attach(returned);
    returned.restoreSettingsReturn(saved);
    assert.equal(list.scrollLeft, 1420);
    assert.equal(returned._prevFocused, returned._els.btnSettings);
});

test('Arabic Home arrows move through stable IDs and reveal the card past the viewport left edge', t => {
    const page = home();
    const saved = globalThis.document;
    globalThis.document = { documentElement: { lang: 'ar' } };
    t.after(() => { globalThis.document = saved; });
    page._setFocus(2, 0);
    const press = key => page._onKeyDown({ key, preventDefault() {}, stopPropagation() {} });
    press('ArrowLeft');
    assert.equal(page._prevFocused.dataset.itemId, '1');
    press('ArrowRight');
    assert.equal(page._prevFocused.dataset.itemId, '0');

    const list = {
        clientWidth: 560, scrollLeft: 0,
        getBoundingClientRect: () => ({ left: 0, right: 560 }),
    };
    const card = {
        parentElement: list, offsetWidth: 260,
        getBoundingClientRect: () => ({ left: -280, right: -20 }),
    };
    page._scrollCard(card, 3);
    assert.equal(list.scrollLeft, -300);
});

test('Settings return mirrors the clipped start edge after switching between English and Arabic', t => {
    const bounds = { left: 0, right: 500 };
    const list = { getBoundingClientRect: () => bounds, scrollLeft: 1760 };
    let rtl = false;
    const previous = globalThis.getComputedStyle;
    globalThis.getComputedStyle = () => ({ direction: rtl ? 'rtl' : 'ltr' });
    t.after(() => { globalThis.getComputedStyle = previous; });
    const attach = page => {
        for (const [index, card] of page._favouriteCards.entries()) {
            card.parentElement = list;
            card.getBoundingClientRect = () => {
                const start = index * 280;
                return rtl ? { left: bounds.right - start - 260 - list.scrollLeft, right: bounds.right - start - list.scrollLeft } :
                    { left: start - list.scrollLeft, right: start + 260 - list.scrollLeft };
            };
        }
    };
    const initial = home();
    attach(initial);
    const saved = initial.getSettingsReturn();
    assert.equal(saved.position.id, '6');
    assert.equal(saved.position.offset, -80);
    const returned = home();
    rtl = true;
    list.scrollLeft = 0;
    attach(returned);
    returned.restoreSettingsReturn(saved);
    assert.equal(returned._favouriteCards[6].getBoundingClientRect().right, bounds.right + 80);
    assert.equal(returned._prevFocused, returned._els.btnSettings);
});

test('Arabic recent movies format release years only in the card display', t => {
    const page = home();
    const oldDocument = globalThis.document;
    globalThis.document = { documentElement: { lang: 'ar' } };
    t.after(() => { globalThis.document = oldDocument; });
    const create = t.mock.method(RecentCard, 'create', () => ({}));
    t.mock.method(FavouritesService, 'has', () => false);
    const item = { id: 'movie:123', name: 'Film 2026', type: 'movie', meta: '2026' };
    HomePage.prototype._createRecentCard.call(page, item);
    const [rendered] = create.mock.calls[0].arguments;
    assert.match(rendered.meta, /٢٠٢٦/);
    assert.equal(rendered.id, item.id);
    assert.equal(rendered.name, item.name);
    assert.equal(item.meta, '2026');
});

test('Home uses the stored episode number for a recent series at a different index', t => {
    const page = home();
    const previous = globalThis.document;
    globalThis.document = { documentElement: { lang: 'ar' } };
    t.after(() => { globalThis.document = previous; });
    const create = t.mock.method(RecentCard, 'create', () => ({}));
    t.mock.method(FavouritesService, 'has', () => false);
    const entry = new WatchHistoryEntry({
        id: 'series:12', contentId: '88', contentType: 'episode', seriesId: '12',
        season: '1', episodeIdx: 0, episodeNumber: 5,
    });
    HomePage.prototype._createRecentCard.call(page, entry.toRecentCard());
    assert.equal(create.mock.calls[0].arguments[0].meta, 'م١ · ح٥');
    assert.equal(entry.episodeIdx, 0);
    assert.equal(entry.getProgressKey(), 'episode:12:1:88');
});

test('scoped Home preferences display at most fifteen recent cards and retain all favorites', async t => {
    const { default: WatchHistoryService } = await import('../src/services/WatchHistoryService.js');
    const { default: PlaybackProgressService } = await import('../src/services/PlaybackProgressService.js');
    const entries = Array.from({ length: 50 }, (_, i) => new WatchHistoryEntry({
        id: 'movie:' + i, name: 'Synthetic Recent ' + i, contentType: 'movie', contentId: String(i),
    }));
    const getRecent = t.mock.method(WatchHistoryService, 'getRecent', limit => entries.slice(0, limit));
    t.mock.method(PlaybackProgressService, 'get', () => undefined);
    t.mock.method(FavouritesService, 'getAll', () =>
        Array.from({ length: 100 }, (_, i) => ({ id: 'movie:' + (i + 100), name: 'Synthetic Favorite ' + i })));
    const page = new HomePage({ browse: { 'home.tab': 'favorites', 'home.recentCount': 15 } });
    page._els = {
        tabRecent: button(), tabFavourites: button(), favouritesEmpty: button(), recentEmpty: button(),
        favouritesList: { ...button(), appendChild() {} }, recentList: { ...button(), appendChild() {} },
    };
    page._createRecentCard = ({ id }) => button(id);
    page._buildFocusGrid();
    page._loadRecentItems();
    assert.equal(page._recentCards.length, 15);
    assert.equal(page._rows[2].length, 100);
    assert.equal(page._showFavourites, true);
    assert.equal(entries.length, 50);

    const hidden = new HomePage({ browse: { 'home.recentCount': 0 } });
    hidden._els = page._els;
    hidden._createRecentCard = ({ id }) => button(id);
    hidden._buildFocusGrid();
    hidden._loadRecentItems();
    assert.equal(getRecent.mock.callCount(), 1);
    assert.equal(hidden._els.tabRecent.hidden, true);
    assert.deepEqual(hidden._rows[1], [hidden._els.tabFavourites]);
    assert.equal(hidden._rows[2].length, 100);
});

test('Home requests early decoding only for cached images on the first screen of the active tab', async t => {
    const { default: WatchHistoryService } = await import('../src/services/WatchHistoryService.js');
    t.mock.method(WatchHistoryService, 'getRecent', () => []);
    const page = home();
    t.mock.method(FavouritesService, 'getAll', () => page._favouriteItems);
    page._els.recentEmpty = button();
    page._previewCache = { prune() {} };
    const decoded = [];
    page._createRecentCard = ({ id }) => ({
        ...button(id),
        querySelector: selector => selector === 'img[data-cached-artwork]' && id !== '1'
            ? { decode: async () => { decoded.push(id); } } : null,
    });
    page._loadRecentItems();
    assert.deepEqual(decoded, ['0', '2', '3', '4', '5', '6', '7']);
    page._showFavourites = false;
    decoded.length = 0;
    page._loadRecentItems();
    assert.deepEqual(decoded, []);
});

test('synthetic Home benchmark mounts 100 favorites and prepares 15 recent thumbnails without network', async t => {
    const previousDocument = globalThis.document;
    const { default: WatchHistoryService } = await import('../src/services/WatchHistoryService.js');
    const { default: PlaybackProgressService } = await import('../src/services/PlaybackProgressService.js');
    const favorites = Array.from({ length: 100 }, (_, i) =>
        ({ id: 'movie:' + (i + 100), type: 'movie', name: 'Synthetic Favorite ' + i }));
    const recent = Array.from({ length: 50 }, (_, i) => new WatchHistoryEntry({
        id: 'movie:' + i, name: 'Synthetic Recent ' + i, contentType: 'movie', contentId: String(i),
        thumbnail: 'https://example.invalid/synthetic-' + i,
    }));
    t.mock.method(WatchHistoryService, 'getRecent', limit => recent.slice(0, limit));
    t.mock.method(PlaybackProgressService, 'get', () => undefined);
    t.mock.method(FavouritesService, 'getAll', () => favorites);
    t.mock.method(FavouritesService, 'has', () => false);
    const previousFetch = globalThis.fetch;
    const fetch = t.mock.fn(() => { throw new Error('Synthetic benchmark must not fetch'); });
    globalThis.fetch = fetch;
    let draws = 0;
    const noop = () => {};
    globalThis.document = {
        documentElement: { lang: 'en' },
        createElement(tag) {
            if (tag === 'canvas') return { setAttribute: noop, getContext: () => ({ drawImage: () => { draws++; } }) };
            return Object.assign(new EventTarget(), button(), {
                isConnected: true, naturalWidth: 1240, naturalHeight: 1269,
                querySelector() { return this; },
                insertBefore(image) { this.image = image; },
                replaceWith: noop,
            });
        },
    };
    t.after(() => {
        globalThis.document = previousDocument;
        globalThis.fetch = previousFetch;
    });

    const opens = [];
    const moves = [];
    for (let i = 0; i < 11; i++) {
        const start = performance.now();
        const page = new HomePage({ browse: { 'home.tab': 'favorites', 'home.recentCount': 15 } });
        page._els = {
            tabRecent: button(), tabFavourites: button(), favouritesEmpty: button(), recentEmpty: button(),
            favouritesList: { ...button(), appendChild: noop }, recentList: { ...button(), appendChild: noop },
        };
        page._buildFocusGrid();
        page._loadRecentItems();
        for (const card of page._recentCards) card.image.dispatchEvent(new Event('load'));
        opens.push(performance.now() - start);
        const navigate = performance.now();
        page._setFocus(2, 0);
        for (let j = 1; j < 100; j++) page._setFocus(2, j);
        moves.push(performance.now() - navigate);
        assert.equal(page._rows[2].length, 100);
        assert.equal(page._recentCards.length, 15);
        assert.equal(page._focusCol, 99);
    }
    assert.equal(draws, 11 * 15);
    assert.equal(fetch.mock.callCount(), 0);
    const summarize = values => {
        const warm = values.slice(1).sort((a, b) => a - b);
        return 'cold=' + values[0].toFixed(3) + ' ms, warm median=' + ((warm[4] + warm[5]) / 2).toFixed(3) +
            ' ms, worst=' + Math.max(...values).toFixed(3) + ' ms, >250 ms=' + values.filter(value => value > 250).length;
    };
    t.diagnostic('Synthetic Home open and thumbnail preparation · ' + summarize(opens));
    t.diagnostic('Synthetic Home focus through 100 favorites · ' + summarize(moves));
});

test('Home asks once before importing legacy positions and refreshes Continue only on confirmation', async t => {
    const { fixture } = await import('./helpers/SettingsDom.js');
    const { default: WebOSBackHandler } = await import('../src/utils/WebOSBackHandler.js');
    const { default: progress } = await import('../src/services/PlaybackProgressService.js');
    const { doc, element, key, pop } = fixture(t);
    const page = new HomePage();
    page._container = element();
    page._rows[0] = [element()];
    page._setFocus(0, 0);
    WebOSBackHandler.pushPageState('home');
    const restore = t.mock.fn(() => true);
    const refresh = t.mock.method(page, 'refreshRecentItems', () => {});
    t.mock.method(progress, 'takeLegacyRecovery', () => restore);
    await page.offerProgressRecovery();
    assert.equal(doc.activeElement.textContent, 'Later');
    key('Enter');
    pop();
    assert.equal(restore.mock.callCount(), 0);
    assert.equal(refresh.mock.callCount(), 0);
    doc.documentElement.lang = 'ar';
    await page.offerProgressRecovery();
    assert.equal(doc.activeElement.textContent, 'لاحقًا');
    key('ArrowUp');
    key('Enter');
    await new Promise(resolve => setImmediate(resolve));
    pop();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(doc.activeElement.textContent, 'لاحقًا');
    assert.equal(restore.mock.callCount(), 0);
    key('ArrowDown');
    key('Enter');
    await new Promise(resolve => setImmediate(resolve));
    pop();
    assert.equal(restore.mock.callCount(), 1);
    assert.deepEqual(restore.mock.calls[0].arguments, [true]);
    assert.equal(refresh.mock.callCount(), 1);
    assert.equal(doc.activeElement, page._rows[0][0]);
});

test('backgrounding before the recovery picker loads cannot push a hidden layer', async t => {
    const { fixture } = await import('./helpers/SettingsDom.js');
    const { default: progress } = await import('../src/services/PlaybackProgressService.js');
    const { element, doc, stack } = fixture(t);
    const page = new HomePage();
    page._container = element();
    t.mock.method(progress, 'takeLegacyRecovery', () => () => assert.fail('no confirmation'));
    t.mock.method(page, '_applyEpisodeResults', () => {});
    const opening = page.offerProgressRecovery();
    doc.hidden = true;
    page.onBackground();
    await opening;
    assert.equal(stack.length, 0);
    assert.ok(!page._progressPicker);
});
