import test from 'node:test';
import assert from 'node:assert/strict';
import { createCatalog } from '../src/settings/index.js';
import EpgEntry from '../src/models/EpgEntry.js';
import EpgService from '../src/api/EpgService.js';
import client from '../src/api/XtreamClient.js';
import { advanceAccountEpoch } from '../src/services/AccountScope.js';

const ms = value => Date.parse(value);
const entry = (start, end, title) => ({ start_timestamp: ms(start) / 1000,
    stop_timestamp: ms(end) / 1000, title });

test('guide choices are owner-scoped, default Off, and bound manual correction to quarter hours', () => {
    const catalog = createCatalog();
    const choices = Object.fromEntries(catalog.definitions.map(item => [item.id, item]));
    assert.equal(choices['guide.mode']?.defaultValue, 'off');
    assert.equal(choices['guide.zone']?.defaultValue, 'tv');
    const offset = choices['guide.offsetMinutes'];
    assert.equal(offset?.owner, 'account');
    assert.deepEqual([offset.allowed[0], offset.allowed.at(-1), offset.defaultValue], [-720, 840, 0]);
    assert.ok(offset.allowed.every(value => value % 15 === 0));
    assert.deepEqual(choices['guide.freshness'].allowed, [5, 15, 30, 60]);
});

test('guide selects adjacent shows at the corrected boundary with exclusive end', async () => {
    const { nowNext } = await import('../src/services/GuidePolicy.js');
    const entries = EpgEntry.fromApiResponse({ epg_listings: [
        entry('2026-12-21T10:00Z', '2026-12-21T11:00Z', 'Rmlyc3Q='),
        entry('2026-12-21T11:00Z', '2026-12-21T12:00Z', 'U2Vjb25k'),
    ] });
    assert.deepEqual(nowNext(entries, ms('2026-12-21T11:14Z'), 15).map(e => e?.title), ['First', 'Second']);
    assert.deepEqual(nowNext(entries, ms('2026-12-21T11:15Z'), 15).map(e => e?.title), ['Second', undefined]);
    assert.equal(entries[1].startTimestamp.getTime(), ms('2026-12-21T11:00Z'));
});

test('provider wall times require a source zone and ambiguous DST times are rejected', () => {
    const raw = { start: '2026-11-01 01:30:00', end: '2026-11-01 02:30:00', title: 'Synthetic' };
    assert.equal(EpgEntry.fromApi(raw).startTimestamp, null);
    assert.equal(EpgEntry.fromApi(raw, 'America/New_York').startTimestamp, null);
    const observed = EpgEntry.fromApi({ ...raw, start_timestamp: ms('2026-11-01T06:30Z') / 1000 }, 'America/New_York');
    assert.equal(observed.startTimestamp?.getTime(), ms('2026-11-01T06:30Z'));
    assert.equal(EpgEntry.fromApi({ ...raw, start: '2026-03-08 02:30:00' }, 'America/New_York').startTimestamp, null);
});

test('cache freshness, forced refresh and failures retain the last good result only for its session', async t => {
    let complete;
    let now = 0;
    EpgService.clearCache();
    t.after(() => EpgService.clearCache());
    const data = { epg_listings: [{ id: 1 }] };
    const request = t.mock.method(client, 'execute', async () => data);
    const options = { freshness: 5, clock: () => now };
    assert.deepEqual(await EpgService.getShortEpg(3, null, options), { data, stale: false });
    now = 299_999;
    await EpgService.getShortEpg(3, null, options);
    assert.equal(request.mock.callCount(), 1);
    request.mock.mockImplementation(async () => { throw Error('synthetic failure'); });
    assert.deepEqual(await EpgService.getShortEpg(3, null, { ...options, force: true }), { data, stale: true });
    request.mock.mockImplementation(() => new Promise(resolve => { complete = resolve; }));
    const pending = EpgService.getShortEpg(3, null, { ...options, force: true });
    advanceAccountEpoch();
    EpgService.clearCache();
    complete(data);
    assert.deepEqual(await pending, { data: null, stale: false });
});

test('verified archive windows use the provider day, reject expiry and ignore display correction', async () => {
    const { archiveRequest } = await import('../src/services/GuidePolicy.js');
    const program = EpgEntry.fromApi(entry('2026-12-21T22:30Z', '2026-12-21T23:00Z', 'Synthetic'));
    const channel = { stream_id: 8, tv_archive: 1, tv_archive_duration: 1 };
    const verified = { zone: 'Asia/Riyadh', format: 'xtream-seconds', allowed: true };
    assert.equal(archiveRequest(program, channel, ms('2026-12-22T00:00Z'), null), null);
    assert.deepEqual(archiveRequest(program, channel, ms('2026-12-22T00:00Z'), verified),
        { streamId: 8, duration: 1800, start: '2026-12-22:01-30' });
    assert.equal(archiveRequest(program, channel, ms('2026-12-22T22:30Z'), verified), null);
});

test('the Live guide requests short data after the selection settles and full data only on opening', async t => {
    const { fixture } = await import('./helpers/SettingsDom.js');
    const { default: LiveGuide } = await import('../src/pages/livetv/LiveGuide.js');
    const { default: nav } = await import('../src/utils/WebOSBackHandler.js');
    let guide;
    const { doc, element, key, pop, requests } = fixture(t, { beforeCleanup: () => guide?.destroy() });
    doc.documentElement.lang = 'ar';
    const root = element();
    const summary = element();
    const open = element('button');
    const refresh = element('button');
    const dialog = element();
    const list = dialog.querySelector('#guide-programs');
    list.querySelectorAll = () => [];
    const close = dialog.querySelector('#guide-close');
    let release;
    const short = t.mock.method(EpgService, 'getShortEpg', async () => ({ data: { epg_listings: [] }, stale: false }));
    const full = t.mock.method(EpgService, 'getFullEpg', () => new Promise(resolve => { release = resolve; }));
    let restored = 0;

    nav.pushPageState('livetv');
    guide = new LiveGuide({
        root, summary, open, refresh, dialog, values: { 'guide.mode': 'channel', 'guide.freshness': 15 },
        current: () => true, providerZone: () => undefined, allowChannel: () => true, catchup: () => null,
        restoreFocus: () => { restored++; open.focus(); },
    });
    guide.select({ stream_id: 1, name: 'First' });
    guide.select({ stream_id: 2, name: 'Second' });
    assert.equal(short.mock.callCount(), 0);
    await new Promise(resolve => setTimeout(resolve, 225));
    assert.deepEqual(short.mock.calls.map(call => call.arguments[0]), [2]);
    assert.equal(full.mock.callCount(), 0);
    assert.match(summary.textContent, /الدليل غير متاح/);
    open.click();
    assert.equal(full.mock.callCount(), 1);
    assert.equal(full.mock.calls[0].arguments[0], 2);
    assert.equal(history.state.page, 'livetv');
    assert.ok(history.state.layerId);
    assert.equal(doc.activeElement, close);
    key('Escape');
    assert.equal(requests(), 1);
    pop();
    release({ data: { epg_listings: [entry('2026-12-21T10:00Z', '2026-12-21T11:00Z', 'Synthetic')] }, stale: false });
    await Promise.resolve();
    assert.equal(restored, 1);
    assert.equal(doc.activeElement, open);
    assert.equal(dialog.hidden, true);
    assert.equal(list.children.length, 0);
    assert.equal(full.mock.calls[0].arguments[1].signal.aborted, true);
});

test('a synthetic verified catch-up route uses the original archive request and saves no viewing record', async t => {
    const { register } = await import('node:module');
    const { fixture } = await import('./helpers/SettingsDom.js');
    const { AccountScope, configureAccountScope } = await import('../src/services/AccountScope.js');
    const { default: nav } = await import('../src/utils/WebOSBackHandler.js');
    const { default: auth } = await import('../src/api/XtreamAuth.js');
    const { default: LiveService } = await import('../src/api/LiveService.js');
    const { default: Settings } = await import('../src/config/settings.js');
    const { default: PlayerPage } = await import('../src/pages/player/PlayerPage.js');
    const { default: VideoPlayer } = await import('../src/components/VideoPlayer/VideoPlayer.js');
    const { default: historyService } = await import('../src/services/WatchHistoryService.js');
    const { savePlayback } = await import('../src/services/PlaybackRecovery.js');
    register(new URL('./helpers/AppAssetsLoader.js', import.meta.url));
    const { App } = await import('../src/main.js');

    let app;
    const { app: container, stack } = fixture(t, { beforeCleanup: () => app?._destroyCurrent() });
    const storage = new Map();
    const scope = new AccountScope({ storage: {
        getItem: key => storage.get(key) ?? null,
        setItem: (key, value) => storage.set(key, value),
        removeItem: key => storage.delete(key),
    } });
    const binding = { ownerId: 'synthetic-guide-owner', sourceId: 'synthetic-guide-source', styleId: 'synthetic-style', generation: 1 };
    scope.bind(binding, () => true);
    scope.attachBridge({
        reader: { getSnapshot: () => ({ ready: true, effective: { 'guide.catchup': true, 'guide.offsetMinutes': 60 } }) },
        dispose() {},
    });
    configureAccountScope(scope);
    t.after(() => configureAccountScope(null));
    const connection = Settings.credentials;
    Settings.credentials = { username: 'guide-viewer', password: 'fixture/character' };
    t.after(() => { Settings.credentials = connection; });
    t.mock.method(Settings, 'getBaseUrl', () => 'https://synthetic.invalid:443');
    const session = {};
    t.mock.method(auth, 'getSession', () => session);
    t.mock.method(Date, 'now', () => ms('2026-12-22T00:00Z'));
    const channel = { stream_id: 8, tv_archive: 1, tv_archive_duration: 1, category_id: '2' };
    t.mock.method(LiveService, 'getCategories', async () => [{ category_id: '2' }]);
    t.mock.method(LiveService, 'getPlaybackChannel', async () => ({ channel }));
    t.mock.method(VideoPlayer.prototype, 'mount', async () => {});
    t.mock.method(VideoPlayer.prototype, 'destroy', () => {});
    t.mock.method(VideoPlayer.prototype, 'checkSleep', () => true);
    t.mock.method(VideoPlayer.prototype, 'holdControls', () => {});
    const load = t.mock.method(VideoPlayer.prototype, 'load', () => {});
    const saveHistory = t.mock.method(historyService, 'add', () => assert.fail('archive entered Live history'));
    app = new App(scope, undefined, owner => owner.sourceId === binding.sourceId ?
        { allowed: true, format: 'xtream-seconds', zone: 'Asia/Riyadh' } : null);
    app._container = container;
    app._currentPage = { getState: () => ({ playingId: 8, region: 4 }) };
    nav.pushPageState('livetv');
    const program = EpgEntry.fromApi(entry('2026-12-21T22:30Z', '2026-12-21T23:00Z', 'Synthetic'));
    const play = await app._prepareCatchup(program, channel, () => true);
    assert.equal(typeof play, 'function');
    play();
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(app._currentPage instanceof PlayerPage);
    assert.deepEqual(stack.map(state => state.page), ['livetv', 'catchup']);
    assert.equal(load.mock.callCount(), 1);
    assert.equal(new URL(load.mock.calls[0].arguments[0].url).pathname,
        '/timeshift/guide-viewer/fixture%2Fcharacter/1800/2026-12-22:01-30/8.ts');
    assert.equal(load.mock.calls[0].arguments[0].live, false);
    assert.equal(app._savedPageState.playingId, null);
    assert.equal(saveHistory.mock.callCount(), 0);
    assert.equal(savePlayback(app._currentPage), false);
    assert.equal(storage.size, 0);
});
