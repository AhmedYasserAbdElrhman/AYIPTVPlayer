// A small, disposable cache of decoded previews. Provider URLs never enter storage.
export const homeArtworkKey = ownerId => 'iptv_home_artwork.' + ownerId;
const MAX_AGE = 24 * 60 * 60 * 1000;
const MAX_PREVIEW = 12 * 1024;
const MAX_STORAGE = 512 * 1024;
const validId = /^(live|movie|series):\d{1,24}$/;
const validCategory = /^\d{1,24}$/;
const validPreview = preview => typeof preview === 'string' && preview.length <= MAX_PREVIEW &&
    /^data:image\/jpeg;base64,[a-z0-9+/]+={0,2}$/i.test(preview);

export function createHomeArtworkCache(storage, { ownerId, sourceId }, current, clock = Date.now) {
    const key = homeArtworkKey(ownerId);
    const entries = new Map();
    try {
        const raw = current() && storage.getItem(key);
        if (raw && raw.length <= MAX_STORAGE) {
            const record = JSON.parse(raw);
            if (record.version === 1 && record.ownerId === ownerId && record.sourceId === sourceId) {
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
                return true;
            }
            const serialize = () => JSON.stringify({ version: 1, ownerId, sourceId, entries: Object.fromEntries(entries) });
            let raw = serialize();
            while (raw.length > MAX_STORAGE) {
                entries.delete(entries.keys().next().value);
                raw = serialize();
            }
            storage.setItem(key, raw);
            return true;
        } catch { return false; }
    }

    return {
        get(id) {
            const entry = current() && entries.get(id);
            if (entry && fresh(entry)) return { category: entry.category, preview: entry.preview };
        },
        put(id, category, preview) {
            if (!current() || !validId.test(id) || !validCategory.test(category) || !validPreview(preview)) return false;
            entries.delete(id);
            entries.set(id, { category, preview, savedAt: clock() });
            return persist();
        },
        prune(keep) {
            if (!current()) return;
            let changed = false;
            for (const [id, entry] of entries) {
                if (!fresh(entry) || !keep(id, entry.category)) changed = entries.delete(id) || changed;
            }
            if (changed) persist();
        },
    };
}

export function encodeHomePreview(image) {
    try {
        const { naturalWidth, naturalHeight } = image;
        if (!naturalWidth || !naturalHeight) return;
        const scale = Math.min(1, 144 / Math.max(naturalWidth, naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(naturalHeight * scale));
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
        for (const quality of [0.7, 0.45]) {
            const preview = canvas.toDataURL('image/jpeg', quality);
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
export function createHomeArtworkWarmup({ load = loadPreview, schedule = callback => setTimeout(callback, 250) } = {}) {
    const controller = new AbortController();
    const pending = new Map();
    let running = false;

    async function drain() {
        while (!controller.signal.aborted && pending.size) {
            const [id, task] = pending.entries().next().value;
            try {
                if (task.needed()) {
                    const preview = await load(task.url, controller.signal);
                    if (preview && !controller.signal.aborted && task.needed()) task.save(preview);
                }
            } catch { /* Native artwork remains available on cache failures. */ }
            pending.delete(id);
        }
        running = false;
    }

    return {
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
