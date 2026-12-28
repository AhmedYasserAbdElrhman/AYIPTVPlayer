import assert from 'node:assert/strict';
import test from 'node:test';
import client from '../src/api/XtreamClient.js';
import LiveService from '../src/api/LiveService.js';
import VodService from '../src/api/VodService.js';
import SeriesService from '../src/api/SeriesService.js';
import HomePage from '../src/pages/home/home.js';
import RecentCard from '../src/components/RecentCard/RecentCard.js';
import { AccountScope, configureAccountScope } from '../src/services/AccountScope.js';
import { accountDataKey } from '../src/services/AccountMigration.js';

const catalogues = [
    [LiveService, 'getStreams', 'liveCount', '1 channel'],
    [VodService, 'getStreams', 'moviesCount', '1 movie'],
    [SeriesService, 'getSeries', 'seriesCount', '1 series'],
];

function home() {
    const page = new HomePage();
    for (const [, , key] of catalogues) page._els[key] = {};
    return page;
}

function mockCatalogues(t) {
    const clear = () => catalogues.forEach(([service]) => service.clearCache());
    clear();
    t.after(clear);
    return t.mock.method(client, 'execute', async () => [{ stream_id: 1, series_id: 1, category_id: 1 }]);
}

test('first Home warms each full catalogue and category list for the first visit', async t => {
    const execute = mockCatalogues(t);
    const page = home();
    page._loadCounts();
    const visits = catalogues.flatMap(([service, list]) => [service.getCategories(), service[list]()]);
    await Promise.all(visits);
    assert.equal(execute.mock.callCount(), 6);
    const actions = execute.mock.calls.map(call => call.arguments[1].requestId);
    assert.equal(new Set(actions).size, 6);
    for (const [, , key, label] of catalogues) assert.equal(page._els[key].textContent, label);
});

test('returning Home uses cached counts and lists after the normal TTL expires', async t => {
    const execute = mockCatalogues(t);
    let now = 1_000_000;
    t.mock.method(Date, 'now', () => now);
    home()._loadCounts();
    await new Promise(resolve => setImmediate(resolve));
    const initialCalls = execute.mock.callCount();
    assert.equal(initialCalls, 6);
    now += 6 * 60 * 1000;
    const returning = home();
    returning._loadCounts();
    for (const [, , key, label] of catalogues) assert.equal(returning._els[key].textContent, label);
    await Promise.all(catalogues.flatMap(([service, list]) => [service.getCategories(), service[list]()]));
    assert.equal(execute.mock.callCount(), initialCalls);

    LiveService.clearCache();
    await LiveService.getStreams();
    assert.equal(execute.mock.callCount(), initialCalls + 1);
});

test('the Home warm-up requests categories even before the first catalogue visit', async t => {
    const execute = mockCatalogues(t);
    home()._loadCounts();
    await new Promise(resolve => setImmediate(resolve));
    const requests = execute.mock.calls.map(call => call.arguments[1].requestId);
    assert.deepEqual(requests.filter(id => id.endsWith('_categories')).sort(),
        ['live_categories', 'series_categories', 'vod_categories']);
});

test('Home catalogue counts exclude account-hidden groups without mutating provider lists', async t => {
    const execute = mockCatalogues(t);
    execute.mock.mockImplementation(async (_url, { requestId }) => requestId.endsWith('_categories')
        ? [{ category_id: '2' }, { category_id: '3' }]
        : ['2', '3', '2'].map((category_id, index) =>
            ({ category_id, stream_id: index + 1, series_id: index + 1 })));
    const page = new HomePage({ browse: { 'browse.hiddenCategories.movies': '2' } });
    for (const [, , key] of catalogues) page._els[key] = {};
    page._loadCounts();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(page._els.moviesCount.textContent, '1 movie');
    assert.equal(page._els.seriesCount.textContent, '3 series');
    assert.equal((await VodService.getStreams()).length, 3);
    assert.equal(execute.mock.callCount(), 6);
});

function scopedArtwork(t, artwork = 'normal', setup) {
    const execute = mockCatalogues(t);
    execute.mock.mockImplementation(async (_endpoint, { requestId }) => {
        if (requestId.endsWith('_categories')) return [{ category_id: 1 }, { category_id: 2 }];
        if (requestId === 'series_all') return [{ series_id: '7', category_id: 1, cover: 'https://art.invalid/series' }];
        if (requestId === 'live_streams_all') return [{ stream_id: 7, category_id: 1, stream_icon: 'https://art.invalid/live' }];
        return [7, 8, 9, 10].map(stream_id => ({ stream_id, category_id: stream_id === 8 ? 2 : 1,
            locked: stream_id === 9, stream_icon: 'https://art.invalid/movie-' + stream_id }));
    });
    const owner = { ownerId: 'owner_home_fixture', sourceId: 'source_home_fixture' };
    const favourites = ['series:7', 'movie:7', 'live:7', 'movie:8', 'movie:9', 'movie:10'].map(id =>
        ({ id, type: id.split(':')[0], name: 'Example' }));
    const history = [{ contentId: '7', contentType: 'movie', name: 'Example',
        reference: { ...owner, type: 'movie', mediaId: '7', extension: 'mp4' } }];
    const raw = JSON.stringify({ ...owner, version: 1, revision: 1, collections: { favourites, history } });
    const storage = { getItem: key => key === accountDataKey(owner.ownerId) ? raw : null, setItem: t.mock.fn() };
    const scope = new AccountScope({ storage });
    scope.bind(owner, () => true);
    configureAccountScope(scope);
    t.after(() => configureAccountScope(null));
    const page = new HomePage({ browse: { 'browse.artwork': artwork, 'browse.hiddenCategories.movies': '2' },
        family: { access: { hasLocks: () => false, isLocked: target => target.id === '10' } } });
    for (const [, , key] of catalogues) page._els[key] = {};
    for (const key of ['tabRecent', 'recentList', 'favouritesList', 'recentEmpty', 'favouritesEmpty']) {
        page._els[key] = { style: {}, appendChild() {} };
    }
    const create = t.mock.method(RecentCard, 'create', item => ({
        dataset: { itemId: item.id, ...(item.familyProtected && { familyProtected: 'true' }) }, remove() {},
    }));
    const patch = t.mock.method(RecentCard, 'setThumbnail', () => {});
    setup?.(page);
    page._buildFocusGrid();
    page._loadRecentItems();
    page._loadCounts();
    return { page, create, patch, execute, storage, scope };
}

test('Home displays retained previews in both rows before catalogue completion', async t => {
    const preview = 'data:image/jpeg;base64,/9j/AA==';
    const { create, patch, execute } = scopedArtwork(t, 'normal', page => {
        page._previewCache = {
            get: id => ['movie:7', 'movie:8', 'movie:10'].includes(id) ? { preview, category: id === 'movie:8' ? '2' : '1' } : null,
            prune() {},
        };
    });
    const cards = create.mock.calls.map(call => call.arguments[0]);
    assert.equal(cards.filter(item => item.id === 'movie:7' && item.thumbnail === preview).length, 2);
    assert.equal(cards.find(item => item.id === 'movie:8').thumbnail, undefined);
    assert.equal(cards.find(item => item.id === 'movie:10').familyProtected, true);
    assert.equal(patch.mock.callCount(), 0);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(execute.mock.callCount(), 6);
    assert.equal(patch.mock.calls.filter(call => call.arguments[1] === 'https://art.invalid/movie-7' &&
        call.arguments[2].replace).length, 2);
});

test('Home reuses scoped count requests to patch missing Favorites and Last Watched artwork in place', async t => {
    const { page, patch, create, execute, storage } = scopedArtwork(t);
    const [series, movie, live] = page._favouriteCards;
    const [recent] = page._recentCards;
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(execute.mock.callCount(), 6);
    assert.equal(patch.mock.callCount(), 4);
    const calls = new Map(patch.mock.calls.map(({ arguments: [card, url, options] }) => [card, { url, options }]));
    assert.equal(calls.get(series).url, 'https://art.invalid/series');
    assert.equal(calls.get(movie).url, 'https://art.invalid/movie-7');
    assert.equal(calls.get(live).url, 'https://art.invalid/live');
    assert.equal(calls.get(recent).url, 'https://art.invalid/movie-7');
    assert.equal(calls.get(recent).options.resizeThumbnail, true);
    assert.equal(create.mock.callCount(), 7);
    assert.equal(page._favouriteCards[5].dataset.familyProtected, 'true');
    assert.equal(storage.setItem.mock.callCount(), 0);
});

test('rebuilt Home cards reuse resolved artwork without storing URLs or fetching again', async t => {
    const { page, create, storage, execute } = scopedArtwork(t);
    await new Promise(resolve => setImmediate(resolve));
    create.mock.resetCalls();
    page.refreshRecentItems();
    const items = create.mock.calls.map(call => call.arguments[0]);
    assert.equal(items.find(item => item.id === 'series:7').thumbnail, 'https://art.invalid/series');
    assert.equal(items.filter(item => item.thumbnail === 'https://art.invalid/movie-7').length, 2);
    assert.ok(items.filter(item => ['movie:8', 'movie:9', 'movie:10'].includes(item.id)).every(item => !item.thumbnail));
    assert.equal(execute.mock.callCount(), 6);
    assert.equal(storage.setItem.mock.callCount(), 0);
});

test('Home excludes disabled artwork and ignores stale catalogue deliveries', async t => {
    for (const mode of ['logos', 'none', 'account changed', 'page closed']) {
        await t.test(mode, async sub => {
            const { page, scope, patch } = scopedArtwork(sub, ['logos', 'none'].includes(mode) ? mode : 'normal');
            if (mode === 'account changed') scope.dispose();
            if (mode === 'page closed') page._els = {};
            await new Promise(resolve => setImmediate(resolve));
            assert.deepEqual(patch.mock.calls.map(call => call.arguments[1]),
                mode === 'logos' ? ['https://art.invalid/live'] : []);
        });
    }
});

test('Home uses only fresh family membership to restore artwork when locks are active', async t => {
    const { page, create, patch } = scopedArtwork(t);
    page._family.hasLocks = type => type === 'movie';
    page._checkFamilyCategories();
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(!patch.mock.calls.some(({ arguments: [card] }) => card.dataset.itemId.startsWith('movie:')));
    create.mock.resetCalls();
    page.refreshRecentItems();
    const items = create.mock.calls.map(call => call.arguments[0]);
    assert.equal(items.filter(item => item.thumbnail === 'https://art.invalid/movie-7').length, 2);
    assert.ok(items.filter(item => ['movie:8', 'movie:9', 'movie:10'].includes(item.id)).every(item => !item.thumbnail));
    assert.equal(items.find(item => item.id === 'movie:10').familyProtected, true);
});
