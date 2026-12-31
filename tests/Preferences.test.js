import test from 'node:test';
import assert from 'node:assert/strict';
import { createCatalog, createSettings } from '../src/settings/index.js';
import { createMemoryPreferences } from '../src/integrations/settings/PreferencesStorage.js';

const alice = { ownerId: 'A', styleId: 'a', generation: 1 };
const bob = { ownerId: 'B', styleId: 'b', generation: 2 };
const contrast = 'appearance.highContrast';
const theme = 'appearance.theme';
const language = 'locale.language';
const controls = 'player.controlsSeconds';
const seek = 'player.seekSeconds';
const fast = 'player.fastSeekSeconds';
const appearanceKey = 'iptv_appearance.a';
const accountKey = 'iptv_preferences.account.A';

function create(options = {}) {
    return createSettings({
        repository: createMemoryPreferences(),
        session: alice, isCurrent: () => true, supports: () => true,
        ...options,
    });
}

test('a neutral view precedes verified initialization, which reads each scope once without writes', async () => {
    const data = new Map();
    let reads = 0;
    const repository = createMemoryPreferences({
        get(key) { reads++; return data.get(key); },
        set(key, value) { data.set(key, value); },
    });
    const core = create({ repository });
    assert.equal(core.getSnapshot().ready, false);
    assert.deepEqual(core.listSections(), []);
    assert.equal(core.getSnapshot().effective[contrast], false);
    const [first, second] = await Promise.all([core.initialize(), core.initialize()]);
    assert.ok(first.ok && second.ok);
    assert.ok((await core.initialize()).ok);
    assert.equal(reads, 2);
    assert.equal(data.size, 0);
    const view = core.getSnapshot();
    assert.deepEqual(view.revisions, { account: 0, appearance: 0 });
    assert.deepEqual(view.saved, {});
    assert.deepEqual(view.effective, {
        [theme]: 'dark', [contrast]: false, [language]: 'en', [controls]: 4, [seek]: 10, [fast]: 30,
        'locale.clock': '12-hour', 'locale.digits': 'locale',
        'appearance.accent': 'purple', 'appearance.focus': 'theme', 'appearance.focusWidth': 'normal',
        'text.family': 'system', 'text.size': 100, 'text.weight': 'default',
        'access.motion': 'system', 'appearance.safeArea': 'existing', 'browse.density': 6,
        'appearance.appStyle': 'sidebar',
        'appearance.screenStyle.home': 'sidebar', 'appearance.screenStyle.live': 'sidebar',
        'appearance.screenStyle.movies': 'sidebar', 'appearance.screenStyle.series': 'sidebar',
        'appearance.screenStyle.movieDetails': 'sidebar', 'appearance.screenStyle.seriesDetails': 'sidebar',
        'player.fit': 'contain', 'player.nextEpisode': 'off', 'player.sleep': 'off', 'player.resume': 'ask', 'player.resumePromptSeconds': 8,
        'player.retry': 'current', 'live.output': 'auto', 'live.openMode': 'mini',
        'live.wrap': false, 'live.onReturn': 'reconnect', 'live.alternate': false,
        'audio.language': 'default', 'audio.description': false,
        'captions.mode': 'source', 'captions.language': 'ui', 'captions.sdh': false,
        'captions.size': 100, 'captions.color': 'white',
        'captions.background': 'translucent', 'captions.position': 'bottom',
        'privacy.record': 'history-progress', 'privacy.hideRecent': false,
        'guide.mode': 'off', 'guide.zone': 'tv', 'guide.offsetMinutes': 0, 'guide.freshness': 5, 'guide.catchup': false,
        'notifications.enabled': true, 'notifications.check': 'startup',
        'network.apiTimeoutSeconds': 10, 'network.apiRetries': 2, 'catalogue.refresh': 'session',
        'account.hideAppearanceOffer': false,
        'home.start': 'home', 'home.tab': 'recent', 'home.recentCount': 10,
        'browse.artwork': 'normal', 'live.recentDays': 7,
        'browse.sort.live': 'provider', 'browse.sort.movies': 'provider', 'browse.sort.series': 'provider',
        'browse.startCategory.live': 'all', 'browse.startCategory.movies': 'all', 'browse.startCategory.series': 'all',
        'browse.hiddenCategories.live': '', 'browse.hiddenCategories.movies': '', 'browse.hiddenCategories.series': '',
        'browse.lastCategory.live': 'all', 'browse.lastCategory.movies': 'all', 'browse.lastCategory.series': 'all',
    });
    for (const part of [core, view, view.saved, view.temporary, view.effective, view.revisions,
        core.listSections(), ...core.listSections().flatMap(section => [section, section.items])]) {
        assert.ok(Object.isFrozen(part));
    }
});

test('only the verified owner imports supported UI data, preserving explicit false and existing fields', async () => {
    const data = new Map([[appearanceKey, JSON.stringify({
        version: 1, ownerId: 'A', styleId: 'a', revision: 1, values: { [contrast]: false },
    })]]);
    const repository = createMemoryPreferences(data);
    const legacyUI = { highContrast: true, theme: 'black', language: 'ar', autoplay: true, itemsPerPage: 20 };
    const core = create({ repository });
    const loading = core.initialize({ legacyUI });
    legacyUI.language = 'en';
    assert.ok((await loading).ok);
    assert.deepEqual(core.getSnapshot().saved, { [theme]: 'black', [contrast]: false, [language]: 'ar' });
    assert.equal(JSON.parse(data.get(appearanceKey)).legacyMigrated, true);
    assert.equal(JSON.parse(data.get(accountKey)).legacyMigrated, true);
    const before = [...data];
    const restored = create({ repository });
    await restored.initialize({ legacyUI });
    assert.deepEqual(restored.getSnapshot().saved, core.getSnapshot().saved);
    assert.deepEqual([...data], before);
    const other = create({ repository, session: bob });
    await other.initialize();
    assert.deepEqual(other.getSnapshot().saved, {});
    assert.equal(JSON.stringify(core.getSnapshot()).includes('ownerId'), false);
});

test('unsupported legacy choices, invalid values and dormant fields never become preferences', async () => {
    const data = new Map();
    const core = create({ repository: createMemoryPreferences(data), supports: d => d.id === contrast });
    await core.initialize({ legacyUI: { highContrast: false, theme: 'light', language: 'ar', autoplay: true } });
    assert.deepEqual(core.getSnapshot().saved, { [contrast]: false });
    assert.equal(data.size, 1);
    assert.deepEqual(core.listSections().flatMap(section => section.items.map(d => d.id)), [contrast]);
    const second = create();
    await second.initialize({ legacyUI: { highContrast: 1, theme: 'unsupported', language: true } });
    assert.deepEqual(second.getSnapshot().saved, {});
});

test('a generation change during a read blocks migration, effects and stale data', async () => {
    const repository = createMemoryPreferences();
    let generation = 1;
    let writes = 0;
    let effects = 0;
    const core = create({
        isCurrent: session => generation === session.generation,
        repository: {
            async read(...args) {
                const result = repository.read(...args);
                generation++;
                return result;
            },
            write() { writes++; },
        },
        apply() { effects++; },
    });
    const result = await core.initialize({ legacyUI: { highContrast: true } });
    assert.equal(result.error, 'stale-session');
    assert.equal(writes, 0);
    assert.equal(effects, 0);
    assert.equal(core.getSnapshot().ready, false);
    const denied = create({ isCurrent: () => false });
    assert.equal((await denied.initialize()).error, 'stale-session');
});

test('failure of one migration is explicit, retryable and independent of the other scope', async () => {
    const data = new Map();
    const repository = createMemoryPreferences({
        get: key => data.get(key),
        set(key, raw) {
            if (key === accountKey) throw new Error('synthetic');
            data.set(key, raw);
        },
    });
    const legacyUI = { highContrast: true, language: 'ar' };
    const core = create({ repository });
    const result = await core.initialize({ legacyUI });
    assert.equal(result.ok, false);
    assert.deepEqual(result.errors, { account: 'write-failed' });
    assert.equal(core.getSnapshot().effective[contrast], true);
    assert.equal(core.getSnapshot().effective[language], 'en');
    const retry = create({ repository: createMemoryPreferences(data) });
    assert.ok((await retry.initialize({ legacyUI })).ok);
    assert.deepEqual(retry.getSnapshot().revisions, { appearance: 1, account: 1 });
});

test('a saved unsupported value remains saved while capability restrictions win', async () => {
    const data = new Map();
    const repository = createMemoryPreferences(data);
    await create({ repository }).initialize({ legacyUI: { theme: 'light' } });
    const core = create({ repository, supports: (_, value) => value !== 'light' });
    await core.initialize();
    const view = core.getSnapshot();
    assert.equal(view.saved[theme], 'light');
    assert.equal(view.effective[theme], 'dark');
    assert.deepEqual(core.listSections()[0].items[0].allowed, ['dark', 'black']);
});

function change(values, expectedRevision = 0, scope = 'account') {
    return { scope, expectedRevision, values };
}

test('commits validate scope, types, revision, capability and the whole seek pair', async () => {
    const data = new Map();
    const core = create({ repository: createMemoryPreferences(data), supports: (_, value) => value !== 120 });
    assert.equal((await core.commit(change({ [seek]: 5 }))).error, 'not-ready');
    await core.initialize();
    for (const [request, error] of [
        [change({ [seek]: 5 }, 0, 'global'), 'invalid-scope'],
        [change({ [seek]: 5 }, '0'), 'invalid-revision'],
        [change({ [seek]: 5 }, 1), 'conflict'],
        [change({ [contrast]: true }), 'invalid-values'],
        [change({ unknown: true }), 'invalid-values'],
        [change({ [controls]: '4' }), 'invalid-values'],
        [change({ [seek]: 30, [fast]: 15 }), 'invalid-values'],
        [change({ [fast]: 120 }), 'unavailable'],
        [change(null), 'invalid-values'],
        [change({}), 'invalid-values'],
    ]) {
        assert.equal((await core.commit(request)).error, error);
        assert.equal(core.preview(request).error, error);
    }
    assert.equal(data.size, 0);
    const result = await core.commit(change({ [seek]: 30, [fast]: 60 }));
    assert.equal(result.revision, 1);
    assert.deepEqual(result.changedKeys, [seek, fast]);
    assert.equal((await core.commit(change({ [fast]: 15 }, 1))).error, 'invalid-values');
    assert.equal(core.getSnapshot().effective[fast], 60);
    assert.equal(JSON.parse(data.get(accountKey)).revision, 1);
});

test('duplicates, failed listeners, no-ops, disposal and isolation do not leak notifications', async () => {
    const core = create();
    const other = create();
    const events = [];
    const listener = event => events.push(event);
    core.subscribe(() => { throw new Error('synthetic'); });
    const unsubscribe = core.subscribe(listener);
    core.subscribe(listener);
    await Promise.all([core.initialize(), other.initialize()]);
    const same = await core.commit(change({ [controls]: 4 }));
    assert.equal(same.revision, 0);
    assert.deepEqual(same.changedKeys, []);
    await core.commit(change({ [controls]: 6 }));
    await core.commit(change({ [controls]: 6 }, 1));
    assert.deepEqual(events, [{ scope: 'account', revision: 1, changedKeys: [controls] }]);
    assert.ok(Object.isFrozen(events[0]) && Object.isFrozen(events[0].changedKeys));
    assert.equal(other.getSnapshot().effective[controls], 4);
    unsubscribe();
    unsubscribe();
    await core.commit(change({ [controls]: 10 }, 1));
    assert.equal(events.length, 1);
    core.dispose();
    assert.equal(core.getSnapshot().ready, false);
    assert.equal((await core.commit(change({ [controls]: 6 }, 2))).error, 'stale-session');
});

test('serialized writes capture caller inputs and conflict across cores sharing the same repo', async () => {
    const repository = createMemoryPreferences();
    const a = create({ repository });
    const b = create({ repository });
    await Promise.all([a.initialize(), b.initialize()]);
    const input = change({ [controls]: 6 });
    const first = a.commit(input);
    input.values[controls] = 2;
    input.expectedRevision = 10;
    const second = a.commit(change({ [controls]: 10 }));
    assert.equal((await first).revision, 1);
    assert.equal((await second).error, 'conflict');
    assert.equal((await b.commit(change({ [controls]: 2 }))).error, 'conflict');
    assert.equal(a.getSnapshot().saved[controls], 6);
    const fresh = create({ repository });
    await fresh.initialize();
    assert.equal(fresh.getSnapshot().saved[controls], 6);
});

test('previews and cancellation are reversible without writes or notifications, including failed saves', async () => {
    const data = new Map();
    const effects = [];
    const repository = createMemoryPreferences({
        get: key => data.get(key),
        set() { throw new Error('synthetic'); },
    });
    const core = create({ repository, apply: values => { effects.push(values[controls]); } });
    let notifications = 0;
    core.subscribe(() => notifications++);
    await core.initialize();
    assert.ok(core.preview(change({ [controls]: 6 })).ok);
    assert.deepEqual(core.getSnapshot().temporary, { [controls]: 6 });
    assert.equal(core.getSnapshot().effective[controls], 6);
    assert.deepEqual(core.getSnapshot().saved, {});
    assert.ok(core.cancelPreview().ok);
    assert.deepEqual(effects, [4, 6, 4]);
    core.preview(change({ [controls]: 10 }));
    assert.equal((await core.commit(change({ [controls]: 10 }))).error, 'write-failed');
    assert.deepEqual(core.getSnapshot().temporary, {});
    assert.deepEqual(core.getSnapshot().saved, {});
    assert.equal(core.getSnapshot().effective[controls], 4);
    core.preview(change({ [controls]: 6 }));
    core.dispose();
    assert.deepEqual(effects, [4, 6, 4, 10, 4, 6, 4]);
    assert.equal(data.size, 0);
    assert.equal(notifications, 0);
});

test('failed effects restore the previous state, distinguish saved and effective, and retry without writing', async () => {
    let failing = true;
    const effects = [];
    const core = create({ apply(values) {
        effects.push(values[controls]);
        if (failing && values[controls] === 6) throw new Error('synthetic');
    } });
    await core.initialize();
    assert.equal(core.preview(change({ [controls]: 6 })).error, 'effect-failed');
    assert.deepEqual(core.getSnapshot().temporary, {});
    const result = await core.commit(change({ [controls]: 6 }));
    assert.ok(result.ok);
    assert.equal(result.effectStatus, 'failed');
    assert.equal(core.getSnapshot().saved[controls], 6);
    assert.equal(core.getSnapshot().effective[controls], 4);
    assert.deepEqual(effects, [4, 6, 4, 6, 4]);
    failing = false;
    assert.ok(core.retryEffects().ok);
    assert.equal(core.getSnapshot().effective[controls], 6);
    assert.equal(core.getSnapshot().revisions.account, 1);
});

test('reset only touches eligible values within the selected scope and legacy does not reappear', async () => {
    const data = new Map([['unrelated', 'preserve']]);
    const repository = createMemoryPreferences(data);
    const legacyUI = { highContrast: true, language: 'ar' };
    const core = create({ repository });
    await core.initialize({ legacyUI });
    await core.commit(change({ [controls]: 6 }, 1));
    assert.equal((await core.resetSection({ scope: 'account', expectedRevision: 2, section: 'unknown' })).error, 'invalid-section');
    const result = await core.resetSection({ scope: 'account', expectedRevision: 2, section: 'player' });
    assert.deepEqual(result.changedKeys, [controls]);
    assert.deepEqual(core.getSnapshot().saved, { [contrast]: true, [language]: 'ar' });
    assert.equal((await core.resetPreferences({ scope: 'appearance', expectedRevision: 1 })).revision, 2);
    const fresh = create({ repository });
    await fresh.initialize({ legacyUI });
    assert.deepEqual(fresh.getSnapshot().saved, { [language]: 'ar' });
    assert.equal(fresh.getSnapshot().effective[contrast], false);
    assert.equal(data.get('unrelated'), 'preserve');
});

test('a newer scope is locked even for reset while the healthy scope remains usable', async () => {
    const data = new Map([[appearanceKey, '{"version":2}']]);
    const core = create({ repository: createMemoryPreferences(data) });
    const result = await core.initialize({ legacyUI: { highContrast: true } });
    assert.deepEqual(result.errors, { appearance: 'newer-schema' });
    assert.ok(!core.listSections().some(section => section.id === 'appearance'));
    assert.ok(core.listSections().some(section => section.id === 'player'));
    assert.equal((await core.resetPreferences({ scope: 'appearance', expectedRevision: 0 })).error, 'newer-schema');
    assert.equal((await core.commit(change({ [contrast]: true }, 0, 'appearance'))).error, 'newer-schema');
    assert.ok((await core.commit(change({ [controls]: 6 }))).ok);
    assert.equal(data.get(appearanceKey), '{"version":2}');
});

test('generation loss while a write awaits blocks persistence and all queued effects', async () => {
    const data = new Map();
    const repository = createMemoryPreferences(data);
    let release;
    let entered;
    const started = new Promise(resolve => { entered = resolve; });
    const gate = new Promise(resolve => { release = resolve; });
    let generation = 1;
    const effects = [];
    const core = create({
        isCurrent: session => session.generation === generation,
        apply: values => { effects.push(values[controls]); },
        repository: {
            read: repository.read,
            async write(...args) {
                entered();
                await gate;
                return repository.write(...args);
            },
        },
    });
    await core.initialize();
    let notified = false;
    core.subscribe(() => { notified = true; });
    const a = core.commit(change({ [controls]: 6 }));
    const b = core.commit(change({ [controls]: 10 }, 1));
    await started;
    generation++;
    release();
    assert.equal((await a).error, 'stale-session');
    assert.equal((await b).error, 'stale-session');
    assert.equal(core.getSnapshot().ready, false);
    assert.deepEqual(core.listSections(), []);
    assert.equal(data.size, 0);
    assert.deepEqual(effects, [4]);
    assert.equal(notified, false);
});

test('item overrides respect capabilities and never overwrite saved preferences', async () => {
    const core = create({ supports: (d, value) => d.id !== controls || value !== 10 });
    await core.initialize();
    await core.commit(change({ [controls]: 6 }));
    assert.equal(core.getSnapshot({ [controls]: 2 }).effective[controls], 2);
    assert.equal(core.getSnapshot({ [controls]: 10 }).effective[controls], 6);
    assert.equal(core.getSnapshot().effective[controls], 6);
    assert.deepEqual(core.getSnapshot().saved, { [controls]: 6 });
});

test('reset of one field leaves the rest of its section and scope intact', async () => {
    const core = create();
    await core.initialize();
    await core.commit(change({ [controls]: 6, [seek]: 5 }));
    const result = await core.resetPreference({ scope: 'account', expectedRevision: 1, id: controls });
    assert.deepEqual(result.changedKeys, [controls]);
    assert.deepEqual(core.getSnapshot().saved, { [seek]: 5 });
});

test('a lost session after a durable write suppresses old events and hides all old values', async () => {
    const repository = createMemoryPreferences();
    let active = true;
    const effects = [];
    const events = [];
    const core = create({
        isCurrent: () => active,
        apply: values => { effects.push(values[controls]); },
        repository: {
            read: repository.read,
            async write(...args) {
                const result = repository.write(...args);
                active = false;
                return result;
            },
        },
    });
    await core.initialize();
    core.subscribe(event => events.push(event));
    assert.equal((await core.commit(change({ [controls]: 6 }))).error, 'stale-session');
    assert.deepEqual(events, []);
    assert.deepEqual(effects, [4]);
    assert.deepEqual(core.getSnapshot().saved, {});
});

test('the default legacy UI does not cause startup writes on an empty store', async () => {
    const data = new Map();
    const core = create({ repository: createMemoryPreferences(data) });
    await core.initialize({ legacyUI: { language: 'en', theme: 'dark', autoplay: false, itemsPerPage: 20 } });
    assert.equal(data.size, 0);
});

test('malformed envelopes and attempted identity overrides fail closed', async () => {
    const data = new Map();
    const core = create({ repository: createMemoryPreferences(data) });
    await core.initialize();
    for (const request of [null, { ...change({ [seek]: 5 }), ownerId: 'B' },
        { ...change({ [seek]: 5 }), generation: 2 }]) {
        assert.equal((await core.commit(request)).ok, false);
        assert.equal(core.preview(request).ok, false);
    }
    assert.equal(data.size, 0);
});

test('item overrides cannot create invalid seek pairs or revive unavailable choices', async () => {
    const core = create();
    await core.initialize();
    await core.commit(change({ [fast]: 15 }));
    const snapshot = core.getSnapshot({ [seek]: 30, [controls]: 2, unknown: true });
    assert.equal(snapshot.effective[seek], 10);
    assert.equal(snapshot.effective[fast], 15);
    assert.deepEqual(snapshot.temporary, { [controls]: 2 });
});

test('failed reset under quota leaves saved state intact and reports rollback failure', async () => {
    const data = new Map();
    let failing = false;
    const repository = createMemoryPreferences({
        get: key => data.get(key),
        set(key, value) {
            if (failing) throw new Error('synthetic');
            data.set(key, value);
        },
    });
    const core = create({ repository, apply: () => !failing });
    await core.initialize();
    await core.commit(change({ [controls]: 6 }));
    core.preview(change({ [controls]: 2 }, 1));
    failing = true;
    const result = await core.resetPreferences({ scope: 'account', expectedRevision: 1 });
    assert.equal(result.error, 'write-failed');
    assert.equal(core.getSnapshot().effectStatus, 'rollback-failed');
    assert.equal(core.getSnapshot().saved[controls], 6);
    assert.equal(JSON.parse(data.get(accountKey)).values[controls], 6);
    failing = false;
    assert.ok(core.retryEffects().ok);
});

test('an unrelated preview and commit leave a failed choice pending until explicit retry', async () => {
    let failing = true;
    const attempts = [];
    const core = create({ apply(values) {
        attempts.push(values[controls]);
        return !failing || values[controls] !== 6;
    } });
    await core.initialize();
    await core.commit(change({ [controls]: 6 }));
    assert.ok(core.preview(change({ [contrast]: true }, 0, 'appearance')).ok);
    assert.equal(core.getSnapshot().effective[contrast], true);
    assert.equal(core.getSnapshot().effective[controls], 4);
    const result = await core.commit(change({ [contrast]: true }, 0, 'appearance'));
    assert.ok(result.ok);
    assert.equal(result.effectStatus, 'failed');
    assert.equal(core.getSnapshot().effective[controls], 4);
    assert.equal(core.getSnapshot().effective[contrast], true);
    assert.equal(core.getSnapshot().saved[controls], 6);
    assert.equal(attempts.filter(value => value === 6).length, 1);
    failing = false;
    assert.ok(core.retryEffects().ok);
    assert.equal(core.getSnapshot().effective[controls], 6);
    assert.equal(core.getSnapshot().effective[contrast], true);
    assert.equal(core.getSnapshot().effectStatus, 'applied');
});

test('initialization reports application failure and restores a safe view without losing durable values', async () => {
    const data = new Map();
    const core = create({
        repository: createMemoryPreferences(data),
        apply: values => !values[contrast],
    });
    const result = await core.initialize({ legacyUI: { highContrast: true } });
    assert.equal(result.effectStatus, 'failed');
    assert.equal(core.getSnapshot().effective[contrast], false);
    assert.equal(core.getSnapshot().saved[contrast], true);
    assert.equal(JSON.parse(data.get(appearanceKey)).values[contrast], true);
});

test('only validated scalar preview choices are reflected in the immutable snapshot', async () => {
    const core = create();
    await core.initialize();
    const invalid = { [controls]: 2, [Symbol('extra')]: {} };
    assert.equal(core.preview(change(invalid)).error, 'invalid-values');
    const values = { [controls]: 2 };
    core.preview(change(values));
    values[controls] = 4;
    assert.deepEqual(core.getSnapshot().temporary, { [controls]: 2 });
    assert.ok(Object.isFrozen(core.getSnapshot().temporary));
});

test('a failed fast seek cannot make a later precise seek exceed the effective fast seek', async () => {
    let failing = true;
    const attempts = [];
    const core = create({ apply(values) {
        attempts.push([values[seek], values[fast]]);
        return !failing || values[fast] !== 60;
    } });
    await core.initialize();
    await core.commit(change({ [fast]: 15 }));
    await core.commit(change({ [fast]: 60 }, 1));
    await core.commit(change({ [seek]: 30 }, 2));
    assert.ok(attempts.every(([small, large]) => small <= large));
    assert.equal(core.getSnapshot().effective[seek], 10);
    assert.equal(core.getSnapshot().effective[fast], 15);
    failing = false;
    assert.ok(core.retryEffects().ok);
    assert.equal(core.getSnapshot().effective[seek], 30);
    assert.equal(core.getSnapshot().effective[fast], 60);
});

test('capability filtering keeps the effective seek pair valid without changing saved values', async () => {
    const catalog = createCatalog(createCatalog().definitions.map(d =>
        d.id === seek ? { ...d, allowed: [...d.allowed, 60] } : d,
    ));
    const repository = createMemoryPreferences(new Map(), catalog);
    const original = create({ catalog, repository });
    await original.initialize();
    assert.ok((await original.commit(change({ [seek]: 60, [fast]: 120 }))).ok);
    original.dispose();

    const attempts = [];
    const core = create({
        catalog, repository,
        supports: (d, value) => d.id !== fast || value !== 120,
        apply: values => { attempts.push([values[seek], values[fast]]); },
    });
    await core.initialize();
    assert.deepEqual(core.getSnapshot().effective[seek], 10);
    assert.deepEqual(core.getSnapshot().effective[fast], 30);
    assert.ok((await core.commit(change({ [controls]: 6 }, 1))).ok);
    assert.deepEqual(attempts, [[10, 30], [10, 30]]);
    assert.deepEqual(core.getSnapshot().saved, { [controls]: 6, [seek]: 60, [fast]: 120 });
    assert.equal(core.getSnapshot().effective[controls], 6);
    assert.ok((await core.commit(change({ [fast]: 60 }, 2))).ok);
    assert.deepEqual(attempts.at(-1), [60, 60]);
});

test('successful cancellation after a failed rollback preserves only unresolved saved effects', async () => {
    for (const durableFailure of [false, true]) {
        let rejectCancel = false;
        const core = create({
            apply: values => (!durableFailure || values[controls] !== 6) &&
                (!rejectCancel || values[controls] !== 4),
        });
        await core.initialize();
        if (durableFailure) {
            const result = await core.commit(change({ [controls]: 6 }));
            assert.equal(result.effectStatus, 'failed');
        }
        const request = change({ [controls]: 2 }, durableFailure ? 1 : 0);
        assert.ok(core.preview(request).ok);
        rejectCancel = true;
        assert.equal(core.cancelPreview().error, 'effect-failed');
        assert.equal(core.getSnapshot().effectStatus, 'rollback-failed');
        rejectCancel = false;
        assert.ok(core.preview(request).ok);
        assert.ok(core.cancelPreview().ok);
        assert.equal(core.getSnapshot().effectStatus, durableFailure ? 'failed' : 'applied');
        assert.equal(core.getSnapshot().effective[controls], 4);
    }
});

test('density waits for catalogue open and activation leaves queued playback unchanged', async () => {
    const core = create();
    await core.initialize();
    const density = 'browse.density';
    const retry = 'player.retry';
    const request = { scope: 'appearance', expectedRevision: 0, values: { [density]: 5 } };
    assert.equal(core.preview(request).error, 'delayed');
    assert.equal((await core.commit(request)).ok, true);
    assert.equal((await core.commit({
        scope: 'account', expectedRevision: 0, values: { [retry]: 'manual' },
    })).ok, true);
    assert.equal(core.getSnapshot().effective[density], 6);
    assert.equal(core.getSnapshot().saved[density], 5);
    assert.deepEqual(core.getSnapshot().pending, [density, retry]);
    assert.equal(core.activatePending(density).ok, true);
    assert.equal(core.getSnapshot().effective[density], 5);
    assert.equal(core.getSnapshot().effective[retry], 'current');
    assert.deepEqual(core.getSnapshot().pending, [retry]);
    assert.equal((await core.resetPreference({
        scope: 'appearance', expectedRevision: 1, id: density,
    })).ok, true);
    assert.equal(core.activatePending().ok, true);
    assert.equal(core.getSnapshot().effective[retry], 'manual');
    assert.equal(core.getSnapshot().effective[density], 5);
    assert.deepEqual(core.getSnapshot().pending, [density]);
    assert.equal(core.activatePending(density).ok, true);
    assert.equal(core.getSnapshot().effective[density], 6);
});
