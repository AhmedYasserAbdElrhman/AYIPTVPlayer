// Provisional application limits. Measure these on target hardware before release.
export const playlistLimits = Object.freeze({
    bytes: 512 * 1024, lines: 12_000, entries: 3_000, lineLength: 8192, milliseconds: 12_000,
});

export function playlistError(code) {
    return Object.assign(new Error(code), { code });
}

export function safePlaylistUrl(value, base) {
    if (typeof value !== 'string' || !value || value.length > 4096 ||
        /[\x00-\x20\x7f<>"\\]/u.test(value) || value.includes('#') || value.startsWith('//')) return null;
    try {
        const url = new URL(value, base);
        return url.protocol === 'https:' && !url.username && !url.password && !url.hash ? url : null;
    } catch { return null; }
}

// Share canonical paths for channel identity and address comparison. Keep the playback URL intact.
function canonicalPath(url) {
    return url.pathname.replace(/%[0-9a-f]{2}/gi, escape => {
        const character = String.fromCharCode(Number.parseInt(escape.slice(1), 16));
        return /^[a-z0-9._~-]$/i.test(character) ? character : escape.toUpperCase();
    });
}

function metadata(line) {
    let quoted = false;
    for (let index = 8; index < line.length; index++) {
        if (line[index] === '"') quoted = !quoted;
        if (line[index] !== ',' || quoted) continue;
        const header = line.slice(8, index);
        const duration = /^(-?\d+(?:\.\d+)?)(?:\s|$)/.exec(header);
        if (!duration) break;
        if (Number(duration[1]) > 0) throw playlistError('manifest');
        const attributes = new Map();
        for (const [, key, value] of header.matchAll(/(?:^|\s)([\w-]+)="([^"]*)"/g)) {
            if (attributes.has(key.toLowerCase())) throw playlistError('invalid');
            attributes.set(key.toLowerCase(), value);
        }
        return { name: displayText(line.slice(index + 1)), group: displayText(attributes.get('group-title')),
            tvg: attributes.get('tvg-id')?.trim() || '' };
    }
    throw playlistError('invalid');
}

function displayText(value) {
    const text = value?.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/gu, '').trim().normalize('NFC') || '';
    // Names are durable and may be used for accessible labels. Suppress pasted link text.
    return /:\/\/|(?:^|\s)www\.|(?:[?&]|\b)(?:token|password|signature)=/iu.test(text) ? '' : text.slice(0, 160);
}

export async function parsePlaylist(body, root, { signal, limits, crypto = globalThis.crypto } = {}) {
    const bound = { ...playlistLimits, ...limits };
    const reader = body?.getReader?.();
    if (!reader || !crypto?.subtle) throw playlistError('unreadable');
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const encoder = new TextEncoder();
    const entries = [];
    const identities = new Map();
    const addresses = new Set();
    const groups = new Map();
    let bytes = 0;
    let lines = 0;
    let rejected = 0;
    let pending;
    let header = false;
    let carry = '';
    let completed = false;
    const cancelled = () => {
        if (signal?.aborted) throw playlistError('cancelled');
    };
    const abort = () => { reader.cancel().catch(() => {}); };
    signal?.addEventListener('abort', abort, { once: true });

    async function idFor(identity) {
        const digest = await crypto.subtle.digest('SHA-256', encoder.encode(identity));
        cancelled();
        return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    }

    async function consume(raw) {
        if (++lines > bound.lines || raw.length > bound.lineLength) throw playlistError('limit');
        const line = raw.trim();
        if (!line) return;
        if (!header) {
            if (!/^#EXTM3U(?:\s|$)/i.test(line)) throw playlistError('invalid');
            header = true;
            return;
        }
        if (/^#EXT-X-/i.test(line)) throw playlistError('manifest');
        if (/^#(?:EXTVLCOPT|KODIPROP|EXTHTTP|EXT-X|PLAYLIST|EXTIMG|EXTM3U)\b|<\/?[a-z!]|\|[\w-]+=/i.test(line)) {
            throw playlistError('invalid');
        }
        if (/^#EXTINF:/i.test(line)) {
            if (pending) throw playlistError('invalid');
            pending = metadata(line);
            return;
        }
        if (/^#EXTGRP:/i.test(line) && pending) {
            pending.group ||= displayText(line.slice(8));
            return;
        }
        if (line.startsWith('#')) {
            if (/^#EXT/i.test(line)) throw playlistError('invalid');
            return;
        }
        if (!pending) throw playlistError('invalid');
        const { name, group, tvg } = pending;
        pending = null;
        const url = safePlaylistUrl(line, root);
        if (!name || !url) { rejected++; return; }
        const path = canonicalPath(url);
        const identity = JSON.stringify([tvg, url.origin, path]);
        const address = url.origin + path + url.search;
        if (identities.has(identity)) {
            // Conflicting variants cannot borrow one another's lock or viewing identity.
            if (identities.get(identity) !== address) throw playlistError('invalid');
            rejected++;
            return;
        }
        if (addresses.has(address)) {
            rejected++;
            return;
        }
        if (entries.length >= bound.entries) throw playlistError('limit');
        identities.set(identity, address);
        addresses.add(address);
        if (!groups.has(group)) groups.set(group, await idFor(JSON.stringify(['group', group])));
        entries.push(Object.freeze({ id: await idFor(identity), groupId: groups.get(group), name, group, url: url.href }));
    }

    try {
        cancelled();
        for (;;) {
            const { value, done } = await reader.read();
            cancelled();
            if (done) break;
            bytes += value.byteLength;
            if (bytes > bound.bytes) throw playlistError('limit');
            carry += decoder.decode(value, { stream: true });
            let newline;
            while ((newline = carry.indexOf('\n')) !== -1) {
                await consume(carry.slice(0, newline));
                carry = carry.slice(newline + 1);
            }
            if (carry.length > bound.lineLength) throw playlistError('limit');
        }
        await consume(carry + decoder.decode());
        if (pending || !header) throw playlistError('invalid');
        if (entries.length < 2) throw playlistError('manifest');
        completed = true;
        return Object.freeze({ entries: Object.freeze(entries),
            counts: Object.freeze({ valid: entries.length, rejected, groups: groups.size }) });
    } catch (error) {
        if (signal?.aborted) throw playlistError('cancelled');
        if (['invalid', 'manifest', 'limit'].includes(error?.code)) throw error;
        throw playlistError('invalid');
    } finally {
        signal?.removeEventListener('abort', abort);
        if (!completed) abort();
        reader.releaseLock();
    }
}
