import test from 'node:test';
import assert from 'node:assert/strict';
import { createAccountRetention, RETENTION_MS } from '../src/settings/index.js';

export function fixture(removeCredentials = () => true) {
    let now = 1000;
    let records = [];
    const purged = [];
    const transient = [];
    const port = {
        read: () => structuredClone(records),
        write: value => { records = structuredClone(value); },
        removeCredentials,
        clearTransient: owner => { transient.push(owner); return true; },
        purge: owner => { purged.push(owner); return true; },
    };
    const retention = createAccountRetention({ clock: () => now, port });
    const identity = {
        ownerId: 'owner_1234567890', styleId: 'style_1234567890', sourceId: 'source_123456789',
    };
    const original = { ...identity, activationId: 'active_123456789', generation: 1 };
    const returning = { ...identity, activationId: 'return_123456789', generation: 2 };
    return {
        retention, original, returning, purged, transient, port, records: () => records,
        time: value => { now = value; }, restart: () => createAccountRetention({ clock: () => now, port }),
    };
}

test('verified early return cancels its deadline and a stale sweep cannot delete the next retention period', () => {
    const f = fixture();
    assert.equal(RETENTION_MS, 1_209_600_000);
    assert.equal(f.retention.begin(f.original).deadline, 1000 + RETENTION_MS);
    assert.equal(f.retention.recover().ok, true);
    f.time(1000 + RETENTION_MS - 1);
    assert.equal(f.retention.isEligible(f.original), false);
    const claim = f.retention.admit(f.returning);
    assert.equal(claim.current(), true);
    assert.equal(claim.activate(), true);
    assert.equal(f.retention.isEligible(f.returning), true);
    assert.equal(f.retention.begin(f.returning).ok, true);
    assert.equal(f.retention.recover().ok, true);
    f.time(1000 + RETENTION_MS);
    assert.equal(f.retention.recover().ok, true);
    assert.deepEqual(f.purged, []);
});

test('interrupted logout blocks access and survives credential-removal denial and process restart', () => {
    let allowed = false;
    const f = fixture(owner => owner.activationId === f.original.activationId && allowed);
    assert.equal(f.retention.begin(f.original).ok, true);
    assert.equal(f.retention.recover().ok, false);
    assert.equal(f.retention.isEligible(f.original), false);
    assert.deepEqual(f.transient, []);
    const restarted = f.restart();
    assert.equal(restarted.recover().ok, false);
    allowed = true;
    assert.equal(restarted.recover().ok, true);
    assert.equal(f.transient.length, 1);
    assert.equal(restarted.admit(f.returning).current(), true);
});

test('expiry at the boundary survives purge denial and does not affect unrelated active owners', () => {
    const f = fixture();
    const other = { ...f.original, ownerId: 'other_1234567890' };
    f.retention.begin(f.original);
    f.retention.recover();
    const claim = f.retention.admit(f.returning);
    f.time(999);
    assert.equal(claim.current(), false);
    assert.deepEqual(f.purged, []);
    f.time(1000 + RETENTION_MS);
    assert.equal(claim.current(), false);
    const purge = f.port.purge;
    f.port.purge = () => false;
    assert.equal(f.retention.recover().ok, true);
    assert.equal(f.retention.isEligible(other), true);
    assert.equal(f.retention.admit(f.returning).current(), false);
    assert.equal(f.records()[0].state, 'deleting');
    f.port.purge = purge;
    assert.equal(f.restart().recover().ok, true);
    assert.deepEqual(f.purged.map(item => item.ownerId), [f.original.ownerId]);
    assert.deepEqual(f.records(), []);
});

async function application(t, { legacyPreferences } = {}) {
    const { webcrypto } = await import('node:crypto');
    const { createRetainedAccountScope } = await import('../src/services/RetainedAccountScope.js');
    const { configureAccountScope, captureAccountGuard } = await import('../src/services/AccountScope.js');
    const { default: auth } = await import('../src/api/XtreamAuth.js');
    const { default: client } = await import('../src/api/XtreamClient.js');
    const { default: Settings } = await import('../src/config/settings.js');
    const { default: CryptoHelper } = await import('../src/utils/CryptoHelper.js');
    const { default: SplashPage } = await import('../src/pages/splash/SplashPage.js');
    const { default: progress } = await import('../src/services/PlaybackProgressService.js');
    const map = new Map();
    const storage = {
        getItem: key => map.get(key) ?? null,
        setItem: (key, value) => map.set(key, value),
        removeItem: key => map.delete(key),
    };
    let key;
    let now = 1000;
    let verification;
    let encrypt = () => {};
    let calls = 0;
    let decryptions = 0;
    let reject = false;
    let scope;
    globalThis.localStorage = storage;
    const keys = { get: async () => key, provision: async value => key ??= value };
    t.after(() => {
        auth.logout();
        configureAccountScope(null);
        Settings.forgetConnection();
        Settings._initialized = false;
        delete globalThis.localStorage;
    });
    t.mock.method(CryptoHelper, 'encrypt', async () => {
        await encrypt();
        return 'synthetic-active-ciphertext';
    });
    t.mock.method(CryptoHelper, 'decrypt', async () => {
        ++decryptions;
        return JSON.stringify({ username: 'test-account', password: 'test-secret' });
    });
    t.mock.method(client, 'execute', async (_endpoint, { connection }) => {
        ++calls;
        if (verification) await verification;
        return { user_info: { auth: Number(!reject), username: connection.credentials.username } };
    });

    function restart() {
        auth.logout();
        Settings.forgetConnection();
        Settings._initialized = false;
        scope = createRetainedAccountScope({ storage, crypto: webcrypto, keys, clock: () => now, legacyPreferences });
        configureAccountScope(scope);
        return scope;
    }

    restart();
    return {
        map, storage, auth, Settings, progress, restart, captureAccountGuard,
        scope: () => scope, now: value => { now = value; },
        pause: value => { verification = value; }, interceptEncryption: callback => { encrypt = callback; }, denyLogin: value => { reject = value; },
        calls: () => calls, decryptions: () => decryptions, currentKey: () => key, loseKey: () => { key = undefined; },
        start: () => new SplashPage().run(),
        login: (host, username = 'test-account') => auth.login(host, '80', username, 'test-secret'),
        style: () => scope.bridge.reader.getSnapshot().effective['appearance.highContrast'],
        setStyle: () => scope.bridge.writer.commit({
            scope: 'appearance', expectedRevision: scope.bridge.reader.getSnapshot().revisions.appearance,
            values: { 'appearance.highContrast': true },
        }),
    };
}

test('combined foundation restores before startup returns and purges only an expired original at the exact verification boundary', async t => {
    const f = await application(t);
    await f.login('provider-a.invalid');
    const a = f.scope().capture();
    const stale = f.captureAccountGuard();
    assert.equal(f.currentKey().extractable, false);
    assert.equal(f.progress.saveImmediate('movie:7', 40, 200), true);
    assert.equal((await f.setStyle()).ok, true);
    assert.equal(f.auth.logout({ clearCredentials: true }), true);
    assert.equal(stale(), false);
    assert.equal(f.map.has('iptv_settings'), false);
    assert.doesNotMatch(JSON.stringify(Array.from(f.map)), /test-secret|test-account|provider-a/);

    f.denyLogin(true);
    await assert.rejects(f.login('provider-a.invalid'));
    f.denyLogin(false);

    await f.login('provider-b.invalid');
    const b = f.scope().capture();
    assert.notEqual(a.ownerId, b.ownerId);
    assert.equal(f.progress.get('movie:7'), null);
    const library = f.scope().bridge.appearanceLibrary;
    assert.equal(library.preview(library.list()[0].id).ok, true);
    assert.equal((await library.copy()).ok, true);
    assert.equal(f.style(), true);

    f.now(1000 + RETENTION_MS - 1);
    await f.login('provider-a.invalid');
    assert.equal(f.scope().capture().ownerId, a.ownerId);
    assert.equal(f.style(), true);
    assert.equal(f.progress.get('movie:7').currentTime, 40);
    const installed = f.map.get('iptv_settings');
    f.restart();
    assert.ok(await f.start());
    assert.equal(f.style(), true);
    assert.equal(f.map.get('iptv_settings'), installed);

    const secondLogout = 1000 + RETENTION_MS - 1;
    assert.equal(f.auth.logout({ clearCredentials: true }), true);
    let finish;
    f.pause(new Promise(resolve => { finish = resolve; }));
    f.now(secondLogout + RETENTION_MS - 1);
    const returning = f.login('provider-a.invalid');
    f.now(secondLogout + RETENTION_MS);
    finish();
    await returning;
    assert.notEqual(f.scope().capture().ownerId, a.ownerId);
    assert.equal(f.style(), false);
    assert.equal(f.progress.get('movie:7'), null);
    assert.equal(f.map.has('iptv_appearance.' + a.styleId), false);
    assert.equal(f.map.has('iptv_account_data.' + a.ownerId), false);
    assert.equal(f.map.has('iptv_appearance.' + b.styleId), true);
    assert.doesNotMatch(f.map.get('iptv_account_directory'), new RegExp(a.ownerId));
});

test('scoped credential removal denial prevents startup auth and retries only the confirmed activation', async t => {
    const f = await application(t);
    await f.login('provider-a.invalid');
    const a = f.scope().capture();
    f.map.set('iptv_suspended_playback.' + a.ownerId, 'synthetic');
    f.map.set('unrelated', 'preserve');
    const stale = f.captureAccountGuard();
    const remove = f.storage.removeItem;
    f.storage.removeItem = key => {
        if (key === 'iptv_settings') throw new Error('denied');
        remove(key);
    };
    assert.equal(f.auth.logout({ clearCredentials: true }), false);
    assert.equal(f.auth.isAuthenticated(), false);
    assert.equal(f.Settings.validate().valid, false);
    assert.equal(stale(), false);
    const calls = f.calls();
    f.restart();
    assert.equal(await f.start(), null);
    assert.equal(f.calls(), calls);
    assert.equal(f.map.has('iptv_settings'), true);
    f.storage.removeItem = remove;
    assert.equal(await f.start(), null);
    assert.equal(f.calls(), calls);
    assert.equal(f.map.has('iptv_settings'), false);
    assert.equal(f.map.has('iptv_suspended_playback.' + a.ownerId), false);
    assert.equal(f.map.get('unrelated'), 'preserve');
    await f.login('provider-a.invalid');
    assert.equal(f.scope().capture().ownerId, a.ownerId);
});

test('protected association key loss denies matching without creating a substitute association', async t => {
    const f = await application(t);
    await f.login('provider-a.invalid');
    assert.equal(f.auth.logout({ clearCredentials: true }), true);
    const directory = f.map.get('iptv_account_directory');
    f.loseKey();
    await assert.rejects(f.login('provider-a.invalid'), /verify account ownership/);
    assert.equal(f.map.get('iptv_account_directory'), directory);
    assert.equal(f.map.has('iptv_settings'), false);
});

test('offline expiry with a denied purge preserves another owner’s credentials and committed style across restarts', async t => {
    const f = await application(t);
    await f.login('provider-a.invalid');
    const a = f.scope().capture();
    assert.equal((await f.setStyle()).ok, true);
    assert.equal(f.auth.logout({ clearCredentials: true }), true);
    await f.login('provider-b.invalid');
    const b = f.scope().capture();
    const library = f.scope().bridge.appearanceLibrary;
    library.preview(library.list()[0].id);
    assert.equal((await library.copy()).ok, true);
    const credentials = f.map.get('iptv_settings');
    const remove = f.storage.removeItem;
    f.storage.removeItem = key => {
        if (key === 'iptv_appearance.' + a.styleId) throw new Error('denied');
        remove(key);
    };
    f.now(1000 + RETENTION_MS + 1);
    f.restart();
    assert.ok(await f.start());
    assert.equal(f.scope().capture().ownerId, b.ownerId);
    assert.equal(f.map.get('iptv_settings'), credentials);
    assert.equal(f.style(), true);
    assert.equal(f.map.has('iptv_appearance.' + a.styleId), true);
    assert.deepEqual(f.scope().bridge.appearanceLibrary.list(), []);
    assert.equal(JSON.parse(f.map.get('iptv_account_retention')).records[0].state, 'deleting');
    f.storage.removeItem = remove;
    f.restart();
    assert.ok(await f.start());
    assert.equal(f.map.get('iptv_settings'), credentials);
    assert.equal(f.map.has('iptv_appearance.' + a.styleId), false);
    assert.equal(f.style(), true);
});

test('verified legacy v2 startup binds its exact unchanged ciphertext and scoped sign-out works after restart', async t => {
    const f = await application(t);
    const { configureAccountScope } = await import('../src/services/AccountScope.js');
    const envelope = {
        _version: 2, server: { host: 'provider-a.invalid', port: '80', useSSL: false },
        credentials: 'untouched-legacy-ciphertext', ui: { theme: 'dark' },
    };
    f.map.set('iptv_settings', JSON.stringify(envelope));
    assert.ok(await f.start());
    const bound = JSON.parse(f.map.get('iptv_settings'));
    assert.equal(bound.credentials, envelope.credentials);
    assert.deepEqual(bound.accountSession, f.scope().capture());
    assert.deepEqual(bound.accountSession, f.Settings.accountSession);
    const { accountSession } = bound;
    f.restart();
    assert.ok(await f.start());
    assert.deepEqual(f.scope().capture(), accountSession);
    assert.equal(f.auth.logout({ clearCredentials: true }), true);
    assert.equal(f.map.has('iptv_settings'), false);
    configureAccountScope(null);
});

test('interrupted return is verified early, but expired or invalid-clock credentials are never decrypted or sent', async t => {
    const f = await application(t);
    await f.login('provider-a.invalid');
    const original = f.scope().capture();
    assert.equal((await f.setStyle()).ok, true);
    assert.equal(f.auth.logout({ clearCredentials: true }), true);
    const set = f.storage.setItem;
    let interrupt = true;
    f.storage.setItem = (key, value) => {
        if (interrupt && key === 'iptv_account_retention' && JSON.parse(value).records.length === 0) {
            throw new Error('interrupted after installing envelope');
        }
        set(key, value);
    };
    await assert.rejects(f.login('provider-a.invalid'));
    assert.notEqual(JSON.parse(f.map.get('iptv_settings')).accountSession.activationId, original.activationId);
    const pending = f.map.get('iptv_account_retention');
    const interruptedEnvelope = f.map.get('iptv_settings');
    const calls = f.calls();
    const decryptions = f.decryptions();
    for (const invalidTime of [NaN, 999]) {
        f.now(invalidTime);
        f.restart();
        assert.equal(await f.start(), null);
        assert.equal(f.calls(), calls);
        assert.equal(f.decryptions(), decryptions);
        assert.equal(f.Settings.validate().valid, false);
    }

    interrupt = false;
    f.now(1000 + RETENTION_MS - 1);
    f.restart();
    assert.ok(await f.start());
    assert.equal(f.scope().capture().ownerId, original.ownerId);
    assert.equal(f.style(), true);
    assert.equal(f.map.get('iptv_settings'), interruptedEnvelope);

    f.map.set('iptv_account_retention', pending);
    const remove = f.storage.removeItem;
    f.storage.removeItem = key => {
        if (key === 'iptv_settings') throw new Error('denied');
        remove(key);
    };
    f.now(1000 + RETENTION_MS);
    const earlyCalls = f.calls();
    const earlyDecryptions = f.decryptions();
    f.restart();
    assert.equal(await f.start(), null);
    assert.equal(f.calls(), earlyCalls);
    assert.equal(f.decryptions(), earlyDecryptions);
    assert.equal(f.Settings.validate().valid, false);
    assert.equal(f.map.get('iptv_settings'), interruptedEnvelope);
});

test('readable expiry journal write denial quarantines only the expired owner and preserves another owner’s startup', async t => {
    const f = await application(t);
    await f.login('provider-a.invalid');
    const a = f.scope().capture();
    assert.equal((await f.setStyle()).ok, true);
    assert.equal(f.auth.logout({ clearCredentials: true }), true);
    await f.login('provider-b.invalid');
    const b = f.scope().capture();
    const library = f.scope().bridge.appearanceLibrary;
    library.preview(library.list()[0].id);
    assert.equal((await library.copy()).ok, true);
    const credentials = f.map.get('iptv_settings');
    f.now(1000 + RETENTION_MS);
    const set = f.storage.setItem;
    let failState = 'deleting';
    f.storage.setItem = (key, value) => {
        if (key === 'iptv_account_retention' && (JSON.parse(value).records[0]?.state ?? 'removed') === failState) {
            throw new Error('denied');
        }
        set(key, value);
    };
    f.restart();
    assert.ok(await f.start());
    assert.equal(f.scope().capture().ownerId, b.ownerId);
    assert.equal(f.map.get('iptv_settings'), credentials);
    assert.equal(f.map.has('iptv_appearance.' + a.styleId), true);
    assert.deepEqual(f.scope().bridge.appearanceLibrary.list(), []);
    f.now(1000 + RETENTION_MS - 1);
    assert.deepEqual(f.scope().bridge.appearanceLibrary.list(), []);
    f.now(1000 + RETENTION_MS);
    failState = 'removed';
    f.restart();
    assert.ok(await f.start());
    assert.equal(f.scope().capture().ownerId, b.ownerId);
    assert.equal(f.map.get('iptv_settings'), credentials);
    assert.equal(f.map.has('iptv_appearance.' + a.styleId), false);
    assert.equal(f.style(), true);

    const read = f.storage.getItem;
    f.storage.getItem = key => {
        if (key === 'iptv_account_retention') throw new Error('unreadable');
        return read(key);
    };
    const calls = f.calls();
    const decryptions = f.decryptions();
    f.restart();
    assert.equal(await f.start(), null);
    assert.equal(f.calls(), calls);
    assert.equal(f.decryptions(), decryptions);
});

for (const pendingWork of ['association lookup', 'credential staging']) {
    test('expiry during ' + pendingWork + ' starts fresh using the same verified response', async t => {
        const f = await application(t);
        await f.login('provider-a.invalid');
        const a = f.scope().capture();
        assert.equal((await f.setStyle()).ok, true);
        assert.equal(f.auth.logout({ clearCredentials: true }), true);
        f.now(1000 + RETENTION_MS - 1);
        const crossDeadline = () => f.now(1000 + RETENTION_MS);
        const scope = f.scope();
        if (pendingWork === 'association lookup') {
            const resolve = scope.resolve.bind(scope);
            t.mock.method(scope, 'resolve', async (...args) => {
                const identity = await resolve(...args);
                crossDeadline();
                return identity;
            });
        } else f.interceptEncryption(crossDeadline);
        const calls = f.calls();
        await f.login('provider-a.invalid');
        assert.equal(f.calls(), calls + 1);
        assert.notEqual(f.scope().capture().ownerId, a.ownerId);
        assert.equal(f.style(), false);
        assert.equal(f.map.has('iptv_appearance.' + a.styleId), false);
    });
}

test('foreground maintenance replaces the previous timer and backs off a denied overdue purge', async () => {
    const { createRetentionMaintenance } = await import('../src/integrations/settings/DataActions.js');
    let now = 1000;
    let deadline = 1200;
    let pendingPurge = false;
    let refreshes = 0;
    const timers = new Map();
    const maintenance = createRetentionMaintenance({
        retention: { recover: () => ({ ok: true, pendingPurge }), nextDeadline: () => deadline },
        clock: () => now,
        refreshPreview: () => { ++refreshes; },
        schedule(callback, delay) {
            const id = Symbol();
            timers.set(id, { callback, delay });
            return id;
        },
        cancel: id => timers.delete(id),
    });
    maintenance.run();
    const [backgroundTimer] = timers.keys();
    assert.deepEqual(Array.from(timers.values(), timer => timer.delay), [200]);
    now = 1300;
    pendingPurge = true;
    maintenance.run();
    assert.equal(timers.has(backgroundTimer), false);
    assert.deepEqual(Array.from(timers.values(), timer => timer.delay), [60_000]);
    assert.equal(refreshes, 2);
    pendingPurge = false;
    deadline = null;
    maintenance.run();
    assert.equal(timers.size, 0);
});

test('denied legacy appearance migration keeps verified legacy proof available on restart', async t => {
    const f = await application(t, { legacyPreferences: (_binding, ui) => ({ highContrast: ui.highContrast }) });
    const envelope = {
        _version: 2, server: { host: 'provider-a.invalid', port: '80', useSSL: false },
        credentials: 'untouched-legacy-ciphertext', ui: { highContrast: true },
    };
    const serialized = JSON.stringify(envelope);
    f.map.set('iptv_settings', serialized);
    const set = f.storage.setItem;
    let deny = true;
    f.storage.setItem = (key, value) => {
        if (deny && key.startsWith('iptv_appearance.')) throw new Error('appearance write denied');
        set(key, value);
    };
    assert.equal(await f.start(), null);
    assert.equal(f.auth.isAuthenticated(), false);
    const afterFailure = f.map.get('iptv_settings');
    deny = false;
    f.restart();
    assert.ok(await f.start());
    assert.equal(f.style(), true);
    assert.equal(afterFailure, serialized);
    assert.equal(JSON.parse(f.map.get('iptv_settings')).credentials, envelope.credentials);
    assert.equal(f.auth.logout({ clearCredentials: true }), true);
});

test('an already pending purge retries after clock rollback without deleting ahead of logout', async () => {
    const { createRetentionMaintenance } = await import('../src/integrations/settings/DataActions.js');
    const f = fixture();
    f.retention.begin(f.original);
    f.retention.recover();
    f.time(1000 + RETENTION_MS);
    const purge = f.port.purge;
    f.port.purge = () => false;
    assert.equal(f.retention.recover().pendingPurge, true);
    assert.equal(f.records()[0].state, 'deleting');
    let now = 999;
    f.time(now);
    f.port.purge = purge;
    let delay;
    let retry;
    const maintenance = createRetentionMaintenance({
        retention: f.restart(), clock: () => now, refreshPreview() {},
        schedule(callback, ms) { retry = callback; delay = ms; },
        cancel() { delay = undefined; },
    });
    maintenance.run();
    assert.deepEqual(f.purged, []);
    assert.equal(f.records()[0].state, 'deleting');
    assert.equal(delay, 60_000);
    now = 1001;
    f.time(now);
    retry();
    assert.deepEqual(f.purged, []);
    assert.equal(delay, 60_000);
    now = 1000 + RETENTION_MS;
    f.time(now);
    retry();
    assert.deepEqual(f.purged.map(item => item.ownerId), [f.original.ownerId]);
    assert.deepEqual(f.records(), []);
    assert.equal(delay, undefined);
});

test('manual retry completes the verified legacy upgrade in the same process and a different claimant cannot consume it', async t => {
    const f = await application(t, { legacyPreferences: (_binding, ui) => ({ highContrast: ui.highContrast }) });
    const envelope = {
        _version: 2, server: { host: 'provider-a.invalid', port: '80', useSSL: false },
        credentials: 'untouched-legacy-ciphertext', ui: { highContrast: true },
    };
    const serialized = JSON.stringify(envelope);
    f.map.set('iptv_settings', serialized);
    const set = f.storage.setItem;
    let deny = true;
    f.storage.setItem = (key, value) => {
        if (deny && key.startsWith('iptv_appearance.')) throw new Error('appearance write denied');
        set(key, value);
    };
    assert.equal(await f.start(), null);
    assert.equal(f.auth.isAuthenticated(), false);
    assert.equal(f.Settings.validate().valid, false);
    const originalDirectory = f.map.get('iptv_account_directory');
    await assert.rejects(f.login('provider-a.invalid'), /cannot load account preferences/i);
    assert.equal(f.map.get('iptv_settings'), serialized);
    assert.equal(f.auth.isAuthenticated(), false);
    deny = false;

    for (const attempt of [
        () => f.login('provider-b.invalid'),
        () => f.login('provider-a.invalid', 'different-account'),
    ]) {
        await assert.rejects(attempt, /unresolved local account data/i);
        assert.equal(f.map.get('iptv_settings'), serialized);
        assert.equal(f.map.get('iptv_account_directory'), originalDirectory);
        assert.equal(f.scope().bridge, null);
    }

    const calls = f.calls();
    await f.login('PROVIDER-A.invalid');
    assert.equal(f.calls(), calls + 1);
    assert.equal(f.style(), true);
    assert.deepEqual(JSON.parse(f.map.get('iptv_settings')).accountSession, f.scope().capture());
    assert.equal(f.auth.logout({ clearCredentials: true }), true);
    await f.login('provider-b.invalid');
    assert.equal(f.style(), false);
});

test('immediate scoped erasure survives a denied purge and removes the original while preserving a committed copy', async t => {
    const f = await application(t);
    await f.login('provider-a.invalid');
    const a = f.scope().capture();
    assert.equal((await f.setStyle()).ok, true);
    assert.equal(f.progress.saveImmediate('movie:7', 40, 100), true);
    assert.equal(f.auth.logout({ clearCredentials: true }), true);

    await f.login('provider-b.invalid');
    const b = f.scope().capture();
    const library = f.scope().bridge.appearanceLibrary;
    assert.equal(library.preview(library.list()[0].id).ok, true);
    assert.equal((await library.copy()).ok, true);
    assert.equal(f.auth.logout({ clearCredentials: true }), true);

    await f.login('provider-a.invalid');
    const pending = f.captureAccountGuard();
    const dataKey = 'iptv_account_data.' + a.ownerId;
    const aStyle = 'iptv_appearance.' + a.styleId;
    const bStyle = 'iptv_appearance.' + b.styleId;
    const copied = f.map.get(bStyle);
    const remove = f.storage.removeItem;
    f.storage.removeItem = key => {
        if (key === dataKey) throw new Error('Synthetic storage denial');
        remove(key);
    };
    assert.deepEqual(f.auth.eraseLocal(), { ok: false, retired: true });
    assert.equal(f.auth.hasPendingErase(), true);
    assert.equal(pending(), false);
    assert.equal(f.map.has('iptv_settings'), false);
    assert.equal(f.map.has(dataKey), true);
    assert.equal(f.map.get(bStyle), copied);
    assert.equal(f.scope().retention.donors(b).some(item => item.ownerId === a.ownerId), false);

    f.restart();
    assert.equal(await f.start(), null);
    assert.equal(f.auth.hasPendingErase(), true);
    f.storage.removeItem = remove;
    assert.equal(f.auth.retryLocalErase(), true);
    assert.equal(f.map.has(dataKey), false);
    assert.equal(f.map.has(aStyle), false);
    assert.equal(f.map.get(bStyle), copied);
    await f.login('provider-a.invalid');
    assert.notEqual(f.scope().capture().ownerId, a.ownerId);
    assert.equal(f.progress.get('movie:7'), null);
});

test('Login uses storage feedback rather than an erase retry when the retention journal was never readable', async t => {
    const f = await application(t);
    const { fixture } = await import('./helpers/SettingsDom.js');
    const { default: LoginPage } = await import('../src/pages/login/login.js');
    const login = new LoginPage();
    const { app } = fixture(t, { beforeCleanup: () => login.destroy() });
    const read = f.storage.getItem;
    let denied = true;
    f.storage.getItem = key => {
        if (denied && key === 'iptv_account_retention') throw new Error('Synthetic read denial');
        return read(key);
    };
    await login.mount(app);
    assert.equal(login._eraseRetry, undefined);
    assert.match(login._els.status.textContent, /storage could not be read/);
    assert.equal(f.auth.hasPendingErase(), null);
    denied = false;
    assert.equal(f.auth.retryLocalErase(), false);
});

test('persisted erase reports verified success after its initial journal readback was denied', async t => {
    const f = await application(t);
    await f.login('provider-a.invalid');
    const owner = f.scope().capture();
    f.progress.saveImmediate('movie:7', 20, 100);
    let denyReads = 0;
    const { getItem, setItem } = f.storage;
    f.storage.setItem = (key, value) => {
        setItem(key, value);
        if (key === 'iptv_account_retention' && JSON.parse(value).records.some(record => record.state === 'erasing')) {
            denyReads = 3;
        }
    };
    f.storage.getItem = key => {
        if (key === 'iptv_account_retention' && denyReads > 0) {
            denyReads--;
            throw new Error('Synthetic readback denial');
        }
        return getItem(key);
    };
    assert.deepEqual(f.auth.eraseLocal(), { ok: true, retired: true });
    assert.equal(f.map.has('iptv_account_data.' + owner.ownerId), false);
    assert.equal(f.auth.isAuthenticated(), false);
});

test('a real Login retry distinguishes an unavailable journal from a verified erase completion', async t => {
    const f = await application(t);
    await f.login('provider-a.invalid');
    f.progress.saveImmediate('movie:7', 20, 100);
    const owner = f.scope().capture();
    const { getItem, removeItem } = f.storage;
    const dataKey = 'iptv_account_data.' + owner.ownerId;
    let denied = true;
    f.storage.removeItem = key => {
        if (denied && key === dataKey) throw new Error('Synthetic deletion denial');
        removeItem(key);
    };
    assert.deepEqual(f.auth.eraseLocal(), { ok: false, retired: true });

    const { fixture } = await import('./helpers/SettingsDom.js');
    const { default: LoginPage } = await import('../src/pages/login/login.js');
    const login = new LoginPage();
    const { app } = fixture(t, { beforeCleanup: () => login.destroy() });
    await login.mount(app);
    assert.equal(login._eraseRetry, true);
    assert.match(login._els.status.textContent, /erasure is incomplete/);
    f.storage.getItem = key => {
        if (key === 'iptv_account_retention') throw new Error('Synthetic read denial');
        return getItem(key);
    };
    await login._handleLogin();
    assert.match(login._els.status.textContent, /storage could not be read/);
    assert.equal(login._eraseRetry, true);
    assert.equal(f.map.has(dataKey), true);

    denied = false;
    f.storage.getItem = getItem;
    await login._handleLogin();
    assert.match(login._els.status.textContent, /Local account data erased/);
    assert.equal(login._eraseRetry, false);
    assert.equal(f.map.has(dataKey), false);
});

const savedLegacyAccount = JSON.stringify({
    _version: 2, server: { host: 'provider-a.invalid', port: '80', useSSL: false },
    credentials: 'untouched-legacy-ciphertext', ui: { highContrast: true },
});

const legacyMovie = (id, host = 'provider-a.invalid') => ({
    id: 'movie:' + id, contentId: String(id), contentType: 'movie', name: 'Sample movie',
    url: 'http://' + host + ':80/movie/test-account/test-secret/' + id + '.mp4',
});

test('Splash restores proven legacy history while quarantining shared favorites through logout and expiry', async t => {
    const f = await application(t);
    const { default: history } = await import('../src/services/WatchHistoryService.js');
    const { default: favourites } = await import('../src/services/FavouritesService.js');
    const shared = JSON.stringify([
        { id: 7, type: 'live', name: 'Sample channel', thumbnail: '', meta: '', addedAt: 12 },
        { id: 'movie:7', type: 'movie', name: 'Sample movie: Part 1',
            thumbnail: 'https://image.tmdb.org/t/p/w500/abcdefghijklmnopqrstuvw.jpg', addedAt: 15 },
    ]);
    f.map.set('iptv_settings', savedLegacyAccount);
    f.map.set('iptv_watch_history', JSON.stringify([legacyMovie(7)]));
    f.map.set('iptv_favourites', shared);
    assert.ok(await f.start());
    const a = f.scope().capture();
    const key = 'iptv_account_data.' + a.ownerId;
    assert.equal(history.getById('movie:7').reference.ownerId, a.ownerId);
    assert.equal(JSON.parse(f.map.get('iptv_settings')).credentials, JSON.parse(savedLegacyAccount).credentials);
    assert.doesNotMatch(f.map.get(key), /test-secret|provider-a/);
    assert.equal(f.map.has('iptv_watch_history'), false);
    assert.deepEqual(favourites.getAll(), []);
    const installed = f.map.get(key);
    f.restart();
    assert.ok(await f.start());
    assert.equal(f.map.get(key), installed);
    assert.ok(history.getById('movie:7'));

    assert.equal(f.auth.logout({ clearCredentials: true }), true);
    assert.equal(f.map.has('iptv_settings'), false);
    assert.equal(f.map.get('iptv_favourites'), shared);
    await f.login('provider-a.invalid');
    assert.equal(f.scope().capture().ownerId, a.ownerId);
    assert.ok(history.getById('movie:7'));
    assert.equal(f.auth.logout({ clearCredentials: true }), true);
    await f.login('provider-b.invalid');
    assert.notEqual(f.scope().capture().ownerId, a.ownerId);
    assert.deepEqual(history.getRecent(), []);
    assert.deepEqual(favourites.getAll(), []);
    f.now(1000 + RETENTION_MS);
    assert.equal(f.auth.prepareAccountAccess(), true);
    assert.equal(f.map.has(key), false);
    assert.equal(f.map.get('iptv_favourites'), shared);
    assert.equal(f.auth.eraseLocal().ok, true);
    assert.equal(f.map.get('iptv_favourites'), shared);
});

test('same-owner manual retry merges newer proven legacy history into the interrupted upgrade', async t => {
    const f = await application(t);
    const { default: history } = await import('../src/services/WatchHistoryService.js');
    const sharedProgress = JSON.stringify({
        'movie:7': { currentTime: 7, duration: 100, percentage: 7, updatedAt: 123 },
    });
    f.map.set('iptv_settings', savedLegacyAccount);
    f.map.set('iptv_watch_history', JSON.stringify([legacyMovie(7)]));
    const set = f.storage.setItem;
    f.storage.setItem = (key, value) => {
        if (key === 'iptv_settings' && JSON.parse(value).accountSession) throw new Error('binding denied');
        set(key, value);
    };
    assert.equal(await f.start(), null);
    assert.equal(f.map.get('iptv_settings'), savedLegacyAccount);
    assert.equal(f.map.has('iptv_watch_history'), false);
    const dataKey = Array.from(f.map.keys()).find(key => key.startsWith('iptv_account_data.'));
    assert.equal(JSON.parse(f.map.get(dataKey)).revision, 1);
    f.storage.setItem = set;
    f.map.set('iptv_playback_progress', sharedProgress);
    f.map.set('iptv_watch_history', JSON.stringify([legacyMovie(8)]));

    await assert.rejects(f.login('provider-b.invalid'), /unresolved local account data/i);
    await f.login('PROVIDER-A.invalid');
    assert.equal(JSON.parse(f.map.get('iptv_settings')).credentials, JSON.parse(savedLegacyAccount).credentials);
    assert.deepEqual(history.getRecent().map(entry => entry.id).sort(), ['movie:7', 'movie:8']);
    assert.equal(f.progress.get('movie:7'), null);
    assert.equal(f.map.has('iptv_watch_history'), false);
    assert.equal(f.map.get('iptv_playback_progress'), sharedProgress);

    f.restart();
    assert.ok(await f.start());
    assert.deepEqual(history.getRecent().map(entry => entry.id).sort(), ['movie:7', 'movie:8']);
});

test('mixed history with unproven URLs stays in place and Splash sends redacted recovery feedback to Login', async t => {
    const f = await application(t);
    const { fixture } = await import('./helpers/SettingsDom.js');
    const { default: LoginPage } = await import('../src/pages/login/login.js');
    const { default: history } = await import('../src/services/WatchHistoryService.js');
    const mixed = JSON.stringify([legacyMovie(7), { ...legacyMovie(8, 'provider-b.invalid'),
        url: legacyMovie(8, 'provider-b.invalid').url + '?signature=synthetic-signature' }]);
    f.map.set('iptv_settings', savedLegacyAccount);
    f.map.set('iptv_watch_history', mixed);
    assert.equal(await f.start(), null);
    assert.equal(f.map.get('iptv_watch_history'), mixed);
    assert.equal(f.map.get('iptv_settings'), savedLegacyAccount);
    assert.deepEqual(history.getRecent(), []);

    const login = new LoginPage();
    const { app } = fixture(t, { beforeCleanup: () => login.destroy() });
    await login.mount(app);
    assert.match(login._els.status.textContent, /viewing data needs safe recovery/i);
    assert.doesNotMatch(login._els.status.textContent, /provider-|test-secret|synthetic-signature|https?:/);
    assert.equal(login._els.password.value, '');
    await assert.rejects(f.login('provider-a.invalid'), /requires safe recovery/);
    assert.equal(f.map.get('iptv_watch_history'), mixed);
    assert.equal(f.auth.isAuthenticated(), false);
});

test('a denied legacy read is a storage fault and an unsafe favorite never gets swept by logout or erase', async t => {
    const f = await application(t);
    await f.login('provider-a.invalid');
    const saved = f.map.get('iptv_settings');
    const journal = f.map.get('iptv_account_retention');
    const fav = JSON.stringify([{ id: 'movie:7', type: 'movie',
        thumbnail: 'https://image.tmdb.org/t/p/w500/abcdefghijklmnopqrstuvw.jpg?token=synthetic' }]);
    f.map.set('iptv_favourites', fav);
    assert.equal(f.auth.logout({ clearCredentials: true }), false);
    assert.equal(f.auth.eraseLocal().ok, false);
    assert.equal(f.map.get('iptv_settings'), saved);
    assert.equal(f.map.get('iptv_account_retention'), journal);
    assert.equal(f.map.get('iptv_favourites'), fav);
    assert.equal(f.auth.isAuthenticated(), true);

    const { getItem } = f.storage;
    f.storage.getItem = key => {
        if (key === 'iptv_favourites') throw new Error('synthetic read denial');
        return getItem(key);
    };
    f.restart();
    assert.equal(await f.start(), null);
    assert.match(f.auth.getRestoreError().message, /^Account migration could not be completed$/);
    assert.equal(f.map.get('iptv_favourites'), fav);
    f.storage.getItem = getItem;
    f.restart();
    assert.equal(await f.start(), null);
    assert.match(f.auth.getRestoreError().message, /^Legacy account data requires safe recovery$/);
    assert.equal(f.map.get('iptv_settings'), saved);
});

test('new history recovery can resume after denied retirement and checks proof again before retiring legacy data', async t => {
    const f = await application(t);
    const { default: history } = await import('../src/services/WatchHistoryService.js');
    f.map.set('iptv_settings', savedLegacyAccount);
    f.map.set('iptv_watch_history', JSON.stringify([legacyMovie(7)]));
    const { setItem, removeItem } = f.storage;
    f.storage.setItem = (key, value) => {
        if (key === 'iptv_settings') throw new Error('binding denied');
        setItem(key, value);
    };
    assert.equal(await f.start(), null);
    f.storage.setItem = setItem;

    const newHistory = JSON.stringify([legacyMovie(8)]);
    f.map.set('iptv_watch_history', newHistory);
    f.storage.removeItem = key => {
        if (key === 'iptv_watch_history') throw new Error('retirement denied');
        removeItem(key);
    };
    await assert.rejects(f.login('provider-a.invalid'), /migration could not be completed/);
    const key = Array.from(f.map.keys()).find(key => key.startsWith('iptv_account_upgrade.'));
    assert.ok(key);
    const pending = f.map.get(key);
    assert.equal(f.map.get('iptv_settings'), savedLegacyAccount);
    assert.equal(f.map.get('iptv_watch_history'), newHistory);

    f.storage.removeItem = removeItem;
    f.restart();
    f.denyLogin(true);
    assert.equal(await f.start(), null);
    assert.equal(f.map.get(key), pending);
    assert.equal(f.map.get('iptv_watch_history'), newHistory);
    f.denyLogin(false);
    f.restart();
    assert.ok(await f.start());
    assert.equal(f.map.has(key), false);
    assert.equal(f.map.has('iptv_watch_history'), false);
    assert.deepEqual(history.getRecent().map(entry => entry.id).sort(), ['movie:7', 'movie:8']);
});

test('legacy re-entry after scoped history deletion or Save neither cannot resurrect shared history', async t => {
    const f = await application(t);
    const { default: history } = await import('../src/services/WatchHistoryService.js');
    const { createScopedViewingActions } = await import('../src/services/ScopedViewingData.js');
    f.map.set('iptv_settings', savedLegacyAccount);
    f.map.set('iptv_watch_history', JSON.stringify([legacyMovie(7)]));
    assert.ok(await f.start());
    const owner = f.scope().capture();
    const dataKey = 'iptv_account_data.' + owner.ownerId;
    const revisionOne = f.map.get(dataKey);
    const actions = createScopedViewingActions(f.scope());
    assert.deepEqual(actions.remove(actions.review('history', { scope: 'all' })), { ok: true, count: 1 });
    assert.equal((await f.scope().bridge.writer.commit({
        scope: 'account', expectedRevision: f.scope().bridge.reader.getSnapshot().revisions.account,
        values: { 'privacy.record': 'save-neither' },
    })).ok, true);
    const revisionTwo = f.map.get(dataKey);

    for (const data of [revisionTwo, revisionOne]) {
        // Model an older reader overwriting the credential envelope and adding history.
        // The second iteration independently exercises the policy with revision 1.
        f.map.set(dataKey, data);
        f.map.set('iptv_settings', savedLegacyAccount);
        const legacy = JSON.stringify([legacyMovie(7), legacyMovie(8)]);
        f.map.set('iptv_watch_history', legacy);
        f.restart();
        assert.equal(await f.start(), null);
        assert.equal(f.map.get(dataKey), data);
        assert.equal(f.map.get('iptv_watch_history'), legacy);
        assert.deepEqual(history.getRecent(), []);
    }
});

test('an unsafe companion record blocks a fresh upgrade before proved legacy history is retired', async t => {
    const f = await application(t);
    const history = JSON.stringify([legacyMovie(7)]);
    const favourites = JSON.stringify([{ id: 'movie:8', type: 'movie', thumbnail: 'https://example.invalid/media?token=sample' }]);
    f.map.set('iptv_settings', savedLegacyAccount);
    f.map.set('iptv_watch_history', history);
    f.map.set('iptv_favourites', favourites);
    assert.equal(await f.start(), null);
    assert.equal(f.map.get('iptv_watch_history'), history);
    assert.equal(f.map.get('iptv_favourites'), favourites);
    assert.equal(f.map.get('iptv_settings'), savedLegacyAccount);
    assert.equal(Array.from(f.map.keys()).some(key => key.startsWith('iptv_account_data.')), false);
});

test('expiry never revives an obsolete unbound envelope or authenticates its stored credentials', async t => {
    const f = await application(t);
    f.map.set('iptv_settings', savedLegacyAccount);
    assert.ok(await f.start());
    const owner = f.scope().capture();
    assert.equal(f.auth.logout({ clearCredentials: true }), true);

    // Simulate an obsolete reader persisting data while this owner was retained.
    const history = JSON.stringify([legacyMovie(7)]);
    f.map.set('iptv_settings', savedLegacyAccount);
    f.map.set('iptv_watch_history', history);
    f.now(1000 + RETENTION_MS);
    const activity = [f.decryptions(), f.calls()];
    f.restart();
    assert.equal(await f.start(), null);
    assert.deepEqual([f.decryptions(), f.calls()], activity);
    assert.equal(f.map.has('iptv_account_data.' + owner.ownerId), false);
    assert.equal(f.map.get('iptv_settings'), savedLegacyAccount);
    assert.equal(f.map.get('iptv_watch_history'), history);
    assert.match(f.auth.getRestoreError().message, /requires safe recovery/);
    await assert.rejects(f.login('provider-a.invalid'), /requires safe recovery/);
    assert.deepEqual([f.decryptions(), f.calls()], activity);
    assert.equal(f.auth.isAuthenticated(), false);
});

test('recovery restages changed, fully proven history after the older reader writes across a pending retirement', async t => {
    const f = await application(t);
    const { default: history } = await import('../src/services/WatchHistoryService.js');
    const { removeItem } = f.storage;
    let deny = true;
    f.storage.removeItem = key => {
        if (deny && key === 'iptv_watch_history') throw new Error('retirement denied');
        removeItem(key);
    };
    f.map.set('iptv_settings', savedLegacyAccount);
    f.map.set('iptv_watch_history', JSON.stringify([legacyMovie(7)]));
    assert.equal(await f.start(), null);
    const key = Array.from(f.map.keys()).find(key => key.startsWith('iptv_account_upgrade.'));
    assert.equal(JSON.parse(f.map.get(key)).snapshot.revision, 1);
    f.map.set('iptv_watch_history', JSON.stringify([legacyMovie(8)]));
    f.restart();
    await assert.rejects(f.login('provider-b.invalid'), /unresolved local account data/i);
    assert.equal(await f.start(), null);
    assert.equal(JSON.parse(f.map.get(key)).snapshot.revision, 2);
    f.map.set('iptv_watch_history', JSON.stringify([legacyMovie(9)]));
    deny = false;
    f.restart();
    assert.ok(await f.start());
    assert.deepEqual(history.getRecent().map(entry => entry.id).sort(), ['movie:7', 'movie:8', 'movie:9']);
    assert.equal(f.map.has('iptv_watch_history'), false);
});

test('an empty interrupted first snapshot can recover its first legacy watch across repeated binding denial', async t => {
    const f = await application(t);
    const { default: history } = await import('../src/services/WatchHistoryService.js');
    const favorites = JSON.stringify([{ id: 7, type: 'live', name: 'Sample channel' }]);
    f.map.set('iptv_settings', savedLegacyAccount);
    f.map.set('iptv_favourites', favorites);
    const { setItem } = f.storage;
    let deny = true;
    f.storage.setItem = (key, value) => {
        if (deny && key === 'iptv_settings') throw new Error('binding denied');
        setItem(key, value);
    };
    assert.equal(await f.start(), null);
    const key = Array.from(f.map.keys()).find(key => key.startsWith('iptv_account_data.'));
    const oldRecord = JSON.parse(f.map.get(key));
    assert.deepEqual(oldRecord.collections, {});
    // Simulate an installed snapshot from the prior release with no repair provenance.
    delete oldRecord.legacyUpgradeRevision;
    f.map.set(key, JSON.stringify(oldRecord));

    f.map.set('iptv_watch_history', JSON.stringify([legacyMovie(7)]));
    f.restart();
    assert.equal(await f.start(), null);
    assert.equal(f.map.has('iptv_watch_history'), false);
    assert.equal(f.map.get('iptv_settings'), savedLegacyAccount);
    f.map.set('iptv_watch_history', JSON.stringify([legacyMovie(8)]));
    f.restart();
    f.denyLogin(true);
    assert.equal(await f.start(), null);
    assert.equal(f.map.has('iptv_watch_history'), true);
    f.denyLogin(false);
    deny = false;
    f.restart();
    assert.ok(await f.start());
    assert.deepEqual(history.getRecent().map(entry => entry.id).sort(), ['movie:7', 'movie:8']);
    assert.equal(f.map.get('iptv_favourites'), favorites);
});

test('a pending first journal cannot install or retire history after recording becomes disallowed', async t => {
    const f = await application(t);
    const original = JSON.stringify([legacyMovie(7)]);
    f.map.set('iptv_settings', savedLegacyAccount);
    f.map.set('iptv_watch_history', original);
    const { setItem } = f.storage;
    f.storage.setItem = (key, value) => {
        if (key.startsWith('iptv_account_data.')) throw new Error('account write denied');
        setItem(key, value);
    };
    assert.equal(await f.start(), null);
    const key = Array.from(f.map.keys()).find(key => key.startsWith('iptv_account_upgrade.'));
    const { createHash } = await import('node:crypto');
    const { journalDigest, ...legacy } = JSON.parse(f.map.get(key));
    const { snapshot } = legacy;
    delete snapshot.legacyUpgradeRevision;
    const journal = JSON.stringify({ ...legacy, journalDigest: createHash('sha256').update(JSON.stringify(legacy)).digest('hex') });
    f.map.set(key, journal);
    f.storage.setItem = setItem;
    for (const privacy of ['save-neither', 'progress-only']) {
        f.map.set('iptv_preferences.account.' + snapshot.ownerId, JSON.stringify({
            version: 1, revision: 1, ownerId: snapshot.ownerId, values: { 'privacy.record': privacy },
        }));
        f.restart();
        assert.equal(await f.start(), null);
        assert.equal(f.map.get(key), journal);
        assert.equal(f.map.get('iptv_watch_history'), original);
        assert.equal(f.map.has('iptv_account_data.' + snapshot.ownerId), false);
    }
});

test('verified legacy history keeps credential-bearing display text out of the journal and scoped data', async t => {
    const f = await application(t);
    f.map.set('iptv_settings', savedLegacyAccount);
    f.map.set('iptv_watch_history', JSON.stringify([{
        ...legacyMovie(7), name: 'test-secret', meta: 'Playback password=synthetic-display-credential',
        seriesName: 'authorization: Bearer synthetic-display-token',
    }]));
    const { setItem } = f.storage;
    f.storage.setItem = (key, value) => {
        if (key.startsWith('iptv_account_data.')) throw new Error('account write denied');
        setItem(key, value);
    };
    assert.equal(await f.start(), null);
    const key = Array.from(f.map.keys()).find(key => key.startsWith('iptv_account_upgrade.'));
    assert.doesNotMatch(f.map.get(key), /test-secret|synthetic-display-/);
    f.storage.setItem = setItem;
    f.restart();
    assert.ok(await f.start());
    assert.doesNotMatch(f.map.get('iptv_account_data.' + f.scope().capture().ownerId), /test-secret|synthetic-display-/);
});

test('a denied verified binding gives Login a redacted storage error', async t => {
    const f = await application(t);
    f.map.set('iptv_settings', savedLegacyAccount);
    const { setItem } = f.storage;
    f.storage.setItem = (key, value) => {
        if (key === 'iptv_settings') throw new Error('synthetic binding failure');
        setItem(key, value);
    };
    assert.equal(await f.start(), null);
    assert.match(f.auth.getRestoreError()?.message ?? '', /Cannot save verified connection/);
    assert.equal(f.map.get('iptv_settings'), savedLegacyAccount);
});

test('an old journal containing a credential field stays quarantined before any owner data is installed', async t => {
    const f = await application(t);
    const { createHash } = await import('node:crypto');
    const original = JSON.stringify([legacyMovie(7)]);
    f.map.set('iptv_settings', savedLegacyAccount);
    f.map.set('iptv_watch_history', original);
    const { setItem } = f.storage;
    f.storage.setItem = (key, value) => {
        if (key.startsWith('iptv_account_data.')) throw new Error('account write denied');
        setItem(key, value);
    };
    assert.equal(await f.start(), null);
    const key = Array.from(f.map.keys()).find(key => key.startsWith('iptv_account_upgrade.'));
    const { journalDigest, ...legacy } = JSON.parse(f.map.get(key));
    delete legacy.snapshot.legacyUpgradeRevision;
    legacy.snapshot.collections.history[0].meta = 'access_token=synthetic-legacy';
    const journal = JSON.stringify({ ...legacy, journalDigest: createHash('sha256').update(JSON.stringify(legacy)).digest('hex') });
    f.map.set(key, journal);
    f.storage.setItem = setItem;
    f.restart();
    assert.equal(await f.start(), null);
    assert.match(f.auth.getRestoreError().message, /requires safe recovery/);
    assert.equal(f.map.get(key), journal);
    assert.equal(f.map.get('iptv_watch_history'), original);
    assert.equal(f.map.has('iptv_account_data.' + legacy.snapshot.ownerId), false);
});

test('verified binding readback denial reports storage guidance and resumes after restart', async t => {
    const f = await application(t);
    const { default: history } = await import('../src/services/WatchHistoryService.js');
    const { setItem, getItem } = f.storage;
    let deny = false;
    f.map.set('iptv_settings', savedLegacyAccount);
    f.map.set('iptv_watch_history', JSON.stringify([legacyMovie(7)]));
    f.storage.setItem = (key, value) => {
        setItem(key, value);
        if (key === 'iptv_settings') deny = true;
    };
    f.storage.getItem = key => {
        if (deny && key === 'iptv_settings') throw new Error('synthetic binding readback denied');
        return getItem(key);
    };
    assert.equal(await f.start(), null);
    assert.match(f.auth.getRestoreError()?.message ?? '', /Cannot save verified connection/);
    assert.equal(JSON.parse(f.map.get('iptv_settings')).credentials, JSON.parse(savedLegacyAccount).credentials);
    assert.deepEqual(history.getRecent(), []);
    f.storage.setItem = setItem;
    f.storage.getItem = getItem;
    f.restart();
    assert.ok(await f.start());
    assert.ok(history.getById('movie:7'));
    const data = JSON.parse(f.map.get('iptv_account_data.' + f.scope().capture().ownerId));
    assert.equal(data.legacyUpgradeComplete, true);
    assert.equal(data.legacyUpgradeRevision, undefined);
});

test('privacy changing during credential binding still blocks history publication', async t => {
    const f = await application(t);
    const { default: history } = await import('../src/services/WatchHistoryService.js');
    f.map.set('iptv_settings', savedLegacyAccount);
    f.map.set('iptv_watch_history', JSON.stringify([legacyMovie(7)]));
    const { setItem } = f.storage;
    f.storage.setItem = (key, value) => {
        setItem(key, value);
        if (key !== 'iptv_settings') return;
        const { ownerId } = JSON.parse(value).accountSession;
        setItem('iptv_preferences.account.' + ownerId, JSON.stringify({
            version: 1, ownerId, revision: 1, values: { 'privacy.record': 'save-neither' },
        }));
    };
    assert.equal(await f.start(), null);
    assert.match(f.auth.getRestoreError()?.message ?? '', /requires safe recovery/);
    assert.equal(f.auth.isAuthenticated(), false);
    assert.deepEqual(history.getRecent(), []);
    f.storage.setItem = setItem;
    f.restart();
    assert.equal(await f.start(), null);
    assert.deepEqual(history.getRecent(), []);
});

test('a staged-only history entry never returns after the legacy reader clears or removes its original', async t => {
    for (const legacy of ['[]', null]) {
        await t.test(legacy === null ? 'removed key' : 'empty array', async sub => {
            const f = await application(sub);
            const { default: history } = await import('../src/services/WatchHistoryService.js');
            const { setItem } = f.storage;
            f.map.set('iptv_settings', savedLegacyAccount);
            f.map.set('iptv_watch_history', JSON.stringify([legacyMovie(7)]));
            f.storage.setItem = (key, value) => {
                if (key.startsWith('iptv_account_data.')) throw new Error('snapshot denied');
                setItem(key, value);
            };
            assert.equal(await f.start(), null);
            assert.equal(Array.from(f.map.keys()).some(key => key.startsWith('iptv_account_data.')), false);
            assert.equal(Array.from(f.map.keys()).some(key => key.startsWith('iptv_account_upgrade.')), true);
            if (legacy === null) f.map.delete('iptv_watch_history');
            else f.map.set('iptv_watch_history', legacy);
            f.storage.setItem = setItem;
            f.restart();
            assert.ok(await f.start());
            assert.deepEqual(history.getRecent(), []);
            assert.equal(f.map.has('iptv_watch_history'), false);
        });
    }
});

test('clearing legacy history during a staged repair preserves only previously installed scoped history', async t => {
    for (const legacy of ['[]', null]) {
        await t.test(legacy === null ? 'removed key' : 'empty array', async sub => {
            const f = await application(sub);
            const { default: history } = await import('../src/services/WatchHistoryService.js');
            const { setItem } = f.storage;
            f.map.set('iptv_settings', savedLegacyAccount);
            f.map.set('iptv_watch_history', JSON.stringify([legacyMovie(7)]));
            f.storage.setItem = (key, value) => {
                if (key === 'iptv_settings') throw new Error('binding denied');
                setItem(key, value);
            };
            assert.equal(await f.start(), null);
            f.map.set('iptv_watch_history', JSON.stringify([legacyMovie(8)]));
            f.storage.setItem = (key, value) => {
                if (key.startsWith('iptv_account_data.')) throw new Error('repair write denied');
                setItem(key, value);
            };
            await assert.rejects(f.login('provider-a.invalid'), /migration could not be completed/);
            if (legacy === null) f.map.delete('iptv_watch_history');
            else f.map.set('iptv_watch_history', legacy);
            f.storage.setItem = setItem;
            f.restart();
            assert.ok(await f.start());
            assert.deepEqual(history.getRecent().map(entry => entry.id), ['movie:7']);
        });
    }
});

test('legacy quarantine blocks credential text and duplicate fields during scoped teardown', async t => {
    const f = await application(t);
    await f.login('provider-a.invalid');
    const saved = f.map.get('iptv_settings');
    for (const favorites of [
        JSON.stringify([{ id: 'live:7', type: 'live', name: 'test-secret' }]),
        '[{"id":"live:7","type":"live","thumbnail":"https://provider-b.invalid/signed?token=synthetic","thumbnai\\u006c":""}]',
    ]) {
        f.map.set('iptv_favourites', favorites);
        assert.equal(f.auth.logout({ clearCredentials: true }), false);
        assert.equal(f.auth.eraseLocal().ok, false);
        assert.equal(f.auth.isAuthenticated(), true);
        assert.equal(f.map.get('iptv_settings'), saved);
        assert.equal(f.map.get('iptv_favourites'), favorites);
    }
});

test('legacy quarantine checks the prior password during an unbound credential rotation', async t => {
    const f = await application(t);
    const { setItem } = f.storage;
    const favorites = JSON.stringify([{ id: 'live:7', type: 'live', meta: 'test-secret' }]);
    f.map.set('iptv_settings', savedLegacyAccount);
    f.storage.setItem = (key, value) => {
        if (key === 'iptv_settings') throw new Error('binding denied');
        setItem(key, value);
    };
    assert.equal(await f.start(), null);
    f.storage.setItem = setItem;
    f.map.set('iptv_favourites', favorites);
    await assert.rejects(f.auth.login('provider-a.invalid', '80', 'test-account', 'rotated-synthetic'), /requires safe recovery/);
    assert.equal(f.map.get('iptv_settings'), savedLegacyAccount);
    assert.equal(f.map.get('iptv_favourites'), favorites);
});

test('verified-looking history with a shadowed playback URL stays untouched', async t => {
    const f = await application(t);
    f.map.set('iptv_settings', savedLegacyAccount);
    const shadowed = JSON.stringify([legacyMovie(7)]).replace('"url":',
        '"url":"https://provider-b.invalid/signed?token=synthetic","url":');
    f.map.set('iptv_watch_history', shadowed);
    assert.equal(await f.start(), null);
    assert.match(f.auth.getRestoreError().message, /requires safe recovery/);
    assert.equal(f.map.get('iptv_watch_history'), shadowed);
    assert.equal(Array.from(f.map.keys()).some(key => key.startsWith('iptv_account_data.')), false);
});

test('an old empty-array upgrade can recover a first watch without reopening a scoped deletion', async t => {
    const f = await application(t);
    const { default: history } = await import('../src/services/WatchHistoryService.js');
    const { setItem } = f.storage;
    f.map.set('iptv_settings', savedLegacyAccount);
    f.map.set('iptv_watch_history', '[]');
    f.storage.setItem = (key, value) => {
        if (key === 'iptv_settings') throw new Error('binding denied');
        setItem(key, value);
    };
    assert.equal(await f.start(), null);
    const key = Array.from(f.map.keys()).find(key => key.startsWith('iptv_account_data.'));
    const { legacyUpgradeRevision, ...prior } = JSON.parse(f.map.get(key));
    assert.deepEqual(prior.collections, { history: [] });
    f.map.set(key, JSON.stringify(prior));
    f.map.set('iptv_watch_history', JSON.stringify([legacyMovie(7)]));
    f.storage.setItem = setItem;
    f.restart();
    assert.ok(await f.start());
    assert.ok(history.getById('movie:7'));
});

test('quarantine credential checks leave unrelated numeric media IDs and timestamps usable', async t => {
    const f = await application(t);
    const favorites = JSON.stringify([{ id: 7, type: 'live', name: 'Sample channel', addedAt: 123456 }]);
    const progress = JSON.stringify({ 'movie:7': { currentTime: 7, duration: 100, percentage: 7, updatedAt: 123456 } });
    f.map.set('iptv_favourites', favorites);
    f.map.set('iptv_playback_progress', progress);
    await f.auth.login('provider-a.invalid', '80', '7', '123456');
    assert.equal(f.auth.logout({ clearCredentials: true }), true);
    assert.equal(f.map.get('iptv_favourites'), favorites);
    assert.equal(f.map.get('iptv_playback_progress'), progress);
});

function legacyEpisode(id, season, episodeIdx, lastWatchedAt, addedAt) {
    return {
        id: 'series:12', contentId: String(id), seriesId: '12', season: String(season), episodeIdx,
        episodeNumber: episodeIdx + 1, contentType: 'episode', name: 'Episode ' + id, seriesName: 'Sample series',
        url: 'http://provider-a.invalid:80/series/test-account/test-secret/' + id + '.mp4',
        lastWatchedAt, addedAt,
    };
}

test('pending history retirement advances an existing series after a later verified watch', async t => {
    const f = await application(t);
    const { default: history } = await import('../src/services/WatchHistoryService.js');
    const { removeItem } = f.storage;
    f.map.set('iptv_settings', savedLegacyAccount);
    f.map.set('iptv_watch_history', JSON.stringify([legacyEpisode(3, 2, 2, 200, 100)]));
    f.storage.removeItem = key => {
        if (key === 'iptv_watch_history') throw new Error('retirement denied');
        removeItem(key);
    };
    assert.equal(await f.start(), null);
    const dataKey = Array.from(f.map.keys()).find(key => key.startsWith('iptv_account_data.'));
    assert.equal(JSON.parse(f.map.get(dataKey)).collections.history[0].contentId, '3');

    const latest = JSON.stringify([legacyEpisode(7, 2, 6, 400, 350)]);
    f.map.set('iptv_watch_history', latest);
    f.restart();
    assert.equal(await f.start(), null);
    assert.equal(f.map.get('iptv_watch_history'), latest);
    assert.equal(JSON.parse(f.map.get(dataKey)).collections.history[0].contentId, '7');
    f.storage.removeItem = removeItem;
    f.restart();
    assert.ok(await f.start());
    const entry = history.getById('series:12');
    assert.equal(entry.contentId, '7');
    assert.equal(entry.addedAt, 100);
    assert.equal(entry.lastWatchedAt, 400);
    assert.equal(entry.getProgressKey(), 'episode:12:2:7');
    assert.equal(entry.getPlaybackUrl(), legacyEpisode(7, 2, 6, 400, 350).url);
    assert.equal(f.map.has('iptv_watch_history'), false);
});

test('ordinary legacy repair keeps the furthest episode on replay and updates newer movie and Live cards', async t => {
    const f = await application(t);
    const { default: history } = await import('../src/services/WatchHistoryService.js');
    const { setItem } = f.storage;
    const live = {
        id: 'live:2', contentId: '2', contentType: 'live', name: 'Initial channel',
        url: 'http://provider-a.invalid:80/live/test-account/test-secret/2.m3u8', lastWatchedAt: 300, addedAt: 90,
    };
    const movie = { ...legacyMovie(8), name: 'Initial movie', lastWatchedAt: 280, addedAt: 80 };
    f.map.set('iptv_settings', savedLegacyAccount);
    f.map.set('iptv_watch_history', JSON.stringify([legacyEpisode(7, 2, 0, 200, 100), movie, live]));
    f.storage.setItem = (key, value) => {
        if (key === 'iptv_settings') throw new Error('binding denied');
        setItem(key, value);
    };
    assert.equal(await f.start(), null);
    assert.equal(f.map.has('iptv_watch_history'), false);
    f.storage.setItem = setItem;
    f.map.set('iptv_watch_history', JSON.stringify([
        { ...movie, name: 'Current movie', meta: 'Current detail', url: movie.url.replace('.mp4', '.mkv'), lastWatchedAt: 330, addedAt: 320 },
        { ...live, name: 'Current channel', url: live.url.replace('.m3u8', '.ts'), lastWatchedAt: 440, addedAt: 410 },
        legacyEpisode(3, 1, 8, 510, 450),
    ]));
    f.restart();
    assert.ok(await f.start());
    const entries = history.getRecent();
    assert.deepEqual(entries.map(entry => [entry.id, entry.name, entry.lastWatchedAt, entry.addedAt]), [
        ['series:12', 'Episode 7', 510, 100], ['live:2', 'Current channel', 440, 90], ['movie:8', 'Current movie', 330, 80],
    ]);
    assert.equal(entries[0].getProgressKey(), 'episode:12:2:7');
    assert.equal(entries[0].getPlaybackUrl(), legacyEpisode(7, 2, 0, 200, 100).url);
    assert.equal(entries[1].reference.extension, 'ts');
    assert.equal(entries[2].meta, 'Current detail');
    assert.match(entries[2].getPlaybackUrl(), /\.mkv$/);
    const data = JSON.parse(f.map.get('iptv_account_data.' + f.scope().capture().ownerId));
    assert.deepEqual(data.collections.history.map(entry => entry.id), ['series:12', 'live:2', 'movie:8']);
});

test('ambiguous matching series positions leave verified legacy bytes and installed history intact', async t => {
    const f = await application(t);
    const { setItem } = f.storage;
    f.map.set('iptv_settings', savedLegacyAccount);
    f.map.set('iptv_watch_history', JSON.stringify([legacyEpisode(3, 1, 2, 300, 100)]));
    f.storage.setItem = (key, value) => {
        if (key === 'iptv_settings') throw new Error('binding denied');
        setItem(key, value);
    };
    assert.equal(await f.start(), null);
    f.storage.setItem = setItem;
    const key = Array.from(f.map.keys()).find(key => key.startsWith('iptv_account_data.'));
    const before = f.map.get(key);
    const ambiguous = JSON.stringify([legacyEpisode(4, 1, 2, 400, 200)]);
    f.map.set('iptv_watch_history', ambiguous);
    f.restart();
    assert.equal(await f.start(), null);
    assert.equal(f.map.get('iptv_settings'), savedLegacyAccount);
    assert.equal(f.map.get('iptv_watch_history'), ambiguous);
    assert.equal(f.map.get(key), before);
});

test('same-length staged history requires fresh proof if older history changes before installation', async t => {
    for (const { label, staged, cleared = false } of [
        { label: 'changed episode', staged: legacyEpisode(7, 1, 6, 400, 100) },
        { label: 'changed metadata', staged: { ...legacyEpisode(3, 1, 2, 400, 100), name: 'New metadata' }, cleared: true },
        { label: 'changed recency', staged: legacyEpisode(3, 1, 2, 400, 100) },
    ]) {
        await t.test(label, async sub => {
            const f = await application(sub);
            const original = legacyEpisode(3, 1, 2, 200, 100);
            const { setItem } = f.storage;
            f.map.set('iptv_settings', savedLegacyAccount);
            f.map.set('iptv_watch_history', JSON.stringify([original]));
            f.storage.setItem = (key, value) => {
                if (key === 'iptv_settings') throw new Error('binding denied');
                setItem(key, value);
            };
            assert.equal(await f.start(), null);
            const dataKey = Array.from(f.map.keys()).find(key => key.startsWith('iptv_account_data.'));
            const installed = f.map.get(dataKey);
            f.map.set('iptv_watch_history', JSON.stringify([staged]));
            f.storage.setItem = (key, value) => {
                if (key === dataKey) throw new Error('repair write denied');
                setItem(key, value);
            };
            await assert.rejects(f.login('provider-a.invalid'), /migration could not be completed/);
            const journalKey = Array.from(f.map.keys()).find(key => key.startsWith('iptv_account_upgrade.'));
            const journal = f.map.get(journalKey);
            assert.equal(JSON.parse(journal).snapshot.collections.history.length, 1);
            assert.equal(JSON.parse(journal).snapshot.collections.history[0].lastWatchedAt, 400);

            const { url, ...withoutProof } = original;
            const unproven = JSON.stringify([{ ...withoutProof, url: '' }]);
            f.map.set('iptv_watch_history', unproven);
            f.storage.setItem = setItem;
            f.restart();
            assert.equal(await f.start(), null);
            assert.match(f.auth.getRestoreError()?.message ?? '', /requires safe recovery/);
            assert.equal(f.map.get('iptv_watch_history'), unproven);
            assert.equal(f.map.get(journalKey), journal);
            assert.equal(f.map.get(dataKey), installed);
            assert.equal(f.map.get('iptv_settings'), savedLegacyAccount);

            const latest = JSON.stringify([legacyEpisode(8, 1, 7, 500, 450)]);
            f.map.set('iptv_watch_history', latest);
            const { ownerId } = JSON.parse(installed);
            const preferences = 'iptv_preferences.account.' + ownerId;
            f.map.set(preferences, JSON.stringify({
                version: 1, revision: 1, ownerId, values: { 'privacy.record': 'progress-only' },
            }));
            f.restart();
            assert.equal(await f.start(), null);
            assert.equal(f.map.get('iptv_watch_history'), latest);
            assert.equal(f.map.get(journalKey), journal);
            assert.equal(f.map.get(dataKey), installed);

            f.map.delete(preferences);
            if (cleared) f.map.delete('iptv_watch_history');
            f.restart();
            assert.ok(await f.start());
            const [restored] = JSON.parse(f.map.get(dataKey)).collections.history;
            assert.equal(restored.contentId, cleared ? '3' : '8');
            assert.equal(restored.lastWatchedAt, cleared ? 200 : 500);
            assert.equal(f.map.has('iptv_watch_history'), false);
        });
    }
});

async function pendingLegacyRepair(t, { installed = false, firstNew = 35 } = {}) {
    const f = await application(t);
    const legacyMovies = (first, timestamp) => Array.from({ length: 50 }, (_, i) => ({
        ...legacyMovie(first + i), lastWatchedAt: timestamp + i, addedAt: timestamp + i,
    }));
    const { setItem } = f.storage;
    f.map.set('iptv_settings', savedLegacyAccount);
    f.map.set('iptv_watch_history', JSON.stringify(legacyMovies(1, 100)));
    f.storage.setItem = (key, value) => {
        if (key === 'iptv_settings') throw new Error('binding denied');
        setItem(key, value);
    };
    assert.equal(await f.start(), null);
    const dataKey = Array.from(f.map.keys()).find(key => key.startsWith('iptv_account_data.'));
    const base = f.map.get(dataKey);
    assert.equal(JSON.parse(base).collections.history.length, 50);
    const legacy = JSON.stringify(legacyMovies(firstNew, 300));
    f.map.set('iptv_watch_history', legacy);
    f.storage.setItem = (key, value) => {
        if (key === dataKey) throw new Error('repair write denied');
        setItem(key, value);
    };
    f.restart();
    assert.equal(await f.start(), null);
    f.storage.setItem = setItem;
    const journalKey = Array.from(f.map.keys()).find(key => key.startsWith('iptv_account_upgrade.'));
    const journal = f.map.get(journalKey);
    const { snapshot, retire, baseDigest } = JSON.parse(journal);
    const { createHash } = await import('node:crypto');
    const digest = value => createHash('sha256').update(value).digest('hex');
    assert.equal(baseDigest, digest(base));
    assert.deepEqual(retire, { history: digest(legacy) });
    assert.equal(new Set(snapshot.collections.history.map(entry => entry.id)).size, firstNew + 49);
    if (installed) f.map.set(dataKey, JSON.stringify(snapshot));
    const subscriptions = Object.fromEntries([1, 2, 3].map(id => [id, {
        seriesId: String(id), seriesName: 'Sample series', subscribedAt: 100, baselineEpisodeIds: ['5'],
        thumbnail: 'https://images.invalid/example.jpg',
    }]));
    const companion = new Map([
        ['iptv_favourites', JSON.stringify(Array.from({ length: 17 }, (_, i) => ({
            id: 'movie:' + (i + 1), type: 'movie', name: 'Sample favorite', addedAt: 100,
            thumbnail: 'https://images.invalid/thumbnail.jpg?token=synthetic',
            ...(i === 0 && { unrecognizedField: { value: 'opaque' } }),
        })))],
        ['iptv_playback_progress', JSON.stringify(Object.fromEntries(Array.from({ length: 514 }, (_, i) => [
            'movie:' + (i + 1), { currentTime: 7, duration: 100, percentage: 7, updatedAt: 100 },
        ])))],
        ['iptv_episode_notifications', JSON.stringify({ enabled: true, subscriptions, results: [], lastSuccess: 100 })],
        ['iptv_suspended_playback', JSON.stringify({ savedAt: 100, historyId: 'movie:1',
            progressKey: 'movie:1', currentTime: 7, fromDetails: false })],
    ]);
    for (const [key, value] of companion) f.map.set(key, value);
    return { ...f, dataKey, journalKey, journal, base, legacy, companion };
}

async function confirmCompanion(kind, expected = true) {
    const { takeLegacyViewingRecovery } = await import('../src/services/LegacyViewingRecovery.js');
    const confirm = takeLegacyViewingRecovery(kind);
    assert.equal(typeof confirm, 'function');
    assert.equal(confirm(), false, 'a request without ownership confirmation cannot restore anything');
    assert.equal(confirm(true), expected);
}

async function favouriteRepair(t, { settled = false, existing } = {}) {
    const f = await pendingLegacyRepair(t);
    const { default: favourites } = await import('../src/services/FavouritesService.js');
    const items = Array.from({ length: 17 }, (_, i) => {
        const type = i < 13 ? 'series' : i < 16 ? 'movie' : 'live';
        return { id: type + ':' + (i + 1), type, name: 'Example ' + i, addedAt: 200 - i,
            meta: i === 0 ? 'S1 · E2' : type === 'movie' ? '2026' : '', thumbnail: 'https://images.invalid/item.jpg?token=synthetic',
            ...(i === 0 && { progress: 23 }) };
    });
    f.companion.set('iptv_favourites', JSON.stringify(items));
    f.map.set('iptv_favourites', f.companion.get('iptv_favourites'));
    const expected = items.map(({ id, type, name, addedAt, meta }) =>
        ({ id, type, name, addedAt, meta: type === 'series' ? '' : meta }));
    const { revision, collections: { history } } = JSON.parse(f.journal).snapshot;
    const data = () => JSON.parse(f.map.get(f.dataKey));
    const preserved = () => {
        assert.equal(history.length, 84);
        assert.deepEqual(data().collections.history, history);
        for (const [key, value] of f.companion) assert.equal(f.map.get(key), value, key);
        assert.equal(JSON.parse(f.map.get('iptv_settings')).credentials, JSON.parse(savedLegacyAccount).credentials);
    };
    if (settled) {
        f.restart();
        assert.ok(await f.start());
        // Reconstruct the earlier release's settled record with its real protected proof.
        const { version, ownerId, sourceId, legacyQuarantine } = data();
        assert.ok(legacyQuarantine);
        f.map.set(f.dataKey, JSON.stringify({ version, ownerId, sourceId, legacyQuarantine,
            revision: revision + (existing ? 1 : 0), legacyUpgradeComplete: true, retainMigratedHistory: true,
            collections: { history, ...(existing && { favourites: existing }) } }));
    }
    f.restart();
    return { ...f, favourites, expected, data, preserved };
}

test('a pending legacy repair restores 17 sanitized favorites after ownership confirmation', async t => {
    const f = await favouriteRepair(t);
    assert.ok(await f.start(), f.auth.getRestoreError()?.message);
    f.preserved();
    assert.deepEqual(f.favourites.getAll(), []);
    await confirmCompanion('favourites');
    assert.equal(f.favourites.getAll().length, 17);
    assert.deepEqual(f.favourites.getAll(), f.expected);
    assert.deepEqual(f.data().collections.favourites, f.expected);
    assert.equal(f.map.has(f.journalKey), false);
});

test('a settled legacy repair restores favorites once and respects later removals and clears', async t => {
    const f = await favouriteRepair(t, { settled: true });
    assert.ok(await f.start(), f.auth.getRestoreError()?.message);
    f.preserved();
    assert.deepEqual(f.favourites.getAll(), []);
    await confirmCompanion('favourites');
    assert.equal(f.favourites.getAll().length, 17);
    assert.deepEqual(f.data().collections.favourites, f.expected);
    t.mock.method(f.favourites, '_dispatch', () => {});
    assert.equal(f.favourites.remove(f.expected[0].id), true);
    f.restart();
    assert.ok(await f.start());
    assert.deepEqual(f.favourites.getAll(), f.expected.slice(1));
    f.favourites.clear();
    f.restart();
    assert.ok(await f.start());
    assert.deepEqual(f.favourites.getAll(), []);
    f.preserved();
});

test('a settled legacy repair merges favorites after scoped entries without duplicates or exceeding 100', async t => {
    const existing = Array.from({ length: 90 }, (_, i) => ({
        id: 'series:' + (i === 0 ? 1 : 100 + i), type: 'series', name: 'Scoped ' + i,
        addedAt: 300 - i, meta: '',
    }));
    const f = await favouriteRepair(t, { settled: true, existing });
    assert.ok(await f.start());
    assert.deepEqual(f.favourites.getAll(), existing);
    await confirmCompanion('favourites');
    const merged = [...existing, ...f.expected.slice(1, 11)];
    assert.equal(f.favourites.getAll().length, 100);
    assert.deepEqual(f.favourites.getAll(), merged);
    f.restart();
    assert.ok(await f.start());
    assert.deepEqual(f.favourites.getAll(), merged);
    f.preserved();
});

test('a settled legacy repair cannot restore favorites with changed bytes, credentials, owner or source', async t => {
    const f = await favouriteRepair(t, { settled: true });
    const envelope = JSON.parse(f.map.get('iptv_settings'));
    for (const [key, value] of [
        ['iptv_favourites', f.map.get('iptv_favourites') + ' '],
        ['iptv_settings', JSON.stringify({ ...envelope, credentials: 'different-ciphertext' })],
        [f.dataKey, JSON.stringify({ ...f.data(), ownerId: 'different_owner_fixture' })],
        [f.dataKey, JSON.stringify({ ...f.data(), sourceId: 'different_source_fixture' })],
    ]) {
        const original = f.map.get(key);
        f.map.set(key, value);
        const before = f.map.get(f.dataKey);
        f.restart();
        assert.equal(await f.start(), null);
        assert.deepEqual(f.favourites.getAll(), []);
        assert.equal(f.map.get(f.dataKey), before);
        assert.equal(f.map.get(key), value);
        f.map.set(key, original);
    }
});

test('a settled legacy repair retries favorites after quota denial without altering the original record', async t => {
    const f = await favouriteRepair(t, { settled: true });
    const original = f.map.get(f.dataKey);
    const { setItem } = f.storage;
    let denied = false;
    f.storage.setItem = (key, value) => {
        if (key === f.dataKey) {
            denied = true;
            throw new DOMException('quota denied', 'QuotaExceededError');
        }
        setItem(key, value);
    };
    assert.ok(await f.start(), f.auth.getRestoreError()?.message);
    assert.equal(denied, false);
    assert.deepEqual(f.favourites.getAll(), []);
    await confirmCompanion('favourites', false);
    assert.equal(denied, true);
    assert.equal(f.map.get(f.dataKey), original);
    assert.deepEqual(f.favourites.getAll(), []);
    f.preserved();
    f.storage.setItem = setItem;
    f.restart();
    assert.ok(await f.start());
    await confirmCompanion('favourites');
    assert.deepEqual(f.favourites.getAll(), f.expected);
    f.preserved();
});

async function legacyProgressRepair(t) {
    const f = await pendingLegacyRepair(t);
    const { default: history } = await import('../src/services/WatchHistoryService.js');
    const now = Date.now();
    const entry = (currentTime, updatedAt = now - 60_000) => ({
        currentTime, duration: 2400, percentage: Math.floor(currentTime / 24), updatedAt,
    });
    const positions = {
        'episode:12:1:108': entry(1140), 'episode:12:2:108': entry(600),
        'movie:1': entry(620), 'movie:2': entry(800), 'movie:3': entry(9),
        'movie:4': entry(2280), 'movie:5': entry(200, now - 31 * 86_400_000),
        'live:6': entry(90), 'series:12': entry(60),
    };
    const original = JSON.stringify(positions);
    f.map.set('iptv_playback_progress', original);
    f.restart();
    assert.ok(await f.start());
    // Reproduce a settled upgrade followed by a brief replay from the beginning.
    assert.equal(history.add(legacyEpisode(108, 1, 7, now, now)), true);
    const episode = history.getById('series:12');
    assert.equal(episode.episodeIdx, 7);
    const key = episode.getProgressKey();
    assert.equal(f.progress.saveImmediate(key, 2, 2400), true);
    assert.equal(f.progress.saveImmediate('movie:2', 150, 2400), true);
    f.restart();
    assert.ok(await f.start());
    return { ...f, key, original, positions, data: () => JSON.parse(f.map.get(f.dataKey)) };
}

test('confirmed recovery restores the saved minute behind Continue episode 8 and keeps newer playable positions', async t => {
    const f = await legacyProgressRepair(t);
    const { resumePosition } = await import('../src/services/PlaybackPolicy.js');
    const before = f.data();
    assert.equal(resumePosition(f.progress.get(f.key)), null);
    assert.equal(f.progress.get('movie:1'), null);
    const restore = f.progress.takeLegacyRecovery();
    assert.equal(typeof restore, 'function');
    assert.equal(f.progress.takeLegacyRecovery(), null);
    assert.deepEqual(f.data(), before);
    assert.equal(restore(true), true);
    assert.equal(resumePosition(f.progress.get(f.key)), 1140);
    assert.equal(resumePosition(f.progress.get('episode:12:2:108')), 600);
    assert.deepEqual(f.progress.get('movie:1'), f.positions['movie:1']);
    assert.equal(f.progress.get('movie:2').currentTime, 150);
    assert.deepEqual(Object.keys(f.data().collections.progress).sort(), [f.key, 'episode:12:2:108', 'movie:1', 'movie:2']);
    assert.equal(f.data().revision, before.revision + 1);
    assert.deepEqual(f.data().collections.history, before.collections.history);
    assert.deepEqual(f.data().collections.notifications, before.collections.notifications);
    assert.equal(f.map.get('iptv_playback_progress'), f.original);
    f.progress.clear(f.key);
    assert.equal(restore(true), false);
    f.restart();
    assert.ok(await f.start());
    assert.equal(f.progress.takeLegacyRecovery(), null);
    assert.equal(f.progress.get(f.key), null);
    assert.equal(f.progress.get('movie:1').currentTime, 620);
});

test('legacy progress cannot be claimed across a session or a change to the verified original', async t => {
    const f = await legacyProgressRepair(t);
    const restore = f.progress.takeLegacyRecovery();
    const before = f.map.get(f.dataKey);
    f.map.set('iptv_playback_progress', f.original + ' ');
    assert.equal(restore(true), false);
    f.map.set('iptv_playback_progress', f.original);
    f.restart();
    assert.ok(await f.start());
    assert.equal(restore(true), false);
    assert.equal(f.map.get(f.dataKey), before);
});

test('a denied progress recovery stays retryable and leaves the original account intact', async t => {
    const f = await legacyProgressRepair(t);
    const before = f.map.get(f.dataKey);
    const restore = f.progress.takeLegacyRecovery();
    const { setItem } = f.storage;
    f.storage.setItem = (name, value) => {
        if (name === f.dataKey) throw new DOMException('quota denied', 'QuotaExceededError');
        setItem(name, value);
    };
    assert.equal(restore(true), false);
    assert.equal(f.map.get(f.dataKey), before);
    f.storage.setItem = setItem;
    f.restart();
    assert.ok(await f.start());
    const confirm = f.progress.takeLegacyRecovery();
    assert.equal(confirm(true), true);
    assert.equal(f.progress.get(f.key).currentTime, 1140);
    assert.equal(f.map.get('iptv_playback_progress'), f.original);
});

test('the scoped player asks at the recovered time and OK seeks to that exact point', async t => {
    const f = await legacyProgressRepair(t);
    const { fixture } = await import('./helpers/SettingsDom.js');
    const { default: PlayerPage } = await import('../src/pages/player/PlayerPage.js');
    const { element } = fixture(t);
    const confirm = f.progress.takeLegacyRecovery();
    assert.equal(confirm(true), true);
    const page = new PlayerPage({ reader: f.scope().bridge.reader });
    const video = Object.assign(new EventTarget(), {
        duration: 2400, readyState: 3, currentTime: 0, seekable: { length: 1, start: () => 0, end: () => 2400 },
    });
    page._rootEl = element();
    page._recordHistory(legacyEpisode(108, 1, 7, Date.now(), Date.now()));
    Object.assign(page._player, { _isMounted: true, _currentInfo: {}, _isPlaying: true });
    page._player._els.video = video;
    page._prepareResume();
    video.dispatchEvent(new Event('canplay'));
    await new Promise(resolve => setImmediate(resolve));
    const alert = page._rootEl.children[0];
    assert.equal(alert.querySelector('.resume-alert__time').textContent, '19:00');
    alert.parentNode = alert.parent; // SettingsDom exposes the mounted parent as .parent.
    assert.equal(page._resumeAlert.handleAction('OK'), true);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(video.currentTime, 1140);
    assert.equal(page._rootEl.children.length, 0);
});

test('privacy or a newer progress write prevents an outstanding recovery from replacing saved times', async t => {
    const f = await legacyProgressRepair(t);
    const { reader, writer } = f.scope().bridge;
    const set = values => writer.commit({ scope: 'account', values, expectedRevision: reader.getSnapshot().revisions.account });
    assert.equal((await set({ 'privacy.hideRecent': true })).ok, true);
    assert.equal(f.progress.takeLegacyRecovery(), null);
    assert.equal((await set({ 'privacy.hideRecent': false, 'privacy.record': 'save-neither' })).ok, true);
    assert.equal(f.progress.takeLegacyRecovery(), null);
    assert.equal((await set({ 'privacy.record': 'progress-only' })).ok, true);
    const restore = f.progress.takeLegacyRecovery();
    assert.equal(f.progress.saveImmediate(f.key, 900, 2400), true);
    assert.equal(restore(true), false);
    assert.equal(f.progress.get(f.key).currentTime, 900);
    assert.equal(f.progress.get('movie:1'), null);
});

test('a settled owner recovers episode follows after favourites, and an unfollow survives restart', async t => {
    const f = await favouriteRepair(t);
    const { default: notifications } = await import('../src/services/EpisodeNotificationsService.js');
    assert.ok(await f.start());
    await confirmCompanion('favourites');
    // Recreate the installed history + favourites repair before notification recovery shipped.
    const data = f.data();
    delete data.legacyNotificationsRecovered;
    delete data.collections.notifications;
    const before = JSON.stringify(data);
    f.map.set(f.dataKey, before);
    f.restart();
    const key = 'iptv_episode_notifications';
    const original = f.map.get(key);
    f.map.set(key, original + ' ');
    assert.equal(await f.start(), null);
    assert.equal(f.map.get(f.dataKey), before);
    f.map.set(key, original);

    const { setItem } = f.storage;
    f.storage.setItem = (name, value) => {
        if (name === f.dataKey) throw new DOMException('quota denied', 'QuotaExceededError');
        setItem(name, value);
    };
    f.restart();
    assert.ok(await f.start());
    assert.deepEqual(notifications.listForManagement(), []);
    await confirmCompanion('notifications', false);
    assert.equal(f.map.get(f.dataKey), before);
    f.storage.setItem = setItem;
    f.restart();
    assert.ok(await f.start());
    assert.deepEqual(notifications.listForManagement(), []);
    await confirmCompanion('notifications');
    const expected = Object.values(JSON.parse(original).subscriptions).map(({ thumbnail, ...sub }) => sub);
    assert.deepEqual(notifications.listForManagement(), expected);
    assert.deepEqual(Object.values(f.data().collections.notifications.subscriptions), expected);
    assert.equal(notifications.lastSuccess(), 100);
    assert.equal(notifications.unsubscribe('2'), true);
    f.restart();
    assert.ok(await f.start());
    assert.deepEqual(notifications.getSubscriptions(), [expected[0], expected[2]]);
    assert.equal(notifications.removeReviewed(notifications.reviewRemoval()).count, 2);
    f.restart();
    assert.ok(await f.start());
    assert.deepEqual(notifications.listForManagement(), []);
    assert.deepEqual(f.favourites.getAll(), f.expected);
    f.preserved();
});

test('episode recovery keeps scoped follows, newer baselines, results and disabled checks', async t => {
    const f = await favouriteRepair(t, { settled: true });
    const { default: notifications } = await import('../src/services/EpisodeNotificationsService.js');
    const data = f.data();
    const subscriptions = Object.fromEntries(['2', '4'].map(seriesId => [seriesId, {
        seriesId, seriesName: 'New ' + seriesId, subscribedAt: 300, baselineEpisodeIds: ['5', '6'],
    }]));
    const results = [{ seriesId: '2', seriesName: 'New 2', episodeId: '7', episodeTitle: 'Seventh',
        season: '1', episodeNum: 7, episodeIdx: 6, containerExtension: 'mp4' }];
    data.collections.notifications = { enabled: false, subscriptions, results, lastSuccess: 400 };
    f.map.set(f.dataKey, JSON.stringify(data));
    assert.ok(await f.start());
    assert.deepEqual(notifications.getSubscriptions().map(sub => sub.seriesId), ['2', '4']);
    await confirmCompanion('notifications');
    assert.deepEqual(notifications.getSubscriptions().map(sub => sub.seriesId), ['1', '2', '3', '4']);
    assert.deepEqual(f.data().collections.notifications.subscriptions['2'], subscriptions['2']);
    assert.deepEqual(notifications.getNewEpisodes(), results);
    assert.equal(notifications.isEnabled(), false);
    assert.equal(notifications.lastSuccess(), 400);
    f.preserved();
});

test('an approved legacy episode Off switch applies in the same session and persists', async t => {
    const f = await pendingLegacyRepair(t);
    const { default: notifications } = await import('../src/services/EpisodeNotificationsService.js');
    const key = 'iptv_episode_notifications';
    f.map.set(key, JSON.stringify({ ...JSON.parse(f.map.get(key)), enabled: false }));
    f.restart().settingsOptions.capabilities['notifications.enabled'] = true;
    assert.ok(await f.start());
    assert.equal(notifications.isEnabled(), true);
    assert.equal(f.scope().bridge.reader.getSnapshot().effective['notifications.enabled'], true);
    assert.deepEqual(notifications.getSubscriptions(), []);
    assert.equal(JSON.parse(f.map.get(f.dataKey)).collections.notifications, undefined);
    await confirmCompanion('notifications');
    assert.equal(notifications.getSubscriptions().length, 3);
    assert.equal(notifications.isEnabled(), false);
    const { fixture } = await import('./helpers/SettingsDom.js');
    const { default: SettingsPage } = await import('../src/pages/settings/SettingsPage.js');
    const { default: nav } = await import('../src/utils/WebOSBackHandler.js');
    const { reader, writer } = f.scope().bridge;
    const page = new SettingsPage({ ...f.scope().bridge, guideContext: {} });
    const { app } = fixture(t, { beforeCleanup: () => page.destroy() });
    nav.pushPageState('settings');
    await page.mount(app);
    page.sectionButtons.find(button => button.textContent === 'Episode checks').click();
    const toggle = page.rowButtons.find(button =>
        button.children[0].children[0].textContent === 'Check for new episodes');
    assert.equal(toggle.getAttribute('aria-pressed'), 'false');
    toggle.click();
    await new Promise(resolve => setImmediate(resolve));
    const { saved, effective, revisions } = reader.getSnapshot();
    assert.equal(saved['notifications.enabled'], true);
    assert.equal(effective['notifications.enabled'], true);
    assert.equal(notifications.isEnabled(), true);
    assert.equal(JSON.parse(f.map.get(f.dataKey)).collections.notifications.enabled, false);
    const defaults = f.scope().bridge.account.resetItems('notifications');
    assert.equal(defaults.find(item => item.id === 'notifications.enabled').defaultValue, false);
    const reset = await writer.resetPreference({
        scope: 'account', expectedRevision: revisions.account, id: 'notifications.enabled',
    });
    assert.equal(reset.ok, true);
    assert.equal(reader.getSnapshot().effective['notifications.enabled'], false);
    assert.equal(notifications.isEnabled(), false);
    const enable = await writer.commit({ scope: 'account', expectedRevision: reset.revision,
        values: { 'notifications.enabled': true },
    });
    assert.equal(enable.ok, true);
    f.restart().settingsOptions.capabilities['notifications.enabled'] = true;
    assert.ok(await f.start());
    assert.equal(notifications.isEnabled(), true);
    const bridge = f.scope().bridge;
    assert.equal(bridge.reader.getSnapshot().saved['notifications.enabled'], true);
    const resetRow = bridge.account.resetItems('notifications').find(item => item.id === 'notifications.enabled');
    assert.equal(resetRow.defaultValue, false);
    assert.equal((await bridge.writer.resetPreference({
        scope: 'account', expectedRevision: bridge.reader.getSnapshot().revisions.account,
        id: 'notifications.enabled',
    })).ok, true);
    assert.equal(notifications.isEnabled(), false);
    f.restart();
    assert.ok(await f.start());
    assert.equal(notifications.isEnabled(), false);
    assert.equal(notifications.getSubscriptions().length, 3);
});

test('the first check after migration skips baseline episodes and reports only an actual addition', async t => {
    const f = await pendingLegacyRepair(t);
    const { default: notifications } = await import('../src/services/EpisodeNotificationsService.js');
    const { default: series } = await import('../src/api/SeriesService.js');
    const { default: client } = await import('../src/api/XtreamClient.js');
    const { checkFollowedSeries } = await import('../src/services/EpisodeChecks.js');
    f.restart();
    assert.ok(await f.start());
    assert.deepEqual(notifications.getSubscriptions(), []);
    await confirmCompanion('notifications');
    t.mock.method(series, 'getEpisodeAccess', async () => new Map([['1', {}], ['2', {}], ['3', {}]]));
    t.mock.method(client, 'execute', async ({ params }) => ({
        episodes: { 1: params.series_id === '2' ? [{ id: 5 }, { id: 6 }] : [{ id: 5 }] },
    }));
    assert.equal(await checkFollowedSeries({ clock: () => 200 }), 'complete');
    assert.deepEqual(notifications.getNewEpisodes().map(r => [r.seriesId, r.episodeId]), [['2', '6']]);
    assert.equal(notifications.lastSuccess(), 200);
});

test('Splash resumes the proved 84-watch repair and keeps every watch through new watches, replay and restart', async t => {
    const f = await pendingLegacyRepair(t);
    const { default: history } = await import('../src/services/WatchHistoryService.js');
    const { default: favourites } = await import('../src/services/FavouritesService.js');
    const { default: notifications } = await import('../src/services/EpisodeNotificationsService.js');
    const { takePlayback } = await import('../src/services/PlaybackRecovery.js');
    const entryCount = () => JSON.parse(f.map.get(f.dataKey)).collections.history.length;
    const companionsUnchanged = () => {
        for (const [key, value] of f.companion) assert.equal(f.map.get(key), value, key);
    };

    f.restart();
    assert.ok(await f.start(), f.auth.getRestoreError()?.message);
    assert.equal(entryCount(), 84);
    assert.equal(history.getRecent().length, 50);
    assert.deepEqual(favourites.getAll(), []);
    assert.equal(f.progress.get('movie:1'), null);
    assert.deepEqual(notifications.getSubscriptions(), []);
    assert.equal(takePlayback(), null);
    assert.equal(f.map.has('iptv_watch_history'), false);
    assert.equal(f.map.has(f.journalKey), false);
    assert.equal(JSON.parse(f.map.get('iptv_settings')).credentials, JSON.parse(savedLegacyAccount).credentials);
    companionsUnchanged();

    assert.equal(history.add(legacyMovie(85)), true);
    assert.equal(entryCount(), 85);
    for (let id = 86; id <= 140; id++) assert.equal(history.add(legacyMovie(id)), true);
    assert.equal(history.add({ ...legacyMovie(1), name: 'Replayed title' }), true);
    assert.equal(entryCount(), 140);
    assert.equal(history.getById('movie:1').name, 'Replayed title');
    assert.ok(history.getById('movie:2'));
    assert.equal(history.getRecent().length, 50);

    const data = f.map.get(f.dataKey);
    assert.doesNotMatch(data, /test-secret|test-account|provider-a|images\.invalid|unrecognizedField|synthetic/);
    const { setItem } = f.storage;
    f.storage.setItem = (key, value) => {
        if (key === f.dataKey) throw new Error('quota denied');
        setItem(key, value);
    };
    assert.equal(history.add(legacyMovie(141)), false);
    assert.equal(f.map.get(f.dataKey), data);
    f.storage.setItem = setItem;

    f.restart();
    assert.deepEqual(history.getRecent(), []);
    assert.ok(await f.start());
    assert.equal(entryCount(), 140);
    assert.ok(history.getById('movie:2'));
    assert.equal(f.map.get(f.dataKey), data);

    const envelope = f.map.get('iptv_settings');
    f.denyLogin(true);
    f.restart();
    assert.equal(await f.start(), null);
    f.denyLogin(false);
    await assert.rejects(f.auth.login('provider-a.invalid', '80', 'test-account', 'different-secret'),
        /requires safe recovery/);
    assert.equal(f.auth.isAuthenticated(), false);
    await f.login('provider-a.invalid');
    assert.equal(f.auth.isAuthenticated(), true);
    assert.equal(f.map.get('iptv_settings'), envelope);
    assert.equal(f.map.get(f.dataKey), data);
    assert.ok(history.getById('movie:2'));
    assert.equal(f.auth.logout({ clearCredentials: true }), false);
    assert.equal(f.auth.eraseLocal().ok, false);
    await assert.rejects(f.login('provider-b.invalid'), /requires safe recovery/);
    assert.equal(f.auth.isAuthenticated(), true);
    assert.equal(history.remove('movie:2'), true);
    f.restart();
    assert.ok(await f.start());
    assert.equal(entryCount(), 139);
    assert.equal(history.getById('movie:2'), null);
    companionsUnchanged();
});

test('an already installed legacy repair of 51 watches preserves its history through replay and explicit removal', async t => {
    const f = await pendingLegacyRepair(t, { installed: true, firstNew: 2 });
    const { default: history } = await import('../src/services/WatchHistoryService.js');
    const count = () => JSON.parse(f.map.get(f.dataKey)).collections.history.length;
    f.restart();
    assert.ok(await f.start());
    assert.equal(count(), 51);
    assert.equal(history.add(legacyMovie(1)), true);
    assert.equal(count(), 51);
    assert.equal(history.remove('movie:3'), true);
    assert.equal(count(), 50);
    assert.equal(history.add(legacyMovie(52)), true);
    assert.equal(count(), 51);
    f.restart();
    assert.ok(await f.start());
    assert.ok(history.getById('movie:2'));
    assert.equal(history.getById('movie:3'), null);
    assert.equal(history.getRecent().length, 50);
});

test('ordinary scoped history keeps its existing 50-record retention policy', async t => {
    const f = await application(t);
    const { default: history } = await import('../src/services/WatchHistoryService.js');
    await f.login('provider-a.invalid');
    assert.equal(history.add(legacyMovie(1)), true);
    assert.equal(history.add(legacyMovie(2)), true);
    assert.equal(f.progress.saveImmediate('movie:1', 40, 200), true);
    for (let id = 3; id <= 51; id++) assert.equal(history.add(legacyMovie(id)), true);
    const dataKey = 'iptv_account_data.' + f.scope().capture().ownerId;
    assert.equal(JSON.parse(f.map.get(dataKey)).collections.history.length, 50);
    assert.ok(history.getById('movie:1'));
    assert.equal(history.getById('movie:2'), null);
});

test('verified quarantine resumes across a denied snapshot, retirement, journal cleanup or credential binding', async t => {
    for (const phase of ['snapshot', 'retirement', 'journal cleanup', 'credential binding']) {
        await t.test(phase, async sub => {
            const f = await pendingLegacyRepair(sub, { installed: phase === 'retirement' });
            const { setItem, removeItem } = f.storage;
            f.storage.setItem = (key, value) => {
                if ((phase === 'snapshot' && key === f.dataKey) ||
                    (phase === 'credential binding' && key === 'iptv_settings')) throw new Error('write denied');
                setItem(key, value);
            };
            f.storage.removeItem = key => {
                if ((phase === 'retirement' && key === 'iptv_watch_history') ||
                    (phase === 'journal cleanup' && key === f.journalKey)) throw new Error('removal denied');
                removeItem(key);
            };
            f.restart();
            assert.equal(await f.start(), null);
            assert.equal(f.auth.isAuthenticated(), false);
            assert.equal(f.map.get('iptv_settings'), savedLegacyAccount);
            assert.equal(f.map.get('iptv_watch_history'),
                ['snapshot', 'retirement'].includes(phase) ? f.legacy : undefined);
            for (const [key, value] of f.companion) assert.equal(f.map.get(key), value, key);

            f.storage.setItem = setItem;
            f.storage.removeItem = removeItem;
            f.restart();
            if (phase === 'credential binding') await f.login('provider-a.invalid');
            else assert.ok(await f.start());
            assert.equal(JSON.parse(f.map.get(f.dataKey)).collections.history.length, 84);
            assert.equal(f.map.has(f.journalKey), false);
            assert.equal(f.map.has('iptv_watch_history'), false);
            assert.equal(JSON.parse(f.map.get('iptv_settings')).credentials, JSON.parse(savedLegacyAccount).credentials);
            for (const [key, value] of f.companion) assert.equal(f.map.get(key), value, key);
        });
    }
});

test('the legacy repair exception rejects missing or changed history, malformed companions and recording denial', async t => {
    for (const scenario of ['missing history', 'mixed history', 'duplicate companion', 'malformed companion', 'progress only']) {
        await t.test(scenario, async sub => {
            const f = await pendingLegacyRepair(sub, { installed: scenario === 'missing history' });
            const originalData = f.map.get(f.dataKey);
            const { ownerId } = JSON.parse(originalData);
            if (scenario === 'missing history') f.map.delete('iptv_watch_history');
            if (scenario === 'mixed history') f.map.set('iptv_watch_history',
                JSON.stringify([...JSON.parse(f.legacy), legacyMovie(85, 'provider-b.invalid')]));
            if (scenario === 'duplicate companion') f.map.set('iptv_favourites',
                '[{"id":7,"id":8,"type":"movie","thumbnail":"https://images.invalid/sample.jpg"}]');
            if (scenario === 'malformed companion') f.map.set('iptv_favourites', '[{"id":7}');
            if (scenario === 'progress only') f.map.set('iptv_preferences.account.' + ownerId, JSON.stringify({
                version: 1, revision: 1, ownerId, values: { 'privacy.record': 'progress-only' },
            }));
            const sharedKeys = ['iptv_watch_history', ...f.companion.keys()];
            const originals = sharedKeys.map(key => f.map.get(key));

            f.restart();
            assert.equal(await f.start(), null);
            assert.match(f.auth.getRestoreError()?.message ?? '', /requires safe recovery|migration could not be completed/);
            assert.equal(f.auth.isAuthenticated(), false);
            assert.deepEqual(sharedKeys.map(key => f.map.get(key)), originals);
            assert.equal(f.map.get(f.journalKey), f.journal);
            assert.equal(f.map.get(f.dataKey), originalData);
            assert.equal(f.map.get('iptv_settings'), savedLegacyAccount);
        });
    }
});

test('protected quarantine proof cannot authorize changed bytes, a different envelope or another owner', async t => {
    const f = await pendingLegacyRepair(t);
    const { default: history } = await import('../src/services/WatchHistoryService.js');
    f.restart();
    assert.ok(await f.start());
    const envelope = f.map.get('iptv_settings');
    const data = f.map.get(f.dataKey);
    const favorite = 'iptv_favourites';
    const original = f.map.get(favorite);
    assert.equal(history.add(legacyMovie(85)), true);
    const afterWatch = f.map.get(f.dataKey);

    f.map.set(favorite, original + ' ');
    f.restart();
    assert.equal(await f.start(), null);
    assert.deepEqual(history.getRecent(), []);
    assert.equal(f.map.get(favorite), original + ' ');
    assert.equal(f.map.get(f.dataKey), afterWatch);

    f.map.set(favorite, original);
    f.map.set('iptv_settings', JSON.stringify({ ...JSON.parse(envelope), credentials: 'synthetic-other-ciphertext' }));
    f.restart();
    assert.equal(await f.start(), null);
    assert.deepEqual(history.getRecent(), []);
    assert.equal(f.map.get(f.dataKey), afterWatch);

    f.map.set('iptv_settings', envelope);
    f.restart();
    assert.ok(await f.start());
    assert.ok(history.getById('movie:85'));
    await assert.rejects(f.login('provider-a.invalid'), /requires safe recovery/);
    assert.ok(f.auth.isAuthenticated());

    // Start an independent account with no shared slots, then simulate copying
    // the old owner's protected evidence into that account's data record.
    for (const key of f.companion.keys()) f.map.delete(key);
    await f.login('provider-b.invalid');
    const other = f.scope().capture();
    const otherKey = 'iptv_account_data.' + other.ownerId;
    f.map.set(otherKey, JSON.stringify({
        version: 1, revision: 2, ownerId: other.ownerId, sourceId: other.sourceId,
        collections: {}, legacyQuarantine: JSON.parse(data).legacyQuarantine,
    }));
    for (const [key, value] of f.companion) f.map.set(key, value);
    f.restart();
    assert.equal(await f.start(), null);
    assert.deepEqual(history.getRecent(), []);
    assert.equal(f.map.get(f.dataKey), afterWatch);
    for (const [key, value] of f.companion) assert.equal(f.map.get(key), value, key);
});

test('settled quarantine no longer restricts the recovered owner once companion slots pass strict validation', async t => {
    for (const scenario of ['retained return', 'Splash restart', 'manual Login retry']) {
        await t.test(scenario, async sub => {
            const f = await pendingLegacyRepair(sub);
            const { default: history } = await import('../src/services/WatchHistoryService.js');
            f.restart();
            assert.ok(await f.start());
            const session = f.scope().capture();
            assert.equal(history.add(legacyMovie(85)), true);
            const original = f.map.get(f.dataKey);

            // Simulate external resolution of the companions while the account is active.
            for (const key of f.companion.keys()) f.map.delete(key);
            const safeFavourite = '[{"id":7,"type":"movie","thumbnail":""}]';
            if (scenario === 'manual Login retry') f.map.set('iptv_favourites', safeFavourite);

            if (scenario === 'retained return') {
                assert.equal(f.auth.logout({ clearCredentials: true }), true);
                assert.equal(f.map.has('iptv_settings'), false);
                assert.equal(f.auth.isAuthenticated(), false);
                f.now(1000 + RETENTION_MS - 1);
                await f.login('provider-a.invalid');
                assert.notEqual(f.scope().capture().activationId, session.activationId);
                f.now(1000 + RETENTION_MS);
                assert.equal(f.auth.prepareAccountAccess(), true);
            } else {
                f.denyLogin(scenario === 'manual Login retry');
                f.restart();
                if (scenario === 'manual Login retry') {
                    assert.equal(await f.start(), null);
                    f.denyLogin(false);
                    await f.login('provider-a.invalid');
                    assert.notEqual(f.scope().capture().activationId, session.activationId);
                    assert.equal(f.map.get('iptv_favourites'), safeFavourite);
                } else assert.ok(await f.start(), f.auth.getRestoreError()?.message);
            }

            assert.equal(f.scope().capture().ownerId, session.ownerId);
            assert.equal(f.map.get(f.dataKey), original);
            assert.equal(JSON.parse(original).retainMigratedHistory, true);
            assert.equal(JSON.parse(original).collections.history.length, 85);
            assert.ok(history.getById('movie:1'));
            assert.ok(history.getById('movie:85'));
            f.restart();
            assert.ok(await f.start());
            assert.ok(history.getById('movie:1'));
            assert.ok(history.getById('movie:85'));
        });
    }
});

test('cleared companion slots cannot bypass exact quarantine while legacy binding is pending', async t => {
    const f = await pendingLegacyRepair(t);
    const { setItem } = f.storage;
    f.storage.setItem = (key, value) => {
        if (key === 'iptv_settings') throw new Error('binding denied');
        setItem(key, value);
    };
    f.restart();
    assert.equal(await f.start(), null);
    const original = f.map.get(f.dataKey);
    const { legacyUpgradeRevision, legacyUpgradeComplete } = JSON.parse(original);
    assert.ok(legacyUpgradeRevision);
    assert.equal(legacyUpgradeComplete, undefined);
    assert.equal(f.map.has('iptv_watch_history'), false);

    for (const key of f.companion.keys()) f.map.delete(key);
    f.storage.setItem = setItem;
    f.restart();
    assert.equal(await f.start(), null);
    assert.match(f.auth.getRestoreError()?.message ?? '', /requires safe recovery/);
    assert.equal(f.auth.isAuthenticated(), false);
    assert.equal(f.map.get('iptv_settings'), savedLegacyAccount);
    assert.equal(f.map.get(f.dataKey), original);

    for (const [key, value] of f.companion) f.map.set(key, value);
    f.restart();
    assert.ok(await f.start());
    assert.equal(JSON.parse(f.map.get(f.dataKey)).collections.history.length, 84);
});

test('colliding favourites and follows from another provider remain isolated during the first proved repair', async t => {
    const f = await favouriteRepair(t);
    const { default: notifications } = await import('../src/services/EpisodeNotificationsService.js');
    const { default: series } = await import('../src/api/SeriesService.js');
    const { checkFollowedSeries } = await import('../src/services/EpisodeChecks.js');
    const favourites = JSON.stringify([{ id: 'movie:1', type: 'movie', name: 'Other provider title',
        thumbnail: 'https://provider-b.invalid/image.jpg', meta: '', addedAt: 200 }]);
    const follows = JSON.stringify({ enabled: true, subscriptions: { 1: {
        seriesId: '1', seriesName: 'Other provider follow', thumbnail: 'https://provider-b.invalid/series.jpg',
        subscribedAt: 200, baselineEpisodeIds: ['5'],
    } }, results: [] });
    f.map.set('iptv_favourites', favourites);
    f.map.set('iptv_episode_notifications', follows);
    const network = t.mock.method(series, 'getEpisodeAccess', async () => new Map());
    assert.ok(await f.start());
    const outcome = await checkFollowedSeries();
    assert.deepEqual({
        favourites: f.favourites.getAll(), follows: notifications.getSubscriptions(),
        network: network.mock.callCount(), outcome,
    }, { favourites: [], follows: [], network: 0, outcome: 'empty' });
    assert.equal(f.data().collections.history.length, 84);
    assert.equal(f.map.get('iptv_favourites'), favourites);
    assert.equal(f.map.get('iptv_episode_notifications'), follows);
});

test('an equal-byte completion after a progress offer cannot restore a finished position', async t => {
    const f = await pendingLegacyRepair(t);
    f.map.set('iptv_playback_progress', JSON.stringify({
        'movie:1': { currentTime: 30, duration: 100, percentage: 30, updatedAt: Date.now() },
    }));
    f.restart();
    assert.ok(await f.start());
    assert.equal(f.progress.saveImmediate('movie:1', 100, 100), true);
    const restore = f.progress.takeLegacyRecovery();
    assert.equal(typeof restore, 'function');
    assert.equal(f.progress.saveImmediate('movie:1', 100, 100), true);
    const before = f.map.get(f.dataKey);
    assert.equal(restore(true), false);
    assert.equal(f.map.get(f.dataKey), before);
    assert.equal(f.progress.get('movie:1'), null);
});

test('a legacy playback position expiring during confirmation leaves the recovery marker unset', async t => {
    const f = await pendingLegacyRepair(t);
    let now = Date.now();
    t.mock.method(Date, 'now', () => now);
    f.map.set('iptv_playback_progress', JSON.stringify({
        'movie:1': { currentTime: 30, duration: 100, percentage: 30, updatedAt: now - 30 * 86_400_000 + 1 },
    }));
    f.restart();
    assert.ok(await f.start());
    const restore = f.progress.takeLegacyRecovery();
    assert.equal(typeof restore, 'function');
    now += 2;
    const before = f.map.get(f.dataKey);
    assert.equal(restore(true), false);
    assert.equal(f.map.get(f.dataKey), before);
    assert.equal(JSON.parse(before).legacyProgressRecovered, undefined);
});

test('Home asks separately in English and Arabic before any recovered list reaches its scoped reader', async t => {
    for (const language of ['en', 'ar']) {
        await t.test(language, async sub => {
            const f = await favouriteRepair(sub);
            const { fixture } = await import('./helpers/SettingsDom.js');
            const { default: HomePage } = await import('../src/pages/home/home.js');
            const { default: nav } = await import('../src/utils/WebOSBackHandler.js');
            const { default: notifications } = await import('../src/services/EpisodeNotificationsService.js');
            const { default: history } = await import('../src/services/WatchHistoryService.js');
            const { accountText } = await import('../src/pages/settings/AccountText.js');
            const text = key => accountText(key, language);
            f.restart();
            assert.ok(await f.start());
            const followCallback = sub.mock.fn();
            const page = new HomePage({ onLegacyFollowsRestored: followCallback });
            const { app, doc, key, pop } = fixture(sub, { beforeCleanup: () => page.destroy() });
            doc.documentElement.lang = language;
            page._container = app;
            sub.mock.method(page, 'refreshRecentItems', () => {});
            sub.mock.method(page, '_loadCounts', () => {});
            nav.pushPageState('home');
            const settle = () => new Promise(resolve => setImmediate(resolve));
            const close = async () => {
                await settle();
                pop();
                await settle();
            };
            const visible = async kind => {
                const picker = page._progressPicker;
                assert.equal(picker.root.querySelector('#setting-picker-title').textContent, text(kind));
                assert.equal(doc.activeElement.textContent, text('later'));
                assert.equal(picker.root.dir, language === 'ar' ? 'rtl' : 'ltr');
                assert.ok(!picker.detail.textContent.includes('Example'));
            };

            await page.offerProgressRecovery();
            await visible('restoreFavourites');
            assert.deepEqual(f.favourites.getAll(), []);
            assert.deepEqual(notifications.getSubscriptions(), []);
            key('ArrowUp');
            key('Enter');
            await close();
            await visible('restoreFavourites');
            assert.deepEqual(f.favourites.getAll(), []);
            key('ArrowDown');
            key('Enter');
            await close();
            assert.equal(f.favourites.getAll().length, 17);
            assert.equal(f.data().legacyFavouritesRecovered, true);
            await visible('restoreFollows');
            assert.deepEqual(notifications.getSubscriptions(), []);
            key('Escape');
            await close();
            assert.equal(followCallback.mock.callCount(), 0);
            assert.equal(f.data().legacyNotificationsRecovered, undefined);
            assert.equal(f.data().collections.history.length, 84);
            assert.equal(history.add(legacyMovie(85)), true);
            const before = f.map.get(f.dataKey);
            f.restart();
            assert.ok(await f.start());
            assert.equal(f.map.get(f.dataKey), before);
            assert.ok(history.getById('movie:85'));
            for (const [slot, bytes] of f.companion) assert.equal(f.map.get(slot), bytes);
        });
    }
});

test('a fully recovered profile remains eligible on runtimes without Object.hasOwn and is never offered again', async t => {
    const f = await favouriteRepair(t);
    f.map.set('iptv_playback_progress', JSON.stringify({
        'movie:1': { currentTime: 30, duration: 100, percentage: 30, updatedAt: Date.now() },
    }));
    f.restart();
    assert.ok(await f.start());
    const { takeLegacyViewingRecovery } = await import('../src/services/LegacyViewingRecovery.js');
    const hasOwn = Object.hasOwn;
    let results;
    try {
        Object.hasOwn = undefined;
        results = ['progress', 'favourites', 'notifications'].map(kind => takeLegacyViewingRecovery(kind)?.(true));
    } finally {
        Object.hasOwn = hasOwn;
    }
    assert.deepEqual(results, [true, true, true]);
    const recovered = f.map.get(f.dataKey);
    f.restart();
    assert.ok(await f.start());
    for (const kind of ['progress', 'favourites', 'notifications']) assert.equal(takeLegacyViewingRecovery(kind), null);
    assert.equal(f.map.get(f.dataKey), recovered);
    assert.equal(f.favourites.getAll().length, 17);
    assert.equal(f.progress.get('movie:1').currentTime, 30);
});

test('progress recovery allows an episode result write but excludes positions which expire before confirmation', async t => {
    const f = await pendingLegacyRepair(t);
    const { writeCollection } = await import('../src/services/ScopedAccountData.js');
    const { PROGRESS_MAX_AGE_MS } = await import('../src/services/PlaybackPolicy.js');
    let now = Date.now();
    t.mock.method(Date, 'now', () => now);
    const position = { currentTime: 30, duration: 100, percentage: 30 };
    f.map.set('iptv_playback_progress', JSON.stringify({
        'movie:1': { ...position, updatedAt: now - PROGRESS_MAX_AGE_MS + 1 },
        'movie:2': { ...position, updatedAt: now },
    }));
    f.restart();
    assert.ok(await f.start());
    const restore = f.progress.takeLegacyRecovery();
    assert.equal(typeof restore, 'function');
    assert.equal(writeCollection('notifications', { enabled: true, subscriptions: {}, results: [], lastSuccess: 123 }), true);
    now += 2;
    assert.equal(restore(true), true);
    const data = JSON.parse(f.map.get(f.dataKey));
    assert.equal(data.legacyProgressRecovered, true);
    assert.equal(data.collections.notifications.lastSuccess, 123);
    assert.deepEqual(Object.keys(data.collections.progress), ['movie:2']);
});

test('outstanding companion confirmations respect privacy, active source and the exact shared bytes', async t => {
    for (const condition of ['privacy', 'source', 'bytes']) {
        await t.test(condition, async sub => {
            const f = await favouriteRepair(sub);
            const { takeLegacyViewingRecovery } = await import('../src/services/LegacyViewingRecovery.js');
            assert.ok(await f.start());
            const confirm = takeLegacyViewingRecovery('favourites');
            assert.equal(typeof confirm, 'function');

            if (condition === 'privacy') {
                const { reader, writer } = f.scope().bridge;
                assert.equal((await writer.commit({ scope: 'account',
                    expectedRevision: reader.getSnapshot().revisions.account,
                    values: { 'privacy.hideRecent': true },
                })).ok, true);
            } else if (condition === 'source') {
                f.scope().playlists = { selected: () => ({ kind: 'playlist' }) };
            } else f.map.set('iptv_favourites', f.map.get('iptv_favourites') + ' ');

            const before = f.map.get(f.dataKey);
            assert.equal(confirm(true), false);
            assert.equal(f.map.get(f.dataKey), before);
            assert.deepEqual(f.favourites.getAll(), []);
        });
    }
});

test('clearing an absent position during an offer supersedes it just like completion', async t => {
    const f = await pendingLegacyRepair(t);
    f.map.set('iptv_playback_progress', JSON.stringify({
        'movie:1': { currentTime: 30, duration: 100, percentage: 30, updatedAt: Date.now() },
    }));
    f.restart();
    assert.ok(await f.start());
    assert.equal(f.progress.saveImmediate('movie:1', 100, 100), true);
    const offer = f.progress.takeLegacyRecovery();
    const before = JSON.parse(f.map.get(f.dataKey));
    f.progress.clear('movie:1');
    const cleared = JSON.parse(f.map.get(f.dataKey));
    assert.deepEqual(before.collections.progress, cleared.collections.progress);
    assert.equal(cleared.revision, before.revision + 1);
    assert.equal(offer(true), false);
    assert.equal(JSON.parse(f.map.get(f.dataKey)).legacyProgressRecovered, undefined);
});

test('committed follow recovery notifies exactly once before a backgrounded picker closes', async t => {
    const f = await pendingLegacyRepair(t);
    const { fixture } = await import('./helpers/SettingsDom.js');
    const { default: HomePage } = await import('../src/pages/home/home.js');
    const { default: nav } = await import('../src/utils/WebOSBackHandler.js');
    const { default: notifications } = await import('../src/services/EpisodeNotificationsService.js');
    f.restart();
    assert.ok(await f.start());
    const notify = t.mock.fn();
    const page = new HomePage({ onLegacyFollowsRestored: notify });
    const { app, doc, key, pop } = fixture(t, { beforeCleanup: () => page.destroy() });
    page._container = app;
    t.mock.method(page, '_applyEpisodeResults', () => {});
    nav.pushPageState('home');
    await page.offerProgressRecovery();
    key('ArrowUp');
    key('Enter');
    const settle = () => new Promise(resolve => setImmediate(resolve));
    await settle();
    pop();
    await settle();
    assert.equal(doc.activeElement.textContent, 'Later');
    assert.equal(notify.mock.callCount(), 0);
    key('ArrowDown');
    key('Enter');
    assert.equal(notify.mock.callCount(), 1);
    doc.hidden = true;
    page.onBackground();
    await settle();
    pop();
    await settle();
    assert.equal(notifications.getSubscriptions().length, 3);
    assert.equal(notify.mock.callCount(), 1);
});
