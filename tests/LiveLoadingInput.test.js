import test from 'node:test';
import assert from 'node:assert/strict';
import LiveTVPage from '../src/pages/livetv/LiveTVPage.js';
import { fixture } from './helpers/SettingsDom.js';

function liveFixture(t) {
    const page = new LiveTVPage();
    const { app, doc, key } = fixture(t, { beforeCleanup: () => page.destroy() });
    const select = app.querySelector;
    app.querySelector = selector => {
        const node = select.call(app, selector);
        node.prepend = (...children) => node.append(...children);
        return node;
    };
    page._appStyle = 'cinematic';
    t.mock.method(page, '_setupImgObserver', () => {});
    t.mock.method(page, '_renderCh', () => {});
    const load = t.mock.method(page, '_loadData');
    return { page, app, doc, key, load };
}

const searchCases = [
    { label: 'initial preferred category', field: 'chSearch', query: 'New' },
    { label: 'restored edited channel search', restored: true, field: 'chSearch', query: 'New' },
    { label: 'restored cleared channel search', restored: true, field: 'chSearch', query: '' },
    { label: 'restored edited category search', restored: true, field: 'catSearch', query: 'Alternative' },
    { label: 'restored cleared category search', restored: true, field: 'catSearch', query: '' },
    { label: 'restored untouched searches', restored: true },
];

for (const { label, restored, field, query } of searchCases) {
    test(label + ' uses the current search when delayed Live data arrives', async t => {
        const { page, app, doc, key, load } = liveFixture(t);
        page._browse = {
            values: { 'browse.startCategory.live': 'last', 'browse.lastCategory.live': '4' },
        };
        let deliver;
        const pending = new Promise(resolve => { deliver = resolve; });
        const selected = { stream_id: 1, category_id: 4, name: 'New channels' };
        const previous = { stream_id: 2, category_id: 4, name: 'Old channels' };
        page._xtreamLive = {
            getCategories: async () => [
                { category_id: 4, category_name: 'Synthetic category' },
                { category_id: 5, category_name: 'Alternative category' },
            ],
            getStreams: () => pending,
        };
        t.mock.method(page._player, 'mount', async () => {});
        const saved = restored ? { activeCat: '4', region: 11, catQ: 'Synthetic', chQ: 'Old' } : undefined;
        await page.mount(app, saved);
        const input = field && page._el[field];
        if (field === 'chSearch') {
            key('ArrowDown');
            key('ArrowDown');
            key('Enter');
        } else if (input) input.focus();
        if (input) {
            assert.equal(doc.activeElement, input);
            if (query === '') {
                input.value = 'Temporary edit';
                input.dispatchEvent({ type: 'input' });
            }
            input.value = query;
            input.dispatchEvent({ type: 'input' });
        }

        deliver([selected, previous]);
        assert.ok(await load.mock.calls[0].result);
        const expectedCategoryQuery = field === 'catSearch' ? query : saved?.catQ ?? '';
        const expectedChannelQuery = field === 'chSearch' ? query : saved?.chQ ?? '';
        assert.equal(page._activeCat, '4');
        assert.deepEqual([page._el.catSearch.value, page._el.chSearch.value], [expectedCategoryQuery, expectedChannelQuery]);
        assert.deepEqual(page._visCatEls.filter(row => ['4', '5'].includes(row.dataset.cid)).map(row => row.dataset.cid),
            expectedCategoryQuery === 'Alternative' ? ['5'] : expectedCategoryQuery ? ['4'] : ['4', '5']);
        assert.deepEqual(page._viewStreams.map(row => row.name),
            expectedChannelQuery ? [expectedChannelQuery + ' channels'] : ['New channels', 'Old channels']);
        if (input) assert.equal(doc.activeElement, input);
        assert.equal(page._region, field === 'chSearch' ? 3 : field === 'catSearch' ? 1 : 11);
        assert.equal(page._playingId, null);
    });
}

test('header focus set while mounting the player survives catalogue arrival', async t => {
    const { page, app, doc, load } = liveFixture(t);
    let playerReady;
    const playerPending = new Promise(resolve => { playerReady = resolve; });
    let deliver;
    const streamsPending = new Promise(resolve => { deliver = resolve; });
    page._xtreamLive = { getCategories: async () => [], getStreams: () => streamsPending };
    let playerMountStarted;
    const enteringPlayerMount = new Promise(resolve => { playerMountStarted = resolve; });
    t.mock.method(page._player, 'mount', () => {
        playerMountStarted();
        return playerPending;
    });
    const mount = page.mount(app);
    await enteringPlayerMount;
    const movies = page._nav.find(button => button.dataset.page === 'movies');
    movies.focus();
    assert.equal(page._prev, movies);
    assert.equal(doc.activeElement, movies);
    playerReady();
    await mount;
    deliver([{ stream_id: 1, category_id: 4, name: 'Synthetic channel' }]);
    assert.ok(await load.mock.calls[0].result);
    assert.deepEqual({
        region: page._region,
        ringPage: page._prev?.dataset.page ?? null,
        domPage: doc.activeElement?.dataset.page ?? null,
    }, { region: 12, ringPage: 'movies', domPage: 'movies' });
});
