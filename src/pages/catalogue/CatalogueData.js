import { dateAdded, providerItemAllowed, providerOpenCategories } from '../../services/BrowsePolicy.js';
import { isMediaExtension, isMediaId } from '../../services/PlaybackReference.js';
import { formatters, isolate } from '../../i18n/formatters.js';
import { translate as t } from '../../i18n/translate.js';

export const SHORTCUTS = Object.freeze({
    favourites: '__favourites__', watched: '__last_watched__', recent: '__recent__',
});

export const SORTS = ['provider', 'newest', 'name'];

export function catalogueMetrics(metrics, style) {
    if (!style) return metrics;
    const gridColumns = Math.min(metrics.gridColumns, style === 'sidebar' ? 5 : 6);
    const gridPoster = metrics.gridPoster - (style === 'sidebar' ? 0 : 24);
    return { ...metrics, gridColumns, gridPoster, gridRow: gridPoster + Math.round((style === 'quick-browse' ? 62 : 96) * metrics.scale) };
}

export function detailsItem(item, adapter, locked = false) {
    const result = { [adapter.idKey]: adapter.id(item), category_id: item.category_id };
    if (locked) return result;
    if (isMediaExtension(item.container_extension)) result.container_extension = item.container_extension;
    for (const key of ['name', 'year', 'plot', 'description', 'genre', 'rating', 'rating_5based']) {
        const value = item[key];
        if (typeof value === 'number' && Number.isFinite(value) ||
            typeof value === 'string' && !/(?:https?:\/\/|\/\/[^/\s]+\.)/i.test(value)) result[key] = value;
    }
    return result;
}

export function eligibleCatalogueItems(categories, items, id) {
    let open;
    try { open = providerOpenCategories(categories); }
    catch { return []; }
    const byId = new Map();
    for (const item of items) {
        const value = id(item);
        if (!isMediaId(value)) continue;
        const key = String(value);
        byId.set(key, !byId.has(key) && providerItemAllowed(item, open) ? item : null);
    }
    return [...byId.values()].filter(Boolean);
}

export function catalogueShortcuts(items, { type, id, favourites, history, masked, hideRecent, now = Date.now() }) {
    const visible = new Map();
    const recent = [];
    const earliest = now - 30 * 86400000;
    for (const item of items) {
        if (masked(item)) continue;
        visible.set(String(id(item)), item);
        const added = dateAdded(item);
        if (added >= earliest && added <= now && added > 0) recent.push({ item, added });
    }
    const join = ids => [...new Set(ids)].map(key => visible.get(key)).filter(Boolean);
    const prefix = type + ':';
    const liked = favourites.filter(record => typeof record?.id === 'string' && record.id.startsWith(prefix)).map(record => record.id.slice(prefix.length));
    recent.sort((a, b) => b.added - a.added);
    const shortcuts = new Map([[SHORTCUTS.favourites, join(liked)]]);
    if (!hideRecent) {
        const watched = type === 'movie'
            ? history.filter(record => record?.contentType === 'movie').map(record => String(record.contentId))
            : history.filter(record => record?.contentType === 'episode').map(record => String(record.seriesId));
        shortcuts.set(SHORTCUTS.watched, join(watched));
    }
    shortcuts.set(SHORTCUTS.recent, recent.map(entry => entry.item));
    return shortcuts;
}

export function featureProjection(item, type, artwork) {
    const locale = formatters();
    const rating = item.rating || item.rating_5based;
    const year = item.year || (/^\d{4}/.exec(item.releaseDate || item.release_date || '')?.[0]);
    const meta = [year && locale.digits(year), item.genre && isolate(item.genre),
        rating && '★ ' + locale.digits(rating)].filter(Boolean).join(' · ');
    return {
        title: item.name,
        eyebrow: t(type === 'movie' ? 'movie' : 'seriesTitle'),
        meta,
        description: typeof (item.plot || item.description) === 'string' ? (item.plot || item.description).slice(0, 800) : '',
        backdrop: item.backdrop_path || item.backdrop,
        cover: item.cover || item.stream_icon,
        artwork,
    };
}
