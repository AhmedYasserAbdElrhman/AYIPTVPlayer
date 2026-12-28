import { providerUnlocked } from './BrowsePolicy.js';
import { isMediaId } from './PlaybackReference.js';
import { parseProviderWallTime, wallTimeParts } from '../models/EpgEntry.js';

const minute = 60_000;
const day = 24 * 60 * minute;

export function guideCorrection(value) {
    return Number.isInteger(value) && value >= -720 && value <= 840 && value % 15 === 0 ? value * minute : 0;
}

export function nowNext(entries, now, offsetMinutes) {
    const offset = guideCorrection(offsetMinutes);
    const current = entries.find(entry => entry.startTimestamp.getTime() + offset <= now &&
        now < entry.stopTimestamp.getTime() + offset);
    const boundary = current ? current.stopTimestamp.getTime() + offset : now + 1;
    const next = entries.find(entry => entry.startTimestamp.getTime() + offset >= boundary);
    return [current, next];
}

/** The scoped adapter supplies verified archive permission, source zone and URL format. */
export function archiveRequest(entry, channel, now, verified) {
    if (entry.hasArchive === false || verified?.allowed !== true || verified.format !== 'xtream-seconds' ||
        ![1, '1', true].includes(channel?.tv_archive) || !isMediaId(channel.stream_id) ||
        Number(channel.stream_id) <= 0 || !providerUnlocked(channel)) return null;
    const days = channel.tv_archive_duration;
    if (!Number.isSafeInteger(days) && !(typeof days === 'string' && /^\d+$/.test(days))) return null;
    const start = entry.startTimestamp?.getTime();
    const end = entry.stopTimestamp?.getTime();
    const retention = Number(days) * day;
    if (![start, end, now, retention].every(Number.isSafeInteger) || retention <= 0 ||
        end <= start || end > now || start <= now - retention || start % minute !== 0 || (end - start) % 1000 !== 0) return null;
    const parts = wallTimeParts(start, verified.zone);
    if (!parts || parseProviderWallTime(parts, verified.zone) !== start) return null;
    const [year, month, date, hour, minutes] = parts.map(value => String(value).padStart(2, '0'));
    return { streamId: channel.stream_id, duration: (end - start) / 1000, start: year + '-' + month + '-' + date + ':' + hour + '-' + minutes };
}
