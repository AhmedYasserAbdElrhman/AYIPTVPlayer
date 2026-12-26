import SettingsStorage from './SettingsStorage.js';

/**
 * Application settings with reactive state management.
 * Supports event listeners for UI updates when settings change.
 */
class Settings {
    constructor() {
        this._listeners = new Set();
        
        this.server = {
            host: '',
            port: '',
            useSSL: false,
        };
        
        this.credentials = {
            username: '',
            password: '',
        };
        
        this.api = {
            timeout: 10000,       // 10 seconds
            retryAttempts: 2,
            retryDelay: 1000,     // 1 second between retries
            cacheTTL: 300000,     // 5 minutes default cache TTL
        };

        this.ui = {
            theme: 'dark',
            language: 'en',
            itemsPerPage: 20,
            autoplay: false,
        };

        this._initialized = false;
        this._saveRevision = 0;
        this.accountSession = null;
    }

    /**
     * Loads settings from encrypted storage.
     * Must be called once during startup before reading credentials.
     */
    async init(canRestore) {
        if (this._initialized) return;
        await this._loadFromStorage(canRestore);
        this._initialized = true;
    }

    /** Publish only after the verified connection has been durably saved. */
    async commitConnection({ server, credentials }, accountSession, current, publish) {
        const commit = await SettingsStorage.prepareSave({ ...this.export(), server, credentials, accountSession });
        if (!current()) throw new Error('Sign-in superseded');
        const confirmedState = commit();
        this.applyVerifiedConnection({ server, credentials }, accountSession);
        publish(confirmedState);
        this._notify('connection', this.export());
    }

    bindVerifiedSession(session, connection) {
        const confirmed = SettingsStorage.bindVerifiedSession(session);
        this.applyVerifiedConnection(connection ?? this, session);
        return confirmed;
    }

    applyVerifiedConnection({ server, credentials }, accountSession) {
        ++this._saveRevision;
        this.accountSession = accountSession;
        this.server = { ...server };
        this.credentials = { ...credentials };
    }

    /**
     * Updates API configuration.
     * @param {Partial<typeof this.api>} apiConfig
     */
    setApiConfig(apiConfig) {
        this.api = { ...this.api, ...apiConfig };
        this._saveToStorage();
        this._notify('api', this.api);
    }

    /**
     * Publishes an unscoped UI update after storage accepts it.
     * @param {Partial<typeof this.ui>} uiConfig
     * @param {() => boolean} [current] Active connection guard
     */
    async setUiConfig(uiConfig, current = () => true) {
        const ui = { ...this.ui, ...uiConfig };
        const revision = ++this._saveRevision;
        try {
            if (!current() || this.accountSession || SettingsStorage.scopedModeRequired()) {
                return { ok: false, error: 'stale-session' };
            }
            const commit = await SettingsStorage.prepareSave({ ...this.export(true), ui });
            if (!current() || revision !== this._saveRevision || SettingsStorage.scopedModeRequired()) {
                return { ok: false, error: 'stale-session' };
            }
            commit();
        } catch {
            return { ok: false, error: 'write-failed' };
        }
        this.ui = ui;
        this._notify('ui', this.ui);
        return { ok: true };
    }

    /**
     * Returns the full base URL for the Xtream server.
     * @returns {string}
     */
    getBaseUrl() {
        const protocol = this.server.useSSL ? 'https' : 'http';
        return `${protocol}://${this.server.host}:${this.server.port}`;
    }

    /**
     * Validates that all required connection details are set.
     * @returns {{ valid: boolean, missing: string[] }}
     */
    validate() {
        const missing = [];
        if (!this.server.host) missing.push('host');
        if (!this.server.port) missing.push('port');
        if (!this.credentials.username) missing.push('username');
        if (!this.credentials.password) missing.push('password');
        return { valid: missing.length === 0, missing };
    }

    /**
     * Exports all settings as a JSON object.
     * @param {boolean} [includeCredentials=false] - Whether to include sensitive data
     * @returns {Object}
     */
    export(includeCredentials = false) {
        const exported = {
            server: { ...this.server },
            api: { ...this.api },
            ui: { ...this.ui },
        };
        
        if (includeCredentials) {
            exported.credentials = { ...this.credentials };
            exported.accountSession = this.accountSession;
        }
        
        return exported;
    }

    /**
     * Imports settings from a JSON object.
     * @param {Object} data
     */
    import(data) {
        if (this._importing) this.accountSession = data.accountSession ?? null;
        if (data.server) {
            this.server = { ...this.server, ...data.server };
        }
        if (data.credentials) {
            this.credentials = { ...this.credentials, ...data.credentials };
        }
        if (data.api) {
            this.api = { ...this.api, ...data.api };
        }
        if (data.ui) {
            this.ui = { ...this.ui, ...data.ui };
        }
        if (!this._importing) {
            this._saveToStorage();
        }
        this._notify('import', this.export(false));
    }

    /**
     * Subscribes to settings changes.
     * @param {(key: string, value: any) => void} callback
     * @returns {() => void} Unsubscribe function
     */
    subscribe(callback) {
        this._listeners.add(callback);
        return () => this._listeners.delete(callback);
    }

    /**
     * Clears all settings and removes from storage.
     */
    reset() {
        ++this._saveRevision;
        try { SettingsStorage.clear(); } catch { return false; }
        this.forgetConnection();
        return true;
    }

    forgetConnection() {
        ++this._saveRevision;
        this.accountSession = null;
        this.server = { host: '', port: '', useSSL: false };
        this.credentials = { username: '', password: '' };
        this.ui = { theme: 'dark', language: 'en', itemsPerPage: 20, autoplay: false };
        this._notify('reset', null);
    }

    /**
     * Loads settings from encrypted storage.
     * @private
     */
    async _loadFromStorage(canRestore) {
        const data = await SettingsStorage.load(canRestore);
        if (data) {
            this._importing = true;
            this.import(data);
            this._importing = false;
        }
    }

    /**
     * Saves settings to encrypted storage (fire-and-forget).
     * @private
     */
    _saveToStorage() {
        const data = this.export(true); // include credentials for persistent login
        const revision = ++this._saveRevision;
        SettingsStorage.save(data, () => revision === this._saveRevision).catch(() =>
            console.error('[Settings] Save failed'),
        );
    }

    /**
     * Notifies all subscribers of a change.
     * @param {string} key
     * @param {any} value
     * @private
     */
    _notify(key, value) {
        for (const callback of this._listeners) {
            try {
                callback(key, value);
            } catch (error) {
                console.error('[Settings] Listener failed');
            }
        }
    }
}

// Export singleton instance
export default new Settings();