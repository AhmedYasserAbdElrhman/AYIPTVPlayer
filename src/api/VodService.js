import client from './XtreamClient.js';
import loadCatalogue, { refreshCatalogue } from './loadCatalogue.js';
import { Endpoint, Router, StreamType } from './router.js';
import Cache from '../utils/cache.js';
import { fetchWithCache } from '../utils/cacheHelpers.js';
import Settings from '../config/settings.js';

const CATEGORIES = ['vod_categories', Endpoint.vodCategories()];
const COMPLETE_LIST = ['vod_streams_all', Endpoint.vodStreams()];
const CATALOGUE = [CATEGORIES, COMPLETE_LIST];

/**
 * Service for all VOD (Movies) related API actions.
 */
class VodService {
    constructor() {
        this.catalogueRevision = 0;
        this._cache = new Cache(Settings.api.cacheTTL);
    }

    /**
     * Fetches all VOD categories.
     * @param {boolean} [forceRefresh=false]
     * @returns {Promise<Array>}
     */
    async getCategories(forceRefresh = false) {
        return loadCatalogue(this._cache, ...CATEGORIES, { forceRefresh, pair: CATALOGUE });
    }

    /**
     * Fetches all VOD streams, optionally filtered by category.
     * @param {number|string} [categoryId]
     * @param {boolean} [forceRefresh=false]
     * @returns {Promise<Array>}
     */
    async getStreams(categoryId = null, forceRefresh = false) {
        const cacheKey = categoryId ? `vod_streams_cat_${categoryId}` : COMPLETE_LIST[0];
        return loadCatalogue(this._cache, cacheKey, Endpoint.vodStreams(categoryId), {
            forceRefresh, filtered: !!categoryId, pair: categoryId ? undefined : CATALOGUE,
        });
    }

    /**
     * Fetches detailed info for a specific movie.
     * @param {number|string} vodId
     * @param {boolean} [forceRefresh=false]
     * @returns {Promise<Object>}
     */
    async getInfo(vodId, forceRefresh = false) {
        const cacheKey = `vod_info_${vodId}`;

        return fetchWithCache(this._cache, cacheKey, async () => {
            const data = await client.execute(Endpoint.vodInfo(vodId), {
                requestId: `vod_info_${vodId}`,
            });
            return data || {};
        }, { forceRefresh });
    }

    /**
     * Builds a playback URL for a VOD stream.
     * @param {number|string} streamId
     * @param {string} containerExtension
     * @returns {string}
     */
    getStreamUrl(streamId, containerExtension) {
        return Router.stream(StreamType.vod, streamId, containerExtension);
    }

    /**
     * Clears the VOD service cache.
     */
    getCachedCount() {
        const data = this._cache.get('vod_streams_all');
        return data ? data.length : null;
    }

    refreshCatalogue(current) {
        ++this.catalogueRevision;
        return refreshCatalogue(this._cache, CATALOGUE, current);
    }

    clearCache() {
        ++this.catalogueRevision;
        this._cache.clear();
    }
}

export default new VodService();
