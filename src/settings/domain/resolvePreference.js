import { acceptsPreferenceValue } from './definitions.js';

/** Capability and type restrictions apply before either a saved or temporary choice. */
export function resolvePreference(definition, value, fallback, supports) {
    return acceptsPreferenceValue(definition, value) && supports(definition, value) ? value : fallback;
}

/** Return only valid current-item overrides. Ignore a conflicting pair as a unit. */
export function resolveOverrides(catalog, overrides, effective, supports) {
    const item = {};
    for (const d of catalog.definitions) {
        const value = overrides?.[d.id];
        if (resolvePreference(d, value, undefined, supports) !== undefined) item[d.id] = value;
    }
    if (!Object.keys(item).length) return item;
    const proposed = { ...effective, ...item };
    for (const scope of ['account', 'appearance']) {
        const valid = catalog.clean(scope, proposed);
        for (const d of catalog.definitions) {
            if (d.owner === scope && valid[d.id] === undefined) delete item[d.id];
        }
    }
    return item;
}
