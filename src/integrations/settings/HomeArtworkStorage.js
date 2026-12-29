import ImageCache from '../../utils/ImageCache.js';

// A small, disposable cache of decoded previews. Provider URLs never enter storage.
export const homeArtworkKey = ownerId => 'iptv_home_artwork.' + ownerId;
const MAX_AGE = 24 * 60 * 60 * 1000;
const PREVIEW_VERSION = 2;
const MAX_PREVIEW = 20 * 1024;
const MAX_STORAGE = 512 * 1024;
const validId = /^(live|movie|series):\d{1,24}$/;
const validCategory = /^\d{1,24}$/;
const validPreview = preview => typeof preview === 'string' && preview.length <= MAX_PREVIEW &&
    /^data:image\/jpeg;base64,[a-z0-9+/]+={0,2}$/i.test(preview);

export function createHomeArtworkCache(storage, { ownerId, sourceId }, current, clock = Date.now) {
    const key = homeArtworkKey(ownerId);
    const entries = new Map();
    let firstCards = new Set();
    let storedSize = 0;
    try {
        const raw = current() && storage.getItem(key);
        if (raw && raw.length <= MAX_STORAGE) {
            const record = JSON.parse(raw);
            if (record.version === 1 && record.ownerId === ownerId && record.sourceId === sourceId) {
                storedSize = raw.length;
                for (const [id, entry] of Object.entries(record.entries)) {
                    if (validId.test(id) && validCategory.test(entry?.category) && validPreview(entry?.preview) &&
                        Number.isFinite(entry.savedAt)) entries.set(id, entry);
                }
            }
        }
    } catch { /* An unavailable cache is a cold start. */ }

    function fresh(entry) {
        const age = clock() - entry.savedAt;
        return age >= 0 && age < MAX_AGE;
    }

    function persist() {
        if (!current()) return false;
        try {
            if (!entries.size) {
                storage.removeItem(key);
                storedSize = 0;
                return true;
            }
            const serialize = () => JSON.stringify({ version: 1, ownerId, sourceId, entries: Object.fromEntries(entries) });
            let raw = serialize();
            while (raw.length > MAX_STORAGE) {
                const oldest = [...entries.keys()].find(id => !firstCards.has(id));
                entries.delete(oldest ?? entries.keys().next().value);
                raw = serialize();
            }
            storage.setItem(key, raw);
            storedSize = raw.length;
            return true;
        } catch { return false; }
    }

    return {
        get(id) {
            const entry = current() && entries.get(id);
            if (entry && fresh(entry)) return { category: entry.category, preview: entry.preview };
        },
        needsPreview(id) {
            if (!current()) return false;
            const entry = entries.get(id);
            if (entry) return entry.version !== PREVIEW_VERSION || !fresh(entry);
            // Avoid repeatedly fetching offscreen cards that would evict each other.
            return firstCards.has(id) || storedSize + MAX_PREVIEW <= MAX_STORAGE;
        },
        put(id, category, preview) {
            if (!current() || !validId.test(id) || !validCategory.test(category) || !validPreview(preview)) return false;
            entries.delete(id);
            entries.set(id, { category, preview, savedAt: clock(), version: PREVIEW_VERSION });
            return persist();
        },
        prune(keep, priority = firstCards) {
            if (!current()) return;
            firstCards = priority;
            let changed = false;
            for (const [id, entry] of entries) {
                if (!fresh(entry) || !keep(id, entry.category)) changed = entries.delete(id) || changed;
            }
            if (changed) persist();
        },
    };
}

function readPreview(blob) {
    return new Promise(resolve => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reader.onabort = () => resolve();
        reader.readAsDataURL(blob);
    });
}

// Match the centred cover crop. The Home image area ranges from 254 × 223
// to 254 × 134 as the episode row arrives, so keep enough height for both.
export async function encodeHomePreview(image) {
    try {
        const { naturalWidth, naturalHeight } = image;
        if (!naturalWidth || !naturalHeight) return;
        const width = Math.min(naturalWidth, naturalHeight * 2);
        const height = Math.min(naturalHeight, naturalWidth * 0.9);
        const x = (naturalWidth - width) / 2;
        const y = (naturalHeight - height) / 2;
        const canvas = document.createElement('canvas');
        for (const [limit, quality] of [[280, 0.76], [256, 0.65], [254, 0.48]]) {
            canvas.width = Math.min(width, limit);
            canvas.height = Math.max(1, Math.round(height * canvas.width / width));
            canvas.getContext('2d').drawImage(image, x, y, width, height, 0, 0, canvas.width, canvas.height);
            const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
            // Skip the FileReader allocation if base64 alone would exceed the budget.
            if (!blob || 4 * Math.ceil(blob.size / 3) + 'data:image/jpeg;base64,'.length > MAX_PREVIEW) continue;
            const preview = await readPreview(blob);
            if (validPreview(preview)) return preview;
        }
    } catch { /* Cross-origin images may require a CORS-enabled request. */ }
}

function loadPreview(url, signal) {
    return new Promise(resolve => {
        const image = new Image();
        function finish(preview) {
            clearTimeout(timeout);
            signal.removeEventListener('abort', cancel);
            image.onload = image.onerror = null;
            if (!preview) image.removeAttribute('src');
            resolve(preview);
        }
        const cancel = () => finish();
        const timeout = setTimeout(cancel, 5000);
        signal.addEventListener('abort', cancel, { once: true });
        image.crossOrigin = 'anonymous';
        image.onload = () => finish(encodeHomePreview(image));
        image.onerror = cancel;
        image.src = url;
    });
}

// Give native loads for the visible cards priority, then fill the missing previews
// for both rows in the background with one anonymous image request at a time.
export function createHomeArtworkWarmup({
    load = loadPreview, encode = encodeHomePreview, schedule = callback => setTimeout(callback, 250),
} = {}) {
    const controller = new AbortController();
    const pending = new Map();
    let running = false;

    async function drain() {
        while (!controller.signal.aborted && pending.size) {
            const [id, task] = pending.entries().next().value;
            try {
                if (task.needed()) {
                    const source = ImageCache.nativeSource(task.url);
                    const preview = task.image ? await encode(task.image) : source && await load(source, controller.signal);
                    if (preview && !controller.signal.aborted && task.needed()) task.save(preview);
                }
            } catch { /* Native artwork remains available on cache failures. */ }
            pending.delete(id);
        }
        running = false;
    }

    return {
        supply(id, url, image) {
            const task = pending.get(id);
            if (task?.url === url && task.needed()) task.image = image;
        },
        add(id, url, needed, save) {
            if (controller.signal.aborted || pending.has(id)) return;
            pending.set(id, { url, needed, save });
            if (!running) {
                running = true;
                schedule(drain);
            }
        },
        stop() {
            controller.abort();
            pending.clear();
        },
    };
}
