import { wikimediaThumbnail } from './ArtworkRequest.js';

const MAX_CACHE_SIZE = 400;
const MAX_CONCURRENT = 4;
const MISS_LIMIT = 32;
const MISS_AGE_MS = 60000;
// Separate navigation budget for decoded artwork.
const WARM_LIMIT = 24;
const WARM_BYTES = 4 * 1024 * 1024;
const WARM_AGE_MS = 120000;

// Misses need only an in-memory lookup hint. Never retain provider paths or signed URLs.
function missKey(url) {
    if (typeof url !== 'string' || url.length > 4096 || !/^https?:\/\/[^\s@?#\\]+$/i.test(url)) return;
    // Pair two independent 32-bit fingerprints to avoid hiding unrelated posters on a short-key collision.
    let hash = 2166136261;
    let reverse = 5381;
    for (let i = 0; i < url.length; i++) {
        hash = Math.imul(hash ^ url.charCodeAt(i), 16777619);
        reverse = Math.imul(reverse, 33) ^ url.charCodeAt(url.length - i - 1);
    }
    return url.length + '-' + hash + '-' + reverse;
}

/** Reuse blob URLs and bound fetch concurrency. Each rendered img owns one subscription. */
class ImageCache {
    constructor() {
        this._cache = new Map();
        this._misses = new Map();
        this._inflight = new Map();
        this._queue = [];
        this._requests = new WeakMap();
        this._decodeCleanup = new WeakMap();
        this._activeCount = 0;
    }

    /** A generic provider may serve native images even when anonymous fetch fails. */
    nativeSource(source) {
        const thumbnail = wikimediaThumbnail(source);
        if (thumbnail && this._recentMiss(thumbnail)) return;
        return thumbnail ?? source;
    }

    _recentMiss(url, pageScope) {
        if (!this._misses.size) return false;
        const key = missKey(url);
        const miss = this._misses.get(key);
        if (!miss || miss.pageScope !== pageScope) return false;
        const age = Date.now() - miss.timestamp;
        if (age >= 0 && age < MISS_AGE_MS) {
            if (pageScope) return true; // The subscriber guard was just verified by _drain.
            try { return !!this._ownerCurrent?.(); }
            catch { return false; }
        }
        this._misses.delete(key);
        return false;
    }

    _rememberMiss(url, response, transfer) {
        const { status, redirected } = response;
        if (redirected || (status !== 404 && status !== 410 && !(status === 400 && wikimediaThumbnail(url)))) return;
        const key = missKey(url);
        if (!key) return;
        const subscriber = [...transfer.requests].find(item => this._current(item));
        if (!subscriber || (!subscriber.pageScope && !this._ownerCurrent?.())) return;
        if (this._misses.size >= MISS_LIMIT) this._misses.delete(this._misses.keys().next().value);
        this._misses.set(key, { timestamp: Date.now(), pageScope: subscriber.pageScope });
    }

    /** A guarded observer may pass a unique pageScope for misses without enabling warm artwork. */
    load(source, img, current, pageScope) {
        if (!source || !img) return;
        const url = wikimediaThumbnail(source) ?? source;
        this.cancel(img);
        const request = { url, img, current, pageScope: current ? pageScope : undefined };
        this._requests.set(img, request);
        const shared = this._inflight.get(url);
        if (shared) this._join(shared, request);
        else {
            this._queue.push(request);
            this._drain();
        }
    }

    cancel(img) {
        this._decodeCleanup.get(img)?.();
        const request = this._requests.get(img);
        if (!request) return;
        this._requests.delete(img);
        const { transfer, url } = request;
        if (transfer) {
            transfer.requests.delete(request);
            if (!transfer.requests.size && this._inflight.get(url) === transfer) {
                this._inflight.delete(url);
                transfer.controller.abort();
            }
        } else {
            const index = this._queue.indexOf(request);
            if (index >= 0) this._queue.splice(index, 1);
        }
    }

    _join(transfer, request) {
        request.transfer = transfer;
        transfer.requests.add(request);
    }

    _drain() {
        while (this._queue.length) {
            const request = this._queue[this._queue.length - 1];
            const { url, img } = request;
            const cached = this._cache.get(url);
            const shared = this._inflight.get(url);
            if (!this._current(request)) {
                if (this._requests.get(img) === request) this._requests.delete(img);
            } else if (cached) {
                this._cache.delete(url);
                this._cache.set(url, cached);
                this._apply(request, cached);
            } else if (shared) {
                this._join(shared, request);
            } else if (this._recentMiss(url, request.pageScope)) {
                this._apply(request);
            } else if (this._activeCount < MAX_CONCURRENT) {
                this._queue.pop();
                this._start(url, request);
                continue;
            } else {
                break;
            }
            this._queue.pop();
        }
    }

    _current(request) {
        if (!request.img.isConnected || this._requests.get(request.img) !== request) return false;
        if (!request.current) return true;
        try { return !!request.current(); }
        catch { return false; }
    }

    _apply(request, entry) {
        if (!this._current(request)) return;
        const { img } = request;
        this._requests.delete(img);
        if (entry) {
            if (img.addEventListener) this._watchDecode(request, entry);
            else entry.decoded = true;
            img.src = entry.objectUrl;
            img.classList.add('mcard__poster-img--loaded');
        } else {
            img.style.display = 'none';
        }
    }

    _watchDecode({ img, url }, entry) {
        const cleanup = () => {
            img.removeEventListener('load', settle);
            img.removeEventListener('error', settle);
            this._decodeCleanup.delete(img);
        };
        const settle = event => {
            if (this._decodeCleanup.get(img) !== cleanup) return;
            cleanup();
            if (img.src !== entry.objectUrl) return;
            if (event.type === 'load') entry.decoded = true;
            else if (this._cache.get(url) === entry) this._evict(url, entry);
        };
        this._decodeCleanup.set(img, cleanup);
        img.addEventListener('load', settle);
        img.addEventListener('error', settle);
    }

    _evict(url, entry) {
        this._cache.delete(url);
        URL.revokeObjectURL(entry.objectUrl);
    }

    async _start(url, request) {
        const transfer = { controller: new AbortController(), requests: new Set() };
        this._join(transfer, request);
        this._inflight.set(url, transfer);
        this._activeCount++;
        let entry;
        try {
            const response = await fetch(url, { signal: transfer.controller.signal });
            if (transfer.controller.signal.aborted || this._inflight.get(url) !== transfer) return;
            if (!response.ok) {
                this._rememberMiss(url, response, transfer);
                return;
            }
            const blob = await response.blob();
            if (transfer.controller.signal.aborted || this._inflight.get(url) !== transfer) return;
            const type = blob.type.split(';', 1)[0].trim();
            if (!blob.size || type === 'text/html' || type === 'application/xhtml+xml') return;
            entry = { objectUrl: URL.createObjectURL(blob), bytes: blob.size, created: Date.now(), decoded: false };
            if (this._cache.size >= MAX_CACHE_SIZE) {
                const oldest = this._cache.keys().next().value;
                this._evict(oldest, this._cache.get(oldest));
            }
            this._cache.set(url, entry);
        } catch {
            // An unavailable image leaves its placeholder visible.
        } finally {
            if (this._inflight.get(url) === transfer) {
                this._inflight.delete(url);
                for (const subscriber of transfer.requests) this._apply(subscriber, entry);
            }
            this._activeCount--;
            this._drain();
        }
    }

    beginPage(current) {
        let reuse = false;
        try { reuse = !!(current && this._ownerCurrent?.() && current()); }
        catch { /* An unverifiable owner cannot inherit artwork. */ }
        if (!reuse) this._misses.clear();
        this._ownerCurrent = current;
        this._queue.length = 0;
        this._requests = new WeakMap();
        const transfers = [...this._inflight.values()];
        this._inflight.clear();
        for (const transfer of transfers) transfer.controller.abort();

        const now = Date.now();
        let count = 0;
        let remaining = WARM_BYTES;
        for (const [url, entry] of [...this._cache].reverse()) {
            const age = now - entry.created;
            if (reuse && entry.decoded && count < WARM_LIMIT && age >= 0 && age < WARM_AGE_MS && entry.bytes <= remaining) {
                remaining -= entry.bytes;
                count++;
                continue;
            }
            this._evict(url, entry);
        }
    }

    clear() {
        this.beginPage(null);
    }
}

export default new ImageCache();
