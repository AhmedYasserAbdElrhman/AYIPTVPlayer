import test from 'node:test';
import assert from 'node:assert/strict';
import HomePage from '../src/pages/home/home.js';
import LiveService from '../src/api/LiveService.js';
import VodService from '../src/api/VodService.js';
import SeriesService from '../src/api/SeriesService.js';
import Settings from '../src/config/settings.js';
import WebOSBackHandler from '../src/utils/WebOSBackHandler.js';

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
        favouritesList: { appendChild() {} }, favouritesEmpty: button(),
        tabRecent: button(), tabFavourites: button(), btnSettings: button(),
        settingsDialog: { hidden: true }, contrastButton: button(), doneButton: button(),
        contrastValue: {}, liveCount: {}, moviesCount: {}, seriesCount: {},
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

test('Settings handles OK and Back without activating the Home controls behind it', t => {
    const page = home();
    const { btnSettings, settingsDialog, contrastButton, doneButton } = page._els;
    t.mock.method(WebOSBackHandler, 'pushPageState', () => {});
    t.mock.method(Settings, 'setUiConfig', config => Object.assign(Settings.ui, config));
    globalThis.document = { documentElement: button() };
    t.after(() => { delete globalThis.document; delete Settings.ui.highContrast; });
    const key = key => page._onKeyDown({ key, preventDefault() {}, stopPropagation() {} });
    page._setFocus(4, 0);
    key('Enter');
    assert.equal(settingsDialog.hidden, false);
    assert.equal(contrastButton['aria-pressed'], 'false');
    key('Enter');
    assert.equal(Settings.ui.highContrast, true);
    assert.equal(contrastButton['aria-pressed'], 'true');
    key('ArrowDown');
    assert.ok(doneButton.classList.contains('focused'));
    page.onHistoryBack();
    assert.equal(settingsDialog.hidden, true);
    assert.ok(btnSettings.classList.contains('focused'));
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

test('Home sign-out defaults to Cancel, handles Back, refreshes the deadline and confirms once', t => {
    const events = [];
    let warning = 'Synthetic deadline one';
    const page = new HomePage();
    const doc = {
        createElement() {
            const listeners = new Map();
            return {
                ...button(),
                append() {},
                focus() { doc.activeElement = this; },
                addEventListener: (type, handler) => listeners.set(type, handler),
                click: () => listeners.get('click')?.(),
            };
        },
    };
    const previousDocument = globalThis.document;
    const previousEvent = globalThis.CustomEvent;
    globalThis.document = doc;
    globalThis.CustomEvent = class { constructor(type) { this.type = type; } };
    t.after(() => {
        if (previousDocument) globalThis.document = previousDocument;
        else delete globalThis.document;
        if (previousEvent) globalThis.CustomEvent = previousEvent;
        else delete globalThis.CustomEvent;
    });
    page._container = { append() {}, dispatchEvent: event => events.push(event.type) };
    page._els.btnLogout = doc.createElement();
    t.mock.method(page, '_logoutWarning', () => warning);
    const key = key => page._onKeyDown({ key, preventDefault() {}, stopPropagation() {} });
    page._handleLogout();
    assert.equal(doc.activeElement, page._logoutPrompt.cancel);
    key('Enter');
    assert.equal(doc.activeElement, page._els.btnLogout);
    assert.deepEqual(events, []);

    page._handleLogout();
    key('Escape');
    assert.equal(page._logoutPrompt, null);
    assert.equal(doc.activeElement, page._els.btnLogout);
    assert.deepEqual(events, []);

    page._handleLogout();
    key('ArrowRight');
    warning = 'Synthetic deadline two';
    key('Enter');
    assert.equal(doc.activeElement, page._logoutPrompt.cancel);
    assert.deepEqual(events, []);
    key('ArrowRight');
    key('Enter');
    assert.equal(page._logoutPrompt, null);
    assert.equal(events.length, 1);
});
