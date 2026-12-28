import { providerDenied } from './providerAccess.js';
import { captureAccountGuard } from '../services/AccountScope.js';
import { accessibleSeries, providerUnlocked } from '../services/BrowsePolicy.js';
import { isMediaExtension, isMediaId } from '../services/PlaybackReference.js';
import client from './XtreamClient.js';
import loadCatalogue, { refreshCatalogue } from './loadCatalogue.js';
import { Endpoint, Router, StreamType } from './router.js';
import Cache from '../utils/cache.js';
import { fetchWithCache } from '../utils/cacheHelpers.js';
import Settings from '../config/settings.js';

const CATEGORIES = ['series_categories', Endpoint.seriesCategories()];
const COMPLETE_LIST = ['series_all', Endpoint.series()];
const CATALOGUE = [CATEGORIES, COMPLETE_LIST];

/**
 * Service for all TV Series related API actions.
 */
class SeriesService {
    constructor() {
        this.catalogueRevision = 0;
        this._accessObservers = new Set();
        this._cache = new Cache(Settings.api.cacheTTL);
        this._requestCatalogue = this._requestCatalogue.bind(this);
    }

    // Browse and access checks validate different fields. Share the live transfer
    // before validation, never a previous browse snapshot or a caller's lifetime.
    _requestCatalogue(key, endpoint) {
        const current = captureAccountGuard();
        return this._cache.load(key + ':transfer', signal => client.execute(endpoint, {
            requestId: key, current, signal, bypassHttpCache: true,
        }), true, undefined, { current, shareRefresh: true, publish: false });
    }

    /**
     * Fetches all series categories.
     * @param {boolean} [forceRefresh=false]
     * @returns {Promise<Array>}
     */
    async getCategories(forceRefresh = false) {
        return loadCatalogue(this._cache, ...CATEGORIES, { forceRefresh, pair: CATALOGUE, request: this._requestCatalogue });
    }

    /**
     * Fetches all series, optionally filtered by category.
     * @param {number|string} [categoryId]
     * @param {boolean} [forceRefresh=false]
     * @returns {Promise<Array>}
     */
    async getSeries(categoryId = null, forceRefresh = false) {
        const cacheKey = categoryId ? `series_cat_${categoryId}` : COMPLETE_LIST[0];
        return loadCatalogue(this._cache, cacheKey, Endpoint.series(categoryId), {
            forceRefresh, filtered: !!categoryId, pair: categoryId ? undefined : CATALOGUE,
            request: categoryId ? undefined : this._requestCatalogue,
        });
    }

    async _sharedCatalogue(signal) {
        const pending = Promise.all(CATALOGUE.map(([key, endpoint]) => this._requestCatalogue(key, endpoint)));
        if (!signal) return pending;
        // A closing reader can leave without cancelling the transfer for the other readers.
        let cancel;
        const cancelled = new Promise(resolve => { cancel = () => resolve(null); });
        signal.addEventListener('abort', cancel, { once: true });
        try {
            return await Promise.race([pending, cancelled]);
        } finally {
            signal.removeEventListener('abort', cancel);
        }
    }

    observeEpisodeAccess(listener) {
        this._accessObservers.add(listener);
        return () => this._accessObservers.delete(listener);
    }

    _publishEpisodeAccess(seriesIds, entries) {
        for (const listener of this._accessObservers) listener(seriesIds, entries);
    }

    /** Only initial reads may join an in-flight catalogue. Playback and publication need a new sample. */
    async getEpisodeAccess({ current, signal, seriesIds, sharePending = false }) {
        const catalogueRevision = this.catalogueRevision;
        const active = () => current() && !signal?.aborted && catalogueRevision === this.catalogueRevision;
        if (!active()) return new Map();
        const options = { current: active, signal, bypassHttpCache: true };
        let entries;
        try {
            const documents = sharePending ? await this._sharedCatalogue(signal) :
                await Promise.all(CATALOGUE.map(([, endpoint]) => client.execute(endpoint, options)));
            if (!documents || !active()) return new Map();
            entries = accessibleSeries(...documents, seriesIds);
        } catch (error) {
            if (active()) this._publishEpisodeAccess(seriesIds, null);
            throw error;
        }
        this._publishEpisodeAccess(seriesIds, entries);
        return entries;
    }

    /**
     * Fetches detailed info for a specific series.
     * @param {number|string} seriesId
     * @param {boolean} [forceRefresh=false]
     * @returns {Promise<Object>}
     */
    async getInfo(seriesId, forceRefresh = false) {
        const cacheKey = `series_info_${seriesId}`;

        return fetchWithCache(this._cache, cacheKey, async () => {
            const data = await client.execute(Endpoint.seriesInfo(seriesId), {
                requestId: `series_info_${seriesId}`,
            });
            return data || {};
        }, { forceRefresh });
    }

    /** Verify exact, unambiguous membership without constructing the episode URL. */
    async getPlaybackEpisode({ seriesId, season, contentId }, { current, signal } = {}) {
        if (![seriesId, season, contentId].every(isMediaId) || !current?.() || signal?.aborted) return null;
        const data = await client.execute(Endpoint.seriesInfo(seriesId), { current, signal, bypassHttpCache: true });
        if (!current() || signal?.aborted || providerDenied(data) ||
            data?.info?.series_id != null && String(data.info.series_id) !== String(seriesId)) return null;
        if (!data?.episodes || typeof data.episodes !== 'object' || Array.isArray(data.episodes)) return null;
        let match;
        for (const [key, episodes] of Object.entries(data.episodes)) {
            if (!isMediaId(key) || !Array.isArray(episodes)) return null;
            for (const [index, episode] of episodes.entries()) {
                if (String(episode?.id) !== String(contentId)) continue;
                if (match || key !== String(season) || !providerUnlocked(episode) ||
                    (episode.season != null && String(episode.season) !== key) ||
                    (episode.series_id != null && String(episode.series_id) !== String(seriesId)) ||
                    ['hidden', 'is_hidden', 'failed'].some(field => episode[field] === true ||
                        episode[field] === 'true' || Number(episode[field]) === 1)) return null;
                const extension = episode.container_extension || 'mp4';
                if (!isMediaExtension(extension)) return null;
                match = { seriesId: String(seriesId), season: key, episode, episodes, index, extension };
            }
        }
        return match ?? null;
    }

    /**
     * Builds a playback URL for a series episode.
     * @param {number|string} episodeId
     * @param {string} containerExtension
     * @returns {string}
     */
    getEpisodeUrl(episodeId, containerExtension) {
        return Router.stream(StreamType.series, episodeId, containerExtension);
    }

    /**
     * Clears the series service cache.
     */
    getCachedCount() {
        const data = this._cache.get('series_all');
        return data ? data.length : null;
    }

    refreshCatalogue(current) {
        ++this.catalogueRevision;
        return refreshCatalogue(this._cache, CATALOGUE, current, this._requestCatalogue);
    }

    clearCache() {
        ++this.catalogueRevision;
        this._cache.clear();
    }
}

export default new SeriesService();
