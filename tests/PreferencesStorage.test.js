import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryPreferences, createPreferencesStorage } from '../src/integrations/settings/PreferencesStorage.js';

const scope = { kind: 'appearance', ownerId: 'A', styleId: 'a', generation: 4 };
const privateScope = { ...scope, kind: 'account' };
const key = 'iptv_appearance.a';
const contrast = 'appearance.highContrast';
const current = () => true;

function fixture(type) {
    const data = new Map();
    const io = {
        get(key) { return data.get(key); },
        set(key, value) { data.set(key, value); },
    };
    const repository = type === 'memory' ? createMemoryPreferences(io) : createPreferencesStorage({
        getItem(key) { return io.get(key) ?? null; },
        setItem(key, value) { io.set(key, String(value)); },
    });
    return { repository, io, data };
}

for (const type of ['memory', 'web']) {
    test(type + ' reads absent data without writing and persists isolated immutable values', async () => {
        const { repository, data } = fixture(type);
        assert.deepEqual(await repository.read(scope, current), {
            ok: true, revision: 0, values: {}, legacyMigrated: false,
        });
        assert.equal(data.size, 0);
        const values = { [contrast]: false };
        const result = await repository.write(scope, 0, values, current);
        values[contrast] = true;
        assert.deepEqual(result, { ok: true, revision: 1, values: { [contrast]: false }, legacyMigrated: true });
        assert.throws(() => { result.values[contrast] = true; }, TypeError);
        const restored = await repository.read(scope, current);
        assert.deepEqual(restored, result);
        assert.notEqual(result.values, restored.values);
        assert.ok(Object.isFrozen(restored.values) && Object.isFrozen(restored));
        assert.deepEqual(JSON.parse(data.get(key)), {
            version: 1, ownerId: 'A', styleId: 'a', revision: 1, values: { [contrast]: false }, legacyMigrated: true,
        });
        assert.equal((await repository.read({ ...scope, ownerId: 'B' }, current)).error, 'owner-mismatch');
        assert.equal((await repository.write({ ...scope, ownerId: 'B' }, 1, {}, current)).error, 'owner-mismatch');
        const other = { ...scope, ownerId: 'B', styleId: 'b' };
        assert.equal((await repository.read(other, current)).revision, 0);
        assert.equal((await repository.write(other, 0, { [contrast]: true }, current)).revision, 1);
        assert.equal((await repository.write(privateScope, 0, { 'player.controlsSeconds': 6 }, current)).revision, 1);
        assert.ok(data.has('iptv_preferences.account.A'));
        assert.deepEqual(await repository.read(scope, current), result);
    });

    test(type + ' checks revision, generation, scope and schema before mutating storage', async () => {
        const { repository, data, io } = fixture(type);
        const write = (...args) => repository.write(...args);
        for (const bad of [{ ownerId: '' }, { styleId: '../' }, { kind: 'all' }, { generation: -1 }]) {
            assert.equal((await write({ ...scope, ...bad }, 0, {}, current)).error, 'invalid-scope');
        }
        for (const values of [[], null, { unknown: 0 }, { [contrast]: 'false' }, { 'locale.language': 'ar' }]) {
            assert.equal((await write(scope, 0, values, current)).error, 'invalid-values');
        }
        assert.equal((await write(privateScope, 0, {
            'player.seekSeconds': 30, 'player.fastSeekSeconds': 15,
        }, current)).error, 'invalid-values');
        for (const revision of [undefined, -1, '0', 0.5]) {
            assert.equal((await write(scope, revision, {}, current)).error, 'invalid-revision');
        }
        assert.equal((await write(scope, 0, {}, () => false)).error, 'stale-session');
        let active = true;
        io.get = () => { active = false; };
        assert.equal((await write(scope, 0, {}, () => active)).error, 'stale-session');
        assert.equal(data.size, 0);
        io.get = key => data.get(key);
        assert.equal((await write(scope, 0, { [contrast]: true }, current)).revision, 1);
        assert.equal((await write(scope, 0, {}, current)).error, 'conflict');
        assert.equal((await repository.read(scope, current)).values[contrast], true);
    });

    test(type + ' isolates invalid fields, preserves unreadable or future records and never silently recovers', async () => {
        const { repository, data } = fixture(type);
        const record = { version: 1, ownerId: 'A', styleId: 'a', revision: 2, values: {
            [contrast]: false, 'appearance.theme': 0, 'locale.language': 'ar', extra: true,
        } };
        data.set(key, JSON.stringify(record));
        assert.deepEqual((await repository.read(scope, current)).values, { [contrast]: false });
        assert.equal(JSON.parse(data.get(key)).values.extra, true);
        for (const [raw, error] of [
            ['{', 'corrupt'], ['null', 'corrupt'], ['[]', 'corrupt'],
            [JSON.stringify({ ...record, revision: -1 }), 'corrupt'],
            [JSON.stringify({ ...record, values: [] }), 'corrupt'],
            [JSON.stringify({ ...record, legacyMigrated: 1 }), 'corrupt'],
            [JSON.stringify({ ...record, version: 2 }), 'newer-schema'],
            [JSON.stringify({ ...record, styleId: 'other' }), 'owner-mismatch'],
        ]) {
            data.set(key, raw);
            assert.equal((await repository.read(scope, current)).error, error);
            assert.equal((await repository.write(scope, 2, {}, current)).error, error);
            assert.equal(data.get(key), raw);
        }
    });

    test(type + ' reports read denial and full storage without leaking details or deleting unrelated records', async () => {
        const { repository, data, io } = fixture(type);
        data.set('unrelated', 'untouched');
        const fail = () => { throw new Error('synthetic sensitive detail'); };
        io.set = fail;
        assert.deepEqual(await repository.write(scope, 0, {}, current), { ok: false, error: 'write-failed' });
        io.get = fail;
        assert.deepEqual(await repository.read(scope, current), { ok: false, error: 'read-failed' });
        assert.deepEqual(await repository.write(scope, 0, {}, current), { ok: false, error: 'read-failed' });
        assert.deepEqual([...data], [['unrelated', 'untouched']]);
    });
}

test('ambiguous style data in an account key stays untouched', () => {
    const { data, repository } = fixture('web');
    const name = 'iptv_preferences.account.A';
    const raw = JSON.stringify({ version: 1, revision: 2, ownerId: 'A', styleId: 'a', values: {} });
    data.set(name, raw);
    assert.equal(repository.write(privateScope, 2, {}, current).error, 'owner-mismatch');
    assert.equal(data.get(name), raw);
});

test('denied acquisition of Web Storage returns a safe result', () => {
    const repository = createPreferencesStorage(() => { throw new Error('synthetic'); });
    assert.deepEqual(repository.read(scope, current), { ok: false, error: 'read-failed' });
});

test('a write uses one acquired store for its revision check and mutation', () => {
    const first = new Map();
    const newer = JSON.stringify({ version: 2, ownerId: 'A', styleId: 'a' });
    const second = new Map([[key, newer]]);
    const stores = [first, second].map(data => ({
        getItem: name => data.get(name) ?? null,
        setItem: (name, value) => data.set(name, value),
    }));
    let acquisitions = 0;
    const repository = createPreferencesStorage(() => stores[acquisitions++]);
    const result = repository.write(scope, 0, { [contrast]: true }, current);
    assert.equal(result.revision, 1);
    assert.equal(acquisitions, 1);
    assert.equal(JSON.parse(first.get(key)).values[contrast], true);
    assert.equal(repository.read(scope, current).error, 'newer-schema');
    assert.equal(second.get(key), newer);
});
