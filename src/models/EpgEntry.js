const wallPattern = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/;
const zonedPattern = /^(\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2})?)(Z|[+-]\d{2}:?\d{2})$/i;
const day = 86_400_000;

let lastZone;
let lastFormatter;
function zoneFormatter(zone) {
    if (lastZone === zone) return lastFormatter;
    let formatter;
    if (typeof zone === 'string' && /^[A-Za-z_][A-Za-z0-9_+/-]{0,99}$/.test(zone)) {
        try {
            formatter = new Intl.DateTimeFormat('en-GB', { timeZone: zone, year: 'numeric',
                month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
            if (typeof formatter.formatToParts !== 'function') formatter = undefined;
        } catch { /* Unknown provider zone on this device. */ }
    }
    lastZone = zone;
    lastFormatter = formatter;
    return formatter;
}

export function validGuideZone(zone) {
    return !!zoneFormatter(zone);
}

export function wallTimeParts(instant, zone) {
    const parts = zoneFormatter(zone)?.formatToParts(instant);
    if (!parts) return null;
    const fields = Object.fromEntries(parts.map(({ type, value }) => [type, Number(value)]));
    return [fields.year, fields.month, fields.day, fields.hour % 24, fields.minute, fields.second];
}

function wallMilliseconds(parts) {
    const [year, month, day, hour, minute, second] = parts;
    if (year < 1900 || year > 9999 || hour > 23 || minute > 59 || second > 59) return NaN;
    const ms = Date.UTC(year, month - 1, day, hour, minute, second);
    const date = new Date(ms);
    return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? ms : NaN;
}

export function parseProviderWallTime(parts, zone) {
    const wall = wallMilliseconds(parts);
    if (!Number.isFinite(wall) || !validGuideZone(zone)) return null;
    // Nearby offsets cover both sides of a DST transition. Require one exact round trip.
    const candidates = new Set();
    for (const sample of [wall - day, wall, wall + day]) {
        const candidate = wall - (wallMilliseconds(wallTimeParts(sample, zone)) - sample);
        if (Number.isFinite(candidate) &&
            wallMilliseconds(wallTimeParts(candidate, zone)) === wall) candidates.add(candidate);
    }
    return candidates.size === 1 ? [...candidates][0] : null;
}

function timestamp(value, text, zone) {
    if ((typeof value === 'number' || typeof value === 'string' && /^\d{1,13}$/.test(value)) &&
        Number.isSafeInteger(Number(value)) && Number(value) > 0) {
        const units = Number(value);
        const date = new Date(units < 100_000_000_000 ? units * 1000 : units);
        if (Number.isFinite(date.getTime())) return date;
    }
    if (typeof text !== 'string' || text.length > 26) return null;
    const zoned = text.match(zonedPattern);
    const wall = (zoned?.[1] ?? text).match(wallPattern);
    if (!wall) return null;
    const parts = wall.slice(1).map(value => Number(value ?? 0));
    if (!Number.isFinite(wallMilliseconds(parts))) return null;
    const instant = zoned ? Date.parse(zoned[1].replace(' ', 'T') + zoned[2]) : parseProviderWallTime(parts, zone);
    return Number.isFinite(instant) ? new Date(instant) : null;
}

const safeText = text => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(text);
function providerText(value, maximum) {
    if (typeof value !== 'string' || value.length > maximum * 4 || !safeText(value)) return '';
    if (value.length >= 4 && value.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(value)) {
        try {
            const bytes = atob(value);
            const decoded = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bytes, char => char.charCodeAt(0)));
            if (btoa(bytes) === value && decoded.trim() && safeText(decoded)) return decoded.trim().slice(0, maximum);
        } catch { /* Keep valid plain provider text in its original encoding. */ }
    }
    return value.trim().slice(0, maximum);
}

export default class EpgEntry {
    constructor(raw = {}, providerZone) {
        this.id = raw.id || '';
        this.epgId = raw.epg_id || '';
        this.channelId = raw.channel_id || '';
        this.title = providerText(raw.title, 240);
        this.description = providerText(raw.description, 1200);
        this.startTimestamp = timestamp(raw.start_timestamp, raw.start, providerZone);
        this.stopTimestamp = timestamp(raw.stop_timestamp, raw.end ?? raw.stop, providerZone);
        this.hasArchive = raw.has_archive == null ? undefined :
            raw.has_archive === 1 || raw.has_archive === '1' || raw.has_archive === true;
    }

    hasValidWindow() {
        return this.startTimestamp != null && this.stopTimestamp != null && this.startTimestamp < this.stopTimestamp;
    }

    isLive() {
        const now = Date.now();
        return this.startTimestamp != null && this.stopTimestamp != null &&
            now >= this.startTimestamp && now < this.stopTimestamp;
    }

    isUpcoming() {
        return this.startTimestamp != null && this.startTimestamp.getTime() > Date.now();
    }

    getDurationMinutes() {
        if (!this.startTimestamp || !this.stopTimestamp) return 0;
        return Math.max(0, Math.round((this.stopTimestamp - this.startTimestamp) / 60_000));
    }

    static fromApi(raw, providerZone) {
        return new EpgEntry(raw, providerZone);
    }

    static fromApiResponse(response, providerZone) {
        const listings = response?.epg_listings;
        if (!Array.isArray(listings)) return [];
        return listings.slice(0, 256).filter(item => item && typeof item === 'object')
            .map(item => EpgEntry.fromApi(item, providerZone))
            .filter(item => item.hasValidWindow())
            .sort((a, b) => a.startTimestamp - b.startTimestamp);
    }
}
