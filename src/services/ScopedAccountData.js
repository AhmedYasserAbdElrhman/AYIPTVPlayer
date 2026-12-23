import { accountScope } from './AccountScope.js';
import { accountDataKey, accountUpgradeKey, cleanAccountCollection, readAccountData } from './AccountMigration.js';

export function readCollection(name, fallback, unavailable = fallback) {
    const scope = accountScope();
    const session = scope?.capture();
    if (!session) return unavailable;
    try {
        if (scope.storage.getItem(accountUpgradeKey(session.ownerId)) != null) return unavailable;
        const data = readAccountData(scope.storage, session);
        const collection = data.collections[name] ?? fallback;
        if (!scope.isCurrent(session) || (Array.isArray(fallback) ? !Array.isArray(collection)
            : !collection || typeof collection !== 'object' || Array.isArray(collection))) return unavailable;
        return cleanAccountCollection(name, collection);
    } catch { return unavailable; }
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
        const serialized = JSON.stringify(next);
        if (!scope.isCurrent(session) || data.revision === Number.MAX_SAFE_INTEGER) return false;
        scope.storage.setItem(key, serialized);
        return true;
    } catch { return false; }
}
