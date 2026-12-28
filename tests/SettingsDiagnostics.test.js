import test from 'node:test';
import assert from 'node:assert/strict';
import { subscriptionSummary } from '../src/integrations/settings/Diagnostics.js';

test('the subscription projection contains only known values and a local observation timestamp', () => {
    const observedAt = Date.UTC(2025, 0, 3, 19, 20);
    const data = subscriptionSummary({
        auth: 1,
        username: 'fixture-owner',
        password: 'fixture-secret',
        message: 'fixture-message',
        status: ' Active ',
        exp_date: '1767488400',
        active_cons: '0',
        max_connections: 2,
        allowed_output_formats: ['m3u8', '.TS', 'HLS', 'rtmp'],
        server_info: { url: 'https://synthetic.invalid' },
    }, observedAt);
    assert.deepEqual(data, {
        status: 'active', expiresAt: 1767488400000, activeConnections: 0,
        maxConnections: 2, formats: ['hls', 'ts', 'rtmp'], observedAt,
    });
    assert.equal(Object.isFrozen(data), true);
    assert.equal(Object.isFrozen(data.formats), true);
});

test('unknown values stay distinct from zero and an explicitly empty format declaration', () => {
    assert.deepEqual(subscriptionSummary({}, undefined), {
        status: null, expiresAt: null, activeConnections: null, maxConnections: null,
        formats: null, observedAt: null,
    });
    for (const invalid of [null, '', ' ', true, [], {}, -1, '0.5', '1e2', '0x1',
        '1\n', 3.4, Infinity, NaN, 2 ** 53, 'https://synthetic.invalid/private']) {
        const data = subscriptionSummary({
            status: invalid, exp_date: invalid, active_cons: invalid,
            max_connections: invalid, allowed_output_formats: [invalid],
        }, invalid);
        assert.deepEqual(data, subscriptionSummary({}, undefined));
    }
    assert.equal(subscriptionSummary({ exp_date: 8640000000001 }, 8640000000000001).expiresAt, null);
    assert.equal(subscriptionSummary({ exp_date: 8640000000001 }, 8640000000000001).observedAt, null);
    assert.equal(subscriptionSummary({ exp_date: '0' }, 0).expiresAt, 0);
    assert.deepEqual(subscriptionSummary({ max_connections: 0, allowed_output_formats: [] }, 0), {
        ...subscriptionSummary({}, 0), maxConnections: 0, formats: [],
    });
    assert.equal(subscriptionSummary({ status: 'constructor' }, 0).status, null);
    assert.equal(subscriptionSummary({ allowed_output_formats: 'ts' }, 0).formats, null);
    assert.equal(subscriptionSummary({ allowed_output_formats: ['ts', 'https://synthetic.invalid/private'] }, 0).formats, null);
});

test('support report projects only typed metadata and safe error codes', async () => {
    const { supportReport } = await import('../src/integrations/settings/Diagnostics.js');
    const secret = 'https://synthetic.invalid/fixture-owner/fixture-secret?password=fixture-secret';
    assert.deepEqual(supportReport({
        platform: 'webos', generation: 6, version: '1.0.0', owner: 'fixture-owner',
        title: secret, image: secret,
    }, { code: 'timeout', durationMs: 650, observedAt: 400, message: secret }), {
        platform: 'webos', generation: 6, version: '1.0.0',
        code: 'timeout', durationMs: 650, observedAt: 400,
    });
    assert.deepEqual(supportReport({ platform: secret, version: secret, generation: secret }, {
        code: secret, durationMs: secret, observedAt: secret,
    }), { platform: null, generation: null, version: null, code: null, durationMs: null, observedAt: null });
});

test('explicit probe uses one provider API fetch, times out even if fetch ignores abort, and drops cancelled results', async t => {
    const { createConnectionTester } = await import('../src/api/probeConnection.js');
    const connection = { server: { host: 'synthetic.invalid', port: '443', useSSL: true },
        credentials: { username: 'fixture-owner', password: 'fixture-secret' } };
    let finish;
    const fetch = t.mock.fn(() => new Promise(resolve => { finish = resolve; }));
    const schedule = t.mock.fn();
    let now = 10;
    const testConnection = createConnectionTester({ fetch, schedule, cancel: () => {}, clock: () => now, elapsed: () => now });
    const options = { connection, current: () => true, timeout: 20_000 };
    assert.equal(fetch.mock.callCount(), 0);
    const pending = testConnection(options);
    assert.equal(await testConnection(options), null);
    assert.equal(fetch.mock.callCount(), 1);
    const [url, request] = fetch.mock.calls[0].arguments;
    assert.equal(new URL(url).pathname, '/player_api.php');
    assert.equal(request.cache, 'no-store');
    assert.equal(request.redirect, 'error');
    now += 20_000;
    schedule.mock.calls[0].arguments[0]();
    assert.deepEqual(await pending, { code: 'timeout', observedAt: now, durationMs: 20_000 });
    assert.equal(request.signal.aborted, true);
    finish(new Response(JSON.stringify({ user_info: { auth: 1, username: 'fixture-owner' } })));
    const cancelled = new AbortController();
    const next = testConnection({ ...options, signal: cancelled.signal });
    cancelled.abort();
    assert.equal(await next, null);
    finish(new Response(JSON.stringify({ user_info: { auth: 1, username: 'fixture-owner' } })));
    assert.equal(fetch.mock.callCount(), 2);

    fetch.mock.mockImplementation(async () => { throw new Error('https://synthetic.invalid/fixture-owner/fixture-secret?fixture'); });
    assert.deepEqual(await testConnection(options), { code: 'network', observedAt: now, durationMs: 0 });
    fetch.mock.mockImplementation(async () => new Response(JSON.stringify({ user_info: { auth: 1, username: 'fixture-owner' } })));
    assert.deepEqual(await testConnection(options), { code: 'ok', observedAt: now, durationMs: 0 });
});

test('Arabic Settings opens local About and report without a probe and Back cancels an explicit test', async t => {
    const { fixture } = await import('./helpers/SettingsDom.js');
    const { default: SettingsPage } = await import('../src/pages/settings/SettingsPage.js');
    const { default: WebOSBackHandler } = await import('../src/utils/WebOSBackHandler.js');
    let page;
    const f = fixture(t, { beforeCleanup: () => page?.destroy() });
    f.doc.documentElement.lang = 'ar';
    WebOSBackHandler.pushPageState('home');
    WebOSBackHandler.pushPageState('settings');
    let signal;
    const diagnostics = {
        about: () => ({ platform: 'webos', generation: 6, version: '1.0.0', bytes: 42, capabilities: ['scoped-storage'] }),
        report: () => ({ platform: 'webos', generation: 6, version: '1.0.0' }),
        test: t.mock.fn(value => {
            signal = value;
            return new Promise(resolve => signal.addEventListener('abort', () => resolve(null), { once: true }));
        }),
    };
    page = new SettingsPage({
        reader: { listSections: () => [], getSnapshot: () => ({ ready: true, saved: {}, effective: {} }),
            subscribe: () => () => {} },
        diagnostics,
    });
    await page.mount(f.element());
    const tick = () => new Promise(resolve => setImmediate(resolve));
    assert.equal(page.section, 'network');
    page.sectionButtons[1].click();
    assert.equal(page.section, 'about');
    assert.equal(page.sectionButtons[1].textContent, 'حول التطبيق');
    page.rowButtons[0].click();
    await tick();
    assert.match(page.picker.detail.textContent, /٤٢/);
    assert.equal(page.picker.root.dir, 'rtl');
    f.key('Escape');
    f.pop();
    assert.equal(f.doc.activeElement, page.rowButtons[0]);
    page.rowButtons[1].click();
    await tick();
    assert.match(page.picker.detail.textContent, /إصدار التطبيق/);
    f.key('Escape');
    f.pop();
    assert.equal(diagnostics.test.mock.callCount(), 0);

    page.sectionButtons[0].click();
    page.rowButtons[2].focus();
    f.key('Enter');
    await tick();
    assert.equal(diagnostics.test.mock.callCount(), 0);
    page.picker.keep.click();
    page.picker.keep.click();
    assert.equal(diagnostics.test.mock.callCount(), 1);
    f.key('Escape');
    f.pop();
    await tick();
    assert.equal(signal.aborted, true);
    assert.equal(f.doc.activeElement, page.rowButtons[2]);
    assert.equal(page.picker.root, null);
});

test('About estimates only the active account and targeted cache clear leaves its data intact', async t => {
    const { createDiagnosticsActions } = await import('../src/services/DiagnosticsActions.js');
    const { default: LiveService } = await import('../src/api/LiveService.js');
    const { default: VodService } = await import('../src/api/VodService.js');
    const { default: SeriesService } = await import('../src/api/SeriesService.js');
    const { default: EpgService } = await import('../src/api/EpgService.js');
    const { default: ImageCache } = await import('../src/utils/ImageCache.js');
    const originalFetch = globalThis.fetch;
    const fetch = globalThis.fetch = t.mock.fn(() => assert.fail('unexpected network'));
    t.after(() => { globalThis.fetch = originalFetch; });
    const caches = [ImageCache, LiveService, VodService, SeriesService, EpgService];
    caches.forEach(cache => t.mock.method(cache, cache === ImageCache ? 'clear' : 'clearCache', () => {}));
    const read = [];
    const storageData = new Map([
        ['iptv_account_data.fixture-owner', '{}'],
        ['iptv_preferences.account.fixture-owner', '{"revision":1}'],
        ['iptv_account_data.fixture-other-owner', 'fixture-private-data'],
        ['iptv_preferences.account.fixture-other-owner', 'fixture-other-preferences'],
    ]);
    const storage = { getItem(key) { read.push(key); return storageData.get(key) ?? null; } };
    let active = true;
    const scope = { storage, capture: () => ({ ownerId: 'fixture-owner', styleId: 'fixture-style' }),
        bridge: { reader: { listSections: () => [{ id: 'network', items: [{ id: 'catalogue.refresh' }] }] } } };
    const diagnostics = createDiagnosticsActions(scope, () => active, '1.0.0');
    assert.deepEqual(diagnostics.about(), {
        platform: 'browser', generation: null, version: '1.0.0',
        bytes: 32, capabilities: ['scoped-storage', 'catalogue-refresh'],
    });
    assert.equal(read.length, 5);
    assert.ok(read.every(key => !key.includes('fixture-other')));
    assert.equal(diagnostics.clear('guide'), true);
    assert.deepEqual(caches.map(cache => (cache.clear ?? cache.clearCache).mock.callCount()), [0, 0, 0, 0, 1]);
    assert.equal(diagnostics.clear('all'), true);
    assert.deepEqual(caches.map(cache => (cache.clear ?? cache.clearCache).mock.callCount()), [1, 1, 1, 1, 2]);
    assert.equal(storageData.size, 4);
    active = false;
    assert.equal(diagnostics.clear('all'), false);
    assert.equal(diagnostics.report({}), null);
    assert.equal(diagnostics.about(), null);
    assert.equal(await diagnostics.test(), null);
    assert.equal(fetch.mock.callCount(), 0);
});

test('a 200 response with known Xtream denial is classified without requiring an owner field', async () => {
    const { createConnectionTester } = await import('../src/api/probeConnection.js');
    const connection = { server: { host: 'synthetic.invalid', port: '443', useSSL: true },
        credentials: { username: 'fixture-owner', password: 'fixture-secret' } };
    const testConnection = createConnectionTester({
        fetch: async () => new Response(JSON.stringify({ user_info: { auth: false, message: 'fixture-private-message' } })),
    });
    const result = await testConnection({ connection, current: () => true, timeout: 10_000 });
    assert.equal(result.code, 'denied');
    assert.deepEqual(Object.keys(result), ['code', 'durationMs', 'observedAt']);
});

test('clearing catalogues or all replaces saved names with ID labels and discards a late library lookup', async t => {
    const { default: DiagnosticsControls } = await import('../src/pages/settings/DiagnosticsControls.js');
    const { default: LibraryControls } = await import('../src/pages/settings/LibraryControls.js');
    const { default: LiveService } = await import('../src/api/LiveService.js');
    const button = {};
    const page = { root: {}, rowButtons: [button], status: {}, language: 'en',
        t: key => key === 'library.category' ? 'Category {id}' : key, openPicker: t.mock.fn() };
    const library = page.libraryControls = new LibraryControls(page);
    const diagnostics = new DiagnosticsControls(page, { clear: () => true });
    const item = { id: 'browse.startCategory.live', format: 'category', defaultValue: 'all', allowed: ['all'] };
    const base = { saved: { [item.id]: 'category-41' } };
    library.names.set('live', new Map([['41', 'Former category']]));
    diagnostics.clear(button);
    await page.openPicker.mock.calls.at(-1).arguments[0].confirm('images');
    assert.equal(library.value(item, base.saved[item.id]), 'Former category');
    await page.openPicker.mock.calls.at(-1).arguments[0].confirm('catalogues');
    assert.equal(library.value(item, base.saved[item.id]), 'Category 41');

    let resolve;
    t.mock.method(LiveService, 'getCategories', () => new Promise(done => { resolve = done; }));
    const pending = library.activate(item, button, '', '', base);
    diagnostics.clear(button);
    await page.openPicker.mock.calls.at(-1).arguments[0].confirm('all');
    resolve([{ category_id: '41', category_name: 'Late category' }]);
    await pending;
    assert.equal(library.value(item, base.saved[item.id]), 'Category 41');
    assert.equal(page.openPicker.mock.callCount(), 2);
});
