export const playlistStorageKey = ownerId => 'iptv_playlist_sources.' + ownerId;
export const MAX_PLAYLISTS = 3;
export const MAX_ENCRYPTED_CHUNKS = 185;
export const validSourceId = value => typeof value === 'string' && /^[a-z0-9_-]{1,128}$/i.test(value);

function readEnvelope(raw, binding) {
    const record = JSON.parse(raw);
    if (record?.version !== 1 || record.ownerId !== binding.ownerId || record.sourceId !== binding.sourceId) {
        throw new Error('Playlist owner unavailable');
    }
    return record;
}

function validListIdentity(list, binding) {
    return validSourceId(list?.id) && list.id !== binding.sourceId &&
        typeof list.addressId === 'string' && /^[a-f0-9]{64}$/.test(list.addressId);
}

function cleanViewing(viewing) {
    const favourites = Array.isArray(viewing?.favourites) ? viewing.favourites.slice(0, 1000).filter(validSourceId) : [];
    const history = Array.isArray(viewing?.history) ? viewing.history.slice(0, 100)
        .filter(entry => validSourceId(entry?.id) && Number.isSafeInteger(entry.viewedAt))
        .map(({ id, viewedAt }) => ({ id, viewedAt })) : [];
    return { favourites, history };
}

export function decodePlaylistSlot(raw, binding) {
    if (raw === null) return { version: 1, ownerId: binding.ownerId, sourceId: binding.sourceId, selected: null, lists: [] };
    const envelope = readEnvelope(raw, binding);
    if (!Array.isArray(envelope.lists) || envelope.lists.length > MAX_PLAYLISTS ||
        !envelope.lists.every(list => validListIdentity(list, binding) &&
            (list.sealed === null || Array.isArray(list.sealed) && list.sealed.length > 0 && list.sealed.length <= MAX_ENCRYPTED_CHUNKS &&
                list.sealed.every(chunk => typeof chunk === 'string' && chunk.length <= 16_500))) ||
        new Set(envelope.lists.map(list => list.id)).size !== envelope.lists.length ||
        (envelope.selected !== null && !envelope.lists.some(list => list.id === envelope.selected && list.sealed))) {
        throw new Error('Playlist data unavailable');
    }
    const record = { ...envelope, lists: envelope.lists.map(list => ({ ...list, viewing: cleanViewing(list.viewing) })) };
    if (record.recovery != null) {
        const { id, sourceId, activationId, savedAt, fullscreen, sleep } = record.recovery;
        if (!validSourceId(id) || !validSourceId(sourceId) || !validSourceId(activationId) ||
            !Number.isSafeInteger(savedAt) || typeof fullscreen !== 'boolean' ||
            (sleep != null && typeof sleep.value !== 'number' && sleep.value !== 'off')) {
            return { ...record, recovery: null };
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
    const record = readEnvelope(raw, binding);
    const lists = [];
    if (Array.isArray(record.lists)) {
        for (const list of record.lists) {
            if (!validListIdentity(list, binding) || lists.some(saved => saved.id === list.id)) continue;
            lists.push({ id: list.id, addressId: list.addressId, sealed: null, viewing: cleanViewing(list.viewing) });
            if (lists.length === MAX_PLAYLISTS) break;
        }
    }
    const next = JSON.stringify({ version: 1, ownerId: record.ownerId, sourceId: record.sourceId,
        selected: null, recovery: null, lists });
    if (raw === next) return true;
    storage.setItem(key, next);
    return storage.getItem(key) === next;
}
