export const playlistStorageKey = ownerId => 'iptv_playlist_sources.' + ownerId;
export const MAX_PLAYLISTS = 3;
export const MAX_ENCRYPTED_CHUNKS = 185;
export const validSourceId = value => typeof value === 'string' && /^[a-z0-9_-]{1,128}$/i.test(value);

export function decodePlaylistSlot(raw, binding) {
    if (raw === null) return { version: 1, ownerId: binding.ownerId, sourceId: binding.sourceId, selected: null, lists: [] };
    const record = JSON.parse(raw);
    if (record?.version !== 1 || record.ownerId !== binding.ownerId || record.sourceId !== binding.sourceId ||
        !Array.isArray(record.lists) || record.lists.length > MAX_PLAYLISTS ||
        !record.lists.every(list => validSourceId(list.id) && list.id !== binding.sourceId && /^[a-f0-9]{64}$/.test(list.addressId) &&
            (list.sealed === null || Array.isArray(list.sealed) && list.sealed.length > 0 && list.sealed.length <= MAX_ENCRYPTED_CHUNKS &&
                list.sealed.every(chunk => typeof chunk === 'string' && chunk.length <= 16_500)) &&
            Array.isArray(list.viewing?.favourites) && list.viewing.favourites.length <= 1000 &&
            list.viewing.favourites.every(validSourceId) && Array.isArray(list.viewing.history) && list.viewing.history.length <= 100 &&
            list.viewing.history.every(entry => validSourceId(entry?.id) && Number.isSafeInteger(entry.viewedAt))) ||
        new Set(record.lists.map(list => list.id)).size !== record.lists.length ||
        (record.selected !== null && !record.lists.some(list => list.id === record.selected && list.sealed))) {
        throw new Error('Playlist data unavailable');
    }
    if (record.recovery != null) {
        const { id, sourceId, activationId, savedAt, fullscreen, sleep } = record.recovery;
        if (!validSourceId(id) || !validSourceId(sourceId) || !validSourceId(activationId) ||
            !Number.isSafeInteger(savedAt) || typeof fullscreen !== 'boolean' ||
            (sleep != null && typeof sleep.value !== 'number' && sleep.value !== 'off')) {
            throw new Error('Playlist recovery unavailable');
        }
        return { ...record, recovery: { id, sourceId, activationId, savedAt, fullscreen, sleep: sleep &&
            { value: sleep.value, deadline: sleep.deadline } } };
    }
    return record;
}

/** Expiry removes the owner slot altogether. Explicit logout removes all reusable URLs immediately. */
export function clearPlaylistSecrets(storage, binding) {
    const key = playlistStorageKey(binding.ownerId);
    const raw = storage.getItem(key);
    if (raw === null) return true;
    const record = decodePlaylistSlot(raw, binding);
    if (record.selected === null && record.recovery == null && record.lists.every(list => list.sealed === null)) return true;
    const next = JSON.stringify({ ...record, selected: null, recovery: null, lists: record.lists.map(({ id, addressId, viewing }) =>
        ({ id, addressId, viewing, sealed: null })) });
    storage.setItem(key, next);
    return storage.getItem(key) === next;
}
