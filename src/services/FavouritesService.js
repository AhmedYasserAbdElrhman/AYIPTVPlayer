import { accountScope } from './AccountScope.js';
import { FAVOURITES_LIMIT } from './AccountMigration.js';
import { readCollection, writeCollection } from './ScopedAccountData.js';

const STORAGE_KEY = 'iptv_favourites';

class FavouritesService {
    constructor() {
        this._cache = null;
        this._idSet = new Set();
    }

    invalidate() {
        this._cache = null;
        this._idSet = new Set();
    }

    add(item) {
        const list = this._load(true);
        if (!list) return false;
        const idx = list.findIndex(f => f.id === item.id);
        if (idx >= 0) list.splice(idx, 1);
        list.unshift({ ...item, addedAt: Date.now() });
        if (list.length > FAVOURITES_LIMIT) list.length = FAVOURITES_LIMIT;
        if (!this._save(list)) return false;
        this._dispatch();
        return true;
    }

    remove(id) {
        const list = this._load(true);
        if (!list || !this._save(list.filter(f => f.id !== id))) return false;
        this._dispatch();
        return true;
    }

    toggle(item) {
        const list = this._load(true);
        if (!list) return false;
        if (list.some(f => f.id === item.id)) { this.remove(item.id); return false; }
        return this.add(item);
    }

    has(id) {
        if (accountScope()) return this._load().some(item => item.id === id);
        this._load();
        return this._idSet.has(id);
    }

    getAll() { return this._load(); }
    refresh() { this.invalidate(); this._dispatch(); }
    clear() { if (this._save([])) this._dispatch(); }

    _load(forWrite = false) {
        if (accountScope()) return readCollection('favourites', [], forWrite ? null : []);
        if (this._cache) return this._cache;
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            this._cache = raw ? JSON.parse(raw) : [];
        } catch { this._cache = []; }
        this._idSet = new Set(this._cache.map(f => f.id));
        return this._cache;
    }

    _save(list) {
        if (accountScope()) return writeCollection('favourites', list);
        this._cache = list;
        this._idSet = new Set(list.map(f => f.id));
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
        } catch (err) {
            if (err.name === 'QuotaExceededError') {
                list.splice(list.length - 20, 20);
                this._cache = list;
                this._idSet = new Set(list.map(f => f.id));
                try { localStorage.setItem(STORAGE_KEY, JSON.stringify(list)); } catch (_) {}
            }
        }
        return true;
    }

    _dispatch() {
        document.dispatchEvent(new CustomEvent('fav:changed', {
            detail: { list: this._load() }
        }));
    }
}

export default new FavouritesService();
