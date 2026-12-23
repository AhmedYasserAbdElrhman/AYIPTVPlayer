const visualIds = [
    'appearance.theme', 'appearance.accent', 'appearance.highContrast', 'appearance.focus',
    'appearance.focusWidth', 'text.family', 'text.size', 'text.weight', 'access.motion',
    'appearance.safeArea', 'browse.density',
];

/** A01–A09 and B03 require both an explicit visual ID and a supported catalogue choice. */
export function transferableAppearance(catalog, supports, saved) {
    const validated = catalog.clean('appearance', saved);
    const values = {};
    let customized = false;
    for (const definition of catalog.definitions) {
        const { id, owner, defaultValue } = definition;
        if (owner !== 'appearance' || !visualIds.includes(id)) continue;
        const value = validated[id] ?? defaultValue;
        if (!supports(definition, value)) continue;
        values[id] = value;
        if (value !== defaultValue) customized = true;
    }
    return customized ? catalog.clean('appearance', values) : Object.freeze({});
}
