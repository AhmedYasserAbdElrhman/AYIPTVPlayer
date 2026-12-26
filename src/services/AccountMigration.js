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

const legacyText = value => typeof value === 'string' &&
    !/(?:[a-z]+:\/|\/\/|\\|%[a-f0-9]{2}|(?:password|passwd|secret|token|signature|username)\s*[:=]|(?:\/[^\/\s]+){3})/i.test(value);
const legacyArt = value => value === '' || (typeof value === 'string' &&
    /^https:\/\/image\.tmdb\.org\/t\/p\/(?:original|w[0-9]{2,4})\/[a-z0-9]{16,50}\.(?:jpe?g|png|webp)$/i.test(value));
const optional = (check, value) => value == null || check(value);
const fields = (value, allowed) => isObject(value) && Object.keys(value).every(key => allowed.includes(key));

function safeLegacyFavourites(value) {
    return Array.isArray(value) && value.every(item =>
        fields(item, ['id', 'type', 'name', 'meta', 'thumbnail', 'addedAt']) &&
        ['live', 'movie', 'series'].includes(item.type) &&
        (isMediaId(item.id) || (typeof item.id === 'string' && item.id.startsWith(item.type + ':') && compositeId.test(item.id))) &&
        optional(legacyText, item.name) && optional(legacyText, item.meta) &&
        optional(legacyArt, item.thumbnail) && optional(safeNumber, item.addedAt));
}

function safeLegacyProgress(value) {
    return isObject(value) && Object.entries(value).every(([id, item]) =>
        (compositeId.test(id) || isMediaId(id)) &&
        fields(item, ['currentTime', 'duration', 'percentage', 'updatedAt']) &&
        safeNumber(item.currentTime) && safeNumber(item.duration) && safeNumber(item.percentage) &&
        optional(safeNumber, item.updatedAt));
}

function safeLegacyHistory(value) {
    return Array.isArray(value) && value.every(item =>
        fields(item, ['id', 'contentId', 'contentType', 'url', 'thumbnail', 'name', 'meta', 'reference',
            'seriesId', 'seriesName', 'season', 'episodeIdx', 'episodeNumber', 'lastWatchedAt', 'addedAt']) &&
        ['live', 'movie', 'episode'].includes(item.contentType) && isMediaId(item.contentId) &&
        optional(id => typeof id === 'string' && compositeId.test(id), item.id) &&
        optional(isMediaId, item.seriesId) && optional(isMediaId, item.season) &&
        optional(safeNumber, item.episodeIdx) && optional(safeNumber, item.episodeNumber) &&
        optional(safeNumber, item.lastWatchedAt) && optional(safeNumber, item.addedAt) &&
        optional(legacyText, item.name) && optional(legacyText, item.meta) && optional(legacyText, item.seriesName) &&
        (item.url == null || item.url === '') && item.reference == null && optional(legacyArt, item.thumbnail));
}

const SAFE_QUARANTINE = {
    history: safeLegacyHistory,
    progress: safeLegacyProgress,
    favourites: safeLegacyFavourites,
    // Empty legacy notification state has no associations or external media addresses.
    notifications: value => fields(value, ['enabled', 'subscriptions', 'results', 'lastSuccess']) &&
        optional(flag => typeof flag === 'boolean', value.enabled) && optional(safeNumber, value.lastSuccess) &&
        fields(value.subscriptions, []) && Array.isArray(value.results) && value.results.length === 0,
};

/** Legacy bytes stay untouched and outside scoped readers. Unknown layouts fail closed. */
export const LEGACY_RECOVERY_REQUIRED = 'Legacy account data requires safe recovery';

export function legacyAccountDataStatus(storage, verifiedRetirements) {
    let quarantined = false;
    for (const [collection, key] of Object.entries(KEYS)) {
        const raw = storage.getItem(key);
        if (raw === null || verifiedRetirements?.get(key) === raw) continue;
        quarantined = true;
        try {
            if (!SAFE_QUARANTINE[collection]?.(JSON.parse(raw))) return 'unsafe';
        } catch { return 'unsafe'; }
    }
    return quarantined ? 'quarantined' : 'clear';
}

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
    constructor({ storage, digest = sha256, proveLegacyKey = () => false, guardQuarantine = false }) {
        this._storage = storage;
        this._digest = digest;
        this._proveLegacyKey = proveLegacyKey;
        this._guardQuarantine = guardQuarantine;
    }

    async run({ session, connection, current, legacyVerified, mayRecoverHistory = () => true }) {
        const storage = this._storage;
        const journalKey = accountUpgradeKey(session.ownerId);
        const dataKey = accountDataKey(session.ownerId);
        const assertCurrent = () => { if (!current()) throw new Error(); };
        try {
            assertCurrent();
            const pending = storage.getItem(journalKey);
            const existing = readAccountData(storage, session);
            let quarantined = [];
            const authorizeRepair = () => legacyVerified && mayRecoverHistory();
            if (pending !== null) {
                quarantined = await this._install(session, pending, assertCurrent, authorizeRepair);
            } else if (legacyVerified && existing.revision === 0) {
                const journal = await this._stage(session, connection, mayRecoverHistory);
                const raw = this._saveJournal(journalKey, dataKey, null, journal, assertCurrent);
                return { ok: true, quarantined: await this._install(session, raw, assertCurrent) };
            }

            // Before the credential envelope was bound, the old reader could add new history.
            // Only the first scoped revision is eligible. Scoped deletion and writes advance it.
            if (!legacyVerified) return { ok: true, quarantined };
            const base = storage.getItem(dataKey);
            const data = readAccountData(storage, session);
            const history = data.collections.history;
            const legacy = storage.getItem(KEYS.history);
            if (data.revision !== 1 || legacy === null || !Array.isArray(history) || history.length === 0 ||
                !history.every(entry => entry && JSON.stringify(readScopedHistoryEntry(entry, session)) === JSON.stringify(entry)) ||
                !mayRecoverHistory()) return { ok: true, quarantined };
            let input;
            try { input = JSON.parse(legacy); } catch { return { ok: true, quarantined }; }
            if (!Array.isArray(input)) return { ok: true, quarantined };
            const converted = migrateHistory(input, session, connection);
            if (!converted.complete) return { ok: true, quarantined };
            const ids = new Set(history.map(entry => entry.id));
            const additional = converted.entries.filter(entry => !ids.has(entry.id));
            const snapshot = { ...data, revision: data.revision + 1,
                collections: { ...data.collections, history: [...history, ...additional] } };
            const journal = {
                snapshot, retire: { history: await this._digest(legacy) },
                quarantined: quarantined.filter(key => key !== KEYS.history), baseDigest: await this._digest(base),
            };
            journal.journalDigest = await this._digest(JSON.stringify(journal));
            assertCurrent();
            if (storage.getItem(KEYS.history) !== legacy || !mayRecoverHistory()) throw new Error();
            const raw = this._saveJournal(journalKey, dataKey, base, journal, assertCurrent);
            return { ok: true, quarantined: await this._install(session, raw, assertCurrent, authorizeRepair) };
        } catch (error) {
            if (error?.message === LEGACY_RECOVERY_REQUIRED) throw error;
            throw new Error('Account migration could not be completed');
        }
    }

    _saveJournal(journalKey, dataKey, base, journal, assertCurrent) {
        const storage = this._storage;
        assertCurrent();
        if (storage.getItem(journalKey) !== null || storage.getItem(dataKey) !== base) throw new Error();
        const raw = JSON.stringify(journal);
        storage.setItem(journalKey, raw);
        if (storage.getItem(journalKey) !== raw) throw new Error();
        return raw;
    }

    async _install(session, journalRaw, assertCurrent, authorizeRepair) {
        const storage = this._storage;
        const journalKey = accountUpgradeKey(session.ownerId);
        const dataKey = accountDataKey(session.ownerId);
        const { journalDigest, ...journal } = JSON.parse(journalRaw);
        const { snapshot, retire, quarantined, baseDigest } = journal;
        if (snapshot?.version !== 1 || snapshot.ownerId !== session.ownerId
            || snapshot.sourceId !== session.sourceId || snapshot.revision !== (baseDigest === undefined ? 1 : 2)
            || !isObject(snapshot.collections) || !isObject(retire) || !Array.isArray(quarantined)
            || Object.keys(retire).some(key => !Object.prototype.hasOwnProperty.call(KEYS, key))
            || journalDigest !== await this._digest(JSON.stringify(journal))) throw new Error();

        const serialized = JSON.stringify(snapshot);
        const before = storage.getItem(dataKey);
        const checkJournal = () => {
            assertCurrent();
            if (baseDigest !== undefined && !authorizeRepair()) throw new Error();
            if (storage.getItem(journalKey) !== journalRaw) throw new Error();
        };
        const verifiedRetirements = new Map();
        for (const [collection, digest] of Object.entries(retire)) {
            const key = KEYS[collection];
            const value = storage.getItem(key);
            if (value === null) continue;
            if (digest === await this._digest(value) && storage.getItem(key) === value) {
                verifiedRetirements.set(key, value);
            } else if (!quarantined.includes(key)) quarantined.push(key);
        }
        const installing = before !== serialized;
        if (installing && (baseDigest === undefined ? before !== null : before === null ||
            baseDigest !== await this._digest(before))) throw new Error();
        checkJournal();
        if (storage.getItem(dataKey) !== before) throw new Error();
        if (this._guardQuarantine && legacyAccountDataStatus(storage, verifiedRetirements) === 'unsafe') {
            throw new Error(LEGACY_RECOVERY_REQUIRED);
        }
        if (installing) storage.setItem(dataKey, serialized);
        const checkInstalled = () => {
            checkJournal();
            if (storage.getItem(dataKey) !== serialized) throw new Error();
        };
        checkInstalled();
        for (const [key, value] of verifiedRetirements) {
            if (storage.getItem(key) === value) {
                storage.removeItem(key);
                if (storage.getItem(key) !== null) throw new Error();
            } else if (!quarantined.includes(key)) quarantined.push(key);
        }
        checkInstalled();
        storage.removeItem(journalKey);
        if (storage.getItem(journalKey) !== null) throw new Error();
        return quarantined;
    }

    async _stage(session, connection, mayRecoverHistory) {
        const retire = {};
        const quarantined = [];
        const snapshot = { version: 1, ownerId: session.ownerId, sourceId: session.sourceId, revision: 1, collections: {} };
        for (const [collection, key] of Object.entries(KEYS)) {
            const raw = this._storage.getItem(key);
            if (raw == null) continue;
            let value;
            let complete;
            const importHistory = collection === 'history' && mayRecoverHistory();
            try {
                value = JSON.parse(raw);
                if (importHistory && Array.isArray(value)) {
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
