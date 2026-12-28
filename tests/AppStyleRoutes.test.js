import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { fixture } from './helpers/SettingsDom.js';
import { createSettingsBridge } from '../src/integrations/settings/SettingsBridge.js';
import { appStyleCapability } from '../src/integrations/settings/AppearanceAdapter.js';
import { configureAccountScope } from '../src/services/AccountScope.js';
import { EVENTS, PAGES } from '../src/config/AppConstants.js';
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

async function setup(t) {
    const f = fixture(t);
    const data = new Map();
    const bridge = createSettingsBridge({
        session: { ownerId: 'A', styleId: 'a', generation: 1 }, isCurrent: () => true,
        storage: { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) },
        capabilities: { ...appStyleCapability, 'live.openMode': true },
    });
    await bridge.initialize();
    configureAccountScope({ bridge, capture: () => ({}), isCurrent: () => true, dispose: bridge.dispose });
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
    return { app, bridge, f, save };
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
    for (const capabilities of [appStyleCapability, {}]) {
        for (const raw of ['{', '{"version":2}']) {
            const bridge = createSettingsBridge({
                session: { ownerId: 'A', styleId: 'a', generation: 1 }, isCurrent: () => true,
                storage: { getItem: () => raw, setItem: () => assert.fail('unexpected write') }, capabilities,
            });
            await bridge.initialize();
            configureAccountScope({ bridge, capture: () => ({}), isCurrent: () => true, dispose: bridge.dispose });
            await app._showHome({}, true);
            assert.equal(app._currentPage._appStyle, capabilities[id] ? 'sidebar' : undefined);
            await app._showDetails({ type: 'movie', item: { id: '7' } }, true);
            assert.equal(app._currentPage._appStyle, capabilities[id] ? 'sidebar' : undefined);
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
