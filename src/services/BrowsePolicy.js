import { isMediaId } from './PlaybackReference.js';
import { createCatalog } from '../settings/index.js';

const ALL = '__all__';
const CATEGORY_SHORTCUTS = { favorites: '__favourites__', recent: '__recent__', watched: '__last_watched__' };

export function browseCapabilities() {
    return Object.fromEntries(createCatalog().definitions
        .filter(item => item.consumer === 'browse-library').map(item => [item.id, true]));
}

export function browseValues(reader) {
    if (!reader) return {};
    const snapshot = reader.getSnapshot();
    return snapshot.ready && !snapshot.errors?.account
        ? snapshot.effective ?? snapshot.saved ?? {} : { 'browse.artwork': 'none' };
}

export function categoryChoice(id) {
    if (id === ALL) return 'all';
    for (const [choice, key] of Object.entries(CATEGORY_SHORTCUTS)) if (key === id) return choice;
    return /^[0-9]{1,24}$/.test(id) ? 'category-' + id : 'all';
}

export function initialCategory({ restore, preference, last, eligible }) {
    if (restore !== undefined) return eligible.includes(restore) ? restore : ALL;
    const choice = preference === 'last' ? last : preference;
    const id = choice?.startsWith('category-') ? choice.slice(9) :
        Object.prototype.hasOwnProperty.call(CATEGORY_SHORTCUTS, choice) ? CATEGORY_SHORTCUTS[choice] : choice;
    return eligible.includes(id) ? id : ALL;
}

export function hiddenCategoryIds(values, type) {
    return new Set((values['browse.hiddenCategories.' + type] || '').split(',').filter(Boolean));
}

export function lockedCategory(category) {
    return ['locked', 'is_locked'].some(key => Number(category[key]) === 1);
}

const providerId = id => (typeof id === 'string' || Number.isSafeInteger(id)) && /^\d{1,24}$/.test(id);
const lockValues = [undefined, false, true, 0, 1, '0', '1'];
export function knownProviderLocks(item) {
    return !!item && lockValues.includes(item.locked) && lockValues.includes(item.is_locked);
}
export function providerUnlocked(item) {
    return knownProviderLocks(item) && !lockedCategory(item);
}

/** Source-specific access checks require known, unambiguous provider categories. */
export function providerOpenCategories(categories) {
    if (!Array.isArray(categories)) throw new TypeError('Invalid provider categories');
    const open = new Set();
    const known = new Set();
    for (const category of categories) {
        const id = String(category?.category_id);
        if (!providerId(category?.category_id) || known.has(id)) throw new TypeError('Invalid provider category');
        known.add(id);
        if (providerUnlocked(category)) open.add(id);
    }
    return open;
}

export function providerItemAllowed(item, openCategories) {
    return providerId(item?.category_id) && openCategories.has(String(item.category_id)) && providerUnlocked(item);
}

// An ambiguous provider ID must never select one of several conflicting records.
export function accessibleSeries(categories, series, seriesIds) {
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

export function eligibleItems(items, type, values, categories = []) {
    const blocked = hiddenCategoryIds(values, type);
    for (const category of categories) if (lockedCategory(category)) blocked.add(String(category.category_id));
    return items.filter(item => !blocked.has(String(item.category_id)) && !lockedCategory(item));
}

export function dateAdded(item) {
    for (const input of [item.added, item.date_added, item.created_at, item.timestamp]) {
        if (typeof input !== 'string' && typeof input !== 'number') continue;
        const number = Number(input);
        const time = Number.isFinite(number) ? (number < 1e12 ? number * 1000 : number) :
            /^\d{4}-\d{2}-\d{2}(?:T|$)/.test(input) ? Date.parse(input) : 0;
        if (time > 0 && time <= 8.64e15) return time;
    }
    return 0;
}

export function recentlyAdded(items, days, now) {
    const cutoff = now - days * 86400000;
    return items.filter(item => {
        const time = dateAdded(item);
        return time > 0 && time >= cutoff && time <= now;
    });
}

export function projectCatalogue(categories, items, type, values, language) {
    const hidden = hiddenCategoryIds(values, type);
    const visible = categories.filter(category => !lockedCategory(category) && !hidden.has(String(category.category_id)));
    const eligible = eligibleItems(items, type, values, categories);
    const sort = values['browse.sort.' + type];
    if (!['name', 'newest'].includes(sort)) return { categories: visible, items: eligible };
    const collator = sort === 'name' ? new Intl.Collator(language, { sensitivity: 'base', numeric: true }) : null;
    const sorted = eligible.map((item, index) => ({ item, index, date: collator ? 0 : dateAdded(item) }));
    sorted.sort((a, b) => {
        const order = collator ? collator.compare(a.item.name ?? '', b.item.name ?? '') : b.date - a.date;
        return order || a.index - b.index;
    });
    return { categories: visible, items: sorted.map(entry => entry.item) };
}

export function allowsArtwork(mode, type) {
    return mode !== 'none' && (mode !== 'logos' || type === 'live');
}

/** Track confirmed category selections for Last category. Never capture a search or list index. */
export function createBrowseVisit(bridge, type, current) {
    const reader = bridge?.reader;
    let queue = Promise.resolve();
    return {
        values: browseValues(reader),
        remember(id) {
            if (!bridge) return;
            const key = 'browse.lastCategory.' + type;
            const value = categoryChoice(id);
            queue = queue.then(async () => {
                if (!current()) return;
                const snapshot = reader.getSnapshot();
                if (!snapshot.ready || snapshot.errors?.account || (snapshot.saved[key] ?? 'all') === value) return;
                await bridge.writer.commit({ scope: 'account', expectedRevision: snapshot.revisions.account, values: { [key]: value } });
            }).catch(() => {});
        },
    };
}
