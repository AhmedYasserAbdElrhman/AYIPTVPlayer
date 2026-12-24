import client from './XtreamClient.js';
import EpgEntry from '../models/EpgEntry.js';
import { Endpoint, Router } from './router.js';
import { captureAccountGuard } from '../services/AccountScope.js';

const EMPTY = Object.freeze({ data: null, stale: false });
const CACHE_LIMIT = 32;
const LISTING_LIMIT = 256;
const GUIDE_FIELDS = {
    id: 100, epg_id: 100, channel_id: 100, title: 960, description: 4800, start: 32, end: 32, stop: 32,
    start_timestamp: 13, stop_timestamp: 13, has_archive: 5,
};

function boundedListings(listings, providerZone) {
    return listings.slice(0, LISTING_LIMIT).filter(item => item && typeof item === 'object')
        .map(item => Object.fromEntries(Object.entries(GUIDE_FIELDS).flatMap(([key, limit]) => {
            const value = item[key];
            return Number.isSafeInteger(value) || typeof value === 'boolean' ||
                typeof value === 'string' && value.length <= limit ? [[key, value]] : [];
        })))
        .filter(item => EpgEntry.fromApi(item, providerZone).hasValidWindow());
}

class EpgService {
    constructor() {
        this._cache = new Map();
        this._requests = new Map();
        this._epoch = 0;
    }

    getShortEpg(streamId, limit = null, options) {
        return this._load('short:' + streamId + ':' + (limit ?? ''), Endpoint.shortEpg(streamId, limit), options);
    }

    getFullEpg(streamId, options) {
        return this._load('full:' + streamId, Endpoint.fullEpg(streamId), options);
    }

    async _load(key, endpoint, { freshness = 5, force = false, clock = Date.now, current = () => true, signal, providerZone } = {}) {
        const accountCurrent = captureAccountGuard();
        const epoch = this._epoch;
        const active = () => this._epoch === epoch && accountCurrent() && current() && !signal?.aborted;
        if (!active()) return EMPTY;
        const cached = this._cache.get(key);
        const previous = cached?.accountCurrent() ? cached : null;
        const age = previous && clock() - previous.time;
        this._cache.delete(key);
        if (previous) this._cache.set(key, previous);
        if (!force && previous && age >= 0 && age < freshness * 60_000) {
            return { data: previous.data, stale: previous.stale };
        }
        const invocation = {};
        this._requests.set(key, invocation);
        const ownsRequest = () => active() && this._requests.get(key) === invocation;
        try {
            const data = await client.execute(endpoint, { requestId: 'guide:' + key, current: ownsRequest, signal, bypassHttpCache: true });
            if (!ownsRequest()) return EMPTY;
            if (!Array.isArray(data?.epg_listings)) throw new Error('Invalid guide response');
            const bounded = { epg_listings: boundedListings(data.epg_listings, providerZone) };
            const expected = Math.min(data.epg_listings.length, LISTING_LIMIT);
            const stale = bounded.epg_listings.length !== expected;
            if (stale && (previous || !bounded.epg_listings.length)) throw new Error('Invalid guide entries');
            if (this._cache.size >= CACHE_LIMIT && !this._cache.has(key)) {
                this._cache.delete(this._cache.keys().next().value);
            }
            this._cache.set(key, { data: bounded, time: clock(), accountCurrent, stale });
            return { data: bounded, stale };
        } catch {
            if (!ownsRequest() || !previous) return EMPTY;
            previous.stale = true;
            return { data: previous.data, stale: true };
        } finally {
            if (this._requests.get(key) === invocation) this._requests.delete(key);
        }
    }

    getXmltvUrl() {
        return Router.xmltv();
    }

    clearCache() {
        this._epoch++;
        this._cache.clear();
        const keys = [...this._requests.keys()];
        this._requests.clear();
        for (const key of keys) client.abort('guide:' + key);
    }
}

export default new EpgService();
