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
    const { default: storage } = await import('../src/config/SettingsStorage.js');
    const commit = t.mock.fn();
    const save = t.mock.method(storage, 'prepareSave', async () => commit);
    const authenticate = t.mock.method(client, 'execute', async () => ({ user_info: { auth: 1 } }));
    const session = await XtreamAuth.restoreSession();
    assert.ok(session.userInfo.isAuthenticated());
    assert.equal(authenticate.mock.callCount(), 1);
    assert.equal(save.mock.callCount(), 0);
    await XtreamAuth.login('new.invalid', '81', 'new', 'test');
    assert.equal(Settings.server.host, 'new.invalid');
    assert.equal(Settings.credentials.username, 'new');
    assert.equal(save.mock.callCount(), 1);
    assert.equal(commit.mock.callCount(), 1);
});

test('only legacy settings need a one-time encrypted write during startup', async t => {
    const { default: storage } = await import('../src/config/SettingsStorage.js');
    const { default: cryptoHelper } = await import('../src/utils/CryptoHelper.js');
    const legacy = { credentials: { username: 'test', password: 'demo' }, ui: { highContrast: true } };
    let saved = JSON.stringify({ ...legacy, _version: 1 });
    const write = t.mock.fn((key, value) => { saved = value; });
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
        configurable: true, value: { getItem: key => key === 'iptv_settings' ? saved : null, setItem: write },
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

test('a rejected candidate cannot change active settings or persist credentials', async t => {
    const { default: client } = await import('../src/api/XtreamClient.js');
    const previous = { server: Settings.server, credentials: Settings.credentials };
    Settings.server = { host: 'first.invalid', port: '80', useSSL: false };
    Settings.credentials = { username: 'test', password: 'old' };
    t.after(() => { Object.assign(Settings, previous); XtreamAuth.logout(); });
    t.mock.method(client, 'execute', async () => ({ user_info: { auth: 0 } }));
    const save = t.mock.method(Settings, '_saveToStorage', () => {});
    await assert.rejects(XtreamAuth.login('second.invalid', '80', 'test', 'new'), /Authentication failed/);
    assert.equal(Settings.server.host, 'first.invalid');
    assert.equal(Settings.credentials.password, 'old');
    assert.equal(save.mock.callCount(), 0);
});

test('credential encryption or quota failure leaves the verified owner active and rollback-safe', async t => {
    const { default: client } = await import('../src/api/XtreamClient.js');
    const { default: cryptoHelper } = await import('../src/utils/CryptoHelper.js');
    const { AccountScope, configureAccountScope } = await import('../src/services/AccountScope.js');
    const { AccountMigration } = await import('../src/services/AccountMigration.js');
    const data = new Map();
    let deny = false;
    const storage = {
        getItem: key => data.get(key) ?? null,
        setItem: (key, value) => {
            if (deny && key === 'iptv_settings') throw new Error('quota');
            data.set(key, value);
        },
        removeItem: key => data.delete(key),
    };
    const protectedValues = new Map();
    let ids = 0;
    const scope = new AccountScope({
        storage, migration: new AccountMigration({ storage }),
        issueId: () => ('opaque-' + ++ids).padEnd(16, '-'),
        protect: async value => {
            const id = 'protected-' + protectedValues.size;
            protectedValues.set(id, value);
            return id;
        },
        unprotect: async id => protectedValues.get(id),
    });
    const previous = Settings.export(true);
    t.after(() => {
        XtreamAuth.logout();
        configureAccountScope(null);
        Object.assign(Settings, previous);
        delete globalThis.localStorage;
    });
    globalThis.localStorage = storage;
    configureAccountScope(scope);
    t.mock.method(client, 'execute', async () => ({ user_info: { auth: 1, username: 'test' } }));
    let finishEncryption;
    let encryptionStarted;
    const started = new Promise(resolve => { encryptionStarted = resolve; });
    t.mock.method(cryptoHelper, 'encrypt', async value => {
        if (JSON.parse(value).password === 'later') {
            return new Promise(resolve => {
                finishEncryption = resolve;
                encryptionStarted();
            });
        }
        return 'synthetic-ciphertext';
    });
    const signIn = (host, pass) => XtreamAuth.login(host, '80', 'test', pass);
    await signIn('first.invalid', 'initial');
    const first = scope.capture();
    const saved = data.get('iptv_settings');

    deny = true;
    await assert.rejects(signIn('second.invalid', 'quota'), /Cannot save verified connection/);
    assert.equal(Settings.server.host, 'first.invalid');
    assert.equal(scope.capture(), first);
    assert.equal(data.get('iptv_settings'), saved);
    deny = false;

    const pending = signIn('second.invalid', 'later');
    await started;
    await signIn('third.invalid', 'winner');
    finishEncryption('stale-ciphertext');
    await assert.rejects(pending, /Cannot save verified connection/);
    assert.equal(Settings.server.host, 'third.invalid');
    assert.doesNotMatch(data.get('iptv_settings'), /stale-ciphertext/);
});

test('a superseded HTTP response cannot remove the current request or publish its data', async t => {
    const { XtreamClient } = await import('../src/api/XtreamClient.js');
    const { Endpoint } = await import('../src/api/router.js');
    const client = new XtreamClient();
    const pending = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => new Promise(resolve => pending.push(resolve));
    t.after(() => {
        if (originalFetch) globalThis.fetch = originalFetch;
        else delete globalThis.fetch;
    });
    let current = true;
    const first = client.execute(Endpoint.serverInfo(), { requestId: 'fixture', current: () => current });
    const second = client.execute(Endpoint.serverInfo(), { requestId: 'fixture', current: () => current });
    const response = id => ({ ok: true, headers: { get: () => '' }, json: async () => id });
    pending[0](response('old'));
    await assert.rejects(first, /aborted/);
    pending[1](response('current'));
    assert.equal(await second, 'current');
    const third = client.execute(Endpoint.serverInfo(), { requestId: 'fixture', current: () => current });
    current = false;
    pending[2](response('expired'));
    await assert.rejects(third, /aborted/);
});

test('scoped splash verifies an upgraded saved account, initializes its appearance and never resaves v2 credentials', async t => {
    const { default: client } = await import('../src/api/XtreamClient.js');
    const { default: cryptoHelper } = await import('../src/utils/CryptoHelper.js');
    const { AccountScope, configureAccountScope } = await import('../src/services/AccountScope.js');
    const { AccountMigration } = await import('../src/services/AccountMigration.js');
    const { createHash } = await import('node:crypto');
    const previous = Settings.export(true);
    const initialized = Settings._initialized;
    const account = { username: 'test', password: 'synthetic' };
    const bytes = JSON.stringify({
        _version: 2, server: { host: 'first.invalid', port: '80', useSSL: false },
        credentials: 'synthetic-ciphertext', ui: { highContrast: true },
    });
    const data = new Map([['iptv_settings', bytes], ['iptv_watch_history', JSON.stringify([{
        contentType: 'movie', contentId: '7', url: 'http://first.invalid:80/movie/test/synthetic/7.mp4',
    }])]]);
    const storage = {
        getItem: key => data.get(key) ?? null,
        setItem: (key, value) => data.set(key, value),
        removeItem: key => data.delete(key),
    };
    let ids = 0;
    const protectedValues = new Map();
    const scope = new AccountScope({
        storage, issueId: () => ('opaque-' + ++ids).padEnd(16, '-'),
        protect: async value => { protectedValues.set('protected', value); return 'protected'; },
        unprotect: async id => protectedValues.get(id),
        migration: new AccountMigration({ storage, digest: async value => createHash('sha256').update(value).digest('hex') }),
        legacyPreferences: (binding, ui) => ({ highContrast: ui.highContrast }),
        settingsOptions: { capabilities: { 'appearance.highContrast': true } },
    });
    t.after(() => {
        XtreamAuth.logout();
        configureAccountScope(null);
        Object.assign(Settings, previous);
        Settings._initialized = initialized;
        delete globalThis.localStorage;
    });
    globalThis.localStorage = storage;
    Settings._initialized = false;
    configureAccountScope(scope);
    t.mock.method(cryptoHelper, 'decrypt', async () => JSON.stringify(account));
    const encrypt = t.mock.method(cryptoHelper, 'encrypt', async () => assert.fail('ordinary restore resaved credentials'));
    const verify = t.mock.method(client, 'execute', async () => ({ user_info: { auth: 1, username: 'test' } }));
    assert.ok(await new SplashPage().run());
    assert.equal(verify.mock.callCount(), 1);
    assert.equal(encrypt.mock.callCount(), 0);
    assert.equal(data.get('iptv_settings'), bytes);
    assert.equal(data.has('iptv_watch_history'), false);
    assert.equal(scope.bridge.reader.getSnapshot().effective['appearance.highContrast'], true);
});

test('future or unreadable settings are left intact when a candidate is offered', async t => {
    const { default: storage } = await import('../src/config/SettingsStorage.js');
    const { default: cryptoHelper } = await import('../src/utils/CryptoHelper.js');
    let bytes;
    const setItem = t.mock.fn();
    globalThis.localStorage = { getItem: key => key === 'iptv_settings' ? bytes : null, setItem };
    t.after(() => { delete globalThis.localStorage; });
    const encrypt = t.mock.method(cryptoHelper, 'encrypt', async () => assert.fail('prepared a destructive save'));
    t.mock.method(cryptoHelper, 'decrypt', async () => { throw new Error('unreadable'); });
    for (const bad of [
        '{malformed', JSON.stringify({ _version: 9, credentials: 'unknown' }),
        JSON.stringify({ _version: 2, credentials: 'unreadable-ciphertext' }),
    ]) {
        bytes = bad;
        await assert.rejects(storage.prepareSave({ credentials: { username: 'test', password: 'synthetic' } }));
        assert.equal(bytes, bad);
    }
    assert.equal(setItem.mock.callCount(), 0);
    assert.equal(encrypt.mock.callCount(), 0);
});

test('legacy logout preserves active records on credential denial and resumes incomplete targeted cleanup before restore', async t => {
    const { default: client } = await import('../src/api/XtreamClient.js');
    const { default: cryptoHelper } = await import('../src/utils/CryptoHelper.js');
    const previous = Settings.export(true);
    const data = new Map([
        ['iptv_favourites', '[]'], ['iptv_watch_history', '[]'],
        ['iptv_suspended_playback', '{}'], ['unrelated', 'keep'],
    ]);
    let deny = '';
    globalThis.localStorage = {
        getItem: key => data.get(key) ?? null,
        setItem: (key, value) => data.set(key, value),
        removeItem: key => {
            if (key === deny) throw new Error('denied');
            data.delete(key);
        },
    };
    t.after(() => {
        XtreamAuth.logout();
        Object.assign(Settings, previous);
        delete globalThis.localStorage;
    });
    const authenticate = t.mock.method(client, 'execute', async () => ({ user_info: { auth: 1, username: 'test' } }));
    t.mock.method(cryptoHelper, 'encrypt', async () => 'synthetic-ciphertext');
    const login = () => XtreamAuth.login('known.invalid', '80', 'test', 'fixture');
    await login();
    const saved = data.get('iptv_settings');
    deny = 'iptv_settings';
    assert.equal(XtreamAuth.logout({ clearCredentials: true }), false);
    assert.equal(XtreamAuth.isAuthenticated(), true);
    assert.equal(data.get('iptv_settings'), saved);
    assert.equal(data.get('iptv_watch_history'), '[]');
    assert.equal(data.get('iptv_favourites'), '[]');
    assert.equal(data.get('iptv_suspended_playback'), '{}');
    deny = 'iptv_favourites';
    assert.equal(XtreamAuth.logout({ clearCredentials: true }), false);
    assert.equal(XtreamAuth.isAuthenticated(), false);
    assert.equal(data.has('iptv_settings'), false);
    assert.equal(data.get('iptv_favourites'), '[]');
    assert.equal(await XtreamAuth.restoreSession(), null);
    await assert.rejects(login(), /sign-out cleanup/);
    assert.equal(authenticate.mock.callCount(), 1);
    deny = '';
    await login();
    assert.equal(data.has('iptv_favourites'), false);
    assert.equal(data.has('iptv_suspended_playback'), false);
    assert.equal(data.get('unrelated'), 'keep');
    assert.equal(authenticate.mock.callCount(), 2);
});

test('supersession removes a pending provider redirect and only the live iframe can complete the replacement', async t => {
    const { XtreamClient } = await import('../src/api/XtreamClient.js');
    const { Endpoint } = await import('../src/api/router.js');
    const messages = new Set();
    const overlays = [];
    const originals = { fetch: globalThis.fetch, document: globalThis.document, window: globalThis.window };
    t.after(() => {
        for (const [key, value] of Object.entries(originals)) {
            if (value === undefined) delete globalThis[key];
            else globalThis[key] = value;
        }
    });
    globalThis.window = {
        addEventListener: (_, callback) => messages.add(callback),
        removeEventListener: (_, callback) => messages.delete(callback),
    };
    globalThis.document = {
        removeEventListener() {},
        createElement: type => ({
            type, style: {}, contentWindow: {}, child: null, removed: false,
            appendChild(child) { this.child = child; },
            remove() { this.removed = true; },
        }),
        body: { appendChild: overlay => overlays.push(overlay) },
    };
    let redirected = false;
    globalThis.fetch = async () => ({
        ok: true, url: 'http://example.invalid:80/player_api.php',
        headers: { get: () => redirected ? 'application/json' : 'text/html' },
        text: async () => '<html><body><input id="HBackEndUrl" value="fixture"></body></html>',
        json: async () => 'current',
    });
    const client = new XtreamClient();
    const execute = signal => client.execute(Endpoint.serverInfo(), { requestId: 'fixture', signal });
    const obsolete = new AbortController();
    const old = execute(obsolete.signal).catch(error => error);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(overlays.length, 1);
    const next = execute();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(overlays.length, 2);
    assert.equal(overlays[0].removed, true);
    assert.equal(messages.size, 1);
    assert.match((await old).message, /aborted/);
    obsolete.abort();
    assert.equal(overlays[1].removed, false);
    assert.equal(messages.size, 1);
    const callback = [...messages][0];
    callback({ data: 'isp-bypass-done', source: overlays[0].child.contentWindow });
    assert.equal(overlays[1].removed, false);
    redirected = true;
    callback({ data: 'isp-bypass-done', source: overlays[1].child.contentWindow });
    assert.equal(await next, 'current');
    assert.equal(overlays[1].removed, true);
    assert.equal(messages.size, 0);

    // Leaving the Login page must settle its invocation even if no replacement starts.
    const { default: LoginPage } = await import('../src/pages/login/login.js');
    redirected = false;
    const login = new LoginPage();
    login._container = {};
    login._els = {
        host: { value: 'example.invalid' }, port: { value: '80' },
        username: { value: 'test' }, password: { value: 'fixture' },
        ssl: { classList: { contains: () => false } },
    };
    t.mock.method(login, '_validate', () => true);
    t.mock.method(login, '_setLoading', () => {});
    t.mock.method(login, '_showStatus', () => {});
    const leavingLogin = login._handleLogin();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(overlays.length, 3);
    login.destroy();
    assert.equal(overlays[2].removed, true);
    assert.equal(messages.size, 0);
    await leavingLogin;

    // Startup restoration owns its redirect until the Splash view is destroyed.
    const oldSettings = Settings.export(true);
    t.after(() => Object.assign(Settings, oldSettings));
    Settings.server = { host: 'example.invalid', port: '80', useSSL: false };
    Settings.credentials = { username: 'test', password: 'fixture' };
    t.mock.method(Settings, 'init', async () => {});
    const splash = new SplashPage();
    const leavingSplash = splash.run();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(overlays.length, 4);
    splash.destroy();
    assert.equal(overlays[3].removed, true);
    assert.equal(messages.size, 0);
    assert.equal(await leavingSplash, null);
});

test('a denied or unrecognized sign-out marker never authorizes destructive startup cleanup', async t => {
    const map = new Map([
        ['iptv_settings', 'saved-envelope'], ['iptv_favourites', 'private-items'], ['unrelated', 'keep'],
    ]);
    const key = 'iptv_legacy_logout_pending';
    let denyOnce = true;
    const remove = t.mock.fn(name => map.delete(name));
    globalThis.localStorage = {
        getItem(name) {
            if (name === key && denyOnce) {
                denyOnce = false;
                throw new Error('transient denial');
            }
            return map.get(name) ?? null;
        },
        removeItem: remove,
    };
    t.after(() => { delete globalThis.localStorage; });
    assert.equal(XtreamAuth.retryLegacyLogout(), false);
    assert.equal(map.get('iptv_settings'), 'saved-envelope');
    assert.equal(map.get('iptv_favourites'), 'private-items');
    assert.equal(map.get('unrelated'), 'keep');
    assert.equal(remove.mock.callCount(), 0);
    map.set(key, 'unexpected');
    assert.equal(XtreamAuth.retryLegacyLogout(), false);
    assert.equal(map.get(key), 'unexpected');
    assert.equal(remove.mock.callCount(), 0);
});

test('legacy UI publishes only after its save succeeds and ignores an obsolete save after sign-out', async t => {
    const { default: storage } = await import('../src/config/SettingsStorage.js');
    const before = Settings.export(true);
    const oldStorage = globalThis.localStorage;
    globalThis.localStorage = { getItem: () => null };
    t.after(() => {
        if (oldStorage === undefined) delete globalThis.localStorage;
        else globalThis.localStorage = oldStorage;
        Settings.ui = before.ui;
        Settings.server = before.server;
        Settings.credentials = before.credentials;
        Settings.accountSession = before.accountSession;
    });
    Settings.ui = { ...before.ui, highContrast: false };
    let mode = 'denied';
    let written = 0;
    let finish;
    t.mock.method(storage, 'prepareSave', async data => {
        assert.equal(data.ui.highContrast, true);
        if (mode === 'pending') await new Promise(resolve => { finish = resolve; });
        return () => {
            if (mode === 'denied') throw new Error('Synthetic quota denial');
            written++;
        };
    });
    assert.deepEqual(await Settings.setUiConfig({ highContrast: true }), { ok: false, error: 'write-failed' });
    assert.equal(Settings.ui.highContrast, false);
    mode = 'ready';
    assert.deepEqual(await Settings.setUiConfig({ highContrast: true }), { ok: true });
    assert.equal(Settings.ui.highContrast, true);
    assert.equal(written, 1);

    mode = 'pending';
    const pending = Settings.setUiConfig({ highContrast: true });
    Settings.forgetConnection();
    finish();
    assert.deepEqual(await pending, { ok: false, error: 'stale-session' });
    assert.equal(written, 1);
    assert.equal(Settings.ui.highContrast, undefined);
});
