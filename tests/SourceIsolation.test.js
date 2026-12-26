import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';

async function fixture({ beforeUnprotect, ...options } = {}) {
    const { createSourceRegistry } = await import('../src/sources/SourceRegistry.js');
    const { createXtreamSource } = await import('../src/sources/XtreamSource.js');
    const data = new Map();
    const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value),
        removeItem: key => data.delete(key) };
    const binding = { ownerId: 'owner-00000000000001', sourceId: 'xtream-0000000000001', activationId: 'activation-00000001' };
    let active = binding;
    const catalog = {
        counts: { valid: 2, rejected: 0, groups: 1 },
        entries: [{ id: 'a', groupId: 'group', group: 'News', name: 'A', url: 'https://media.invalid/secret' },
            { id: 'b', groupId: 'group', group: 'News', name: 'B', url: 'https://media.invalid/second' }],
    };
    let fetch = async () => catalog;
    let serial = 0;
    const switched = [];
    const protection = new Map();
    const reopen = () => {
        const registry = createSourceRegistry({
            storage, crypto: webcrypto, xtream: createXtreamSource(), capture: () => active,
            current: captured => captured === active, issueId: () => 'playlist-' + String(++serial).padStart(16, '0'),
            protect: async value => {
                const ref = 'protected-' + protection.size;
                protection.set(ref, value);
                return ref;
            },
            unprotect: async value => {
                await beforeUnprotect?.();
                return protection.get(value);
            },
            fetch: (...args) => fetch(...args),
            changed: detail => switched.push(detail), ...options,
        });
        return { ...registry.management, ...registry };
    };
    return { registry: reopen(), reopen, switched, data, catalog, binding,
        storage, setFetch: next => { fetch = next; }, setActive: next => { active = next; } };
}

const address = 'https://list.invalid/secret';
async function imported(registry) {
    return registry.confirmImport(await registry.preview(address));
}

test('preview and confirm never switch Xtream or persist usable URLs', async () => {
    const { registry, switched, data } = await fixture();
    const preview = await registry.preview(address);
    assert.deepEqual(preview, { valid: 2, rejected: 0, groups: 1 });
    assert.equal(data.size, 0);
    registry.cancel();
    assert.equal((await registry.confirmImport(preview)).ok, false);
    const result = await imported(registry);
    assert.equal(result.ok, true);
    assert.equal(registry.selected().kind, 'xtream');
    assert.deepEqual(switched, []);
    assert.doesNotMatch(JSON.stringify([...data]), /https:|secret/);
    assert.equal(registry.select(result.id).ok, true);
    assert.equal(registry.selected().kind, 'playlist');
    assert.equal(switched.length, 1);
});

test('refresh preserves the last good list on failure and reconciles IDs on success', async () => {
    const { registry, catalog, setFetch } = await fixture();
    const { id } = await imported(registry);
    registry.select(id);
    const old = registry.selected();
    old.toggleFavourite('a');
    old.record('a');
    setFetch(async () => { throw new Error('synthetic failure'); });
    assert.equal((await registry.refresh(id)).ok, false);
    assert.equal(old.current(), true);
    setFetch(async () => ({ ...catalog, entries: [{ ...catalog.entries[0], name: 'Renamed' }, catalog.entries[1]] }));
    assert.equal((await registry.refresh(id)).ok, true);
    assert.equal(old.current(), false);
    const source = registry.selected();
    assert.equal(source.favourites()[0].name, 'Renamed');
    assert.equal(source.history()[0].name, 'Renamed');
    assert.equal(old.record('b'), false);
    const review = registry.reviewRemoval(id);
    assert.deepEqual(review, { favourites: 1, history: 1 });
    assert.equal(registry.remove(review).ok, true);
    assert.equal(registry.selected().kind, 'xtream');
    assert.deepEqual(registry.list(), []);
});

test('late previews and old writes cannot cross the authenticated owner', async () => {
    const { registry, setActive, binding, setFetch, catalog } = await fixture();
    const { id } = await imported(registry);
    registry.select(id);
    const old = registry.selected();
    let done;
    setFetch(() => new Promise(resolve => { done = resolve; }));
    const pending = registry.preview(address);
    setActive({ ...binding, ownerId: 'owner-00000000000002' });
    done(catalog);
    await assert.rejects(pending, { code: 'cancelled' });
    assert.deepEqual(registry.list(), []);
    assert.equal(old.resolve('a'), null);
    assert.equal(old.toggleFavourite('a'), false);
});

test('one Family credential shares throttling while locks, grants and leases are source-local', async () => {
    const { createContentAccess } = await import('../src/services/ContentAccess.js');
    const data = new Map();
    const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
    const binding = { ownerId: 'fixture-owner', sourceId: 'fixture-xtream' };
    const access = createContentAccess({ binding, storage, crypto: webcrypto, current: () => true,
        protect: async value => 'fixture:' + value, unprotect: async value => value.slice(8) });
    assert.equal((await access.stageActivation('1234')).commit().ok, true);
    assert.equal(typeof access.forSource, 'function');
    let active = true;
    const playlist = access.forSource('fixture-playlist', () => active);
    const target = { type: 'live', id: '42', sourceId: playlist.sourceId };
    const xtream = { ...target, sourceId: binding.sourceId };
    assert.equal((await playlist.setLock(target, true, '1234')).ok, true);
    assert.equal(playlist.allows(target), false);
    assert.equal(access.allows(xtream), true);
    assert.equal(access.allows(target), false);
    assert.equal((await playlist.unlock(target, '0000')).code, 'incorrect');
    assert.equal((await playlist.unlock(target, '1234')).ok, true);
    const lease = playlist.beginPlayback(target);
    assert.equal(lease.allows(target), true);
    active = false;
    assert.equal(lease.allows(target), false);
    assert.equal(playlist.allows(target), false);
});

test('logout strips protected addresses and U06 or expiry removes the playlist owner slot', async () => {
    const { createDataActions, ACCOUNT_DIRECTORY } = await import('../src/integrations/settings/DataActions.js');
    const { registry, data, binding } = await fixture();
    const { id } = await imported(registry);
    registry.select(id);
    registry.selected().record('a');
    const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value),
        removeItem: key => data.delete(key) };
    const actions = createDataActions({ storage, removeCredentials: () => true });
    const owner = { ...binding, styleId: 'style-00000000000001' };
    const slotKey = 'iptv_playlist_sources.' + owner.ownerId;
    assert.equal(actions.clearTransient(owner), true);
    assert.equal(JSON.parse(data.get(slotKey)).lists[0].sealed, null);
    assert.equal(JSON.parse(data.get(slotKey)).lists[0].viewing.history.length, 1);
    storage.setItem(ACCOUNT_DIRECTORY, JSON.stringify({ version: 1, owners: [{ identity: owner }] }));
    assert.equal(actions.purge({ ...owner, state: 'erasing' }), true);
    assert.equal(data.has(slotKey), false);
});

test('Settings opens an Arabic playlist section and requires confirmation to switch sources', async t => {
    const { fixture: dom } = await import('./helpers/SettingsDom.js');
    const { default: SettingsPage } = await import('../src/pages/settings/SettingsPage.js');
    const { registry } = await fixture();
    await imported(registry);
    let page;
    const { doc, app, key, pop } = dom(t, { beforeCleanup: () => page?.destroy() });
    doc.documentElement.lang = 'ar';
    page = new SettingsPage({ playlists: registry, reader: {
        getSnapshot: () => ({ effective: {}, saved: {} }), listSections: () => [], subscribe: () => () => {},
    } });
    await page.mount(app);
    const section = page.sectionButtons.find(button => button.textContent === 'المصادر');
    assert.ok(section);
    section.click();
    page.rowButtons[1].click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(page.picker.root.dir, 'rtl');
    const playlist = page.picker.choices.at(-1).button;
    playlist.click();
    assert.equal(registry.selected().kind, 'xtream');
    key('ArrowDown');
    key('ArrowDown');
    key('Enter');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(registry.selected().kind, 'playlist');
    pop();
    assert.equal(page.picker.root, null);
});

test('playlist viewing deletion and recovery are confined to the source and exact session', async () => {
    const { registry, binding, setActive, data } = await fixture();
    const { id } = await imported(registry);
    registry.select(id);
    const source = registry.selected();
    source.toggleFavourite('a');
    source.record('a');
    assert.equal(registry.saveResume({ sourceId: id, id: 'a', fullscreen: true }), true);
    assert.doesNotMatch(JSON.stringify([...data]), /https:|secret/);
    assert.deepEqual(registry.takeResume(), { id: 'a', fullscreen: true, sleep: undefined, automatic: true });
    assert.equal(registry.takeResume(), null);

    const viewing = source.viewingActions;
    const review = viewing.review('history', { scope: 'item', id: 'live:a' });
    assert.deepEqual(review, { count: 1 });
    assert.equal(viewing.remove(review).ok, true);
    assert.equal(source.history().length, 0);
    assert.equal(source.favourites().length, 1);

    assert.equal(registry.saveResume({ sourceId: id, id: 'a', fullscreen: false }), true);
    registry.reset();
    setActive({ ...binding, activationId: 'activation-00000002' });
    assert.equal(await registry.hydrate(), true);
    assert.equal(registry.takeResume(), null);
    assert.equal(viewing.remove(review).ok, false);
});

test('Live tunes literal playlist streams with no Xtream output construction and honors H01', async t => {
    const { default: LiveTVPage } = await import('../src/pages/livetv/LiveTVPage.js');
    const { configureAccountScope } = await import('../src/services/AccountScope.js');
    const { registry } = await fixture();
    const binding = {};
    let record = 'progress-only';
    const reader = { getSnapshot: () => ({ ready: true, saved: { 'privacy.record': record, 'live.output': 'ts' }, effective: {} }) };
    configureAccountScope({ retention: {}, capture: () => binding, isCurrent: captured => captured === binding,
        bridge: { reader }, dispose() {} });
    globalThis.document = { hidden: false };
    t.after(() => { configureAccountScope(null); delete globalThis.document; });
    const { id } = await imported(registry);
    registry.select(id);
    const source = registry.selected();
    const xtream = { getStreamUrl: t.mock.fn(() => { throw new Error('unexpected Xtream call'); }) };
    const page = new LiveTVPage(undefined, reader, undefined, undefined, undefined, undefined,
        undefined, undefined, null, source, xtream);
    page._el = { infoName: {}, playerPanel: { classList: { add() {} } }, chList: { querySelectorAll: () => [] } };
    const load = t.mock.method(page._player, 'load', () => {});
    assert.equal(await page._requestTune(source.item('a')), true);
    assert.equal(load.mock.calls[0].arguments[0].url, 'https://media.invalid/secret');
    assert.equal(source.history().length, 0);
    record = 'history-progress';
    assert.equal(await page._requestTune(source.item('b')), true);
    assert.equal(source.history()[0].contentId, 'b');
    registry.select(null);
    assert.equal(await page._requestTune({ stream_id: 'b' }), false);
    const retry = load.mock.calls[1].arguments[0].authorizeReopen;
    assert.deepEqual(await retry(() => true), { reason: 'channel-unavailable' });
    assert.equal(load.mock.callCount(), 2);
    assert.equal(xtream.getStreamUrl.mock.callCount(), 0);
});

test('managed source changes fail closed without fresh Family authority', async () => {
    let permitted = true;
    const proof = { approved: true };
    const { registry, catalog, setFetch } = await fixture({ authorize: ticket => permitted && ticket === proof });
    const preview = await registry.preview(address);
    assert.equal((await registry.confirmImport(preview)).ok, false);
    const imported = await registry.confirmImport(preview, null, proof);
    assert.equal(imported.ok, true);
    assert.equal(registry.select(imported.id).ok, false);
    assert.equal(registry.select(imported.id, proof).ok, true);

    let done;
    setFetch(() => new Promise(resolve => { done = resolve; }));
    const pending = registry.refresh(imported.id, proof);
    permitted = false;
    done(catalog);
    assert.equal((await pending).ok, false);
    assert.equal(registry.selected().item('a').name, 'A');
    assert.equal(registry.remove(registry.reviewRemoval(imported.id), proof).ok, false);
    assert.equal(registry.selected().kind, 'playlist');
});

test('reattaching a signed-out source requires the original address and keeps stable viewing IDs', async () => {
    const { clearPlaylistSecrets } = await import('../src/integrations/settings/PlaylistStorage.js');
    const { registry, data, binding } = await fixture();
    const { id } = await imported(registry);
    registry.select(id);
    registry.selected().record('a');
    const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
    assert.equal(clearPlaylistSecrets(storage, binding), true);
    registry.reset();
    assert.equal(await registry.hydrate(), true);
    assert.equal(registry.selected().kind, 'xtream');
    assert.equal((await registry.confirmImport(await registry.preview('https://other.invalid/secret'), id)).code, 'address-changed');
    assert.equal((await registry.confirmImport(await registry.preview(address + '?updated=1'), id)).id, id);
    registry.select(id);
    assert.equal(registry.selected().history()[0].contentId, 'a');
});

test('identical channel IDs in different lists can only reach the selected source data', async () => {
    const { registry, setFetch, catalog } = await fixture();
    const first = await imported(registry);
    setFetch(async () => ({ ...catalog, entries: catalog.entries.map(item => ({
        ...item, name: 'Other ' + item.name, url: item.url.replace('media.invalid', 'other.invalid'),
    })) }));
    const second = await registry.confirmImport(await registry.preview('https://second.invalid/list'));
    assert.notEqual(first.id, second.id);
    registry.select(first.id);
    const source = registry.selected();
    source.toggleFavourite('a');
    assert.equal(source.resolve('a').channel.name, 'A');
    registry.select(second.id);
    assert.equal(source.resolve('a'), null);
    assert.equal(registry.selected().resolve('a').channel.name, 'Other A');
    assert.deepEqual(registry.selected().favourites(), []);
    registry.select(first.id);
    assert.equal(registry.selected().favourites()[0].contentId, 'a');
});

test('the 14-day deadline purges only the signed-out owner playlist slot', async () => {
    const { createDataActions, ACCOUNT_DIRECTORY } = await import('../src/integrations/settings/DataActions.js');
    const { createAccountRetention, RETENTION_MS } = await import('../src/settings/index.js');
    const { registry, binding, setActive, data } = await fixture();
    const original = { ...binding, generation: 1, styleId: 'style-00000000000001' };
    const other = { ownerId: 'owner-00000000000002', sourceId: 'xtream-0000000000002',
        activationId: 'activation-00000002', generation: 1, styleId: 'style-00000000000002' };
    await imported(registry);
    setActive(other);
    const savedForOther = await imported(registry);
    registry.select(savedForOther.id);
    data.set(ACCOUNT_DIRECTORY, JSON.stringify({ version: 1, owners: [original, other].map(identity => ({ identity })) }));
    const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value),
        removeItem: key => data.delete(key) };
    let time = 1000;
    const retention = createAccountRetention({
        clock: () => time, port: createDataActions({ storage, removeCredentials: () => true }),
    });
    assert.equal(retention.begin(original).ok, true);
    assert.equal(retention.recover().ok, true);
    const originalKey = 'iptv_playlist_sources.' + original.ownerId;
    assert.equal(JSON.parse(data.get(originalKey)).lists[0].sealed, null);
    time += RETENTION_MS - 1;
    assert.equal(retention.recover().ok, true);
    assert.equal(data.has(originalKey), true);
    time++;
    assert.equal(retention.recover().ok, true);
    assert.equal(data.has(originalKey), false);
    assert.equal(registry.selected().id, savedForOther.id);
    assert.equal(registry.selected().item('a').name, 'A');
});

async function playlistNavigation(t) {
    const { default: LiveTVPage } = await import('../src/pages/livetv/LiveTVPage.js');
    const { default: navigation } = await import('../src/utils/WebOSBackHandler.js');
    const { fixture: simulatedDom } = await import('./helpers/SettingsDom.js');
    const { registry } = await fixture();
    const { id } = await imported(registry);
    registry.select(id);
    const source = registry.selected();
    let page;
    const dom = simulatedDom(t, { beforeCleanup: () => page.destroy() });
    navigation.pushPageState('home');
    navigation.pushPageState('livetv');
    const reader = { getSnapshot: () => ({ effective: { 'live.wrap': true }, saved: {} }) };
    page = new LiveTVPage(undefined, reader, undefined, undefined, undefined, undefined,
        undefined, undefined, null, source);
    page._viewStreams = await source.getStreams();
    page._el = Object.fromEntries(['back', 'playerMount', 'infoStop', 'infoFs', 'catSearch', 'chSearch', 'catList',
        'chList', 'infoName', 'playerPanel'].map(name => [name, dom.element()]));
    page._el.chList.querySelectorAll = () => [];
    let active = false;
    const loads = t.mock.method(page._player, 'load', () => { active = true; });
    const fullscreen = t.mock.method(page._player, 'enterFullscreen', () => {});
    const mini = t.mock.method(page._player, 'enterMini', () => {});
    const stop = t.mock.method(page._player, 'stop', () => { active = false; });
    t.mock.method(page._player, 'isActive', () => active);
    t.mock.method(page, '_focusTo', () => {});
    dom.doc.addEventListener('webos:back', event => {
        if (event.detail.state?.page === 'livetv') page.onHistoryBack(event.detail.state);
    });
    page._bind();
    await page._activateChannel(source.item('a'));
    return { ...dom, page, loads, fullscreen, mini, stop };
}

test('playlist mini-player CH± changes channels without entering fullscreen or adding History', async t => {
    const { key, page, loads, fullscreen, stack } = await playlistNavigation(t);
    for (const [button, channel] of [['ChannelUp', 'b'], ['ChannelDown', 'a']]) {
        key(button);
        await Promise.resolve();
        assert.equal(page.getState().playingId, channel);
        assert.equal(page.getState().fullscreen, false);
        assert.equal(loads.mock.calls.at(-1).arguments[0].mode, 'mini');
        assert.equal(stack.length, 2);
        assert.equal(fullscreen.mock.callCount(), 0);
    }
    assert.equal(loads.mock.callCount(), 3);
});

test('playlist fullscreen CH± keeps one fullscreen entry and paired Back returns to mini once', async t => {
    const { key, pop, page, loads, fullscreen, mini, stop, stack, requests } = await playlistNavigation(t);
    page._el.infoFs.click();
    assert.equal(history.state.fullscreen, true);
    page._el.playerMount.dispatchEvent({ type: 'player:channel-down' });
    await Promise.resolve();
    assert.equal(page.getState().playingId, 'b');
    assert.equal(loads.mock.calls.at(-1).arguments[0].mode, 'fullscreen');
    assert.equal(fullscreen.mock.callCount(), 1);
    assert.equal(stack.length, 3);

    page._el.playerMount.dispatchEvent({ type: 'player:back', detail: { input: { key: 'GoBack' } } });
    assert.equal(requests(), 0);
    pop();
    assert.equal(page.getState().fullscreen, false);
    assert.equal(mini.mock.callCount(), 1);
    assert.equal(stop.mock.callCount(), 0);
    assert.equal(history.state.page, 'livetv');

    pop();
    assert.equal(history.state.page, 'livetv');
    assert.equal(stop.mock.callCount(), 1);
    assert.equal(key('GoBack').stopped, true);
    assert.equal(requests(), 0);
    assert.equal(stop.mock.callCount(), 1);
});

test('playlist mini paired Back closes the search editor before stopping playback or leaving Live', async t => {
    const { doc, key, pop, page, stop, requests } = await playlistNavigation(t);
    page._el.chSearch.focus();
    assert.equal(page._inputActive, true);
    key('GoBack');
    assert.equal(requests(), 0);
    pop();
    assert.equal(page._inputActive, false);
    assert.notEqual(doc.activeElement, page._el.chSearch);
    assert.equal(history.state.page, 'livetv');
    assert.equal(stop.mock.callCount(), 0);

    key('GoBack');
    pop();
    assert.equal(history.state.page, 'livetv');
    assert.equal(stop.mock.callCount(), 1);

    key('GoBack');
    pop();
    assert.equal(history.state.page, 'home');
});

test('corrupt viewing metadata does not obstruct sign-out, matching re-entry or scoped removal', async () => {
    const { createDataActions, ACCOUNT_DIRECTORY } = await import('../src/integrations/settings/DataActions.js');
    const { createAccountRetention } = await import('../src/settings/index.js');
    const { registry, binding, data, storage } = await fixture();
    const owner = { ...binding, styleId: 'style-00000000000001', generation: 1 };
    const returning = { ...owner, activationId: 'returning-0000000001', generation: 2 };
    const { id } = await imported(registry);
    registry.select(id);
    registry.selected().toggleFavourite('a');
    registry.selected().record('a');
    registry.selected().record('b');
    const key = 'iptv_playlist_sources.' + owner.ownerId;
    const damaged = JSON.parse(data.get(key));
    damaged.lists[0].viewing.history[0].viewedAt = 'invalid';
    data.set(key, JSON.stringify(damaged));
    data.set(ACCOUNT_DIRECTORY, JSON.stringify({ version: 1, owners: [{ identity: owner }] }));
    const port = createDataActions({ storage, removeCredentials: () => true });
    const retention = createAccountRetention({ port, clock: () => 1000 });
    assert.equal(retention.begin(owner).ok, true);
    assert.equal(retention.recover().ok, true);
    const record = JSON.parse(data.get(key));
    assert.equal(record.lists[0].sealed, null);
    assert.deepEqual(record.lists[0].viewing.favourites, ['a']);
    assert.deepEqual(record.lists[0].viewing.history.map(item => item.id), ['a']);
    assert.equal(retention.admit(returning).activate(), true);
    registry.reset();
    assert.ok(await registry.hydrate());
    assert.equal(registry.list()[0].reconnect, true);
    assert.equal(registry.remove(registry.reviewRemoval(id)).ok, true);
});

function observeWrite(storage) {
    const { getItem, setItem } = storage;
    let remaining = 0;
    let armed = false;
    let writes = 0;
    storage.getItem = key => {
        if (remaining > 0) {
            remaining--;
            throw new Error('synthetic readback denial');
        }
        return getItem(key);
    };
    storage.setItem = (key, value) => {
        setItem(key, value);
        if (armed) {
            remaining = armed;
            armed = false;
            writes++;
        }
    };
    return { arm: (times = 1) => { armed = times; }, recover: () => { remaining = 0; }, writes: () => writes };
}

test('one denied readback reconciles confirmed import, selection, refresh and removal exactly once', async () => {
    const { registry, catalog, setFetch, storage, switched } = await fixture();
    const reads = observeWrite(storage);
    reads.arm();
    const { ok, id } = await imported(registry);
    assert.equal(ok, true);
    reads.arm();
    assert.equal(registry.select(id).ok, true);
    const first = registry.selected();
    assert.equal(first.item('a').name, 'A');

    setFetch(async () => ({ ...catalog, entries: [{ ...catalog.entries[0], name: 'Replacement' }, catalog.entries[1]] }));
    reads.arm();
    assert.equal((await registry.refresh(id)).ok, true);
    assert.equal(first.current(), false);
    assert.equal(registry.selected().item('a').name, 'Replacement');
    reads.arm();
    assert.equal(registry.remove(registry.reviewRemoval(id)).ok, true);
    assert.equal(registry.selected().kind, 'xtream');
    assert.equal(reads.writes(), 4);
    assert.deepEqual(switched.map(event => event.reason), ['select', 'refresh', 'remove']);
});

test('persistent readback denial reports an indeterminate refresh and notifies lifecycle on recovery', async () => {
    const { registry, catalog, setFetch, storage, switched, reopen } = await fixture();
    const { id } = await imported(registry);
    registry.select(id);
    const old = registry.selected();
    setFetch(async () => ({ ...catalog, entries: [{ ...catalog.entries[0], name: 'Replacement' }, catalog.entries[1]] }));
    const reads = observeWrite(storage);
    reads.arm(Infinity);
    assert.deepEqual(await registry.refresh(id), { ok: false, code: 'pending' });
    assert.equal(old.current(), false);
    assert.equal(await registry.hydrate(), false);
    reads.recover();

    const restarted = reopen();
    assert.ok(await restarted.hydrate());
    assert.equal(restarted.selected().item('a').name, 'Replacement');
    assert.ok(await registry.recoverPending());
    assert.equal(registry.selected().item('a').name, 'Replacement');
    assert.equal(old.current(), false);
    assert.deepEqual(switched.map(event => event.reason), ['select', 'storage-unavailable', 'storage-recovered']);
});

test('default Live keeps legacy numeric favorite IDs', async t => {
    const { default: LiveTVPage } = await import('../src/pages/livetv/LiveTVPage.js');
    const { default: favorites } = await import('../src/services/FavouritesService.js');
    const page = new LiveTVPage();
    const stream = { stream_id: 42 };
    page._streamById.set('42', stream);
    t.mock.method(favorites, 'getAll', () => [{ type: 'live', id: 42 }]);
    page._rebuildFavChannelList();
    assert.deepEqual(page._favChannelList, [stream]);
});

test('playlist Live retries a hidden initial catalogue and preserves its opening channel', async t => {
    const { default: LiveTVPage } = await import('../src/pages/livetv/LiveTVPage.js');
    const { fixture: simulatedDom } = await import('./helpers/SettingsDom.js');
    const { registry } = await fixture();
    const { id } = await imported(registry);
    registry.select(id);
    const installed = registry.selected();
    const stream = installed.item('b');
    let deliver;
    const playlist = { ...installed, getStreams: t.mock.fn(() => deliver
        ? installed.getStreams() : new Promise(resolve => { deliver = resolve; })) };
    let page;
    const dom = simulatedDom(t, { beforeCleanup: () => page.destroy() });
    page = new LiveTVPage(undefined, undefined, undefined, undefined, undefined, undefined,
        undefined, undefined, null, playlist);
    t.mock.method(page, '_cache', () => {
        page._el = { count: {}, playerMount: {} };
    });
    for (const name of ['_bind', '_clockStart', '_setupImgObserver', '_pickCat', '_filterCats', '_filterCh', '_focusTo']) {
        t.mock.method(page, name, () => {});
    }
    t.mock.method(page, '_renderCats', () => {
        page._catEls = page._visCatEls = [{ dataset: { cid: '__all__' } }];
    });
    t.mock.method(page._player, 'mount', async () => {});
    const opening = t.mock.method(page, '_activateChannel', async () => {});
    const mount = page.mount(dom.app, null, null, undefined, undefined, 'b');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(playlist.getStreams.mock.callCount(), 1);
    dom.doc.hidden = true;
    page.onBackground();
    deliver(await installed.getStreams());
    await mount;
    assert.equal(opening.mock.callCount(), 0);
    dom.doc.hidden = false;
    await page.onForeground();
    assert.equal(playlist.getStreams.mock.callCount(), 2);
    assert.deepEqual(opening.mock.calls.map(call => call.arguments), [[stream, true]]);
    await page.onForeground();
    assert.equal(opening.mock.callCount(), 1);
});

test('logout scrub leaves an envelope with a mismatched owner or source untouched', async () => {
    const { clearPlaylistSecrets, playlistStorageKey } = await import('../src/integrations/settings/PlaylistStorage.js');
    const { registry, binding, data, storage } = await fixture();
    assert.equal((await imported(registry)).ok, true);
    const key = playlistStorageKey(binding.ownerId);
    const envelope = JSON.parse(data.get(key));
    for (const wrongBinding of [{ ownerId: 'other-owner' }, { sourceId: 'other-source' }]) {
        const foreign = JSON.stringify({ ...envelope, ...wrongBinding });
        data.set(key, foreign);
        assert.throws(() => clearPlaylistSecrets(storage, binding), /Playlist owner unavailable/);
        assert.equal(data.get(key), foreign);
    }
});

test('pending selection, removal and history erasure recover the durable outcome', async () => {
    const { registry, storage } = await fixture();
    const reads = observeWrite(storage);
    reads.arm(Infinity);
    assert.deepEqual(await imported(registry), { ok: false, code: 'pending' });
    reads.recover();
    assert.ok(await registry.hydrate());
    const [{ id }] = registry.list();

    reads.arm(Infinity);
    assert.deepEqual(registry.select(id), { ok: false, code: 'pending' });
    reads.recover();
    assert.ok(await registry.hydrate());
    const source = registry.selected();
    assert.equal(source.id, id);

    source.record('a');
    const viewing = source.viewingActions;
    const reviewed = viewing.review('history', { scope: 'all' });
    reads.arm(Infinity);
    assert.deepEqual(viewing.remove(reviewed), { ok: false, error: 'pending' });
    reads.recover();
    assert.ok(await registry.hydrate());
    assert.deepEqual(registry.selected().history(), []);
    assert.equal(source.current(), false);

    reads.arm(Infinity);
    assert.deepEqual(registry.remove(registry.reviewRemoval(id)), { ok: false, code: 'pending' });
    reads.recover();
    assert.ok(await registry.hydrate());
    assert.equal(registry.selected().kind, 'xtream');
    assert.deepEqual(registry.list(), []);
});

test('pending refresh cannot restore a signed-out playlist', async () => {
    const { clearPlaylistSecrets } = await import('../src/integrations/settings/PlaylistStorage.js');
    const { registry, storage, binding, setActive, switched, reopen } = await fixture();
    const { id } = await imported(registry);
    registry.select(id);
    const reads = observeWrite(storage);
    reads.arm(Infinity);
    const outcome = await registry.refresh(id);
    reads.recover();
    setActive(null);
    assert.equal(clearPlaylistSecrets(storage, binding), true);
    assert.ok(!await registry.hydrate());
    assert.equal(outcome.code, 'pending');
    setActive({ ...binding, activationId: 'returning-0000000001' });
    const restarted = reopen();
    assert.ok(await restarted.hydrate());
    assert.equal(restarted.selected().kind, 'xtream');
    assert.equal(restarted.list()[0].reconnect, true);
    assert.equal(switched.some(event => event.reason === 'storage-recovered'), false);
});

test('refresh keeps viewing and Family identities while a channel changes to an equivalent address', async () => {
    const { parsePlaylist } = await import('../src/sources/PlaylistParser.js');
    const { createContentAccess } = await import('../src/services/ContentAccess.js');
    const { registry, setFetch, storage, binding } = await fixture();
    const catalog = path => parsePlaylist(new Response(
        '#EXTM3U\n#EXTINF:-1 tvg-id="one",One\n' + path + '\n#EXTINF:-1 tvg-id="two",Two\n/two'
    ).body, address, { crypto: webcrypto });
    const before = await catalog('/l%69ve');
    const after = await catalog('/live');
    setFetch(async () => before);
    const { id } = await imported(registry);
    registry.select(id);
    const channel = before.entries[0].id;
    const original = registry.selected();
    const access = createContentAccess({ binding, storage, crypto: webcrypto, current: () => true,
        protect: async value => 'fixture:' + value, unprotect: async value => value.slice(8) });
    assert.equal((await access.stageActivation('1234')).commit().ok, true);
    const target = { type: 'live', id: channel, sourceId: id };
    assert.equal((await access.forSource(id, original.current).setLock(target, true, '1234')).ok, true);
    original.toggleFavourite(channel);
    original.record(channel);
    setFetch(async () => after);
    assert.equal((await registry.refresh(id)).ok, true);
    const fresh = registry.selected();
    assert.equal(fresh.favourites()[0]?.contentId, channel);
    assert.equal(fresh.history()[0]?.contentId, channel);
    assert.equal(fresh.resolve(channel).url, 'https://list.invalid/live');
    const rule = access.forSource(id, fresh.current);
    assert.equal(rule.isLocked(target), true);
    assert.equal(fresh.resolve(channel, () => rule.allows(target)), null);
    assert.equal(before.entries[0].url, 'https://list.invalid/l%69ve');
});

test('pending write guidance is available in English and Arabic without source details', async () => {
    const { default: PlaylistControls } = await import('../src/pages/settings/PlaylistControls.js');
    for (const language of ['en', 'ar']) {
        const controls = new PlaylistControls({ language, t: () => 'generic' }, {});
        const { message } = controls.outcome({ ok: false, code: 'pending', url: address });
        assert.match(message, language === 'en' ? /check Sources or Privacy/ : /المصادر أو الخصوصية/);
        assert.doesNotMatch(message, /https:|secret|fixture/);
    }
});

async function appPlaylistVisibility(t) {
    const { register } = await import('node:module');
    register(new URL('./helpers/AppAssetsLoader.js', import.meta.url));
    const { App } = await import('../src/main.js');
    const { configureAccountScope } = await import('../src/services/AccountScope.js');
    const { default: auth } = await import('../src/api/XtreamAuth.js');
    const { default: SplashPage } = await import('../src/pages/splash/SplashPage.js');
    const { fixture: simulatedDom } = await import('./helpers/SettingsDom.js');
    let app;
    let session = {};
    const previousConnectionChanged = auth.onConnectionChanged;
    const dom = simulatedDom(t, { beforeCleanup() {
        app?._destroyCurrent();
        configureAccountScope(null);
        auth.onConnectionChanged = previousConnectionChanged;
    } });
    let pauseOpening;
    const sources = await fixture({
        changed: change => app?._onPlaylistChanged(change),
        beforeUnprotect: () => pauseOpening?.(),
    });
    function delayHydration() {
        let begin;
        let resume;
        const started = new Promise(resolve => { begin = resolve; });
        const released = new Promise(resolve => { resume = resolve; });
        pauseOpening = () => {
            pauseOpening = null;
            begin();
            return released;
        };
        return { started, resume };
    }
    const { registry, binding, storage, data } = sources;
    const { id } = await imported(registry);
    registry.select(id);
    const scope = {
        capture: () => session && binding,
        isCurrent: candidate => !!session && candidate === binding,
        dispose() {},
        storage, bridge: { reader: {
            getSnapshot: () => ({ ready: true, saved: {}, effective: {} }),
            subscribe: () => () => {},
        } }, playlists: registry,
    };
    t.mock.method(auth, 'isAuthenticated', () => !!session);
    t.mock.method(auth, 'getSession', () => session);
    t.mock.method(SplashPage.prototype, 'mount', async () => {});
    t.mock.method(SplashPage.prototype, 'run', async () => session);
    t.mock.method(SplashPage.prototype, 'dismiss', async () => {});

    async function start(source, initialPage) {
        scope.playlists = source;
        app = new App(scope);
        const home = t.mock.method(app, '_showHome', async () => {
            app._currentPage = { constructor: { PAGE_ID: 'home' }, destroy() {} };
        });
        const decoder = t.mock.method(app, '_showLiveTV', async () => {});
        t.mock.method(app, '_showStart', async () => { app._currentPage = initialPage; });
        t.mock.method(app, '_applyAppearance', () => {});
        t.mock.method(app, '_applyLocale', () => {});
        t.mock.method(app, '_startEpisodeChecks', () => {});
        await app.init();
        return { app, home, decoder };
    }

    const live = { constructor: { PAGE_ID: 'livetv' }, onBackground() {}, destroy: t.mock.fn(),
        getPlaylistRecovery: () => ({ id: 'a', sourceId: id, fullscreen: true }) };
    const first = await start(registry, live);
    const [visibility] = dom.listeners.get('visibilitychange');
    const visible = hidden => {
        dom.doc.hidden = hidden;
        return visibility();
    };
    const key = 'iptv_playlist_sources.' + binding.ownerId;
    return { ...first, dom, live, registry, visible, delayHydration, observe: observeWrite(storage),
        storedResume: () => JSON.parse(data.get(key)).recovery,
        restart: () => start(sources.reopen(), null),
        retire: () => { session = null; sources.setActive(null); auth.onConnectionChanged(); } };
}

test('foreground resolves the pending hide write before clearing the marker for document recreation', async t => {
    const { observe, visible, storedResume, restart } = await appPlaylistVisibility(t);
    observe.arm(2);
    await visible(true);
    assert.equal(storedResume().id, 'a');
    await visible(false);
    assert.equal(storedResume(), null);
    const { decoder } = await restart();
    assert.equal(decoder.mock.callCount(), 0);
});

test('foreground mounts authenticated Home when playlist read denial persists', async t => {
    const { observe, visible, registry, app, live, home, storedResume } = await appPlaylistVisibility(t);
    observe.arm(Infinity);
    await visible(true);
    assert.equal(live.destroy.mock.callCount(), 1);
    assert.equal(app._currentPage, null);
    await visible(false);
    assert.equal(home.mock.callCount(), 1);
    assert.equal(app._currentPage.constructor.PAGE_ID, 'home');
    assert.equal(registry.selected().kind, 'xtream');

    observe.recover();
    // The source can recover through Settings without another visibility event.
    assert.ok(await registry.recoverPending());
    assert.equal(registry.selected().kind, 'playlist');
    assert.equal(storedResume(), null);
});

test('an older foreground cannot clear a hide marker after a second hide or mount Home after logout', async t => {
    const { observe, visible, registry, home, storedResume, retire, delayHydration } = await appPlaylistVisibility(t);
    observe.arm(2);
    await visible(true);
    const firstOpening = delayHydration();
    const foreground = visible(false);
    await firstOpening.started;
    await visible(true);
    firstOpening.resume();
    await foreground;
    assert.equal(storedResume().id, 'a');
    assert.equal(registry.selected().kind, 'xtream');
    assert.equal(home.mock.callCount(), 0);

    const secondOpening = delayHydration();
    const returning = visible(false);
    await secondOpening.started;
    retire();
    secondOpening.resume();
    await returning;
    assert.equal(home.mock.callCount(), 0);
});

test('Settings Back restores Home Settings focus and discards the previous source tab and card on source changes', async t => {
    const { app, dom, home, registry, decoder } = await appPlaylistVisibility(t);
    const { default: auth } = await import('../src/api/XtreamAuth.js');
    const { default: HomePage } = await import('../src/pages/home/home.js');
    const { default: SettingsPage } = await import('../src/pages/settings/SettingsPage.js');
    const { element, doc, pop } = dom;
    home.mock.restore();
    t.mock.method(SettingsPage.prototype, 'mount', async () => {});
    t.mock.method(HomePage.prototype, 'mount', async function (container) {
        this._container = container;
        this._cacheDom();
        this._buildFocusGrid();
        this._setFocus(0, 0);
        const card = element('button');
        card.dataset.itemId = this._playlist ? 'playlist-favorite' : 'xtream-favorite';
        this._favouriteCards = [card];
    });

    await app._showHome(auth.getSession());
    const id = registry.selected().id;
    const afterBack = async () => {
        pop();
        await new Promise(resolve => setImmediate(resolve));
        const page = app._currentPage;
        assert.equal(page.constructor.PAGE_ID, 'home');
        assert.equal(doc.activeElement, page._els.btnSettings);
        assert.equal(page._els.cardLive.classList.contains('focused'), false);
        return page;
    };
    const openSettings = () => {
        const page = app._currentPage;
        page._switchTab(true);
        page._contentPositions[1] = { id: page._favouriteCards[0].dataset.itemId, col: 0 };
        page._openSettings();
        assert.equal(history.state.page, 'settings');
        return app._currentPage;
    };
    openSettings();
    assert.equal(registry.select(id).ok, true);
    const sameSource = await afterBack();
    assert.equal(sameSource._showFavourites, true);
    assert.deepEqual(sameSource._contentPositions[1], { id: 'playlist-favorite', col: 0 });

    for (const change of [
        () => registry.select(null),
        () => registry.select(id),
        () => registry.refresh(id),
        () => registry.remove(registry.reviewRemoval(id)),
    ]) {
        const settings = openSettings();
        assert.equal((await change()).ok, true);
        assert.equal(app._currentPage, settings);
        const returned = await afterBack();
        assert.equal(returned._showFavourites, false);
        assert.deepEqual(returned._contentPositions, [null, null]);
    }
    assert.equal(decoder.mock.callCount(), 0);
});
