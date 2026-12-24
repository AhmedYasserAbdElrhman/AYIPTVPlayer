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
