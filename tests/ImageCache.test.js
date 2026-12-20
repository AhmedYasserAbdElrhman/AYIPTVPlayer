import assert from 'node:assert/strict';
import test from 'node:test';
import ImageCache from '../src/utils/ImageCache.js';

test('a shared poster uses one blob URL without decoding an unused bitmap', async t => {
    const source = 'https://example.invalid/cover.jpg';
    const originalFetch = globalThis.fetch;
    globalThis.fetch = t.mock.fn(async () => ({ ok: true, blob: async () => new Blob(['poster']) }));
    const original = globalThis.createImageBitmap;
    globalThis.createImageBitmap = t.mock.fn(async () => ({ close() {} }));
    t.after(() => {
        ImageCache.clear();
        globalThis.fetch = originalFetch;
        if (original) globalThis.createImageBitmap = original;
        else delete globalThis.createImageBitmap;
    });
    const poster = () => ({ isConnected: true, classList: { add() {} } });
    const first = poster();
    const second = poster();
    ImageCache.load(source, first);
    ImageCache.load(source, second);
    await new Promise(resolve => setImmediate(resolve));
    assert.match(first.src, /^blob:/);
    assert.equal(second.src, first.src);
    assert.equal(fetch.mock.callCount(), 1);
    assert.equal(globalThis.createImageBitmap.mock.callCount(), 0);
});
