import { accountScope } from './AccountScope.js';
import {
    accountDataKey, accountUpgradeKey, cleanAccountCollection, readAccountData, retainsMigratedHistory,
} from './AccountMigration.js';

export function readCollection(name, fallback, unavailable = fallback) {
    return readCollectionRecord(name, fallback)?.value ?? unavailable;
}

export function readCollectionRecord(name, fallback) {
    const scope = accountScope();
    const session = scope?.capture();
    if (!session) return null;
    try {
        if (scope.storage.getItem(accountUpgradeKey(session.ownerId)) != null) return null;
        const data = readAccountData(scope.storage, session);
        const collection = data.collections[name] ?? fallback;
        if (!scope.isCurrent(session) || (Array.isArray(fallback) ? !Array.isArray(collection)
            : !collection || typeof collection !== 'object' || Array.isArray(collection))) return null;
        return { data, value: cleanAccountCollection(name, collection) };
    } catch { return null; }
}

export function writeCollection(name, value) {
    const scope = accountScope();
    const session = scope?.capture();
    if (!session) return false;
    try {
        if (scope.storage.getItem(accountUpgradeKey(session.ownerId)) != null) return false;
        const data = readAccountData(scope.storage, session);
        const collection = cleanAccountCollection(name, value);
        const key = accountDataKey(session.ownerId);
        const next = { ...data, revision: data.revision + 1, collections: { ...data.collections, [name]: collection } };
        if (name === 'history' && retainsMigratedHistory(data)) next.retainMigratedHistory = true;
        // Completion and clear may keep progress bytes identical while superseding a pending offer.
        if (name === 'progress' && data.legacyQuarantine && data.legacyProgressRecovered === undefined) {
            next.legacyProgressWriteRevision = next.revision;
        }
        const serialized = JSON.stringify(next);
        if (!scope.isCurrent(session) || data.revision === Number.MAX_SAFE_INTEGER) return false;
        scope.storage.setItem(key, serialized);
        return true;
    } catch { return false; }
}
