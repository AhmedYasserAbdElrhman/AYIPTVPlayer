import { capturePlaybackReference, matchesPlaybackReference, isMediaId, isMediaExtension } from './PlaybackReference.js';

const KEYS = Object.freeze({
    history: 'iptv_watch_history',
    progress: 'iptv_playback_progress',
    favourites: 'iptv_favourites',
    notifications: 'iptv_episode_notifications',
    recovery: 'iptv_suspended_playback',
});

export function clearLegacyAccountData(getStorage) {
    let storage;
    try { storage = getStorage(); } catch { return false; }
    let complete = true;
    for (const key of Object.values(KEYS)) {
        try {
            storage.removeItem(key);
            if (storage.getItem(key) != null) complete = false;
        } catch { complete = false; }
    }
    return complete;
}

export function hasUnretiredLegacyAccountData(storage) {
    return Object.values(KEYS).some(key => storage.getItem(key) !== null);
}

export const accountDataKey = ownerId => `iptv_account_data.${ownerId}`;
export const accountUpgradeKey = ownerId => `iptv_account_upgrade.${ownerId}`;

function verifyCollection(collection, input, cleaned) {
    if (collection === 'favourites') {
        return Array.isArray(input) && input.length === cleaned.length && input.every((item, i) => item.id === cleaned[i].id);
    }
    if (collection === 'progress') {
        return isObject(input) && Object.keys(input).length === Object.keys(cleaned).length;
    }
    if (collection === 'notifications') {
        return isObject(input) && isObject(input.subscriptions) && Array.isArray(input.results)
            && Object.keys(input.subscriptions).length === Object.keys(cleaned.subscriptions).length
            && Object.entries(input.subscriptions).every(([id, sub]) => {
                const safe = cleaned.subscriptions[id];
                return safe && safe.seriesId === String(sub.seriesId) && Array.isArray(sub.baselineEpisodeIds)
                    && safe.baselineEpisodeIds.length === sub.baselineEpisodeIds.length;
            })
            && input.results.length === cleaned.results.length;
    }
    return collection === 'recovery' && isObject(input);
}

const compositeId = /^(?:(?:live|movie|series):\d+|episode:\d+:\d+:\d+)$/;
const safeText = value => typeof value === 'string' && !/(?:https?:|\/\/|[?&](?:token|password|username|signature)=)/i.test(value)
    ? value.slice(0, 500) : '';
const safeNumber = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const number = value => safeNumber(value) ? value : 0;
const isObject = value => value && typeof value === 'object' && !Array.isArray(value);

export function scopedHistoryEntry(entry, session, connection) {
    const reference = capturePlaybackReference(entry, session, connection);
    return reference ? sanitizeHistoryEntry(entry, reference) : null;
}

/** Rehydrate a stored account reference without constructing a playback URL. */
export function readScopedHistoryEntry(entry, session) {
    if (!entry || !matchesPlaybackReference(entry.reference, entry, session)) return null;
    return sanitizeHistoryEntry(entry, entry.reference);
}

function sanitizeHistoryEntry(entry, reference) {
    return {
        id: entry.contentType === 'episode' ? 'series:' + reference.seriesId : reference.type + ':' + reference.mediaId,
        contentId: reference.mediaId, contentType: reference.type,
        name: safeText(entry.name), meta: safeText(entry.meta),
        seriesId: reference.seriesId, seriesName: safeText(entry.seriesName), season: reference.season,
        episodeIdx: Number.isSafeInteger(entry.episodeIdx) && entry.episodeIdx >= 0 ? entry.episodeIdx : null,
        ...(reference.type === 'episode' && Number.isSafeInteger(entry.episodeNumber) && entry.episodeNumber > 0 &&
            { episodeNumber: entry.episodeNumber }),
        lastWatchedAt: number(entry.lastWatchedAt), addedAt: number(entry.addedAt),
        reference: {
            ownerId: reference.ownerId, sourceId: reference.sourceId, type: reference.type,
            mediaId: reference.mediaId, extension: reference.extension,
            ...(reference.type === 'episode' && { seriesId: reference.seriesId, season: reference.season }),
        },
    };
}

function migrateHistory(input, session, connection) {
    const records = new Map();
    let complete = true;
    for (const item of input) {
        const entry = item && scopedHistoryEntry(item, session, connection);
        const legacyEpisodeId = entry?.contentType === 'episode'
            ? `episode:${entry.seriesId}:${entry.season}:${entry.contentId}` : null;
        if (!entry || (Object.prototype.hasOwnProperty.call(item, 'id') &&
            (typeof item.id !== 'string' || (item.id !== entry.id && item.id !== legacyEpisodeId)))) {
            complete = false;
            continue;
        }
        const prior = records.get(entry.id);
        if (!prior) {
            records.set(entry.id, entry);
            continue;
        }
        complete = false;
        const seasonOrder = Number(entry.season ?? 0) - Number(prior.season ?? 0);
        const episodeOrder = (entry.episodeIdx ?? 0) - (prior.episodeIdx ?? 0);
        const order = seasonOrder || episodeOrder || entry.lastWatchedAt - prior.lastWatchedAt;
        if (order > 0) records.set(entry.id, { ...entry, lastWatchedAt: Math.max(entry.lastWatchedAt, prior.lastWatchedAt) });
        else prior.lastWatchedAt = Math.max(entry.lastWatchedAt, prior.lastWatchedAt);
    }
    return { complete, entries: Array.from(records.values()) };
}

function cleanProgress(value) {
    if (!isObject(value)) return {};
    return Object.fromEntries(Object.entries(value)
        .filter(([id, p]) => compositeId.test(id) && p && safeNumber(p.currentTime)
            && safeNumber(p.duration) && safeNumber(p.percentage) && safeNumber(p.updatedAt))
        .map(([id, { currentTime, duration, percentage, updatedAt }]) =>
            [id, { currentTime, duration, percentage, updatedAt }]));
}

function cleanFavourites(value) {
    if (!Array.isArray(value)) return [];
    return value.filter(f => f && ['live', 'movie', 'series'].includes(f.type)
        && typeof f.id === 'string' && f.id.startsWith(f.type + ':') && compositeId.test(f.id))
        .map(f => ({
            id: f.id, type: f.type, name: safeText(f.name),
            meta: f.type === 'series' ? '' : safeText(f.meta), addedAt: number(f.addedAt),
        }));
}

function cleanNotifications(value) {
    const subscriptions = Object.create(null);
    for (const s of Object.values(value?.subscriptions ?? {})) {
        if (!s || !isMediaId(s.seriesId)) continue;
        subscriptions[s.seriesId] = {
            seriesId: String(s.seriesId), seriesName: safeText(s.seriesName), subscribedAt: number(s.subscribedAt),
            baselineEpisodeIds: Array.isArray(s.baselineEpisodeIds) ? s.baselineEpisodeIds.filter(isMediaId).map(String) : [],
        };
    }
    const results = Array.isArray(value?.results) ? value.results.filter(result => result
        && isMediaId(result.seriesId) && subscriptions[result.seriesId]
        && isMediaId(result.episodeId) && isMediaId(result.season)
        && Number.isSafeInteger(result.episodeIdx) && result.episodeIdx >= 0
        && isMediaExtension(result.containerExtension)).map(r => ({
        seriesId: String(r.seriesId), seriesName: safeText(r.seriesName), episodeId: String(r.episodeId),
        episodeTitle: safeText(r.episodeTitle), season: String(r.season),
        episodeNum: number(r.episodeNum), episodeIdx: r.episodeIdx, containerExtension: r.containerExtension,
    })) : [];
    return { enabled: value?.enabled !== false, subscriptions, results,
        ...(Number.isSafeInteger(value?.lastSuccess) && value.lastSuccess >= 0 && { lastSuccess: value.lastSuccess }),
    };
}

function cleanChannelOutputs(values) {
    return Object.fromEntries(Object.entries(isObject(values) ? values : {}).filter(([id, output]) =>
        isMediaId(id) && Number(id) > 0 && ['hls', 'ts'].includes(output)));
}

const CLEANERS = {
    progress: cleanProgress, favourites: cleanFavourites, notifications: cleanNotifications,
    'live.channelOutput': cleanChannelOutputs,
};

export function readAccountData(storage, session) {
    const raw = storage.getItem(accountDataKey(session.ownerId));
    if (raw == null) return { version: 1, ownerId: session.ownerId, sourceId: session.sourceId, revision: 0, collections: {} };
    const value = JSON.parse(raw);
    if (value?.version !== 1 || value.ownerId !== session.ownerId || value.sourceId !== session.sourceId
        || !Number.isSafeInteger(value.revision) || value.revision < 1 || !isObject(value.collections)) {
        throw new Error('Account data unavailable');
    }
    return value;
}

/** Existing owners keep their verified episode switch as the reset baseline. */
export function initialEpisodeChecks(storage, session) {
    try {
        return readAccountData(storage, session).collections.notifications?.enabled !== false;
    } catch { return true; }
}

export function cleanAccountCollection(collection, value) {
    return CLEANERS[collection]?.(value) ?? value;
}

async function sha256(value) {
    const bytes = new TextEncoder().encode(value);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * The legacy snapshot is never copied. A journal holds sanitized collections and
 * digests of exact originals eligible for retirement. Legacy recovery is transient.
 */
export class AccountMigration {
    constructor({ storage, digest = sha256, proveLegacyKey = () => false }) {
        this._storage = storage;
        this._digest = digest;
        this._proveLegacyKey = proveLegacyKey;
    }

    async run({ session, connection, current, legacyVerified }) {
        const storage = this._storage;
        const journalKey = accountUpgradeKey(session.ownerId);
        const dataKey = accountDataKey(session.ownerId);
        const assertCurrent = () => { if (!current()) throw new Error(); };
        try {
            assertCurrent();
            const raw = storage.getItem(journalKey);
            const existing = readAccountData(storage, session);
            if (raw == null && (existing.revision || !legacyVerified)) return { ok: true, quarantined: [] };
            let journal = raw == null ? null : JSON.parse(raw);
            if (!journal) {
                journal = await this._stage(session, connection);
                assertCurrent();
                if (storage.getItem(journalKey) != null || readAccountData(storage, session).revision) throw new Error();
                const serialized = JSON.stringify(journal);
                storage.setItem(journalKey, serialized);
                if (storage.getItem(journalKey) !== serialized) throw new Error();
            }
            const { snapshot, retire, quarantined, journalDigest } = journal;
            if (snapshot?.version !== 1 || snapshot.ownerId !== session.ownerId
                || snapshot.sourceId !== session.sourceId || snapshot.revision !== 1 || !isObject(snapshot.collections)
                || !isObject(retire) || !Array.isArray(quarantined)) throw new Error();
            const serialized = JSON.stringify(snapshot);
            if (journalDigest !== await this._digest(JSON.stringify({ snapshot, retire, quarantined }))) throw new Error();
            assertCurrent();
            if (!readAccountData(storage, session).revision) {
                storage.setItem(dataKey, serialized);
                if (storage.getItem(dataKey) !== serialized) throw new Error();
            }
            if (storage.getItem(dataKey) !== serialized) throw new Error();
            for (const [collection, digest] of Object.entries(retire)) {
                if (!Object.prototype.hasOwnProperty.call(KEYS, collection)) throw new Error();
                const key = KEYS[collection];
                const value = storage.getItem(key);
                if (value == null) continue;
                const currentDigest = await this._digest(value);
                assertCurrent();
                if (storage.getItem(dataKey) !== serialized) throw new Error();
                if (digest === currentDigest && storage.getItem(key) === value) {
                    storage.removeItem(key);
                    if (storage.getItem(key) != null) throw new Error();
                } else if (!quarantined.includes(key)) quarantined.push(key);
            }
            assertCurrent();
            storage.removeItem(journalKey);
            if (storage.getItem(journalKey) != null) throw new Error();
            return { ok: true, quarantined };
        } catch {
            throw new Error('Account migration could not be completed');
        }
    }

    async _stage(session, connection) {
        const retire = {};
        const quarantined = [];
        const snapshot = { version: 1, ownerId: session.ownerId, sourceId: session.sourceId, revision: 1, collections: {} };
        for (const [collection, key] of Object.entries(KEYS)) {
            const raw = this._storage.getItem(key);
            if (raw == null) continue;
            let value;
            let complete;
            try {
                value = JSON.parse(raw);
                if (collection === 'history' && Array.isArray(value)) {
                    const converted = migrateHistory(value, session, connection);
                    complete = converted.complete;
                    snapshot.collections.history = converted.entries;
                } else if (this._proveLegacyKey({ session, key, raw }) === true) {
                    const cleaned = cleanAccountCollection(collection, value);
                    complete = verifyCollection(collection, value, cleaned);
                    if (complete && collection !== 'recovery') snapshot.collections[collection] = cleaned;
                }
            } catch { complete = false; }
            if (complete) retire[collection] = await this._digest(raw);
            else quarantined.push(key);
        }
        return { snapshot, retire, quarantined, journalDigest: await this._digest(JSON.stringify({ snapshot, retire, quarantined })) };
    }
}
