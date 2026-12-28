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

class DisplayPoster extends EventTarget {
    isConnected = true;
    style = {};
    classList = { add() {} };
}

const drain = () => new Promise(resolve => setImmediate(resolve));
const currentOwner = () => true;
const validGenericPoster = new Blob([
    Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAX+XDSwAAAABJRU5ErkJggg==', 'base64'),
], { type: 'application/octet-stream' });

test('an HTTP 200 HTML error document leaves the placeholder and retries on the next visit', async t => {
    const errorDocument = new Blob(['<!doctype html><title>Temporary error</title>'],
        { type: 'text/html; charset=utf-8' });
    let attempts = 0;
    t.mock.method(globalThis, 'fetch', async () => new Response(++attempts === 1 ? errorDocument : validGenericPoster));
    t.after(() => ImageCache.clear());
    const first = new DisplayPoster();
    ImageCache.beginPage(currentOwner);
    ImageCache.load('cover', first);
    await drain();
    assert.equal(first.src, undefined);
    assert.equal(first.style.display, 'none');

    const next = new DisplayPoster();
    ImageCache.beginPage(currentOwner);
    ImageCache.load('cover', next);
    await drain();
    assert.equal(attempts, 2);
    assert.match(next.src, /^blob:/);

    next.dispatchEvent(new Event('load'));
    const warm = new DisplayPoster();
    ImageCache.beginPage(currentOwner);
    ImageCache.load('cover', warm);
    assert.equal(warm.src, next.src);
    assert.equal(attempts, 2);
});

test('a browser decode failure revokes the blob once and lets the next visit fetch again', async t => {
    const corrupt = new Blob(['bad image bytes'], { type: 'image/png' });
    let attempts = 0;
    t.mock.method(globalThis, 'fetch', async () => new Response(++attempts === 1 ? corrupt : validGenericPoster));
    const revoke = t.mock.method(URL, 'revokeObjectURL');
    t.after(() => ImageCache.clear());
    const first = new DisplayPoster();
    const shared = new DisplayPoster();
    first.addEventListener('error', () => { first.style.display = 'none'; });
    ImageCache.beginPage(currentOwner);
    ImageCache.load('cover', first);
    ImageCache.load('cover', shared);
    await drain();
    assert.match(first.src, /^blob:/);
    assert.equal(first.src, shared.src);

    first.dispatchEvent(new Event('error'));
    shared.dispatchEvent(new Event('error'));
    assert.equal(first.style.display, 'none');
    assert.deepEqual(revoke.mock.calls.map(call => call.arguments[0]), [first.src]);

    const next = new DisplayPoster();
    ImageCache.beginPage(currentOwner);
    ImageCache.load('cover', next);
    await drain();
    assert.equal(attempts, 2);
    assert.notEqual(next.src, first.src);
    assert.match(next.src, /^blob:/);
});

test('a blob still awaiting a decode result cannot carry across visits', async t => {
    t.mock.method(globalThis, 'fetch', async () => new Response(validGenericPoster));
    t.after(() => ImageCache.clear());
    const previous = new DisplayPoster();
    ImageCache.beginPage(currentOwner);
    ImageCache.load('cover', previous);
    await drain();
    assert.match(previous.src, /^blob:/);
    const next = new DisplayPoster();
    ImageCache.beginPage(currentOwner);
    ImageCache.load('cover', next);
    await drain();
    assert.notEqual(next.src, previous.src);
    assert.match(next.src, /^blob:/);
});

test('a delayed error from a cleared blob cannot revoke its replacement', async t => {
    t.mock.method(globalThis, 'fetch', async () => new Response(validGenericPoster));
    const revoke = t.mock.method(URL, 'revokeObjectURL');
    t.after(() => ImageCache.clear());
    const previous = new DisplayPoster();
    ImageCache.beginPage(currentOwner);
    ImageCache.load('cover', previous);
    await drain();
    ImageCache.clear();

    const next = new DisplayPoster();
    ImageCache.beginPage(currentOwner);
    ImageCache.load('cover', next);
    await drain();
    next.dispatchEvent(new Event('load'));
    previous.dispatchEvent(new Event('error'));
    assert.deepEqual(revoke.mock.calls.map(call => call.arguments[0]), [previous.src]);

    const warm = new DisplayPoster();
    ImageCache.beginPage(currentOwner);
    ImageCache.load('cover', warm);
    assert.equal(warm.src, next.src);
});

test('a reused image element releases its previous cache listeners when canceled', async t => {
    t.mock.method(globalThis, 'fetch', async () => new Response(validGenericPoster));
    t.after(() => ImageCache.clear());
    const img = new DisplayPoster();
    const remove = t.mock.method(img, 'removeEventListener');
    ImageCache.load('cover', img);
    await drain();
    ImageCache.cancel(img);
    assert.deepEqual(remove.mock.calls.map(call => call.arguments[0]).sort(), ['error', 'load']);
});
