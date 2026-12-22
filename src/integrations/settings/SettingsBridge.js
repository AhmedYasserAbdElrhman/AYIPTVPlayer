import { createCatalog, createSettings } from '../../settings/index.js';
import { createCapabilities } from './Capabilities.js';
import { createPreferencesStorage } from './PreferencesStorage.js';

/**
 * Compose only after verified ownership. Pass the reader alone to read-only consumers.
 * Action handlers own their confirmations and must recheck current before late effects.
 */
export function createSettingsBridge({
    session, isCurrent, storage, catalog = createCatalog(), capabilities, apply, actions = {},
}) {
    const core = createSettings({
        session, isCurrent, catalog, apply,
        supports: createCapabilities(capabilities),
        repository: createPreferencesStorage(storage, catalog),
    });
    const reader = Object.freeze({
        getSnapshot: core.getSnapshot, listSections: core.listSections, subscribe: core.subscribe,
    });
    const writer = Object.freeze({
        preview: core.preview, cancelPreview: core.cancelPreview, commit: core.commit,
        resetPreference: core.resetPreference, resetSection: core.resetSection,
        resetPreferences: core.resetPreferences, retryEffects: core.retryEffects,
    });
    const commands = new Map(Object.entries(actions));
    const current = () => reader.getSnapshot().ready;
    async function runAction(id) {
        if (!current()) return { ok: false, error: 'stale-session' };
        const command = commands.get(id);
        if (typeof command !== 'function') return { ok: false, error: 'unavailable' };
        let succeeded;
        try {
            succeeded = await command(current);
        } catch {
            succeeded = false;
        }
        if (!current()) return { ok: false, error: 'stale-session' };
        return succeeded === true ? { ok: true } : { ok: false, error: 'action-failed' };
    }
    return Object.freeze({
        initialize: core.initialize, reader, writer, runAction,
        activatePending: core.activatePending, dispose: core.dispose,
    });
}
