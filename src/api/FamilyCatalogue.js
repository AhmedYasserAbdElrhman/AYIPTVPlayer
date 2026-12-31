import LiveService from './LiveService.js';
import VodService from './VodService.js';
import SeriesService from './SeriesService.js';
import { providerItemAllowed, providerOpenCategories } from '../services/BrowsePolicy.js';
import { familyTarget } from '../services/FamilyTargets.js';

const catalogues = {
    live: [LiveService, fresh => LiveService.getStreams(null, fresh)],
    movie: [VodService, fresh => VodService.getStreams(null, fresh)],
    series: [SeriesService, fresh => SeriesService.getSeries(null, fresh)],
};

// An optional consumer must know whether either request was denied before it can fall back.
async function beforeBrowseFallback(requests) {
    const results = await Promise.allSettled(requests);
    const denied = results.find(({ reason }) => reason?.statusCode === 401 || reason?.statusCode === 403);
    const failure = denied ?? results.find(result => result.status === 'rejected');
    if (failure) throw failure.reason;
    return results.map(result => result.value);
}

/** Resolve source membership. Ambiguous IDs and provider-denied rows are ineligible. */
export async function familyCatalogue(access, type, current, { fresh = false, browseFallback = false } = {}) {
    const [service, items] = catalogues[type];
    const requests = [service.getCategories(fresh), items(fresh)];
    const [groups, media] = await (browseFallback ? beforeBrowseFallback(requests) : Promise.all(requests));
    if (!current()) return null;
    const open = providerOpenCategories(groups);
    const counts = new Map();
    const entries = new Map();
    for (const item of media) {
        const target = familyTarget(access, type, item);
        counts.set(target.id, (counts.get(target.id) || 0) + 1);
        if (providerItemAllowed(item, open)) entries.set(target.id, { item, target });
    }
    for (const [id, count] of counts) if (count !== 1) entries.delete(id);
    return {
        entries,
        groups: groups.filter(group => open.has(String(group.category_id))),
    };
}
