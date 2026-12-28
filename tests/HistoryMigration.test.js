import assert from 'node:assert/strict';
import test from 'node:test';

test('history references validate exact account, media and extension before removing URLs', async () => {
    const { capturePlaybackReference, resolvePlaybackReference } = await import('../src/services/PlaybackReference.js');
    const binding = { ownerId: 'owner', sourceId: 'source' };
    const item = { contentType: 'episode', contentId: '7', seriesId: '12', season: '1' };
    const credentials = {
        server: { host: 'one.invalid', port: '80' },
        credentials: { username: 'synthetic', password: 'demo' },
    };
    const url = 'http://one.invalid:80/series/synthetic/demo/7.mp4';
    const reference = capturePlaybackReference({ ...item, url }, binding, credentials);
    assert.ok(reference);
    assert.doesNotMatch(JSON.stringify(reference), /https?:|synthetic|demo/);
    assert.equal(resolvePlaybackReference(reference, item, binding, credentials), url);
    assert.equal(resolvePlaybackReference(reference, item, { ...binding, ownerId: 'other' }, credentials), null);
    assert.equal(resolvePlaybackReference(reference, { ...item, contentId: '8' }, binding, credentials), null);
    assert.equal(capturePlaybackReference({ ...item, url: url + '?signed=value' }, binding, credentials), null);
});

test('proved records survive interruption after staging, and ambiguous keys stay quarantined', async () => {
    const { AccountMigration } = await import('../src/services/AccountMigration.js');
    const map = new Map();
    let quota = true;
    const storage = {
        getItem: key => map.get(key) ?? null,
        setItem: (key, value) => {
            if (quota && key.startsWith('iptv_account_data.')) throw new Error('quota');
            map.set(key, value);
        },
        removeItem: key => map.delete(key),
    };
    const connection = {
        server: { host: 'one.invalid', port: '80' },
        credentials: { username: 'synthetic', password: 'demo' },
    };
    const session = { ownerId: 'owner', sourceId: 'source' };
    const legacyHistory = 'iptv_watch_history';
    const legacyFavorites = 'iptv_favourites';
    storage.setItem(legacyHistory, JSON.stringify([{
        id: 'movie:7', contentId: '7', contentType: 'movie', name: 'Sample',
        url: 'http://one.invalid:80/movie/synthetic/demo/7.mp4', thumbnail: 'https://sample.invalid/?signed=1',
    }]));
    storage.setItem(legacyFavorites, JSON.stringify([{ id: 'movie:7', type: 'movie', name: 'Unknown' }]));
    const upgrade = new AccountMigration({ storage, digest: async value => String(value.length) });
    await assert.rejects(upgrade.run({ session, connection, current: () => true, legacyVerified: true }));
    assert.ok(map.has(legacyHistory));
    quota = false;
    const result = await upgrade.run({ session, connection, current: () => true, legacyVerified: true });
    assert.equal(result.ok, true);
    assert.equal(result.quarantined.includes(legacyFavorites), true);
    const scoped = JSON.parse(storage.getItem('iptv_account_data.owner'));
    assert.equal(scoped.collections.history.length, 1);
    assert.equal(scoped.collections.history[0].reference.mediaId, '7');
    assert.doesNotMatch(JSON.stringify(scoped), /https?:|synthetic|signed/);
    assert.equal(map.has(legacyHistory), false);
    assert.equal(map.has(legacyFavorites), true);
});

test('an interrupted upgrade never retires legacy records over damaged installed data', async () => {
    const { AccountMigration } = await import('../src/services/AccountMigration.js');
    const { createHash } = await import('node:crypto');
    const map = new Map();
    const owner = { ownerId: 'owner', sourceId: 'source' };
    const legacy = 'iptv_watch_history';
    let denyRetirement = true;
    const storage = {
        getItem: key => map.get(key) ?? null,
        setItem: (key, value) => map.set(key, value),
        removeItem: key => {
            if (denyRetirement && key === legacy) throw new Error('denied');
            map.delete(key);
        },
    };
    const connection = {
        server: { host: 'one.invalid', port: '80' },
        credentials: { username: 'test', password: 'synthetic' },
    };
    const history = [{
        contentType: 'movie', contentId: '7', name: 'Sample',
        url: 'http://one.invalid:80/movie/test/synthetic/7.mp4',
    }];
    storage.setItem(legacy, JSON.stringify(history));
    const upgrade = new AccountMigration({
        storage, digest: async value => createHash('sha256').update(value).digest('hex'),
    });
    const input = { session: owner, connection, current: () => true, legacyVerified: true };
    await assert.rejects(upgrade.run(input));
    const key = 'iptv_account_data.owner';
    const original = map.get(key);
    const changed = JSON.parse(original);
    changed.collections.history = [];
    storage.setItem(key, JSON.stringify(changed));
    denyRetirement = false;
    await assert.rejects(upgrade.run({ ...input, legacyVerified: false }));
    assert.ok(map.has(legacy));
    storage.setItem(key, original);
    assert.equal((await upgrade.run({ ...input, legacyVerified: false })).ok, true);
    assert.equal(map.has(legacy), false);
});

test('a different authenticated owner cannot claim mixed or unidentified legacy records', async () => {
    const { AccountMigration } = await import('../src/services/AccountMigration.js');
    const { createHash } = await import('node:crypto');
    const map = new Map();
    const storage = {
        getItem: key => map.get(key) ?? null,
        setItem: (key, value) => map.set(key, value),
        removeItem: key => map.delete(key),
    };
    const upgrade = new AccountMigration({
        storage, digest: async value => createHash('sha256').update(value).digest('hex'),
    });
    const history = host => ({ contentType: 'movie', contentId: '7', url: `http://${host}:80/movie/test/synthetic/7.mp4` });
    map.set('iptv_watch_history', JSON.stringify([history('first.invalid'), history('other.invalid')]));
    map.set('iptv_playback_progress', JSON.stringify({ 'movie:7': { currentTime: 40, duration: 200, percentage: 20 } }));
    const input = host => ({
        connection: { server: { host, port: '80' }, credentials: { username: 'test', password: 'synthetic' } },
        current: () => true,
    });
    const first = await upgrade.run({ ...input('first.invalid'), session: { ownerId: 'a', sourceId: 'a' }, legacyVerified: true });
    assert.deepEqual(first.quarantined, ['iptv_watch_history', 'iptv_playback_progress']);
    await upgrade.run({ ...input('other.invalid'), session: { ownerId: 'b', sourceId: 'b' }, legacyVerified: false });
    assert.equal(map.has('iptv_account_data.b'), false);
    assert.equal(JSON.parse(map.get('iptv_account_data.a')).collections.history.length, 1);
    assert.ok(map.has('iptv_watch_history'));
});

test('migration quarantines conflicting IDs and duplicate canonical history while keeping the furthest verified episode', async () => {
    const { AccountMigration } = await import('../src/services/AccountMigration.js');
    const { createHash } = await import('node:crypto');
    const map = new Map();
    const storage = {
        getItem: key => map.get(key) ?? null,
        setItem: (key, value) => map.set(key, value),
        removeItem: key => map.delete(key),
    };
    const key = 'iptv_watch_history';
    map.set(key, JSON.stringify([{
        id: 'movie:1', contentType: 'movie', contentId: '7',
        url: 'http://one.invalid:80/movie/test/synthetic/7.mp4',
    }, {
        id: false, contentType: 'movie', contentId: '8', url: 'http://one.invalid:80/movie/test/synthetic/8.mp4',
    }, ...[3, 7].map(id => ({
        id: 'episode:12:1:' + id, contentType: 'episode', contentId: String(id),
        seriesId: '12', season: '1', episodeIdx: id - 1, lastWatchedAt: 10 - id,
        url: 'http://one.invalid:80/series/test/synthetic/' + id + '.mp4',
    }))]));
    const upgrade = new AccountMigration({
        storage, digest: async value => createHash('sha256').update(value).digest('hex'),
    });
    const result = await upgrade.run({
        session: { ownerId: 'owner', sourceId: 'source' },
        connection: {
            server: { host: 'one.invalid', port: '80' },
            credentials: { username: 'test', password: 'synthetic' },
        },
        current: () => true, legacyVerified: true,
    });
    assert.deepEqual(result.quarantined, [key]);
    assert.ok(map.has(key));
    const history = JSON.parse(map.get('iptv_account_data.owner')).collections.history;
    assert.deepEqual(history.map(entry => [entry.id, entry.contentId]), [['series:12', '7']]);
});
