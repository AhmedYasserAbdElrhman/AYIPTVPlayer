import { createCatalog, validSession } from '../../settings/index.js';

function failure(error) {
    return Object.freeze({ ok: false, error });
}

function record(revision, values, legacyMigrated) {
    return Object.freeze({ ok: true, revision, values: Object.freeze(values), legacyMigrated });
}

function addressKey(scope) {
    if (!validSession(scope)) return null;
    if (scope.kind === 'appearance') return 'iptv_appearance.' + scope.styleId;
    if (scope.kind === 'account') return 'iptv_preferences.account.' + scope.ownerId;
    return null;
}

function decode(raw, scope, catalog) {
    if (raw === null) return record(0, {}, false);
    let data;
    try {
        data = JSON.parse(raw);
    } catch {
        return failure('corrupt');
    }
    if (Number.isInteger(data?.version) && data.version > 1) return failure('newer-schema');
    if (data?.version !== 1 || !Number.isSafeInteger(data.revision) || data.revision < 1 ||
        !data.values || typeof data.values !== 'object' || Array.isArray(data.values) ||
        (data.legacyMigrated !== undefined && typeof data.legacyMigrated !== 'boolean')) {
        return failure('corrupt');
    }
    const expectedStyle = scope.kind === 'appearance' ? scope.styleId : undefined;
    if (data.ownerId !== scope.ownerId || data.styleId !== expectedStyle) {
        return failure('owner-mismatch');
    }
    return record(data.revision, catalog.clean(scope.kind, data.values), data.legacyMigrated === true);
}

/**
 * One app document serializes writes. No await between revision check and setItem.
 * Inject a Storage-like object or a thunk when acquiring the storage object can throw.
 */
export function createPreferencesStorage(storage, catalog = createCatalog()) {
    const getStore = typeof storage === 'function' ? storage : () => storage;

    function inspect(key, scope, current) {
        try {
            if (!current()) return { result: failure('stale-session') };
            const store = getStore();
            const raw = store.getItem(key);
            const result = current() ? decode(raw, scope, catalog) : failure('stale-session');
            return { store, result };
        } catch {
            return { result: failure('read-failed') };
        }
    }

    function read(scope, current) {
        const key = addressKey(scope);
        return key ? inspect(key, scope, current).result : failure('invalid-scope');
    }

    function write(scope, expectedRevision, values, current) {
        const key = addressKey(scope);
        if (!key) return failure('invalid-scope');
        if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0 ||
            expectedRevision === Number.MAX_SAFE_INTEGER) return failure('invalid-revision');
        if (!catalog.valid(scope.kind, values)) return failure('invalid-values');
        const { store, result: before } = inspect(key, scope, current);
        if (!before.ok) return before;
        if (before.revision !== expectedRevision) return failure('conflict');

        const data = {
            version: 1, revision: expectedRevision + 1, ownerId: scope.ownerId,
            values: catalog.clean(scope.kind, values), legacyMigrated: true,
        };
        if (scope.kind === 'appearance') data.styleId = scope.styleId;
        try {
            if (!current()) return failure('stale-session');
            store.setItem(key, JSON.stringify(data));
            return record(data.revision, data.values, true);
        } catch {
            return failure('write-failed');
        }
    }

    return Object.freeze({ read, write });
}

/** Same serialized representation and compare-before-write rules, no ambient store. */
export function createMemoryPreferences(map = new Map(), catalog) {
    return createPreferencesStorage({
        getItem: key => map.get(key) ?? null,
        setItem: (key, value) => map.set(key, value),
    }, catalog);
}
