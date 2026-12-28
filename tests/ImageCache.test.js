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

test('page changes keep recent completed posters only within the current scope and cancel old work', async t => {
    const pending = [];
    t.mock.method(globalThis, 'fetch', (url, { signal }) => new Promise(resolve => pending.push({ signal, resolve })));
    const poster = () => ({ isConnected: true, classList: { add() {} } });
    const finish = async i => {
        pending[i].resolve({ ok: true, blob: async () => new Blob(['poster']) });
        await new Promise(resolve => setImmediate(resolve));
    };
    t.after(() => ImageCache.clear());
    let eligible = true;
    ImageCache.beginPage(() => eligible);
    const first = poster();
    ImageCache.load('cover', first);
    await finish(0);
    const old = Array.from({ length: 5 }, poster);
    old.forEach((img, i) => ImageCache.load('old' + i, img));
    assert.equal(pending.length, 5);
    ImageCache.beginPage(() => eligible);
    assert.ok(pending.slice(1).every(item => item.signal.aborted));
    const same = poster();
    ImageCache.load('cover', same);
    assert.match(same.src, /^blob:/);
    assert.equal(same.src, first.src);
    for (let i = 1; i < 5; i++) await finish(i);
    assert.ok(old.every(img => !img.src));
    assert.equal(pending.length, 5);
    eligible = false;
    ImageCache.beginPage(() => true);
    const other = poster();
    ImageCache.load('cover', other);
    assert.equal(other.src, undefined);
    await finish(5);
    assert.notEqual(other.src, first.src);
    ImageCache.beginPage(null);
    ImageCache.load('cover', poster());
    await finish(6);
    ImageCache.beginPage(() => true);
    ImageCache.load('cover', poster());
    await finish(7);
    ImageCache.clear();
    ImageCache.load('cover', poster());
    await finish(8);
});

test('poster reuse across pages is bounded by recency, byte budget and age', async t => {
    let now = 1000;
    t.mock.method(Date, 'now', () => now);
    t.mock.method(globalThis, 'fetch', async url => ({
        ok: true, blob: async () => new Blob([url === 'big' ? new Uint8Array(4 * 1024 * 1024 + 1) : url]),
    }));
    t.after(() => ImageCache.clear());
    const page = () => ImageCache.beginPage(() => true);
    const load = async url => {
        const img = { isConnected: true, classList: { add() {} } };
        ImageCache.load(url, img);
        await new Promise(resolve => setImmediate(resolve));
        return img.src;
    };
    page();
    const first = await load('oldest');
    for (let i = 0; i < 23; i++) await load(String(i));
    const last = await load('last');
    const big = await load('big');
    page();
    assert.equal(await load('last'), last);
    assert.notEqual(await load('oldest'), first);
    assert.notEqual(await load('big'), big);
    now += 120000;
    page();
    assert.notEqual(await load('last'), last);
});
