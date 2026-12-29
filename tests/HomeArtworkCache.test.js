import test from 'node:test';
import assert from 'node:assert/strict';
import { createHomeArtworkCache, createHomeArtworkWarmup, encodeHomePreview, homeArtworkKey } from '../src/integrations/settings/HomeArtworkStorage.js';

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

test('legacy thumbnails stay available until a card-size preview replaces them once', () => {
    const f = fixture();
    f.map.set(homeArtworkKey(identity.ownerId), JSON.stringify({
        version: 1, ...identity, entries: { 'series:1': { category: '2', preview, savedAt: 0 } },
    }));
    const cache = f.open();
    assert.equal(cache.get('series:1').preview, preview);
    assert.equal(cache.needsPreview('series:1'), true);
    const sharp = 'data:image/jpeg;base64,' + 'A'.repeat(16000);
    assert.equal(cache.put('series:1', '2', sharp), true);
    assert.equal(f.open().get('series:1').preview, sharp);
    assert.equal(f.open().needsPreview('series:1'), false);
    assert.equal(cache.put('series:2', '2', 'data:image/jpeg;base64,' + 'A'.repeat(22000)), false);
    f.tick();
    assert.equal(cache.needsPreview('series:1'), true);
});

test('large lists keep the first cards from both rows without refetching overflow on every visit', () => {
    const f = fixture();
    const cache = f.open();
    const firstCards = new Set(['series:1', 'series:40']);
    const sharp = 'data:image/jpeg;base64,' + 'A'.repeat(20000);
    cache.prune(() => true, firstCards);
    for (let i = 1; i <= 40; i++) {
        if (cache.needsPreview('series:' + i)) cache.put('series:' + i, '2', sharp);
    }
    assert.ok(f.map.get(homeArtworkKey(identity.ownerId)).length <= 512 * 1024);
    const reopened = f.open();
    reopened.prune(() => true, firstCards);
    for (const id of firstCards) assert.ok(reopened.get(id));
    for (let i = 1; i <= 40; i++) assert.equal(reopened.needsPreview('series:' + i), false);
    reopened.prune(() => true, new Set(['series:39']));
    assert.equal(reopened.needsPreview('series:39'), true);
});

test('portrait previews preserve the visible centre at card resolution and fit the storage budget', async t => {
    const original = globalThis.document;
    const originalReader = globalThis.FileReader;
    t.after(() => {
        globalThis.document = original;
        globalThis.FileReader = originalReader;
    });
    const draws = [];
    const canvas = {
        getContext: () => ({ drawImage: (_img, ...args) => draws.push(args) }),
        toBlob: (done, type) => done({ type, size: [32000, 17427, 14244][draws.length - 1] }),
    };
    globalThis.document = { createElement: () => canvas };
    globalThis.FileReader = class {
        readAsDataURL(blob) {
            this.result = 'data:' + blob.type + ';base64,AAAA';
            this.onload();
        }
    };
    const encoded = await encodeHomePreview({ naturalWidth: 342, naturalHeight: 513 });
    assert.equal(encoded, 'data:image/jpeg;base64,AAAA');
    assert.equal(draws.length, 3);
    for (const [x, y, width, height, dx, dy, w, h] of draws) {
        assert.equal(x + width / 2, 171);
        assert.equal(y + height / 2, 256.5);
        assert.equal(dx + dy, 0);
        assert.ok(w >= 254 && w <= 342 && h >= 223);
        assert.ok(Math.abs(width / height - w / h) < 0.01);
    }
    canvas.toBlob = (done, type) => done({ type, size: 4000 });
    assert.equal(await encodeHomePreview({ naturalWidth: 225, naturalHeight: 225 }), 'data:image/jpeg;base64,AAAA');
    assert.equal(canvas.width, 225);
});

test('warm-up encodes an already loaded card without fetching it again or saving after exit', async () => {
    const image = {};
    let drain;
    let finish;
    const warmup = createHomeArtworkWarmup({
        schedule: callback => { drain = callback; },
        load: () => assert.fail('duplicate load'),
        encode: source => {
            assert.equal(source, image);
            return new Promise(resolve => { finish = resolve; });
        },
    });
    const saved = [];
    warmup.add('movie:1', 'art', () => true, data => saved.push(data));
    warmup.supply('movie:1', 'art', image);
    const completed = drain();
    warmup.stop();
    finish(preview);
    await completed;
    assert.deepEqual(saved, []);
});

test('background artwork warms one missing preview at a time and cancels on departure', async () => {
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

test('warm-up requests the supported thumbnail size and still matches native supplies by the original URL', async () => {
    const url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Synthetic.png/1200px-Synthetic.png';
    const requests = [];
    const saved = [];
    let drain;
    const warmup = createHomeArtworkWarmup({
        schedule: callback => { drain = callback; },
        load: async source => { requests.push(source); return preview; },
        encode: async image => image.preview,
    });
    warmup.add('movie:1', url, () => true, value => saved.push(value));
    warmup.add('movie:2', url, () => true, value => saved.push(value));
    warmup.supply('movie:2', url, { preview: 'supplied' });
    await drain();
    assert.deepEqual(requests, [url.replace('1200px-', '1280px-')]);
    assert.deepEqual(saved, [preview, 'supplied']);
});
