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

/** Resolve source membership. Ambiguous IDs and provider-denied rows are ineligible. */
export async function familyCatalogue(access, type, current, { fresh = false } = {}) {
    const [service, items] = catalogues[type];
    const [groups, media] = await Promise.all([service.getCategories(fresh), items(fresh)]);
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
