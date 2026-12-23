import { selectLiveOutput } from '../services/LiveOutputPolicy.js';
import { isMediaId } from '../services/PlaybackReference.js';
import client from './XtreamClient.js';
import { Endpoint, Router, StreamType } from './router.js';
import Cache from '../utils/cache.js';
import { fetchWithCache } from '../utils/cacheHelpers.js';
import Settings from '../config/settings.js';

/**
 * Service for all Live TV related API actions.
 * Now uses Router for clean endpoint definitions.
 */
class LiveService {
    constructor() {
        this._cache = new Cache(Settings.api.cacheTTL);
    }

    /**
     * Fetches all live channel categories.
     * @param {boolean} [forceRefresh=false]
     * @returns {Promise<Array>}
     */
    async getCategories(forceRefresh = false) {
        const cacheKey = 'live_categories';

        return fetchWithCache(this._cache, cacheKey, async () => {
            const data = await client.execute(Endpoint.liveCategories(), {
                requestId: 'live_categories',
            });
            return Array.isArray(data) ? data : [];
        }, { forceRefresh, ttl: Infinity });
    }

    /**
     * Fetches all live streams, optionally filtered by category.
     * @param {number|string} [categoryId]
     * @param {boolean} [forceRefresh=false]
     * @param {boolean} [fresh=false] Bypass completed data while sharing pending requests.
     * @returns {Promise<Array>}
     */
    async getStreams(categoryId = null, forceRefresh = false, fresh = false) {
        const cacheKey = categoryId
            ? `live_streams_cat_${categoryId}`
            : 'live_streams_all';

        const fetch = async () => {
            const data = await client.execute(Endpoint.liveStreams(categoryId), {
                requestId: `live_streams_${categoryId || 'all'}`,
            });
            return Array.isArray(data) ? data : [];
        };
        const ttl = categoryId ? undefined : Infinity;
        if (fresh) return this._cache.load(cacheKey, fetch, forceRefresh, ttl);
        return fetchWithCache(this._cache, cacheKey, fetch, { forceRefresh, ttl });
    }

    /** Fetch current channel admission data, sharing an in-flight catalogue request. */
    getPlaybackStreams() {
        return this.getStreams(null, false, true);
    }

    /**
     * Builds a playback URL for a live stream.
     * @param {number|string} streamId
     * @param {string} [extension='m3u8']
     * @returns {string}
     */
    getStreamUrl(streamId, extension = 'm3u8') {
        return Router.stream(StreamType.live, streamId, extension);
    }

    /**
     * Check the active source and selected channel before constructing an Xtream Live URL.
     * The caller checks the current owner again after any asynchronous lookup.
     */
    resolvePlayback(stream, options) {
        const decision = this._playbackDecision(stream, options);
        return decision.format ? { ...decision, url: this.getStreamUrl(stream.stream_id, decision.extension) } : decision;
    }

    async getPlaybackChannel(id, { session, current }) {
        if (!this._canAdmit(id, session, current)) return null;
        try {
            const channels = await this.getPlaybackStreams();
            if (this._canAdmit(id, session, current)) {
                return channels.find(stream => String(stream?.stream_id) === String(id)) ?? null;
            }
        } catch { /* An unavailable catalogue cannot authorize playback. */ }
        return null;
    }

    async checkReopen(id, options) {
        const stream = await this.getPlaybackChannel(id, options);
        return this._playbackDecision(stream, options);
    }

    _canAdmit(id, session, current) {
        return current() && !!session && !session.userInfo?.isExpired?.() && isMediaId(id) && Number(id) > 0;
    }

    _playbackDecision(stream, { session, current, output, autoOnce = false }) {
        if (!this._canAdmit(stream?.stream_id, session, current) ||
            Number(stream.locked) === 1 || Number(stream.is_locked) === 1) {
            return { reason: 'channel-unavailable' };
        }
        return selectLiveOutput({
            output, declared: stream.container_extension,
            allowed: session.userInfo?.allowedOutputFormats, autoOnce,
        });
    }

    /**
     * Builds a timeshift/catchup URL.
     * @param {number|string} streamId
     * @param {number} duration - Duration in seconds
     * @param {string} start - Format: YYYY-MM-DD:HH-MM
     * @returns {string}
     */
    getTimeshiftUrl(streamId, duration, start) {
        return Router.timeshift(streamId, duration, start);
    }

    /**
     * Clears the live service cache.
     */
    getCachedCount() {
        const data = this._cache.get('live_streams_all');
        return data ? data.length : null;
    }

    clearCache() {
        this._cache.clear();
    }
}

export default new LiveService();
