import assert from 'node:assert/strict';
import test from 'node:test';
import client from '../src/api/XtreamClient.js';
import { Endpoint } from '../src/api/router.js';
import Settings from '../src/config/settings.js';
import LiveService from '../src/api/LiveService.js';
import readCatalogue from '../src/api/readCatalogue.js';

function mockFetch(t, respond) {
    const original = globalThis.fetch;
    globalThis.fetch = t.mock.fn(respond);
    t.after(() => { globalThis.fetch = original; });
}

function streamed(text, step) {
    const bytes = new TextEncoder().encode(text);
    let offset = 0;
    return new Response(new ReadableStream({
        pull(controller) {
            if (offset >= bytes.length) return controller.close();
            controller.enqueue(bytes.subarray(offset, offset + step));
            offset += step;
        },
    }));
}

const items = Array.from({ length: 3200 }, (_, id) => ({
    id, stream_id: id + 1, name: 'قناة 📺 "}, {\\' + id, extra: [{ nested: [id, null] }, { text: '},{' }],
}));

test('full catalogues yield to pending input before publishing the complete ordered list', async t => {
    const text = JSON.stringify(items);
    mockFetch(t, async () => streamed(text, 4093));
    for (const endpoint of [Endpoint.liveStreams(), Endpoint.vodStreams(), Endpoint.series()]) {
        let handled = false;
        setTimeout(() => { handled = true; }, 0);
        const result = await client.execute(endpoint);
        assert.ok(handled, endpoint.action + ' monopolised the event loop');
        assert.deepEqual(result, items);
    }
});

test('a buffered catalogue yields once when its batches fit in one time slice', async t => {
    t.mock.getter(globalThis, 'performance', () => ({ now: () => 0 }));
    const timer = t.mock.method(globalThis, 'setTimeout', callback => queueMicrotask(callback));
    const response = streamed(JSON.stringify(items), Number.MAX_SAFE_INTEGER);
    assert.deepEqual(await readCatalogue(response), items);
    assert.equal(timer.mock.callCount(), 1);
});

test('slow batches yield again and an aborted buffered catalogue releases the reader', async t => {
    let time = 0;
    let yields = 0;
    const controller = new AbortController();
    t.mock.getter(globalThis, 'performance', () => ({ now: () => time }));
    const parse = JSON.parse;
    t.mock.method(JSON, 'parse', value => {
        time += 4;
        return parse(value);
    });
    t.mock.method(globalThis, 'setTimeout', callback => {
        if (++yields === 2) controller.abort();
        queueMicrotask(callback);
    });
    const response = streamed(JSON.stringify(items), Number.MAX_SAFE_INTEGER);
    await assert.rejects(readCatalogue(response, controller.signal), { name: 'AbortError' });
    assert.equal(yields, 2);
    assert.equal(response.body.locked, false);
});

test('an incomplete catalogue never enters the cache, and a shared retry reads just once', async t => {
    const { retryAttempts } = Settings.api;
    Settings.api.retryAttempts = 0;
    t.after(() => { Settings.api.retryAttempts = retryAttempts; LiveService.clearCache(); });
    const text = JSON.stringify(items);
    let calls = 0;
    mockFetch(t, async () => streamed(++calls === 1 ? text.slice(0, -1) : text, text.length * 2));
    await assert.rejects(LiveService.getStreams());
    assert.equal(LiveService.getCachedCount(), null);
    const [home, list] = await Promise.all([LiveService.getStreams(), LiveService.getStreams()]);
    assert.equal(calls, 2);
    assert.equal(home, list);
    assert.equal(await LiveService.getStreams(), list);
    assert.deepEqual(list, items);
});

test('empty and non-array responses retain native JSON semantics, including on older TVs', async t => {
    const bodies = ['  [] ', 'null', '{"error":"offline"}', '[{"id":1}]'];
    mockFetch(t, async () => streamed(bodies.shift(), 1));
    for (const expected of [[], null, { error: 'offline' }, [{ id: 1 }]]) {
        assert.deepEqual(await client.execute(Endpoint.series()), expected);
    }
    const json = t.mock.fn(async () => items);
    globalThis.fetch.mock.mockImplementation(async () => ({ ok: true, headers: new Headers(), json }));
    assert.equal(await client.execute(Endpoint.vodStreams()), items);
    assert.equal(json.mock.callCount(), 1);
});

test('nested objects and quoted separators cannot defer the whole list to one final parse', async t => {
    const record = { name: '},{"'.repeat(60), parts: [{ n: 1 }, { n: 2 }] };
    const text = JSON.stringify(Array(6000).fill(record));
    const parse = JSON.parse;
    let largest = 0;
    t.mock.method(JSON, 'parse', value => {
        largest = Math.max(largest, value.length);
        return parse(value);
    });
    mockFetch(t, async () => new Response(text));
    const list = await client.execute(Endpoint.vodStreams());
    assert.equal(list.length, 6000);
    assert.deepEqual(list[5999], record);
    assert.ok(largest < 300000, 'largest parse was ' + largest + ' characters');
});

test('a pretty-printed list with a large record survives split UTF-8 and escaped quotes', async () => {
    const first = { name: '📺'.repeat(30000), nested: [{ value: '"},{' }] };
    const expected = [first, ...items.slice(0, 800)];
    const response = streamed(JSON.stringify(expected, null, 2), 4093);
    assert.deepEqual(await readCatalogue(response), expected);
    assert.equal(response.body.locked, false);
});

test('a separator at the batch boundary cannot hide a missing last item', async () => {
    const prefix = '[{"name":"'.padEnd(96 * 1024 - 3, 'x') + '"},';
    const response = streamed(prefix + ']', 4096);
    await assert.rejects(readCatalogue(response), SyntaxError);
    assert.equal(response.body.locked, false);
});

test('authentication, categories, details and filtered lists keep native JSON handling', async t => {
    const json = t.mock.fn(async () => []);
    const getReader = t.mock.fn(() => assert.fail('unexpected catalogue reader'));
    mockFetch(t, async () => ({ ok: true, headers: new Headers(), body: { getReader }, json }));
    const endpoints = [
        Endpoint.serverInfo(), Endpoint.liveCategories(), Endpoint.vodInfo(1), Endpoint.seriesInfo(2),
        Endpoint.liveStreams(1), Endpoint.vodStreams(2), Endpoint.series(3),
    ];
    for (const endpoint of endpoints) await client.execute(endpoint);
    assert.equal(json.mock.callCount(), endpoints.length);
    assert.equal(getReader.mock.callCount(), 0);
});
