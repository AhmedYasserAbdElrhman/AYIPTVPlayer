import { createCatalog } from './domain/definitions.js';
import { createPreferences } from './application/Preferences.js';

export { createCatalog };
export { SCREEN_STYLE_IDS, resolveScreenStyle } from './domain/screenStylePolicy.js';
export { HIDE_APPEARANCE_OFFER } from './domain/definitions.js';
export { validSession } from './application/ports.js';

/**
 * One disposable core per verified generation. Inject the same catalog in its repository.
 * Pass initialize only the proven owner's UI data after legacy settings have loaded.
 * Check both per-scope storage errors and effectStatus before admitting a consumer.
 * A successful write means durable confirmation. Failed effects may be retried separately.
 * @param {import('./application/ports.js').Options} options
 * @returns {import('./application/ports.js').Settings}
 */
export function createSettings({ catalog = createCatalog(), ...options }) {
    return createPreferences({ catalog, ...options });
}

export { RETENTION_MS, retentionDeadline } from './domain/retentionPolicy.js';
export { createAccountRetention } from './application/AccountRetention.js';
export { createAppearanceLibrary } from './application/AppearanceLibrary.js';
