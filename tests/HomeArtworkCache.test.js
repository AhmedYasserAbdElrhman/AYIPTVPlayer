import test from 'node:test';
import assert from 'node:assert/strict';
import { createHomeArtworkCache } from '../src/integrations/settings/HomeArtworkStorage.js';

const identity = { ownerId: 'owner_artwork_fixture', sourceId: 'source_artwork_fixture' };
const preview = 'data:image/jpeg;base64,/9j/AA==';

function fixture() {
    const map = new Map();
    const storage = {
        getItem: key => map.get(key) ?? null,
        setItem: (key, value) => map.set(key, value),
        removeItem: key => map.delete(key),
    };
    let now = 0;
    let active = true;
    const open = (binding = identity) => createHomeArtworkCache(storage, binding, () => active, () => now);
    return { map, open, stop: () => { active = false; }, tick: () => { now += 2 * 86400000; } };
}

test('Home previews survive reopening for the exact owner and source and expire', () => {
    const f = fixture();
    assert.equal(f.open().put('movie:7', '9', preview), true);
    assert.deepEqual(f.open().get('movie:7'), { category: '9', preview });
    assert.equal(f.open({ ...identity, sourceId: 'source_other_fixture' }).get('movie:7'), undefined);
    assert.equal(f.open({ ...identity, ownerId: 'owner_other_fixture' }).get('movie:7'), undefined);
    f.tick();
    assert.equal(f.open().get('movie:7'), undefined);
});

test('Home preview cache rejects external URLs and stops writes for inactive accounts', () => {
    const f = fixture();
    const cache = f.open();
    assert.equal(cache.put('movie:7', '9', 'https://example.invalid/image.jpg?token=ignored'), false);
    assert.equal(cache.put('movie:7', '9', 'data:image/svg+xml;base64,PHN2Zz4='), false);
    assert.equal(f.map.size, 0);
    f.stop();
    assert.equal(cache.put('movie:7', '9', preview), false);
});

test('Home preview cache prunes removed cards and explicit invalidations', () => {
    const f = fixture();
    const cache = f.open();
    cache.put('movie:7', '9', preview);
    cache.put('series:7', '9', preview);
    cache.prune(id => id === 'series:7');
    assert.equal(f.open().get('movie:7'), undefined);
    assert.deepEqual(f.open().get('series:7'), { category: '9', preview });
    cache.prune(() => false);
    assert.equal(f.map.size, 0);
});

test('background artwork warms one missing preview at a time and cancels on departure', async () => {
    const { createHomeArtworkWarmup } = await import('../src/integrations/settings/HomeArtworkStorage.js');
    const started = [];
    const saved = [];
    const finishes = [];
    const warmup = createHomeArtworkWarmup({
        schedule: callback => setTimeout(callback, 0),
        load(url, signal) {
            started.push(url);
            return new Promise(resolve => {
                finishes.push({ resolve, signal });
                signal.addEventListener('abort', () => resolve(), { once: true });
            });
        },
    });
    const ready = () => new Promise(resolve => setTimeout(resolve, 15));
    warmup.add('existing', 'existing', () => false, value => saved.push(value));
    warmup.add('first', 'first', () => true, value => saved.push(value));
    warmup.add('first', 'duplicate', () => true, value => saved.push(value));
    warmup.add('second', 'second', () => true, value => saved.push(value));
    warmup.add('third', 'third', () => true, value => saved.push(value));
    await ready();
    assert.deepEqual(started, ['first']);
    finishes[0].resolve(preview);
    await ready();
    assert.deepEqual(started, ['first', 'second']);
    assert.deepEqual(saved, [preview]);
    warmup.stop();
    assert.equal(finishes[1].signal.aborted, true);
    await ready();
    assert.deepEqual(started, ['first', 'second']);
});
