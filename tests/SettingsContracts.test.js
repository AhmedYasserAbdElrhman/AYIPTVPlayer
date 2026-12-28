import test from 'node:test';
import assert from 'node:assert/strict';
import { createCatalog } from '../src/settings/index.js';
import { createSettingsBridge } from '../src/integrations/settings/SettingsBridge.js';

test('catalog validates unique scalar choices, defaults, dependencies and descriptor metadata', () => {
    const { definitions } = createCatalog();
    const first = definitions[0];
    for (const bad of [
        { defaultValue: 'missing' }, { allowed: [null] }, { allowed: [first.defaultValue, first.defaultValue] },
        { owner: 'shared' }, { id: '__proto__' }, { control: 'action' }, { helpKey: '' },
        { minimumFrom: 'player.missing' }, { order: -1 },
    ]) assert.throws(() => createCatalog([{ ...first, ...bad }]), TypeError);
    assert.throws(() => createCatalog([...definitions, first]), TypeError);
    assert.throws(() => { first.allowed.push(12); }, TypeError);
    assert.throws(() => { first.owner = 'account'; }, TypeError);
    assert.ok(Object.isFrozen(definitions));
});

test('a description adds an existing control with a 12-second option and independent default', () => {
    const { definitions } = createCatalog();
    const duration = definitions.find(d => d.id === 'player.controlsSeconds');
    const values = [...duration.allowed, 12];
    const extra = { ...duration, id: 'sample.timeout', section: 'sample', allowed: values, defaultValue: 12 };
    const catalog = createCatalog([...definitions, extra]);
    values.length = 0;
    assert.equal(catalog.definitions.at(-1).defaultValue, 12);
    assert.ok(catalog.definitions.at(-1).allowed.includes(12));
    assert.equal(duration.defaultValue, 4);
    assert.ok(!duration.allowed.includes(12));
});

function bridge(options = {}) {
    const data = new Map();
    return createSettingsBridge({
        session: { ownerId: 'A', styleId: 'a', generation: 1 },
        isCurrent: () => true,
        storage: { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) },
        ...options,
    });
}

test('a reader cannot write, perform actions or expose undelivered controls', async () => {
    const { initialize, reader, writer, dispose } = bridge();
    await initialize();
    assert.deepEqual(Object.keys(reader).sort(), ['getSnapshot', 'listSections', 'subscribe']);
    assert.deepEqual(reader.listSections(), []);
    const result = await writer.commit({ scope: 'account', expectedRevision: 0, values: { 'player.controlsSeconds': 2 } });
    assert.equal(result.error, 'unavailable');
    assert.equal(writer.runAction, undefined);
    assert.ok(Object.isFrozen(reader) && Object.isFrozen(writer));
    dispose();
    assert.equal(reader.getSnapshot().ready, false);
});

test('the bridge applies a fixed capability allowlist and keeps actions outside preference records', async () => {
    const choices = ['dark', 'black'];
    let count = 0;
    const app = bridge({
        capabilities: { 'appearance.theme': choices, 'appearance.highContrast': true },
        actions: { check: () => { count++; return true; }, fail: () => { throw new Error('synthetic'); } },
    });
    await app.initialize();
    choices.push('light');
    assert.deepEqual(app.reader.listSections()[0].items[0].allowed, ['dark', 'black']);
    assert.equal((await app.runAction('unknown')).error, 'unavailable');
    assert.equal((await app.runAction('toString')).error, 'unavailable');
    assert.equal((await app.runAction('fail')).error, 'action-failed');
    assert.ok((await app.runAction('check')).ok);
    assert.equal(count, 1);
    assert.deepEqual(app.reader.getSnapshot().saved, {});
    app.dispose();
    assert.equal((await app.runAction('check')).error, 'stale-session');
});

test('a new section round-trips via the same bridge, adapter, timing and reset contracts', async () => {
    const { definitions } = createCatalog();
    const sample = {
        ...definitions.find(d => d.id === 'player.controlsSeconds'),
        id: 'sample.timeout', section: 'sample', defaultValue: 4, allowed: [4, 12], effectiveAt: 'next',
    };
    const data = new Map();
    const options = {
        catalog: createCatalog([...definitions, sample]), capabilities: { [sample.id]: true },
        storage: { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) },
    };
    const app = bridge(options);
    await app.initialize();
    assert.equal(app.reader.listSections()[0].id, 'sample');
    const request = { scope: 'account', expectedRevision: 0, values: { [sample.id]: 12 } };
    assert.equal(app.writer.preview(request).error, 'delayed');
    assert.ok((await app.writer.commit(request)).ok);
    const snapshot = app.reader.getSnapshot();
    assert.equal(snapshot.saved[sample.id], 12);
    assert.equal(snapshot.effective[sample.id], 4);
    assert.deepEqual(snapshot.pending, [sample.id]);
    assert.ok(app.activatePending().ok);
    assert.equal(app.reader.getSnapshot().effective[sample.id], 12);
    app.dispose();
    const restored = bridge(options);
    await restored.initialize();
    assert.equal(restored.reader.getSnapshot().effective[sample.id], 12);
    assert.ok((await restored.writer.resetSection({ scope: 'account', section: 'sample', expectedRevision: 1 })).ok);
    restored.activatePending();
    assert.equal(restored.reader.getSnapshot().effective[sample.id], 4);
});

test('related seek fields cannot be applied at different times', () => {
    const { definitions } = createCatalog();
    const mixed = definitions.map(d => d.id === 'player.fastSeekSeconds' ? { ...d, effectiveAt: 'next' } : d);
    assert.throws(() => createCatalog(mixed), TypeError);
});

test('a nonempty capability allowlist must accept its safe default before applying', () => {
    let applied = false;
    assert.throws(() => bridge({
        capabilities: { 'player.controlsSeconds': [6, 10] },
        apply() { applied = true; },
    }), TypeError);
    assert.equal(applied, false);
});

test('catalog permits disjoint minimum pairs and rejects a shared lower bound', () => {
    const { definitions } = createCatalog();
    const lower = definitions.find(d => d.id === 'player.seekSeconds');
    const upper = definitions.find(d => d.id === 'player.fastSeekSeconds');
    const otherLower = { ...lower, id: 'sample.seekSeconds' };
    const otherUpper = { ...upper, id: 'sample.fastSeekSeconds', minimumFrom: otherLower.id };
    assert.doesNotThrow(() => createCatalog([...definitions, otherLower, otherUpper]));
    assert.throws(() => createCatalog([
        ...definitions, { ...otherUpper, minimumFrom: lower.id },
    ]), TypeError);
});
