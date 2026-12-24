import assert from 'node:assert/strict';
import test from 'node:test';
import client from '../src/api/XtreamClient.js';
import LiveService from '../src/api/LiveService.js';
import VodService from '../src/api/VodService.js';
import SeriesService from '../src/api/SeriesService.js';
import HomePage from '../src/pages/home/home.js';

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
