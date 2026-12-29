import WebOSBackHandler from '../src/utils/WebOSBackHandler.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import MediaDetailsPage from '../src/pages/details/MediaDetailsPage.js';
import SeriesService from '../src/api/SeriesService.js';
import WatchHistoryService from '../src/services/WatchHistoryService.js';
import PlaybackProgressService from '../src/services/PlaybackProgressService.js';
import FavouritesService from '../src/services/FavouritesService.js';
import EpisodeNotificationsService from '../src/services/EpisodeNotificationsService.js';

// Provide only the DOM operations used when rendering the Details controls.
function element() {
    const classes = new Set();
    return {
        children: [], dataset: {}, style: {}, classList: {
            add: name => classes.add(name),
            remove: name => classes.delete(name),
            contains: name => classes.has(name),
        },
        get className() { return [...classes].join(' '); },
        set className(value) {
            classes.clear();
            value.split(' ').forEach(name => classes.add(name));
        },
        get innerHTML() { return this.markup; },
        set innerHTML(html) {
            this.markup = html;
            this.children = [];
            const id = html.match(/<button [^>]*id="([^"]+)"/)?.[1];
            if (id) this.appendChild(Object.assign(element(), { id }));
        },
        appendChild(child) {
            child.offsetTop = this.children.length * 80;
            child.offsetLeft = this.children.length * 140;
            child.parent = this;
            this.children.push(child);
        },
        querySelector(selector) { return this.children.find(child => '#' + child.id === selector); },
        closest() { return this; },
        setAttribute(name, value) { this[name] = String(value); },
        getBoundingClientRect() {
            const left = (this.offsetLeft ?? 0) - (this.parent?.scrollLeft ?? 0);
            return { left, right: left + (this.parent ? this.offsetWidth : this.clientWidth) };
        },
        focus() {},
        scrollIntoView() {},
        textContent: '',
        offsetHeight: 80, offsetWidth: 140, scrollTop: 0, scrollLeft: 0,
        clientHeight: 240, clientWidth: 280, scrollHeight: 0,
    };
}

function episodes(count, prefix = 'S1') {
    return Array.from({ length: count }, (_, i) => ({ id: prefix + '-' + i, title: 'Episode ' + (i + 1) }));
}

function setup(t, seasons, history = null) {
    const page = new MediaDetailsPage();
    const requests = [];
    globalThis.document = { createElement: element };
    t.after(() => { delete globalThis.document; });
    t.mock.method(WatchHistoryService, 'getById', () => history);
    t.mock.method(PlaybackProgressService, 'getLatestByPrefix', () => null);
    t.mock.method(FavouritesService, 'has', () => false);
    t.mock.method(EpisodeNotificationsService, 'isSubscribed', () => false);
    t.mock.method(SeriesService, 'getEpisodeUrl', () => 'https://example.invalid/video');
    page._container = { dispatchEvent: event => requests.push(event.detail) };
    page._item = { id: 5, name: 'عنوان Series' };
    page._type = seasons ? 'series' : 'movie';
    page._favItem = page._buildFavItem();
    for (const name of ['actions', 'back', 'title', 'plot', 'meta', 'seasons', 'episodes', 'loading', 'hint', 'poster', 'bg']) {
        page._el[name] = element();
    }
    page._info = { info: { plot: 'Description' }, episodes: seasons };
    if (seasons) page._renderSeriesDetails(page._info);
    else page._renderMovieDetails(page._info);

    const el = page._el;
    function press(...keys) {
        for (const key of keys) {
            page._onKey({ key, preventDefault() {} });
        }
    }
    function focused(expected) {
        const targets = [el.back, el.title, el.plot, ...el.actions.children, ...el.seasons.children, ...el.episodes.children];
        const active = targets.filter(target => target.classList.contains('focused'));
        assert.equal(active.length, 1, 'exactly one visible target must be highlighted');
        assert.ok(active[0] === expected, 'the highlighted control must match the remote target');
    }
    return { page, el, press, focused, requests };
}

for (const watched of [false, true]) {
    test((watched ? 'Continue' : 'Play') + ' moves through seasons to the episode that OK opens', t => {
        const { el, press, focused, requests } = setup(t, { 1: episodes(10), 2: episodes(8, 'S2') },
            watched ? { season: 1, episodeIdx: 0 } : null);
        focused(el.actions.children[0]);
        press('ArrowDown');
        focused(el.seasons.children[0]);
        press('ArrowRight', 'ArrowLeft', 'ArrowRight');
        focused(el.seasons.children[1]);
        press('ArrowDown');
        focused(el.episodes.children[0]);
        press('ArrowDown', 'ArrowDown', 'Enter');
        focused(el.episodes.children[2]);
        assert.deepEqual(requests.map(r => [r.season, r.episodeIdx, r.contentId]), [['2', 2, 'S2-2']]);
    });
}

test('long season and episode lists scroll their own panels in both directions', t => {
    const { el, press, focused } = setup(t, { 1: episodes(10), 2: episodes(10), 3: episodes(10) });
    press('ArrowDown', 'ArrowRight', 'ArrowRight');
    focused(el.seasons.children[2]);
    assert.ok(el.seasons.scrollLeft >= 140);
    press(...Array(15).fill('ArrowDown'));
    focused(el.episodes.children[9]);
    assert.ok(el.episodes.scrollTop >= 560);
    press(...Array(10).fill('ArrowUp'));
    focused(el.seasons.children[2]);
    assert.equal(el.episodes.scrollTop, 0);
    press('ArrowLeft', 'ArrowLeft');
    assert.equal(el.seasons.scrollLeft, 0);
});

test('a pointer season change leaves one highlight and the next arrow uses that season', t => {
    const { page, el, press, focused } = setup(t, { 1: episodes(10), 2: episodes(2) });
    page._onSeasonClick({ target: el.seasons.children[1] });
    focused(el.seasons.children[1]);
    press('ArrowDown', 'ArrowDown');
    focused(el.episodes.children[1]);
});

test('empty seasons keep a visible state, skip unavailable Play and recover on the next season', t => {
    const { page, el, press, focused } = setup(t, { 1: [], 2: episodes(2) });
    assert.match(el.episodes.textContent, /no episodes/i);
    assert.equal(page._playSeriesBtn, null);
    focused(page._favBtn);
    press('ArrowDown', 'ArrowDown');
    focused(el.seasons.children[0]);
    press('ArrowRight', 'ArrowUp');
    focused(page._playSeriesBtn);
    press('ArrowDown', 'ArrowLeft', 'ArrowDown');
    assert.match(el.episodes.textContent, /no episodes/i);
    focused(el.seasons.children[0]);
});

test('a series with no seasons still has a useful action and a clear message', t => {
    const { page, el, press, focused } = setup(t, {});
    assert.match(el.episodes.textContent, /no episodes/i);
    press('ArrowDown');
    focused(page._favBtn);
    press('ArrowUp');
    focused(el.back);
});

test('actions skip disabled Notify and missing Reset in both directions', t => {
    const { page, press, focused } = setup(t, { 1: episodes(3) });
    press('ArrowRight', 'ArrowRight');
    focused(page._favBtn);
    press('ArrowLeft');
    focused(page._playSeriesBtn);
});

test('Continue follows the watched season and never opens the wrong episode after a switch', t => {
    const { page, press, focused, requests } = setup(t, { 1: episodes(4), 2: episodes(1, 'S2') },
        { season: 1, episodeIdx: 3 });
    press('ArrowRight', 'ArrowRight', 'ArrowRight');
    focused(page._notifyBtn);
    press('ArrowLeft');
    focused(page._resetBtn);
    press('ArrowLeft', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'ArrowUp', 'Enter');
    focused(page._playSeriesBtn);
    press('ArrowDown', 'ArrowLeft', 'ArrowUp', 'Enter');
    focused(page._continueBtn);
    assert.deepEqual(requests.map(r => r.contentId), ['S2-0', 'S1-3']);
});

test('Back from the player restores the chosen episode by ID and its scroll position', t => {
    const { page, el, press, focused } = setup(t, { 1: episodes(2), 2: episodes(10, 'S2') });
    globalThis.window = { location: { href: 'https://app.invalid/' } };
    globalThis.history = { pushState(state) { this.state = state; } };
    WebOSBackHandler.resetNavigation();
    WebOSBackHandler.pushPageState('details', { itemInfo: { item: page._item, type: 'series' } });
    t.after(() => { delete globalThis.history; delete globalThis.window; });
    press('ArrowDown', 'ArrowRight', ...Array(9).fill('ArrowDown'), 'Enter');
    assert.equal(history.state.itemInfo, undefined);
    const savedState = history.state;
    const saved = WebOSBackHandler.resolveState(savedState).itemInfo.detailsFocus;
    assert.equal(saved?.episodeId, 'S2-8');
    assert.equal(saved.scrollTop, el.episodes.scrollTop);
    WebOSBackHandler.resetNavigation();
    assert.equal(WebOSBackHandler.resolveState(savedState), null);
    page._info.episodes[2].unshift({ id: 'special' });
    page._renderSeriesDetails(page._info, saved);
    focused(el.episodes.children[9]);
    assert.ok(el.episodes.scrollTop >= saved.scrollTop);
});

test('Up from Play lets the remote read an overflowing series plot', t => {
    const { el, press, focused } = setup(t, { 1: episodes(2) });
    Object.assign(el.plot, { scrollHeight: 1408, clientHeight: 130 });
    press('ArrowUp');
    focused(el.plot);
    press('ArrowDown');
    assert.ok(el.plot.scrollTop > 0 && el.plot.scrollTop < 130);
    press('ArrowUp');
    assert.equal(el.plot.scrollTop, 0);
    for (let i = 0; i < 24 && el.plot.scrollTop < 1278; i++) press('ArrowDown');
    assert.equal(el.plot.scrollTop, 1278);
    focused(el.plot);
    press('ArrowDown');
    focused(el.actions.children[0]);
    press('ArrowDown');
    focused(el.seasons.children[0]);
});

test('Details shows the title before the poster and only paints a loaded backdrop', t => {
    const { page, el } = setup(t);
    page._item.cover = 'https://example.invalid/cover.jpg';
    page._populateInitial();
    const image = el.poster.children[0];
    assert.equal(el.title.textContent, page._item.name);
    assert.equal(image.decoding, 'async');
    assert.ok(!el.bg.style.backgroundImage);
    image.onload();
    assert.ok(el.bg.style.backgroundImage.includes(page._item.cover));
});

test('a failed poster load keeps the same fallback used for a missing cover', t => {
    const { page, el } = setup(t);
    page._item.cover = 'https://example.invalid/poster.jpg';
    page._populateInitial();
    const image = el.poster.children[0];
    assert.equal(typeof image.onerror, 'function');
    image.onerror();
    assert.equal(el.poster.children.length, 0);
});

test('movie Down also browses overflow and OK returns to the previous action', t => {
    const { page, el, press, focused } = setup(t);
    Object.assign(el.plot, { scrollHeight: 1408, clientHeight: 130 });
    press('ArrowRight', 'ArrowDown', 'ArrowDown');
    focused(el.plot);
    assert.ok(el.plot.scrollTop > 0);
    press('Enter');
    focused(page._favBtn);
});

test('long mixed-script titles can be read past the second line, short titles are skipped', t => {
    const { page, el, press, focused } = setup(t);
    press('ArrowUp');
    focused(el.back);
    el.title.textContent = 'عنوان · Title '.repeat(40) + 'الجزء الثاني';
    Object.assign(el.title, { scrollHeight: 208, clientHeight: 104 });
    press('ArrowDown');
    focused(el.title);
    press('ArrowDown', 'ArrowDown');
    assert.equal(el.title.scrollTop, 104);
    press('Enter');
    focused(page._playBtn);
});

test('Arabic Details mirrors season arrows and scrolls long provider titles with vertical arrows', t => {
    const { page, el, press, focused } = setup(t, { 1: episodes(3), 2: episodes(3) });
    globalThis.document.documentElement = { lang: 'ar' };
    page._renderSeasonTabs();
    el.title.scrollHeight = 960;
    el.title.clientHeight = 200;
    el.title.textContent = 'عنوان Series 2026';
    press('ArrowUp');
    focused(el.title);
    assert.equal(el.title.scrollTop, 0);
    press('ArrowDown');
    assert.ok(el.title.scrollTop > 0);
    assert.equal(el.title.textContent, 'عنوان Series 2026');
    press('Enter', 'ArrowDown', 'ArrowLeft');
    focused(el.seasons.children[1]);
    assert.equal(el.seasons.children[1].dataset.season, '2');
    assert.equal(el.seasons.children[1].textContent, 'الموسم ٢');
});

test('Continue and the episode row display provider sort when episode_num is absent', t => {
    const season = { 1: [{ id: '88', sort: 5 }] };
    const { page, el, press, requests } = setup(t, season, { season: 1, episodeIdx: 0 });
    globalThis.document.documentElement = { lang: 'ar' };
    page._renderSeriesDetails(page._info);
    assert.equal(el.episodes.children[0].children[0].textContent, '٥');
    assert.match(el.actions.innerHTML, /الحلقة ٥/);
    press('Enter');
    assert.deepEqual(requests.map(({ contentId, episodeIdx }) => [contentId, episodeIdx]), [['88', 0]]);
});

test('legacy Details loads a supported Wikimedia poster size and keeps the original item', t => {
    const { page, el } = setup(t);
    const cover = 'https://upload.wikimedia.org/wikipedia/commons/thumb/b/bc/Test.png/300px-Test.png';
    page._item.cover = cover;
    page._populateInitial();
    assert.equal(el.poster.children[0].src, cover.replace('300px-', '330px-'));
    assert.equal(page._item.cover, cover);
});
