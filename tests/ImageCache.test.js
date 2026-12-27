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

test('canceling the final subscriber aborts the fetch and blocks late image delivery', async t => {
    const pending = [];
    t.mock.method(globalThis, 'fetch', (url, options) => new Promise(resolve => pending.push({ options, resolve })));
    t.after(() => ImageCache.clear());
    const source = 'https://example.invalid/cover.jpg';
    const poster = () => ({ isConnected: true, classList: { add() {} } });
    const first = poster();
    const second = poster();
    ImageCache.load(source, first);
    ImageCache.load(source, second);
    ImageCache.cancel(first);
    assert.equal(pending[0].options?.signal.aborted, false);
    ImageCache.cancel(second);
    assert.equal(pending[0].options?.signal.aborted, true);
    ImageCache.load(source, second);
    const response = { ok: true, blob: async () => new Blob(['synthetic']) };
    pending[0].resolve(response);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(first.src, undefined);
    assert.equal(second.src, undefined);
    pending[1].resolve(response);
    await new Promise(resolve => setImmediate(resolve));
    assert.match(second.src, /^blob:/);
});

test('a revoked image subscription cannot initiate or paint a queued transfer', async t => {
    const previous = globalThis.fetch;
    const pending = [];
    globalThis.fetch = t.mock.fn(() => new Promise(resolve => pending.push(resolve)));
    t.after(() => { ImageCache.clear(); globalThis.fetch = previous; });
    const cards = Array.from({ length: 5 }, () => ({ isConnected: true, classList: { add() {} } }));
    let allowed = true;
    cards.forEach((img, i) => ImageCache.load('https://example.invalid/' + i, img, () => allowed));
    assert.equal(pending.length, 4);
    allowed = false;
    for (const resolve of pending.slice()) resolve({ ok: true, blob: async () => new Blob(['test']) });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(pending.length, 4);
    assert.ok(cards.every(card => !card.src));
});
