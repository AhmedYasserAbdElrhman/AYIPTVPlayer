import { MIN_RESUME_SECONDS, PROGRESS_MAX_AGE_MS, resumePosition } from './PlaybackPolicy.js';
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

const COMPANION_KEYS = Object.entries(KEYS).filter(([collection]) => collection !== 'history');
const QUARANTINE_KIND = 'legacy-history-repair-quarantine-v1';
const isDigest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

export const accountDataKey = ownerId => `iptv_account_data.${ownerId}`;
export const accountUpgradeKey = ownerId => `iptv_account_upgrade.${ownerId}`;

export const HISTORY_RECENT_LIMIT = 50;
export const FAVOURITES_LIMIT = 100;

export function retainsMigratedHistory(data) {
    return data.legacyUpgradeComplete === true && (data.retainMigratedHistory === true ||
        (Array.isArray(data.collections.history) && data.collections.history.length > HISTORY_RECENT_LIMIT));
}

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
const sensitiveText = /(?:https?:|[a-z][a-z0-9+.-]*:\/|\/\/|\\|%[a-f0-9]{2}|\b(?:password|passwd|passcode|pwd|credentials?|secret|(?:access[-_ ]?|refresh[-_ ]?)?token|signature|username|authorization|api[-_ ]?key)\s*[:=]|\bbearer\s+\S|(?:\/[^\/\s]+){3})/i;
export function containsCredentialText(value, credentials) {
    return [credentials?.username, credentials?.password].some(secret => secret &&
        (value.trim() === secret || (secret.length >= 4 && value.includes(secret))));
}

const legacyText = (value, containsCredential) => typeof value === 'string' &&
    !sensitiveText.test(value) && !containsCredential?.(value);
const safeText = (value, containsCredential) => legacyText(value, containsCredential) ? value.slice(0, 500) : '';
const safeNumber = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const number = value => safeNumber(value) ? value : 0;
const isObject = value => value && typeof value === 'object' && !Array.isArray(value);
const legacyArt = value => value === '' || (typeof value === 'string' &&
    /^https:\/\/image\.tmdb\.org\/t\/p\/(?:original|w[0-9]{2,4})\/[a-z0-9]{16,50}\.(?:jpe?g|png|webp)$/i.test(value));
const optional = (check, value) => value == null || check(value);
const safeDisplay = (value, containsCredential) => value == null || legacyText(value, containsCredential);
const safeArtwork = (value, containsCredential) => value == null ||
    (legacyArt(value) && !containsCredential?.(value));
const fields = (value, allowed) => isObject(value) && Object.keys(value).every(key => allowed.includes(key));

function safeLegacyFavourites(value, containsCredential, opaqueArtwork = false) {
    return Array.isArray(value) && value.every(item =>
        (opaqueArtwork ? isObject(item) : fields(item, ['id', 'type', 'name', 'meta', 'thumbnail', 'addedAt'])) &&
        ['live', 'movie', 'series'].includes(item.type) &&
        (isMediaId(item.id) || (typeof item.id === 'string' && item.id.startsWith(item.type + ':') && compositeId.test(item.id))) &&
        safeDisplay(item.name, containsCredential) && safeDisplay(item.meta, containsCredential) &&
        (opaqueArtwork ? optional(value => typeof value === 'string', item.thumbnail) :
            safeArtwork(item.thumbnail, containsCredential)) && optional(safeNumber, item.addedAt));
}

function safeLegacyProgress(value) {
    return isObject(value) && Object.entries(value).every(([id, item]) =>
        (compositeId.test(id) || isMediaId(id)) &&
        fields(item, ['currentTime', 'duration', 'percentage', 'updatedAt']) &&
        safeNumber(item.currentTime) && safeNumber(item.duration) && safeNumber(item.percentage) &&
        optional(safeNumber, item.updatedAt));
}

function safeLegacyHistory(value, containsCredential) {
    return Array.isArray(value) && value.every(item =>
        fields(item, ['id', 'contentId', 'contentType', 'url', 'thumbnail', 'name', 'meta', 'reference',
            'seriesId', 'seriesName', 'season', 'episodeIdx', 'episodeNumber', 'lastWatchedAt', 'addedAt']) &&
        ['live', 'movie', 'episode'].includes(item.contentType) && isMediaId(item.contentId) &&
        optional(id => typeof id === 'string' && compositeId.test(id), item.id) &&
        optional(isMediaId, item.seriesId) && optional(isMediaId, item.season) &&
        optional(safeNumber, item.episodeIdx) && optional(safeNumber, item.episodeNumber) &&
        optional(safeNumber, item.lastWatchedAt) && optional(safeNumber, item.addedAt) &&
        safeDisplay(item.name, containsCredential) && safeDisplay(item.meta, containsCredential) && safeDisplay(item.seriesName, containsCredential) &&
        (item.url == null || item.url === '') && item.reference == null && safeArtwork(item.thumbnail, containsCredential));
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

function recognizableCompanion(collection, value, containsCredential) {
    switch (collection) {
        case 'favourites':
            return safeLegacyFavourites(value, containsCredential, true);
        case 'progress':
            return safeLegacyProgress(value);
        case 'notifications':
            return fields(value, ['enabled', 'subscriptions', 'results', 'lastSuccess']) &&
                optional(flag => typeof flag === 'boolean', value.enabled) && optional(safeNumber, value.lastSuccess) &&
                Array.isArray(value.results) && value.results.length === 0 && isObject(value.subscriptions) &&
                Object.entries(value.subscriptions).every(([id, sub]) =>
                    fields(sub, ['seriesId', 'seriesName', 'thumbnail', 'subscribedAt', 'baselineEpisodeIds']) &&
                    isMediaId(id) && String(sub.seriesId) === id && safeDisplay(sub.seriesName, containsCredential) &&
                    optional(art => typeof art === 'string', sub.thumbnail) && optional(safeNumber, sub.subscribedAt) &&
                    Array.isArray(sub.baselineEpisodeIds) && sub.baselineEpisodeIds.every(isMediaId));
        case 'recovery':
            return fields(value, ['savedAt', 'historyId', 'liveState', 'progressKey', 'currentTime',
                'replay', 'fromDetails', 'listPage', 'listState']) &&
                safeNumber(value.savedAt) && typeof value.historyId === 'string' && compositeId.test(value.historyId) &&
                (isObject(value.liveState) || (safeNumber(value.currentTime) &&
                    typeof value.progressKey === 'string' && compositeId.test(value.progressKey))) &&
                optional(isObject, value.replay) && optional(isObject, value.listState) &&
                optional(flag => typeof flag === 'boolean', value.fromDetails) &&
                optional(page => typeof page === 'string', value.listPage);
        default:
            return false;
    }
}

/** Legacy bytes stay untouched and outside scoped readers. Unknown layouts fail closed. */
export const LEGACY_RECOVERY_REQUIRED = 'Legacy account data requires safe recovery';

// JSON.parse accepts duplicate keys and exposes only the final value. Inspect keys separately
// after validating JSON grammar so earlier secret-bearing fields cannot be mistaken for harmless data.
function parseLegacyJson(raw) {
    const value = JSON.parse(raw);
    const tokens = /"(?:[^"\\]|\\[\s\S])*"|[{}\[\]]/g;
    const member = /\s*:/y;
    const stack = [];
    let match;
    while ((match = tokens.exec(raw))) {
        const [token] = match;
        if (token === '{') stack.push(new Set());
        else if (token === '[') stack.push(null);
        else if (token === '}' || token === ']') stack.pop();
        else {
            const keys = stack[stack.length - 1];
            member.lastIndex = tokens.lastIndex;
            if (keys && member.test(raw)) {
                const key = JSON.parse(token);
                if (keys.has(key)) throw new Error(LEGACY_RECOVERY_REQUIRED);
                keys.add(key);
            }
        }
    }
    return value;
}

export function legacyAccountDataStatus(storage, { verifiedRetirements, verifiedQuarantine, containsCredential } = {}) {
    let quarantined = false;
    for (const [collection, key] of Object.entries(KEYS)) {
        const raw = storage.getItem(key);
        if (raw === null || verifiedRetirements?.get(key) === raw) continue;
        quarantined = true;
        if (verifiedQuarantine?.get(key) === raw) continue;
        try {
            if (!SAFE_QUARANTINE[collection]?.(parseLegacyJson(raw), containsCredential)) return 'unsafe';
        } catch { return 'unsafe'; }
    }
    return quarantined ? 'quarantined' : 'clear';
}

/** Settled evidence is optional once the ordinary safety gate can admit the account. */
export function needsLegacyQuarantine(storage, data, containsCredential) {
    if (data.legacyQuarantine === undefined) return false;
    try {
        return data.legacyUpgradeComplete !== true || data.legacyUpgradeRevision !== undefined ||
            storage.getItem(accountUpgradeKey(data.ownerId)) !== null ||
            legacyAccountDataStatus(storage, { containsCredential }) === 'unsafe';
    } catch {
        throw new Error('Account migration could not be completed');
    }
}

export function scopedHistoryEntry(entry, session, connection,
    containsCredential = value => containsCredentialText(value, connection.credentials)) {
    const reference = capturePlaybackReference(entry, session, connection);
    return reference ? sanitizeHistoryEntry(entry, reference, containsCredential) : null;
}

/** Rehydrate a stored account reference without constructing a playback URL. */
export function readScopedHistoryEntry(entry, session, containsCredential) {
    if (!entry || !matchesPlaybackReference(entry.reference, entry, session)) return null;
    return sanitizeHistoryEntry(entry, entry.reference, containsCredential);
}

function sanitizeHistoryEntry(entry, reference, containsCredential) {
    return {
        id: entry.contentType === 'episode' ? 'series:' + reference.seriesId : reference.type + ':' + reference.mediaId,
        contentId: reference.mediaId, contentType: reference.type,
        name: safeText(entry.name, containsCredential), meta: safeText(entry.meta, containsCredential),
        seriesId: reference.seriesId, seriesName: safeText(entry.seriesName, containsCredential), season: reference.season,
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

function migrateHistory(input, session, connection, containsCredential) {
    const records = new Map();
    let complete = true;
    for (const item of input) {
        const entry = item && scopedHistoryEntry(item, session, connection, containsCredential);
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

function reconcileHistoryEntry(installed, incoming) {
    const recency = incoming.lastWatchedAt - installed.lastWatchedAt;
    let order = recency;
    if (incoming.contentType === 'episode') {
        const installedSeason = Number(installed.season);
        const incomingSeason = Number(incoming.season);
        if (!Number.isSafeInteger(installedSeason) || !Number.isSafeInteger(incomingSeason)) {
            throw new Error(LEGACY_RECOVERY_REQUIRED);
        }
        const seasonOrder = incomingSeason - installedSeason;
        const position = entry => entry.episodeIdx ?? (entry.episodeNumber ? entry.episodeNumber - 1 : null);
        const installedPosition = position(installed);
        const incomingPosition = position(incoming);
        const episodeOrder = installedPosition === null || incomingPosition === null ? 0 : incomingPosition - installedPosition;
        if (!seasonOrder && !episodeOrder && installed.contentId !== incoming.contentId) {
            throw new Error(LEGACY_RECOVERY_REQUIRED);
        }
        order = seasonOrder || episodeOrder || recency;
    }
    if (!order && installed.reference.extension !== incoming.reference.extension) {
        throw new Error(LEGACY_RECOVERY_REQUIRED);
    }
    return {
        ...(order > 0 ? incoming : installed),
        lastWatchedAt: Math.max(installed.lastWatchedAt, incoming.lastWatchedAt),
        addedAt: installed.addedAt || incoming.addedAt,
    };
}

function cleanProgress(value) {
    if (!isObject(value)) return {};
    return Object.fromEntries(Object.entries(value)
        .filter(([id, p]) => compositeId.test(id) && p && safeNumber(p.currentTime)
            && safeNumber(p.duration) && safeNumber(p.percentage) && safeNumber(p.updatedAt))
        .map(([id, { currentTime, duration, percentage, updatedAt }]) =>
            [id, { currentTime, duration, percentage, updatedAt }]));
}

function recoverableProgress(raw, existing, now) {
    if (!verifyCollection('progress', existing, cleanProgress(existing))) return null;
    const saved = parseLegacyJson(raw);
    if (!safeLegacyProgress(saved)) return null;
    const additions = {};
    for (const [id, position] of Object.entries(cleanProgress(saved))) {
        if (!id.startsWith('episode:') && !id.startsWith('movie:')) continue;
        if (position.updatedAt > now || now - position.updatedAt > PROGRESS_MAX_AGE_MS ||
            resumePosition(position) === null) continue;
        // A brief replay while the old position was hidden can leave just a few
        // seconds in the new account. Never replace an existing resume point.
        const prior = existing[id];
        if (prior && (prior.currentTime >= MIN_RESUME_SECONDS || prior.duration !== position.duration)) continue;
        additions[id] = position;
    }
    return Object.keys(additions).length ? additions : null;
}

function cleanFavourites(value, containsCredential) {
    if (!Array.isArray(value)) return [];
    return value.filter(f => f && ['live', 'movie', 'series'].includes(f.type)
        && typeof f.id === 'string' && f.id.startsWith(f.type + ':') && compositeId.test(f.id))
        .map(f => ({
            id: f.id, type: f.type, name: safeText(f.name, containsCredential),
            meta: f.type === 'series' ? '' : safeText(f.meta, containsCredential), addedAt: number(f.addedAt),
        }));
}

// Only the old FavouritesService writer's complete list is eligible. Artwork and
// Last Watched progress stay in the original slot, outside scoped data.
function recoveredFavourites(raw, data, containsCredential) {
    if (raw == null || data.legacyFavouritesRecovered !== undefined || data.revision === Number.MAX_SAFE_INTEGER) return null;
    const items = parseLegacyJson(raw);
    if (!Array.isArray(items) || !items.length || items.length > FAVOURITES_LIMIT || !items.every(item =>
        fields(item, ['id', 'type', 'name', 'meta', 'thumbnail', 'addedAt', 'progress']) &&
        legacyText(item.name, containsCredential) && legacyText(item.meta, containsCredential) &&
        typeof item.thumbnail === 'string' && safeNumber(item.addedAt) &&
        (!('progress' in item) || safeNumber(item.progress)))) return null;
    const incoming = cleanFavourites(items, containsCredential);
    if (incoming.length !== items.length || new Set(incoming.map(item => item.id)).size !== incoming.length) return null;
    const { favourites = [] } = data.collections;
    if (!verifyCollection('favourites', favourites, cleanFavourites(favourites)) ||
        favourites.length > FAVOURITES_LIMIT) return null;
    const existing = new Set(favourites.map(item => item.id));
    return [...favourites, ...incoming.filter(item => !existing.has(item.id))].slice(0, FAVOURITES_LIMIT);
}

function cleanNotifications(value, containsCredential) {
    const subscriptions = Object.create(null);
    for (const s of Object.values(value?.subscriptions ?? {})) {
        if (!s || !isMediaId(s.seriesId)) continue;
        subscriptions[s.seriesId] = {
            seriesId: String(s.seriesId), seriesName: safeText(s.seriesName, containsCredential), subscribedAt: number(s.subscribedAt),
            baselineEpisodeIds: Array.isArray(s.baselineEpisodeIds) ? s.baselineEpisodeIds.filter(isMediaId).map(String) : [],
        };
    }
    const results = Array.isArray(value?.results) ? value.results.filter(result => result
        && isMediaId(result.seriesId) && subscriptions[result.seriesId]
        && isMediaId(result.episodeId) && isMediaId(result.season)
        && Number.isSafeInteger(result.episodeIdx) && result.episodeIdx >= 0
        && isMediaExtension(result.containerExtension)).map(r => ({
        seriesId: String(r.seriesId), seriesName: safeText(r.seriesName, containsCredential), episodeId: String(r.episodeId),
        episodeTitle: safeText(r.episodeTitle, containsCredential), season: String(r.season),
        episodeNum: number(r.episodeNum), episodeIdx: r.episodeIdx, containerExtension: r.containerExtension,
    })) : [];
    return { enabled: value?.enabled !== false, subscriptions, results,
        ...(Number.isSafeInteger(value?.lastSuccess) && value.lastSuccess >= 0 && { lastSuccess: value.lastSuccess }),
    };
}

function recoveredNotifications(raw, data, containsCredential) {
    if (raw == null || data.legacyNotificationsRecovered !== undefined || data.revision === Number.MAX_SAFE_INTEGER) return null;
    const value = parseLegacyJson(raw);
    if (!recognizableCompanion('notifications', value, containsCredential) || !Object.keys(value.subscriptions).length) return null;
    const incoming = cleanNotifications(value, containsCredential);
    if (!verifyCollection('notifications', value, incoming)) return null;
    const existing = data.collections.notifications;
    if (existing === undefined) return incoming;
    if (!verifyCollection('notifications', existing, cleanNotifications(existing))) return null;
    // Keep the current account's check settings, results and any newer episode baselines.
    return { ...existing, subscriptions: { ...incoming.subscriptions, ...existing.subscriptions } };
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
    constructor({ storage, digest = sha256, proveLegacyKey = () => false, guardQuarantine = false,
        protect, unprotect }) {
        this._storage = storage;
        this._digest = digest;
        this._proveLegacyKey = proveLegacyKey;
        this._guardQuarantine = guardQuarantine;
        this._progressOffers = new WeakMap();
        this._protect = protect;
        this._unprotect = unprotect;
    }

    async run({ session, connection, current, legacyVerified, quarantineAnchor, mayRecoverHistory = () => true,
        containsCredential = value => containsCredentialText(value, connection.credentials) }) {
        const storage = this._storage;
        const journalKey = accountUpgradeKey(session.ownerId);
        const dataKey = accountDataKey(session.ownerId);
        const context = { session, connection, legacyVerified, mayRecoverHistory, containsCredential,
            journalKey, dataKey, quarantineAnchor,
            assertCurrent: () => { if (!current()) throw new Error(); } };
        try {
            context.assertCurrent();
            const pending = storage.getItem(journalKey);
            const existing = readAccountData(storage, session);
            let quarantined = [];
            if (pending !== null) {
                quarantined = await this._install(context, pending, { allowQuarantine: true });
            } else if (legacyVerified && existing.revision === 0) {
                const journal = await this._stage(context);
                const raw = await this._saveJournal(context, null, null, journal);
                quarantined = await this._install(context, raw);
            } else if (legacyVerified && existing.legacyQuarantine === undefined && this._eligibleHistoryBase(existing)) {
                this._validateSnapshot(existing, context);
                const base = storage.getItem(dataKey);
                const legacy = storage.getItem(KEYS.history);
                const converted = this._proveHistory(legacy, context);
                if (converted) {
                    const snapshot = this._mergeHistory(existing, converted, existing.revision + 1);
                    const journal = {
                        snapshot, retire: { history: await this._digest(legacy) },
                        quarantined: [], baseDigest: await this._digest(base),
                    };
                    const raw = await this._saveJournal(context, null, base, journal, legacy);
                    quarantined = await this._install(context, raw);
                }
            }

            context.assertCurrent();
            const dataRecord = storage.getItem(dataKey);
            const data = readAccountData(storage, session);
            if (data.legacyQuarantine !== undefined) parseLegacyJson(dataRecord);
            const verifiedQuarantine = this._guardQuarantine && needsLegacyQuarantine(storage, data, containsCredential)
                ? await this._readQuarantine(context, data) : null;
            context.assertCurrent();
            if (storage.getItem(dataKey) !== dataRecord) throw new Error();
            const pendingUpgrade = data.legacyUpgradeRevision === data.revision ||
                (legacyVerified && this._eligibleHistoryBase(data));
            const requiresHistoryPermission = pendingUpgrade && !!data.collections.history?.length;
            if (pendingUpgrade) this._validateSnapshot(data, context);
            if (requiresHistoryPermission && !mayRecoverHistory()) throw new Error(LEGACY_RECOVERY_REQUIRED);
            const slotsCurrent = verifiedQuarantine && (() => storage.getItem(KEYS.history) === null &&
                verifiedQuarantine.current() && storage.getItem(journalKey) === null);
            // Earlier upgrades settled history and favourites separately. Recover only
            // the exact slots verified for this owner, source and saved credentials.
            const originals = verifiedQuarantine && (pendingUpgrade || data.legacyUpgradeComplete === true)
                ? verifiedQuarantine.originals : null;
            const favourites = recoveredFavourites(originals?.get(KEYS.favourites), data, containsCredential);
            const notifications = recoveredNotifications(originals?.get(KEYS.notifications), data, containsCredential);
            // The protected snapshot proves which account may be asked. The old
            // progress records have no owner field, so never import them on login.
            const rawProgress = originals?.get(KEYS.progress);
            if (rawProgress != null && data.legacyProgressRecovered === undefined) {
                this._progressOffers.set(session, { rawProgress, slotsCurrent, token: data.legacyQuarantine });
            }
            const upgradeRecord = pendingUpgrade || favourites || notifications
                ? { dataRecord, pendingUpgrade, slotsCurrent, favourites, notifications } : null;
            return { ok: true, quarantined, upgradeRecord, requiresHistoryPermission,
                quarantineCurrent: slotsCurrent && (() => slotsCurrent() && storage.getItem(dataKey) === dataRecord) };
        } catch (error) {
            if (error?.message === LEGACY_RECOVERY_REQUIRED) throw error;
            throw new Error('Account migration could not be completed');
        }
    }

    /** Offer once per authenticated session. Only explicit owner confirmation may commit. */
    takeProgressRecovery(session, current) {
        const offer = this._progressOffers.get(session);
        if (!offer) return null;
        this._progressOffers.delete(session);
        const storage = this._storage;
        const key = accountDataKey(session.ownerId);
        const eligible = data => data.legacyUpgradeComplete === true && data.legacyProgressRecovered === undefined &&
            data.legacyQuarantine === offer.token && current() && offer.slotsCurrent();
        try {
            const data = readAccountData(storage, session);
            if (!eligible(data)) return null;
            const existing = data.collections.progress ?? {};
            const additions = recoverableProgress(offer.rawProgress, existing, Date.now());
            if (!additions) return null;
            return () => {
                try {
                    // Episode checks can update other collections while the dialog is open.
                    const latest = readAccountData(storage, session);
                    if (!eligible(latest) || latest.revision === Number.MAX_SAFE_INTEGER ||
                        JSON.stringify(latest.collections.progress ?? {}) !== JSON.stringify(existing)) return false;
                    const next = JSON.stringify({
                        ...latest, revision: latest.revision + 1, legacyProgressRecovered: true,
                        collections: { ...latest.collections, progress: { ...existing, ...additions } },
                    });
                    storage.setItem(key, next);
                    return storage.getItem(key) === next;
                } catch { return false; }
            };
        } catch { return null; }
    }

    finishLegacyUpgrade(session, upgradeRecord, current) {
        if (upgradeRecord === null) return;
        try {
            const storage = this._storage;
            const key = accountDataKey(session.ownerId);
            const { dataRecord, pendingUpgrade, slotsCurrent, favourites, notifications } = upgradeRecord;
            let data = readAccountData(storage, session);
            let expected = dataRecord;
            const unchanged = () => current() && (!slotsCurrent || slotsCurrent()) && storage.getItem(key) === expected;
            if (!unchanged()) throw new Error();
            if (pendingUpgrade) {
                if (!this._eligibleHistoryBase(data)) throw new Error();
                const { legacyUpgradeRevision, ...settled } = data;
                data = { ...settled, legacyUpgradeComplete: true };
                if (retainsMigratedHistory(data)) data.retainMigratedHistory = true;
                expected = JSON.stringify(data);
                storage.setItem(key, expected);
                if (storage.getItem(key) !== expected) throw new Error();
            }
            if (!favourites && !notifications) return;
            const next = JSON.stringify({
                ...data, revision: data.revision + 1,
                ...(favourites && { legacyFavouritesRecovered: true }),
                ...(notifications && { legacyNotificationsRecovered: true }),
                collections: { ...data.collections, ...(favourites && { favourites }), ...(notifications && { notifications }) },
            });
            if (!unchanged()) throw new Error();
            // Import and mark once in one write. Quota denial leaves the settled
            // account available and eligible for a retry on the next startup.
            try { storage.setItem(key, next); } catch { /* Check the actual outcome below. */ }
            const installed = storage.getItem(key);
            if (installed !== next && installed !== expected) throw new Error();
        } catch {
            throw new Error('Account migration could not be completed');
        }
    }

    _eligibleHistoryBase(data) {
        // The prior migrator emitted both empty variants. Scoped removal of existing
        // history advances an installed history revision, so it cannot produce this shape.
        const names = Object.keys(data.collections);
        const firstLegacyRevision = data.revision === 1 && (names.length === 0 ||
            (Array.isArray(data.collections.history) && (data.collections.history.length > 0 || names.length === 1)));
        return data.legacyUpgradeComplete !== true &&
            (data.revision === data.legacyUpgradeRevision || firstLegacyRevision);
    }

    _validateSnapshot(snapshot, { session, containsCredential }) {
        if (!fields(snapshot, ['version', 'ownerId', 'sourceId', 'revision', 'legacyUpgradeRevision',
            'legacyQuarantine', 'collections']) || snapshot.version !== 1 || snapshot.ownerId !== session.ownerId ||
            snapshot.sourceId !== session.sourceId || !Number.isSafeInteger(snapshot.revision) || snapshot.revision < 1 ||
            !isObject(snapshot.collections) ||
            (snapshot.legacyQuarantine !== undefined && typeof snapshot.legacyQuarantine !== 'string')) {
            throw new Error(LEGACY_RECOVERY_REQUIRED);
        }
        const history = snapshot.collections.history;
        if (history !== undefined && (!Array.isArray(history) || !history.every(entry => entry &&
            JSON.stringify(readScopedHistoryEntry(entry, session, containsCredential)) === JSON.stringify(entry)) ||
            new Set(history.map(entry => entry.id)).size !== history.length)) {
            throw new Error(LEGACY_RECOVERY_REQUIRED);
        }
        for (const [name, value] of Object.entries(snapshot.collections)) {
            if (name === 'history') continue;
            const clean = Object.prototype.hasOwnProperty.call(CLEANERS, name) && CLEANERS[name](value, containsCredential);
            if (!clean || JSON.stringify(clean) !== JSON.stringify(value)) throw new Error(LEGACY_RECOVERY_REQUIRED);
        }
    }

    _proveHistory(legacy, { session, connection, legacyVerified, mayRecoverHistory, containsCredential }) {
        if (legacy === null || !legacyVerified) return null;
        let input;
        try { input = parseLegacyJson(legacy); } catch { return null; }
        if (!Array.isArray(input)) return null;
        const converted = migrateHistory(input, session, connection, containsCredential);
        return converted.complete && mayRecoverHistory() ? converted.entries : null;
    }

    _mergeHistory(data, additional, revision, history = data.collections.history ?? []) {
        if (!Number.isSafeInteger(revision)) throw new Error();
        const entries = new Map(history.map(entry => [entry.id, entry]));
        for (const entry of additional) {
            const prior = entries.get(entry.id);
            entries.set(entry.id, prior ? reconcileHistoryEntry(prior, entry) : entry);
        }
        return { ...data, revision, legacyUpgradeRevision: revision, collections: {
            ...data.collections, history: [...entries.values()].sort((a, b) => b.lastWatchedAt - a.lastWatchedAt),
        } };
    }

    async _saveJournal({ journalKey, dataKey, assertCurrent, mayRecoverHistory }, prior, base, journal, legacy,
        inputsCurrent = () => true) {
        const storage = this._storage;
        const journalDigest = await this._digest(JSON.stringify(journal));
        assertCurrent();
        if ((journal.snapshot.collections.history?.length || 'history' in journal.retire) && !mayRecoverHistory()) {
            throw new Error(LEGACY_RECOVERY_REQUIRED);
        }
        if (storage.getItem(journalKey) !== prior || storage.getItem(dataKey) !== base ||
            (legacy !== undefined && storage.getItem(KEYS.history) !== legacy) || !inputsCurrent()) throw new Error();
        const raw = JSON.stringify({ ...journal, journalDigest });
        storage.setItem(journalKey, raw);
        if (storage.getItem(journalKey) !== raw) throw new Error();
        return raw;
    }

    async _readQuarantine({ session, quarantineAnchor }, data) {
        if (data.legacyQuarantine === undefined) return null;
        if (quarantineAnchor === undefined) throw new Error(LEGACY_RECOVERY_REQUIRED);
        const { ownerId, sourceId } = session;
        const proof = parseLegacyJson(await this._unprotect(data.legacyQuarantine));
        if (proof.kind !== QUARANTINE_KIND || proof.ownerId !== ownerId || proof.sourceId !== sourceId ||
            proof.anchor !== await this._digest(quarantineAnchor) || !Number.isSafeInteger(proof.revision) ||
            proof.revision < 2 || proof.revision > data.revision || !isDigest(proof.history) || !isDigest(proof.retirement) ||
            !fields(proof.slots, COMPANION_KEYS.map(([name]) => name))) throw new Error(LEGACY_RECOVERY_REQUIRED);
        if (data.legacyUpgradeRevision !== undefined && (data.legacyUpgradeRevision !== proof.revision ||
            proof.history !== await this._digest(JSON.stringify(data.collections.history)))) {
            throw new Error(LEGACY_RECOVERY_REQUIRED);
        }
        const originals = new Map();
        for (const [collection, key] of COMPANION_KEYS) {
            const value = this._storage.getItem(key);
            const expected = proof.slots[collection];
            if (value === null ? expected !== null : !isDigest(expected) || await this._digest(value) !== expected) {
                throw new Error(LEGACY_RECOVERY_REQUIRED);
            }
            originals.set(key, value);
        }
        const current = () => [...originals].every(([key, value]) => this._storage.getItem(key) === value);
        if (!current()) throw new Error(LEGACY_RECOVERY_REQUIRED);
        return { originals, current, retirement: proof.retirement };
    }

    async _protectQuarantine(context, revision, history, retirement) {
        const { session, quarantineAnchor, containsCredential } = context;
        const slots = {};
        const originals = new Map();
        for (const [collection, key] of COMPANION_KEYS) {
            const value = this._storage.getItem(key);
            if (value !== null && !recognizableCompanion(collection, parseLegacyJson(value), containsCredential)) {
                throw new Error(LEGACY_RECOVERY_REQUIRED);
            }
            slots[collection] = value === null ? null : await this._digest(value);
            originals.set(key, value);
        }
        const token = await this._protect(JSON.stringify({
            kind: QUARANTINE_KIND, ownerId: session.ownerId, sourceId: session.sourceId,
            anchor: await this._digest(quarantineAnchor), revision,
            history: await this._digest(JSON.stringify(history)), retirement, slots,
        }));
        return { token, current: () => [...originals].every(([key, value]) => this._storage.getItem(key) === value) };
    }

    async _install(context, journalRaw, { allowRestage = true, allowQuarantine = false } = {}) {
        const { session, legacyVerified, mayRecoverHistory, containsCredential, journalKey, dataKey, assertCurrent } = context;
        const storage = this._storage;
        const { journalDigest, ...journal } = parseLegacyJson(journalRaw);
        const { snapshot, retire, quarantined, baseDigest } = journal;
        const revision = snapshot?.revision;
        if (!fields(journal, ['snapshot', 'retire', 'quarantined', 'baseDigest']) ||
            snapshot?.version !== 1 || snapshot.ownerId !== session.ownerId || snapshot.sourceId !== session.sourceId ||
            !Number.isSafeInteger(revision) || (baseDigest === undefined ? revision !== 1 : revision < 2) ||
            (snapshot.legacyUpgradeRevision !== undefined && snapshot.legacyUpgradeRevision !== revision) ||
            !isObject(snapshot.collections) || !fields(retire, Object.keys(KEYS)) ||
            !Array.isArray(quarantined) || quarantined.some(key => !Object.values(KEYS).includes(key)) ||
            journalDigest !== await this._digest(JSON.stringify(journal))) throw new Error();

        this._validateSnapshot(snapshot, context);
        const requiresHistoryPermission = !!snapshot.collections.history?.length || 'history' in retire;
        const checkJournal = () => {
            assertCurrent();
            if (requiresHistoryPermission && !mayRecoverHistory()) throw new Error(LEGACY_RECOVERY_REQUIRED);
            if ((baseDigest !== undefined || (this._guardQuarantine && snapshot.legacyUpgradeRevision !== undefined)) &&
                !legacyVerified) throw new Error();
            if (storage.getItem(journalKey) !== journalRaw) throw new Error();
        };
        checkJournal();
        const serialized = JSON.stringify(snapshot);
        const before = storage.getItem(dataKey);
        const installing = before !== serialized;
        if (installing && (baseDigest === undefined ? before !== null : before === null ||
            baseDigest !== await this._digest(before))) throw new Error();

        const legacy = storage.getItem(KEYS.history);
        const legacyDigest = legacy === null ? null : await this._digest(legacy);
        const installed = installing && before !== null ? parseLegacyJson(before) : null;
        const installedHistory = (installing ? installed?.collections : snapshot.collections)?.history ?? [];
        // A staged watch can change the episode, metadata or recency without adding a card.
        const stagedHistoryDiffers = installing &&
            JSON.stringify(snapshot.collections.history ?? []) !== JSON.stringify(installedHistory);
        const historyChanged = legacy === null
            ? installing && (stagedHistoryDiffers || retire.history !== undefined)
            : legacyDigest !== retire.history;
        if (snapshot.legacyQuarantine !== undefined && historyChanged) throw new Error(LEGACY_RECOVERY_REQUIRED);
        if (allowRestage && historyChanged) {
            const additional = legacy === null && legacyVerified && mayRecoverHistory()
                ? [] : this._proveHistory(legacy, context);
            if (additional) {
                // A changed legacy snapshot supersedes history that never reached scoped storage.
                if (installed) this._validateSnapshot(installed, context);
                const replacement = {
                    ...journal,
                    snapshot: this._mergeHistory(snapshot, additional, installing ? revision : revision + 1, installedHistory),
                    retire: { ...retire },
                    quarantined: quarantined.filter(key => key !== KEYS.history),
                };
                if (legacyDigest === null) delete replacement.retire.history;
                else replacement.retire.history = legacyDigest;
                if (!installing) replacement.baseDigest = await this._digest(before);
                checkJournal();
                const updated = await this._saveJournal(context, journalRaw, before, replacement, legacy);
                return this._install(context, updated, { allowRestage: false });
            }
            if (stagedHistoryDiffers && this._guardQuarantine) throw new Error(LEGACY_RECOVERY_REQUIRED);
        }

        const verifiedRetirements = new Map();
        for (const [collection, digest] of Object.entries(retire)) {
            const key = KEYS[collection];
            const value = storage.getItem(key);
            if (value === null) continue;
            if (digest === await this._digest(value) && storage.getItem(key) === value) {
                parseLegacyJson(value);
                verifiedRetirements.set(key, value);
            } else if (!quarantined.includes(key)) quarantined.push(key);
        }
        checkJournal();
        if (storage.getItem(dataKey) !== before || storage.getItem(KEYS.history) !== legacy ||
            (!allowRestage && historyChanged && installing && this._guardQuarantine)) throw new Error();
        const proof = this._guardQuarantine ? await this._readQuarantine(context, snapshot) : null;
        if (proof && (Object.keys(retire).length !== 1 || retire.history !== proof.retirement ||
            (legacy !== null && !verifiedRetirements.has(KEYS.history)))) throw new Error(LEGACY_RECOVERY_REQUIRED);
        const checkInputs = () => {
            checkJournal();
            if (storage.getItem(dataKey) !== before || storage.getItem(KEYS.history) !== legacy ||
                (proof && !proof.current())) throw new Error(LEGACY_RECOVERY_REQUIRED);
        };
        checkInputs();
        if (this._guardQuarantine && legacyAccountDataStatus(storage, {
            verifiedRetirements, verifiedQuarantine: proof?.originals, containsCredential,
        }) === 'unsafe') {
            // Only a preexisting owner-verified repair can authorize companion isolation.
            // Reprove its exact current history before extending the journal.
            const additional = allowQuarantine && legacyVerified && context.quarantineAnchor !== undefined &&
                this._protect && isDigest(baseDigest) && snapshot.legacyUpgradeRevision === revision &&
                Object.keys(retire).length === 1 && verifiedRetirements.has(KEYS.history) && this._proveHistory(legacy, context);
            if (!additional?.length) throw new Error(LEGACY_RECOVERY_REQUIRED);
            const original = installed ?? snapshot;
            this._validateSnapshot(original, context);
            if (!this._eligibleHistoryBase(original) || (installing && original.revision !== revision - 1) ||
                JSON.stringify(this._mergeHistory(original, additional, revision)) !== serialized) {
                throw new Error(LEGACY_RECOVERY_REQUIRED);
            }
            const nextRevision = installing ? revision : revision + 1;
            if (!Number.isSafeInteger(nextRevision)) throw new Error();
            const isolated = await this._protectQuarantine(context, nextRevision, snapshot.collections.history, retire.history);
            const replacement = {
                ...journal,
                snapshot: { ...snapshot, revision: nextRevision, legacyUpgradeRevision: nextRevision,
                    legacyQuarantine: isolated.token },
                baseDigest: installing ? baseDigest : await this._digest(before),
            };
            checkInputs();
            const updated = await this._saveJournal(context, journalRaw, before, replacement, legacy, isolated.current);
            return this._install(context, updated, { allowRestage: false });
        }
        if (installing) storage.setItem(dataKey, serialized);
        const checkInstalled = () => {
            checkJournal();
            if (storage.getItem(dataKey) !== serialized) throw new Error();
            if (proof && !proof.current()) throw new Error(LEGACY_RECOVERY_REQUIRED);
        };
        checkInstalled();
        for (const [key, value] of verifiedRetirements) {
            checkInstalled();
            if (storage.getItem(key) === value) {
                storage.removeItem(key);
                if (storage.getItem(key) !== null) throw new Error();
            } else if (proof) throw new Error(LEGACY_RECOVERY_REQUIRED);
            else if (!quarantined.includes(key)) quarantined.push(key);
        }
        checkInstalled();
        if (proof && storage.getItem(KEYS.history) !== null) throw new Error(LEGACY_RECOVERY_REQUIRED);
        storage.removeItem(journalKey);
        if (storage.getItem(journalKey) !== null) throw new Error();
        return quarantined;
    }

    async _stage({ session, connection, mayRecoverHistory, containsCredential }) {
        const retire = {};
        const quarantined = [];
        const snapshot = { version: 1, ownerId: session.ownerId, sourceId: session.sourceId, revision: 1,
            ...(this._guardQuarantine && { legacyUpgradeRevision: 1 }), collections: {} };
        for (const [collection, key] of Object.entries(KEYS)) {
            const raw = this._storage.getItem(key);
            if (raw == null) continue;
            let value;
            let complete;
            const importHistory = collection === 'history' && mayRecoverHistory();
            try {
                value = parseLegacyJson(raw);
                if (importHistory && Array.isArray(value)) {
                    const converted = migrateHistory(value, session, connection, containsCredential);
                    complete = converted.complete;
                    snapshot.collections.history = converted.entries;
                } else if (this._proveLegacyKey({ session, key, raw }) === true) {
                    const cleaned = CLEANERS[collection]?.(value, containsCredential) ?? value;
                    complete = verifyCollection(collection, value, cleaned);
                    if (complete && collection !== 'recovery') snapshot.collections[collection] = cleaned;
                }
            } catch { complete = false; }
            if (complete) retire[collection] = await this._digest(raw);
            else quarantined.push(key);
        }
        return { snapshot, retire, quarantined };
    }
}
