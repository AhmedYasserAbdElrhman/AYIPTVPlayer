import { providerDenied } from './providerAccess.js';
import { providerItemAllowed, providerOpenCategories, providerUnlocked } from '../services/BrowsePolicy.js';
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
        this._cache = new Cache(Settings.api.cacheTTL);
    }

    /**
     * Fetches all series categories.
     * @param {boolean} [forceRefresh=false]
     * @returns {Promise<Array>}
     */
    async getCategories(forceRefresh = false) {
        return loadCatalogue(this._cache, ...CATEGORIES, { forceRefresh, pair: CATALOGUE });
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
        });
    }

    /** Resolve the current source catalogue before revealing or checking followed series. */
    async getEpisodeAccess({ current, signal, seriesIds }) {
        const options = { current, signal, bypassHttpCache: true };
        const [categories, series] = await Promise.all([
            client.execute(Endpoint.seriesCategories(), options),
            client.execute(Endpoint.series(), options),
        ]);
        if (!current() || signal?.aborted) return new Map();
        const open = providerOpenCategories(categories);
        if (!Array.isArray(series)) throw new TypeError('Invalid provider series');
        const requested = seriesIds && new Set(seriesIds.map(String));
        const eligible = new Map();
        const seen = new Set();
        for (const item of series) {
            if (!isMediaId(item?.series_id)) continue;
            const id = String(item.series_id);
            if (requested && !requested.has(id)) continue;
            if (seen.has(id)) eligible.delete(id);
            else if (providerItemAllowed(item, open)) eligible.set(id, item);
            seen.add(id);
        }
        return eligible;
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
        return refreshCatalogue(this._cache, CATALOGUE, current);
    }

    clearCache() {
        this._cache.clear();
    }
}

export default new SeriesService();
