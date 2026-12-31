import { validSession } from './ports.js';
import { acceptsPreferenceValue } from '../domain/definitions.js';
import { migrateLegacy } from '../domain/migrations.js';
import { resolveOverrides, resolvePreference } from '../domain/resolvePreference.js';
import { DEFAULT_SCREEN_STYLE, LEGACY_APP_STYLE_ID, isScreenStyleId, resolveScreenStyle } from '../domain/screenStylePolicy.js';

function failed(error) {
    return Object.freeze({ ok: false, error });
}

function availableSections(definitions, supports, defaults) {
    const sections = new Map();
    for (const d of definitions) {
        const allowed = d.allowed.filter(value => supports(d, value));
        if ((allowed.length < 2 && d.format !== 'categories') || !allowed.length || d.reset === 'preserve') continue;
        if (!sections.has(d.section)) sections.set(d.section, []);
        sections.get(d.section).push(Object.freeze({ ...d, defaultValue: defaults(d), allowed: Object.freeze(allowed) }));
    }
    return Object.freeze([...sections].map(([id, items]) => Object.freeze({
        id, items: Object.freeze(items.sort((a, b) => a.order - b.order)),
    })));
}

/** All state, including initialization, belongs to this bound generation. */
export function createPreferences({ catalog, session, isCurrent, repository, supports = () => false, apply }) {
    if (!validSession(session) || typeof isCurrent !== 'function' ||
        typeof repository?.read !== 'function' || typeof repository.write !== 'function') {
        throw new TypeError('Invalid preferences binding');
    }
    const { ownerId, styleId, generation } = session;
    const identity = Object.freeze({ ownerId, styleId, generation });
    const { definitions } = catalog;
    const empty = Object.freeze({});
    let defaults = Object.freeze(Object.fromEntries(definitions.map(d => [
        d.id, isScreenStyleId(d.id) ? DEFAULT_SCREEN_STYLE : d.defaultValue,
    ])));
    const enabledScreens = new Set(definitions
        .filter(d => isScreenStyleId(d.id) && capable(d, DEFAULT_SCREEN_STYLE))
        .map(d => d.id));
    const records = {};
    const errors = {};
    const listeners = new Set();
    const failedEffects = new Set();
    let initializing;
    let ready = false;
    let disposed = false;
    let queue = Promise.resolve();
    let writing = 0;
    let temporary = empty;
    let pending = Object.freeze([]);
    let confirmed = defaults;
    let effective = defaults;
    let effectStatus = 'applied';

    function current() {
        try {
            return !disposed && isCurrent(identity) === true;
        } catch {
            return false;
        }
    }

    function capable(d, value) {
        try {
            return supports(d, value) === true;
        } catch {
            return false;
        }
    }

    function hidden(d) {
        return enabledScreens.size > 0 && d.id === LEGACY_APP_STYLE_ID;
    }

    function supported(d, value) {
        return !hidden(d) && capable(d, value);
    }

    function screenTarget(d, override, legacy) {
        return resolveScreenStyle(override, legacy, value => supported(d, value));
    }

    function resetDefault(d, saved) {
        return isScreenStyleId(d.id) ? screenTarget(d, undefined, saved[LEGACY_APP_STYLE_ID]) : defaults[d.id];
    }

    for (const d of definitions) {
        if (!supported(d, defaults[d.id]) && d.allowed.some(value => supported(d, value))) {
            throw new TypeError('Available preference requires its safe default');
        }
    }

    // Restrict repository outcomes even when an asynchronous adapter throws.
    async function access(kind, values, guard = current) {
        const address = Object.freeze({ ...identity, kind });
        const fallback = values ? 'write-failed' : 'read-failed';
        if (!current()) return failed('stale-session');
        try {
            const result = values
                ? await repository.write(address, records[kind].revision, values, () => current() && guard())
                : await repository.read(address, current);
            if (!current()) return failed('stale-session');
            if (!result.ok) {
                const codes = ['conflict', 'corrupt', 'newer-schema', 'owner-mismatch', 'read-failed',
                    'write-failed', 'stale-session', 'invalid-revision', 'invalid-values', 'invalid-scope'];
                return failed(codes.includes(result.error) ? result.error : fallback);
            }
            if (!Number.isSafeInteger(result.revision) || result.revision < 0 ||
                (values && result.revision !== records[kind].revision + 1) ||
                !catalog.valid(kind, result.values)) return failed(fallback);
            return Object.freeze({
                ok: true, revision: result.revision, values: Object.freeze({ ...result.values }),
                legacyMigrated: result.legacyMigrated === true,
            });
        } catch {
            return failed(current() ? fallback : 'stale-session');
        }
    }

    function savedValues() {
        return Object.freeze({ ...records.appearance?.values, ...records.account?.values });
    }

    function resolve(saved = savedValues()) {
        const values = Object.fromEntries(definitions.map(d => [
            d.id, isScreenStyleId(d.id) ? screenTarget(d, saved[d.id], saved[LEGACY_APP_STYLE_ID])
                : resolvePreference(d, saved[d.id], defaults[d.id], supported),
        ]));
        // Filtering can invalidate a related pair even when its saved choices were valid.
        return { ...defaults, ...catalog.clean('appearance', values), ...catalog.clean('account', values) };
    }

    async function load(ui) {
        for (const kind of ['appearance', 'account']) {
            let result = await access(kind);
            if (!current()) return failed('stale-session');
            if (result.ok) {
                records[kind] = result;
                const migrated = migrateLegacy(result, kind, ui, definitions, supported);
                if (migrated) result = await access(kind, migrated);
                if (!current()) return failed('stale-session');
            }
            if (result.ok) records[kind] = result;
            else errors[kind] = result.error;
        }
        applyConfirmed(() => true);
        if (!current()) return failed('stale-session');
        ready = true;
        return Object.freeze({ ok: !Object.keys(errors).length, errors: Object.freeze(errors), effectStatus });
    }

    function initialize({ legacyUI } = {}) {
        if (!current()) return Promise.resolve(failed('stale-session'));
        if (!initializing) {
            const ui = legacyUI && {
                theme: legacyUI.theme, language: legacyUI.language, highContrast: legacyUI.highContrast,
            };
            initializing = load(ui);
        }
        return initializing;
    }

    function listSections() {
        if (!ready || !current()) return Object.freeze([]);
        const saved = savedValues();
        return availableSections(definitions.filter(d => !errors[d.owner]), supported, d => resetDefault(d, saved));
    }

    function listResetItems(section, { saved } = getSnapshot(), changedOnly = true) {
        if (!ready || !current()) return Object.freeze([]);
        return Object.freeze(definitions
            .filter(d => d.reset === 'default' && (section === 'all' || d.section === section) &&
                supported(d, defaults[d.id]) && (!changedOnly || saved[d.id] !== undefined))
            .map(d => Object.freeze({ ...d, defaultValue: resetDefault(d, saved) })));
    }

    function resetValues(request, operation) {
        const { scope, section, id } = request;
        const next = { ...records[scope].values };
        const targets = definitions.filter(d => d.owner === scope && d.reset === 'default' &&
            (operation === 'reset' || (operation === 'field' ? d.id === id : d.section === section)));
        if (!targets.length) return failed('invalid-section');
        if (operation === 'field' && hidden(targets[0])) return failed('unavailable');
        const changed = [];
        for (const d of targets) {
            const bulkStyleReset = operation !== 'field' && enabledScreens.size > 0 && (hidden(d) || isScreenStyleId(d.id));
            if (next[d.id] === undefined || (!bulkStyleReset && !supported(d, defaults[d.id]))) continue;
            delete next[d.id];
            changed.push(d.id);
        }
        if (!catalog.valid(scope, next)) return failed('invalid-values');
        return { ok: true, next, changed };
    }

    /**
     * Review a field, section or whole-scope reset without repository I/O.
     * Both values in each item are confirmed targets, independent of activation.
     * @param {{scope:'appearance'|'account', expectedRevision:number, id?:string, section?:string}} request
     */
    function getResetPlan(request) {
        const field = request?.id !== undefined ? 'id' : request?.section !== undefined ? 'section' : undefined;
        const input = capture(request, field);
        if (!input) return failed('invalid-values');
        const error = check(input);
        if (error) return error;
        const operation = field === 'id' ? 'field' : field === 'section' ? 'section' : 'reset';
        const result = resetValues(input, operation);
        if (!result.ok) return result;
        const otherScope = input.scope === 'appearance' ? 'account' : 'appearance';
        const before = resolve();
        const after = resolve({ ...records[otherScope]?.values, ...result.next });
        const items = definitions
            .filter(d => d.owner === input.scope && supported(d, defaults[d.id]) &&
                (result.changed.includes(d.id) || before[d.id] !== after[d.id]))
            .map(d => Object.freeze({ id: d.id, beforeValue: before[d.id], afterValue: after[d.id] }));
        return Object.freeze({ ok: true, changed: result.changed.length > 0, items: Object.freeze(items) });
    }

    function getSnapshot(overrides = empty) {
        if (!ready || !current()) return Object.freeze({
            ready: false, saved: empty, revisions: empty, effective: defaults, temporary: empty, errors: empty,
        });
        const revisions = Object.freeze(Object.fromEntries(
            Object.entries(records).map(([kind, record]) => [kind, record.revision]),
        ));
        const item = resolveOverrides(catalog, overrides, effective,
            (d, value) => !isScreenStyleId(d.id) && supported(d, value));
        const view = Object.keys(item).length ? Object.freeze({ ...effective, ...item }) : effective;
        return Object.freeze({
            ready, saved: savedValues(), revisions, effective: view, pending, errors, effectStatus,
            temporary: view === effective ? temporary : Object.freeze({ ...temporary, ...item }),
        });
    }

    function applyValues(values) {
        if (!current()) return false;
        try {
            return apply?.(values) !== false;
        } catch {
            return false;
        }
    }

    function applyConfirmed(activate, changedKeys) {
        const values = resolve();
        const delayed = new Set();
        for (const d of definitions) {
            // Unrelated commits must not retry a rejected effect or undo a successful preview.
            const activates = d.effectiveAt === 'next' && activate?.(d);
            const unrelated = changedKeys ? !changedKeys.includes(d.id) : activate && !activates;
            const superseded = isScreenStyleId(d.id) && values[d.id] === confirmed[d.id];
            if (unrelated && failedEffects.has(d.id) && !superseded) {
                if (isScreenStyleId(d.id)) delayed.add(d.id);
                values[d.id] = confirmed[d.id];
                continue;
            }
            if (d.effectiveAt === 'next' && !activates && values[d.id] !== confirmed[d.id]) {
                delayed.add(d.id);
                values[d.id] = confirmed[d.id];
                continue;
            }
            failedEffects.delete(d.id);
        }
        // A retained value can constrain another change. Keep a rejected pair together until retry.
        if (failedEffects.size) {
            for (const scope of ['account', 'appearance']) {
                const valid = catalog.clean(scope, values);
                for (const d of definitions) {
                    if (d.owner !== scope || valid[d.id] !== undefined) continue;
                    values[d.id] = confirmed[d.id];
                    failedEffects.add(d.id);
                }
            }
        }
        pending = Object.freeze([...delayed]);
        Object.freeze(values);
        temporary = empty;
        const changed = definitions.some(d => values[d.id] !== effective[d.id]);
        if ((ready && !changed && effectStatus === 'applied') || applyValues(values)) {
            confirmed = effective = values;
            effectStatus = failedEffects.size ? 'failed' : 'applied';
            return Object.freeze({ ok: true });
        }
        for (const d of definitions) {
            if (values[d.id] === confirmed[d.id]) continue;
            failedEffects.add(d.id);
            if (isScreenStyleId(d.id)) delayed.add(d.id);
        }
        pending = Object.freeze(definitions.filter(d => delayed.has(d.id)).map(d => d.id));
        effective = confirmed;
        effectStatus = applyValues(confirmed) ? 'failed' : 'rollback-failed';
        return failed('effect-failed');
    }

    /** Refresh a verified device default without committing an account preference. */
    function setDefault(id, value) {
        if (!current()) return failed('stale-session');
        if (!ready) return failed('not-ready');
        const definition = definitions.find(candidate => candidate.id === id);
        if (!definition || definition.reset !== 'default' || definition.effectiveAt !== 'now' ||
            !acceptsPreferenceValue(definition, value)) return failed('invalid-values');
        if (errors[definition.owner]) return failed(errors[definition.owner]);
        if (!supported(definition, value) && definition.allowed.some(candidate => supported(definition, candidate))) {
            return failed('unavailable');
        }
        if (defaults[id] === value) return Object.freeze({ ok: true });
        if (temporary !== empty) return failed('busy');
        defaults = Object.freeze({ ...defaults, [id]: value });
        return applyConfirmed(undefined, [id]);
    }

    function check({ scope, expectedRevision }) {
        if (!current()) return failed('stale-session');
        if (!ready) return failed('not-ready');
        if (!['account', 'appearance'].includes(scope)) return failed('invalid-scope');
        if (errors[scope]) return failed(errors[scope]);
        if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) return failed('invalid-revision');
        if (records[scope].revision !== expectedRevision) return failed('conflict');
    }

    function validate({ scope, values }) {
        if (!values || typeof values !== 'object' || Array.isArray(values) || !Object.keys(values).length ||
            !catalog.valid(scope, { ...records[scope].values, ...values })) return failed('invalid-values');
        for (const d of definitions) {
            if (values[d.id] !== undefined && !supported(d, values[d.id])) return failed('unavailable');
        }
    }

    // Bind identity once. Commands may carry only the requested scope and its inputs.
    function capture(request, field) {
        const allowed = ['scope', 'expectedRevision', field];
        if (!request || typeof request !== 'object' || Reflect.ownKeys(request).some(key => !allowed.includes(key))) {
            return null;
        }
        const input = { scope: request.scope, expectedRevision: request.expectedRevision };
        if (field === 'values') {
            const values = request.values;
            if (!values || typeof values !== 'object' || Array.isArray(values) ||
                Reflect.ownKeys(values).length !== Object.keys(values).length) return null;
            input.values = Object.freeze({ ...values });
        } else if (field) input[field] = request[field];
        return input;
    }

    function preview(request) {
        const input = capture(request, 'values');
        if (!input) return failed('invalid-values');
        const error = check(input) || validate(input);
        if (error) return error;
        if (writing) return failed('busy');
        const next = { ...confirmed, ...input.values };
        const clean = catalog.clean(input.scope, next);
        for (const d of definitions) {
            if (input.values[d.id] === undefined) continue;
            if (d.effectiveAt === 'next') return failed('delayed');
            if (d.consumer === 'browse-library') return failed('unavailable');
            if (clean[d.id] === undefined) return failed('invalid-values');
        }
        Object.freeze(next);
        if (!applyValues(next)) {
            if (!applyValues(effective)) effectStatus = 'rollback-failed';
            return failed('effect-failed');
        }
        temporary = input.values;
        effective = next;
        return Object.freeze({ ok: true });
    }

    function cancelPreview() {
        if (!current()) return failed('stale-session');
        if (temporary !== empty) {
            temporary = empty;
            effective = confirmed;
            if (!applyValues(confirmed)) {
                effectStatus = 'rollback-failed';
                return failed('effect-failed');
            }
            effectStatus = failedEffects.size ? 'failed' : 'applied';
        }
        return Object.freeze({ ok: true });
    }

    function retryEffects(activate) {
        if (!current()) return failed('stale-session');
        if (!ready) return failed('not-ready');
        if (writing || temporary !== empty) return failed('busy');
        return applyConfirmed(activate);
    }

    function subscribe(listener) {
        if (!disposed) listeners.add(listener);
        return () => listeners.delete(listener);
    }

    function publish(event) {
        for (const listener of [...listeners]) {
            if (!current()) break;
            if (!listeners.has(listener)) continue;
            try {
                listener(event);
            } catch {
                // A consumer cannot undo a durable save or block other consumers.
            }
        }
    }

    async function save(request, operation, guard) {
        const { scope, values } = request;
        const error = check(request);
        if (error) return error;
        const before = records[scope];
        const replacing = operation === 'replace' || operation === 'undo-replace';
        let next = { ...(replacing ? values : before.values) };
        let changed = [];
        if (replacing) {
            if (!guard()) return failed('stale-source');
            if (!catalog.valid(scope, next)) return failed('invalid-values');
            for (const d of definitions) {
                if (d.owner !== scope || next[d.id] === before.values[d.id]) continue;
                if (operation === 'replace' && !supported(d, next[d.id] ?? defaults[d.id])) return failed('unavailable');
                changed.push(d.id);
            }
        } else if (operation === 'commit') {
            const invalid = validate(request);
            if (invalid) return invalid;
            for (const d of definitions) {
                const previous = isScreenStyleId(d.id) ? next[d.id] : next[d.id] ?? defaults[d.id];
                if (values[d.id] === undefined || values[d.id] === previous) continue;
                next[d.id] = values[d.id];
                changed.push(d.id);
            }
        } else {
            const reset = resetValues(request, operation);
            if (!reset.ok) return reset;
            ({ next, changed } = reset);
        }
        const result = await access(scope, changed.length ? Object.freeze(next) : undefined, guard);
        if (!current()) return failed('stale-session');
        if (!result.ok || (!changed.length && result.revision !== before.revision)) {
            cancelPreview();
            if (!result.ok && result.error !== 'conflict') return result;
            if (scope === 'appearance' && enabledScreens.size) {
                // Refresh the review view after a conflict. The caller must confirm a new request.
                const latest = result.ok ? result : await access(scope);
                if (!current()) return failed('stale-session');
                if (latest.ok && latest.revision > before.revision) {
                    const externalChanges = definitions.filter(d => d.owner === scope &&
                        before.values[d.id] !== latest.values[d.id]).map(d => d.id);
                    records[scope] = latest;
                    applyConfirmed(undefined, externalChanges);
                    if (!current()) return failed('stale-session');
                    publish(Object.freeze({
                        scope, revision: latest.revision, changedKeys: Object.freeze(externalChanges),
                    }));
                }
            }
            return failed('conflict');
        }
        const event = Object.freeze({ scope, revision: result.revision, changedKeys: Object.freeze(changed) });
        if (changed.length) {
            records[scope] = result;
            applyConfirmed(undefined, changed);
            if (!current()) return failed('stale-session');
            publish(event);
        } else cancelPreview();
        const outcome = { ok: true, ...event, effectStatus };
        if (operation === 'replace') {
            // Only this successful copy can restore the exact validated record captured at its write.
            outcome.undo = () => enqueue({
                scope, expectedRevision: result.revision, values: before.values,
            }, 'undo-replace', current);
        }
        return Object.freeze(outcome);
    }

    // Capture scalar changes now. Validate against the latest confirmed revision at execution.
    function enqueue(request, operation, guard) {
        if (!current()) return Promise.resolve(failed('stale-session'));
        if (!ready) return Promise.resolve(failed('not-ready'));
        const input = capture(request, {
            commit: 'values', replace: 'values', 'undo-replace': 'values', field: 'id', section: 'section',
        }[operation]);
        if (!input) return Promise.resolve(failed('invalid-values'));
        writing++;
        const run = () => save(input, operation, guard);
        const result = queue.then(run, run).finally(() => { writing--; });
        queue = result;
        return result;
    }

    function dispose() {
        if (disposed) return;
        cancelPreview();
        listeners.clear();
        disposed = true;
    }

    return Object.freeze({
        initialize, getSnapshot, listSections, listResetItems, getResetPlan, preview, cancelPreview, subscribe, dispose, setDefault,
        retryEffects: () => retryEffects(),
        screenStyleEnabled: id => enabledScreens.has(id),
        appStyleEnabled: supported({ id: LEGACY_APP_STYLE_ID }, DEFAULT_SCREEN_STYLE),
        activatePending: id => retryEffects(definition =>
            id === undefined ? definition.owner === 'account' : definition.id === id),
        resetPreference: request => enqueue(request, 'field'),
        commit: request => enqueue(request, 'commit'),
        replaceAppearance: (expectedRevision, values, guard) =>
            enqueue({ scope: 'appearance', expectedRevision, values }, 'replace', guard),
        resetSection: request => enqueue(request, 'section'),
        resetPreferences: request => enqueue(request, 'reset'),
    });
}
