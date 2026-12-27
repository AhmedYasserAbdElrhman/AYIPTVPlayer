import test from 'node:test';
import assert from 'node:assert/strict';
import { createSettingsBridge } from '../src/integrations/settings/SettingsBridge.js';
import * as appearance from '../src/integrations/settings/AppearanceAdapter.js';

const key = 'appearance.appStyle';
const options = ['sidebar', 'cinematic', 'quick-browse'];

async function open(data, owner = 'A', current = () => true) {
    const bridge = createSettingsBridge({
        session: { ownerId: owner, styleId: 'style-' + owner, generation: 1 },
        capabilities: { ...appearance.appStyleCapability, 'appearance.accent': true },
        storage: { getItem: k => data.get(k) ?? null, setItem: (k, value) => data.set(k, value) },
        isCurrent: current,
    });
    await bridge.initialize();
    return bridge;
}

const revision = bridge => ({ scope: 'appearance', expectedRevision: bridge.reader.getSnapshot().revisions.appearance });
const save = (bridge, value) => bridge.writer.commit({ ...revision(bridge), values: { [key]: value } });
const active = bridge => bridge.reader.getSnapshot().effective[key];

test('style commits once per change, survives restart and does not cross profiles', async () => {
    const data = new Map();
    const bridge = await open(data);
    assert.equal(active(bridge), 'sidebar');
    assert.equal(data.size, 0);
    assert.deepEqual(bridge.reader.listSections()[0].items.find(item => item.id === key).allowed, options);
    assert.equal((await save(bridge, 'film')).error, 'invalid-values');
    assert.ok((await save(bridge, 'cinematic')).ok);
    assert.equal(active(bridge), 'sidebar');
    bridge.activatePending();
    assert.equal(active(bridge), 'sidebar');
    assert.ok(bridge.activatePending(key).ok);
    assert.equal(active(bridge), 'cinematic');
    assert.equal(active(await open(data, 'B')), 'sidebar');
    assert.equal(active(await open(data)), 'cinematic');
    assert.equal((await save(bridge, 'cinematic')).revision, 1);
    assert.equal(data.size, 1);
});

test('failed and conflicting writes retain the last confirmation and stale sessions cannot write', async () => {
    let current = true;
    const data = new Map();
    const bridge = await open(data, 'A', () => current);
    const other = await open(data);
    assert.ok((await save(bridge, 'quick-browse')).ok);
    assert.equal((await save(other, 'cinematic')).error, 'conflict');
    data.set = () => { throw new Error('quota'); };
    assert.equal((await save(bridge, 'cinematic')).error, 'write-failed');
    assert.equal(active(await open(data)), 'quick-browse');
    current = false;
    assert.equal((await save(bridge, 'sidebar')).error, 'stale-session');
});

test('damaged field falls back without rewriting siblings or unreadable data', async () => {
    const record = { version: 1, ownerId: 'A', styleId: 'style-A', revision: 3,
        values: { [key]: 'unknown', 'appearance.accent': 'teal' } };
    for (const raw of [JSON.stringify(record), '{', JSON.stringify({ ...record, version: 2 })]) {
        const data = new Map([['iptv_appearance.style-A', raw]]);
        const bridge = await open(data);
        assert.equal(active(bridge), 'sidebar');
        if (raw === JSON.stringify(record)) assert.equal(bridge.reader.getSnapshot().effective['appearance.accent'], 'teal');
        else assert.equal((await save(bridge, 'cinematic')).ok, false);
        assert.equal(data.get('iptv_appearance.style-A'), raw);
    }
});

test('all three reset paths return the saved layout to Sidebar', async () => {
    for (const [operation, fields] of [['resetPreference', { id: key }], ['resetSection', { section: 'appearance' }], ['resetPreferences', {}]]) {
        const bridge = await open(new Map());
        assert.ok((await save(bridge, 'quick-browse')).ok);
        bridge.activatePending(key);
        assert.ok((await bridge.writer[operation]({ ...revision(bridge), ...fields })).ok);
        assert.equal(active(bridge), 'quick-browse');
        bridge.activatePending(key);
        assert.equal(active(bridge), 'sidebar');
    }
});
