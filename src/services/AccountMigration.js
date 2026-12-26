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

function safeLegacyFavourites(value, containsCredential) {
    return Array.isArray(value) && value.every(item =>
        fields(item, ['id', 'type', 'name', 'meta', 'thumbnail', 'addedAt']) &&
        ['live', 'movie', 'series'].includes(item.type) &&
        (isMediaId(item.id) || (typeof item.id === 'string' && item.id.startsWith(item.type + ':') && compositeId.test(item.id))) &&
        safeDisplay(item.name, containsCredential) && safeDisplay(item.meta, containsCredential) &&
        safeArtwork(item.thumbnail, containsCredential) && optional(safeNumber, item.addedAt));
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

export function legacyAccountDataStatus(storage, { verifiedRetirements, containsCredential } = {}) {
    let quarantined = false;
    for (const [collection, key] of Object.entries(KEYS)) {
        const raw = storage.getItem(key);
        if (raw === null || verifiedRetirements?.get(key) === raw) continue;
        quarantined = true;
        try {
            if (!SAFE_QUARANTINE[collection]?.(parseLegacyJson(raw), containsCredential)) return 'unsafe';
        } catch { return 'unsafe'; }
    }
    return quarantined ? 'quarantined' : 'clear';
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

function cleanFavourites(value, containsCredential) {
    if (!Array.isArray(value)) return [];
    return value.filter(f => f && ['live', 'movie', 'series'].includes(f.type)
        && typeof f.id === 'string' && f.id.startsWith(f.type + ':') && compositeId.test(f.id))
        .map(f => ({
            id: f.id, type: f.type, name: safeText(f.name, containsCredential),
            meta: f.type === 'series' ? '' : safeText(f.meta, containsCredential), addedAt: number(f.addedAt),
        }));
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

    async run({ session, connection, current, legacyVerified, mayRecoverHistory = () => true,
        containsCredential = value => containsCredentialText(value, connection.credentials) }) {
        const storage = this._storage;
        const journalKey = accountUpgradeKey(session.ownerId);
        const dataKey = accountDataKey(session.ownerId);
        const context = { session, connection, legacyVerified, mayRecoverHistory, containsCredential, journalKey, dataKey,
            assertCurrent: () => { if (!current()) throw new Error(); } };
        try {
            context.assertCurrent();
            const pending = storage.getItem(journalKey);
            const existing = readAccountData(storage, session);
            let quarantined = [];
            if (pending !== null) {
                quarantined = await this._install(context, pending);
            } else if (legacyVerified && existing.revision === 0) {
                const journal = await this._stage(context);
                const raw = await this._saveJournal(context, null, null, journal);
                quarantined = await this._install(context, raw);
            } else if (legacyVerified && this._eligibleHistoryBase(existing)) {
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
            const data = readAccountData(storage, session);
            const pendingUpgrade = data.legacyUpgradeRevision === data.revision ||
                (legacyVerified && this._eligibleHistoryBase(data));
            const upgradeRecord = pendingUpgrade ? storage.getItem(dataKey) : null;
            const requiresHistoryPermission = pendingUpgrade && !!data.collections.history?.length;
            if (pendingUpgrade) this._validateSnapshot(data, context);
            if (requiresHistoryPermission && !mayRecoverHistory()) throw new Error(LEGACY_RECOVERY_REQUIRED);
            return { ok: true, quarantined, upgradeRecord, requiresHistoryPermission };
        } catch (error) {
            if (error?.message === LEGACY_RECOVERY_REQUIRED) throw error;
            throw new Error('Account migration could not be completed');
        }
    }

    finishLegacyUpgrade(session, upgradeRecord, current) {
        if (upgradeRecord === null) return;
        try {
            const storage = this._storage;
            const key = accountDataKey(session.ownerId);
            const data = readAccountData(storage, session);
            if (!this._eligibleHistoryBase(data) || !current() || storage.getItem(key) !== upgradeRecord) throw new Error();
            const { legacyUpgradeRevision, ...settled } = data;
            const raw = JSON.stringify({ ...settled, legacyUpgradeComplete: true });
            storage.setItem(key, raw);
            if (storage.getItem(key) !== raw) throw new Error();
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
        if (!fields(snapshot, ['version', 'ownerId', 'sourceId', 'revision', 'legacyUpgradeRevision', 'collections'])) {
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

    async _saveJournal({ journalKey, dataKey, assertCurrent, mayRecoverHistory }, prior, base, journal, legacy) {
        const storage = this._storage;
        const journalDigest = await this._digest(JSON.stringify(journal));
        assertCurrent();
        if ((journal.snapshot.collections.history?.length || 'history' in journal.retire) && !mayRecoverHistory()) {
            throw new Error(LEGACY_RECOVERY_REQUIRED);
        }
        if (storage.getItem(journalKey) !== prior || storage.getItem(dataKey) !== base ||
            (legacy !== undefined && storage.getItem(KEYS.history) !== legacy)) throw new Error();
        const raw = JSON.stringify({ ...journal, journalDigest });
        storage.setItem(journalKey, raw);
        if (storage.getItem(journalKey) !== raw) throw new Error();
        return raw;
    }

    async _install(context, journalRaw, allowRestage = true) {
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
                return this._install(context, updated, false);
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
        if (this._guardQuarantine && legacyAccountDataStatus(storage, { verifiedRetirements, containsCredential }) === 'unsafe') {
            throw new Error(LEGACY_RECOVERY_REQUIRED);
        }
        if (installing) storage.setItem(dataKey, serialized);
        const checkInstalled = () => {
            checkJournal();
            if (storage.getItem(dataKey) !== serialized) throw new Error();
        };
        checkInstalled();
        for (const [key, value] of verifiedRetirements) {
            checkInstalled();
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
