import { accountDataKey, accountUpgradeKey, cleanAccountCollection, readAccountData, readScopedHistoryEntry } from './AccountMigration.js';
import { invalidateViewingWrites } from './ViewingPrivacy.js';
import { homeArtworkKey } from '../integrations/settings/HomeArtworkStorage.js';

const types = {
    history: ['live', 'movie', 'series'],
    progress: ['movie', 'episode', 'series', 'live'],
    favourites: ['live', 'movie', 'series'],
};
const validId = /^(?:live|movie|series):\d+$|^episode:\d+:\d+:\d+$/;
const failure = error => ({ ok: false, error });

function matches(id, { scope, id: value }) {
    if (scope === 'all') return true;
    if (scope === 'item') return id === value;
    if (scope === 'series') return id === 'series:' + value || id?.startsWith('episode:' + value + ':');
    return id?.startsWith(value + ':');
}

function validTarget(kind, target) {
    if (!Object.prototype.hasOwnProperty.call(types, kind) || !target) return false;
    if (target.scope === 'all') return target.id === undefined;
    if (target.scope === 'type') return types[kind].includes(target.id);
    if (target.scope === 'item') return typeof target.id === 'string' && validId.test(target.id)
        && types[kind].includes(target.id.split(':')[0]);
    return kind === 'progress' && target.scope === 'series' && typeof target.id === 'string' && /^\d+$/.test(target.id);
}

export function createScopedViewingActions(scope, onChange) {
    const session = scope?.retention && scope.capture();
    if (!session) return null;
    const { storage } = scope;
    const dataKey = accountDataKey(session.ownerId);
    const markerKey = 'iptv_suspended_playback.' + session.ownerId;
    const current = () => scope.isCurrent(session);
    const reviewed = new WeakMap();

    function read(kind) {
        if (!current() || !Object.prototype.hasOwnProperty.call(types, kind) || storage.getItem(accountUpgradeKey(session.ownerId)) != null) {
            throw new Error('Viewing data unavailable');
        }
        const data = readAccountData(storage, session);
        const value = data.collections[kind] ?? (kind === 'progress' ? {} : []);
        const collection = kind === 'history' && Array.isArray(value)
            ? value.map(entry => readScopedHistoryEntry(entry, session))
            : cleanAccountCollection(kind, value);
        if (kind === 'progress' ? !value || typeof value !== 'object' || Array.isArray(value)
            || Object.keys(collection).length !== Object.keys(value).length
            : !Array.isArray(value) || collection.length !== value.length ||
                (kind === 'history' && collection.some((entry, index) => !entry || entry.id !== value[index].id))) {
            throw new Error('Invalid viewing data');
        }
        return { data, collection };
    }

    function entries(kind, collection) {
        if (kind === 'progress') {
            return Object.keys(collection).map(id => ({ id }));
        }
        return collection.map(item => ({ id: item.id, name: item.seriesName || item.name }));
    }

    function list(kind) {
        try {
            const { collection } = read(kind);
            return current() ? entries(kind, collection) : null;
        } catch { return null; }
    }

    function review(kind, target) {
        if (!validTarget(kind, target)) return null;
        try {
            const { data, collection } = read(kind);
            if (!current()) return null;
            const items = entries(kind, collection).filter(item => matches(item.id, target));
            const ticket = Object.freeze({ count: items.length });
            reviewed.set(ticket, { kind, target: { ...target }, revision: data.revision,
                ids: new Set(items.map(item => item.id)) });
            return ticket;
        } catch { return null; }
    }

    function discardMarker(kind, target) {
        if (kind === 'favourites') return true;
        const raw = storage.getItem(markerKey);
        if (raw == null) return true;
        let marker;
        try { marker = JSON.parse(raw); } catch { /* Discard a malformed owner-slot marker. */ }
        const id = kind === 'history' ? marker?.historyId : marker?.progressKey;
        if (kind === 'progress' && typeof marker?.historyId === 'string' && marker.historyId.startsWith('live:')) return true;
        if (validId.test(id) && !matches(id, target)) return true;
        if (!current()) return false;
        storage.removeItem(markerKey);
        return storage.getItem(markerKey) === null;
    }

    function remove(ticket) {
        const request = reviewed.get(ticket);
        if (!request || !current()) return failure('stale-session');
        const { kind, target, revision, ids } = request;
        let markerCleared = false;
        try {
            const { data, collection } = read(kind);
            if (data.revision !== revision) return failure('conflict');
            if (data.revision === Number.MAX_SAFE_INTEGER || !current()) return failure('remove-failed');
            // Invalidate producers before storage mutations whose outcome can be unreadable.
            if (kind !== 'favourites') invalidateViewingWrites(session, kind, target);
            if (!discardMarker(kind, target)) return failure('remove-failed');
            markerCleared = kind !== 'favourites';
            const remaining = kind === 'progress'
                ? Object.fromEntries(Object.entries(collection).filter(([id]) => !ids.has(id)))
                : collection.filter(item => !ids.has(item.id));
            if (!current()) return failure('stale-session');
            if (ticket.count) {
                if (kind !== 'progress') {
                    const key = homeArtworkKey(session.ownerId);
                    if (storage.getItem(key) !== null) storage.removeItem(key);
                    if (storage.getItem(key) !== null) return failure(markerCleared ? 'partial-remove' : 'remove-failed');
                }
                const next = JSON.stringify({
                    ...data, revision: revision + 1, collections: { ...data.collections, [kind]: remaining },
                });
                storage.setItem(dataKey, next);
                if (storage.getItem(dataKey) !== next) return failure(markerCleared ? 'partial-remove' : 'remove-failed');
            }
        } catch { return failure(markerCleared ? 'partial-remove' : 'remove-failed'); }
        if (!current()) return failure('stale-session');
        reviewed.delete(ticket);
        onChange?.(kind);
        return { ok: true, count: ticket.count };
    }

    return Object.freeze({ list, review, remove });
}
