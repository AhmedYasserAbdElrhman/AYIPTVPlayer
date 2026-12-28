/**
 * Pure conversion. The caller supplies only UI fields from the verified legacy owner.
 * Absence is distinct from an explicit false. Never infer player or grid preferences.
 */
export function migrateLegacy(record, kind, ui, definitions, supports) {
    if (record.legacyMigrated || !ui) return null;
    const candidates = {
        'appearance.highContrast': ui.highContrast,
        'appearance.theme': ui.theme,
        'locale.language': ui.language,
    };
    const changes = {};
    for (const d of definitions) {
        const value = candidates[d.id];
        if (d.owner !== kind || record.values[d.id] !== undefined || !d.allowed.includes(value)) continue;
        if (value === d.defaultValue && d.id !== 'appearance.highContrast') continue;
        if (supports(d, value)) changes[d.id] = value;
    }
    return Object.keys(changes).length ? Object.freeze({ ...record.values, ...changes }) : null;
}
