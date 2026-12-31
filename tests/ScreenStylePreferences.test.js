import test from 'node:test';
import assert from 'node:assert/strict';
import { createAccountRetention, createCatalog, resolveScreenStyle, RETENTION_MS, SCREEN_STYLE_IDS } from '../src/settings/index.js';
import { appStyleCapability, screenStyleCapability } from '../src/integrations/settings/AppearanceAdapter.js';
import { ACCOUNT_DIRECTORY, createDataActions } from '../src/integrations/settings/DataActions.js';
import { createSettingsBridge } from '../src/integrations/settings/SettingsBridge.js';

const legacy = 'appearance.appStyle';
const screens = ['home', 'live', 'movies', 'series', 'movieDetails', 'seriesDetails'];
const ids = screens.map(screen => 'appearance.screenStyle.' + screen);
const [home, live] = ids;
const styles = ['sidebar', 'cinematic', 'quick-browse'];
const capability = screenStyleCapability;
const accent = 'appearance.accent';
const key = 'iptv_appearance.style-A';

function record(values, fields = {}) {
    return JSON.stringify({
        version: 1, ownerId: 'A', styleId: 'style-A', revision: 1, legacyMigrated: true, values, ...fields,
    });
}

function storage(data) {
    return {
        getItem: key => data.get(key) ?? null,
        setItem: (key, value) => data.set(key, value),
        removeItem: key => data.delete(key),
    };
}

async function open(data, { capabilities = capability, current = () => true, retention, apply,
    session = { ownerId: 'A', styleId: 'style-A', generation: 1 } } = {}) {
    const bridge = createSettingsBridge({
        session, capabilities, retention, isCurrent: current, apply,
        storage: storage(data),
    });
    await bridge.initialize();
    return bridge;
}

const snapshot = bridge => bridge.reader.getSnapshot();
const appearance = bridge => ({ scope: 'appearance', expectedRevision: snapshot(bridge).revisions.appearance });
const save = (bridge, values) => bridge.writer.commit({ ...appearance(bridge), values });
const active = (bridge, id) => snapshot(bridge).effective[id];

test('an explicit Sidebar overrides inherited Cinematic and field reset defers only that screen', async () => {
    const overrides = Object.fromEntries(ids.slice(1).map(id => [id, 'quick-browse']));
    const data = new Map([[key, record({ [legacy]: 'cinematic', ...overrides })]]);
    let bridge = await open(data);
    assert.equal(active(bridge, home), 'cinematic');
    assert.equal(active(bridge, live), 'quick-browse');
    assert.ok((await save(bridge, { [home]: 'sidebar' })).ok);
    assert.equal(active(bridge, home), 'cinematic');
    assert.deepEqual(snapshot(bridge).pending, [home]);
    bridge = await open(data);
    assert.equal(active(bridge, home), 'sidebar');
    assert.ok((await bridge.writer.resetPreference({ ...appearance(bridge), id: home })).ok);
    assert.deepEqual(snapshot(bridge).saved, { [legacy]: 'cinematic', ...overrides });
    assert.equal(active(bridge, home), 'sidebar');
    assert.deepEqual(snapshot(bridge).pending, [home]);
    bridge.activatePending(live);
    assert.equal(active(bridge, home), 'sidebar');
    bridge.activatePending(home);
    assert.equal(active(bridge, home), 'cinematic');
    assert.equal(active(bridge, live), 'quick-browse');
});

test('a disabled appearance write preserves the independent choices for re-enable', async () => {
    const data = new Map([[key, record({ [legacy]: 'cinematic', [home]: 'sidebar', [live]: 'quick-browse' })]]);
    const disabled = await open(data, { capabilities: { [legacy]: true, [accent]: true } });
    assert.equal(active(disabled, legacy), 'cinematic');
    assert.ok((await save(disabled, { [accent]: 'teal' })).ok);
    const enabled = await open(data);
    assert.equal(active(enabled, home), 'sidebar');
    assert.equal(active(enabled, live), 'quick-browse');
    assert.equal(active(enabled, ids[2]), 'cinematic');
});

test('section reset reviews concrete resulting values and stages each changed target until its own activation', async () => {
    const data = new Map([[key, record({ [legacy]: 'cinematic', [home]: 'quick-browse', [live]: 'sidebar' })]]);
    const bridge = await open(data);
    const request = { ...appearance(bridge), section: 'appearance' };
    const before = data.get(key);
    const plan = bridge.reader.getResetPlan(request);
    assert.ok(plan.ok);
    assert.equal(data.get(key), before);
    assert.deepEqual(plan.items.map(({ id, beforeValue, afterValue }) => [id, beforeValue, afterValue]), [
        [home, 'quick-browse', 'sidebar'], [live, 'sidebar', 'sidebar'],
        ...ids.slice(2).map(id => [id, 'cinematic', 'sidebar']),
    ]);
    const reset = await bridge.writer.resetSection(request);
    assert.ok(reset.ok);
    assert.deepEqual(JSON.parse(data.get(key)).values, {});
    assert.deepEqual(snapshot(bridge).pending, [home, ...ids.slice(2)]);
    assert.equal(active(bridge, home), 'quick-browse');
    assert.equal(active(bridge, ids[2]), 'cinematic');
    bridge.activatePending();
    assert.deepEqual(snapshot(bridge).pending, [home, ...ids.slice(2)]);
    bridge.activatePending(ids[2]);
    assert.equal(active(bridge, ids[2]), 'sidebar');
    assert.equal(active(bridge, home), 'quick-browse');
});

test('the picker offers only concrete values and saves even an explicit match to inheritance', async () => {
    const data = new Map([[key, record({ [legacy]: 'cinematic' })]]);
    const bridge = await open(data, { capabilities: { ...capability, [legacy]: true } });
    const rows = bridge.reader.listSections().flatMap(section => section.items);
    assert.deepEqual(rows.map(item => item.id), ids);
    const item = rows.find(item => item.id === home);
    assert.deepEqual(item.allowed, styles);
    assert.equal(item.defaultValue, 'cinematic');
    const before = data.get(key);
    assert.equal(bridge.writer.preview({ ...appearance(bridge), values: { [home]: 'quick-browse' } }).error, 'delayed');
    assert.equal((await save(bridge, { [legacy]: 'quick-browse' })).error, 'unavailable');
    assert.equal((await save(bridge, { [home]: 'inherit' })).error, 'invalid-values');
    assert.equal(data.get(key), before);
    assert.ok((await save(bridge, { [home]: 'cinematic', [live]: 'cinematic' })).ok);
    assert.deepEqual(snapshot(bridge).pending, []);
    assert.equal(snapshot(bridge).saved[home], 'cinematic');
    assert.equal(snapshot(bridge).saved[live], 'cinematic');
});

test('all 729 explicit profiles resolve independently of the legacy fallback', () => {
    assert.deepEqual(SCREEN_STYLE_IDS, Object.fromEntries(screens.map((screen, index) => [screen, ids[index]])));
    assert.deepEqual(Object.keys(capability), ids);
    const { definitions } = createCatalog();
    assert.deepEqual(definitions.filter(d => ids.includes(d.id)).map(d => [d.id, d.owner, d.effectiveAt, d.allowed]),
        ids.map(id => [id, 'appearance', 'next', styles]));
    const profiles = ids.reduce(
        (prefixes, id) => prefixes.flatMap(prefix => styles.map(style => ({ ...prefix, [id]: style }))),
        [{}],
    );
    assert.equal(profiles.length, 729);
    for (const profile of profiles) {
        for (const fallback of styles) {
            assert.deepEqual(Object.fromEntries(ids.map(id => [id, resolveScreenStyle(profile[id], fallback)])), profile);
        }
    }
});

test('each of the 36 directed transitions waits for the corresponding screen alone', async () => {
    const density = 'browse.density';
    for (const id of ids) {
        for (const from of styles) {
            for (const to of styles.filter(style => style !== from)) {
                const data = new Map([[key, record({ [legacy]: from })]]);
                const bridge = await open(data, { capabilities: { ...capability, [density]: true } });
                const unrelated = ids.find(other => other !== id);
                assert.ok((await save(bridge, { [id]: to, [unrelated]: to, [density]: 4 })).ok);
                assert.equal(active(bridge, id), from);
                bridge.activatePending(id);
                assert.equal(active(bridge, id), to);
                assert.equal(active(bridge, unrelated), from);
                assert.equal(active(bridge, density), 6);
            }
        }
    }
});

test('partial capabilities inherit supported choices and keep recognized unavailable values saved', async () => {
    const unavailable = 'quick-browse';
    const capabilities = { ...capability, [home]: ['sidebar', 'cinematic'], [accent]: true };
    const values = { [legacy]: 'cinematic', [home]: unavailable, [live]: 'sidebar', [ids[2]]: 'invalid' };
    const data = new Map([[key, record(values)]]);
    const bridge = await open(data, { capabilities });
    assert.equal(active(bridge, home), 'cinematic');
    assert.equal(active(bridge, live), 'sidebar');
    assert.equal(active(bridge, ids[2]), 'cinematic');
    assert.equal(snapshot(bridge).saved[ids[2]], undefined);
    assert.equal(snapshot(bridge).saved[home], unavailable);
    assert.equal((await save(bridge, { [home]: unavailable, [accent]: 'teal' })).error, 'unavailable');
    const descriptor = createCatalog().definitions.find(d => d.id === home);
    assert.equal((await save(bridge, { [home]: descriptor.defaultValue })).error, 'invalid-values');
    assert.equal(bridge.reader.getSnapshot({ [home]: 'sidebar' }).effective[home], 'cinematic');
    assert.ok((await save(bridge, { [accent]: 'teal' })).ok);
    assert.equal(active(await open(data), home), unavailable);
    assert.equal(resolveScreenStyle('bad', unavailable, value => value === 'sidebar'), 'sidebar');
    assert.throws(() => createSettingsBridge({
        session: { ownerId: 'A', styleId: 'style-A', generation: 1 }, isCurrent: () => true,
        capabilities: { [home]: ['cinematic'] }, storage: storage(data),
    }), /safe default/);
});

test('reset review distinguishes inheriting targets from the active screen and omits the hidden field', async () => {
    const values = { [legacy]: 'cinematic' };
    const data = new Map([[key, record(values)]]);
    const bridge = await open(data, { retention: { donors: () => [], recover() {} }, capabilities: { ...capability, ...appStyleCapability } });
    const reset = { ...appearance(bridge), id: home };
    assert.deepEqual(bridge.account.resetItems('appearance', undefined, false).map(d => d.id), ids);
    assert.equal(bridge.appStyleEnabled, false);
    assert.equal(bridge.screenStyleEnabled(home), true);
    assert.equal(bridge.screenStyleEnabled(legacy), false);
    assert.equal(bridge.reader.getResetPlan({ ...reset, id: legacy }).error, 'unavailable');
    assert.equal((await bridge.writer.resetPreference({ ...reset, id: legacy })).error, 'unavailable');
    assert.ok((await save(bridge, { [home]: 'sidebar' })).ok);
    assert.equal(active(bridge, home), 'cinematic');
    assert.equal(bridge.reader.getResetPlan(reset).error, 'conflict');
    const plan = bridge.reader.getResetPlan({ ...appearance(bridge), id: home });
    assert.deepEqual(plan.items, [{ id: home, beforeValue: 'sidebar', afterValue: 'cinematic' }]);
    assert.ok([plan, plan.items, ...plan.items].every(Object.isFrozen));
    const resetAll = bridge.reader.getResetPlan(appearance(bridge));
    assert.ok(resetAll.changed);
    assert.ok(resetAll.items.every(item => item.afterValue === 'sidebar'));

    const hiddenOnly = await open(new Map([[key, record({ [legacy]: 'sidebar' })]]));
    assert.deepEqual(hiddenOnly.reader.getResetPlan(appearance(hiddenOnly)), { ok: true, changed: true, items: [] });
    assert.ok((await hiddenOnly.writer.resetPreferences(appearance(hiddenOnly))).ok);
    assert.deepEqual(snapshot(hiddenOnly).saved, {});
});

test('compatible disabled resets preserve hidden screen choices across a legacy-only and style-off binding', async () => {
    const values = { [legacy]: 'cinematic', [home]: 'sidebar', [live]: 'quick-browse', [accent]: 'teal' };
    const data = new Map([[key, record(values)]]);
    const legacyOnly = await open(data, { capabilities: appStyleCapability });
    assert.equal(legacyOnly.appStyleEnabled, true);
    assert.equal(legacyOnly.screenStyleEnabled(home), false);
    assert.equal(legacyOnly.reader.getResetPlan, undefined);
    assert.deepEqual(legacyOnly.reader.listSections()[0].items.map(item => item.id), [legacy]);
    assert.ok((await save(legacyOnly, { [legacy]: 'quick-browse' })).ok);
    const off = await open(data, { capabilities: { [accent]: true } });
    assert.equal(off.appStyleEnabled, false);
    assert.equal(off.screenStyleEnabled(home), false);
    assert.equal((await save(off, { [home]: 'quick-browse' })).error, 'unavailable');
    assert.ok((await off.writer.resetPreferences(appearance(off))).ok);
    assert.deepEqual(JSON.parse(data.get(key)).values, {
        [legacy]: 'quick-browse', [home]: 'sidebar', [live]: 'quick-browse',
    });
    const enabled = await open(data);
    assert.equal(active(enabled, home), 'sidebar');
    assert.equal(active(enabled, live), 'quick-browse');
    assert.equal(active(enabled, ids[2]), 'quick-browse');
});

test('full appearance reset writes one v1 record even when the independent account reset fails', async () => {
    const account = 'iptv_preferences.account.A';
    const accountBefore = record({ 'locale.language': 'ar' }, { styleId: undefined });
    const data = new Map([[key, record({ [legacy]: 'cinematic', [home]: 'quick-browse' })], [account, accountBefore]]);
    const writes = [];
    data.set = (name, value) => {
        writes.push(name);
        if (name === account) throw new Error('synthetic quota');
        Map.prototype.set.call(data, name, value);
    };
    const bridge = await open(data, { capabilities: { ...capability, 'locale.language': true } });
    const results = await Promise.all([
        bridge.writer.resetPreferences(appearance(bridge)),
        bridge.writer.resetPreferences({ scope: 'account', expectedRevision: snapshot(bridge).revisions.account }),
    ]);
    assert.ok(results[0].ok);
    assert.equal(results[1].error, 'write-failed');
    assert.deepEqual(writes, [key, account]);
    assert.equal(data.get(account), accountBefore);
    assert.deepEqual(JSON.parse(data.get(key)), JSON.parse(record({}, { revision: 2 })));
    assert.equal(active(bridge, home), 'quick-browse');
    assert.deepEqual(snapshot(bridge).pending, ids);
    bridge.activatePending(home);
    assert.equal(active(bridge, home), 'sidebar');
});

test('unreadable envelopes lock writes while enabled routes can read safe Sidebar', async () => {
    for (const [raw, error] of [['{', 'corrupt'], [record({}, { version: 2 }), 'newer-schema'],
        [record({}, { ownerId: 'B' }), 'owner-mismatch'], [record({}, { styleId: 'style-B' }), 'owner-mismatch']]) {
        const data = new Map([[key, raw]]);
        const bridge = await open(data);
        assert.equal(bridge.screenStyleEnabled(home), true);
        assert.equal(snapshot(bridge).errors.appearance, error);
        assert.equal(active(bridge, home), 'sidebar');
        assert.deepEqual(bridge.reader.listSections(), []);
        assert.equal(bridge.reader.getResetPlan(appearance(bridge)).error, error);
        assert.equal((await save(bridge, { [home]: 'quick-browse' })).error, error);
        assert.equal(data.get(key), raw);
    }
});

test('queued and competing saves obey revision, quota and generation checks', async () => {
    let current = true;
    const data = new Map([[key, record({ [legacy]: 'cinematic' })]]);
    const bridge = await open(data, { current: () => current });
    const competing = await open(data);
    const outcomes = await Promise.all([save(bridge, { [home]: 'sidebar' }), save(bridge, { [live]: 'quick-browse' })]);
    assert.ok(outcomes[0].ok);
    assert.equal(outcomes[1].error, 'conflict');
    assert.equal((await save(competing, { [home]: 'quick-browse' })).error, 'conflict');
    const before = data.get(key);
    data.set = () => { throw new Error('synthetic quota'); };
    assert.equal((await save(bridge, { [live]: 'quick-browse' })).error, 'write-failed');
    assert.equal(snapshot(bridge).saved[live], undefined);
    assert.deepEqual(snapshot(bridge).pending, [home]);
    const stale = save(bridge, { [live]: 'quick-browse' });
    current = false;
    assert.equal((await stale).error, 'stale-session');
    assert.equal(bridge.activatePending(home).error, 'stale-session');
    assert.equal(data.get(key), before);
});

test('retention restores only the matching owner and expiry purges the same v1 layout record', async () => {
    const donor = { ownerId: 'synthetic-owner-A', styleId: 'synthetic-style-A', sourceId: 'synthetic-source-A',
        activationId: 'synthetic-active-A', generation: 1 };
    const donorKey = 'iptv_appearance.' + donor.styleId;
    const donorValues = { [legacy]: 'quick-browse', [home]: 'cinematic', [accent]: 'blue' };
    const recipientValues = { [legacy]: 'cinematic', [home]: 'sidebar', [accent]: 'teal' };
    const data = new Map([[key, record(recipientValues)], [donorKey, record(donorValues, donor)],
        [ACCOUNT_DIRECTORY, JSON.stringify({ version: 1, owners: [{ identity: donor }] })]]);
    let now = 1000;
    const retention = createAccountRetention({
        clock: () => now, port: createDataActions({ storage: storage(data), removeCredentials: () => true }),
    });
    const firstDeadline = retention.begin(donor).deadline;
    assert.equal(firstDeadline - now, RETENTION_MS);
    assert.ok(retention.recover().ok);
    assert.equal((await open(data, { session: donor, current: () => retention.isEligible(donor) })).reader.getSnapshot().ready, false);
    const returned = { ...donor, activationId: 'synthetic-return-A', generation: 2 };
    now = firstDeadline - 1;
    assert.ok(retention.admit(returned).activate());
    assert.equal(active(await open(data, { session: returned, current: () => retention.isEligible(returned) }), home), 'cinematic');

    const deadline = retention.begin(returned).deadline;
    assert.ok(retention.recover().ok);
    const disabled = await open(data, { capabilities: { [accent]: true, ...appStyleCapability }, retention });
    const { appearanceLibrary: library } = disabled;
    const [card] = library.list();
    assert.deepEqual(library.preview(card.id).values, { [accent]: 'blue' });
    assert.ok((await library.copy()).ok);
    assert.deepEqual(snapshot(await open(data)).saved, { ...recipientValues, [accent]: 'blue' });
    assert.deepEqual(JSON.parse(data.get(donorKey)).values, donorValues);
    assert.ok(library.canUndo());
    assert.ok((await library.undo()).ok);
    assert.deepEqual(snapshot(await open(data)).saved, recipientValues);
    assert.ok(library.preview(library.list()[0].id).ok);
    now = deadline;
    assert.equal(retention.admit({ ...returned, activationId: 'synthetic-late-A', generation: 3 }).expired(), true);
    assert.equal((await library.copy()).error, 'source-unavailable');
    assert.equal(data.has(donorKey), false);
    assert.deepEqual(snapshot(await open(data)).saved, recipientValues);
});

test('legacy-only section and full resets defer the legacy layout and preserve all six overrides', async () => {
    const overrides = Object.fromEntries(ids.map(id => [id, 'quick-browse']));
    for (const [operation, fields] of [['resetSection', { section: 'appearance' }], ['resetPreferences', {}]]) {
        const data = new Map([[key, record({ [legacy]: 'cinematic', ...overrides })]]);
        const bridge = await open(data, { capabilities: appStyleCapability });
        assert.ok((await bridge.writer[operation]({ ...appearance(bridge), ...fields })).ok);
        assert.equal(active(bridge, legacy), 'cinematic');
        assert.deepEqual(snapshot(bridge).pending, [legacy]);
        assert.deepEqual(snapshot(bridge).saved, overrides);
        bridge.activatePending(legacy);
        assert.equal(active(bridge, legacy), 'sidebar');
        assert.deepEqual(snapshot(await open(data)).saved, overrides);
    }
});

test('a failed screen effect keeps its saved target pending through unrelated activation', async () => {
    let deny = true;
    const data = new Map([[key, record({ [legacy]: 'cinematic' })]]);
    const bridge = await open(data, { apply: values => !deny || values[home] !== 'quick-browse' });
    assert.ok((await save(bridge, { [home]: 'quick-browse', [live]: 'sidebar' })).ok);
    assert.equal(bridge.activatePending(home).error, 'effect-failed');
    assert.equal(active(bridge, home), 'cinematic');
    assert.deepEqual(snapshot(bridge).pending, [home, live]);
    assert.ok(bridge.activatePending(live).ok);
    assert.equal(active(bridge, live), 'sidebar');
    assert.deepEqual(snapshot(bridge).pending, [home]);
    deny = false;
    assert.ok(bridge.activatePending(home).ok);
    assert.equal(active(bridge, home), 'quick-browse');
    assert.deepEqual(snapshot(bridge).pending, []);
});

test('a conflicting appearance copy notifies subscribers of only the adopted external changes', async () => {
    const donor = { ownerId: 'B', styleId: 'style-B', generation: 1 };
    const data = new Map([
        [key, record({ [home]: 'cinematic' })],
        ['iptv_appearance.style-B', record({ [accent]: 'blue' }, donor)],
    ]);
    const retention = { donors: () => [donor], recover() {} };
    const capabilities = { ...capability, [accent]: true };
    const recipient = await open(data, { capabilities, retention });
    const other = await open(data, { capabilities });
    const library = recipient.appearanceLibrary;
    const events = [];
    let shown = active(recipient, accent);
    recipient.reader.subscribe(event => {
        shown = active(recipient, accent);
        events.push(event);
    });
    assert.ok(library.preview(library.list()[0].id).ok);
    let writes = 0;
    data.set = (key, value) => {
        writes++;
        Map.prototype.set.call(data, key, value);
    };
    assert.ok((await save(other, { [accent]: 'teal', [home]: 'quick-browse' })).ok);
    const external = data.get(key);
    assert.equal((await library.copy()).error, 'conflict');
    assert.equal(data.get(key), external);
    assert.equal(writes, 1);
    assert.equal(library.canUndo(), false);
    assert.equal(shown, 'teal');
    assert.deepEqual(events, [{ scope: 'appearance', revision: 2, changedKeys: [accent, home] }]);
    assert.ok(Object.isFrozen(events[0]) && Object.isFrozen(events[0].changedKeys));
    assert.equal(active(recipient, home), 'cinematic');
    assert.deepEqual(snapshot(recipient).pending, [home]);
});

test('changed and no-op reset conflicts require a fresh plan using the other writer’s revision', async () => {
    for (const values of [{ [home]: 'cinematic' }, {}]) {
        const data = new Map([[key, record(values)]]);
        const reader = await open(data);
        const other = await open(data);
        const events = [];
        let disposedCalls = 0;
        const unsubscribe = reader.reader.subscribe(event => {
            events.push(event);
            unsubscribeLater();
        });
        const unsubscribeLater = reader.reader.subscribe(() => { disposedCalls++; });
        const request = { ...appearance(reader), id: home };
        assert.equal(reader.reader.getResetPlan(request).changed, home in values);
        assert.ok((await save(other, { [home]: 'quick-browse' })).ok);
        const external = data.get(key);
        assert.equal((await reader.writer.resetPreference(request)).error, 'conflict');
        assert.equal(data.get(key), external);
        assert.equal(snapshot(reader).revisions.appearance, 2);
        assert.equal(active(reader, home), values[home] ?? 'sidebar');
        assert.deepEqual(snapshot(reader).pending, [home]);
        assert.equal(reader.reader.getResetPlan(request).error, 'conflict');
        assert.equal((await reader.writer.resetPreference(request)).error, 'conflict');
        assert.deepEqual(events, [{ scope: 'appearance', revision: 2, changedKeys: [home] }]);
        assert.equal(disposedCalls, 0);
        unsubscribe();

        const refreshed = { ...appearance(reader), id: home };
        assert.deepEqual(reader.reader.getResetPlan(refreshed).items, [{
            id: home, beforeValue: 'quick-browse', afterValue: 'sidebar',
        }]);
        assert.ok((await reader.writer.resetPreference(refreshed)).ok);
        assert.deepEqual(JSON.parse(data.get(key)).values, {});
        assert.equal(events.length, 1);
        assert.equal(disposedCalls, 0);
    }
});

test('conflict refresh does not publish an invalid, denied, older or stale read', async () => {
    for (const replacement of ['{', record({ [home]: 'quick-browse' }), new Error('storage denied'), undefined]) {
        const data = new Map([[key, record({}, { revision: 3 })]]);
        let current = true;
        const bridge = await open(data, { current: () => current });
        const events = [];
        bridge.reader.subscribe(event => events.push(event));
        assert.ok((await save(await open(data), { [home]: 'cinematic' })).ok);
        const external = data.get(key);
        let reads = 0;
        data.get = name => {
            if (++reads === 2) {
                if (replacement instanceof Error) throw replacement;
                if (replacement !== undefined) return replacement;
                current = false;
            }
            return Map.prototype.get.call(data, name);
        };
        const result = await save(bridge, { [home]: 'sidebar' });
        assert.equal(reads, 2);
        assert.equal(result.error, replacement === undefined ? 'stale-session' : 'conflict');
        assert.equal(Map.prototype.get.call(data, key), external);
        assert.equal(snapshot(bridge).revisions.appearance, current ? 3 : undefined);
        assert.deepEqual(snapshot(bridge).saved, {});
        assert.deepEqual(events, []);
    }
});

test('a section reset clears an obsolete failed style target while retaining other pending screens', async () => {
    const data = new Map([[key, record({ [legacy]: 'cinematic', [home]: 'sidebar' })]]);
    const bridge = await open(data, { apply: values => values[home] !== 'cinematic' });
    assert.ok((await bridge.writer.resetPreference({ ...appearance(bridge), id: home })).ok);
    assert.equal(bridge.activatePending(home).error, 'effect-failed');
    assert.equal(snapshot(bridge).effectStatus, 'failed');
    assert.ok((await bridge.writer.resetSection({ ...appearance(bridge), section: 'appearance' })).ok);
    assert.equal(active(bridge, home), 'sidebar');
    assert.deepEqual(snapshot(bridge).pending, ids.slice(1));
    for (const id of ids.slice(1)) assert.ok(bridge.activatePending(id).ok);
    assert.deepEqual(snapshot(bridge).saved, {});
    assert.deepEqual(snapshot(bridge).pending, []);
    assert.equal(snapshot(bridge).effectStatus, 'applied');
});

test('retiring an obsolete target does not clear a genuine effect rollback failure', async () => {
    let deny = false;
    const data = new Map([[key, record({ [legacy]: 'cinematic', [home]: 'sidebar' })]]);
    const bridge = await open(data, { apply: () => !deny });
    assert.ok((await bridge.writer.resetPreference({ ...appearance(bridge), id: home })).ok);
    deny = true;
    assert.equal(bridge.activatePending(home).error, 'effect-failed');
    assert.equal(snapshot(bridge).effectStatus, 'rollback-failed');
    assert.ok((await bridge.writer.resetSection({ ...appearance(bridge), section: 'appearance' })).ok);
    assert.equal(snapshot(bridge).effectStatus, 'rollback-failed');
    assert.deepEqual(snapshot(bridge).pending, ids.slice(1));
    deny = false;
    assert.ok(bridge.activatePending(live).ok);
    assert.equal(snapshot(bridge).effectStatus, 'applied');
});
