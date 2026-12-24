import { providerItemAllowed, providerOpenCategories } from '../services/BrowsePolicy.js';
import { channelOutput, liveChannelEditor } from '../services/LiveChannelOutput.js';
import { selectLiveOutput } from '../services/LiveOutputPolicy.js';
import { isMediaId } from '../services/PlaybackReference.js';
import client from './XtreamClient.js';
import { providerDenied } from './providerAccess.js';
import loadCatalogue, { refreshCatalogue } from './loadCatalogue.js';
import { Endpoint, Router, StreamType } from './router.js';
import Cache from '../utils/cache.js';
import Settings from '../config/settings.js';

const CATEGORIES = ['live_categories', Endpoint.liveCategories()];
const COMPLETE_LIST = ['live_streams_all', Endpoint.liveStreams()];
const CATALOGUE = [CATEGORIES, COMPLETE_LIST];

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
        return loadCatalogue(this._cache, ...CATEGORIES, { forceRefresh, pair: CATALOGUE });
    }

    /**
     * Fetches all live streams, optionally filtered by category.
     * @param {number|string} [categoryId]
     * @param {boolean} [forceRefresh=false]
     * @param {boolean} [fresh=false] Bypass completed data while sharing pending requests.
     * @returns {Promise<Array>}
     */
    async getStreams(categoryId = null, forceRefresh = false, fresh = false) {
        const cacheKey = categoryId ? `live_streams_cat_${categoryId}` : COMPLETE_LIST[0];
        return loadCatalogue(this._cache, cacheKey, Endpoint.liveStreams(categoryId), {
            forceRefresh, fresh, filtered: !!categoryId, pair: categoryId ? undefined : CATALOGUE,
        });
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
        if (!decision.format) return decision;
        const id = stream.stream_id;
        const supported = ['hls', 'ts'].filter(format => this._playbackDecision(stream, {
            ...options, output: format, useChannelOutput: false, autoOnce: false,
        }).format);
        const editor = liveChannelEditor(id, supported);
        return { ...decision, editor, url: this.getStreamUrl(id, decision.extension) };
    }

    async resolveAlternate(id, options, formerFormat) {
        const result = await this.getPlaybackChannel(id, options);
        if (!result.channel) return result;
        const decision = this._playbackDecision(result.channel, options);
        if (decision.format !== formerFormat || !decision.alternate) return decision.format ? {} : decision;
        const alternate = decision.alternate;
        return { ...alternate, url: this.getStreamUrl(id, alternate.extension) };
    }

    async getPlaybackChannel(id, options) {
        const { session, current, allowChannel } = options;
        const denied = { reason: 'channel-unavailable' };
        if (allowChannel) {
            const result = await this.getRecoveryChannel(id, options);
            return result.channel && (!current() || !allowChannel(result.channel)) ? denied : result;
        }
        if (!this._canAdmit(id, session, current)) return denied;
        try {
            const channels = await this.getPlaybackStreams();
            if (!this._canAdmit(id, session, current)) return denied;
            const channel = channels.find(stream => String(stream?.stream_id) === String(id));
            return channel ? { channel } : denied;
        } catch (error) {
            if (!this._canAdmit(id, session, current) || error?.statusCode === 401 || error?.statusCode === 403) return denied;
            return { reason: 'catalogue-unavailable', retryable: true };
        }
    }

    async getArchiveChannel(id, options) {
        return (await this.getRecoveryChannel(id, options)).channel ?? null;
    }

    /** Revalidate both provider resources before restoring a suspended Live source. */
    async getRecoveryChannel(id, { session, current, signal }) {
        const denied = { reason: 'channel-unavailable' };
        if (!this._canAdmit(id, session, current) || signal?.aborted) return denied;
        const options = { current, signal, bypassHttpCache: true };
        try {
            const [groups, list] = await Promise.allSettled([
                client.execute(Endpoint.liveCategories(), options),
                client.execute(Endpoint.liveStreams(), options),
            ]);
            if (!this._canAdmit(id, session, current) || signal?.aborted) return denied;
            for (const result of [groups, list]) {
                if (providerDenied(result.value) || [401, 403].includes(result.reason?.statusCode)) return denied;
            }
            if (groups.status !== 'fulfilled' || list.status !== 'fulfilled' || !Array.isArray(list.value)) {
                return { reason: 'catalogue-unavailable', retryable: true };
            }
            const matches = list.value.filter(channel => isMediaId(channel?.stream_id) && String(channel.stream_id) === String(id));
            const open = providerOpenCategories(groups.value);
            return matches.length === 1 && providerItemAllowed(matches[0], open) ? { channel: matches[0] } : denied;
        } catch { return denied; }
    }

    async checkReopen(id, options) {
        const result = await this.getPlaybackChannel(id, options);
        return result.channel ? this._playbackDecision(result.channel, { ...options, useChannelOutput: false }) : result;
    }

    _canAdmit(id, session, current) {
        return current() && !!session && !session.userInfo?.isExpired?.() && isMediaId(id) && Number(id) > 0;
    }

    _playbackDecision(stream, { session, current, output, autoOnce = false, tsVerified = false, alternate = false, useChannelOutput = true, acceptedChannelOutput, allowChannel }) {
        if (!this._canAdmit(stream?.stream_id, session, current) || allowChannel && !allowChannel(stream) ||
            Number(stream.locked) === 1 || Number(stream.is_locked) === 1) {
            return { reason: 'channel-unavailable' };
        }
        return selectLiveOutput({
            output, declared: stream.container_extension,
            allowed: session.userInfo?.allowedOutputFormats, autoOnce, tsVerified, alternate,
            channelOutput: useChannelOutput ? acceptedChannelOutput ?? channelOutput(stream.stream_id) : undefined,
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

    refreshCatalogue(current) {
        return refreshCatalogue(this._cache, CATALOGUE, current);
    }

    clearCache() {
        this._cache.clear();
    }
}

export default new LiveService();
