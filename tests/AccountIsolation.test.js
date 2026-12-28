import assert from 'node:assert/strict';
import test from 'node:test';

function fixture() {
    const map = new Map();
    const storage = {
        getItem: key => map.get(key) ?? null,
        setItem: (key, value) => map.set(key, String(value)),
        removeItem: key => map.delete(key),
    };
    const values = new Map();
    let nextId = 0;
    const options = {
        storage,
        issueId: () => ('test' + ++nextId).padEnd(16, '_'),
        protect: async value => {
            const id = 'protected-' + values.size;
            values.set(id, value);
            return id;
        },
        unprotect: async id => values.get(id),
    };
    return { map, storage, options };
}

function connection(host, { port = '80', username = 'test', password = 'fixture', useSSL = false } = {}) {
    return { server: { host, port, useSSL }, credentials: { username, password } };
}

test('provider origin and exact verified user identify owners, including after password rotation', async () => {
    const { AccountScope } = await import('../src/services/AccountScope.js');
    const { options } = fixture();
    const scope = new AccountScope(options);
    const identity = c => scope.resolve(c, c.credentials.username, () => true);
    const a = await identity(connection('ONE.invalid'));
    assert.deepEqual(await identity(connection('one.invalid', { password: 'rotated' })), a);
    for (const candidate of [
        connection('two.invalid'),
        connection('one.invalid', { port: '81' }),
        connection('one.invalid', { useSSL: true }),
        connection('one.invalid', { username: 'TEST' }),
    ]) assert.notEqual((await identity(candidate)).ownerId, a.ownerId);
    await assert.rejects(scope.resolve(connection('one.invalid'), 'different', () => true));
});

test('verified sign-ins isolate colliding history, favourites, progress and subscriptions', async t => {
    const { AccountScope, configureAccountScope, captureAccountGuard } = await import('../src/services/AccountScope.js');
    const { AccountMigration } = await import('../src/services/AccountMigration.js');
    const { default: auth } = await import('../src/api/XtreamAuth.js');
    const { default: client } = await import('../src/api/XtreamClient.js');
    const { default: Settings } = await import('../src/config/settings.js');
    const { default: CryptoHelper } = await import('../src/utils/CryptoHelper.js');
    const { default: history } = await import('../src/services/WatchHistoryService.js');
    const { default: Progress } = await import('../src/services/PlaybackProgressService.js');
    const { default: favourites } = await import('../src/services/FavouritesService.js');
    const { default: notifications } = await import('../src/services/EpisodeNotificationsService.js');
    const { default: Entry } = await import('../src/models/WatchHistoryEntry.js');
    const { default: Router } = await import('../src/api/router.js');
    const { storage, options, map } = fixture();
    let activeOwnerId;
    let denyNewBinding = false;
    let dueAfterMigration = false;
    const migration = new AccountMigration({ storage });
    const scope = new AccountScope({
        ...options, migration,
        isEligible: binding => !binding.activationId || !denyNewBinding || binding.ownerId === activeOwnerId,
        settingsOptions: { capabilities: { 'appearance.highContrast': true } },
    });
    const originalMigration = migration.run.bind(migration);
    t.mock.method(migration, 'run', async input => {
        const outcome = await originalMigration(input);
        if (dueAfterMigration) denyNewBinding = true;
        return outcome;
    });
    const previous = Settings.export(true);
    t.after(() => {
        auth.logout();
        configureAccountScope(null);
        Object.assign(Settings, previous);
        delete globalThis.localStorage;
    });
    globalThis.localStorage = storage;
    configureAccountScope(scope);
    t.mock.method(CryptoHelper, 'encrypt', async () => 'synthetic-ciphertext');
    t.mock.method(client, 'execute', async () => ({ user_info: { auth: 1, username: 'test' } }));
    t.mock.method(favourites, '_dispatch', () => {});
    const signIn = host => auth.login(host, '80', 'test', 'fixture');
    const record = name => history.add(Entry.fromPlayRequest({
        title: name, contentId: '7', contentType: 'movie',
        url: Router.stream('movie', '7', 'mp4'), thumbnail: 'https://image.invalid/?signed=1',
    }));
    await signIn('one.invalid');
    const bridge = scope.bridge;
    activeOwnerId = scope.capture().ownerId;
    assert.equal(bridge.reader.getSnapshot().ready, true);
    assert.equal((await bridge.writer.commit({
        scope: 'appearance', expectedRevision: 0, values: { 'appearance.highContrast': true },
    })).ok, true);
    const stale = captureAccountGuard();
    record('Owner A');
    Progress.saveImmediate('movie:7', 40, 200);
    favourites.add({ id: 'movie:7', type: 'movie', name: 'Owner A' });
    notifications.subscribe({ id: '7', name: 'Owner A' }, ['11']);
    const oldSettings = map.get('iptv_settings');
    denyNewBinding = true;
    await assert.rejects(signIn('denied.invalid'));
    assert.equal(map.get('iptv_settings'), oldSettings);
    assert.equal(scope.bridge, bridge);
    assert.equal(stale(), true);
    assert.equal(bridge.reader.getSnapshot().ready, true);
    denyNewBinding = false;
    dueAfterMigration = true;
    await assert.rejects(signIn('late-denied.invalid'));
    assert.equal(map.get('iptv_settings'), oldSettings);
    assert.equal(scope.bridge, bridge);
    dueAfterMigration = false;
    denyNewBinding = false;
    await signIn('two.invalid');
    assert.equal(stale(), false);
    assert.equal(bridge.reader.getSnapshot().ready, false);
    assert.equal(scope.bridge.reader.getSnapshot().effective['appearance.highContrast'], false);
    assert.equal(history.getById('movie:7'), null);
    assert.equal(Progress.get('movie:7'), null);
    assert.equal(favourites.has('movie:7'), false);
    assert.equal(notifications.isSubscribed('7'), false);
    assert.equal(Progress.saveImmediate('movie:7', 90, 200, stale), false);
    record('Owner B');
    await signIn('one.invalid');
    const entry = history.getById('movie:7');
    assert.equal(entry.name, 'Owner A');
    assert.equal(entry.url, '');
    assert.equal(entry.getPlaybackUrl(), Router.stream('movie', '7', 'mp4'));
    assert.equal(Progress.get('movie:7').currentTime, 40);
    assert.equal(favourites.has('movie:7'), true);
    assert.equal(notifications.isSubscribed('7'), true);
    assert.equal(scope.bridge.reader.getSnapshot().effective['appearance.highContrast'], true);
    const getItem = storage.getItem;
    let deny = true;
    storage.getItem = key => {
        if (deny && key.startsWith('iptv_account_data.')) {
            deny = false;
            throw new Error('denied');
        }
        return getItem(key);
    };
    assert.equal(favourites.add({ id: 'movie:8', type: 'movie', name: 'Sample' }), false);
    assert.equal(favourites.has('movie:7'), true);
    assert.equal(favourites.has('movie:8'), false);
    const data = [...map.entries()].filter(([key]) => key.startsWith('iptv_account_data.')).map(([, value]) => value);
    assert.equal(data.length, 2);
    assert.doesNotMatch(data.join(''), /https?:|fixture|signed/);
    storage.removeItem('iptv_settings');
    assert.equal(auth.isAuthenticated(), false);
    assert.equal(history.getById('movie:7'), null);
});

test('a late poster cannot populate the next owner image cache or touch the old node', async t => {
    const { default: images } = await import('../src/utils/ImageCache.js');
    const originalFetch = globalThis.fetch;
    const pending = [];
    globalThis.fetch = async () => new Promise(resolve => pending.push(resolve));
    t.after(() => {
        images.clear();
        if (originalFetch) globalThis.fetch = originalFetch;
        else delete globalThis.fetch;
    });
    const poster = () => ({ isConnected: true, classList: { add() {} }, style: {} });
    const old = poster(), fresh = poster();
    const url = 'https://sample.invalid/image';
    const response = bytes => ({ ok: true, blob: async () => new Blob([bytes]) });
    images.load(url, old);
    images.clear();
    images.load(url, fresh);
    pending[0](response('old'));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(old.src, undefined);
    assert.equal(fresh.src, undefined);
    pending[1](response('current'));
    await new Promise(resolve => setImmediate(resolve));
    assert.match(fresh.src, /^blob:/);
    const cached = poster();
    images.load(url, cached);
    assert.equal(cached.src, fresh.src);
    assert.equal(pending.length, 2);
});
