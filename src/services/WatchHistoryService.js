/**
 * WatchHistoryService — manages watch history persistence.
 *
 * localStorage key: 'iptv_watch_history'
 * Stores up to MAX_ENTRIES items sorted by lastWatchedAt DESC.
 *
 * Entries with saved playback progress are prioritized during truncation
 * to prevent losing "Continue" state for partially watched content.
 */

import Settings from '../config/settings.js';
import { accountScope } from './AccountScope.js';
import { scopedHistoryEntry } from './AccountMigration.js';
import { resolvePlaybackReference } from './PlaybackReference.js';
import { readCollection, writeCollection } from './ScopedAccountData.js';
import WatchHistoryEntry from '../models/WatchHistoryEntry.js';
import PlaybackProgressService from './PlaybackProgressService.js';

const STORAGE_KEY = 'iptv_watch_history';
const MAX_ENTRIES = 50;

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
        if (!current()) return false;
        const scope = accountScope();
        if (scope) {
            const converted = scopedHistoryEntry(entry, scope.capture(), Settings);
            if (!converted) return false;
            entry = new WatchHistoryEntry(converted);
        }
        const history = this._load(true);
        if (!history) return false;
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

        if (history.length > MAX_ENTRIES) {
            this._truncatePreservingProgress(history);
        }

        return this._save(history);
    }

    /**
     * Returns the most recent N entries.
     */
    getRecent(limit = MAX_ENTRIES) {
        return this._load().slice(0, limit);
    }

    /**
     * Looks up a single entry by composite ID.
     */
    getById(id) {
        return this._load().find(item => item.id === id) || null;
    }

    /**
     * Removes an entry by ID.
     */
    remove(id) {
        const history = this._load(true);
        return history && this._save(history.filter(item => item.id !== id));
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
            const entries = readCollection('history', [], forWrite ? null : []);
            if (!entries) return null;
            const verified = entries.map(entry => entry && scopedHistoryEntry({
                ...entry, url: resolvePlaybackReference(entry.reference, entry, session, Settings),
            }, session, Settings));
            if (forWrite && verified.some(entry => !entry)) return null;
            return this._entries(verified.filter(Boolean));
        }
        if (this._cache) return this._cache;
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            this._cache = this._entries(raw ? JSON.parse(raw) : []);
        } catch {
            console.warn('[WatchHistoryService] Failed to load');
            this._cache = [];
        }
        return this._cache;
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
