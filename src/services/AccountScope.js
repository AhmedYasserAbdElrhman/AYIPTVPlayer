import { ACCOUNT_DIRECTORY as DIRECTORY } from '../integrations/settings/DataActions.js';
function directoryChanged() {
    return Object.assign(new Error('Owner directory changed'), { code: 'account-directory-changed' });
}

function matchingValue({ host, port, useSSL }, username) {
    const protocol = useSSL ? 'https' : 'http';
    const url = new URL(protocol + '://' + host + ':' + port);
    if (!username || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error();
    return JSON.stringify([url.origin, username]);
}

export function matchesVerifiedLegacyAccount(connection, verifiedUsername, legacy) {
    try {
        return verifiedUsername === connection.credentials.username &&
            matchingValue(connection.server, verifiedUsername) === matchingValue(legacy.server, legacy.username);
    } catch { return false; }
}

const isOpaque = id => typeof id === 'string' && /^[a-z0-9_-]{16,128}$/i.test(id);

let configuredScope = null;
let connectionEpoch = 0;

export function accountScope() { return configuredScope; }

export function advanceAccountEpoch() { ++connectionEpoch; }

export function configureAccountScope(scope) {
    if (configuredScope === scope) return;
    configuredScope?.dispose();
    configuredScope = scope;
    advanceAccountEpoch();
}

/**
 * The protection port must use a provisioned local secret or secure store.
 * Provider aliases require an explicit verified mapping. Xtream supplies none.
 */
export class AccountScope {
    constructor({
        storage, protect, unprotect, issueId, migration, legacyPreferences, settingsOptions,
        isEligible = () => true, retention = null, clock, createFamily,
    }) {
        this.storage = storage;
        this.migration = migration;
        this.legacyPreferences = legacyPreferences;
        this.settingsOptions = settingsOptions;
        this._protect = protect;
        this._unprotect = unprotect;
        this._issueId = issueId;
        this._isEligible = isEligible;
        this.retention = retention;
        this.clock = clock;
        this.createFamily = createFamily;
        this._active = null;
    }

    async resolve(connection, verifiedUsername, current) {
        try {
            if (verifiedUsername !== connection.credentials.username) throw new Error();
            const match = matchingValue(connection.server, verifiedUsername);

            const raw = this.storage.getItem(DIRECTORY);
            const directory = raw === null ? { version: 1, owners: [] } : JSON.parse(raw);
            if (directory.version !== 1 || !Array.isArray(directory.owners)) throw new Error();
            const idSet = new Set();
            let found = null;
            for (const { identity, matchingReference } of directory.owners) {
                if (!identity || Object.keys(identity).length !== 3) throw new Error();
                for (const id of [identity.ownerId, identity.styleId, identity.sourceId]) {
                    if (!isOpaque(id) || idSet.has(id)) throw new Error();
                    idSet.add(id);
                }
                const decoded = JSON.parse(await this._unprotect(matchingReference));
                if (typeof decoded.matchingValue !== 'string' ||
                    Object.keys(identity).some(key => identity[key] !== decoded.identity?.[key])) throw new Error();
                if (decoded.matchingValue === match) {
                    if (found) throw new Error();
                    found = identity;
                }
            }
            if (!current()) throw new Error();
            if (this.storage.getItem(DIRECTORY) !== raw) throw directoryChanged();
            if (found) return Object.freeze(found);

            const identity = { ownerId: this._issueId(), styleId: this._issueId(), sourceId: this._issueId() };
            for (const id of Object.values(identity)) {
                if (!isOpaque(id) || idSet.has(id)) throw new Error();
                idSet.add(id);
            }
            const association = JSON.stringify({ identity, matchingValue: match });
            const matchingReference = await this._protect(association);
            if (typeof matchingReference !== 'string' || matchingReference === association || !current()) throw new Error();
            if (this.storage.getItem(DIRECTORY) !== raw) throw directoryChanged();
            directory.owners.push({ identity, matchingReference });
            this.storage.setItem(DIRECTORY, JSON.stringify(directory));
            return Object.freeze(identity);
        } catch (error) {
            if (error?.code === 'account-directory-changed') throw error;
            throw new Error('Cannot verify account ownership');
        }
    }

    confirmsIdentity(identity) {
        const raw = this.storage.getItem(DIRECTORY);
        if (raw === null) throw directoryChanged();
        const directory = JSON.parse(raw);
        if (directory?.version !== 1 || !Array.isArray(directory.owners)) throw new Error('Cannot verify account ownership');
        if (!directory.owners.some(({ identity: known }) => known?.ownerId === identity.ownerId &&
            known.styleId === identity.styleId && known.sourceId === identity.sourceId)) throw directoryChanged();
    }

    issueSessionId() {
        const id = this._issueId();
        if (!isOpaque(id)) throw new Error('Cannot create account session');
        return id;
    }

    bind(session, checkDurable) {
        this.dispose();
        this._active = { session, checkDurable, bridge: null };
        this._active.family = this.createFamily?.(session, () => this.isCurrent(session));
    }

    attachBridge(bridge) {
        this._active.bridge = bridge;
    }

    get bridge() { return this.capture() ? this._active.bridge : null; }

    get family() { return this._active?.family; }

    capture() {
        const session = this._active?.session;
        return this.isCurrent(session) ? session : null;
    }

    admit(session) {
        return this.retention?.admit(session);
    }

    isCandidateEligible(session) {
        try { return this._isEligible(session) === true; }
        catch { return false; }
    }

    isEligible(session) {
        try { return this.isCandidateEligible(session) && (!this.retention || this.retention.isEligible(session)); }
        catch { return false; }
    }

    isCurrent(session) {
        if (!session || this._active?.session !== session) return false;
        try { return this._active.checkDurable() && this.isEligible(session); }
        catch { return false; }
    }

    dispose() {
        this._active?.family?.revoke();
        this._active?.bridge?.dispose();
        this._active = null;
    }
}

export function captureAccountGuard() {
    const scope = accountScope();
    const session = scope?.capture();
    const epoch = connectionEpoch;
    return () => connectionEpoch === epoch && accountScope() === scope && (!scope || scope.isCurrent(session));
}
