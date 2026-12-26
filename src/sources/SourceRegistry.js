import { fetchPlaylist, createPlaylistSource } from './PlaylistSource.js';
import { playlistError, playlistLimits, safePlaylistUrl } from './PlaylistParser.js';

import { decodePlaylistSlot, playlistStorageKey, MAX_PLAYLISTS, MAX_ENCRYPTED_CHUNKS,
    validSourceId } from '../integrations/settings/PlaylistStorage.js';
import { validSleepCheckpoint } from '../services/SleepTimer.js';

const emptyViewing = () => ({ favourites: [], history: [] });
const result = (ok, code) => ({ ok, code });
const CHUNK_BYTES = 5500;
const RESUME_MAX_MS = 30 * 60_000;

export function createSourceRegistry({ storage, xtream, capture, current, issueId, protect, unprotect,
    fetch = fetchPlaylist, clock = Date.now, changed = () => {}, authorize = () => true, crypto = globalThis.crypto }) {
    let state;
    let request;
    let epoch = 0;
    let activeSource;
    const removalTickets = new WeakMap();
    const uncertainWrites = new WeakSet();

    function cancel() {
        request?.controller.abort();
        request = undefined;
    }

    function reset() {
        cancel();
        state = undefined;
        activeSource = undefined;
        epoch++;
    }

    function readBack(key) {
        try { return storage.getItem(key); }
        catch {
            try { return storage.getItem(key); }
            catch { return undefined; }
        }
    }

    function slot(allowPending = false) {
        const binding = capture();
        if (!binding || !current(binding)) {
            if (state) reset();
            return null;
        }
        if (!allowPending && uncertainWrites.has(binding)) return null;
        if (binding !== state?.binding) {
            reset();
            try {
                const key = playlistStorageKey(binding.ownerId);
                const raw = storage.getItem(key);
                state = { binding, key, raw, record: decodePlaylistSlot(raw, binding), loaded: new Map() };
            } catch { return null; }
        }
        return state;
    }

    function same(slot, allowPending = false) {
        try { return !!slot && state === slot && current(slot.binding) && (allowPending || !uncertainWrites.has(slot.binding)) &&
            storage.getItem(slot.key) === slot.raw; }
        catch { return false; }
    }

    function commit(slot, record) {
        if (!same(slot)) return result(false, 'storage');
        const raw = JSON.stringify(record);
        if (raw === slot.raw) return result(true);
        try { storage.setItem(slot.key, raw); }
        catch { /* A failed call may still have changed storage. Reconcile by reading it. */ }
        const observed = readBack(slot.key);
        if (observed === undefined) {
            uncertainWrites.add(slot.binding);
            if (slot.record.selected !== null) transition('storage-unavailable');
            return result(false, 'pending');
        }
        if (observed !== raw || state !== slot || !current(slot.binding)) return result(false, 'storage');
        slot.record = record;
        slot.raw = raw;
        return result(true);
    }

    async function addressIdentity(value) {
        const url = safePlaylistUrl(value);
        const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url.origin + url.pathname));
        return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
    }

    async function seal(slot, id, url, catalog, eligible) {
        const value = new TextEncoder().encode(JSON.stringify({
            ownerId: slot.binding.ownerId, sourceId: slot.binding.sourceId, id, url, entries: catalog.entries,
        }));
        const sealed = [];
        const chunkCount = Math.ceil(value.length / CHUNK_BYTES);
        if (chunkCount > MAX_ENCRYPTED_CHUNKS) return null;
        const sealId = Array.from(crypto.getRandomValues(new Uint8Array(16))).join('.');
        const context = [slot.binding.ownerId, slot.binding.sourceId, id];
        for (let index = 0; index < chunkCount; index++) {
            if (!eligible()) return null;
            const offset = index * CHUNK_BYTES;
            const bytes = btoa(String.fromCharCode(...value.subarray(offset, offset + CHUNK_BYTES)));
            const envelope = JSON.stringify([context, sealId, index, chunkCount, bytes]);
            const chunk = await protect(envelope);
            if (typeof chunk !== 'string' || chunk === envelope) return null;
            sealed.push(chunk);
        }
        return sealed;
    }

    async function open(slot, { id, addressId, sealed }, eligible) {
        const decoder = new TextDecoder('utf-8', { fatal: true });
        let value = '';
        let bindingId;
        for (const [index, chunk] of sealed.entries()) {
            if (!eligible()) return null;
            const [[owner, source, list], sealId, position, count, bytes] = JSON.parse(await unprotect(chunk));
            bindingId ??= sealId;
            if (owner !== slot.binding.ownerId || source !== slot.binding.sourceId || list !== id ||
                typeof sealId !== 'string' || sealId !== bindingId || position !== index || count !== sealed.length) return null;
            const decoded = atob(bytes);
            if (decoded.length > CHUNK_BYTES) return null;
            value += decoder.decode(Uint8Array.from(decoded, character => character.charCodeAt(0)), { stream: true });
        }
        const list = JSON.parse(value + decoder.decode());
        if (list.ownerId !== slot.binding.ownerId || list.sourceId !== slot.binding.sourceId || list.id !== id ||
            !safePlaylistUrl(list.url) || await addressIdentity(list.url) !== addressId || !Array.isArray(list.entries) || list.entries.length < 2 ||
            list.entries.length > playlistLimits.entries || !list.entries.every(entry =>
                validSourceId(entry?.id) && validSourceId(entry.groupId) && typeof entry.group === 'string' &&
                typeof entry.name === 'string' && !!safePlaylistUrl(entry.url))) return null;
        return list;
    }

    async function hydrate(stillRelevant = () => true) {
        if (!stillRelevant()) return false;
        const binding = capture();
        const pending = uncertainWrites.has(binding);
        const slot = stateForCurrent(pending);
        if (!same(slot, pending)) return false;
        const raw = slot.raw;
        const eligible = () => stillRelevant() && same(slot, pending) && raw === slot.raw;
        for (const list of slot.record.lists) {
            if (!list.sealed || slot.loaded.has(list.id)) continue;
            let value;
            try { value = await open(slot, list, eligible); }
            catch { /* Keep the unreadable record until the owner deliberately removes it. */ }
            if (!eligible()) return false;
            if (value) slot.loaded.set(list.id, value);
        }
        if (!eligible()) return false;
        // Reload the confirmed durable state. In particular, never roll back a deletion.
        if (pending && uncertainWrites.delete(binding)) transition('storage-recovered');
        return true;
    }

    function stateForCurrent(allowPending = false) {
        const currentSlot = slot(allowPending);
        if (!currentSlot || same(currentSlot, allowPending)) return currentSlot;
        // A competing document or an uncertain write invalidated this slot.
        reset();
        return slot(allowPending);
    }

    function recoverPending(stillRelevant) {
        if (uncertainWrites.has(capture())) return hydrate(stillRelevant);
    }

    function select(id, proof) {
        const slot = stateForCurrent();
        if (!same(slot) || !authorize(proof) || id !== null && !slot.loaded.has(id)) return result(false, 'unavailable');
        if (slot.record.selected === id) return result(true);
        const saved = commit(slot, { ...slot.record, selected: id, recovery: null });
        if (!saved.ok) return saved;
        transition('select');
        return result(true);
    }

    function transition(reason) {
        cancel();
        epoch++;
        activeSource = undefined;
        changed({ reason });
    }

    function selected() {
        const slot = stateForCurrent();
        const id = slot?.record.selected;
        const loaded = id && slot.loaded.get(id);
        if (!same(slot) || !loaded) return xtream;
        if (activeSource) return activeSource;
        const generation = epoch;
        const eligible = () => generation === epoch && same(slot) && slot.record.selected === id;
        const viewing = () => slot.record.lists.find(list => list.id === id).viewing;
        return activeSource = createPlaylistSource({ id, entries: loaded.entries, current: eligible, viewing, clock,
            write: (viewing, clearRecovery = false) => !eligible() ? result(false, 'storage') : commit(slot, {
                ...slot.record, recovery: clearRecovery ? null : slot.record.recovery,
                lists: slot.record.lists.map(list => list.id === id ? { ...list, viewing } : list),
            }) });
    }

    async function preview(url) {
        const slot = stateForCurrent();
        if (!same(slot)) throw playlistError('unavailable');
        if (typeof url !== 'string') throw playlistError('https-required');
        url = url.trim();
        if (!safePlaylistUrl(url)) throw playlistError('https-required');
        cancel();
        const staged = request = { controller: new AbortController(), slot, url, raw: slot.raw };
        const eligible = () => request === staged && same(slot) && staged.raw === slot.raw;
        try {
            const catalog = await fetch(url, { signal: staged.controller.signal });
            if (!eligible()) throw playlistError('cancelled');
            staged.catalog = catalog;
            return staged.ticket = Object.freeze({ ...catalog.counts });
        } catch (error) {
            if (!eligible()) throw playlistError('cancelled');
            request = undefined;
            throw playlistError(['https-required', 'unreadable', 'limit', 'timeout', 'manifest', 'invalid', 'cancelled']
                .includes(error?.code) ? error.code : 'unreadable');
        }
    }

    async function confirmImport(ticket, replaceId = null, proof) {
        const staged = request;
        const slot = stateForCurrent();
        if (!staged || staged.slot !== slot || !ticket || staged.ticket !== ticket || staged.saving ||
            !same(slot) || !authorize(proof) || staged.raw !== slot.raw) return result(false, 'unavailable');
        const previous = slot.record.lists.find(list => list.id === replaceId && !list.sealed);
        if (replaceId !== null && !previous) return result(false, 'unavailable');
        if (!previous && slot.record.lists.length >= MAX_PLAYLISTS) return result(false, 'list-limit');
        const id = previous?.id ?? issueId();
        if (!validSourceId(id) || id === slot.binding.sourceId ||
            !previous && slot.record.lists.some(list => list.id === id)) return result(false, 'unavailable');
        staged.saving = true;
        const eligible = () => request === staged && same(slot) && authorize(proof) && staged.raw === slot.raw;
        try {
            const addressId = await addressIdentity(staged.url);
            if (previous && previous.addressId !== addressId) return result(false, 'address-changed');
            const sealed = await seal(slot, id, staged.url, staged.catalog, eligible);
            if (!sealed || !eligible()) return result(false, 'storage');
            const list = { id, addressId, sealed, viewing: previous ? reconcile(previous.viewing, staged.catalog) : emptyViewing() };
            const lists = previous ? slot.record.lists.map(old => old === previous ? list : old) : [...slot.record.lists, list];
            const saved = commit(slot, { ...slot.record, lists });
            if (!saved.ok) return saved;
            slot.loaded.set(id, { url: staged.url, entries: staged.catalog.entries });
            cancel();
            return { ok: true, id };
        } catch { return result(false, 'storage'); }
        finally { staged.saving = false; }
    }

    function reconcile(viewing, catalog) {
        const ids = new Set(catalog.entries.map(entry => entry.id));
        return { favourites: viewing.favourites.filter(id => ids.has(id)),
            history: viewing.history.filter(entry => ids.has(entry.id)) };
    }

    async function refresh(id, proof) {
        const slot = stateForCurrent();
        const previous = slot?.loaded.get(id);
        if (!same(slot) || !authorize(proof) || !previous) return result(false, 'unavailable');
        let staged;
        try {
            const pending = preview(previous.url);
            staged = request;
            await pending;
            const eligible = () => request === staged && same(slot) && authorize(proof) && staged.raw === slot.raw;
            const sealed = await seal(slot, id, staged.url, staged.catalog, eligible);
            if (!sealed || !eligible()) return result(false, 'unavailable');
            const lists = slot.record.lists.map(list => list.id === id ?
                { ...list, sealed, viewing: reconcile(list.viewing, staged.catalog) } : list);
            const saved = commit(slot, { ...slot.record, lists, recovery: slot.record.selected === id ? null : slot.record.recovery });
            if (!saved.ok) return saved;
            slot.loaded.set(id, { url: staged.url, entries: staged.catalog.entries });
            if (slot.record.selected === id) transition('refresh');
            return result(true);
        } catch (error) { return result(false, error?.code || 'unavailable'); }
        finally { if (staged && request === staged) cancel(); }
    }

    function list() {
        const slot = stateForCurrent();
        return !same(slot) ? [] : slot.record.lists.map(({ id, sealed }) =>
            ({ id, reconnect: sealed === null, available: slot.loaded.has(id), active: id === slot.record.selected && slot.loaded.has(id) }));
    }

    function reviewRemoval(id) {
        const slot = stateForCurrent();
        const row = slot?.record.lists.find(list => list.id === id);
        if (!same(slot) || !row) return null;
        const ticket = Object.freeze({ favourites: row.viewing.favourites.length, history: row.viewing.history.length });
        removalTickets.set(ticket, { slot, row, raw: slot.raw });
        return ticket;
    }

    function remove(ticket, proof) {
        const review = removalTickets.get(ticket);
        if (!review || !authorize(proof) || !same(review.slot) || review.raw !== review.slot.raw) return result(false, 'unavailable');
        const { slot, row } = review;
        const active = slot.record.selected === row.id;
        const saved = commit(slot, { ...slot.record, selected: active ? null : slot.record.selected,
            recovery: active ? null : slot.record.recovery, lists: slot.record.lists.filter(list => list !== row) });
        if (!saved.ok) return saved;
        removalTickets.delete(ticket);
        slot.loaded.delete(row.id);
        if (active) transition('remove');
        return result(true);
    }

    function saveResume(intent) {
        const slot = stateForCurrent();
        const source = selected();
        const now = clock();
        if (!same(slot) || source.kind !== 'playlist' || source.id !== intent?.sourceId ||
            !source.item(intent.id) || !Number.isSafeInteger(now) ||
            intent.sleep && !validSleepCheckpoint(intent.sleep, now, true)) return false;
        const recovery = { id: String(intent.id), sourceId: source.id, activationId: slot.binding.activationId,
            savedAt: now, fullscreen: intent.fullscreen === true, sleep: intent.sleep &&
                { value: intent.sleep.value, deadline: intent.sleep.deadline ?? null } };
        return commit(slot, { ...slot.record, recovery }).ok;
    }

    function clearResume() {
        const slot = stateForCurrent();
        if (!same(slot)) return false;
        return slot.record.recovery == null || commit(slot, { ...slot.record, recovery: null }).ok;
    }

    function takeResume() {
        const slot = stateForCurrent();
        const recovery = slot?.record.recovery;
        const source = selected();
        if (!recovery || !clearResume() || recovery.activationId !== slot.binding.activationId ||
            source.kind !== 'playlist' || source.id !== recovery.sourceId || !source.item(recovery.id)) return null;
        const now = clock();
        if (!Number.isSafeInteger(recovery.savedAt) || now < recovery.savedAt || now - recovery.savedAt >= RESUME_MAX_MS ||
            recovery.sleep && !validSleepCheckpoint(recovery.sleep, now, true)) return null;
        return { id: recovery.id, fullscreen: recovery.fullscreen === true, sleep: recovery.sleep, automatic: true };
    }

    const management = Object.freeze({ cancel, select, list, preview, confirmImport, refresh, reviewRemoval, remove, recoverPending,
        isCurrent: () => same(stateForCurrent()) });
    return Object.freeze({ saveResume, clearResume, takeResume, hydrate, recoverPending, reset, cancel, selected, management });
}
