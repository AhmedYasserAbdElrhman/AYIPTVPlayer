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

async function application(t) {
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
    let calls = 0;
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
    t.mock.method(CryptoHelper, 'encrypt', async () => 'synthetic-active-ciphertext');
    t.mock.method(CryptoHelper, 'decrypt', async () => JSON.stringify({ username: 'test-account', password: 'test-secret' }));
    t.mock.method(client, 'execute', async () => {
        ++calls;
        if (verification) await verification;
        return { user_info: { auth: Number(!reject), username: 'test-account' } };
    });

    function restart() {
        auth.logout();
        Settings.forgetConnection();
        Settings._initialized = false;
        scope = createRetainedAccountScope({ storage, crypto: webcrypto, keys, clock: () => now });
        configureAccountScope(scope);
        return scope;
    }

    restart();
    return {
        map, storage, auth, Settings, progress, restart, captureAccountGuard,
        scope: () => scope, now: value => { now = value; },
        pause: value => { verification = value; }, denyLogin: value => { reject = value; },
        calls: () => calls, currentKey: () => key, loseKey: () => { key = undefined; },
        start: () => new SplashPage().run(),
        login: host => auth.login(host, '80', 'test-account', 'test-secret'),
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
