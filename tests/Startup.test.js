import test from 'node:test';
import assert from 'node:assert/strict';
import SplashPage from '../src/pages/splash/SplashPage.js';
import XtreamAuth from '../src/api/XtreamAuth.js';
import Settings from '../src/config/settings.js';
import Cache from '../src/utils/cache.js';
import { fetchWithCache } from '../src/utils/cacheHelpers.js';

test('startup routes to Home as soon as authentication finishes', async t => {
    const splash = new SplashPage();
    const session = {};
    t.mock.method(Settings, 'init', async () => {});
    t.mock.method(splash, '_hasSavedCredentials', () => true);
    t.mock.method(XtreamAuth, 'restoreSession', async () => session);
    splash._preloadContent = () => assert.fail('catalogue preload blocks startup');
    assert.equal(await splash.run(), session);
});

test('Home and catalogue share a pending load, but errors can be retried', async () => {
    const cache = new Cache();
    let calls = 0;
    const load = () => fetchWithCache(cache, 'items', async () => { calls++; return [42]; });
    await Promise.all([load(), load()]);
    assert.equal(calls, 1);
    cache.clear();
    await assert.rejects(fetchWithCache(cache, 'items', async () => { throw new Error('offline'); }));
    assert.deepEqual(await load(), [42]);
    assert.equal(calls, 2);
});

test('an old request cannot overwrite the current catalogue after cache reset or refresh', async () => {
    for (const forceRefresh of [false, true]) {
        const cache = new Cache();
        let finish;
        const first = fetchWithCache(cache, 'items', () => new Promise(resolve => { finish = resolve; }));
        if (!forceRefresh) cache.clear();
        await fetchWithCache(cache, 'items', async () => ['new'], { forceRefresh });
        finish(['old']);
        await first;
        assert.deepEqual(cache.get('items'), ['new']);
    }
});

test('restoring saved settings authenticates once without encrypting and saving them again', async t => {
    const { default: client } = await import('../src/api/XtreamClient.js');
    const previous = { server: Settings.server, credentials: Settings.credentials };
    Settings.server = { host: 'example.invalid', port: '80', useSSL: false };
    Settings.credentials = { username: 'test', password: 'test' };
    t.after(() => { Object.assign(Settings, previous); XtreamAuth.logout(); });
    const save = t.mock.method(Settings, '_saveToStorage', () => {});
    const authenticate = t.mock.method(client, 'execute', async () => ({ user_info: { auth: 1 } }));
    const session = await XtreamAuth.restoreSession();
    assert.ok(session.userInfo.isAuthenticated());
    assert.equal(authenticate.mock.callCount(), 1);
    assert.equal(save.mock.callCount(), 0);
    await XtreamAuth.login('new.invalid', '81', 'new', 'test');
    assert.equal(Settings.server.host, 'new.invalid');
    assert.equal(Settings.credentials.username, 'new');
    assert.ok(save.mock.callCount() > 0);
});

test('only legacy settings need a one-time encrypted write during startup', async t => {
    const { default: storage } = await import('../src/config/SettingsStorage.js');
    const { default: cryptoHelper } = await import('../src/utils/CryptoHelper.js');
    const legacy = { credentials: { username: 'test', password: 'demo' }, ui: { highContrast: true } };
    let saved = JSON.stringify({ ...legacy, _version: 1 });
    const write = t.mock.fn((key, value) => { saved = value; });
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
        configurable: true, value: { getItem: () => saved, setItem: write },
    });
    t.after(() => {
        if (original) Object.defineProperty(globalThis, 'localStorage', original);
        else delete globalThis.localStorage;
    });
    t.mock.method(cryptoHelper, 'encrypt', async () => 'encrypted');
    t.mock.method(cryptoHelper, 'decrypt', async () => JSON.stringify(legacy.credentials));
    assert.deepEqual(await storage.load(), legacy);
    assert.equal(write.mock.callCount(), 1);
    assert.equal(JSON.parse(saved).credentials, 'encrypted');
    assert.deepEqual(await storage.load(), legacy);
    assert.equal(write.mock.callCount(), 1);
});
