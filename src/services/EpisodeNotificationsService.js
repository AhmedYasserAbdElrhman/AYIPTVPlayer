import { accountScope, captureAccountGuard } from './AccountScope.js';
import { readCollection, readCollectionRecord, writeCollection } from './ScopedAccountData.js';
import { EVENTS } from '../config/AppConstants.js';

const STORAGE_KEY = 'iptv_episode_notifications';

class EpisodeNotificationsService {
    constructor() {
        this._cache = null;
        this._revision = 0;
    }

    invalidate() {
        this._cache = null;
        this._revision++;
    }

    subscribe(series, baselineEpisodeIds) {
        if (!series || !/^\d{1,24}$/.test(String(series.id))) return false;
        const data = this._load(true);
        if (!data) return false;
        const seriesId = String(series.id);
        data.subscriptions[seriesId] = {
            seriesId,
            seriesName: series.name || '',
            thumbnail: series.cover || '',
            subscribedAt: Date.now(),
            baselineEpisodeIds: Array.isArray(baselineEpisodeIds) ? baselineEpisodeIds.map(String) : [],
        };
        return this._saveSubscriptionChange(data);
    }

    unsubscribe(seriesId) {
        const review = this.reviewRemoval(String(seriesId));
        return !!review && this.removeReviewed(review).ok;
    }

    listForManagement() {
        const data = this._load(true);
        return data ? Object.values(data.subscriptions) : null;
    }

    reviewRemoval(seriesId) {
        const subscriptions = this.listForManagement();
        if (!subscriptions) return null;
        const ids = subscriptions.filter(sub => seriesId === undefined || sub.seriesId === seriesId)
            .map(sub => sub.seriesId);
        const revision = this._revision;
        const sameAccount = captureAccountGuard();
        return Object.freeze({ ids: Object.freeze(ids), current: () => sameAccount() && revision === this._revision });
    }

    removeReviewed(review) {
        if (!review?.current()) return { ok: false, error: 'conflict' };
        if (!review.ids.length) return { ok: true, count: 0 };
        const data = this._load(true);
        if (!data) return { ok: false, error: 'write-failed' };
        const ids = new Set(review.ids);
        for (const id of ids) delete data.subscriptions[id];
        data.results = data.results.filter(result => !ids.has(String(result.seriesId)));
        return this._saveSubscriptionChange(data) ? { ok: true, count: ids.size } : { ok: false, error: 'write-failed' };
    }

    _saveSubscriptionChange(data) {
        if (!this._save(data)) return false;
        this._revision++;
        this._dispatch();
        return true;
    }

    isSubscribed(seriesId) {
        return !!this._load().subscriptions[String(seriesId)];
    }

    getSubscriptions() {
        return Object.values(this._load().subscriptions);
    }

    getNewEpisodes() {
        return this._load().results;
    }

    captureCheck() {
        const sameAccount = captureAccountGuard();
        const revision = this._revision;
        return { current: () => sameAccount() && this._revision === revision && this.isEnabled() };
    }

    lastSuccess() {
        return this._load().lastSuccess;
    }

    setCheckResults(list, current = () => true, successTime, verifiedAccess) {
        if (!current()) return false;
        const data = this._load(true);
        if (!data) return false;
        const incoming = Array.isArray(list) ? list : [];
        const kept = incoming.filter(r => data.subscriptions[String(r.seriesId)]);
        data.results = kept;
        if (Number.isSafeInteger(successTime) && successTime >= 0) data.lastSuccess = successTime;
        if (!current() || !this._save(data)) return false;
        this._dispatch({ verifiedAccess });
        return true;
    }

    setEnabled(enabled) {
        const data = this._load(true);
        if (!data) return false;
        data.enabled = !!enabled;
        return this._saveSubscriptionChange(data);
    }

    // The Settings default is created at sign-in. An explicit toggle after
    // recovering Off in the same session must still be able to turn checks on.
    enableNewlyRestoredChecks() {
        const record = readCollectionRecord('notifications', {});
        if (record?.data.legacyNotificationsRecovered !== true || record.value.enabled !== false) return null;
        return this.setEnabled(true);
    }

    isEnabled() {
        const snapshot = accountScope()?.bridge?.reader.getSnapshot();
        if (snapshot && (!snapshot.ready || snapshot.errors?.account)) return false;
        const enabled = snapshot?.saved?.['notifications.enabled'];
        if (typeof enabled === 'boolean') return enabled;
        const data = this._load(true);
        return !!data && data.enabled !== false;
    }

    clear() {
        this._saveSubscriptionChange({ enabled: true, subscriptions: {}, results: [] });
    }

    _load(forWrite = false) {
        if (accountScope()) {
            const empty = { enabled: true, subscriptions: {}, results: [] };
            return readCollection('notifications', empty, forWrite ? null : empty);
        }
        if (this._cache) return forWrite ? JSON.parse(JSON.stringify(this._cache)) : this._cache;
        let parsed = null;
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            parsed = raw ? JSON.parse(raw) : null;
        } catch (err) {
            console.warn('[EpisodeNotificationsService] Failed to load');
            parsed = null;
        }
        this._cache = (parsed && typeof parsed === 'object') ? parsed : {};
        if (this._cache.enabled == null) this._cache.enabled = true;
        if (!this._cache.subscriptions || typeof this._cache.subscriptions !== 'object') {
            this._cache.subscriptions = {};
        }
        if (!Array.isArray(this._cache.results)) this._cache.results = [];
        return forWrite ? JSON.parse(JSON.stringify(this._cache)) : this._cache;
    }

    _save(data) {
        if (accountScope()) return writeCollection('notifications', data);
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
            this._cache = data;
        } catch {
            return false;
        }
        return true;
    }

    notifyEnabledChange() {
        this._revision++;
        this._dispatch();
    }

    _dispatch(detail) {
        globalThis.document?.dispatchEvent(new CustomEvent(EVENTS.EPISODES_NEW, { detail }));
    }
}

export default new EpisodeNotificationsService();
