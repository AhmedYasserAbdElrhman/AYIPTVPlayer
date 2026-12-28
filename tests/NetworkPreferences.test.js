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
    const fetch = globalThis.fetch = t.mock.fn(async () =>
        response([{ stream_id: 1, series_id: 1, category_id: 1, name: String(now) }]));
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

test('malformed catalogue rows preserve the last complete snapshot for each resource', async t => {
    setup(t, { 'catalogue.refresh': 'manual', 'network.apiRetries': 0 });
    let payload;
    globalThis.fetch = t.mock.fn(async () => response(payload));
    const resources = [
        [force => LiveService.getStreams(null, force), { stream_id: 1 }, { stream_id: 'bad' }],
        [force => VodService.getStreams(null, force), { stream_id: 1 }, { stream_id: 1, locked: 'unknown' }],
        [force => SeriesService.getSeries(null, force), { series_id: 1 }, { stream_id: 1 }],
        [force => LiveService.getCategories(force), { category_id: 1 }, { category_id: 1, is_locked: {} }],
        [force => VodService.getCategories(force), { category_id: 1 }, { category_id: false }],
        [force => SeriesService.getCategories(force), { category_id: 1 }, { nonexistent_id: 1 }],
    ];
    for (const [read, good, invalid] of resources) {
        payload = [good];
        const original = await read();
        for (const bad of [null, invalid]) {
            payload = [good, bad];
            await assert.rejects(read(true), /Invalid catalogue response/);
            assert.equal(await read(), original);
        }
        payload = [];
        assert.deepEqual(await read(true), []);
    }
});

test('HTTP 200 denial envelopes do not fall back to an expired catalogue and deny Live admission', async t => {
    setup(t, { 'catalogue.refresh': '6-hours', 'network.apiRetries': 0 });
    const fetch = globalThis.fetch = t.mock.fn(async url =>
        response(url.includes('get_live_categories') ? [{ category_id: 1 }] : [{ stream_id: 9 }]));
    let now = 100;
    t.mock.method(Date, 'now', () => now);
    await LiveService.getStreams();
    now += 6 * 60 * 60 * 1000;
    fetch.mock.mockImplementation(async () => response({ user_info: { auth: '0' } }));
    await assert.rejects(LiveService.getStreams(), { statusCode: 403 });
    assert.deepEqual(await LiveService.getPlaybackChannel(9, { session: {}, current: () => true }),
        { reason: 'channel-unavailable' });
    fetch.mock.mockImplementation(async () => new Response(null, { status: 503 }));
    await assert.rejects(LiveService.getStreams(), { statusCode: 503 });
});

test('manual refresh is a single coherent pair, preserving both snapshots on partial failure', async t => {
    const { createDiagnosticsActions } = await import('../src/services/DiagnosticsActions.js');
    setup(t, { 'catalogue.refresh': 'manual', 'network.apiRetries': 0 });
    const action = url => new URLSearchParams(url.split('?')[1]).get('action');
    const originalList = [{ stream_id: 10, category_id: '20' }];
    const originalGroups = [{ category_id: '20', is_locked: 1 }];
    const fetch = globalThis.fetch = t.mock.fn(async url =>
        response(action(url) === 'get_live_categories' ? originalGroups : originalList));
    const [beforeList, beforeGroups] = await Promise.all([LiveService.getStreams(), LiveService.getCategories()]);
    const diagnostics = createDiagnosticsActions({ capture: () => ({}) }, () => true, '1.0.0');
    let list = deferred();
    const nextGroups = [{ category_id: '20', is_locked: 0 }];
    const nextList = [{ stream_id: 30, category_id: '20' }];
    fetch.mock.mockImplementation(async url => action(url) === 'get_live_categories' ? response(nextGroups) : list.promise);
    const first = diagnostics.refresh('live');
    const second = diagnostics.refresh('live');
    let published = false;
    const during = Promise.all([LiveService.getCategories(), LiveService.getStreams()]).then(result => {
        published = true;
        return result;
    });
    await new Promise(resolve => setImmediate(resolve));
    const publishedEarly = published;
    list.resolve(new Response(null, { status: 503 }));
    assert.equal(publishedEarly, false);
    assert.deepEqual(await Promise.all([first, second]), [false, false]);
    const [duringGroups, duringList] = await during;
    assert.equal(duringGroups, beforeGroups);
    assert.equal(duringList, beforeList);
    assert.equal(fetch.mock.callCount(), 4);
    assert.equal(await LiveService.getCategories(), beforeGroups);
    assert.equal(await LiveService.getStreams(), beforeList);

    list = deferred();
    const successful = diagnostics.refresh('live');
    list.resolve(response(nextList));
    assert.equal(await successful, true);
    assert.deepEqual(await LiveService.getCategories(), nextGroups);
    assert.deepEqual(await LiveService.getStreams(), nextList);

    const retiredList = list = deferred();
    const retired = diagnostics.refresh('live');
    await new Promise(resolve => setImmediate(resolve));
    LiveService.clearCache();
    list = deferred();
    const replacement = diagnostics.refresh('live');
    list.resolve(response(originalList));
    assert.equal(await replacement, true);
    retiredList.resolve(response(nextList));
    assert.equal(await retired, false);
    assert.deepEqual(await LiveService.getStreams(), originalList);
});

test('present catalogue name, artwork and playback fields must have the consumer type', async t => {
    setup(t, { 'catalogue.refresh': 'manual', 'network.apiRetries': 0 });
    let payload;
    globalThis.fetch = async () => response(payload);
    for (const [read, valid, invalid] of [
        [force => LiveService.getStreams(null, force), { stream_id: 1, name: 'Channel' }, { name: {} }],
        [force => SeriesService.getSeries(null, force), { series_id: 2, cover: '' }, { cover: [] }],
        [force => VodService.getStreams(null, force), { stream_id: 3, container_extension: 'mp4' }, { container_extension: 4 }],
        [force => LiveService.getCategories(force), { category_id: 4, category_name: 'Group' }, { category_name: {} }],
    ]) {
        payload = [valid];
        const previous = await read();
        payload = [{ ...valid, ...invalid }];
        await assert.rejects(read(true), /Invalid catalogue response/);
        assert.equal(await read(), previous);
    }
});

test('timed catalogue reads publish only complete pairs and keep fresh Live admission separate', async t => {
    const values = { 'catalogue.refresh': '6-hours', 'network.apiRetries': 0 };
    setup(t, values);
    let now = 1;
    t.mock.method(Date, 'now', () => now);
    const action = url => new URLSearchParams(url.split('?')[1]).get('action');
    const originalList = [{ stream_id: 1, category_id: '7', name: 'Initial channel' }];
    const originalGroups = [{ category_id: '7', category_name: 'Initial group', locked: 1 }];
    const changedList = [{ stream_id: 2, category_id: '7', name: 'Replacement' }];
    const fetch = globalThis.fetch = t.mock.fn(async url => response(
        action(url) === 'get_live_categories' ? originalGroups : originalList));
    const [beforeList, beforeGroups] = await Promise.all([LiveService.getStreams(), LiveService.getCategories()]);
    assert.equal(fetch.mock.callCount(), 2);
    now += 6 * 3_600_000 - 1;
    assert.equal(await LiveService.getStreams(), beforeList);
    assert.equal(fetch.mock.callCount(), 2);

    now += 1;
    const failedGroup = deferred();
    fetch.mock.mockImplementation(async url => action(url) === 'get_live_categories'
        ? failedGroup.promise : response(changedList));
    let completed = false;
    const pending = LiveService.getStreams().then(value => { completed = true; return value; });
    await new Promise(resolve => setImmediate(resolve));
    const early = completed;
    const categories = LiveService.getCategories();
    const admission = assert.rejects(LiveService.getPlaybackStreams(), { statusCode: 503 });
    failedGroup.resolve(new Response(null, { status: 503 }));
    const [resultList, resultGroups] = await Promise.all([pending, categories, admission]);
    assert.equal(early, false);
    assert.equal(resultList, beforeList);
    assert.equal(resultGroups, beforeGroups);
    assert.equal(fetch.mock.callCount(), 4);

    values['catalogue.refresh'] = '24-hours';
    assert.equal(await LiveService.getStreams(), beforeList);
    assert.deepEqual(await LiveService.getPlaybackStreams(), changedList);
    assert.equal(await LiveService.getStreams(), beforeList);
    assert.equal(fetch.mock.callCount(), 5);
    now += 18 * 3_600_000;
    fetch.mock.mockImplementation(async url => response(action(url) === 'get_live_categories'
        ? [{ category_id: '7', locked: 0 }] : changedList));
    assert.deepEqual(await LiveService.getStreams(), changedList);
    assert.deepEqual(await LiveService.getCategories(), [{ category_id: '7', locked: 0 }]);
    assert.equal(fetch.mock.callCount(), 7);
});

test('a Session admission write cannot masquerade as a successful pair after switching to timed refresh', async t => {
    const values = { 'catalogue.refresh': '6-hours', 'network.apiRetries': 0 };
    setup(t, values);
    t.mock.method(Date, 'now', () => 100);
    const category = url => url.includes('get_live_categories');
    const before = [{ stream_id: 1, category_id: 7 }];
    const earlierGroups = [{ category_id: 7, locked: 0 }];
    const incoming = [{ stream_id: 2, category_id: 7 }];
    const fetch = globalThis.fetch = t.mock.fn(async url => response(category(url) ? earlierGroups : before));
    assert.deepEqual(await LiveService.getStreams(), before);
    values['catalogue.refresh'] = 'session';
    fetch.mock.mockImplementation(async () => response(incoming));
    assert.deepEqual(await LiveService.getPlaybackStreams(), incoming);
    values['catalogue.refresh'] = '6-hours';
    fetch.mock.mockImplementation(async url => category(url)
        ? new Response(null, { status: 503 }) : response(incoming));
    const results = await Promise.allSettled([LiveService.getStreams(), LiveService.getCategories()]);
    assert.deepEqual(results.map(result => result.reason?.statusCode), [503, 503]);

    const freshGroups = [{ category_id: 7, locked: 1 }];
    fetch.mock.mockImplementation(async url => response(category(url) ? freshGroups : incoming));
    assert.deepEqual(await LiveService.getStreams(), incoming);
    assert.deepEqual(await LiveService.getCategories(), freshGroups);
    assert.equal(fetch.mock.callCount(), 7);
});
