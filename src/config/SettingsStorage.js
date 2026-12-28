/**
 * Local storage adapter for application settings.
 *
 * Credentials are encrypted at rest using AES-256-GCM (Web Crypto API)
 * per WebOS Privacy Guideline and NIST SP 800-131A Rev 2.
 *
 * Storage format v2: credentials field is a base64-encoded ciphertext.
 * Legacy v1 (plain text) is auto-migrated on first load.
 */

import { RETENTION_MODE } from '../integrations/settings/DataActions.js';
import CryptoHelper from '../utils/CryptoHelper.js';

const STORAGE_KEY = 'iptv_settings';
const STORAGE_VERSION = 2;
const LEGACY_LOGOUT_KEY = 'iptv_legacy_logout_pending';
const LEGACY_LOGOUT_INTENT = '1';

function connectionData(value) {
    return value && typeof value === 'object' && typeof value.username === 'string'
        && typeof value.password === 'string';
}

class SettingsStorage {
    /**
     * Loads settings from storage, decrypting credentials.
     * @returns {Promise<Object|null>}
     */
    static async load(canRestore = () => true) {
        if (typeof localStorage === 'undefined') return null;

        try {
            if (this.hasPendingLegacyLogout()) return null;
            const stored = localStorage.getItem(STORAGE_KEY);
            if (!stored) return null;

            const data = JSON.parse(stored);

            if (!canRestore(data.accountSession)) return null;
            if (data._version != null && ![1, STORAGE_VERSION].includes(data._version)) return null;
            if (data._version === STORAGE_VERSION) {
                if (typeof data.credentials !== 'string') return null;
                const credentials = await this._decrypt(data.credentials);
                if (!canRestore(data.accountSession) || localStorage.getItem(STORAGE_KEY) !== stored) return null;
                this._loadedAnchor = stored;
                data.credentials = credentials;
            } else if (connectionData(data.credentials)) {
                // Complete the legacy upgrade once, before restoring a session.
                await this.save(data, () => canRestore(data.accountSession) && localStorage.getItem(STORAGE_KEY) === stored);
                if (!canRestore(data.accountSession)) return null;
            } else if (data.credentials != null) return null;

            delete data._version;
            return data;
        } catch (error) {
            console.error('[SettingsStorage] Failed to load settings');
            return null;
        }
    }

    static async _decrypt(ciphertext) {
        const credentials = JSON.parse(await CryptoHelper.decrypt(ciphertext));
        if (!connectionData(credentials)) throw new Error('Settings unavailable');
        return credentials;
    }

    /** Read only the validated active settings snapshot. */
    static readProtectedState() {
        const value = localStorage.getItem(STORAGE_KEY);
        if (value == null) return null;
        const data = JSON.parse(value);
        if (data._version !== STORAGE_VERSION || typeof data.credentials !== 'string') return null;
        if (this._loadedAnchor !== value) throw new Error('Settings changed');
        return { accountSession: data.accountSession, anchor: data.credentials, server: data.server };
    }

    /** Metadata only. Startup can reject a saved owner before decrypting its credentials. */
    static canRestoreSavedSession(canRestore) {
        const raw = localStorage.getItem(STORAGE_KEY);
        return raw !== null && canRestore(JSON.parse(raw)?.accountSession);
    }

    /** Read the exact loaded account for a verified manual retry. */
    static async readLoadedAccount(canRestore = session => session == null) {
        const raw = localStorage.getItem(STORAGE_KEY);
        const state = this.readProtectedState();
        const current = () => !!state && this._loadedAnchor === raw && localStorage.getItem(STORAGE_KEY) === raw &&
            !this.hasPendingLegacyLogout() && canRestore(state.accountSession);
        if (!current()) throw new Error('Unresolved local account data');
        const credentials = await this._decrypt(state.anchor);
        if (!current()) throw new Error('Unresolved local account data');
        return {
            username: credentials.username, server: state.server, ui: JSON.parse(raw).ui, current,
            matchesPassword: candidate => candidate === credentials.password,
            checkCredentials: predicate => predicate(credentials),
        };
    }

    static bindVerifiedSession(session) {
        const raw = localStorage.getItem(STORAGE_KEY);
        const state = this.readProtectedState();
        if (!state || state.accountSession != null || this.hasPendingLegacyLogout() ||
            localStorage.getItem(STORAGE_KEY) !== raw) throw new Error('Settings changed');
        const bound = JSON.stringify({ ...JSON.parse(raw), accountSession: session });
        localStorage.setItem(STORAGE_KEY, bound);
        if (localStorage.getItem(STORAGE_KEY) !== bound) throw new Error('Settings binding unavailable');
        this._loadedAnchor = bound;
        return this.readProtectedState();
    }

    static async prepareSave(data) {
        if (this.hasPendingLegacyLogout()) throw new Error('Pending sign-out cleanup');
        const anchor = localStorage.getItem(STORAGE_KEY);
        if (anchor != null) {
            const previous = JSON.parse(anchor);
            if (!previous || typeof previous !== 'object' || (previous._version != null
                && ![1, STORAGE_VERSION].includes(previous._version))) throw new Error('Settings unavailable');
            if (previous._version === STORAGE_VERSION) {
                if (typeof previous.credentials !== 'string') throw new Error('Settings unavailable');
                if (this._loadedAnchor !== anchor) await this._decrypt(previous.credentials);
            } else if (previous.credentials != null && !connectionData(previous.credentials)) {
                throw new Error('Settings unavailable');
            }
        }
        const toStore = { ...data, _version: STORAGE_VERSION };
        if (toStore.credentials) {
            toStore.credentials = await CryptoHelper.encrypt(JSON.stringify(toStore.credentials));
        }
        const snapshot = JSON.stringify(toStore);
        return () => {
            if (this.hasPendingLegacyLogout() || localStorage.getItem(STORAGE_KEY) !== anchor) {
                throw new Error('Settings changed');
            }
            localStorage.setItem(STORAGE_KEY, snapshot);
            this._loadedAnchor = snapshot;
            return { accountSession: toStore.accountSession, anchor: toStore.credentials, server: toStore.server };
        };
    }

    static async save(data, current) {
        const commit = await this.prepareSave(data);
        if (!current || current()) commit();
    }

    static scopedModeRequired() {
        return typeof localStorage !== 'undefined' && localStorage.getItem(RETENTION_MODE) !== null;
    }

    static removeScopedCredentials(owner, { expired = false } = {}) {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw === null) return true;
        const data = JSON.parse(raw);
        if (data?._version !== STORAGE_VERSION || typeof data.credentials !== 'string') return false;
        const saved = data.accountSession;
        if (!saved) return expired;
        if (saved.ownerId !== owner.ownerId) {
            return saved.styleId !== owner.styleId && saved.sourceId !== owner.sourceId;
        }
        if (saved.styleId !== owner.styleId || saved.sourceId !== owner.sourceId ||
            (!expired && (saved.generation !== owner.generation || saved.activationId !== owner.activationId)) ||
            localStorage.getItem(STORAGE_KEY) !== raw) return false;
        this.clear();
        return true;
    }

    static hasPendingLegacyLogout() {
        if (typeof localStorage === 'undefined') return false;
        const marker = localStorage.getItem(LEGACY_LOGOUT_KEY);
        if (marker == null) return false;
        if (marker !== LEGACY_LOGOUT_INTENT) throw new Error('Unrecognized sign-out cleanup intent');
        return true;
    }

    static beginLegacyLogout() {
        if (this.hasPendingLegacyLogout()) throw new Error('Sign-out cleanup already started');
        const credentialsBefore = localStorage.getItem(STORAGE_KEY);
        localStorage.setItem(LEGACY_LOGOUT_KEY, LEGACY_LOGOUT_INTENT);
        if (!this.hasPendingLegacyLogout()) throw new Error('Cannot begin sign-out cleanup');
        return credentialsBefore;
    }

    static cancelLegacyLogout(credentialsBefore) {
        if (localStorage.getItem(STORAGE_KEY) !== credentialsBefore) return false;
        return this.finishLegacyLogout();
    }

    static finishLegacyLogout() {
        if (!this.hasPendingLegacyLogout()) return false;
        localStorage.removeItem(LEGACY_LOGOUT_KEY);
        return !this.hasPendingLegacyLogout();
    }

    static clear() {
        localStorage.removeItem(STORAGE_KEY);
        if (localStorage.getItem(STORAGE_KEY) != null) throw new Error('Settings remain on disk');
        this._loadedAnchor = null;
    }
}

export default SettingsStorage;
