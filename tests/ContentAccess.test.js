import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { createOwnerProtection } from '../src/integrations/settings/OwnerProtection.js';

const PIN = '4816';
const WRONG_PIN = '1001';
const owner = { ownerId: 'synthetic_owner_01', sourceId: 'synthetic_source_01' };
const series = { type: 'series', id: '1', categoryId: '4', sourceId: owner.sourceId };
const other = { ...series, id: '2' };
const group = { type: 'series', id: '4', category: true, sourceId: owner.sourceId };

async function fixture() {
    const { createContentAccess } = await import('../src/services/ContentAccess.js');
    const records = new Map();
    const storage = {
        getItem: key => records.get(key) ?? null,
        setItem: (key, value) => records.set(key, value),
        removeItem: key => records.delete(key),
    };
    let localKey;
    const keys = { get: async () => localKey, provision: async key => localKey ??= key };
    const protection = createOwnerProtection({ crypto: webcrypto, keys, hasAssociations: () => false });
    let time = 10_000;
    let active = true;
    function open(binding = owner) {
        const access = createContentAccess({
            binding, storage, ...protection, crypto: webcrypto, current: () => active, clock: () => time,
        });
        const acknowledge = stage => stage.ok ? { ...stage.commit(), recovery: stage.recovery } : stage;
        return {
            ...access,
            activate: async (...args) => acknowledge(await access.stageActivation(...args)),
            changePin: async (...args) => acknowledge(await access.stagePinChange(...args)),
        };
    }
    return { records, storage, open, advance: ms => { time += ms; }, retire: () => { active = false; } };
}

test('default is off and activation returns a separate recovery code exactly once', async () => {
    const { open, records } = await fixture();
    const family = open();
    assert.equal(family.status().enabled, false);
    assert.equal(family.allows(series), true);
    assert.equal((await family.activate('81')).code, 'invalid');
    const setup = await family.activate(PIN);
    assert.equal(setup.ok, true);
    assert.match(setup.recovery, /^[A-F0-9]{32}$/);
    assert.equal((await family.activate(PIN)).ok, false);
    assert.equal(family.status().enabled, true);
    const raw = JSON.parse(records.values().next().value);
    assert.equal(typeof raw.verifier, 'string');
    assert.equal(Object.values(raw).includes(PIN), false);
    assert.equal(Object.values(raw).includes(setup.recovery), false);
    assert.equal(Object.hasOwn(family.status(), 'recovery'), false);
});

test('PIN and recovery failures share durable throttling with an exact five-minute boundary', async () => {
    const { open, advance } = await fixture();
    const family = open();
    const { recovery } = await family.activate(PIN);
    await family.setLock(group, true, PIN);
    for (let count = 0; count < 4; count++) {
        assert.equal((await open().unlock(series, WRONG_PIN)).code, 'incorrect');
    }
    assert.equal((await open().unlock(series, WRONG_PIN)).code, 'blocked');
    assert.equal((await open().disable(recovery, 'recovery')).code, 'blocked');
    advance(299_999);
    assert.equal((await open().unlock(series, PIN)).code, 'blocked');
    advance(1);
    assert.equal((await open().unlock(series, PIN)).ok, true);
});

test('changing a PIN rotates the recovery credential and keeps manual locks', async () => {
    const { open } = await fixture();
    const family = open();
    const first = await family.activate(PIN);
    await family.setLock(series, true, PIN);
    assert.equal((await family.disable(WRONG_PIN)).code, 'incorrect');
    const replacement = await family.changePin(PIN, first.recovery, 'recovery');
    assert.equal(replacement.ok, true);
    assert.notEqual(replacement.recovery, first.recovery);
    assert.equal(family.isLocked(series), true);
    assert.equal((await family.disable(first.recovery, 'recovery')).code, 'incorrect');
    assert.equal((await family.disable(replacement.recovery, 'recovery')).ok, true);
    assert.equal(family.allows(series), true);
});

test('a category grant covers only the selected item and active playback survives the exact expiry', async () => {
    const { open, advance } = await fixture();
    const family = open();
    await family.activate(PIN);
    await family.setLock(group, true, PIN);
    assert.equal(family.allows(series), false);
    assert.equal((await family.unlock(group, PIN)).ok, false);
    assert.equal((await family.unlock(series, PIN)).ok, true);
    assert.equal(family.allows(other), false);
    assert.equal(open().allows(series), false);
    const playback = family.beginPlayback(series);
    advance(900_000);
    assert.equal(playback.allows(series), true);
    assert.equal(playback.allows(other), false);
    assert.equal(family.allows(series), false);
    playback.release();
    assert.equal(playback.allows(series), false);
    assert.equal(family.beginPlayback(series), null);
});

test('foreign sources, unverified group membership and stale owner work fail closed', async () => {
    const { open, retire } = await fixture();
    const family = open();
    await family.activate(PIN);
    await family.setLock(group, true, PIN);
    assert.equal(family.allows({ ...series, sourceId: 'synthetic_other_source' }), false);
    assert.equal(family.allows({ ...series, categoryId: undefined }), false);
    const otherOwner = open({ ownerId: 'synthetic_owner_02', sourceId: 'synthetic_other_source' });
    assert.equal(otherOwner.status().enabled, false);
    const stale = family.unlock(series, PIN);
    retire();
    assert.equal((await stale).ok, false);
    assert.equal(family.allows(series), false);
});

test('background revokes playback and grants while preserving durable locks', async () => {
    const { open } = await fixture();
    const family = open();
    await family.activate(PIN);
    await family.setLock(series, true, PIN);
    await family.unlock(series, PIN);
    const playback = family.beginPlayback(series);
    family.revoke();
    assert.equal(family.isLocked(series), true);
    assert.equal(family.allows(series), false);
    assert.equal(playback.allows(series), false);
});

test('Live tune and channel advance cannot load a family-blocked channel from cached metadata', async t => {
    const { default: LiveTVPage } = await import('../src/pages/livetv/LiveTVPage.js');
    const { default: LiveService } = await import('../src/api/LiveService.js');
    const { open } = await fixture();
    const access = open();
    await access.activate(PIN);
    await access.setLock({ ...group, type: 'live' }, true, PIN);
    const stream = { stream_id: 18, category_id: 4, name: 'Synthetic channel' };
    const provider = t.mock.method(LiveService, 'getPlaybackChannel', async () => ({ channel: stream }));
    const fast = new LiveTVPage(undefined, { getSnapshot: () => ({ effective: {} }) }, () => ({}),
        undefined, undefined, undefined, undefined, undefined, { access });
    fast._setOutputInfo = () => {};
    assert.equal(await fast._requestTune(stream), false);
    assert.equal(provider.mock.callCount(), 0);
});

test('a protected movie card omits artwork, title and metadata before image observation', async t => {
    const { default: MoviesPage } = await import('../src/pages/movies/MoviesPage.js');
    const { default: MediaCard } = await import('../src/components/MediaCard/MediaCard.js');
    const { open } = await fixture();
    const access = open();
    await access.activate(PIN);
    await access.setLock({ ...group, type: 'movie' }, true, PIN);
    const created = t.mock.method(MediaCard, 'create', () => ({
        el: { querySelector: () => null, addEventListener() {}, classList: { add() {} } },
    }));
    const page = new MoviesPage(undefined, undefined, { access });
    page._createCard({ stream_id: 18, category_id: 4, name: 'Synthetic title', cover: 'synthetic-artwork',
        rating: 9, year: 2020 }, 0);
    const [projection] = created.mock.calls[0].arguments;
    assert.equal(projection.name, 'Protected item');
    assert.equal(projection.cover, undefined);
    assert.equal(projection.rating, undefined);
    assert.equal(projection.year, undefined);
});

test('cancelled proof cannot leave a usable grant and wrong attempts remain durable', async () => {
    const { open } = await fixture();
    const access = open();
    await access.activate(PIN);
    await access.setLock(group, true, PIN);
    let active = true;
    const pending = access.unlock(series, PIN, () => active);
    active = false;
    assert.equal((await pending).ok, false);
    assert.equal(access.allows(series), false);
    let showingWrongEntry = true;
    const incorrect = open().unlock(series, WRONG_PIN, () => showingWrongEntry);
    showingWrongEntry = false;
    assert.equal((await incorrect).code, 'incorrect');
    for (let count = 0; count < 3; count++) {
        assert.equal((await open().unlock(series, WRONG_PIN)).code, 'incorrect');
    }
    assert.equal((await open().unlock(series, WRONG_PIN)).code, 'blocked');
});

test('an uninterrupted PlayerPage continues its verified series after expiry and stops advancing on revoke', async t => {
    const { default: PlayerPage } = await import('../src/pages/player/PlayerPage.js');
    const { open, advance } = await fixture();
    const access = open();
    await access.activate(PIN);
    await access.setLock(group, true, PIN);
    await access.unlock(series, PIN);
    const page = new PlayerPage({ family: { access, target: series } });
    page._episodes = [{ id: '21' }, { id: '22' }, { id: '23' }];
    page._historyEntry = { contentId: '21', contentType: 'episode' };
    page._season = '1';
    page._familyLease = access.beginPlayback(series);
    const play = t.mock.method(page, '_loadEpisode', episode => { page._historyEntry.contentId = episode.id; });
    advance(900_000);
    page._nextEpisode();
    assert.equal(play.mock.calls[0].arguments[0].id, '22');
    assert.equal(page.isRecoveryAllowed(), false);
    page._prevEpisode();
    assert.equal(play.mock.callCount(), 1);
    access.revoke();
    page._nextEpisode();
    assert.equal(play.mock.callCount(), 1);
});

test('Home strips protected favourites and recents before RecentCard handles artwork', async t => {
    const { default: HomePage } = await import('../src/pages/home/home.js');
    const { default: RecentCard } = await import('../src/components/RecentCard/RecentCard.js');
    const { open } = await fixture();
    const access = open();
    await access.activate(PIN);
    await access.setLock(series, true, PIN);
    const create = t.mock.method(RecentCard, 'create', () => ({}));
    const page = new HomePage({ family: { access } });
    page._createRecentCard({ id: 'series:1', type: 'series', name: 'Synthetic series', meta: 'S1 · E2',
        thumbnail: 'synthetic-artwork', progress: 17 });
    assert.deepEqual(create.mock.calls[0].arguments[0], { id: 'series:1', familyProtected: true });
});

test('the Arabic PIN dialog supports one pointer and remote action with masked entry and restores focus', async t => {
    const { fixture: domFixture } = await import('./helpers/SettingsDom.js');
    const { default: WebOSBackHandler } = await import('../src/utils/WebOSBackHandler.js');
    const { default: FamilyPrompt } = await import('../src/components/FamilyPrompt/FamilyPrompt.js');
    const { doc, app, element, key, pop, requests } = domFixture(t);
    doc.body = app;
    doc.documentElement.lang = 'ar';
    const focus = Object.assign(element('button'), { isConnected: true });
    app.append(focus);
    focus.focus();
    WebOSBackHandler.pushPageState('synthetic-family-view');
    const prompt = new FamilyPrompt(WebOSBackHandler);
    let proofs = 0;
    const result = prompt.open({ title: 'رمز PIN', verify: pin => {
        assert.equal(pin, PIN);
        proofs++;
        return { ok: true };
    } });
    const panel = app.children[1].children[0];
    const [, , output, , keypad, actions] = panel.children;
    assert.equal(output.textContent, '○○○○');
    keypad.children[3].click();
    for (const digit of PIN.slice(1)) key(digit);
    assert.equal(output.textContent, '●●●●');
    assert.equal(doc.activeElement, actions.children[0]);
    key('ArrowLeft');
    key('Enter');
    key('Enter', { repeat: true });
    await Promise.resolve();
    assert.equal(proofs, 1);
    assert.equal(requests(), 1);
    pop();
    assert.equal((await result).ok, true);
    assert.equal(output.textContent, '');
    assert.equal(doc.activeElement, focus);
});

test('only verified owner expiry removes its family record and protected U06 stops before retirement', async t => {
    const { ACCOUNT_DIRECTORY, createDataActions, familyStorageKey } = await import('../src/integrations/settings/DataActions.js');
    const { configureAccountScope } = await import('../src/services/AccountScope.js');
    const { default: XtreamAuth } = await import('../src/api/XtreamAuth.js');
    const { open, storage } = await fixture();
    const access = open();
    await access.activate(PIN);
    const later = { ownerId: 'synthetic_owner_02', sourceId: 'synthetic_source_02' };
    await open(later).activate(PIN);
    const identity = { ...owner, styleId: 'synthetic_style_01' };
    const otherIdentity = { ...later, styleId: 'synthetic_style_02' };
    storage.setItem(ACCOUNT_DIRECTORY, JSON.stringify({
        version: 1, owners: [{ identity }, { identity: otherIdentity }],
    }));
    t.mock.method(XtreamAuth, 'isAuthenticated', () => true);
    configureAccountScope({
        family: access,
        retention: { beginErase: () => assert.fail('Protected erasure must not begin') },
        dispose() {},
    });
    t.after(() => configureAccountScope(null));
    assert.deepEqual(XtreamAuth.eraseLocal(), { ok: false, code: 'family-protected' });
    const actions = createDataActions({ storage, removeCredentials: () => true });
    assert.equal(actions.purge({ ...identity, sourceId: later.sourceId, state: 'deleting' }), false);
    assert.notEqual(storage.getItem(familyStorageKey(owner.ownerId)), null);
    assert.equal(actions.purge({ ...identity, state: 'deleting' }), true);
    assert.equal(storage.getItem(familyStorageKey(owner.ownerId)), null);
    assert.notEqual(storage.getItem(familyStorageKey(later.ownerId)), null);
});

test('a guide for a granted channel clears title and programs as soon as the grant expires', async t => {
    const { fixture: domFixture } = await import('./helpers/SettingsDom.js');
    const { default: LiveGuide } = await import('../src/pages/livetv/LiveGuide.js');
    const { default: WebOSBackHandler } = await import('../src/utils/WebOSBackHandler.js');
    const { open, advance } = await fixture();
    const access = open();
    const channel = { ...series, type: 'live', stream_id: '1', name: 'Synthetic guide channel' };
    await access.activate(PIN);
    await access.setLock(channel, true, PIN);
    await access.unlock(channel, PIN);
    const { app, element, pop, requests } = domFixture(t);
    const summary = element();
    const actions = element();
    const dialog = element();
    const guide = new LiveGuide({
        root: app, summary, actions, open: element('button'), refresh: element('button'), dialog,
        values: { 'guide.mode': 'channel' }, current: () => true, allowChannel: item => access.allows(item),
        restoreFocus() {},
    });
    t.mock.method(guide, '_loadFull', () => {});
    t.after(() => guide.destroy());
    WebOSBackHandler.pushPageState('livetv');
    guide.select(channel);
    guide.show();
    assert.equal(dialog.querySelector('#guide-channel').textContent, channel.name);
    dialog.querySelector('#guide-programs').textContent = 'Synthetic program';
    advance(900_000);
    guide.recheck();
    assert.equal(dialog.querySelector('#guide-channel').textContent, '');
    assert.equal(dialog.querySelector('#guide-programs').textContent, '');
    assert.equal(guide.channel, null);
    assert.doesNotMatch(guide.open.getAttribute('aria-label'), /Synthetic guide channel/);
    assert.doesNotMatch(guide.refresh.getAttribute('aria-label'), /Synthetic guide channel/);
    assert.equal(requests(), 1);
    pop();
    assert.equal(guide.layer, null);
});

test('changing the PIN with the current PIN immediately offers the new one-time recovery code', async t => {
    const { fixture: domFixture } = await import('./helpers/SettingsDom.js');
    const { default: FamilyControls } = await import('../src/pages/settings/FamilyControls.js');
    const { open } = await fixture();
    const { app, element } = domFixture(t);
    const access = open();
    const first = await access.activate(PIN);
    const button = element('button');
    const shows = [];
    const replacement = '6715';
    const controls = new FamilyControls({
        root: app, rowButtons: [button], rowIndex: 0,
        libraryControls: { invalidateCategories() {} }, _focus() {}, refresh() {},
    }, {
        access,
        prompt: { async open(options) {
            shows.push(options);
            if (shows.length === 1) return replacement;
            if (shows.length === 2) return options.verify(replacement, () => true);
            if (shows.length === 3) return options.verify(PIN, () => true);
        } },
    });
    await controls.configure(button, true);
    assert.equal(shows.length, 4);
    assert.match(shows[3].display, /^(?:[A-F0-9]{4} ){7}[A-F0-9]{4}$/);
    assert.notEqual(shows[3].display.replaceAll(' ', ''), first.recovery);
});

test('the App Details route denies stale family entries and mounts only after proof for that item', async t => {
    const { register } = await import('node:module');
    register(new URL('./helpers/AppAssetsLoader.js', import.meta.url));
    const { App } = await import('../src/main.js');
    const { fixture: domFixture } = await import('./helpers/SettingsDom.js');
    const { configureAccountScope } = await import('../src/services/AccountScope.js');
    const { default: XtreamAuth } = await import('../src/api/XtreamAuth.js');
    const { default: MediaDetailsPage } = await import('../src/pages/details/MediaDetailsPage.js');
    const { default: VodService } = await import('../src/api/VodService.js');
    const { default: WebOSBackHandler } = await import('../src/utils/WebOSBackHandler.js');
    const { open, advance } = await fixture();
    const { app, requests } = domFixture(t);
    const access = open();
    const movie = { stream_id: '27', category_id: '4', name: 'Synthetic permitted projection' };
    await access.activate(PIN);
    await access.setLock({ ...group, type: 'movie' }, true, PIN);
    const scope = { family: access, capture: () => owner, isCurrent: () => true, dispose() {} };
    configureAccountScope(scope);
    t.after(() => configureAccountScope(null));
    t.mock.method(XtreamAuth, 'captureSessionGuard', () => () => true);
    t.mock.method(VodService, 'getCategories', async () => [{ category_id: '4' }]);
    t.mock.method(VodService, 'getStreams', async () => [movie]);
    const mount = t.mock.method(MediaDetailsPage.prototype, 'mount', async () => {});
    const nav = new App();
    nav._container = app;
    nav._currentPage = {};
    const prompt = nav._familyPrompt = { open: t.mock.fn(async () => undefined), cancel() {} };
    WebOSBackHandler.pushPageState('movies');
    const route = { type: 'movie', item: { ...movie, name: 'Old synthetic title' } };
    await nav._showDetails(route);
    assert.equal(prompt.open.mock.callCount(), 1);
    assert.equal(mount.mock.callCount(), 0);
    prompt.open.mock.mockImplementation(async options => options.verify(PIN, () => true));
    await nav._showDetails(route);
    assert.equal(mount.mock.callCount(), 1);
    assert.equal(mount.mock.calls[0].arguments[1].item.name, movie.name);
    const stored = WebOSBackHandler.resolveState(history.state).itemInfo;
    assert.deepEqual(stored.item, { id: movie.stream_id });
    advance(900_000);
    await nav._showDetails(stored, true);
    assert.equal(mount.mock.callCount(), 1);
    assert.equal(prompt.open.mock.callCount(), 2);
    assert.equal(requests(), 1);
});

test('activation and replacement leave the existing protection usable until code acknowledgment', async () => {
    const { open } = await fixture();
    const access = open();
    const aborted = await access.stageActivation(PIN);
    assert.equal(access.status().enabled, false);
    access.revoke();
    assert.equal(aborted.commit().ok, false);
    const pending = await access.stageActivation(PIN);
    assert.match(pending.recovery, /^[A-F0-9]{32}$/);
    assert.equal(pending.commit().ok, true);
    assert.equal(pending.commit().ok, false);
    const replacement = await access.stagePinChange('5924', PIN);
    assert.equal(replacement.ok, true);
    assert.equal(replacement.commit(() => false).ok, false);
    const proof = await access.stagePinChange('6751', PIN);
    assert.equal(proof.ok, true);
    assert.equal(proof.commit().ok, true);
});

test('fresh protected Live reconnect and alternate deny a channel moved into a locked category before URL creation', async t => {
    const { default: LiveService } = await import('../src/api/LiveService.js');
    const { open } = await fixture();
    const access = open();
    await access.activate(PIN);
    await access.setLock({ ...group, type: 'live' }, true, PIN);
    const get = t.mock.method(LiveService, 'getRecoveryChannel', async () => ({
        channel: { stream_id: 18, category_id: 4, container_extension: 'm3u8' },
    }));
    const url = t.mock.method(LiveService, 'getStreamUrl', () => assert.fail('Blocked membership must not construct a URL'));
    const opts = {
        session: { userInfo: { allowedOutputFormats: ['hls', 'ts'] } }, current: () => true,
        allowChannel: channel => access.allows({ type: 'live', sourceId: access.sourceId,
            id: String(channel.stream_id), categoryId: String(channel.category_id) }),
        output: 'auto', alternate: true, tsVerified: true,
    };
    assert.equal((await LiveService.checkReopen(18, opts)).reason, 'channel-unavailable');
    assert.equal((await LiveService.resolveAlternate(18, opts, 'hls')).reason, 'channel-unavailable');
    assert.equal(get.mock.callCount(), 2);
    assert.equal(url.mock.callCount(), 0);
});

test('fresh episode membership rejects stale, ambiguous and foreign-season episode IDs', async t => {
    const { default: SeriesService } = await import('../src/api/SeriesService.js');
    const { default: client } = await import('../src/api/XtreamClient.js');
    let listings = { '2': [{ id: '18', season: 2 }] };
    t.mock.method(client, 'execute', async () => ({ episodes: listings }));
    const input = { seriesId: '4', season: '1', contentId: '18' };
    const options = { current: () => true };
    assert.equal(await SeriesService.getPlaybackEpisode(input, options), null);
    listings = { '1': [{ id: '18', season: 1 }], '2': [{ id: '18', season: 2 }] };
    assert.equal(await SeriesService.getPlaybackEpisode(input, options), null);
    listings = { '1': [{ id: '18', season: 1, series_id: '4', container_extension: 'mp4' }] };
    const admitted = await SeriesService.getPlaybackEpisode(input, options);
    assert.equal(admitted.episode.id, '18');
    assert.equal(admitted.extension, 'mp4');
});

test('a refreshed Home projection drops the previously verified provider group on failure', async t => {
    const { default: HomePage } = await import('../src/pages/home/home.js');
    const { default: RecentCard } = await import('../src/components/RecentCard/RecentCard.js');
    const { default: VodService } = await import('../src/api/VodService.js');
    const { open } = await fixture();
    const access = open();
    await access.activate(PIN);
    await access.setLock({ ...group, type: 'movie' }, true, PIN);
    const page = new HomePage({ family: { access } });
    page._familyCategories.set('movie', new Map([['27', { target: {
        type: 'movie', id: '27', categoryId: '8', sourceId: access.sourceId,
    } }]]));
    t.mock.method(VodService, 'getCategories', async fresh => {
        assert.equal(fresh, true);
        throw new Error('Synthetic catalogue unavailable');
    });
    t.mock.method(VodService, 'getStreams', async () => []);
    const create = t.mock.method(RecentCard, 'create', () => ({}));
    page._checkFamilyCategories();
    page._createRecentCard({ id: 'movie:27', type: 'movie', name: 'Synthetic old title' });
    assert.equal(page._familyCategories.has('movie'), false);
    assert.deepEqual(create.mock.calls[0].arguments[0], { id: 'movie:27', familyProtected: true });
});

test('a protected PlayerPage writes history and final progress only with the captured H01 permission', async t => {
    const { default: PlayerPage } = await import('../src/pages/player/PlayerPage.js');
    const { default: history } = await import('../src/services/WatchHistoryService.js');
    const { default: progress } = await import('../src/services/PlaybackProgressService.js');
    const { open } = await fixture();
    const access = open();
    await access.activate(PIN);
    await access.setLock(series, true, PIN);
    await access.unlock(series, PIN);
    const page = new PlayerPage({ family: { access, target: series } });
    const add = t.mock.method(history, 'add', () => true);
    const save = t.mock.method(progress, 'saveImmediate', () => true);
    t.mock.method(page._player, 'getCurrentTime', () => 18);
    t.mock.method(page._player, 'getDuration', () => 180);
    const info = { contentType: 'episode', contentId: '21', seriesId: '1', season: '1' };
    page._recordHistory(info, () => false);
    page._progressCurrent = () => false;
    page._stopProgressTracking();
    assert.equal(add.mock.callCount(), 0);
    assert.equal(save.mock.callCount(), 0);
    page._recordHistory(info, () => true);
    page._progressCurrent = () => true;
    page._stopProgressTracking();
    assert.equal(add.mock.callCount(), 1);
    assert.deepEqual(save.mock.calls[0].arguments, ['episode:1:1:21', 18, 180]);
    assert.equal(page.isRecoveryAllowed(), false);
});

test('Details exposes Lock via remote and Remove lock via pointer using proof for that item', async t => {
    const { default: MediaDetailsPage } = await import('../src/pages/details/MediaDetailsPage.js');
    const { fixture: domFixture } = await import('./helpers/SettingsDom.js');
    const { open } = await fixture();
    const access = open();
    await access.activate(PIN);
    const { element } = domFixture(t);
    const page = new MediaDetailsPage(undefined, {
        access, target: series, prompt: { open: options => options.verify(PIN, () => true) },
    });
    page._el.actions = element();
    t.mock.method(page, '_hideProtected', () => {});
    t.mock.method(page, '_setFocus', () => {});
    const original = page._toggleFamilyLock.bind(page);
    let pending;
    t.mock.method(page, '_toggleFamilyLock', () => pending = original());
    page._renderFamilyLock();
    page._region = 'actions';
    page._actionIdx = 0;
    page._navOk();
    await pending;
    assert.equal(access.hasLock(series), true);
    await access.unlock(series, PIN);
    page._renderFamilyLock();
    assert.equal(page._familyLockBtn.textContent, 'Remove lock');
    page._onActionClick({ target: { closest: () => page._familyLockBtn } });
    await pending;
    assert.equal(access.hasLock(series), false);
});

test('parent proof names the selected lock-management entries without opening their cards or playback', async () => {
    const { open, advance } = await fixture();
    const access = open();
    await access.activate(PIN);
    await access.setLock(series, true, PIN);
    const parent = await access.authorizeManagement(PIN);
    assert.equal(parent.current(), true);
    assert.equal(access.allows(series), false);
    assert.equal(access.beginPlayback(series), null);
    advance(120_000);
    assert.equal(parent.current(), false);
});

test('VOD retry and same-document foreground deny current provider membership without exposing the former player', async t => {
    const { default: PlayerPage } = await import('../src/pages/player/PlayerPage.js');
    const { default: VodService } = await import('../src/api/VodService.js');
    const { fixture: domFixture } = await import('./helpers/SettingsDom.js');
    const { doc } = domFixture(t);
    const { open } = await fixture();
    const access = open();
    const movie = { type: 'movie', id: '27', categoryId: '8', sourceId: access.sourceId };
    await access.activate(PIN);
    await access.setLock({ ...group, type: 'movie' }, true, PIN);
    t.mock.method(VodService, 'getCategories', async () => [{ category_id: '8' }, { category_id: '4' }]);
    const sources = t.mock.method(VodService, 'getStreams', async () => [{ stream_id: '27', category_id: '8' }]);
    const page = new PlayerPage({ family: { access, target: movie } });
    const load = t.mock.method(page._player, 'load', () => {});
    const visible = t.mock.method(page._player, '_setVisible', () => {});
    const stopped = t.mock.method(page._player, 'stop', () => {});
    page._player.isActive = () => true;
    t.mock.method(page._player, 'pause', () => true);
    page._preparePlayback({ contentId: '27', contentType: 'movie', url: 'https://synthetic.invalid/sample.mp4' }, false);
    const source = load.mock.calls[0].arguments[0];
    assert.equal((await source.authorizeReopen(() => true)).allowed, true);
    sources.mock.mockImplementation(async () => [{ stream_id: '27', category_id: '4' }]);
    assert.equal((await source.authorizeReopen(() => true)).reason, 'family-protected');
    doc.hidden = true;
    page.onBackground();
    assert.equal(visible.mock.calls.at(-1).arguments[0], false);
    doc.hidden = false;
    await page.onForeground();
    assert.equal(stopped.mock.callCount(), 1);
    assert.equal(visible.mock.calls.filter(call => call.arguments[0]).length, 0);
});

test('an empty-playing catalogue restore leaves the active Live recovery reference attached', async t => {
    const { default: LiveTVPage } = await import('../src/pages/livetv/LiveTVPage.js');
    const page = new LiveTVPage(undefined, {}, () => ({}));
    page._el = { catSearch: {}, chSearch: {}, catList: {} };
    page._catEls = page._visCatEls = [];
    page._viewStreams = [];
    page._playingId = 80;
    const reference = page._recoveryReference = { ownerId: owner.ownerId, sourceId: owner.sourceId, mediaId: '80' };
    page._restoreState = { playingId: null };
    t.mock.method(page, '_filterCats', () => {});
    t.mock.method(page, '_filterCh', () => {});
    t.mock.method(page, '_focusTo', () => {});
    page._applyRestoredState();
    assert.equal(page.getRecoveryReference(), reference);
});

test('hide and return leave the current episode and progress active while old next verification is pending', async t => {
    const { default: PlayerPage } = await import('../src/pages/player/PlayerPage.js');
    const { default: SeriesService } = await import('../src/api/SeriesService.js');
    const { fixture: domFixture } = await import('./helpers/SettingsDom.js');
    const { open } = await fixture();
    const { doc } = domFixture(t);
    const access = open();
    await access.activate(PIN);
    const page = new PlayerPage({ family: { access, target: series } });
    page._seriesId = '1';
    page._season = '1';
    page._episodes = [{ id: '21' }, { id: '22' }];
    page._historyEntry = { contentId: '21', contentType: 'episode' };
    const progress = t.mock.method(page, '_stopProgressTracking', () => {});
    let resolve;
    const read = t.mock.method(SeriesService, 'getEpisodeAccess', () => new Promise(done => { resolve = done; }));
    const url = t.mock.method(SeriesService, 'getEpisodeUrl', () => assert.fail('Stale next episode constructed a source'));
    const next = page._nextEpisode();
    assert.equal(page._episodeIdx, 0);
    assert.equal(progress.mock.callCount(), 0);
    doc.hidden = true;
    page.onBackground();
    assert.equal(read.mock.calls[0].arguments[0].signal.aborted, true);
    doc.hidden = false;
    resolve(new Map([['1', { series_id: '1', category_id: '4' }]]));
    await next;
    assert.equal(page._episodeIdx, 0);
    assert.equal(page._historyEntry.contentId, '21');
    assert.equal(url.mock.callCount(), 0);
});

for (const exit of ['native History Back', 'direct teardown']) {
    test(exit + ' aborts pending next without committing the replacement episode', async t => {
        const { register } = await import('node:module');
        register(new URL('./helpers/AppAssetsLoader.js', import.meta.url));
        const { App } = await import('../src/main.js');
        const { default: PlayerPage } = await import('../src/pages/player/PlayerPage.js');
        const { default: SeriesService } = await import('../src/api/SeriesService.js');
        const { default: auth } = await import('../src/api/XtreamAuth.js');
        const { default: navigation } = await import('../src/utils/WebOSBackHandler.js');
        const { fixture: domFixture } = await import('./helpers/SettingsDom.js');
        const { app, pop } = domFixture(t);
        const { open } = await fixture();
        const access = open();
        await access.activate(PIN);
        const page = new PlayerPage({ navigation, family: { access, target: series } });
        page._seriesId = '1';
        page._season = '1';
        const episodes = page._episodes = [{ id: '21' }, { id: '22' }];
        const playing = page._historyEntry = { contentId: '21', contentType: 'episode' };
        let resolve;
        const read = t.mock.method(SeriesService, 'getEpisodeAccess', () => new Promise(done => { resolve = done; }));
        const verify = t.mock.method(SeriesService, 'getPlaybackEpisode', async () => ({
            episodes, episode: episodes[1], index: 1, extension: 'mp4',
        }));
        const url = t.mock.method(SeriesService, 'getEpisodeUrl', () => 'https://synthetic.invalid/next.mp4');
        const load = t.mock.method(page, '_preparePlayback', () => {});
        const progress = t.mock.method(page, '_stopProgressTracking', () => {});
        t.mock.method(page, '_startProgressTracking', () => {});

        const next = page._nextEpisode();
        if (exit === 'native History Back') {
            t.mock.method(auth, 'isAuthenticated', () => true);
            const router = new App();
            router._container = app;
            router._currentPage = page;
            const restore = t.mock.method(router, '_showDetails', () => new Promise(() => {}));
            router._bindGlobalEvents();
            const details = { notificationSeriesId: '1', type: 'series' };
            navigation.pushPageState('details', { itemInfo: details });
            navigation.pushPageState('player');
            const close = t.mock.fn();
            navigation.pushLayer(close);
            pop();
            assert.equal(close.mock.callCount(), 1);
            assert.equal(restore.mock.callCount(), 0);
            assert.equal(read.mock.calls[0].arguments[0].signal.aborted, false);
            pop();
            assert.deepEqual(restore.mock.calls[0].arguments, [details, true]);
            assert.equal(router._currentPage, page);
            assert.equal(page.isAccountCurrent(), true);
        } else {
            page.destroy();
        }
        const aborted = read.mock.calls[0].arguments[0].signal.aborted;
        resolve(new Map([['1', { series_id: '1', category_id: '4' }]]));
        await next;
        assert.equal(page._episodeIdx, 0);
        assert.equal(page._historyEntry, playing);
        assert.equal(verify.mock.callCount(), 0);
        assert.equal(progress.mock.callCount(), exit === 'direct teardown' ? 1 : 0);
        assert.equal(url.mock.callCount(), 0);
        assert.equal(load.mock.callCount(), 0);
        assert.equal(aborted, true);
    });
}

test('repeated next waits on one fresh provider read and commits the verified replacement once', async t => {
    const { default: PlayerPage } = await import('../src/pages/player/PlayerPage.js');
    const { default: SeriesService } = await import('../src/api/SeriesService.js');
    const { open } = await fixture();
    const access = open();
    await access.activate(PIN);
    const page = new PlayerPage({ family: { access, target: series } });
    page._seriesId = '1';
    page._season = '1';
    page._episodes = [{ id: '21' }, { id: '22' }];
    page._historyEntry = { contentId: '21', contentType: 'episode' };
    const progress = t.mock.method(page, '_stopProgressTracking', () => {});
    const requests = [];
    t.mock.method(SeriesService, 'getEpisodeAccess', options => new Promise(resolve => requests.push({ options, resolve })));
    const verify = t.mock.method(SeriesService, 'getPlaybackEpisode', async () => {
        const episodes = [{ id: '21' }, { id: '22', title: 'Fresh episode' }];
        return { episodes, episode: episodes[1], index: 1, extension: 'mkv' };
    });
    const url = t.mock.method(SeriesService, 'getEpisodeUrl', () => 'https://synthetic.invalid/fresh.mkv');
    const load = t.mock.method(page, '_preparePlayback', () => {});
    t.mock.method(page, '_startProgressTracking', () => {});

    const first = page._nextEpisode();
    const repeat = page._nextEpisode();
    assert.equal(requests.length, 1);
    assert.equal(page._episodeIdx, 0);
    assert.equal(progress.mock.callCount(), 0);
    assert.equal(verify.mock.callCount(), 0);
    assert.equal(url.mock.callCount(), 0);
    requests[0].resolve(new Map([['1', { series_id: '1', category_id: '4' }]]));
    await Promise.all([first, repeat]);
    assert.equal(verify.mock.callCount(), 1);
    assert.equal(verify.mock.calls[0].arguments[0].contentId, '22');
    assert.equal(page._episodeIdx, 1);
    assert.equal(progress.mock.callCount(), 1);
    assert.deepEqual(url.mock.calls[0].arguments, ['22', 'mkv']);
    assert.equal(load.mock.callCount(), 1);
    assert.equal(load.mock.calls[0].arguments[0].episodeTitle, 'Fresh episode');
});

for (const familyEnabled of [false, true]) {
    test('verified series Details, Play, Next and Back use one full catalogue with family ' +
        (familyEnabled ? 'enabled' : 'disabled'), async t => {
        const { register } = await import('node:module');
        register(new URL('./helpers/AppAssetsLoader.js', import.meta.url));
        const { App } = await import('../src/main.js');
        const { configureAccountScope } = await import('../src/services/AccountScope.js');
        const { default: PlayerPage } = await import('../src/pages/player/PlayerPage.js');
        const { default: MediaDetailsPage } = await import('../src/pages/details/MediaDetailsPage.js');
        const { default: HomePage } = await import('../src/pages/home/home.js');
        const { default: auth } = await import('../src/api/XtreamAuth.js');
        const { default: client } = await import('../src/api/XtreamClient.js');
        const { default: SeriesService } = await import('../src/api/SeriesService.js');
        const { default: navigation } = await import('../src/utils/WebOSBackHandler.js');
        const { default: notifications } = await import('../src/services/EpisodeNotificationsService.js');
        const { fixture: domFixture } = await import('./helpers/SettingsDom.js');
        const { createSettingsBridge } = await import('../src/integrations/settings/SettingsBridge.js');
        const { screenStyleCapability } = await import('../src/integrations/settings/AppearanceAdapter.js');
        const { SCREEN_STYLE_IDS } = await import('../src/settings/index.js');
        const { app, element, pop } = domFixture(t);
        const { open, storage } = await fixture();
        const bridge = createSettingsBridge({
            session: { ...owner, styleId: 'appearance', generation: 1 }, isCurrent: () => true,
            storage, capabilities: screenStyleCapability,
        });
        await bridge.initialize();
        const saveLayout = async (id, value) => assert.ok((await bridge.writer.commit({
            scope: 'appearance', expectedRevision: bridge.reader.getSnapshot().revisions.appearance,
            values: { [id]: value },
        })).ok);
        await saveLayout(SCREEN_STYLE_IDS.seriesDetails, 'quick-browse');
        await saveLayout(SCREEN_STYLE_IDS.movieDetails, 'cinematic');
        const access = open();
        if (familyEnabled) {
            await access.activate(PIN);
            await access.setLock({ ...series, id: '7' }, true, PIN);
        }
        configureAccountScope({ capture: () => owner, isCurrent: () => true, family: access, bridge, dispose: bridge.dispose });
        t.after(() => configureAccountScope(null));
        const session = {};
        t.mock.method(auth, 'getSession', () => session);
        t.mock.method(auth, 'isAuthenticated', () => true);
        t.mock.method(notifications, 'isEnabled', () => true);
        t.mock.method(notifications, 'isSubscribed', () => true);
        t.mock.method(notifications, 'getNewEpisodes', () => [{ seriesId: '1', episodeId: '22', season: '1' }]);
        const episodes = [{ id: '21' }, { id: '22', container_extension: 'mkv' }];
        let categoryLocked = false;
        let catalogued = true;
        const requests = t.mock.method(client, 'execute', async endpoint => {
            await Promise.resolve();
            switch (endpoint.action) {
                case 'get_series_categories': return [{ category_id: '4', locked: categoryLocked }];
                case 'get_series': return catalogued ? [{ series_id: '1', category_id: '4' }] : [];
                case 'get_series_info': return { info: { series_id: '1' }, episodes: { 1: episodes } };
                default: assert.fail(endpoint.action);
            }
        });
        const detailsMount = t.mock.method(MediaDetailsPage.prototype, 'mount', async () => {});
        t.mock.method(PlayerPage.prototype, 'mount', async function (_container, info) {
            this._historyEntry = info;
            this._episodes = info.episodes;
            this._episodeIdx = info.episodeIdx;
            this._seriesId = info.seriesId;
            this._season = info.season;
            t.mock.method(this, '_stopProgressTracking', () => {});
            t.mock.method(this, '_startProgressTracking', () => {});
            t.mock.method(this, '_preparePlayback', next => { this._historyEntry = next; });
        });
        const home = new HomePage();
        home._container = app;
        home._els = { newEpisodesSection: element(), newEpisodesList: element() };
        home._buildFocusGrid();
        const router = new App();
        router._container = app;
        router._currentPage = home;
        router._bindGlobalEvents();
        navigation.pushPageState('home');
        await home._renderNewEpisodes();
        await router._showDetails({ notificationSeriesId: '1', type: 'movie' });
        assert.ok(router._currentPage instanceof MediaDetailsPage);
        assert.equal(detailsMount.mock.calls.at(-1).arguments[1].type, 'series');
        assert.equal(router._currentPage._appStyle, 'quick-browse');
        assert.ok(bridge.reader.getSnapshot().pending.includes(SCREEN_STYLE_IDS.movieDetails));
        await router._showPlayer({
            title: 'Synthetic', contentType: 'episode', contentId: '21', seriesId: '1', season: '1',
            episodes, episodeIdx: 0,
        });
        const player = router._currentPage;
        assert.ok(player instanceof PlayerPage);
        await player._nextEpisode();
        assert.equal(player._historyEntry.contentId, '22');
        assert.match(player._historyEntry.url, /\.mkv$/);
        await player._prevEpisode();
        assert.equal(player._historyEntry.contentId, '21');

        const restore = t.mock.method(router, '_showDetails');
        await saveLayout(SCREEN_STYLE_IDS.seriesDetails, 'cinematic');
        pop();
        await restore.mock.calls[0].result;
        assert.ok(router._currentPage instanceof MediaDetailsPage);
        assert.equal(router._currentPage._appStyle, 'cinematic');
        assert.equal(detailsMount.mock.calls.at(-1).arguments[1].detailsFocus.episodeId, '21');
        assert.ok(bridge.reader.getSnapshot().pending.includes(SCREEN_STYLE_IDS.movieDetails));
        assert.deepEqual(requests.mock.calls.map(call => call.arguments[0].action), [
            'get_series_categories', 'get_series', 'get_series_categories',
            'get_series_categories', 'get_series_info', 'get_series_categories', 'get_series_info',
            'get_series_categories', 'get_series_info', 'get_series_categories',
        ]);
        categoryLocked = true;
        await router._showPlayer({
            title: 'Synthetic', contentType: 'episode', contentId: '21', seriesId: '1', season: '1',
        });
        assert.ok(router._currentPage instanceof MediaDetailsPage);
        assert.equal(requests.mock.calls.at(-1).arguments[0].action, 'get_series_categories');

        categoryLocked = false;
        await router._showDetails({ notificationSeriesId: '1', type: 'series' });
        catalogued = false;
        await SeriesService.getEpisodeAccess({ seriesIds: ['1'], current: () => true });
        const before = requests.mock.callCount();
        await router._showPlayer({
            title: 'Synthetic', contentType: 'episode', contentId: '21', seriesId: '1', season: '1',
        });
        assert.ok(router._currentPage instanceof MediaDetailsPage);
        assert.deepEqual(requests.mock.calls.slice(before).map(call => call.arguments[0].action), [
            'get_series_categories', 'get_series',
        ]);
    });
}

test('movie Details verifies the provider row first and Play rechecks its category without the full list', async t => {
    const { register } = await import('node:module');
    register(new URL('./helpers/AppAssetsLoader.js', import.meta.url));
    const { App } = await import('../src/main.js');
    const { configureAccountScope } = await import('../src/services/AccountScope.js');
    const { default: MediaDetailsPage } = await import('../src/pages/details/MediaDetailsPage.js');
    const { default: PlayerPage } = await import('../src/pages/player/PlayerPage.js');
    const { default: VodService } = await import('../src/api/VodService.js');
    const { default: auth } = await import('../src/api/XtreamAuth.js');
    const { default: client } = await import('../src/api/XtreamClient.js');
    const { fixture: domFixture } = await import('./helpers/SettingsDom.js');
    const { app } = domFixture(t);
    const { open } = await fixture();
    const access = open();
    await access.activate(PIN);
    configureAccountScope({ capture: () => owner, isCurrent: () => true, family: access, dispose() {} });
    t.after(() => { configureAccountScope(null); VodService.clearCache(); });
    const session = {};
    t.mock.method(auth, 'getSession', () => session);
    t.mock.method(auth, 'isAuthenticated', () => true);
    const requests = t.mock.method(client, 'execute', async endpoint => {
        if (endpoint.action === 'get_vod_categories') return [{ category_id: '4' }];
        assert.equal(endpoint.action, 'get_vod_streams');
        return [{ stream_id: '27', category_id: '4', name: 'Verified movie' }];
    });
    const details = t.mock.method(MediaDetailsPage.prototype, 'mount', async () => {});
    t.mock.method(PlayerPage.prototype, 'mount', async () => {});
    const router = new App();
    router._container = app;
    await router._showDetails({ type: 'movie', item: { stream_id: '27', category_id: '8', name: 'Unverified' } });
    assert.equal(details.mock.calls[0].arguments[1].item.name, 'Verified movie');
    assert.equal(details.mock.calls[0].arguments[1].item.category_id, '4');
    const play = { contentType: 'movie', contentId: '27', url: VodService.getStreamUrl('27', 'mp4') };
    await router._showPlayer(play);
    assert.ok(router._currentPage instanceof PlayerPage);
    assert.deepEqual(requests.mock.calls.map(call => call.arguments[0].action), [
        'get_vod_categories', 'get_vod_streams', 'get_vod_categories',
    ]);

    await router._showDetails({ type: 'movie', item: { stream_id: '27' } });
    VodService.clearCache();
    const before = requests.mock.callCount();
    await router._showPlayer(play);
    assert.ok(router._currentPage instanceof PlayerPage);
    assert.deepEqual(requests.mock.calls.slice(before).map(call => call.arguments[0].action), [
        'get_vod_categories', 'get_vod_streams',
    ]);
});

test('cancelled PIN replacement clears a verified proof reservation and can retry a transient write denial', async t => {
    const { open, storage } = await fixture();
    const access = open();
    await access.activate(PIN);
    await access.setLock(series, true, PIN);
    for (let i = 0; i < 4; i++) assert.equal((await access.unlock(series, WRONG_PIN)).code, 'incorrect');
    const staged = await access.stagePinChange('6571', PIN);
    assert.equal(staged.ok, true);
    assert.equal(access.status().blockedUntil, 0);
    access.revoke();
    assert.equal(staged.commit().ok, false);
    assert.equal((await access.unlock(series, PIN)).ok, true);
    const replacement = await access.stagePinChange('6571', PIN);
    const fallback = storage.setItem;
    const write = t.mock.method(storage, 'setItem', () => { throw new Error('Synthetic write denied'); });
    assert.equal(replacement.commit().ok, false);
    write.mock.mockImplementation(fallback);
    assert.equal(replacement.commit().ok, true);
    assert.equal(replacement.commit().ok, false);
});

test('decoder VOD reload waits for an explicit fresh admission and drops a denied source', async t => {
    const { default: VideoPlayer } = await import('../src/components/VideoPlayer/VideoPlayer.js');
    const player = new VideoPlayer();
    player._isMounted = true;
    let settle;
    const admission = t.mock.fn(() => new Promise(resolve => { settle = resolve; }));
    const rejected = t.mock.fn();
    player._currentInfo = { url: 'https://synthetic.invalid/episode.mp4', authorizeReopen: admission, onAccessDenied: rejected };
    const reload = t.mock.method(player, '_reloadCurrentSource', () => {});
    player._retrySource();
    assert.equal(reload.mock.callCount(), 0);
    settle({ allowed: true });
    await Promise.resolve();
    assert.equal(reload.mock.callCount(), 1);
    player._retrySource();
    settle({ reason: 'family-protected' });
    await Promise.resolve();
    assert.equal(reload.mock.callCount(), 1);
    assert.equal(rejected.mock.callCount(), 1);
});

test('an interrupted acknowledgment readback reuses the exact installed credential', async t => {
    const { open, storage } = await fixture();
    const access = open();
    await access.activate(PIN);
    const staged = await access.stagePinChange('6571', PIN);
    let denyReadback = false;
    let writes = 0;
    const read = storage.getItem;
    const write = storage.setItem;
    t.mock.method(storage, 'getItem', key => {
        if (denyReadback) {
            denyReadback = false;
            throw new Error('Synthetic readback temporarily unavailable');
        }
        return read(key);
    });
    t.mock.method(storage, 'setItem', (key, value) => {
        writes++;
        write(key, value);
        denyReadback = true;
    });
    assert.equal(staged.commit().ok, false);
    assert.equal(staged.commit().ok, true);
    assert.equal(writes, 1);
});

test('Details clears the old projection before foreground membership verification and stays closed on a protected move', async t => {
    const { default: MediaDetailsPage } = await import('../src/pages/details/MediaDetailsPage.js');
    const { default: VodService } = await import('../src/api/VodService.js');
    const { fixture: domFixture } = await import('./helpers/SettingsDom.js');
    const { doc, app } = domFixture(t);
    const { open } = await fixture();
    const access = open();
    await access.activate(PIN);
    await access.setLock({ ...group, type: 'movie' }, true, PIN);
    const target = { type: 'movie', id: '27', sourceId: access.sourceId, categoryId: '8' };
    const page = new MediaDetailsPage(undefined, { access, target });
    page._container = app;
    page._type = 'movie';
    app.textContent = 'Old synthetic display title';
    t.mock.method(VodService, 'getCategories', async () => [{ category_id: '8' }, { category_id: '4' }]);
    t.mock.method(VodService, 'getStreams', async () => [{ stream_id: '27', category_id: '4' }]);
    doc.hidden = true;
    page.onBackground();
    assert.notEqual(app.textContent, 'Old synthetic display title');
    doc.hidden = false;
    await page.onForeground();
    assert.equal(page._isDestroyed, true);
    assert.equal(page._item, null);
});

test('embedded Live masks its paused picture while fresh admission is pending', async t => {
    const { default: LiveTVPage } = await import('../src/pages/livetv/LiveTVPage.js');
    const { default: LiveService } = await import('../src/api/LiveService.js');
    const { fixture: domFixture } = await import('./helpers/SettingsDom.js');
    const { doc, element } = domFixture(t);
    const { open } = await fixture();
    const access = open();
    await access.activate(PIN);
    await access.setLock({ ...group, type: 'live' }, true, PIN);
    const session = {};
    const page = new LiveTVPage(undefined, { getSnapshot: () => ({ effective: {} }) }, () => session,
        undefined, undefined, undefined, undefined, undefined, { access });
    page._el = { catList: element(), infoName: element(), chList: element() };
    page._guidePlaying = { stream_id: '27', category_id: '8', name: 'Old synthetic title' };
    page._playingId = '27';
    page._player.isActive = () => true;
    t.mock.method(page._player, 'pause', () => true);
    t.mock.method(page, '_loadData', async () => true);
    const stop = t.mock.method(page, '_stop', () => {});
    page._player.setAccessPending = t.mock.fn();
    t.mock.method(LiveService, 'getArchiveChannel', async () => ({ stream_id: '27', category_id: '4' }));
    doc.hidden = true;
    page.onBackground();
    assert.deepEqual(page._player.setAccessPending.mock.calls.map(call => call.arguments[0]), [true]);
    doc.hidden = false;
    await page.onForeground();
    assert.equal(stop.mock.callCount(), 1);
    assert.equal(page._player.setAccessPending.mock.callCount(), 1);
});

test('an archive decoder retry requests a fresh checked URL and denies a moved channel', async t => {
    const { default: PlayerPage } = await import('../src/pages/player/PlayerPage.js');
    const { fixture: domFixture } = await import('./helpers/SettingsDom.js');
    domFixture(t);
    const { open } = await fixture();
    const access = open();
    await access.activate(PIN);
    await access.setLock({ ...group, type: 'live' }, true, PIN);
    const target = { type: 'live', id: '27', sourceId: access.sourceId, categoryId: '8' };
    const page = new PlayerPage({ family: { access, target } });
    const load = t.mock.method(page._player, 'load', () => {});
    let candidate = target;
    const source = t.mock.fn(() => 'https://synthetic.invalid/fresh.ts');
    page._preparePlayback({
        contentType: 'catchup', url: 'https://synthetic.invalid/old.ts',
        admitArchive: async (_current, allows) => allows(candidate) ? { target: candidate, source } : null,
    }, false, true, false);
    const decoder = load.mock.calls[0].arguments[0];
    assert.deepEqual(await decoder.authorizeReopen(() => true), { allowed: true, url: 'https://synthetic.invalid/fresh.ts' });
    candidate = { ...target, categoryId: '4' };
    assert.equal((await decoder.authorizeReopen(() => true)).reason, 'family-protected');
    assert.equal(source.mock.callCount(), 1);
});

for (const type of ['series', 'movie']) {
    test('invalidating admitted ' + type + ' during decoder mount constructs no source', async t => {
        const { default: PlayerPage } = await import('../src/pages/player/PlayerPage.js');
        const { default: auth } = await import('../src/api/XtreamAuth.js');
        const { default: SeriesService } = await import('../src/api/SeriesService.js');
        const { default: VodService } = await import('../src/api/VodService.js');
        const { captureTitleMembership } = await import('../src/services/TitleMembership.js');
        const { fixture: domFixture } = await import('./helpers/SettingsDom.js');
        const { app } = domFixture(t);
        t.mock.method(auth, 'isAuthenticated', () => true);
        const item = { stream_id: '27', series_id: '27', category_id: '4' };
        const membership = captureTitleMembership(type, item);
        assert.ok(membership);
        const player = new PlayerPage({ membership });
        let finish;
        t.mock.method(player._player, 'mount', () => new Promise(resolve => { finish = resolve; }));
        const load = t.mock.method(player._player, 'load', () => {});
        t.mock.method(player, '_startProgressTracking', () => {});
        const stream = type === 'series' ? {
            contentType: 'episode', seriesId: '27', contentId: '3', season: '1', episodes: [{ id: '3' }],
        } : { contentType: 'movie', contentId: '27' };
        const opening = player.mount(app, { ...stream, url: 'https://synthetic.invalid/buffered.mp4' });
        let refresh;
        if (type === 'series') {
            const { default: client } = await import('../src/api/XtreamClient.js');
            t.mock.method(client, 'execute', async ({ action }) =>
                action === 'get_series_categories' ? [{ category_id: '4' }] : [{ series_id: '27', category_id: '4' }]);
            refresh = SeriesService.refreshCatalogue(() => true);
            t.after(() => SeriesService.clearCache());
        } else VodService.clearCache();
        assert.equal(membership.current(), false);
        finish();
        await opening;
        await refresh;
        assert.equal(load.mock.callCount(), 0);
    });
}

test('an admitted Details template does not paint or query after its membership is revoked', async t => {
    const { default: MediaDetailsPage } = await import('../src/pages/details/MediaDetailsPage.js');
    const { default: TemplateEngine } = await import('../src/utils/templateEngine.js');
    const { default: auth } = await import('../src/api/XtreamAuth.js');
    const { default: SeriesService } = await import('../src/api/SeriesService.js');
    const { captureTitleMembership } = await import('../src/services/TitleMembership.js');
    const { fixture: domFixture } = await import('./helpers/SettingsDom.js');
    const { app } = domFixture(t);
    t.mock.method(auth, 'isAuthenticated', () => true);
    const item = { series_id: '27', category_id: '4' };
    const membership = captureTitleMembership('series', item);
    assert.ok(membership);
    let finish;
    t.mock.method(TemplateEngine, 'load', () => new Promise(resolve => { finish = resolve; }));
    const page = new MediaDetailsPage();
    const paint = t.mock.method(page, '_populateInitial', () => {});
    const info = t.mock.method(SeriesService, 'getInfo', async () => ({}));
    const opening = page.mount(app, { item, type: 'series' }, membership);
    membership.observeSeries(['27'], new Map());
    finish();
    await opening;
    assert.equal(paint.mock.callCount(), 0);
    assert.equal(info.mock.callCount(), 0);
});

test('an admitted next episode cannot commit after membership is revoked between verification and load', async t => {
    const { default: PlayerPage } = await import('../src/pages/player/PlayerPage.js');
    const { default: auth } = await import('../src/api/XtreamAuth.js');
    const { default: client } = await import('../src/api/XtreamClient.js');
    const { captureTitleMembership } = await import('../src/services/TitleMembership.js');
    const { fixture: domFixture } = await import('./helpers/SettingsDom.js');
    domFixture(t);
    t.mock.method(auth, 'isAuthenticated', () => true);
    const membership = captureTitleMembership('series', { series_id: '27', category_id: '4' });
    assert.ok(membership);
    const page = new PlayerPage({ membership });
    const playing = page._historyEntry = { contentId: '21', contentType: 'episode' };
    const episodes = page._episodes = [{ id: '21' }, { id: '22' }];
    page._seriesId = '27';
    page._season = '1';
    t.mock.method(client, 'execute', async ({ action }) => {
        if (action === 'get_series_categories') return [{ category_id: '4' }];
        assert.equal(action, 'get_series_info');
        return { episodes: { 1: episodes } };
    });
    const progress = t.mock.method(page, '_stopProgressTracking', () => {});
    const load = t.mock.method(page, '_preparePlayback', () => {});
    t.mock.method(page, '_startProgressTracking', () => {});
    const verify = page._verifyEpisodeSwitch.bind(page);
    t.mock.method(page, '_verifyEpisodeSwitch', async (...args) => {
        const checked = await verify(...args);
        assert.ok(checked);
        membership.observeSeries(['27'], new Map());
        return checked;
    });
    await page._nextEpisode();
    assert.equal(progress.mock.callCount(), 0);
    assert.equal(load.mock.callCount(), 0);
    assert.equal(page._episodeIdx, 0);
    assert.equal(page._historyEntry, playing);
});

test('a VOD mount interrupted by hiding constructs no player source before fresh admission on return', async t => {
    const { default: PlayerPage } = await import('../src/pages/player/PlayerPage.js');
    const { default: VodService } = await import('../src/api/VodService.js');
    const { fixture: domFixture } = await import('./helpers/SettingsDom.js');
    const { doc, app } = domFixture(t);
    const { open } = await fixture();
    const access = open();
    await access.activate(PIN);
    await access.setLock({ ...group, type: 'movie' }, true, PIN);
    const target = { type: 'movie', id: '27', sourceId: access.sourceId, categoryId: '8' };
    const page = new PlayerPage({ family: { access, target } });
    let finish;
    t.mock.method(page._player, 'mount', () => new Promise(resolve => { finish = resolve; }));
    t.mock.method(VodService, 'getCategories', async () => [{ category_id: '8' }, { category_id: '4' }]);
    t.mock.method(VodService, 'getStreams', async () => [{ stream_id: '27', category_id: '4' }]);
    const load = t.mock.method(page._player, 'load', () => {});
    t.mock.method(page, '_startProgressTracking', () => {});
    const opening = page.mount(app, { contentType: 'movie', contentId: '27', url: 'https://synthetic.invalid/old.mp4' });
    doc.hidden = true;
    page.onBackground();
    doc.hidden = false;
    page.onForeground();
    finish();
    await opening;
    assert.equal(load.mock.callCount(), 0);
});

test('late pre-hide Details never repaints over the newly verified projection', async t => {
    const { default: MediaDetailsPage } = await import('../src/pages/details/MediaDetailsPage.js');
    const { default: VodService } = await import('../src/api/VodService.js');
    const { fixture: domFixture } = await import('./helpers/SettingsDom.js');
    const { doc, app } = domFixture(t);
    const { open } = await fixture();
    const access = open();
    await access.activate(PIN);
    const target = { type: 'movie', id: '27', sourceId: access.sourceId, categoryId: '8' };
    const page = new MediaDetailsPage(undefined, { access, target });
    t.mock.method(page, '_populateInitial', () => {});
    t.mock.method(page, '_bindEvents', () => {});
    t.mock.method(page, '_setFocus', () => {});
    const render = t.mock.method(page, '_renderMovieDetails', () => {});
    let old;
    let requested;
    const reading = new Promise(resolve => { requested = resolve; });
    t.mock.method(VodService, 'getInfo', () => {
        if (old) return Promise.resolve({ info: { name: 'Verified synthetic detail' } });
        return new Promise(resolve => { old = resolve; requested(); });
    });
    t.mock.method(VodService, 'getCategories', async () => [{ category_id: '8' }]);
    t.mock.method(VodService, 'getStreams', async () => [{ stream_id: '27', category_id: '8', name: 'Fresh synthetic projection' }]);
    const first = page.mount(app, { type: 'movie', item: { stream_id: '27', name: 'Former synthetic projection' } });
    await reading;
    doc.hidden = true;
    page.onBackground();
    doc.hidden = false;
    await page.onForeground();
    old({ info: { name: 'Stale synthetic detail' } });
    await first;
    assert.equal(render.mock.callCount(), 1);
    assert.equal(render.mock.calls[0].arguments[0].info.name, 'Verified synthetic detail');
    assert.equal(page._item.name, 'Fresh synthetic projection');
});

test('standalone Live masks the old frame across visibility changes and disposes it on denial', async t => {
    const { default: PlayerPage } = await import('../src/pages/player/PlayerPage.js');
    const { default: LiveService } = await import('../src/api/LiveService.js');
    const { fixture: domFixture } = await import('./helpers/SettingsDom.js');
    const { doc } = domFixture(t);
    const { open } = await fixture();
    const access = open();
    await access.activate(PIN);
    await access.setLock({ ...group, type: 'live' }, true, PIN);
    const target = { type: 'live', id: '27', sourceId: access.sourceId, categoryId: '8' };
    const session = {};
    const page = new PlayerPage({ family: { access, target }, liveSession: () => session });
    const source = t.mock.method(page._player, 'load', () => {});
    t.mock.method(page._player, 'isActive', () => true);
    t.mock.method(page._player, 'pause', () => true);
    t.mock.method(page._player, 'stop', () => {});
    const resume = t.mock.method(page._player, 'resume', () => assert.fail('Denied Live should not reconnect'));
    const mask = t.mock.method(page._player, 'setAccessPending', () => {});
    let resolve;
    t.mock.method(LiveService, 'getArchiveChannel', () => new Promise(done => { resolve = done; }));
    page._preparePlayback({ contentType: 'live', contentId: '27', url: 'https://synthetic.invalid/old.ts' }, false, true);
    doc.hidden = true;
    page.onBackground();
    doc.hidden = false;
    const returning = page.onForeground();
    assert.deepEqual(mask.mock.calls.map(call => call.arguments[0]), [true]);
    resolve({ stream_id: '27', category_id: '4' });
    await returning;
    assert.equal(page._historyEntry, null);
    assert.equal(page._player.stop.mock.callCount(), 1);
    assert.equal(resume.mock.callCount(), 0);
    assert.equal(source.mock.callCount(), 1);
    assert.equal(mask.mock.callCount(), 1);
});

test('decoder loads only the newly authorized archive URL and clears terminal Live denial', async t => {
    const { default: VideoPlayer } = await import('../src/components/VideoPlayer/VideoPlayer.js');
    const decoder = new VideoPlayer();
    decoder._isMounted = true;
    const reload = t.mock.method(decoder, '_reloadCurrentSource', () => {});
    decoder._currentInfo = {
        url: 'https://synthetic.invalid/old.ts', authorizeReopen: async () => ({
            allowed: true, url: 'https://synthetic.invalid/admitted.ts',
        }),
    };
    decoder._retrySource();
    await Promise.resolve();
    assert.deepEqual(reload.mock.calls[0].arguments, [true, 'https://synthetic.invalid/admitted.ts']);
    decoder._isLive = true;
    const denied = t.mock.fn();
    decoder._currentInfo = {
        url: 'https://synthetic.invalid/old.ts', authorizeReopen: async () => ({ reason: 'channel-unavailable' }),
        onAccessDenied: denied,
    };
    decoder._retrySource();
    await Promise.resolve();
    assert.equal(denied.mock.callCount(), 1);
    assert.equal(reload.mock.callCount(), 1);
});

async function categoryFixture(t, type, { locked = true, playlist = false } = {}) {
    const { fixture: domFixture } = await import('./helpers/SettingsDom.js');
    let page;
    const { app, doc } = domFixture(t, { beforeCleanup: () => page?.destroy() });
    const { open } = await fixture();
    const base = open();
    await base.activate(PIN);
    const access = playlist ? base.forSource('synthetic_playlist', () => true) : base;
    const target = { ...group, type, id: playlist ? 'a'.repeat(64) : '4', sourceId: access.sourceId };
    if (locked) await access.setLock(target, true, PIN);
    const prompt = { open: t.mock.fn(async () => undefined) };
    const family = { access, prompt };
    const browse = { values: {}, remember: t.mock.fn() };
    const live = type === 'live';
    const [path, service, method] = {
        movie: ['movies/MoviesPage', 'VodService', 'getStreams'],
        series: ['series/SeriesPage', 'SeriesService', 'getSeries'],
        live: ['livetv/LiveTVPage', 'LiveService', 'getStreams'],
    }[type];
    const { default: Page } = await import('../src/pages/' + path + '.js');
    const { default: api } = await import('../src/api/' + service + '.js');
    if (live && !playlist) {
        const { default: history } = await import('../src/services/WatchHistoryService.js');
        t.mock.method(history, 'getRecent', () => []);
    }
    const groups = [{ category_id: target.id, category_name: 'Private group' }, { category_id: '8', category_name: 'Public' }];
    const items = groups.map(({ category_id }, i) => ({ category_id, name: 'Title ' + i, stream_id: i + 1, series_id: i + 1 }));
    const source = playlist && { current: () => true, history: () => [], favourites: () => [],
        getCategories: async () => groups, getStreams: async () => items };
    t.mock.method(api, 'getCategories', async () => groups);
    t.mock.method(api, method, async () => items);
    page = live ? new Page(undefined, undefined, undefined, undefined, undefined, undefined, browse, undefined, family, source)
        : new Page(undefined, browse, family);
    page._container = app;
    if (live) page._cache();
    else page._cacheDom();
    t.mock.method(page, live ? '_renderCh' : '_renderGrid', () => {});
    t.mock.method(page, live ? '_scrollTarget' : '_scrollCat', () => {});
    if (live) page._bind();
    else page._bindEvents();
    const row = () => page._visCatEls.find(el => (el.dataset.catId ?? el.dataset.cid) === target.id);
    const focus = () => {
        const index = page._visCatEls.indexOf(row());
        if (live) page._focusTo(2, index);
        else page._setFocus(2, index);
    };
    const click = lock => {
        const list = live ? page._el.catList : page._els.categoryList;
        return list.dispatchEvent({ type: 'click', target: { closest: selector =>
            selector === '.cat-item' ? row() : lock && selector === '.cat-item__lock' ? row().children[0] : null } });
    };
    const active = () => live ? page._activeCat : page._activeCatId;
    const submit = pin => prompt.open.mock.mockImplementation(options => options.verify(pin, () => true));
    await page._loadData();
    assert.ok(row());
    focus();
    return { page, access, target, prompt, browse, row, click, active, submit, doc };
}

for (const type of ['movie', 'series', 'live']) {
    test(type + ' category entry requires a PIN before changing or remembering the selection', async t => {
        const { page, access, target, prompt, browse, click, active, submit } = await categoryFixture(t, type);
        await page._enter(); // Cancel.
        assert.equal(active(), '__all__');
        assert.equal(prompt.open.mock.callCount(), 1);
        assert.equal(prompt.open.mock.calls[0].arguments[0].action, undefined);
        submit(WRONG_PIN);
        await click(false);
        assert.equal(active(), '__all__');
        assert.equal(browse.remember.mock.callCount(), 0);
        submit(PIN);
        await page._enter();
        assert.equal(active(), target.id);
        assert.deepEqual(browse.remember.mock.calls.map(call => call.arguments), [[target.id]]);
        assert.equal(access.hasLock(target), true);
        assert.equal(access.allows({ ...series, type }), false);
        assert.equal(access.beginPlayback({ ...series, type }), null);
    });

    test(type + ' category lock works from the remote and pointer and refreshes the active list', async t => {
        const { page, access, target, row, click, active, submit } = await categoryFixture(t, type, { locked: false });
        assert.equal(row().children[0].getAttribute('aria-label'), 'Lock category');
        await page._enter();
        assert.equal(active(), target.id);
        submit(PIN);
        page._left();
        await page._enter();
        assert.equal(access.hasLock(target), true);
        assert.equal(active(), '__all__');
        assert.equal(row().children[0].getAttribute('aria-label'), 'Remove category lock');
        assert.equal(row().children[1].children[0].textContent, 'Protected category');
        assert.equal(row().children[1].children[1].textContent, '');
        assert.equal(access.isLocked({ ...series, type }), true);
        await click(true);
        assert.equal(access.hasLock(target), false);
        assert.equal(row().children[1].children[0].textContent, 'Private group');
        assert.equal(active(), '__all__');
    });

    test(type + ' skips locked start, last and restored categories without a prompt', async t => {
        const { page, browse, active, prompt } = await categoryFixture(t, type);
        const key = type === 'movie' ? 'movies' : type;
        for (const start of ['category-4', 'last']) {
            browse.values['browse.startCategory.' + key] = start;
            browse.values['browse.lastCategory.' + key] = 'category-4';
            await page._loadData();
            assert.equal(active(), '__all__');
        }
        page._restoreState = { activeCat: '4', activeCatId: '4', region: 2 };
        await page._loadData();
        assert.equal(active(), '__all__');
        assert.equal(prompt.open.mock.callCount(), 0);
        assert.equal(browse.remember.mock.callCount(), 0);
    });
}

test('playlist category proof cannot select an old row after a reload', async t => {
    const { page, prompt, active, browse } = await categoryFixture(t, 'live', { playlist: true });
    let finish;
    prompt.open.mock.mockImplementation(options => new Promise(resolve => {
        finish = async () => resolve(await options.verify(PIN, () => true));
    }));
    const pending = page._enter();
    assert.equal(prompt.open.mock.callCount(), 1);
    await page._loadData();
    await finish();
    await pending;
    assert.equal(active(), '__all__');
    assert.equal(browse.remember.mock.callCount(), 0);
});

test('category lock focus follows RTL, skips All and cannot edit a stale account', async t => {
    const { page, doc, access, target, prompt, row } = await categoryFixture(t, 'movie', { locked: false });
    const key = key => page._onKey({ key, preventDefault() {}, stopPropagation() {} });
    doc.documentElement.lang = 'ar';
    page._rtl = true;
    key('ArrowUp');
    key('ArrowRight');
    await page._enter();
    assert.equal(prompt.open.mock.callCount(), 0);
    key('ArrowDown');
    key('ArrowRight');
    assert.equal(row().dataset.lockFocus, 'true');
    key('ArrowLeft');
    assert.equal(row().dataset.lockFocus, undefined);
    page._accountCurrent = () => false;
    key('ArrowRight');
    assert.equal(row().dataset.lockFocus, undefined);
    assert.equal(access.hasLock(target), false);
});

test('locking the playing Live group stops its channel without tuning another', async t => {
    const { page, submit, click, access, target } = await categoryFixture(t, 'live', { locked: false });
    page._guidePlaying = page._allStreams[0];
    const stop = t.mock.method(page, '_stop', () => { page._guidePlaying = null; });
    const tune = t.mock.method(page, '_requestTune', () => assert.fail('unexpected tune'));
    submit(PIN);
    await click(true);
    assert.equal(access.hasLock(target), true);
    assert.equal(stop.mock.callCount(), 1);
    assert.equal(tune.mock.callCount(), 0);
});

for (const type of ['movie', 'series', 'live']) {
    test(type + ' lock and unlock keep the same sidebar, viewport and unrelated cards without fetching again', async t => {
        const { page, row, click, submit, active } = await categoryFixture(t, type, { locked: false });
        const original = row();
        const sidebar = type === 'live' ? page._el.catList : page._els.categoryList;
        const grid = type === 'live' ? page._el.chList : page._els.contentGrid;
        const oldList = page._catEls;
        const source = t.mock.method(page, '_loadData', () => assert.fail('unexpected full catalogue reload'));
        const { default: VirtualList } = await import('../src/components/VirtualList/VirtualList.js');
        const items = page._viewItems ?? page._viewStreams;
        grid.clientHeight = 200;
        const list = page._vlist = new VirtualList({
            container: grid, itemHeight: 100, columns: 2, items, buffer: 0,
            renderItem: (item, index) => type === 'live' ? page._createChCard(item, index) : page._createCard(item, index),
        });
        const stable = list.getCellElement(0, 1);
        const viewport = grid.children.at(-1);
        sidebar.scrollTop = 324;
        submit(PIN);
        for (const locked of [true, false]) {
            await click(true);
            assert.equal(source.mock.callCount(), 0);
            assert.equal(page._catEls, oldList);
            assert.equal(row(), original);
            assert.equal(page._prev, original);
            assert.equal(sidebar.scrollTop, 324);
            assert.equal(active(), '__all__');
            assert.equal(page._vlist, list);
            assert.equal(grid.children.at(-1), viewport);
            assert.equal(list.getCellElement(0, 1), stable);
            assert.equal(Boolean(list.getCellElement(0, 0).dataset.familyProtected), locked);
            assert.equal(original.dataset.locked, String(locked));
        }
    });
}

test('Live category search drops a newly protected match and moves focus to search if empty', async t => {
    const { page, click, submit } = await categoryFixture(t, 'live', { locked: false });
    page._catQ = 'private';
    page._filterCats();
    assert.equal(page._visCatEls.length, 1);
    page._el.catSearch.parentElement = page._el.catSearch.parent;
    submit(PIN);
    await click(true);
    assert.deepEqual(page._visCatEls.map(row => row.dataset.cid), []);
    assert.equal(page._region, 1);
    assert.equal(page._catQ, 'private');
});

test('a direct Live channel lock keeps the catalogue and updates the selected action', async t => {
    const { page, submit, row } = await categoryFixture(t, 'live', { locked: false });
    const original = row();
    submit(PIN);
    await page._toggleFamilyLock();
    assert.equal(page._el.familyLock.textContent, 'Remove channel lock');
    assert.equal(row(), original);
    await page._toggleFamilyLock();
    assert.equal(page._el.familyLock.textContent, 'Lock selected channel');
    assert.equal(row(), original);
});

test('stopping a newly locked channel leaves the remote on its replacement card', async t => {
    const { page, submit } = await categoryFixture(t, 'live', { locked: false });
    const { default: VirtualList } = await import('../src/components/VirtualList/VirtualList.js');
    page._el.chList.clientHeight = 200;
    page._el.chList.querySelectorAll = () => [];
    const list = page._vlist = new VirtualList({
        container: page._el.chList, itemHeight: 100, columns: 1, items: page._viewStreams, buffer: 0,
        renderItem: (stream, index) => page._createChCard(stream, index),
    });
    page._guidePlaying = page._viewStreams[0];
    page._focusTo(10, 0);
    const stop = t.mock.method(page._player, 'stop', () => {});
    submit(PIN);
    await page._enter();
    assert.equal(stop.mock.callCount(), 1);
    assert.equal(page._region, 4);
    assert.equal(list.getCellElement(0, 0).dataset.familyProtected, 'true');
    assert.ok(page._prev === list.getCellElement(0, 0));
});

for (const type of ['movie', 'series', 'live']) {
    test(type + ' lock change reapplies the existing search without exposing a protected title', async t => {
        const { page, click, submit } = await categoryFixture(t, type, { locked: false });
        const live = type === 'live';
        const field = live ? '_chQ' : '_searchQ';
        const visible = () => (live ? page._viewStreams : page._viewItems).map(item => item.name);
        page[field] = 'title';
        submit(PIN);
        await click(true);
        assert.deepEqual(visible(), ['Title 1']);
        assert.equal(page[field], 'title');
        await click(true);
        assert.deepEqual(visible(), ['Title 0', 'Title 1']);
    });
}
