import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { fixture } from './helpers/SettingsDom.js';
import { createSettingsBridge } from '../src/integrations/settings/SettingsBridge.js';
import { SCREEN_STYLE_IDS } from '../src/settings/index.js';
import { appStyleCapability, screenStyleCapability } from '../src/integrations/settings/AppearanceAdapter.js';
import { configureAccountScope } from '../src/services/AccountScope.js';
import { browseCapabilities } from '../src/services/BrowsePolicy.js';
import { EVENTS, PAGES } from '../src/config/AppConstants.js';
import XtreamClient from '../src/api/XtreamClient.js';
import PlayerPage from '../src/pages/player/PlayerPage.js';
import MediaDetailsPage from '../src/pages/details/MediaDetailsPage.js';
import HomePage from '../src/pages/home/home.js';
import MoviesPage from '../src/pages/movies/MoviesPage.js';
import SeriesPage from '../src/pages/series/SeriesPage.js';
import LiveTVPage from '../src/pages/livetv/LiveTVPage.js';
import auth from '../src/api/XtreamAuth.js';
import navigation from '../src/utils/WebOSBackHandler.js';

register(new URL('./helpers/AppAssetsLoader.js', import.meta.url));
const { App, createApp } = await import('../src/main.js');
const id = 'appearance.appStyle';

async function setup(t, capabilities = appStyleCapability, apply) {
    const f = fixture(t);
    const data = new Map();
    let denyWrite = false;
    let writes = 0;
    const storage = {
        getItem: key => data.get(key) ?? null,
        setItem(key, value) {
            if (denyWrite) throw new Error('quota');
            writes++;
            data.set(key, value);
        },
    };
    async function bind(generation, activeCapabilities = capabilities) {
        const bridge = createSettingsBridge({
            session: { ownerId: 'A', styleId: 'a', generation }, isCurrent: () => true, storage, apply,
            capabilities: { ...activeCapabilities, 'live.openMode': true },
        });
        await bridge.initialize();
        configureAccountScope({ bridge, capture: () => ({}), isCurrent: () => true, dispose: bridge.dispose });
        return bridge;
    }
    const bridge = await bind(1);
    t.after(() => configureAccountScope(null));
    t.mock.method(auth, 'captureSessionGuard', () => () => true);
    t.mock.method(auth, 'isAuthenticated', () => true);
    for (const Page of [HomePage, MoviesPage, SeriesPage, LiveTVPage, MediaDetailsPage]) {
        t.mock.method(Page.prototype, 'mount', async () => {});
        t.mock.method(Page.prototype, 'destroy', () => {});
    }
    t.mock.method(HomePage.prototype, 'offerProgressRecovery', () => {});
    const app = new App();
    app._container = f.app;
    const save = value => bridge.writer.commit({ scope: 'appearance',
        expectedRevision: bridge.reader.getSnapshot().revisions.appearance, values: { [id]: value } });
    return { app, bridge, f, save, bind, writes: () => writes, denyWrites: () => { denyWrite = true; } };
}

test('each layout transition activates the same style at the next eligible mount only', async t => {
    const { app, bridge, save } = await setup(t);
    await bridge.writer.commit({ scope: 'account', expectedRevision: 0, values: { 'live.openMode': 'fullscreen' } });
    await app._showHome({}, true);
    assert.equal(app._currentPage._appStyle, 'sidebar');
    for (const value of ['cinematic', 'quick-browse', 'sidebar', 'quick-browse', 'cinematic', 'sidebar']) {
        assert.ok((await save(value)).ok);
        assert.notEqual(app._currentPage._appStyle, value);
        for (const enter of [() => app._showLiveTV(true), () => app._showSeries(true),
            () => app._showMovies(true), () => app._showHome({}, true)]) {
            await enter();
            assert.equal(app._currentPage._appStyle, value);
        }
        assert.equal(bridge.reader.getSnapshot().effective['live.openMode'], 'mini');
    }
});

test('Cinematic replaces sibling sections, returns Home in one step and never navigates from active video to Full Settings', async t => {
    const { app, f, save } = await setup(t);
    await save('cinematic');
    app._bindGlobalEvents();
    navigation.pushPageState(PAGES.HOME);
    await app._showMovies();
    const go = target => f.app.dispatchEvent(new CustomEvent(EVENTS.HOME_NAVIGATE, { detail: { target } }));
    go(PAGES.SERIES);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(f.stack.map(s => s.page), [PAGES.HOME, PAGES.SERIES]);
    go(PAGES.LIVETV);
    const live = app._currentPage;
    t.mock.method(live._player, 'isActive', () => true);
    go(PAGES.SETTINGS);
    assert.equal(app._currentPage, live);
    go(PAGES.HOME);
    assert.equal(f.requests(), 1);
});

test('damaged scoped records fall back to Sidebar while disabled and legacy builds keep existing layouts', async t => {
    const { app } = await setup(t);
    for (const capabilities of [screenStyleCapability, appStyleCapability, {}]) {
        for (const raw of ['{', '{"version":2}']) {
            const bridge = createSettingsBridge({
                session: { ownerId: 'A', styleId: 'a', generation: 1 }, isCurrent: () => true,
                storage: { getItem: () => raw, setItem: () => assert.fail('unexpected write') }, capabilities,
            });
            await bridge.initialize();
            configureAccountScope({ bridge, capture: () => ({}), isCurrent: () => true, dispose: bridge.dispose });
            await app._showHome({}, true);
            assert.equal(app._currentPage._appStyle, Object.keys(capabilities).length ? 'sidebar' : undefined);
            await app._showDetails({ type: 'movie', item: { id: '7' } }, true);
            assert.equal(app._currentPage._appStyle, Object.keys(capabilities).length ? 'sidebar' : undefined);
        }
    }
    configureAccountScope(null);
    await app._showHome({}, true);
    assert.equal(app._currentPage._appStyle, undefined);
    await app._showDetails({ type: 'series', item: { id: '8' } }, true);
    assert.equal(app._currentPage._appStyle, undefined);
});

test('Details mounts the selected style and text metrics without applying pending playback defaults', async t => {
    const { app, bridge, save } = await setup(t);
    const metrics = { scale: 1.3 };
    app._appearance = { metrics: () => metrics };
    await bridge.writer.commit({ scope: 'account', expectedRevision: 0, values: { 'live.openMode': 'fullscreen' } });
    await app._showDetails({ type: 'movie', item: { id: '7' } }, true);
    assert.equal(app._currentPage._appStyle, 'sidebar');
    for (const style of ['cinematic', 'quick-browse', 'sidebar', 'quick-browse', 'cinematic', 'sidebar']) {
        assert.ok((await save(style)).ok);
        assert.notEqual(app._currentPage._appStyle, style);
        for (const type of ['movie', 'series']) {
            await app._showDetails({ type, item: { id: '7' } }, true);
            assert.equal(app._currentPage._appStyle, style);
            assert.equal(app._currentPage._metrics, metrics);
            assert.equal(bridge.reader.getSnapshot().effective['live.openMode'], 'mini');
        }
    }
});

test('scoped composition enables App Style and playlist sources by default', t => {
    fixture(t);
    const values = new Map();
    const original = globalThis.localStorage;
    globalThis.localStorage = { getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) };
    t.after(() => { globalThis.localStorage = original; });
    const app = createApp(null);
    assert.ok(app._scope);
    assert.equal(app._scope.settingsOptions.capabilities[id], true);
    for (const screenId of Object.values(SCREEN_STYLE_IDS)) {
        assert.equal(app._scope.settingsOptions.capabilities[screenId], true, screenId);
    }
    assert.equal(typeof app._scope.playlists.hydrate, 'function');
    assert.equal(typeof app._scope.playlists.management.list, 'function');
});

test('a styled Home departure captures one account-local focus anchor without modifying History', async t => {
    const { app, f } = await setup(t);
    app._bindGlobalEvents();
    navigation.pushPageState(PAGES.HOME);
    await app._showHome({}, true);
    const anchor = { row: 0, page: 'movies', col: 2 };
    const capture = t.mock.method(app._currentPage, 'getSettingsReturn', ({ focus }) => {
        assert.equal(focus, true);
        return { anchor };
    });
    f.app.dispatchEvent(new CustomEvent(EVENTS.HOME_NAVIGATE, { detail: { target: PAGES.MOVIES } }));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(capture.mock.callCount(), 1);
    assert.deepEqual(app._homeReturn, { anchor });
    assert.equal(JSON.stringify(f.stack).includes('anchor'), false);
});


function entries(app) {
    return {
        home: () => app._showHome({}, true),
        live: () => app._showLiveTV(true),
        movies: () => app._showMovies(true),
        series: () => app._showSeries(true),
        movieDetails: () => app._showDetails({ type: 'movie', item: { id: '7' } }, true),
        seriesDetails: () => app._showDetails({ type: 'series', item: { id: '8' } }, true),
    };
}

function commit(bridge, values, scope = 'appearance') {
    return bridge.writer.commit({ scope, expectedRevision: bridge.reader.getSnapshot().revisions[scope], values });
}

const independent = { ...appStyleCapability, ...screenStyleCapability };
const profile = {
    home: 'sidebar', live: 'cinematic', movies: 'quick-browse', series: 'sidebar',
    movieDetails: 'cinematic', seriesDetails: 'quick-browse',
};
const profileValues = Object.fromEntries(Object.entries(profile).map(([screen, style]) => [SCREEN_STYLE_IDS[screen], style]));

test('each independent route applies only its saved target over all six directed transitions', async t => {
    const { app, bridge } = await setup(t, { ...independent, 'browse.density': true, 'player.sleep': true });
    const routes = entries(app);
    assert.ok((await commit(bridge, { 'live.openMode': 'fullscreen', 'player.sleep': 30 }, 'account')).ok);
    for (const style of ['cinematic', 'quick-browse', 'sidebar', 'quick-browse', 'cinematic', 'sidebar']) {
        const saved = await commit(bridge, Object.fromEntries(Object.values(SCREEN_STYLE_IDS).map(id => [id, style])));
        assert.ok(saved.ok);
        const pending = Object.values(SCREEN_STYLE_IDS);
        for (const [screen, enter] of Object.entries(routes)) {
            const before = bridge.reader.getSnapshot();
            assert.notEqual(before.effective[SCREEN_STYLE_IDS[screen]], style);
            await enter();
            const after = bridge.reader.getSnapshot();
            assert.equal(app._currentPage._appStyle, style, screen);
            pending.splice(pending.indexOf(SCREEN_STYLE_IDS[screen]), 1);
            assert.deepEqual(new Set(after.pending.filter(id => Object.values(SCREEN_STYLE_IDS).includes(id))), new Set(pending));
            assert.equal(after.effective['live.openMode'], 'mini');
            assert.equal(after.effective['player.sleep'], 'off');
        }
    }
    assert.ok((await commit(bridge, { 'browse.density': 4 })).ok);
    for (const enter of [routes.home, routes.live, routes.movieDetails, routes.seriesDetails]) {
        await enter();
        assert.ok(bridge.reader.getSnapshot().pending.includes('browse.density'));
    }
    await routes.movies();
    assert.equal(bridge.reader.getSnapshot().effective['browse.density'], 4);
});

test('restart resolves the six distinct choices and direct start activates only its destination', async t => {
    const { app, bridge, bind, f, writes } = await setup(t, { ...independent, ...browseCapabilities() });
    assert.ok((await commit(bridge, profileValues)).ok);
    assert.ok((await commit(bridge, { 'home.start': 'movies' }, 'account')).ok);
    const restarted = await bind(2);
    const writesBefore = writes();
    for (const [screen, enter] of Object.entries(entries(app))) {
        await enter();
        assert.equal(app._currentPage._appStyle, profile[screen], screen);
    }
    assert.equal(writes(), writesBefore);
    assert.ok((await commit(restarted, { [SCREEN_STYLE_IDS.home]: 'quick-browse', [SCREEN_STYLE_IDS.movies]: 'cinematic' })).ok);
    app._bindGlobalEvents();
    await app._showStart({});
    assert.equal(app._currentPage.constructor.PAGE_ID, PAGES.MOVIES);
    assert.equal(app._currentPage._appStyle, 'cinematic');
    assert.ok(restarted.reader.getSnapshot().pending.includes(SCREEN_STYLE_IDS.home));
    assert.deepEqual(f.stack.map(state => state.page), [PAGES.HOME, PAGES.MOVIES]);
    f.pop();
    assert.equal(app._currentPage._appStyle, 'quick-browse');
    const expected = { ...profile, home: 'quick-browse', movies: 'cinematic' };
    for (const [screen, enter] of Object.entries(entries(app))) {
        await enter();
        assert.equal(app._currentPage._appStyle, expected[screen], screen);
    }
    assert.equal(writes(), writesBefore + 1);
});

test('an explicit Sidebar survives restart over Cinematic inheritance and reset applies on the next Home only', async t => {
    const { app, bridge: legacy, bind } = await setup(t);
    assert.ok((await commit(legacy, { [id]: 'cinematic' })).ok);
    const enabled = await bind(2, independent);
    assert.ok((await commit(enabled, { [SCREEN_STYLE_IDS.home]: 'sidebar' })).ok);
    const bridge = await bind(3, independent);
    const routes = entries(app);
    await routes.home();
    assert.equal(app._currentPage._appStyle, 'sidebar');
    await routes.live();
    assert.equal(app._currentPage._appStyle, 'cinematic');
    const otherOverrides = { ...profileValues };
    delete otherOverrides[SCREEN_STYLE_IDS.home];
    assert.ok((await commit(bridge, otherOverrides)).ok);
    await routes.home();
    const revision = bridge.reader.getSnapshot().revisions.appearance;
    assert.ok((await bridge.writer.resetPreference({ scope: 'appearance', id: SCREEN_STYLE_IDS.home, expectedRevision: revision })).ok);
    assert.equal(app._currentPage._appStyle, 'sidebar');
    await routes.home();
    assert.equal(app._currentPage._appStyle, 'cinematic');
    assert.deepEqual(bridge.reader.getSnapshot().saved, { [id]: 'cinematic', ...otherOverrides });
});


test('a failed save or activation keeps the confirmed route until activation succeeds', async t => {
    let rejectEffect = false;
    const { app, bridge, denyWrites } = await setup(t, independent,
        values => !rejectEffect || values[SCREEN_STYLE_IDS.home] !== 'cinematic');
    const { home } = entries(app);
    assert.ok((await commit(bridge, { [SCREEN_STYLE_IDS.home]: 'cinematic' })).ok);
    rejectEffect = true;
    await home();
    assert.equal(app._currentPage._appStyle, 'sidebar');
    assert.ok(bridge.reader.getSnapshot().pending.includes(SCREEN_STYLE_IDS.home));
    assert.equal((await commit(bridge, { [SCREEN_STYLE_IDS.home]: 'invalid' })).ok, false);
    rejectEffect = false;
    await home();
    assert.equal(app._currentPage._appStyle, 'cinematic');
    denyWrites();
    assert.equal((await commit(bridge, { [SCREEN_STYLE_IDS.home]: 'quick-browse' })).ok, false);
    await home();
    assert.equal(app._currentPage._appStyle, 'cinematic');
});

test('compatible rollback leaves screen choices stored and mounts the legacy layout or unstyled pages', async t => {
    const { app, bridge: legacy, bind } = await setup(t);
    assert.ok((await commit(legacy, { [id]: 'cinematic' })).ok);
    assert.ok((await commit(await bind(2, independent), profileValues)).ok);
    const routes = entries(app);
    await bind(3);
    for (const enter of Object.values(routes)) {
        await enter();
        assert.equal(app._currentPage._appStyle, 'cinematic');
    }
    await bind(4, {});
    for (const enter of Object.values(routes)) {
        await enter();
        assert.equal(app._currentPage._appStyle, undefined);
    }
    await bind(5, independent);
    for (const [screen, enter] of Object.entries(routes)) {
        await enter();
        assert.equal(app._currentPage._appStyle, profile[screen], screen);
    }
});

test('mixed style routes preserve the Cinematic source navigation, title and list anchors', async t => {
    const { app, bridge, f } = await setup(t, independent);
    const detailMount = MediaDetailsPage.prototype.mount.mock;
    t.mock.method(PlayerPage.prototype, 'mount', async function (_container, info) { this._historyEntry = info; });
    t.mock.method(PlayerPage.prototype, 'onHistoryBack', () => false);
    t.mock.method(PlayerPage.prototype, 'destroy', () => {});
    t.mock.method(HomePage.prototype, 'restoreSettingsReturn', () => {});
    const requests = t.mock.method(XtreamClient, 'execute', async () => assert.fail('unexpected provider I/O'));
    const settled = () => new Promise(resolve => setImmediate(resolve));
    const dispatch = (event, detail) => f.app.dispatchEvent(new CustomEvent(event, { detail }));
    const navigate = async target => {
        dispatch(EVENTS.HOME_NAVIGATE, { target });
        await settled();
    };
    assert.ok((await commit(bridge, profileValues)).ok);
    app._bindGlobalEvents();
    await app._showHome({});
    assert.equal(app._currentPage._appStyle, 'sidebar');
    await navigate(PAGES.LIVETV);
    assert.equal(app._currentPage._appStyle, 'cinematic');
    await navigate(PAGES.HOME);
    assert.equal(f.requests(), 1);
    f.pop();
    assert.equal(app._currentPage._appStyle, 'sidebar');

    await navigate(PAGES.LIVETV);
    await navigate(PAGES.MOVIES);
    assert.equal(app._currentPage._appStyle, 'quick-browse');
    assert.deepEqual(f.stack.map(state => state.page), [PAGES.HOME, PAGES.MOVIES]);
    for (const [page, Page, type, listStyle, detailsStyle] of [
        [PAGES.MOVIES, MoviesPage, 'movie', 'quick-browse', 'cinematic'],
        [PAGES.SERIES, SeriesPage, 'series', 'sidebar', 'quick-browse'],
    ]) {
        if (app._currentPage.constructor.PAGE_ID !== page) await navigate(page);
        assert.equal(app._currentPage._appStyle, listStyle);
        const anchor = { categoryId: '4', itemId: '8', query: 'Title', scrollTop: 93 };
        t.mock.method(app._currentPage, 'getState', () => anchor);
        const detailsFocus = type === 'series' ? { season: '2', episodeId: '14', scrollTop: 28 } : undefined;
        dispatch(EVENTS.SHOW_DETAILS, { type, item: { id: '8' }, detailsFocus });
        assert.equal(app._currentPage._appStyle, detailsStyle);
        const play = type === 'series'
            ? { contentType: 'episode', contentId: '14', seriesId: '8', season: '2' }
            : { contentType: 'movie', contentId: '8' };
        dispatch(EVENTS.PLAY_REQUEST, play);
        assert.ok(app._currentPage instanceof PlayerPage);
        assert.deepEqual(f.stack.at(-1), { page: PAGES.PLAYER, navigationId: history.state.navigationId });
        f.pop();
        assert.equal(app._currentPage._appStyle, detailsStyle);
        assert.deepEqual(detailMount.calls.at(-1).arguments[1].detailsFocus, detailsFocus);
        f.pop();
        assert.equal(app._currentPage._appStyle, listStyle);
        assert.equal(Page.prototype.mount.mock.calls.at(-1).arguments[1], anchor);
        f.pop();
        assert.equal(app._currentPage._appStyle, 'sidebar');
    }
    assert.ok((await commit(bridge, { [SCREEN_STYLE_IDS.movies]: 'cinematic' })).ok);
    await navigate(PAGES.MOVIES);
    assert.equal(app._currentPage._appStyle, 'cinematic');
    await navigate(PAGES.LIVETV);
    assert.equal(app._currentPage._appStyle, 'cinematic');
    assert.deepEqual(f.stack.map(state => state.page), [PAGES.HOME, PAGES.LIVETV]);
    f.pop();
    assert.equal(app._currentPage._appStyle, 'sidebar');
    assert.equal(requests.mock.callCount(), 0);
});
