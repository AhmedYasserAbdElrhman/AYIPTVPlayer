/**
 * Configure at composition after the consumer and its supported choices are verified.
 * Absence is unavailable. The core never probes hardware or providers.
 * @param {Record<string, true | (string|number|boolean)[]>} [enabled]
 */
export function createCapabilities(enabled = {}) {
    const choices = new Map();
    for (const [id, values] of Object.entries(enabled)) {
        if (values === true) choices.set(id, true);
        else if (Array.isArray(values)) choices.set(id, new Set(values));
    }
    return (definition, value) => {
        const permitted = choices.get(definition.id);
        return permitted === true || permitted?.has(value) === true;
    };
}
