import {
    INHERIT_SCREEN_STYLE, LEGACY_APP_STYLE_ID, SCREEN_STYLE_IDS, SCREEN_STYLES, isScreenStyleId,
} from './screenStylePolicy.js';

function choice(id, owner, order, defaultValue, allowed, consumer, minimumFrom, effectiveAt = 'now') {
    return {
        id, owner, order, defaultValue, allowed, consumer, minimumFrom,
        section: id.startsWith('text.') ? 'typography' : id.split('.')[0],
        control: typeof defaultValue === 'boolean' ? 'toggle' : 'choice',
        nameKey: 'settings.' + id + '.name',
        helpKey: 'settings.' + id + '.help',
        unavailableKey: 'settings.' + id + '.unavailable',
        effectiveAt,
        reset: 'default',
        rollback: 'previous',
    };
}

export const HIDE_APPEARANCE_OFFER = 'account.hideAppearanceOffer';

function defaults() {
    const appearance = [
        choice('appearance.theme', 'appearance', 1, 'dark', ['dark', 'black', 'light'], 'palette'),
        choice('appearance.accent', 'appearance', 2, 'purple', ['purple', 'blue', 'teal', 'amber'], 'palette'),
        choice('appearance.highContrast', 'appearance', 3, false, [false, true], 'palette'),
        choice('appearance.focus', 'appearance', 4, 'theme', ['theme', 'white', 'cyan', 'yellow'], 'palette'),
        choice('appearance.focusWidth', 'appearance', 5, 'normal', ['normal', 'thick'], 'palette'),
        { ...choice('access.motion', 'appearance', 6, 'system', ['system', 'reduced', 'normal'], 'motion'),
            section: 'appearance' },
        choice('appearance.safeArea', 'appearance', 7, 'existing', ['existing', 'wider'], 'safe-area'),
        { ...choice('browse.density', 'appearance', 8, 6, [6, 5, 4], 'poster-grid', undefined, 'next'),
            section: 'appearance' },
        choice(LEGACY_APP_STYLE_ID, 'appearance', 9, 'sidebar', SCREEN_STYLES, 'app-style', undefined, 'next'),
        ...Object.values(SCREEN_STYLE_IDS).map((id, index) =>
            choice(id, 'appearance', 10 + index, INHERIT_SCREEN_STYLE, SCREEN_STYLES, 'screen-style', undefined, 'next')),
        choice('text.family', 'appearance', 1, 'system', ['system'], 'typography'),
        choice('text.size', 'appearance', 2, 100, [100, 115, 130], 'typography'),
        choice('text.weight', 'appearance', 3, 'default', ['default', 'stronger'], 'typography'),
    ];
    const locale = [
        choice('locale.language', 'account', 1, 'en', ['en', 'ar', 'tv'], 'locale'),
        choice('locale.clock', 'account', 2, '12-hour', ['12-hour', '24-hour', 'locale'], 'locale'),
        choice('locale.digits', 'account', 3, 'locale', ['locale', 'latin', 'arabic-indic'], 'locale'),
    ];
    const player = [
        choice('player.controlsSeconds', 'account', 1, 4, [2, 4, 6, 10, 'always'], 'controls'),
        choice('player.seekSeconds', 'account', 2, 10, [5, 10, 15, 30], 'timeline'),
        choice('player.fastSeekSeconds', 'account', 3, 30, [15, 30, 60, 120], 'timeline', 'player.seekSeconds'),
        choice('player.retry', 'account', 7, 'current', ['current', 'once', 'manual'], 'retry', undefined, 'next'),
        choice('player.fit', 'account', 4, 'contain', ['contain', 'cover', 'fill'], 'video-fit'),
        choice('player.resume', 'account', 5, 'ask', ['ask', 'auto', 'start-over'], 'resume'),
        choice('player.resumePromptSeconds', 'account', 6, 8, [8, 15, 30, 'until-answered'], 'resume'),
        choice('player.nextEpisode', 'account', 8, 'off', ['off', 'ask', 'auto'], 'next-episode'),
        choice('player.sleep', 'account', 9, 'off', ['off', 15, 30, 45, 60, 90, 'end'], 'sleep-timer', undefined, 'next'),
    ];
    const live = [
        choice('live.output', 'account', 1, 'auto', ['auto', 'hls', 'ts'], 'live-output', undefined, 'next'),
        choice('live.openMode', 'account', 2, 'mini', ['mini', 'fullscreen'], 'live-open', undefined, 'next'),
        choice('live.wrap', 'account', 3, false, [false, true], 'live-channel-list'),
        choice('live.onReturn', 'account', 4, 'reconnect', ['reconnect', 'wait'], 'live-return'),
        choice('live.alternate', 'account', 5, false, [false, true], 'live-alternate'),
    ];
    const languages = ['ui', 'ar', 'en', 'ar-EG', 'en-GB', 'en-US', 'fr', 'de', 'es', 'it',
        'pt', 'tr', 'ru', 'hi', 'ur', 'fa', 'zh', 'ko', 'ja'];
    const media = [
        choice('audio.language', 'account', 1, 'default', ['default', ...languages], 'audio-tracks'),
        choice('audio.description', 'account', 2, false, [false, true], 'audio-tracks'),
        choice('captions.mode', 'account', 3, 'source', ['source', 'off', 'preferred', 'different', 'forced'], 'caption-tracks'),
        choice('captions.language', 'account', 4, 'ui', languages, 'caption-tracks'),
        choice('captions.sdh', 'account', 5, false, [false, true], 'caption-tracks'),
        choice('captions.size', 'account', 6, 100, [100, 125, 150], 'caption-cues'),
        choice('captions.color', 'account', 7, 'white', ['white', 'yellow'], 'caption-cues'),
        choice('captions.background', 'account', 8, 'translucent', ['translucent', 'opaque', 'transparent'], 'caption-cues'),
        choice('captions.position', 'account', 9, 'bottom', ['bottom', 'top'], 'caption-cues'),
    ].map(definition => ({ ...definition, section: 'media' }));
    const offer = { ...choice(HIDE_APPEARANCE_OFFER, 'account', 1, false, [false, true], 'appearance-library'),
        reset: 'preserve' };
    const privacy = [
        choice('privacy.record', 'account', 1, 'history-progress', ['history-progress', 'progress-only', 'save-neither'], 'viewing-privacy'),
        choice('privacy.hideRecent', 'account', 2, false, [false, true], 'screen-privacy'),
    ];
    const shelf = (id, order, initial, values, format) => ({
        ...choice(id, 'account', order, initial, values, 'browse-library'),
        section: 'library', format,
    });
    const library = [
        shelf('home.start', 1, 'home', ['home', 'live', 'movies', 'series']),
        shelf('home.tab', 2, 'recent', ['recent', 'favorites']),
        shelf('home.recentCount', 3, 10, [5, 10, 15, 0]),
        shelf('browse.artwork', 4, 'normal', ['normal', 'logos', 'none']),
        shelf('live.recentDays', 5, 7, [3, 7, 14, 30]),
        ...['live', 'movies', 'series'].flatMap((type, index) => {
            const order = 6 + 3 * index;
            const shortcuts = type === 'live' ? ['favorites'] : [];
            return [
                shelf('browse.sort.' + type, order, 'provider', ['provider', 'name', 'newest']),
                shelf('browse.startCategory.' + type, order + 1, 'all', ['all', 'last', ...shortcuts], 'category'),
                shelf('browse.hiddenCategories.' + type, order + 2, '', [''], 'categories'),
                shelf('browse.lastCategory.' + type, order + 2, 'all', ['all'], 'category'),
            ];
        }),
    ];
    const guide = [
        choice('guide.mode', 'account', 1, 'off', ['off', 'now-next', 'channel'], 'guide'),
        choice('guide.zone', 'account', 2, 'tv', ['tv', 'provider'], 'guide'),
        choice('guide.offsetMinutes', 'account', 3, 0, Array.from({ length: 105 }, (_, index) => -720 + 15 * index), 'guide'),
        choice('guide.freshness', 'account', 4, 5, [5, 15, 30, 60], 'guide'),
        choice('guide.catchup', 'account', 5, false, [false, true], 'catchup'),
    ];
    const notifications = [
        choice('notifications.enabled', 'account', 1, true, [true, false], 'episode-check'),
        choice('notifications.check', 'account', 2, 'startup', ['startup', 'daily', 'manual'], 'episode-check'),
    ];
    const network = [
        choice('network.apiTimeoutSeconds', 'account', 1, 10, [10, 20, 30], 'provider-api'),
        choice('network.apiRetries', 'account', 2, 2, [0, 1, 2], 'provider-api'),
        { ...choice('catalogue.refresh', 'account', 3, 'session', ['session', '6-hours', '24-hours', 'manual'], 'catalogue'),
            section: 'network' },
    ];
    return [...appearance, ...locale, ...player, ...live, ...media, ...privacy, ...library, ...guide, ...notifications, ...network, offer];
}

function scalar(value) {
    return typeof value === 'boolean' || Number.isFinite(value) ||
        (typeof value === 'string' && /^[\w-]+$/.test(value));
}

const categoryId = /^[0-9]{1,24}$/;

export function acceptsPreferenceValue(definition, value) {
    if (definition.allowed.includes(value)) return true;
    if (typeof value !== 'string') return false;
    if (definition.format === 'category') {
        return (value.startsWith('category-') && categoryId.test(value.slice(9))) ||
            (definition.id === 'browse.lastCategory.live' && ['favorites', 'recent', 'watched'].includes(value));
    }
    if (definition.format !== 'categories' || value.length > 50000) return false;
    const ids = value.split(',');
    return ids.every(id => categoryId.test(id)) && new Set(ids).size === ids.length;
}

/** Copy only the supported description fields. No executable callbacks or object choices. */
function describe(input) {
    const {
        id, section, order, owner, control, allowed, defaultValue, minimumFrom, consumer,
        nameKey, helpKey, unavailableKey, effectiveAt, reset, rollback, format,
    } = input;
    const screenStyle = isScreenStyleId(id);
    const validDefault = Array.isArray(allowed) && (screenStyle
        ? defaultValue === INHERIT_SCREEN_STYLE && owner === 'appearance' && section === 'appearance' &&
            effectiveAt === 'next' && control === 'choice' && reset === 'default' && minimumFrom === undefined &&
            allowed.length === SCREEN_STYLES.length && SCREEN_STYLES.every(value => allowed.includes(value))
        : allowed.includes(defaultValue));
    if (![id, section, consumer, nameKey, helpKey, unavailableKey].every(
        key => typeof key === 'string' && /^[a-zA-Z][\w.-]*$/.test(key)) ||
        !id.includes('.') || !Number.isSafeInteger(order) || order < 0 ||
        !['appearance', 'account'].includes(owner) || !['toggle', 'choice'].includes(control) ||
        !['now', 'next'].includes(effectiveAt) || (format !== undefined && (owner !== 'account' || control !== 'choice' || !['category', 'categories'].includes(format))) ||
        !['default', 'preserve'].includes(reset) || rollback !== 'previous' ||
        !Array.isArray(allowed) || new Set(allowed).size !== allowed.length ||
        ![...allowed].every(value => scalar(value) || (format === 'categories' && value === '')) || !validDefault ||
        (control === 'toggle' && (allowed.length !== 2 || !allowed.includes(true) || !allowed.includes(false)))) {
        throw new TypeError('Invalid preference definition');
    }
    return Object.freeze({
        id, section, order, owner, control, allowed: Object.freeze([...allowed]), defaultValue,
        minimumFrom, consumer, nameKey, helpKey, unavailableKey, effectiveAt, reset, rollback, format,
    });
}

/**
 * @typedef {Object} Definition
 * @property {string} id
 * @property {'appearance'|'account'} owner
 * @property {string} section
 * @property {'category'|'categories'} [format] Bounded numeric provider category values
 * @property {number} order
 * @property {'toggle'|'choice'} control
 * @property {(boolean|number|string)[]} allowed
 * @property {boolean|number|string|symbol} defaultValue
 * @property {string} [minimumFrom] ID of the lower bound in a disjoint pair within this scope
 * @property {string} consumer
 * @property {string} nameKey
 * @property {string} helpKey
 * @property {string} unavailableKey
 * @property {'now'|'next'} effectiveAt
 * @property {'default'|'preserve'} reset
 * @property {'previous'} rollback
 */

/** @param {Definition[]} [entries] */
export function createCatalog(entries = defaults()) {
    const definitions = Object.freeze(entries.map(describe));
    const ids = new Map(definitions.map(d => [d.id, d]));
    if (ids.size !== definitions.length) throw new TypeError('Duplicate preference');
    const lowerBounds = new Set();
    for (const d of definitions) {
        if (d.minimumFrom === undefined) continue;
        const lower = ids.get(d.minimumFrom);
        if (!lower || lower.owner !== d.owner || lower.minimumFrom !== undefined ||
            lowerBounds.has(lower.id) || lower.effectiveAt !== d.effectiveAt ||
            !d.allowed.every(Number.isFinite) || !lower.allowed.every(Number.isFinite) ||
            lower.defaultValue > d.defaultValue) throw new TypeError('Invalid preference dependency');
        lowerBounds.add(lower.id);
    }
    // Tolerate individual damaged fields on read. Reject the entire patch on write.
    function clean(kind, values) {
        const result = {};
        for (const [id, value] of Object.entries(values)) {
            const d = ids.get(id);
            if (d && d.owner === kind && acceptsPreferenceValue(d, value)) result[id] = value;
        }
        for (const d of definitions) {
            if (d.owner !== kind || !d.minimumFrom) continue;
            const lower = ids.get(d.minimumFrom);
            if ((result[d.id] ?? d.defaultValue) < (result[lower.id] ?? lower.defaultValue)) {
                delete result[d.id];
                delete result[lower.id];
            }
        }
        return Object.freeze(result);
    }

    function valid(kind, values) {
        return values !== null && typeof values === 'object' && !Array.isArray(values) &&
            Object.keys(clean(kind, values)).length === Object.keys(values).length;
    }

    return Object.freeze({ definitions, clean, valid });
}
