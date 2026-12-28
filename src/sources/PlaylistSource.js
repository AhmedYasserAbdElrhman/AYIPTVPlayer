import { parsePlaylist, playlistError, playlistLimits, safePlaylistUrl } from './PlaylistParser.js';

export async function fetchPlaylist(value, { signal, limits, fetch = globalThis.fetch, crypto } = {}) {
    const url = safePlaylistUrl(value?.trim());
    if (!url) throw playlistError('https-required');
    if (signal?.aborted) throw playlistError('cancelled');
    const controller = new AbortController();
    let timer;
    let abort;
    const interrupted = new Promise((_, reject) => {
        const stop = code => {
            reject(playlistError(code));
            controller.abort();
        };
        abort = () => stop('cancelled');
        signal?.addEventListener('abort', abort, { once: true });
        timer = setTimeout(() => stop('timeout'), limits?.milliseconds ?? playlistLimits.milliseconds);
    });
    const run = async () => {
        let response;
        try {
            response = await fetch(url.href, { signal: controller.signal, mode: 'cors', redirect: 'error',
                credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' });
        } catch { throw playlistError('unreadable'); }
        if (controller.signal.aborted) {
            await response.body?.cancel?.();
            throw playlistError('cancelled');
        }
        const type = response.headers?.get?.('content-type') || '';
        if (!response.ok || response.type === 'opaque' || !response.body ||
            /(?:text\/html|application\/(?:json|xhtml\+xml)|javascript)/i.test(type)) {
            response.body?.cancel?.().catch(() => {});
            throw playlistError('unreadable');
        }
        return parsePlaylist(response.body, url.href, { signal: controller.signal, limits, crypto });
    };
    try { return await Promise.race([interrupted, run()]); }
    finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
    }
}

export function createPlaylistSource({ id, entries, current, viewing, write, clock }) {
    const rows = new Map(entries.map(entry => [entry.id, Object.freeze({
        stream_id: entry.id, category_id: entry.groupId, name: entry.name,
    })]));
    const groups = Object.freeze([...new Map(entries.map(entry => [entry.groupId,
        Object.freeze({ category_id: entry.groupId, category_name: entry.group })])).values()]);
    const urls = new Map(entries.map(entry => [entry.id, entry.url]));
    const cards = (ids, history = false) => ids.flatMap(channel => {
        const item = rows.get(channel);
        return item ? [{ id: 'playlist:' + id + ':' + channel, sourceId: id, contentId: channel,
            type: 'live', name: item.name, meta: '', thumbnail: '', history }] : [];
    });
    function resolve(channel, allow = () => true) {
        const row = current() && rows.get(String(channel));
        return row && allow(row) && current() ? { channel: row, url: urls.get(row.stream_id) } : null;
    }
    const reviews = new WeakMap();
    function listViewing(kind) {
        if (!current()) return null;
        if (kind === 'progress') return [];
        if (kind !== 'history' && kind !== 'favourites') return null;
        const data = viewing();
        const ids = kind === 'history' ? data.history.map(entry => entry.id) : data.favourites;
        return ids.map(channel => ({ id: 'live:' + channel, name: rows.get(channel)?.name }));
    }

    const viewingActions = Object.freeze({
        list: listViewing,
        review(kind, target) {
            const items = listViewing(kind);
            const allLive = target?.scope === 'all' || target?.scope === 'type' && target.id === 'live';
            if (!items || !allLive && target?.scope !== 'item') return null;
            const ids = items.filter(item => allLive || item.id === target.id).map(item => item.id.slice(5));
            const ticket = Object.freeze({ count: ids.length });
            reviews.set(ticket, { kind, ids: new Set(ids), state: viewing() });
            return ticket;
        },
        remove(ticket) {
            const review = reviews.get(ticket);
            if (!current() || !review || viewing() !== review.state) return { ok: false, error: 'conflict' };
            const { state, ids, kind } = review;
            const next = kind === 'history' ? { ...state, history: state.history.filter(item => !ids.has(item.id)) }
                : kind === 'favourites' ? { ...state, favourites: state.favourites.filter(id => !ids.has(id)) } : state;
            if (kind !== 'progress') {
                const saved = write(next, kind === 'history');
                if (!saved.ok) return { ok: false, error: saved.code === 'pending' ? 'pending' : 'remove-failed' };
            }
            reviews.delete(ticket);
            return { ok: true, count: ticket.count };
        },
    });

    return Object.freeze({
        kind: 'playlist', viewingActions, id, current, resolve,
        capabilities: Object.freeze({ live: true, movies: false, series: false, guide: false, catchup: false }),
        getCachedCount: () => current() ? rows.size : 0,
        getCategories: async () => current() ? groups : [],
        getStreams: async () => current() ? [...rows.values()] : [],
        item: channel => current() ? rows.get(String(channel)) ?? null : null,
        favourites: () => current() ? cards(viewing().favourites) : [],
        history: () => current() ? cards(viewing().history.map(entry => entry.id), true) : [],
        toggleFavourite(channel) {
            channel = String(channel);
            if (!current() || !rows.has(channel)) return false;
            const state = viewing();
            const favourites = state.favourites.includes(channel) ? state.favourites.filter(id => id !== channel)
                : [channel, ...state.favourites].slice(0, 1000);
            return write({ ...state, favourites }).ok;
        },
        record(channel) {
            channel = String(channel);
            if (!current() || !rows.has(channel)) return false;
            const state = viewing();
            const viewedAt = clock();
            if (!Number.isSafeInteger(viewedAt)) return false;
            return write({ ...state, history: [{ id: channel, viewedAt },
                ...state.history.filter(entry => entry.id !== channel)].slice(0, 100) }).ok;
        },
    });
}
