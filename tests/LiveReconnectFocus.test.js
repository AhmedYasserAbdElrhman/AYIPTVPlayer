import test from 'node:test';
import assert from 'node:assert/strict';
import LiveTVPage from '../src/pages/livetv/LiveTVPage.js';
import { fixture } from './helpers/SettingsDom.js';

function reconnectFixture(t) {
    const session = {};
    const reader = { getSnapshot: () => ({ ready: true, effective: { 'live.onReturn': 'wait' } }) };
    const page = new LiveTVPage(undefined, reader, () => session);
    const { app, doc } = fixture(t, { beforeCleanup: () => page.destroy() });
    const select = app.querySelector;
    app.querySelector = selector => {
        const node = select.call(app, selector);
        node.prepend = (...children) => node.append(...children);
        return node;
    };
    page._appStyle = 'cinematic';
    t.mock.method(page._player, 'mount', async () => {});
    t.mock.method(page, '_setupImgObserver', () => {});
    t.mock.method(page, '_renderCh', () => {});
    const play = t.mock.method(page, '_play');
    return { page, app, doc, play };
}

function assertReconnect(page, doc, keepMovies) {
    const target = page._el.outputAuto;
    assert.equal(target.hidden, false);
    assert.equal(target.textContent, 'Reconnect');
    assert.equal(page._autoCandidate.resume, true);
    const movies = page._nav.find(button => button.dataset.page === 'movies');
    assert.equal(page._region, keepMovies ? 12 : 7);
    assert.equal(page._prev, keepMovies ? movies : target);
    if (keepMovies) assert.equal(doc.activeElement, movies);
}

const channel = { stream_id: 1, category_id: 4, name: 'Synthetic channel' };

for (const keepMovies of [true, false]) {
    test('delayed Live reconnect ' + (keepMovies ? 'honors newer header focus' : 'receives initial focus'), async t => {
        const { page, app, doc, play } = reconnectFixture(t);
        let deliver;
        const pending = new Promise(resolve => { deliver = resolve; });
        page._xtreamLive = { getCategories: async () => [], getPlaybackStreams: () => pending };
        const load = t.mock.method(page, '_loadData');
        await page.mount(app, { playingId: 1, region: 4 });
        if (keepMovies) page._nav.find(button => button.dataset.page === 'movies').focus();
        deliver([channel]);
        assert.ok(await load.mock.calls[0].result);
        assert.equal(play.mock.callCount(), 0);
        assertReconnect(page, doc, keepMovies);
    });

    test('retryable Live reconnect ' + (keepMovies ? 'honors newer header focus' : 'regains focus'), async t => {
        const { page, app, doc, play } = reconnectFixture(t);
        let deliver;
        const pending = new Promise(resolve => { deliver = resolve; });
        page._xtreamLive = {
            getCategories: async () => [],
            getPlaybackStreams: async () => [channel],
            getRecoveryChannel: () => pending,
        };
        const load = t.mock.method(page, '_loadData');
        await page.mount(app, { playingId: 1, region: 4 });
        assert.ok(await load.mock.calls[0].result);
        assertReconnect(page, doc, false);
        const tuning = page._useAutoOnce();
        if (keepMovies) page._nav.find(button => button.dataset.page === 'movies').focus();
        deliver({ reason: 'catalogue-unavailable', retryable: true });
        await tuning;
        assert.equal(play.mock.callCount(), 0);
        assert.equal(page._returnTune.stream.stream_id, 1);
        assertReconnect(page, doc, keepMovies);
    });
}

test('delayed playlist reconnect honors newer header focus', async t => {
    const { page, app, doc, play } = reconnectFixture(t);
    let deliver;
    const pending = new Promise(resolve => { deliver = resolve; });
    page._playlist = {
        current: () => true, getCategories: async () => [], getStreams: () => pending,
        history: () => [], favourites: () => [],
    };
    const load = t.mock.method(page, '_loadData');
    const mounting = page.mount(app, null, null, undefined, undefined, { id: 1, automatic: true });
    while (!load.mock.callCount()) await new Promise(resolve => setImmediate(resolve));
    const home = page._nav.find(button => button.dataset.page === 'home');
    home.focus();
    deliver([channel]);
    await mounting;
    assert.equal(play.mock.callCount(), 0);
    assert.equal(page._el.outputAuto.hidden, false);
    assert.equal(page._prev, home);
    assert.equal(doc.activeElement, home);
});
