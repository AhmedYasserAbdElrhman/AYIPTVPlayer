import { createAccountRetention, createCatalog } from '../settings/index.js';
import { ACCOUNT_DIRECTORY, createDataActions, RETENTION_MODE } from '../integrations/settings/DataActions.js';
import { createIndexedDbOwnerKeyStore, createOwnerProtection } from '../integrations/settings/OwnerProtection.js';
import Settings from '../config/settings.js';
import SettingsStorage from '../config/SettingsStorage.js';
import { AccountMigration } from './AccountMigration.js';
import { AccountScope } from './AccountScope.js';
import { createContentAccess } from './ContentAccess.js';

/**
 * Opt-in composition for App. Use the same Web Storage object as SettingsStorage.
 * Construct only when the combined foundation has been approved for this app.
 */
export function createRetainedAccountScope({
    storage = globalThis.localStorage, crypto = globalThis.crypto,
    keys = createIndexedDbOwnerKeyStore(globalThis.indexedDB), clock = Date.now,
    settingsOptions = {}, proveLegacyKey, legacyPreferences,
} = {}) {
    if (storage !== globalThis.localStorage) throw new Error('Account storage must match credential storage');
    const mode = storage.getItem(RETENTION_MODE);
    if (mode !== null && mode !== '1') throw new Error('Unrecognized account storage mode');
    if (mode === null) storage.setItem(RETENTION_MODE, '1');
    if (storage.getItem(RETENTION_MODE) !== '1') throw new Error('Account storage mode unavailable');

    const protection = createOwnerProtection({
        crypto, keys, hasAssociations: () => {
            const raw = storage.getItem(ACCOUNT_DIRECTORY);
            return raw !== null && JSON.parse(raw)?.owners?.length !== 0;
        },
    });
    const port = createDataActions({
        storage,
        removeCredentials(owner, options) {
            const result = SettingsStorage.removeScopedCredentials(owner, options);
            if (result && Settings.accountSession?.ownerId === owner.ownerId) Settings.forgetConnection();
            return result;
        },
    });
    const retention = createAccountRetention({ clock, port });
    const migration = new AccountMigration({ storage, proveLegacyKey });
    return new AccountScope({
        storage, ...protection, migration, legacyPreferences, retention, clock,
        createFamily: (binding, current) => createContentAccess({
            storage, crypto, ...protection, binding, current, clock,
        }),
        settingsOptions: {
            catalog: createCatalog(), capabilities: { 'appearance.highContrast': true }, ...settingsOptions,
        },
    });
}
