const STORAGE_KEY = 'iptv_favourites';
const MAX_ENTRIES = 100;

class FavouritesService {
    constructor() {
        this._cache = null;
        this._idSet = new Set();
    }

    add(item) {
        const list = this._load();
        const idx = list.findIndex(f => f.id === item.id);
        if (idx >= 0) list.splice(idx, 1);
        list.unshift({ ...item, addedAt: Date.now() });
        if (list.length > MAX_ENTRIES) list.length = MAX_ENTRIES;
        this._save(list);
        this._dispatch();
    }

    remove(id) {
        this._save(this._load().filter(f => f.id !== id));
        this._dispatch();
    }

    toggle(item) {
        if (this.has(item.id)) { this.remove(item.id); return false; }
        this.add(item); return true;
    }

    has(id) {
        this._load();
        return this._idSet.has(id);
    }

    getAll() { return this._load(); }
    clear() { this._save([]); this._dispatch(); }

    _load() {
        if (this._cache) return this._cache;
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            this._cache = raw ? JSON.parse(raw) : [];
        } catch { this._cache = []; }
        this._idSet = new Set(this._cache.map(f => f.id));
        return this._cache;
    }

    _save(list) {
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
    }

    _dispatch() {
        document.dispatchEvent(new CustomEvent('fav:changed', {
            detail: { list: this._cache }
        }));
    }
}

export default new FavouritesService();
