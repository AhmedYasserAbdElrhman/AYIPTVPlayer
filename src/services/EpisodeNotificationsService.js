import { EVENTS } from '../config/AppConstants.js';

const STORAGE_KEY = 'iptv_episode_notifications';

class EpisodeNotificationsService {
    constructor() {
        this._cache = null;
    }

    subscribe(series, baselineEpisodeIds) {
        if (!series || series.id == null) return;
        const data = this._load();
        const seriesId = String(series.id);
        data.subscriptions[seriesId] = {
            seriesId,
            seriesName: series.name || 'Series',
            thumbnail: series.cover || '',
            subscribedAt: Date.now(),
            baselineEpisodeIds: Array.isArray(baselineEpisodeIds) ? baselineEpisodeIds.map(String) : [],
        };
        this._save();
    }

    unsubscribe(seriesId) {
        const data = this._load();
        const id = String(seriesId);
        delete data.subscriptions[id];
        const before = data.results.length;
        data.results = data.results.filter(r => r.seriesId !== id);
        this._save();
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

    setCheckResults(list) {
        const data = this._load();
        const incoming = Array.isArray(list) ? list : [];
        const kept = incoming.filter(r => data.subscriptions[String(r.seriesId)]);
        console.log('[NotifySvc] setCheckResults in:', incoming.length, 'kept:', kept.length,
            'dropped:', incoming.filter(r => !data.subscriptions[String(r.seriesId)]).map(r => r.seriesId));
        data.results = kept;
        this._save();
        this._dispatch();
    }

    setEnabled(enabled) {
        const data = this._load();
        data.enabled = !!enabled;
        this._save();
    }

    isEnabled() {
        return this._load().enabled !== false;
    }

    clear() {
        this._cache = { enabled: true, subscriptions: {}, results: [] };
        this._save();
        this._dispatch();
    }

    _load() {
        if (this._cache) return this._cache;
        let parsed = null;
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            parsed = raw ? JSON.parse(raw) : null;
        } catch (err) {
            console.warn('[EpisodeNotificationsService] Corrupt storage, resetting:', err);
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

    _save() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(this._cache));
        } catch (err) {
            if (err && err.name === 'QuotaExceededError' && this._cache.results.length > 0) {
                this._cache.results.splice(0, Math.ceil(this._cache.results.length / 2));
                try { localStorage.setItem(STORAGE_KEY, JSON.stringify(this._cache)); } catch (_) {}
            } else {
                console.error('[EpisodeNotificationsService] Save failed:', err);
            }
        }
    }

    _dispatch() {
        document.dispatchEvent(new CustomEvent(EVENTS.EPISODES_NEW, {
            detail: { results: this._cache.results }
        }));
    }
}

export default new EpisodeNotificationsService();
