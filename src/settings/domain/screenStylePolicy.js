export const LEGACY_APP_STYLE_ID = 'appearance.appStyle';
export const SCREEN_STYLE_IDS = Object.freeze({
    home: 'appearance.screenStyle.home',
    live: 'appearance.screenStyle.live',
    movies: 'appearance.screenStyle.movies',
    series: 'appearance.screenStyle.series',
    movieDetails: 'appearance.screenStyle.movieDetails',
    seriesDetails: 'appearance.screenStyle.seriesDetails',
});
export const SCREEN_STYLES = Object.freeze(['sidebar', 'cinematic', 'quick-browse']);
export const DEFAULT_SCREEN_STYLE = SCREEN_STYLES[0];
export const INHERIT_SCREEN_STYLE = Symbol('inherit-screen-style');

const screenIds = new Set(Object.values(SCREEN_STYLE_IDS));

export function isScreenStyleId(id) {
    return screenIds.has(id);
}

/** Resolve a concrete target using the choices supported by this screen. */
export function resolveScreenStyle(override, legacy, supports = () => true) {
    for (const value of [override, legacy]) {
        if (SCREEN_STYLES.includes(value) && supports(value)) return value;
    }
    return DEFAULT_SCREEN_STYLE;
}
