import assert from 'node:assert/strict';
import test from 'node:test';
import { selectLiveOutput } from '../src/services/LiveOutputPolicy.js';

test('Auto selects permitted HLS when the declared direct TS has no device evidence', () => {
    assert.deepEqual(selectLiveOutput({ declared: '.TS ', allowed: [' .M3U8 ', 'ts'] }),
        { format: 'hls', extension: 'm3u8', reason: 'auto-hls' });
});

test('an authoritative unknown-only provider list and unverified TS both fail closed', () => {
    assert.equal(selectLiveOutput({ allowed: ['rtmp'] }).reason, 'provider-restriction');
    assert.equal(selectLiveOutput({ allowed: ['ts'] }).reason, 'ts-unverified');
    assert.equal(selectLiveOutput({ allowed: [] }).format, 'hls');
});

test('an explicit unsupported saved choice is preserved with safe Auto offered only if eligible', () => {
    assert.deepEqual(selectLiveOutput({ output: 'ts', allowed: ['hls', 'ts'] }),
        { reason: 'ts-unverified', autoAvailable: true });
    assert.deepEqual(selectLiveOutput({ output: 'hls', allowed: ['ts'] }),
        { reason: 'provider-restriction', autoAvailable: false });
});

test('a declared direct TS needs both provider permission and target evidence', () => {
    assert.equal(selectLiveOutput({ declared: 'ts', tsVerified: true }).format, 'hls');
    assert.deepEqual(selectLiveOutput({ declared: 'ts', allowed: ['ts', 'm3u8'], tsVerified: true }),
        { format: 'ts', extension: 'ts', reason: 'channel-declaration' });
});

test('the scoped catalog offers only verified choices and applies a committed change at the next boundary', async () => {
    const { createSettingsBridge } = await import('../src/integrations/settings/SettingsBridge.js');
    const { liveCapabilities } = await import('../src/services/LiveOutputPolicy.js');
    const store = new Map();
    const bridge = createSettingsBridge({
        session: { ownerId: 'owner', sourceId: 'source', styleId: 'style', generation: 1 },
        isCurrent: () => true,
        storage: { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) },
        capabilities: liveCapabilities,
    });
    assert.ok((await bridge.initialize()).ok);
    const output = bridge.reader.listSections().find(section => section.id === 'live').items[0];
    assert.deepEqual(output.allowed, ['auto', 'hls']);
    assert.equal(output.effectiveAt, 'next');
    assert.ok((await bridge.writer.commit({
        scope: 'account', expectedRevision: 0, values: { 'live.output': 'hls' },
    })).ok);
    assert.equal(bridge.reader.getSnapshot().effective['live.output'], 'auto');
    bridge.activatePending();
    assert.equal(bridge.reader.getSnapshot().effective['live.output'], 'hls');
    bridge.dispose();
});
