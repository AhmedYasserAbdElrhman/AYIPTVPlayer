import { captureViewingWrite, viewingPrivacy } from './ViewingPrivacy.js';
import { PROGRESS_MAX_AGE_MS } from './PlaybackPolicy.js';
import { accountScope } from './AccountScope.js';
import { readCollection, writeCollection } from './ScopedAccountData.js';

/**
 * PlaybackProgressService — tracks playback position for VOD content.
 *
 * localStorage key: 'iptv_playback_progress'
 * Storage shape: { [entryId]: { currentTime, duration, percentage, updatedAt } }
 *
 * - Throttled saves (MIN_SAVE_INTERVAL between writes)
 * - Auto-clears at COMPLETION_THRESHOLD (95%)
 * - Auto-prunes entries older than STALE_DAYS (30)
 */

const STORAGE_KEY = 'iptv_playback_progress';
const MIN_SAVE_INTERVAL = 5000;
const COMPLETION_THRESHOLD = 95;

class PlaybackProgressService {
    constructor() {
        this._cache = null;
        this._lastSaveTime = {};
    }

    invalidate() {
        this._cache = null;
        this._lastSaveTime = {};
    }

    takeLegacyRecovery() {
        const scope = accountScope();
        const session = scope?.capture();
        if (!session || !scope.retention) return null;
        const unchanged = captureViewingWrite('progress');
        const allowed = () => {
            const privacy = viewingPrivacy();
            return scope === accountScope() && scope.isCurrent(session) && unchanged() &&
                privacy.progress && !privacy.hideRecent;
        };
        return allowed() ? scope.migration.takeProgressRecovery(session, allowed) : null;
    }

    /**
     * Saves playback position.
     * @param {string} entryId
     * @param {number} currentTime — seconds
     * @param {number} duration — seconds
     */
    save(entryId, currentTime, duration, current = () => true) {
        if (!current() || !viewingPrivacy().progress) return false;
        this._syncThrottle();
        const now = Date.now();
        if (this._lastSaveTime[entryId] && (now - this._lastSaveTime[entryId]) < MIN_SAVE_INTERVAL) {
            return;
        }

        const progress = this._load(true);
        if (!progress) return false;
        const percentage = duration > 0 ? Math.floor((currentTime / duration) * 100) : 0;

        // Don't overwrite with a lower position (e.g. user replayed from beginning)
        const existing = progress[entryId];
        if (existing && currentTime < existing.currentTime && percentage < COMPLETION_THRESHOLD) {
            return;
        }

        if (percentage >= COMPLETION_THRESHOLD) {
            delete progress[entryId];
        } else {
            progress[entryId] = {
                currentTime: Math.floor(currentTime),
                duration: Math.floor(duration),
                percentage,
                updatedAt: now,
            };
        }

        if (!this._save(progress)) return false;
        this._lastSaveTime[entryId] = now;
        return true;
    }

    /**
     * Gets saved progress for an entry, or null if none / stale.
     */
    get(entryId) {
        const progress = this._load();
        const data = progress[entryId];
        if (!data) return null;

        if (Date.now() - data.updatedAt > PROGRESS_MAX_AGE_MS) {
            // Scoped reads never rewrite a collection as a side effect of rendering.
            if (!accountScope()) {
                delete progress[entryId];
                this._save(progress);
            }
            return null;
        }

        return data;
    }

    /**
     * Clears progress for a single entry.
     */
    clear(entryId) {
        const progress = this._load(true);
        if (!progress) return false;
        delete progress[entryId];
        this._save(progress);
    }

    /**
     * Force-saves without throttle (used on player exit).
     */
    saveImmediate(entryId, currentTime, duration, current = () => true) {
        if (!current() || !viewingPrivacy().progress) return false;
        this._syncThrottle();
        this._lastSaveTime[entryId] = 0;
        return this.save(entryId, currentTime, duration, current);
    }

    /**
     * Returns the most recently updated progress entry
     * whose key starts with the given prefix (e.g. "episode:{seriesId}:").
     * Ignores expired entries in the scoped account store.
     * Returns { key, ...data } or null if none found.
     */
    getLatestByPrefix(prefix) {
        const progress = this._load();
        let best = null;
        let bestKey = null;
        const staleBefore = accountScope() ? Date.now() - PROGRESS_MAX_AGE_MS : -Infinity;

        for (const key of Object.keys(progress)) {
            if (!key.startsWith(prefix)) continue;
            const data = progress[key];
            if (data.updatedAt < staleBefore) continue;
            if (!best || data.updatedAt > best.updatedAt) {
                best = data;
                bestKey = key;
            }
        }

        return best ? { key: bestKey, ...best } : null;
    }

    // ─── Private ───────────────────────────────────────────────

    _syncThrottle() {
        const session = accountScope()?.capture();
        if (session === this._throttleSession) return;
        this._throttleSession = session;
        this._lastSaveTime = {};
    }

    _load(forWrite = false) {
        if (accountScope()) return readCollection('progress', {}, forWrite ? null : {});
        if (this._cache) return this._cache;

        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            this._cache = raw ? JSON.parse(raw) : {};
        } catch (err) {
            console.warn('[PlaybackProgressService] Failed to load');
            this._cache = {};
        }

        return this._cache;
    }

    _save(progress) {
        if (accountScope()) return writeCollection('progress', progress);
        this._cache = progress;
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
            return true;
        } catch (err) {
            console.error('[PlaybackProgressService] Failed to save');
            return false;
        }
    }
}

export default new PlaybackProgressService();
