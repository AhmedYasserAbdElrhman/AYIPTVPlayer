const EXTENSIONS = Object.freeze({ hls: 'm3u8', ts: 'ts' });

export const liveCapabilities = Object.freeze({
    'live.output': ['auto', 'hls'],
    'live.openMode': true,
    'live.wrap': true,
    'live.onReturn': true,
    'player.retry': true,
});

const verifiedLiveCapabilities = Object.freeze({
    ...liveCapabilities,
    'live.output': Object.freeze(['auto', 'hls', 'ts']),
});

export function liveCapabilitiesForDevice(deviceInfo = globalThis.PalmSystem?.deviceInfo) {
    if (typeof deviceInfo !== 'string') return liveCapabilities;
    try {
        const device = JSON.parse(deviceInfo);
        // Continuous provider MPEG-TS was verified through the app on this hardware and software.
        if (device?.modelName === '43UQ80006LD' && device.platformVersion === '04.60.92') {
            return verifiedLiveCapabilities;
        }
    } catch {
        // Missing or unreadable device metadata leaves direct TS unavailable.
    }
    return liveCapabilities;
}

export function hasVerifiedLiveTs(reader) {
    return reader?.listSections?.().some(section =>
        section.items.some(item => item.id === 'live.output' && item.allowed.includes('ts'))) === true;
}

function normalize(value) {
    if (typeof value !== 'string') return null;
    const output = value.trim().replace(/^\./, '').toLowerCase();
    if (output === 'hls' || output === 'm3u8') return 'hls';
    return output === 'ts' ? 'ts' : null;
}

/** Resolve an Xtream Live output from the provider and target evidence. */
export function selectLiveOutput({ output = 'auto', declared, allowed, tsVerified = false, autoOnce = false, channelOutput, alternate = false } = {}) {
    const restricted = Array.isArray(allowed) && allowed.length > 0;
    const permitted = new Set(restricted ? allowed.map(normalize) : []);
    const hls = !restricted || permitted.has('hls');
    const ts = permitted.has('ts') && tsVerified === true;
    const automatic = normalize(declared) === 'ts' && ts ? 'ts' : hls ? 'hls' : ts ? 'ts' : null;
    const exception = channelOutput && channelOutput !== 'inherit';
    const preference = exception ? channelOutput : output;
    const selected = autoOnce || preference === 'auto' ? automatic : normalize(preference);
    const eligible = selected === 'hls' ? hls : selected === 'ts' && ts;
    if (!eligible) {
        const unverified = (selected === 'ts' && (!restricted || permitted.has('ts'))) ||
            (!selected && permitted.has('ts') && !tsVerified);
        return Object.freeze({
            reason: unverified ? 'ts-unverified' : 'provider-restriction',
            autoAvailable: !!automatic && !autoOnce && preference !== 'auto',
        });
    }
    const reason = autoOnce ? 'auto-once' : exception ? 'channel-preference' :
        output !== 'auto' ? 'preferred-output' : selected === normalize(declared) ? 'channel-declaration' :
        selected === 'hls' ? 'auto-hls' : 'auto-ts';
    const other = alternate && !autoOnce && !exception && output === 'auto' && hls && ts
        ? selected === 'ts' ? 'hls' : 'ts' : null;
    return Object.freeze({
        format: selected, extension: EXTENSIONS[selected], reason,
        ...(other && { alternate: Object.freeze({ format: other, extension: EXTENSIONS[other], reason: 'alternate-output' }) }),
    });
}

const REASONS = {
    'auto-hls': ['Auto selected HLS', 'اختار الوضع التلقائي HLS'],
    'auto-ts': ['Auto selected MPEG-TS', 'اختار الوضع التلقائي MPEG-TS'],
    'channel-declaration': ['Channel output', 'صيغة القناة'],
    'channel-preference': ['Saved for this channel', 'محفوظ لهذه القناة'],
    'alternate-output': ['Alternate output', 'صيغة بث بديلة'],
    'wait-for-ok': ['Press OK to reconnect.', 'اضغط OK لإعادة الاتصال.'],
    'preferred-output': ['Saved preference', 'التفضيل المحفوظ'],
    'auto-once': ['Auto for this tune', 'تلقائي لهذه المرة'],
    'provider-restriction': ['The provider does not allow the requested Live output.', 'المزوّد لا يسمح بصيغة البث المباشر المطلوبة.'],
    'ts-unverified': ['Direct MPEG-TS has not been verified on this TV.', 'لم يتم التحقق من بث MPEG-TS المباشر على هذا التلفزيون.'],
    'channel-loading': ['Checking channel availability…', 'جارٍ التحقق من توفر القناة…'],
    'catalogue-unavailable': ['Could not check channel availability.', 'تعذّر التحقق من توفر القناة.'],
    'channel-unavailable': ['This channel is unavailable.', 'هذه القناة غير متاحة.'],
};

export function liveOutputLabel(decision, arabic) {
    const format = decision.format === 'hls' ? 'HLS (.m3u8)' : decision.format === 'ts' ? 'MPEG-TS (.ts)' : '';
    const reason = REASONS[decision.reason][arabic ? 1 : 0];
    return format ? format + ' · ' + reason : reason;
}
