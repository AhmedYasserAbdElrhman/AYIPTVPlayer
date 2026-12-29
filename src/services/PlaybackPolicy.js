import { createCatalog } from '../settings/index.js';

const playbackIds = new Set([
    'player.controlsSeconds', 'player.seekSeconds', 'player.fastSeekSeconds',
    'player.fit', 'player.resume', 'player.resumePromptSeconds', 'player.nextEpisode', 'player.sleep',
]);
const definitions = createCatalog().definitions.filter(item => playbackIds.has(item.id));
export const playbackCapabilities = Object.freeze(Object.fromEntries(definitions.map(item => [item.id, true])));

const fitLabels = {
    contain: ['Contain', 'احتواء'],
    cover: ['Crop to fill', 'ملء مع اقتصاص'],
    fill: ['Stretch', 'تمديد'],
};

export const videoFitText = {
    name: ['Video fit', 'ملاءمة الفيديو'],
    help: [
        'Contain preserves the whole image. Crop to fill cuts off the edges. Stretch can distort it. Fits can look alike when the video and screen have similar proportions.',
        'الاحتواء يحافظ على الصورة كاملة. الملء يقتطع الحواف. التمديد قد يشوّه الصورة. قد تتشابه الخيارات عندما تتقارب أبعاد الفيديو والشاشة.',
    ],
    ...fitLabels,
};

export function videoFitOptions(language) {
    const fit = definitions.find(definition => definition.id === 'player.fit');
    return fit.allowed.map(value => ({ value, label: fitLabels[value][language.startsWith('ar') ? 1 : 0] }));
}

export const sleepOptions = definitions.find(item => item.id === 'player.sleep').allowed;

export function playbackPolicy(effective = {}) {
    const setting = name => {
        const item = definitions.find(definition => definition.id === 'player.' + name);
        return item.allowed.includes(effective[item.id]) ? effective[item.id] : item.defaultValue;
    };
    const seek = setting('seekSeconds');
    const fastSeek = setting('fastSeekSeconds');
    const validPair = seek <= fastSeek;
    return Object.freeze({
        controls: setting('controlsSeconds'),
        seek: validPair ? seek : 10,
        fastSeek: validPair ? fastSeek : 30,
        fit: setting('fit'),
        resume: setting('resume'),
        prompt: setting('resumePromptSeconds'),
        nextEpisode: setting('nextEpisode'),
    });
}

/** The catalogue array is the displayed season order. Missing eligibility fails closed. */
export function eligibleNextEpisode(episodes, index, activeId, season) {
    const active = episodes?.[index];
    const next = episodes?.[index + 1];
    if (!season || !active || !next || String(active.id) !== String(activeId) ||
        !/^\d+$/.test(String(next.id)) || Number(next.id) <= 0 || String(next.id) === String(activeId)) return null;
    for (const episode of [active, next]) {
        if (episode.season != null && String(episode.season) !== String(season)) return null;
        if (['hidden', 'is_hidden', 'locked', 'is_locked', 'failed'].some(key =>
            episode[key] === true || episode[key] === 'true' || Number(episode[key]) === 1)) return null;
    }
    return next;
}

export function seekTarget(seconds, duration, ranges) {
    if (!Number.isFinite(seconds) || !Number.isFinite(duration) || duration <= 0) return null;
    const target = Math.min(duration, Math.max(0, seconds));
    if (!ranges) return target;
    let nearest = null;
    for (let index = 0; index < ranges.length; index++) {
        const start = ranges.start(index);
        const end = Math.min(duration, ranges.end(index));
        if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start) continue;
        const candidate = Math.min(end, Math.max(start, target));
        if (candidate === target) return candidate;
        if (nearest === null || Math.abs(candidate - target) < Math.abs(nearest - target)) nearest = candidate;
    }
    return nearest;
}

export const PROGRESS_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
export const MIN_RESUME_SECONDS = 10;

export function resumePosition(progress, duration = progress?.duration, ranges) {
    const time = progress?.currentTime;
    if (!Number.isFinite(time) || time < MIN_RESUME_SECONDS || progress.percentage >= 95 ||
        (Number.isFinite(progress.duration) && time >= progress.duration * 0.95)) return null;
    if (duration === undefined) return time;
    if (time >= duration * 0.95) return null;
    return seekTarget(time, duration, ranges) === time ? time : null;
}

export function streamInformation(video, transport, retries) {
    const result = {};
    if (['hls', 'ts'].includes(transport)) result.transport = transport;
    if (video.videoWidth > 0 && video.videoHeight > 0 &&
        Number.isFinite(video.videoWidth) && Number.isFinite(video.videoHeight)) {
        result.width = video.videoWidth;
        result.height = video.videoHeight;
    }
    const ranges = video.buffered;
    for (let index = 0; index < (ranges?.length || 0); index++) {
        const start = ranges.start(index);
        const end = ranges.end(index);
        if (Number.isFinite(end) && video.currentTime >= start && video.currentTime <= end) {
            result.buffer = end - video.currentTime;
            break;
        }
    }
    if (Number.isSafeInteger(retries) && retries >= 0) result.retries = retries;
    return Object.freeze(result);
}
