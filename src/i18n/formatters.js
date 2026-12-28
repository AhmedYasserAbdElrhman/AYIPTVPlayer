const clocks = ['12-hour', '24-hour', 'locale'];
const numerals = ['locale', 'latin', 'arabic-indic'];

export function resolveLanguage(preference, platformLanguage = globalThis.navigator?.language) {
    const tag = preference === 'tv' ? platformLanguage : preference;
    if (typeof tag !== 'string') return 'en';
    return /^ar(?:-|$)/i.test(tag) ? 'ar' : 'en';
}

export function documentLanguage() {
    return resolveLanguage(globalThis.document?.documentElement?.lang);
}

export function isRtl() {
    return documentLanguage() === 'ar';
}

export function localeOptions(values, platformLanguage) {
    const language = resolveLanguage(values ? values['locale.language'] : 'tv', platformLanguage);
    const clock = values?.['locale.clock'];
    const digits = values?.['locale.digits'];
    return {
        language,
        clock: clocks.includes(clock) ? clock : '12-hour',
        digits: numerals.includes(digits) ? digits : 'locale',
    };
}

export function writeLocale(root, options) {
    root.lang = options.language;
    root.dir = options.language === 'ar' ? 'rtl' : 'ltr';
    root.setAttribute('data-locale-clock', options.clock);
    root.setAttribute('data-locale-digits', options.digits);
}

/** Isolate a display-only interpolation without altering the source string. */
export function isolate(value) {
    return isRtl() ? '\u2068' + value + '\u2069' : String(value);
}

export function createFormatters({ language, clock, digits, timeZone }) {
    // Use Gregorian dates in both languages. Keep numeral selection independent of language.
    const numbering = digits === 'arabic-indic' || (digits === 'locale' && language === 'ar') ? 'arab' : 'latn';
    const locale = (language === 'ar' ? 'ar' : 'en-US') + '-u-ca-gregory-nu-' + numbering;
    const dateZone = timeZone ? { timeZone } : {};
    const clockOptions = { hour: '2-digit', minute: '2-digit', ...dateZone };
    if (clock === '12-hour') clockOptions.hour12 = true;
    if (clock === '24-hour') clockOptions.hourCycle = 'h23';
    const time = new Intl.DateTimeFormat(locale, clockOptions);
    // Older webOS Intl may ignore hourCycle and use h24 for hour12:false.
    const useManualClock = clock === '24-hour' && time.resolvedOptions().hourCycle !== 'h23';
    const longDate = new Intl.DateTimeFormat(locale, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', ...dateZone });
    const shortDate = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric', ...dateZone });
    const timestamp = new Intl.DateTimeFormat(locale, {
        ...clockOptions, hour: 'numeric', year: 'numeric', month: 'short', day: 'numeric', timeZoneName: 'short',
    });
    const number = new Intl.NumberFormat(locale);
    const decimal = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    const valid = value => (value instanceof Date || typeof value === 'number') &&
        Number.isFinite(new Date(value).getTime());
    const displayDigits = value => numbering === 'arab'
        ? String(value).replace(/[0-9]/g, digit => '٠١٢٣٤٥٦٧٨٩'[digit])
        : String(value).replace(/[٠-٩]/g, digit => '٠١٢٣٤٥٦٧٨٩'.indexOf(digit));
    const two = value => String(value).padStart(2, '0');

    function timeOfDay(value) {
        if (!valid(value)) return '';
        if (!useManualClock) return time.format(value);
        if (timeZone && time.formatToParts) {
            const parts = time.formatToParts(value);
            return parts.map(part => part.type === 'hour' && ['24', '٢٤'].includes(part.value) ?
                displayDigits('00') : part.value).join('');
        }
        const local = new Date(value);
        return displayDigits(two(local.getHours()) + ':' + two(local.getMinutes()));
    }

    return Object.freeze({
        clock: timeOfDay,
        timestamp(value) {
            if (!valid(value)) return '';
            if (!useManualClock) return timestamp.format(value);
            const zone = timestamp.formatToParts?.(value).find(part => part.type === 'timeZoneName')?.value;
            return shortDate.format(value) + ' · ' + timeOfDay(value) + (zone ? ' ' + zone : '');
        },
        date: (value, long = false) => valid(value) ? (long ? longDate : shortDate).format(value) : '',
        number: value => number.format(value),
        decimal: value => decimal.format(value),
        digits: displayDigits,
        elapsed(seconds) {
            const total = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
            const hours = Math.floor(total / 3600);
            const minutes = Math.floor(total / 60) % 60;
            const remainder = two(total % 60);
            return displayDigits(hours ? hours + ':' + two(minutes) + ':' + remainder : minutes + ':' + remainder);
        },
    });
}

let cachedKey;
let cachedFormatters;
export function formatters(language = documentLanguage(), timeZone) {
    const root = globalThis.document?.documentElement;
    const options = localeOptions({
        'locale.language': language,
        'locale.clock': root?.getAttribute?.('data-locale-clock'),
        'locale.digits': root?.getAttribute?.('data-locale-digits'),
    });
    const key = [options.language, options.clock, options.digits, timeZone].join('/');
    if (cachedKey !== key) {
        cachedFormatters = createFormatters({ ...options, timeZone });
        cachedKey = key;
    }
    return cachedFormatters;
}
