/**
 * Simple in-memory cache with TTL (Time To Live) support.
 * 
 * Purpose:
 * - Prevents redundant API calls for data that rarely changes
 * - Categories, EPG data, and stream lists are cached
 * - Each service gets its own Cache instance for isolation
 * 
 * Used by: LiveService, VodService, SeriesService, EpgService
 */
class Cache {
    /**
     * @param {number} [defaultTTL=300000] - Default time to live in ms (5 minutes)
     */
    constructor(defaultTTL = 300000) {
        /** @type {Map<string, { data: any, expiresAt: number, createdAt: number }>} */
        this._store = new Map();
        this._pending = new Map();
        this._defaultTTL = defaultTTL;
        this._hits = 0;
        this._misses = 0;
    }

    /**
     * Retrieves a cached value if it exists and hasn't expired.
     * @param {string} key
     * @param {number} [ttl] - Override the lifetime of this read without discarding the last good value
     * @returns {any|null} Cached data or null if missing/expired
     * 
     * @example
     * const categories = cache.get('live_categories');
     * if (categories) {
     *     return categories; // skip API call
     * }
     */
    get(key, ttl) {
        const entry = this._store.get(key);

        if (!entry || this._pending.get(key)?.group) {
            this._misses++;
            return null;
        }

        const now = Date.now();
        const expired = ttl === undefined ? now > entry.expiresAt
            : (ttl !== Infinity && (now < entry.createdAt || now - entry.createdAt >= ttl));
        if (expired) {
            if (ttl === undefined) this._store.delete(key);
            this._misses++;
            return null;
        }

        this._hits++;
        return entry.data;
    }

    groupIdentity(keys) {
        const identity = this._store.get(keys[0])?.group;
        return identity && keys.every(key => this._store.get(key)?.group === identity) ? identity : null;
    }

    lastGood(key) {
        return this._store.get(key)?.data ?? null;
    }

    discardValue(key) {
        this._store.delete(key);
    }

    pendingGroup(key) {
        const pending = this._pending.get(key);
        return pending?.group ? pending.promise : undefined;
    }

    // Ordinary reads and provider-only refreshes can share the same active transfer.
    async load(key, fetchFn, forceRefresh = false, ttl = this._defaultTTL, { shareRefresh = false, current, publish = true } = {}) {
        const pending = this._pending.get(key);
        if (pending?.group) return (await pending.promise).get(key);
        if (pending && (!forceRefresh || (shareRefresh && pending.shareRefresh))) return pending.promise;
        pending?.controller?.abort();

        const controller = current ? new AbortController() : null;
        const invocation = { controller, shareRefresh };
        const owns = () => this._pending.get(key) === invocation;
        this._pending.set(key, invocation);
        const promise = (async () => {
            try {
                const data = await fetchFn(controller?.signal);
                if (current && (!owns() || !current())) throw new Error('Cache read superseded');
                if (publish && owns()) this.set(key, data, ttl);
                return data;
            } finally {
                if (owns()) this._pending.delete(key);
            }
        })();
        invocation.promise = promise;
        return promise;
    }

    // A transaction reserves all keys before fetching and publishes them in one turn.
    async loadGroup(keys, fetchGroup, ttl, current) {
        const existing = this._pending.get(keys[0]);
        if (existing?.group && keys.every(key => this._pending.get(key) === existing)) return existing.promise;

        const replaced = new Set(keys.map(key => this._pending.get(key)));
        const controller = new AbortController();
        const invocation = { controller, group: true };
        const owns = key => this._pending.get(key) === invocation;
        const active = () => !controller.signal.aborted && current() && keys.every(owns);
        invocation.promise = Promise.resolve().then(async () => {
            try {
                if (!active()) throw new Error('Cache refresh superseded');
                const data = await fetchGroup(controller.signal);
                if (!active()) throw new Error('Cache refresh superseded');
                const now = Date.now();
                const identity = {};
                for (const key of keys) this.set(key, data.get(key), ttl, now, identity);
                return data;
            } finally {
                for (const key of keys) if (owns(key)) this._pending.delete(key);
            }
        });
        for (const key of keys) this._pending.set(key, invocation);
        for (const pending of replaced) pending?.controller?.abort();
        return invocation.promise;
    }

    /**
     * Stores a value in the cache with optional custom TTL.
     * @param {string} key
     * @param {any} data
     * @param {number} [ttl] - Custom TTL in ms, uses default if omitted
     * @param {number} [now] - Shared observation time when storing a group
     * @param {Object} [group] - Identity shared only by entries written together
     * 
     * @example
     * cache.set('live_categories', categories);
     * cache.set('epg_data', epgData, 60000); // 1 minute TTL
     */
    set(key, data, ttl = this._defaultTTL, now = Date.now(), group) {
        this._store.set(key, {
            data,
            expiresAt: now + ttl,
            createdAt: now,
            group,
        });
    }

    /**
     * Checks if a non-expired entry exists for the given key.
     * Does NOT count as a hit/miss for stats.
     * @param {string} key
     * @returns {boolean}
     * 
     * @example
     * if (!cache.has('live_streams_all')) {
     *     const streams = await fetchStreams();
     *     cache.set('live_streams_all', streams);
     * }
     */
    has(key) {
        const entry = this._store.get(key);

        if (!entry) return false;

        if (Date.now() > entry.expiresAt) {
            this._store.delete(key);
            return false;
        }

        return true;
    }

    /**
     * Removes a specific entry from the cache.
     * @param {string} key
     * @returns {boolean} True if entry existed and was removed
     */
    delete(key) {
        const pending = this._pending.get(key);
        this._pending.delete(key);
        const deleted = this._store.delete(key);
        pending?.controller?.abort();
        return deleted;
    }

    /**
     * Removes all entries matching a prefix.
     * Useful for invalidating related cached data.
     * @param {string} prefix
     * @returns {number} Number of entries removed
     * 
     * @example
     * // Invalidate all VOD stream caches when category changes
     * cache.deleteByPrefix('vod_streams_');
     */
    deleteByPrefix(prefix) {
        let count = 0;

        for (const key of this._pending.keys()) {
            if (key.startsWith(prefix) && this.delete(key)) count++;
        }
        for (const key of this._store.keys()) {
            if (key.startsWith(prefix) && this.delete(key)) count++;
        }

        return count;
    }

    /**
     * Clears all cached entries.
     */
    clear() {
        const pending = this._pending;
        this._pending = new Map();
        this._store.clear();
        this._hits = 0;
        this._misses = 0;
        for (const invocation of pending.values()) invocation.controller?.abort();
    }

    /**
     * Removes all expired entries without waiting for access.
     * Call periodically to free memory on low-resource TV hardware.
     * @returns {number} Number of expired entries removed
     * 
     * @example
     * // Run cleanup every 10 minutes
     * setInterval(() => cache.cleanup(), 600000);
     */
    cleanup() {
        const now = Date.now();
        let count = 0;

        for (const [key, entry] of this._store.entries()) {
            if (now > entry.expiresAt) {
                this._store.delete(key);
                count++;
            }
        }

        return count;
    }

    /**
     * Returns the current number of entries (including potentially expired ones).
     * @returns {number}
     */
    get size() {
        return this._store.size;
    }

    /**
     * Returns cache performance statistics.
     * Useful for debugging and monitoring.
     * @returns {{ size: number, hits: number, misses: number, hitRate: string }}
     * 
     * @example
     * console.log(cache.stats);
     * // { size: 12, hits: 48, misses: 6, hitRate: '88.9%' }
     */
    get stats() {
        const total = this._hits + this._misses;
        const hitRate = total === 0 ? '0%' : `${((this._hits / total) * 100).toFixed(1)}%`;

        return {
            size: this._store.size,
            hits: this._hits,
            misses: this._misses,
            hitRate,
        };
    }

    /**
     * Returns remaining TTL for a cached entry in milliseconds.
     * @param {string} key
     * @returns {number} Remaining TTL in ms, 0 if expired or not found
     */
    getTTL(key) {
        const entry = this._store.get(key);

        if (!entry) return 0;

        const remaining = entry.expiresAt - Date.now();
        return remaining > 0 ? remaining : 0;
    }

    /**
     * Returns all valid (non-expired) cache keys.
     * @returns {string[]}
     */
    keys() {
        const now = Date.now();
        const validKeys = [];

        for (const [key, entry] of this._store.entries()) {
            if (now <= entry.expiresAt) {
                validKeys.push(key);
            }
        }

        return validKeys;
    }
}

export default Cache;
