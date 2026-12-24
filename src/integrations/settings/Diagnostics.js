const STATUSES = new Set(['active', 'expired', 'disabled', 'banned', 'inactive']);
const FORMATS = new Map([['hls', 'hls'], ['m3u8', 'hls'], ['ts', 'ts'], ['rtmp', 'rtmp']]);
const MAX_DATE = 8_640_000_000_000_000;

function nonnegativeInteger(value) {
    if (typeof value === 'string' && value.length && !/\D/.test(value)) value = Number(value);
    return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function dateValue(value) {
    return Number.isSafeInteger(value) && value >= 0 && value <= MAX_DATE ? value : null;
}

function token(value) {
    return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function declaredFormats(value) {
    if (!Array.isArray(value)) return null;
    const formats = new Set();
    for (const item of value) {
        const format = FORMATS.get(token(item).replace(/^\./, ''));
        if (!format) return null;
        formats.add(format);
    }
    return Object.freeze([...formats]);
}

/**
 * Project the Xtream AuthResponse user_info fields before its playback-oriented defaults.
 * Only call with the verified response. The observation is local epoch milliseconds.
 */
export function subscriptionSummary(userInfo, observedAt) {
    const status = token(userInfo.status);
    const expirySeconds = nonnegativeInteger(userInfo.exp_date);
    return Object.freeze({
        status: STATUSES.has(status) ? status : null,
        expiresAt: expirySeconds === null ? null : dateValue(expirySeconds * 1000),
        activeConnections: nonnegativeInteger(userInfo.active_cons),
        maxConnections: nonnegativeInteger(userInfo.max_connections),
        formats: declaredFormats(userInfo.allowed_output_formats),
        observedAt: dateValue(observedAt),
    });
}

const PROBE_CODES = new Set(['ok', 'timeout', 'network', 'http', 'denied', 'invalid-response']);

/** Both values and field names are allowlisted. Never pass an error body or URL through. */
export function supportReport(metadata, test) {
    const generation = metadata?.generation;
    const version = metadata?.version;
    return Object.freeze({
        platform: ['browser', 'webos'].includes(metadata?.platform) ? metadata.platform : null,
        generation: Number.isInteger(generation) && generation > 0 && generation <= 99 ? generation : null,
        version: typeof version === 'string' && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(version) ? version : null,
        code: PROBE_CODES.has(test?.code) ? test.code : null,
        durationMs: Number.isSafeInteger(test?.durationMs) && test.durationMs >= 0 ? test.durationMs : null,
        observedAt: dateValue(test?.observedAt),
    });
}
