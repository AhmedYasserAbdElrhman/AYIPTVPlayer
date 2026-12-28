import assert from 'node:assert/strict';
import test from 'node:test';
import { liveCapabilitiesForDevice, selectLiveOutput } from '../src/services/LiveOutputPolicy.js';

test('the LG model and software tested with provider TS enable the third Live output choice', () => {
    const device = { modelName: '43UQ80006LD', platformVersion: '04.60.92' };
    const output = info => liveCapabilitiesForDevice(info)['live.output'];
    assert.deepEqual(output(JSON.stringify(device)), ['auto', 'hls', 'ts']);
    for (const info of [
        null, '', 'malformed', 'null', '{}',
        JSON.stringify({ ...device, modelName: '43UQ80006LB' }),
        JSON.stringify({ ...device, platformVersion: '04.60.93' }),
    ]) assert.deepEqual(output(info), ['auto', 'hls']);
    assert.equal(selectLiveOutput({ output: 'ts', tsVerified: true, allowed: ['hls'] }).reason, 'provider-restriction');
});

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

test('one-time Auto bypasses a scoped exception and the global choice', () => {
    const inputs = { output: 'hls', channelOutput: 'ts', allowed: ['hls', 'ts'], tsVerified: true };
    assert.equal(selectLiveOutput(inputs).format, 'ts');
    assert.equal(selectLiveOutput({ ...inputs, autoOnce: true }).format, 'hls');
});

test('automatic output exposes only one allowed and proven alternative', () => {
    const inputs = { alternate: true, allowed: ['hls', 'ts'] };
    assert.equal(selectLiveOutput(inputs).alternate, undefined);
    assert.deepEqual(selectLiveOutput({ ...inputs, tsVerified: true }).alternate,
        { format: 'ts', extension: 'ts', reason: 'alternate-output' });
    assert.equal(selectLiveOutput({ ...inputs, tsVerified: true, channelOutput: 'hls' }).alternate, undefined);
    assert.equal(selectLiveOutput({ ...inputs, tsVerified: true, autoOnce: true }).alternate, undefined);
});

test('channel exceptions isolate colliding IDs across account sources and reject a stale editor', async t => {
    const { configureAccountScope } = await import('../src/services/AccountScope.js');
    const { liveChannelEditor, channelOutput } = await import('../src/services/LiveChannelOutput.js');
    const { default: service } = await import('../src/api/LiveService.js');
    const storage = new Map();
    const bindings = [
        { ownerId: 'viewer-a', sourceId: 'provider-a', generation: 1 },
        { ownerId: 'viewer-b', sourceId: 'provider-b', generation: 2 },
    ];
    let binding = bindings[0];
    configureAccountScope({
        storage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
        capture: () => binding, isCurrent: candidate => candidate === binding, dispose() {},
    });
    t.after(() => configureAccountScope(null));
    const channel = { stream_id: 47 };
    const inputs = { current: () => true, session: { userInfo: { allowedOutputFormats: ['hls', 'ts'] } } };
    const editor = service.resolvePlayback(channel, inputs).editor;
    assert.deepEqual(editor.options, ['inherit', 'hls']);
    assert.equal(editor.save('ts').ok, false);
    assert.equal(editor.save('hls').ok, true);
    assert.equal(channelOutput(48), 'inherit');
    assert.equal(service.resolvePlayback(channel, inputs).reason, 'channel-preference');
    binding = bindings[1];
    assert.equal(editor.save('inherit').ok, false);
    assert.equal(channelOutput(47), 'inherit');
    assert.equal(service.resolvePlayback(channel, inputs).reason, 'auto-hls');
    binding = { ...bindings[0], generation: 3 };
    assert.equal(channelOutput(47), 'hls');
    assert.equal(liveChannelEditor(47, ['hls']).save('inherit').ok, true);
    assert.equal(channelOutput(47), 'inherit');
});
