const MAX_CACHE_SIZE = 400;
const MAX_CONCURRENT = 4;
// Separate navigation budget. Only usable artwork survives leaving the page.
const WARM_LIMIT = 24;
const WARM_BYTES = 4 * 1024 * 1024;
const WARM_AGE_MS = 120000;

/** Reuse blob URLs and bound fetch concurrency. Each rendered img owns one subscription. */
class ImageCache {
    constructor() {
        this._cache = new Map();
        this._inflight = new Map();
        this._queue = [];
        this._requests = new WeakMap();
        this._decodeCleanup = new WeakMap();
        this._activeCount = 0;
    }

    load(url, img, current) {
        if (!url || !img) return;
        this.cancel(img);
        const request = { url, img, current };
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
            if (!response.ok || transfer.controller.signal.aborted) return;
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
