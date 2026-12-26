import client from './XtreamClient.js';
import LiveService from './LiveService.js';
import VodService from './VodService.js';
import SeriesService from './SeriesService.js';
import EpgService from './EpgService.js';
import ImageCache from '../utils/ImageCache.js';
import { Endpoint } from './router.js';
import Settings from '../config/settings.js';
import AuthResponse from '../models/AuthResponse.js';
import SettingsStorage from '../config/SettingsStorage.js';
import { accountScope, advanceAccountEpoch, captureAccountGuard, matchesVerifiedLegacyAccount } from '../services/AccountScope.js';
import {
    clearLegacyAccountData, containsCredentialText, legacyAccountDataStatus, initialEpisodeChecks,
    needsLegacyQuarantine, readAccountData, LEGACY_RECOVERY_REQUIRED,
} from '../services/AccountMigration.js';
import { createPreferencesStorage } from '../integrations/settings/PreferencesStorage.js';
import { subscriptionSummary } from '../integrations/settings/Diagnostics.js';
import { createSettingsBridge } from '../integrations/settings/SettingsBridge.js';

function requireSafeLegacyData(scope, containsCredential = value => containsCredentialText(value, Settings.credentials),
    quarantineCurrent) {
    if (!scope?.retention) return;
    let status;
    try {
        status = quarantineCurrent ? (quarantineCurrent() ? 'quarantined' : 'unsafe') :
            legacyAccountDataStatus(scope.storage, { containsCredential });
    } catch { throw new Error('Account migration could not be completed'); }
    if (status === 'unsafe') throw new Error(LEGACY_RECOVERY_REQUIRED);
}

/**
 * Handles authentication and connection verification.
 */
class XtreamAuth {
    constructor() {
        this._session = null;
        this._accountSummary = null;
        this._request = 0;
        this._connectionGeneration = 0;
    }

    /**
     * Authenticates with the server.
     * @param {string} host
     * @param {string} port
     * @param {string} username
     * @param {string} password
     * @param {boolean} [useSSL=false]
     * @param {AbortSignal} [signal]
     * @returns {Promise<AuthResponse>}
     */
    async login(host, port, username, password, useSSL = false, signal) {
        if (signal?.aborted) throw new Error('Sign-in superseded');
        if (!this.prepareAccountAccess()) throw new Error('Pending sign-out cleanup');
        const retention = accountScope()?.retention;
        if (retention && !retention.canRestore(null) && SettingsStorage.canRestoreSavedSession(session => session == null)) {
            throw new Error(LEGACY_RECOVERY_REQUIRED);
        }
        const server = { host: host.replace(/\/+$/, ''), port, useSSL };
        return this._authenticate({ server, credentials: { username, password } }, false, signal);
    }

    async _authenticate(connection, restoring, signal) {
        const { server, credentials } = connection;
        if (!server.host || !server.port || !credentials.username || !credentials.password) {
            throw new Error('Missing required connection details');
        }

        const scope = accountScope();
        const initialState = scope ? SettingsStorage.readProtectedState() : null;
        const persisted = () => !scope || JSON.stringify(SettingsStorage.readProtectedState()) === JSON.stringify(initialState);
        const request = ++this._request;
        const current = () => request === this._request && accountScope() === scope && !signal?.aborted;
        const ensureCurrent = () => { if (!current()) throw new Error('Sign-in superseded'); };
        const data = await client.execute(Endpoint.serverInfo(), {
            connection, requestId: 'auth_login', current, signal,
        });
        ensureCurrent();
        if (!data?.user_info) throw new Error('Invalid server response: missing user_info');

        const authResponse = AuthResponse.fromApi(data);
        if (!authResponse.userInfo.isAuthenticated()
            || (authResponse.userInfo.username && authResponse.userInfo.username !== credentials.username)) {
            throw new Error('Authentication failed: invalid credentials');
        }
        // Authentication output is used for status and capabilities, not as a credential store.
        authResponse.userInfo.password = '';
        authResponse.userInfo.message = '';

        const summary = scope ? subscriptionSummary(data.user_info, Date.now()) : null;
        // The verification response, including provider identity, must precede expiry and matching.
        if (scope?.retention && !this.prepareAccountAccess()) throw new Error('Pending sign-out cleanup');
        return this._activateVerified({
            connection, authResponse, summary, scope, restoring, initialState, persisted, current, ensureCurrent,
        });
    }

    async _activateVerified(context, retry = true) {
        const { scope, restoring, persisted, current } = context;
        let admission;
        try {
            return await this._publishVerified(context, claim => { admission = claim; });
        } catch (error) {
            if (!retry || restoring || !scope?.retention || !current() || !persisted() ||
                (!admission?.expired() && error?.code !== 'account-directory-changed') ||
                !this.prepareAccountAccess()) throw error;
            // Local staging crossed expiry. Reuse the current verified response against the fresh directory.
            return this._activateVerified(context, false);
        }
    }

    async _publishVerified({ connection, authResponse, summary, scope, restoring, initialState, persisted, current, ensureCurrent },
        captureAdmission) {
        let binding = null;
        let admission = null;
        let legacy = null;
        let legacyContext = null;
        let loadedConnection = null;
        let durable = null;
        let bindLegacy = false;
        let retryBound = false;
        let migration = null;
        let expectedState = initialState;
        const mayPublish = () => current() && !this.hasPendingLegacyLogout() && persisted()
            && (!bindLegacy || scope.retention.canRestore(null))
            && (!legacyContext || legacyContext.current())
            && (!scope || (scope.isCandidateEligible(binding) && (!admission || admission.current())));
        const requireEligible = () => { if (!mayPublish()) throw new Error('Account activation unavailable'); };
        const previousCredentials = Settings.credentials;
        const containsCredential = value => containsCredentialText(value, connection.credentials) ||
            containsCredentialText(value, previousCredentials) ||
            legacyContext?.checkCredentials(saved => containsCredentialText(value, saved));
        const preferences = scope?.retention && createPreferencesStorage(scope.storage, scope.settingsOptions.catalog);
        const mayRecoverHistory = (guard = mayPublish) => {
            if (!preferences) return true;
            const result = preferences.read({ ...binding, kind: 'account' }, guard);
            if (!result.ok) throw new Error('Cannot load account preferences');
            return (result.values['privacy.record'] ?? 'history-progress') === 'history-progress';
        };
        const requireHistoryPermission = (guard = mayPublish) => {
            if (migration?.requiresHistoryPermission && !mayRecoverHistory(guard)) throw new Error(LEGACY_RECOVERY_REQUIRED);
        };
        const maySave = () => {
            if (!mayPublish()) return false;
            requireSafeLegacyData(scope, containsCredential);
            requireHistoryPermission();
            return true;
        };
        if (scope) {
            if (!persisted() || (restoring && !initialState)) throw new Error('Cannot verify saved account');
            const state = initialState;
            const saved = state?.accountSession;
            if (!restoring && state && !saved && scope.retention) {
                if (!scope.retention.canRestore(null)) throw new Error(LEGACY_RECOVERY_REQUIRED);
                legacyContext = await SettingsStorage.readLoadedAccount();
                ensureCurrent();
                if (!persisted() || !matchesVerifiedLegacyAccount(connection, authResponse.userInfo.username, legacyContext)) {
                    throw new Error('Unresolved local account data');
                }
            }
            if (legacyContext?.matchesPassword(connection.credentials.password)) {
                loadedConnection = { ...connection, server: legacyContext.server };
            }
            const identity = await scope.resolve(connection, authResponse.userInfo.username, () => current() && persisted());
            ensureCurrent();
            if (scope.retention) scope.confirmsIdentity(identity);
            const sameSavedOwner = saved?.ownerId === identity.ownerId && saved.styleId === identity.styleId &&
                saved.sourceId === identity.sourceId;
            if (!restoring && sameSavedOwner && scope.retention && this._session === null &&
                needsLegacyQuarantine(scope.storage, readAccountData(scope.storage, identity), containsCredential)) {
                if (!scope.retention.canRestore(saved)) throw new Error(LEGACY_RECOVERY_REQUIRED);
                legacyContext = await SettingsStorage.readLoadedAccount(session => scope.retention.canRestore(session));
                ensureCurrent();
                if (!persisted() || !matchesVerifiedLegacyAccount(connection, authResponse.userInfo.username, legacyContext) ||
                    !legacyContext.matchesPassword(connection.credentials.password)) throw new Error(LEGACY_RECOVERY_REQUIRED);
                loadedConnection = { ...connection, server: legacyContext.server };
                retryBound = true;
            }
            const restoreBinding = restoring || retryBound;
            if (restoreBinding && saved && (!sameSavedOwner || !Number.isSafeInteger(saved.generation) ||
                saved.generation < 1)) throw new Error('Cannot verify saved account');

            const prior = saved?.generation ?? this._connectionGeneration;
            if (!Number.isSafeInteger(prior) || prior < 0 || prior >= Number.MAX_SAFE_INTEGER) {
                throw new Error('Cannot verify account generation');
            }
            const activationId = restoreBinding ? (saved?.activationId ?? identity.sourceId) : scope.issueSessionId();
            if (typeof activationId !== 'string' || !/^[a-z0-9_-]{16,128}$/i.test(activationId)) {
                throw new Error('Cannot verify account activation');
            }
            binding = Object.freeze({ ...identity, activationId, generation: restoreBinding && saved ? prior : prior + 1 });
            admission = scope.admit(binding);
            captureAdmission(admission);
            requireEligible();
            // Only a verified match to the previous saved context can claim legacy data.
            const legacyVerified = !saved && ((restoring && !!state) || !!legacyContext);
            if (scope.retention && (admission?.returning || legacyVerified ||
                (restoreBinding && saved?.suppressAppearanceOffer === true))) {
                binding = Object.freeze({ ...binding, suppressAppearanceOffer: true });
            }
            bindLegacy = legacyVerified && !!scope.retention;
            if (legacyVerified) legacy = scope.legacyPreferences?.(binding, legacyContext ? legacyContext.ui : Settings.ui);
            migration = await scope.migration.run({
                session: binding, connection: loadedConnection ?? connection, current: mayPublish,
                legacyVerified, mayRecoverHistory, containsCredential,
                quarantineAnchor: scope.retention && (restoreBinding || (bindLegacy && loadedConnection))
                    ? state?.anchor : undefined,
            });
            requireEligible();
            requireSafeLegacyData(scope, containsCredential, migration?.quarantineCurrent);
            durable = () => {
                const latest = SettingsStorage.readProtectedState();
                return !!latest && JSON.stringify(latest) === JSON.stringify(expectedState);
            };
            if (restoreBinding && !durable()) throw new Error('Cannot verify saved account');
        }

        const bridge = scope && createSettingsBridge({
            ...scope.settingsOptions, session: binding, storage: scope.storage, retention: scope.retention,
            notificationDefault: initialEpisodeChecks(scope.storage, binding),
            readNotificationDefault: () => initialEpisodeChecks(scope.storage, binding),
            isCurrent: candidate => candidate.ownerId === binding.ownerId && candidate.styleId === binding.styleId
                && candidate.generation === binding.generation && (bindLegacy ? mayPublish() : scope.isCurrent(binding)),
        });
        const publish = confirmedState => {
            requireSafeLegacyData(scope, containsCredential, migration?.quarantineCurrent);
            if (scope && confirmedState) expectedState = confirmedState;
            if (migration?.upgradeRecord && scope.retention) {
                const verified = () => current() && durable() && !this.hasPendingLegacyLogout() &&
                    scope.isCandidateEligible(binding) && admission.current();
                requireHistoryPermission(verified);
                scope.migration.finishLegacyUpgrade(binding, migration.upgradeRecord, verified);
            }
            if (admission && !admission.activate()) {
                this._retireSession();
                Settings.forgetConnection();
                throw new Error('Cannot finalize account activation');
            }
            this._connectionGeneration++;
            this._session = authResponse;
            this._accountSummary = summary;
            if (scope) {
                scope.bind(binding, durable);
                scope.attachBridge(bridge);
            }
            this._invalidateCaches();
        };
        requireEligible();
        if (bindLegacy) {
            try {
                // Keep the proof on the exact legacy envelope until all proven preferences are installed.
                const initialized = await bridge.initialize({ legacyUI: legacy });
                requireEligible();
                if (!initialized.ok || initialized.effectStatus !== 'applied') {
                    throw new Error('Cannot load account preferences');
                }
                const publishLegacy = confirmed => {
                    bindLegacy = false;
                    publish(confirmed);
                };
                requireHistoryPermission();
                if (restoring || loadedConnection) {
                    requireSafeLegacyData(scope, containsCredential, migration?.quarantineCurrent);
                    let confirmed;
                    try { confirmed = Settings.bindVerifiedSession(binding, loadedConnection); }
                    catch { throw new Error('Cannot save verified connection'); }
                    publishLegacy(confirmed);
                } else await Settings.commitConnection(connection, binding, maySave, publishLegacy);
            } catch (error) {
                bridge.dispose();
                if (current()) Settings.forgetConnection();
                throw error;
            }
            ensureCurrent();
            return authResponse;
        }

        if (retryBound) {
            try {
                Settings.applyVerifiedConnection(loadedConnection, binding);
                publish();
            } catch (error) {
                bridge.dispose();
                if (current()) Settings.forgetConnection();
                throw error;
            }
        } else if (restoring) publish();
        else {
            try { await Settings.commitConnection(connection, binding, maySave, publish); }
            catch (error) {
                if ([LEGACY_RECOVERY_REQUIRED, 'Account migration could not be completed'].includes(error?.message)) throw error;
                throw new Error('Cannot save verified connection');
            }
        }
        ensureCurrent();

        if (bridge) {
            const initialized = await bridge.initialize({ legacyUI: legacy });
            ensureCurrent();
            if (scope.retention && (!initialized.ok || initialized.effectStatus !== 'applied')) {
                this._retireSession();
                Settings.forgetConnection();
                throw new Error('Cannot load account preferences');
            }
            if (!scope.isCurrent(binding)) throw new Error('Account session no longer current');
        }
        ensureCurrent();
        return authResponse;
    }

    _invalidateCaches() {
        advanceAccountEpoch();
        client.abortAll();
        LiveService.clearCache();
        VodService.clearCache();
        SeriesService.clearCache();
        EpgService.clearCache();
        ImageCache.clear();
        this.onConnectionChanged?.();
    }

    captureSessionGuard() {
        return captureAccountGuard();
    }

    captureAccountSummary() {
        if (!accountScope() || !this._accountSummary) return null;
        const current = this.captureSessionGuard();
        return () => current() && this.isAuthenticated() ? this._accountSummary : null;
    }

    getSession() {
        return this.isAuthenticated() ? this._session : null;
    }

    isAuthenticated() {
        const scope = accountScope();
        return this._session !== null && !this.hasPendingLegacyLogout() && (!scope || !!scope.capture());
    }

    isExpired() {
        if (!this._session) return true;
        return this._session.userInfo.isExpired();
    }

    getAccountStatus() {
        if (!this._session) return 'Not connected';
        return this._session.userInfo.status || 'Unknown';
    }

    getMaxConnections() {
        if (!this._session) return 0;
        return this._session.userInfo.maxConnections || 0;
    }

    getActiveConnections() {
        if (!this._session) return 0;
        return this._session.userInfo.activeConnections || 0;
    }

    hasPendingLegacyLogout() {
        try { return SettingsStorage.hasPendingLegacyLogout(); }
        catch { return true; }
    }

    retryLegacyLogout() {
        try {
            if (!SettingsStorage.hasPendingLegacyLogout()) return true;
            return Settings.reset() && this._finishLegacyLogout();
        } catch { return false; }
    }

    _finishLegacyLogout() {
        try {
            return SettingsStorage.hasPendingLegacyLogout() &&
                clearLegacyAccountData(() => localStorage) && SettingsStorage.finishLegacyLogout();
        } catch { return false; }
    }

    _retireSession() {
        ++this._connectionGeneration;
        this._restoreError = null;
        accountScope()?.dispose();
        this._session = null;
        this._accountSummary = null;
        this._invalidateCaches();
    }

    mayLoadSavedAccount(session) {
        const retention = accountScope()?.retention;
        const allowed = !retention || retention.canRestore(session);
        if (!allowed && session == null) this._restoreError = new Error(LEGACY_RECOVERY_REQUIRED);
        return allowed;
    }

    prepareAccountAccess() {
        try {
            const retention = accountScope()?.retention;
            if (!retention && SettingsStorage.scopedModeRequired()) {
                Settings.forgetConnection();
                return false;
            }
            return this.retryLegacyLogout() && (!retention || retention.recover().ok);
        } catch { return false; }
    }

    _endScopedSession(scope, begin) {
        const session = scope.capture();
        if (!session) return { ok: false };
        try {
            requireSafeLegacyData(scope);
        } catch { return { ok: false }; }
        const started = begin(session);
        if (!started.ok && scope.isCurrent(session)) return { ok: false };
        // A durable intent rejects final saves, old requests and credential restoration.
        Settings.forgetConnection();
        this._retireSession();
        let erased = false;
        const recovery = scope.retention.recover(record => {
            if (record.ownerId === session.ownerId && record.activationId === session.activationId) erased = true;
        });
        return { ...recovery, retired: true, ownerId: session.ownerId, started: started.ok, erased };
    }

    eraseLocal() {
        const scope = accountScope();
        if (!scope?.retention || !this.isAuthenticated()) return { ok: false };
        if (scope.family?.status().enabled) return { ok: false, code: 'family-protected' };
        ++this._request;
        const result = this._endScopedSession(scope, session => scope.retention.beginErase(session));
        const retired = result.retired === true;
        if (!retired) return { ok: false, retired };
        const pending = scope.retention.hasPendingErase(result.ownerId);
        const ok = result.erased || (result.started && pending === false);
        return { ok, retired, ...(!ok && !result.started && pending !== true && { unverified: true }) };
    }

    hasPendingErase() {
        const retention = accountScope()?.retention;
        return retention ? retention.hasPendingErase() : false;
    }

    retryLocalErase() {
        const retention = accountScope()?.retention;
        if (retention?.hasPendingErase() !== true) return false;
        retention.recover();
        return retention.hasPendingErase() === false;
    }

    logout({ clearCredentials = false, expectedDeadlineMinute } = {}) {
        ++this._request;
        const scope = accountScope();
        if (clearCredentials && scope?.retention) {
            const result = this._endScopedSession(scope, session => scope.retention.begin(session, expectedDeadlineMinute));
            return !!result.started && result.ok;
        }
        if (!clearCredentials || scope) {
            if (clearCredentials && !Settings.reset()) return false;
            this._retireSession();
            return true;
        }

        let credentialsBefore;
        try { credentialsBefore = SettingsStorage.beginLegacyLogout(); }
        catch {
            if (this.hasPendingLegacyLogout()) this._retireSession();
            return false;
        }
        if (!Settings.reset()) {
            try {
                if (SettingsStorage.cancelLegacyLogout(credentialsBefore)) return false;
            } catch { /* The durable intent still prevents re-entry. */ }
            this._retireSession();
            return false;
        }
        this._retireSession();
        return this._finishLegacyLogout();
    }

    getRestoreError() { return this._restoreError ?? null; }

    /**
     * Attempts to restore session from cached credentials.
     * @returns {Promise<AuthResponse|null>} Returns session if successful, null otherwise
     */
    async restoreSession(signal) {
        this._restoreError = null;
        const expectedRequest = this._request + 1;
        try {
            // Settings.init() already loaded this account. Re-saving it would
            // start two more encryption jobs while Home is being mounted.
            if (signal?.aborted || !this.prepareAccountAccess() || !Settings.validate().valid) return null;
            const retention = accountScope()?.retention;
            if (retention && !SettingsStorage.canRestoreSavedSession(session => retention.canRestore(session))) {
                Settings.forgetConnection();
                return null;
            }
            return await this._authenticate(Settings.export(true), true, signal);
        } catch (error) {
            if (!signal?.aborted && this._request === expectedRequest) {
                if ([LEGACY_RECOVERY_REQUIRED, 'Account migration could not be completed', 'Cannot load account preferences',
                    'Cannot save verified connection'].includes(error?.message)) {
                    this._restoreError = new Error(error.message);
                    Settings.forgetConnection();
                }
                console.warn('[XtreamAuth] Failed to restore session');
            }
            return null;
        }
    }
}

export default new XtreamAuth();
