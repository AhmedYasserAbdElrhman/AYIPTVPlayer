import LiveService from '../api/LiveService.js';

export function createXtreamSource(live = LiveService) {
    return Object.freeze({
        kind: 'xtream',
        capabilities: Object.freeze({ live: true, movies: true, series: true, guide: true, catchup: true }),
        live,
    });
}
