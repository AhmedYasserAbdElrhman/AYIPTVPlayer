/**
 * WatchHistoryService — manages watch history persistence.
 *
 * localStorage key: 'iptv_watch_history'
 * Recent views default to MAX_ENTRIES. A larger verified legacy migration
 * keeps its entire history and later additions in the account store.
 */

import { viewingPrivacy } from './ViewingPrivacy.js';
import Settings from '../config/settings.js';
import { accountScope } from './AccountScope.js';
import {
    HISTORY_RECENT_LIMIT as MAX_ENTRIES, readScopedHistoryEntry, retainsMigratedHistory, scopedHistoryEntry,
} from './AccountMigration.js';
import { readCollectionRecord, writeCollection } from './ScopedAccountData.js';
import WatchHistoryEntry from '../models/WatchHistoryEntry.js';
import PlaybackProgressService from './PlaybackProgressService.js';

const STORAGE_KEY = 'iptv_watch_history';

class WatchHistoryService {
    constructor() {
        this._cache = null;
    }

    invalidate() {
        this._cache = null;
    }

    /**
     * Adds or updates a history entry (upsert by ID).
     * Existing entries are moved to the top with updated timestamp.
     */
    add(entry, current = () => true) {
        if (!current() || !viewingPrivacy().history) return false;
        const scope = accountScope();
        const session = scope?.capture();
        if (scope) {
            const converted = scopedHistoryEntry(entry, session, Settings);
            if (!converted) return false;
            entry = new WatchHistoryEntry(converted);
        }
        const record = this._load(true);
        if (!record) return false;
        const { history, keepAll } = record;
        let addedAt = Date.now();
        let bestEntry = entry; // track the highest episode for this series

        if (entry.contentType === 'episode' && entry.seriesId) {
            // Remove ALL existing entries for this series (handles old episode:... IDs too)
            const sid = String(entry.seriesId);
            for (let i = history.length - 1; i >= 0; i--) {
                const item = history[i];
                if (item.seriesId === sid || item.id === entry.id) {
                    addedAt = item.addedAt || addedAt;
                    // Keep the furthest-ahead episode's metadata
                    if (this._isAhead(item, bestEntry)) {
                        bestEntry = item;
                    }
                    history.splice(i, 1);
                }
            }
        } else {
            const idx = history.findIndex(item => item.id === entry.id);
            if (idx >= 0) {
                addedAt = history[idx].addedAt || addedAt;
                history.splice(idx, 1);
            }
        }

        history.unshift(new WatchHistoryEntry({
            ...bestEntry,
            lastWatchedAt: Date.now(),
            addedAt,
        }));

        if (!keepAll && history.length > MAX_ENTRIES) {
            this._truncatePreservingProgress(history);
        }

        return current() && (!scope || scope.isCurrent(session)) && this._save(history);
    }

    /**
     * Returns the most recent N entries.
     */
    getRecent(limit = MAX_ENTRIES) {
        return this._load().history.slice(0, limit);
    }

    /**
     * Looks up a single entry by composite ID.
     */
    getById(id) {
        return this._load().history.find(item => item.id === id) || null;
    }

    // Progress can outlive the history entry when the recent list is trimmed.
    getWatchedEpisodeId(seriesId, policy = viewingPrivacy()) {
        const history = policy.history && this.getById('series:' + seriesId);
        if (history?.contentId) return String(history.contentId);
        const latest = policy.progress && PlaybackProgressService.getLatestByPrefix('episode:' + seriesId + ':');
        return latest?.key?.split(':')[3];
    }

    /**
     * Removes an entry by ID.
     */
    remove(id) {
        const record = this._load(true);
        return record && this._save(record.history.filter(item => item.id !== id));
    }

    /**
     * Clears all history.
     */
    clear() {
        this._save([]);
    }

    // ─── Private ───────────────────────────────────────────────

    _isAhead(a, b) {
        const sA = Number(a.season) || 0;
        const sB = Number(b.season) || 0;
        if (sA !== sB) return sA > sB;
        return (a.episodeIdx ?? 0) > (b.episodeIdx ?? 0);
    }

    /**
     * Truncates history to MAX_ENTRIES, prioritizing entries with saved
     * playback progress. Entries without progress are removed first (oldest first).
     */
    _truncatePreservingProgress(history) {
        if (history.length <= MAX_ENTRIES) return;

        const excess = history.length - MAX_ENTRIES;
        const toRemove = [];

        // First pass: collect entries WITHOUT playback progress (oldest first)
        for (let i = history.length - 1; i >= 0 && toRemove.length < excess; i--) {
            const entry = history[i];
            const progressKey = entry.getProgressKey();
            const hasProgress = PlaybackProgressService.get(progressKey);
            if (!hasProgress) {
                toRemove.push(i);
            }
        }

        // Second pass: if still need to remove more, remove oldest WITH progress
        if (toRemove.length < excess) {
            for (let i = history.length - 1; i >= 0 && toRemove.length < excess; i--) {
                if (!toRemove.includes(i)) {
                    toRemove.push(i);
                }
            }
        }

        // Remove marked entries (from end to start to preserve indices)
        toRemove.sort((a, b) => b - a);
        for (const idx of toRemove) {
            history.splice(idx, 1);
        }
    }

    _load(forWrite = false) {
        const scope = accountScope();
        if (scope) {
            const session = scope.capture();
            const record = readCollectionRecord('history', []);
            if (!record) return forWrite ? null : { history: [] };
            const verified = record.value.map(entry => readScopedHistoryEntry(entry, session));
            if (forWrite && verified.some(entry => !entry)) return null;
            return { history: this._entries(verified.filter(Boolean)), keepAll: retainsMigratedHistory(record.data) };
        }
        if (this._cache) return { history: this._cache };
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            this._cache = this._entries(raw ? JSON.parse(raw) : []);
        } catch {
            console.warn('[WatchHistoryService] Failed to load');
            this._cache = [];
        }
        return { history: this._cache };
    }

    _entries(parsed) {
        if (!Array.isArray(parsed)) return [];
        parsed = parsed.filter(item => item && typeof item === 'object');
        parsed.sort((a, b) => (b.lastWatchedAt || 0) - (a.lastWatchedAt || 0));
        const entries = WatchHistoryEntry.fromList(parsed);
        const seen = new Set();
        return entries.filter(entry => {
            if (entry.contentType === 'episode' && entry.seriesId) entry.id = 'series:' + entry.seriesId;
            if (seen.has(entry.id)) return false;
            seen.add(entry.id);
            return true;
        });
    }

    _save(history) {
        if (accountScope()) return writeCollection('history', history.map(({ url, thumbnail, ...entry }) => entry));
        this._cache = history;
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(history));
            return true;
        } catch {
            console.error('[WatchHistoryService] Failed to save');
            return false;
        }
    }
}

export default new WatchHistoryService();
