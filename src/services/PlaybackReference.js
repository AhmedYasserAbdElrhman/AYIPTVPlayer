import Router, { StreamType } from '../api/router.js';

const TYPES = new Map([
    ['live', StreamType.live], ['movie', StreamType.vod], ['episode', StreamType.series],
]);

export const isMediaId = value =>
    (typeof value === 'string' || Number.isSafeInteger(value)) && /^\d+$/.test(String(value));

export const isMediaExtension = value => typeof value === 'string' && /^[a-z0-9]{1,12}$/i.test(value);

function referenceFor(item, binding, extension) {
    if (!binding?.ownerId || !binding.sourceId || !TYPES.has(item.contentType)
        || !isMediaId(item.contentId) || !isMediaExtension(extension)) return null;
    const reference = {
        ownerId: binding.ownerId, sourceId: binding.sourceId,
        type: item.contentType, mediaId: String(item.contentId), extension,
    };
    if (item.contentType === 'episode') {
        if (!isMediaId(item.seriesId) || !isMediaId(item.season)) return null;
        reference.seriesId = String(item.seriesId);
        reference.season = String(item.season);
    }
    return reference;
}

export function capturePlaybackReference(item, binding, connection) {
    const extension = typeof item.url === 'string' && item.url.match(/\.([a-z0-9]+)$/i)?.[1];
    const reference = referenceFor(item, binding, extension);
    if (!reference || resolvePlaybackReference(reference, item, binding, connection) !== item.url) return null;
    return reference;
}

export function matchesPlaybackReference(reference, item, binding) {
    if (!reference) return false;
    const expected = referenceFor(item, binding, reference.extension);
    return !!expected && Object.keys(expected).every(key => expected[key] === reference[key]);
}

export function resolvePlaybackReference(reference, item, binding, connection) {
    if (!matchesPlaybackReference(reference, item, binding)) return null;
    const expected = reference;
    return Router.stream(TYPES.get(expected.type), expected.mediaId, expected.extension, connection);
}
