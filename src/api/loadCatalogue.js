import client from './XtreamClient.js';
import { captureAccountGuard } from '../services/AccountScope.js';
import { catalogueFreshness } from '../services/NetworkPreferences.js';
import { fetchWithCache } from '../utils/cacheHelpers.js';

class InvalidCatalogue extends Error {}

/** Lists and categories are complete snapshots. Admission must use a fresh provider response. */
export default async function loadCatalogue(cache, key, endpoint, { forceRefresh = false, fresh = false, filtered = false } = {}) {
    const current = captureAccountGuard();
    const policy = filtered ? undefined : catalogueFreshness();
    const ttl = filtered ? undefined : Infinity;
    const previous = policy === undefined ? null : cache.lastGood(key);
    // Live browsing and admission may share a pending transfer only if it is provider-fresh.
    const bypassHttpCache = policy !== undefined || forceRefresh || fresh || key === 'live_streams_all';
    const read = async signal => {
        const data = await client.execute(endpoint, { requestId: key, current, signal, bypassHttpCache });
        if (!Array.isArray(data)) throw new InvalidCatalogue('Invalid catalogue response');
        return data;
    };
    try {
        return await fetchWithCache(cache, key, read, {
            forceRefresh: forceRefresh || fresh, readTTL: policy, ttl, shareRefresh: bypassHttpCache, current,
        });
    } catch (error) {
        if (!fresh && !forceRefresh && current() && ![401, 403].includes(error?.statusCode)) {
            if (previous !== null && cache.lastGood(key) === previous) return previous;
            if (policy === undefined && error instanceof InvalidCatalogue) return [];
        }
        throw error;
    }
}
