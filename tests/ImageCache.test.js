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

test('one Wikimedia fetch serves the requested and supported thumbnail widths', async t => {
    const requested = 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Synthetic.svg/1200px-Synthetic.svg.png';
    const supported = requested.replace('1200px-', '1280px-');
    const fetch = mockFetch(t, async () => new Response(validGenericPoster));
    t.after(() => ImageCache.clear());
    const first = new DisplayPoster();
    const other = new DisplayPoster();
    ImageCache.load(requested, first);
    ImageCache.load(supported, other);
    await drain();
    assert.deepEqual(fetch.mock.calls.map(call => call.arguments[0]), [supported]);
    assert.match(first.src, /^blob:/);
    assert.equal(other.src, first.src);
});

function mockFetch(t, implementation) {
    const original = globalThis.fetch;
    t.after(() => { globalThis.fetch = original; });
    globalThis.fetch = t.mock.fn(implementation);
    return globalThis.fetch;
}

const missing = 'https://example.invalid/missing.png';

async function requestPoster(url = missing, current) {
    const img = new DisplayPoster();
    ImageCache.load(url, img, current);
    await drain();
    return img;
}

test('a confirmed 404 keeps the placeholder during a bounded same-owner cooldown', async t => {
    let now = 0;
    t.mock.method(Date, 'now', () => now);
    const fetch = mockFetch(t, async () => ({ ok: false, status: 404 }));
    t.after(() => ImageCache.clear());
    ImageCache.beginPage(currentOwner);
    await requestPoster();
    ImageCache.beginPage(currentOwner);
    assert.equal((await requestPoster()).style.display, 'none');
    assert.equal(fetch.mock.callCount(), 1);
    now += 60000;
    await requestPoster();
    assert.equal(fetch.mock.callCount(), 2);
    now--;
    await requestPoster();
    assert.equal(fetch.mock.callCount(), 3);
    for (let i = 0; i < 32; i++) await requestPoster(missing + i);
    await requestPoster();
    assert.equal(fetch.mock.callCount(), 36);
});

test('known misses cannot outlive a clear or owner change, or start without a verified owner', async t => {
    const fetch = mockFetch(t, async () => ({ ok: false, status: 404 }));
    t.after(() => ImageCache.clear());
    ImageCache.clear();
    await requestPoster();
    await requestPoster();
    let active = true;
    ImageCache.beginPage(() => active);
    await requestPoster();
    await requestPoster();
    assert.equal(fetch.mock.callCount(), 3);
    active = false;
    ImageCache.beginPage(currentOwner);
    await requestPoster();
    ImageCache.clear();
    ImageCache.beginPage(currentOwner);
    await requestPoster();
    assert.equal(fetch.mock.callCount(), 5);
});

test('transient, redirected, private and aborted requests stay retryable', async t => {
    let response;
    const fetch = mockFetch(t, async () => response);
    t.after(() => ImageCache.clear());
    ImageCache.beginPage(currentOwner);
    for (response of [Promise.reject(new TypeError('offline')), { ok: false, status: 429 },
        { ok: false, status: 500 }, { ok: false, status: 404, redirected: true }]) {
        await requestPoster();
    }
    response = { ok: false, status: 404 };
    for (const url of [missing + '?v=1', missing.replace('https://', 'https://test@')]) {
        await requestPoster(url);
        await requestPoster(url);
    }
    const canceled = new DisplayPoster();
    ImageCache.load(missing, canceled);
    ImageCache.cancel(canceled);
    await drain();
    let active = true;
    const stale = requestPoster(missing, () => active);
    active = false;
    await stale;
    response = new Response(validGenericPoster);
    assert.match((await requestPoster()).src, /^blob:/);
    assert.equal(fetch.mock.callCount(), 11);
});

test('a missing poster cannot suppress a valid poster with the same short fingerprint', async t => {
    const absent = 'https://example.invalid/art/078a6aaee.png';
    const valid = 'https://example.invalid/art/0572a8667.png';
    const fetch = mockFetch(t, async url => url === absent
        ? { ok: false, status: 404 } : new Response(validGenericPoster));
    t.after(() => ImageCache.clear());
    ImageCache.beginPage(currentOwner);
    await requestPoster(absent);
    assert.match((await requestPoster(valid)).src, /^blob:/);
    assert.equal(fetch.mock.callCount(), 2);
});
