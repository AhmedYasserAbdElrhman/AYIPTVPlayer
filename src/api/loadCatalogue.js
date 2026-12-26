import client, { XtreamApiError } from './XtreamClient.js';
import { providerDenied } from './providerAccess.js';
import { captureAccountGuard } from '../services/AccountScope.js';
import { knownProviderLocks } from '../services/BrowsePolicy.js';
import { catalogueFreshness } from '../services/NetworkPreferences.js';
import { isMediaId } from '../services/PlaybackReference.js';
import { fetchWithCache } from '../utils/cacheHelpers.js';

class InvalidCatalogue extends Error {}

const TEXT_FIELDS = ['name', 'category_name', 'stream_icon', 'cover', 'container_extension', 'plot', 'description'];

const accessDenied = error => error?.statusCode === 401 || error?.statusCode === 403;

async function readCatalogue(key, endpoint, { current, signal, bypassHttpCache, request }) {
    const data = request ? await request(key, endpoint) :
        await client.execute(endpoint, { requestId: key, current, signal, bypassHttpCache });
    if (providerDenied(data)) throw new XtreamApiError('Provider denied catalogue access', 403);
    const idField = endpoint.action.endsWith('_categories') ? 'category_id' :
        endpoint.action === 'get_series' ? 'series_id' : 'stream_id';
    const valid = Array.isArray(data) && data.every(item =>
        isMediaId(item?.[idField]) && knownProviderLocks(item) &&
        (item.category_id == null || item.category_id === '' || isMediaId(item.category_id)) &&
        TEXT_FIELDS.every(field => item[field] == null || typeof item[field] === 'string'));
    if (!valid) throw new InvalidCatalogue('Invalid catalogue response');
    return data;
}

/** Lists and categories are complete snapshots. Admission must use a fresh provider response. */
export default async function loadCatalogue(cache, key, endpoint, {
    forceRefresh = false, fresh = false, filtered = false, pair, request,
} = {}) {
    const current = captureAccountGuard();
    const policy = filtered ? undefined : catalogueFreshness();
    const timed = !!pair && Number.isFinite(policy);
    const ttl = filtered ? undefined : Infinity;
    const keys = timed ? pair.map(([member]) => member) : [];
    const previousGroup = timed ? cache.groupIdentity(keys) : null;
    const previous = policy === undefined || (timed && !previousGroup) ? null : cache.lastGood(key);
    const admission = fresh && timed;
    const requestKey = admission ? key + ':admission' : key;
    // Live browsing and admission may share a pending transfer only if it is provider-fresh.
    const bypassHttpCache = policy !== undefined || forceRefresh || fresh || key === 'live_streams_all';
    const read = async signal => {
        try {
            return await readCatalogue(requestKey, endpoint, { current, signal, bypassHttpCache, request });
        } catch (error) {
            if (accessDenied(error) && !signal.aborted && current()) {
                if (admission) for (const [member] of pair) cache.discardValue(member);
                else cache.discardValue(key);
            }
            throw error;
        }
    };
    try {
        if (timed && !fresh) {
            if (!forceRefresh && previousGroup) {
                const values = new Map(keys.map(member => [member, cache.get(member, policy)]));
                if (keys.every(member => values.get(member) !== null)) return values.get(key);
            }
            return (await refreshCatalogue(cache, pair, current, request)).get(key);
        }
        if (admission) {
            const pending = cache.pendingGroup(key);
            if (pending) return (await pending).get(key);
            return await cache.load(requestKey, read, true, ttl, { current, shareRefresh: true, publish: false });
        }
        return await fetchWithCache(cache, key, read, {
            forceRefresh: forceRefresh || fresh, readTTL: policy, ttl, shareRefresh: bypassHttpCache, current,
        });
    } catch (error) {
        if (!fresh && !forceRefresh && current() && !accessDenied(error)) {
            if (previous !== null && cache.lastGood(key) === previous &&
                (!timed || cache.groupIdentity(keys) === previousGroup)) return previous;
            if (policy === undefined && error instanceof InvalidCatalogue) return [];
        }
        throw error;
    }
}

/** Publish timed and manual refreshes only after both validated responses are present. */
export function refreshCatalogue(cache, entries, available, request) {
    const accountCurrent = captureAccountGuard();
    const current = () => accountCurrent() && available();
    return cache.loadGroup(entries.map(([key]) => key), async signal => {
        const results = await Promise.allSettled(entries.map(([key, endpoint]) =>
            readCatalogue(key, endpoint, { current, signal, bypassHttpCache: true, request })));
        const failure = results.find(result => accessDenied(result.reason)) ??
            results.find(result => result.status === 'rejected');
        if (failure) {
            if (accessDenied(failure.reason) && !signal.aborted && current()) {
                for (const [key] of entries) cache.discardValue(key);
            }
            throw failure.reason;
        }
        return new Map(entries.map(([key], index) => [key, results[index].value]));
    }, Infinity, current);
}
