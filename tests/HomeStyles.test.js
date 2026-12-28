import assert from 'node:assert/strict';
import test from 'node:test';
import HomePage from '../src/pages/home/home.js';
import WatchHistoryEntry from '../src/models/WatchHistoryEntry.js';
import WatchHistoryService from '../src/services/WatchHistoryService.js';
import Progress from '../src/services/PlaybackProgressService.js';
import Favourites from '../src/services/FavouritesService.js';
import Episodes from '../src/services/EpisodeNotificationsService.js';
import Live from '../src/api/LiveService.js';
import Movies from '../src/api/VodService.js';
import Series from '../src/api/SeriesService.js';
import ImageCache from '../src/utils/ImageCache.js';
import { fixture } from './helpers/SettingsDom.js';

const tick = () => new Promise(resolve => setImmediate(resolve));
const movie = id => new WatchHistoryEntry({
    id: 'movie:' + id, contentType: 'movie', contentId: String(id), name: 'Synthetic film ' + id,
});
const episode = id => ({ seriesId: String(id), seriesName: 'Series ' + id, season: 1, episodeNum: 2 });

async function mount(t, appStyle, { history = [movie(1), movie(2)], favourites = [], media, verifyMovies, ...options } = {}) {
    let page;
    const { app, doc, key, listeners } = fixture(t, { beforeCleanup: () => page?.destroy() });
    const events = [];
    for (const type of ['home:navigate', 'home:open', 'show:details']) {
        app.addEventListener(type, e => events.push(e.detail));
    }
    const recent = t.mock.method(WatchHistoryService, 'getRecent', n => history.slice(0, n));
    t.mock.method(Favourites, 'getAll', () => favourites);
    t.mock.method(Favourites, 'has', id => favourites.some(item => item.id === id));
    const toggle = t.mock.method(Favourites, 'toggle', () => true);
    t.mock.method(Progress, 'get', id => ({
        currentTime: id === 'movie:1' ? 2 : 30, percentage: id === 'movie:1' ? 2 : 30, duration: 100,
    }));
    t.mock.method(Episodes, 'isEnabled', () => true);
    t.mock.method(Episodes, 'getNewEpisodes', () => []);
    t.mock.method(ImageCache, 'load', () => {});
    const requests = [];
    for (const [service, method] of [[Movies, 'getStreams'], [Live, 'getStreams'], [Series, 'getSeries']]) {
        requests.push(t.mock.method(service, 'getCategories', async () => [{ category_id: 1 }, { category_id: 2 }]));
        requests.push(t.mock.method(service, method, async (_category, fresh) => {
            if (service !== Movies) return [];
            if (fresh && verifyMovies) return verifyMovies();
            return media ?? [1, 2, 3].map(stream_id => ({ stream_id, category_id: 1 }));
        }));
    }
    page = new HomePage({ appStyle, browse: {}, ...options });
    await page.mount(app, {});
    await tick();
    return { app, doc, key, page, events, listeners, recent, requests, toggle };
}

test('AS-A01 Sidebar prefers a resumable item, keeps favourite intent and mirrors the vertical rail', async t => {
    const { page, key, events, toggle, doc, requests } = await mount(t, 'sidebar');
    assert.ok(page._view?.rail);
    assert.equal(page._view.feature.title.textContent, 'Synthetic film 2');
    assert.equal(page._prevFocused.textContent, 'Continue');
    key('Enter', { repeat: true });
    key('Enter');
    assert.deepEqual(events, [{ itemId: 'movie:2' }]);
    key('ArrowRight');
    key('Enter');
    assert.equal(toggle.mock.calls[0].arguments[0].id, 'movie:2');
    key('ArrowLeft');
    doc.documentElement.lang = 'ar';
    key('ArrowRight');
    key('ArrowDown');
    assert.equal(page._prevFocused, page._els.cardLive);
    key('ArrowDown');
    key('Enter');
    assert.equal(events.at(-1).target, 'movies');
    key('ArrowLeft');
    assert.equal(page._prevFocused.textContent, 'Continue');
    assert.ok(requests.every(request => request.mock.callCount() === 1));
});

for (const style of ['cinematic', 'sidebar', 'quick-browse']) {
    test(style + ' counts distinct available series and keeps the badge on the existing control', async t => {
        const { page } = await mount(t, style);
        const target = page._view.tabEpisodes ?? page._els.newEpisodesSection.querySelector('.home-row__title');
        const badges = () => target.children.filter(child => child.className === 'home-episode-count');
        const originalFocus = page._prevFocused;
        page._applyEpisodeResults([
            episode(1), { ...episode(1), seriesId: 1, episodeNum: 3 }, episode(2),
            { seriesId: '3', familyProtected: true },
        ]);
        assert.equal(badges().length, 1);
        const badge = badges()[0];
        assert.equal(badge.textContent, '2');
        assert.equal(badge.tagName, 'SPAN');
        assert.equal(badge.getAttribute('aria-hidden'), 'true');
        assert.equal(target.getAttribute('aria-label'), 'New Episodes, 2 series');
        assert.equal(page._prevFocused, originalFocus);
        assert.ok(!page._rows.flat().includes(badge));
        if (page._view.tabEpisodes) {
            target.click();
            assert.equal(page._prevFocused, target);
            assert.equal(badge.textContent, '2');
        }
        page._applyEpisodeResults([episode(2)]);
        assert.equal(badges()[0], badge);
        assert.equal(badge.textContent, '1');
        page._applyEpisodeResults([{ seriesId: '3', familyProtected: true }]);
        assert.equal(badge.hidden, true);
        assert.equal(badge.textContent, '');
        assert.equal(target.getAttribute('aria-label'), 'New Episodes');
        page._applyEpisodeResults([episode(1)]);
        assert.equal(badge.hidden, false);
        page.onBackground();
        assert.equal(badge.hidden, true);
        assert.equal(badge.textContent, '');
    });
}

for (const style of ['cinematic', 'sidebar']) {
    test(style + ' keeps the New Episodes tab focused through a verified refresh and releases it on empty', async t => {
        const { page } = await mount(t, style);
        const tab = page._view.tabEpisodes;
        page._applyEpisodeResults([episode(1), episode(2)]);
        tab.click();
        const badge = tab.children.find(child => child.className === 'home-episode-count');
        let finish;
        Episodes.getNewEpisodes.mock.mockImplementation(() => [episode(2)]);
        t.mock.method(WatchHistoryService, 'getWatchedEpisodeId', () => null);
        t.mock.method(Series, 'getEpisodeAccess', () => new Promise(resolve => { finish = resolve; }));
        const refresh = page._renderNewEpisodes();
        assert.equal(tab.hidden, false);
        assert.equal(page._prevFocused, tab);
        assert.equal(badge.hidden, true);
        assert.equal(page._rows[3].length, 0);
        finish(new Map([['2', { name: 'Two' }]]));
        await refresh;
        assert.equal(page._prevFocused, tab);
        assert.equal(tab.getAttribute('aria-pressed'), 'true');
        assert.equal(badge.textContent, '1');

        const changed = page._renderNewEpisodes();
        page._els.tabFavourites.click();
        finish(new Map([['2', { name: 'Two' }]]));
        await changed;
        assert.equal(page._prevFocused, page._els.tabFavourites);
        assert.equal(tab.getAttribute('aria-pressed'), 'false');
        tab.click();
        const empty = page._renderNewEpisodes();
        finish(new Map());
        await empty;
        assert.equal(tab.hidden, true);
        assert.equal(badge.hidden, true);
        assert.equal(page._prevFocused, page._els.tabFavourites);
    });
}

test('Home uses verified episode results, watched state and preferred numerals for its series count', async t => {
    const { page, doc } = await mount(t, 'cinematic');
    doc.documentElement.lang = 'ar';
    doc.documentElement.setAttribute('data-locale-digits', 'arabic-indic');
    const target = page._view.tabEpisodes;
    const episodes = [1, 2, 3, 4, 5].map(id => ({ ...episode(id), episodeId: String(id * 10) }));
    Episodes.getNewEpisodes.mock.mockImplementation(() => episodes);
    const watched = new Set(['1']);
    t.mock.method(WatchHistoryService, 'getWatchedEpisodeId', id => watched.has(id) ? String(id * 10) : null);
    const access = t.mock.method(Series, 'getEpisodeAccess', async () =>
        new Map(episodes.slice(0, 4).map(item => [item.seriesId, { name: item.seriesName }])));
    await page._renderNewEpisodes();
    const badge = target.children.find(child => child.className === 'home-episode-count');
    assert.ok(badge);
    assert.equal(badge.textContent, '٣');
    assert.equal(target.getAttribute('aria-label'), 'الحلقات الجديدة، ٣ مسلسلات');
    assert.equal(access.mock.callCount(), 1);
    doc.documentElement.setAttribute('data-locale-digits', 'latin');
    watched.add('2');
    await page._renderNewEpisodes();
    assert.equal(badge.textContent, '2');
    Episodes.isEnabled.mock.mockImplementation(() => false);
    await page._renderNewEpisodes();
    assert.equal(badge.hidden, true);
    assert.equal(target.hidden, true);
    assert.equal(access.mock.callCount(), 2);
});

test('AS-B01 Cinematic joins header, feature, tabs and the currently visible episode row', async t => {
    const { page, key, events } = await mount(t, 'cinematic');
    assert.ok(page._view?.header);
    key('ArrowUp');
    key('ArrowRight');
    key('Enter');
    assert.deepEqual(events, [{ target: 'livetv' }]);
    page._applyEpisodeResults([episode(1), episode(2)]);
    page._view.tabEpisodes.click();
    assert.ok(page._els.recentList.classList.contains('home-row__list--hidden'));
    key('ArrowDown');
    key('ArrowRight');
    key('Enter');
    assert.deepEqual(events.at(-1), { type: 'series', notificationSeriesId: '2' });
    page._applyEpisodeResults([episode(2), episode(1)]);
    assert.equal(page._prevFocused.dataset.newSeriesId, '2');
    page._applyEpisodeResults([]);
    assert.equal(page._prevFocused, page._els.tabRecent);
    assert.equal(page._els.recentList.classList.contains('home-row__list--hidden'), false);
    page._els.btnSettings.click();
    assert.equal(events.at(-1).target, 'settings');
    page.restoreSettingsReturn(events.at(-1).homeReturn);
    assert.equal(page._prevFocused, page._els.btnSettings);
});

test('AS-C01 Quick Browse preserves direct cards, separate episodes and footer, with stable return IDs', async t => {
    const { page, app, events, key } = await mount(t, 'quick-browse');
    assert.equal(app.querySelector('.home-page').dataset.homeStyle, 'quick-browse');
    assert.ok(!page._view.feature);
    page._applyEpisodeResults([episode(4)]);
    key('ArrowRight');
    key('Enter');
    assert.equal(events[0].target, 'movies');
    key('ArrowDown');
    key('ArrowDown');
    key('ArrowRight');
    const state = page.getSettingsReturn({ focus: true });
    page.setRecentItems([movie(2).toRecentCard(), movie(1).toRecentCard()]);
    key('ArrowDown');
    assert.equal(page._prevFocused.dataset.newSeriesId, '4');
    key('ArrowDown');
    assert.equal(page._prevFocused, page._els.btnSettings);
    page.restoreSettingsReturn(state);
    assert.equal(page._prevFocused.dataset.itemId, 'movie:2');
    assert.equal(page._focusCol, 0);
});

test('AS-A01/B01 late, duplicate, provider-denied and family-protected records never supply a feature or favourite', async t => {
    let complete;
    const media = new Promise(resolve => { complete = resolve; });
    const access = { hasLocks: () => true, isLocked: target => target.id === '2' };
    const { page, key, toggle } = await mount(t, 'sidebar', {
        media, family: { access }, history: [1, 2, 3, 4].map(movie),
        browse: { 'browse.hiddenCategories.movies': '2' },
    });
    assert.ok(page._view?.feature);
    assert.ok(page._recentCards.every(card => card.dataset.familyProtected));
    complete([
        { stream_id: 1, category_id: 1 }, { stream_id: 1, category_id: 1, locked: true },
        { stream_id: 2, category_id: 1 }, { stream_id: 3, category_id: 2 },
        { stream_id: 4, category_id: 1, locked: true },
    ]);
    await tick();
    assert.ok(page._recentCards.every(card => card.dataset.familyProtected));
    assert.doesNotMatch(page._view.feature.title.textContent, /Synthetic/);
    key('Red');
    assert.equal(toggle.mock.callCount(), 0);
});

test('unverified Home cards show neutral status and only verified family locks get the lock label', async t => {
    let done;
    const media = new Promise(resolve => { done = resolve; });
    const access = { hasLocks: type => type === 'movie', isLocked: target => target.id === '2' };
    const { page } = await mount(t, 'cinematic', { media, family: { access } });
    const label = index => page._recentCards[index].children[1].textContent;
    assert.equal(label(0), 'Loading…');
    assert.equal(label(1), 'Loading…');
    assert.ok(page._recentCards.every(card => card.dataset.familyProtected));
    done([{ stream_id: 2, category_id: 1 }]);
    await tick();
    assert.equal(label(0), 'Unavailable');
    assert.equal(label(1), 'Protected item');
    assert.ok(page._recentCards.every(card => card.dataset.familyProtected));
});

for (const locale of ['en', 'ar']) {
    test('same-page foreground retry shows the current membership status in both saved rows (' + locale + ')', async t => {
        const checks = [];
        const verifyMovies = () => new Promise((resolve, reject) => checks.push({ resolve, reject }));
        const item = movie(1);
        const access = { hasLocks: type => type === 'movie', isLocked: () => false };
        const { page, doc } = await mount(t, 'cinematic', {
            verifyMovies, family: { access }, history: [item], favourites: [item.toRecentCard()],
        });
        doc.documentElement.lang = locale;
        const denied = () => Object.assign(new Error('Synthetic membership denial'), { statusCode: 403 });
        const labels = locale === 'ar' ? { pending: 'جارٍ التحميل…', unavailable: 'غير متاح' }
            : { pending: 'Loading…', unavailable: 'Unavailable' };
        const cards = () => [page._recentCards[0], page._favouriteCards[0]];
        const expectMasked = label => {
            for (const card of cards()) {
                assert.equal(card.dataset.familyProtected, 'true');
                assert.equal(card.children[1].textContent, label);
                assert.equal(card.children[0].children.length, 0);
            }
            assert.equal(page._featured, undefined);
        };

        checks[0].reject(denied());
        await tick();
        expectMasked(labels.unavailable);

        page.onForeground();
        expectMasked(labels.pending);
        page.onForeground();
        const streams = [{ stream_id: 1, category_id: 1 }];
        checks[1].resolve(streams);
        await tick();
        expectMasked(labels.pending);
        checks[2].reject(denied());
        await tick();
        expectMasked(labels.unavailable);

        page.onForeground();
        expectMasked(labels.pending);
        checks[3].resolve(streams);
        await tick();
        assert.ok(cards().every(card => !card.dataset.familyProtected));
        assert.equal(page._view.feature.title.textContent, item.name);
    });
}

test('refresh removes revoked and failed Home cards from both rows without moving focus', async t => {
    const { page, requests } = await mount(t, 'sidebar', { favourites: [movie(2).toRecentCard()] });
    page._setFocus(2, 1);
    page._artwork.set('movie:2', 'old-art');
    requests[1].mock.mockImplementation(async () => [{ stream_id: 1, category_id: 1 }]);
    page._loadCounts();
    await tick();
    for (const card of [page._recentCards[1], page._favouriteCards[0]]) {
        assert.equal(card.dataset.familyProtected, 'true');
        assert.equal(card.children[1].textContent, 'Unavailable');
    }
    assert.equal(page._artwork.has('movie:2'), false);
    assert.equal(page._prevFocused, page._recentCards[1]);
    assert.equal(page._recentCards[0].dataset.familyProtected, undefined);
    requests[1].mock.mockImplementation(async () => { throw new Error('offline'); });
    page._loadCounts();
    await tick();
    assert.equal(page._recentCards[0].children[1].textContent, 'Unavailable');
    assert.equal(page._featured, undefined);
    requests[1].mock.mockImplementation(async () => [{ stream_id: 2, category_id: 1 }]);
    page._loadCounts();
    await tick();
    assert.equal(page._recentCards[1].dataset.familyProtected, undefined);
    assert.equal(page._prevFocused, page._recentCards[1]);
});

test('AS-B01 hidden recent content is never read and background clears feature and pending image', async t => {
    const { page, recent, listeners } = await mount(t, 'cinematic', {
        browse: { 'home.recentCount': 0 },
        favourites: [movie(2).toRecentCard()],
        media: [{ stream_id: 2, category_id: 1, backdrop_path: ['https://example.invalid/fixture'] }],
    });
    assert.equal(recent.mock.callCount(), 0);
    const feature = page._view?.feature;
    assert.equal(feature?.title.textContent, 'Synthetic film 2');
    page.onBackground();
    assert.equal(feature.title.textContent, '');
    assert.equal(feature.root.hidden, true);
    page.destroy();
    await new Promise(resolve => setTimeout(resolve, 200));
    assert.equal(ImageCache.load.mock.callCount(), 0);
    assert.equal(listeners.get('fav:changed').size, 0);
});

test('AS-A01/B01/C01 memory-only episode return waits for the feed and yields to new remote input', async t => {
    const { page, key } = await mount(t, 'cinematic');
    page._applyEpisodeResults([episode(1), episode(2)]);
    assert.ok(page._view?.tabEpisodes);
    page._view.tabEpisodes.click();
    key('ArrowDown');
    key('ArrowRight');
    const state = page.getSettingsReturn({ focus: true });
    page._applyEpisodeResults([]);
    page.restoreSettingsReturn(state);
    page._applyEpisodeResults([episode(2), episode(1)]);
    assert.equal(page._prevFocused.dataset.newSeriesId, '2');
    page._applyEpisodeResults([]);
    page.restoreSettingsReturn(state);
    key('ArrowUp');
    const current = page._prevFocused;
    page._applyEpisodeResults([episode(2)]);
    assert.equal(page._prevFocused, current);
});

test('AS-B01 playlist Home exposes only Home, Live and Settings in the header', async t => {
    const playlist = {
        getCategories: async () => [], getStreams: async () => [], history: () => [], favourites: () => [],
    };
    const { page, requests, events } = await mount(t, 'cinematic', { playlist });
    assert.deepEqual(page._view?.header.buttons.map(button => button.dataset.page), ['home', 'livetv', 'settings']);
    assert.ok(requests.every(request => request.mock.callCount() === 0));
    page._view.header.buttons[1].click();
    assert.deepEqual(events, [{ target: 'livetv' }]);
});

test('Legacy Home retains the original entry action without a style', async t => {
    const { page, key, events } = await mount(t, undefined);
    assert.equal(page._view, undefined);
    key('Enter');
    assert.deepEqual(events, [{ target: 'livetv' }]);
});

for (const style of ['sidebar', 'quick-browse']) {
    test('AS-X12 ' + style + ' pointer departure anchors the actual section', async t => {
        const { page, events } = await mount(t, style);
        page._els.cardMovies.click();
        assert.equal(events.at(-1).target, 'movies');
        const saved = page.getSettingsReturn({ focus: true });
        assert.equal(saved.anchor.page, 'movies');
        page._els.cardLive.click();
        page.restoreSettingsReturn(saved);
        assert.equal(page._prevFocused, page._els.cardMovies);
    });
}

test('Home honors start-over when prioritizing and labeling the feature', async t => {
    const { page } = await mount(t, 'cinematic', { browse: { 'player.resume': 'start-over' } });
    assert.equal(page._view.feature.title.textContent, 'Synthetic film 1');
    assert.equal(page._prevFocused.textContent, 'Play');
});

test('episode refresh brings focus back to the same verified series after reordering', async t => {
    const { page, key } = await mount(t, 'cinematic');
    page._applyEpisodeResults([episode(1), episode(2)]);
    page._view.tabEpisodes.click();
    key('ArrowDown');
    key('ArrowRight');
    Episodes.getNewEpisodes.mock.mockImplementation(() => [episode(2), episode(1)]);
    t.mock.method(Series, 'getEpisodeAccess', async () => new Map([['2', { name: 'Two' }], ['1', { name: 'One' }]]));
    t.mock.method(WatchHistoryService, 'getWatchedEpisodeId', () => null);
    await page._renderNewEpisodes();
    assert.equal(page._prevFocused.dataset.newSeriesId, '2');
});

test('Cinematic Down and Up return to the same header choice including Settings', async t => {
    const { page, key } = await mount(t, 'cinematic');
    for (const button of [...page._rows[0], ...page._rows[4]]) {
        page._setFocus(page._rows[0].includes(button) ? 0 : 4,
            page._rows[0].includes(button) ? page._rows[0].indexOf(button) : page._rows[4].indexOf(button));
        key('ArrowDown');
        key('ArrowUp');
        assert.equal(page._prevFocused, button);
    }
});

test('Cinematic pointer rotation keeps remote OK on the same control', async t => {
    const { page, events, key } = await mount(t, 'cinematic');
    const next = page._rows[5].at(-1);
    next.click();
    const afterClick = page._featured.id;
    assert.equal(page._prevFocused, next);
    key('Enter');
    assert.notEqual(page._featured.id, afterClick);
    assert.deepEqual(events, []);
});

test('Cinematic empty Home anchors a pointer-opened Live shortcut', async t => {
    const { page } = await mount(t, 'cinematic', { history: [] });
    page._setFocus(0, 2);
    page._rows[5][0].click();
    assert.equal(page._focusRow, 5);
});
