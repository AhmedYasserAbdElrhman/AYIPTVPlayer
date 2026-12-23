import { accountScope } from './AccountScope.js';
import { readCollection, writeCollection } from './ScopedAccountData.js';
import { EVENTS } from '../config/AppConstants.js';

const STORAGE_KEY = 'iptv_episode_notifications';

class EpisodeNotificationsService {
    constructor() {
        this._cache = null;
    }

    invalidate() {
        this._cache = null;
    }

    subscribe(series, baselineEpisodeIds) {
        if (!series || series.id == null) return;
        const data = this._load(true);
        if (!data) return false;
        const seriesId = String(series.id);
        data.subscriptions[seriesId] = {
            seriesId,
            seriesName: series.name || 'Series',
            thumbnail: series.cover || '',
            subscribedAt: Date.now(),
            baselineEpisodeIds: Array.isArray(baselineEpisodeIds) ? baselineEpisodeIds.map(String) : [],
        };
        return this._save(data);
    }

    unsubscribe(seriesId) {
        const data = this._load(true);
        if (!data) return false;
        const id = String(seriesId);
        delete data.subscriptions[id];
        const before = data.results.length;
        data.results = data.results.filter(r => r.seriesId !== id);
        if (!this._save(data)) return false;
        if (data.results.length !== before) this._dispatch();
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

    setCheckResults(list, current = () => true) {
        if (!current()) return false;
        const data = this._load(true);
        if (!data) return false;
        const incoming = Array.isArray(list) ? list : [];
        const kept = incoming.filter(r => data.subscriptions[String(r.seriesId)]);
        data.results = kept;
        if (!this._save(data)) return false;
        this._dispatch();
        return true;
    }

    setEnabled(enabled) {
        const data = this._load(true);
        if (!data) return false;
        data.enabled = !!enabled;
        return this._save(data);
    }

    isEnabled() {
        return this._load().enabled !== false;
    }

    clear() {
        if (this._save({ enabled: true, subscriptions: {}, results: [] })) this._dispatch();
    }

    _load(forWrite = false) {
        if (accountScope()) {
            const empty = { enabled: true, subscriptions: {}, results: [] };
            return readCollection('notifications', empty, forWrite ? null : empty);
        }
        if (this._cache) return this._cache;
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
        return this._cache;
    }

    _save(data) {
        if (accountScope()) return writeCollection('notifications', data);
        this._cache = data;
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(this._cache));
        } catch (err) {
            if (err && err.name === 'QuotaExceededError' && this._cache.results.length > 0) {
                this._cache.results.splice(0, Math.ceil(this._cache.results.length / 2));
                try { localStorage.setItem(STORAGE_KEY, JSON.stringify(this._cache)); } catch (_) {}
            } else {
                console.error('[EpisodeNotificationsService] Save failed');
            }
        }
        return true;
    }

    _dispatch() {
        document.dispatchEvent(new CustomEvent(EVENTS.EPISODES_NEW, {
            detail: { results: this._load().results }
        }));
    }
}

export default new EpisodeNotificationsService();
