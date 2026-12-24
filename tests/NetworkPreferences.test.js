import assert from 'node:assert/strict';
import test from 'node:test';
import { XtreamClient } from '../src/api/XtreamClient.js';
import { Router, Endpoint } from '../src/api/router.js';
import Settings from '../src/config/settings.js';
import { configureAccountScope } from '../src/services/AccountScope.js';
import LiveService from '../src/api/LiveService.js';
import VodService from '../src/api/VodService.js';
import SeriesService from '../src/api/SeriesService.js';

const response = data => new Response(JSON.stringify(data));
const deferred = () => {
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    return { promise, resolve };
};

function setup(t, effective) {
    const session = {};
    configureAccountScope({
        capture: () => session, isCurrent: value => value === session, dispose() {},
        bridge: { reader: { getSnapshot: () => ({ ready: true, effective }) } },
    });
    const services = [LiveService, VodService, SeriesService];
    services.forEach(service => service.clearCache());
    const previousFetch = globalThis.fetch;
    const delay = Settings.api.retryDelay;
    Settings.api.retryDelay = 0;
    t.after(() => {
        configureAccountScope(null);
        services.forEach(service => service.clearCache());
        Settings.api.retryDelay = delay;
        globalThis.fetch = previousFetch;
    });
}

test('API retry policy is captured for one invocation and reevaluated for the next request', async t => {
    const effective = { 'network.apiRetries': 1 };
    setup(t, effective);
    const client = new XtreamClient();
    const fetch = globalThis.fetch = t.mock.fn(async () => {
        effective['network.apiRetries'] = 0;
        return new Response(null, { status: 503 });
    });
    const request = Router.request(Endpoint.liveCategories());
    await assert.rejects(client.executeRequest(request), { statusCode: 503 });
    assert.equal(fetch.mock.callCount(), 2);
    await assert.rejects(client.executeRequest(request), { statusCode: 503 });
    assert.equal(fetch.mock.callCount(), 3);
    effective['network.apiRetries'] = 2;
    fetch.mock.mockImplementation(async () => new Response(null, { status: 403 }));
    await assert.rejects(client.executeRequest(request), { statusCode: 403 });
    assert.equal(fetch.mock.callCount(), 4);
});

test('catalogue policy changes reevaluate full lists and categories on use', async t => {
    const effective = { 'catalogue.refresh': 'session', 'network.apiRetries': 0 };
    setup(t, effective);
    let now = 100;
    t.mock.method(Date, 'now', () => now);
    const fetch = globalThis.fetch = t.mock.fn(async () => response([{ name: String(now) }]));
    const readers = [
        () => LiveService.getStreams(), () => LiveService.getCategories(),
        () => VodService.getStreams(), () => VodService.getCategories(),
        () => SeriesService.getSeries(), () => SeriesService.getCategories(),
    ];
    await Promise.all(readers.map(read => read()));
    now += 6 * 60 * 60 * 1000;
    assert.equal((await readers[0]())[0].name, '100');
    effective['catalogue.refresh'] = '6-hours';
    const refreshed = await Promise.all(readers.map(read => read()));
    assert.ok(refreshed.every(items => items[0].name === String(now)));
    assert.equal(fetch.mock.callCount(), 12);
    assert.equal(fetch.mock.calls.slice(6).every(call => call.arguments[1].cache === 'no-store'), true);
    fetch.mock.mockImplementation(async () => response({ error: 'synthetic-invalid-list' }));
    now += 6 * 60 * 60 * 1000;
    assert.equal(await LiveService.getStreams(), refreshed[0]);
});

test('explicit per-type refresh coalesces and a clear invalidates the outstanding result', async t => {
    setup(t, { 'catalogue.refresh': 'manual', 'network.apiRetries': 0 });
    const pending = deferred();
    const fetch = globalThis.fetch = t.mock.fn(() => pending.promise);
    const first = LiveService.getStreams(null, true);
    const second = LiveService.getStreams(null, true);
    assert.equal(fetch.mock.callCount(), 1);
    const settled = Promise.allSettled([first, second]);
    LiveService.clearCache();
    pending.resolve(response([{ stream_id: 3 }]));
    assert.ok((await settled).every(result => result.status === 'rejected'));
    assert.equal(LiveService.getCachedCount(), null);
    fetch.mock.mockImplementation(async () => response([{ stream_id: 4 }]));
    assert.deepEqual(await LiveService.getStreams(), [{ stream_id: 4 }]);
});

test('the next request takes the updated initial-response timeout and cancellation stops retries', async t => {
    const effective = { 'network.apiTimeoutSeconds': 20, 'network.apiRetries': 2 };
    setup(t, effective);
    const client = new XtreamClient();
    const captured = [];
    t.mock.method(globalThis, 'setTimeout', (fn, delay) => {
        captured.push({ fn, delay });
        return captured.length;
    });
    t.mock.method(globalThis, 'clearTimeout', () => {});
    const fetch = globalThis.fetch = t.mock.fn((_url, { signal }) => new Promise((_resolve, reject) =>
        signal.addEventListener('abort', () => reject(new DOMException('', 'AbortError')), { once: true })));
    const request = Router.request(Endpoint.liveCategories());
    const first = client.executeRequest(request);
    assert.equal(captured[0].delay, 20_000);
    effective['network.apiTimeoutSeconds'] = 30;
    captured[0].fn();
    await assert.rejects(first, /timed out or was aborted/);
    const cancel = new AbortController();
    const second = client.executeRequest(request, { signal: cancel.signal });
    assert.equal(captured[1].delay, 30_000);
    cancel.abort();
    await assert.rejects(second, /timed out or was aborted/);
    assert.equal(fetch.mock.callCount(), 2);
});
