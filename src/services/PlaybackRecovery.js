import { PAGES } from '../config/AppConstants.js';
import LiveService from '../api/LiveService.js';
import SeriesService from '../api/SeriesService.js';
import VodService from '../api/VodService.js';
import WatchHistoryService from './WatchHistoryService.js';

// Only used when webOS discards the hidden page. A normal return clears it.
const KEY = 'iptv_suspended_playback';
const MAX_AGE = 30 * 60 * 1000;

export function clearPlayback() {
    try { localStorage.removeItem(KEY); } catch { /* Storage may be unavailable. */ }
}

export function savePlayback(page, { fromDetails, listPage, listState } = {}) {
    clearPlayback();
    const state = { savedAt: Date.now() };
    if (page?.constructor.PAGE_ID === PAGES.LIVETV) {
        state.liveState = page.getState();
        if (!state.liveState.playingId) return;
        state.historyId = 'live:' + state.liveState.playingId;
    } else if (page?.constructor.PAGE_ID === PAGES.PLAYER) {
        const playback = page.getRecoveryState();
        if (!playback) return;
        state.historyId = playback.historyId;
        state.progressKey = playback.progressKey;
        state.currentTime = playback.currentTime;
        if (playback.episode) {
            // Continue deliberately keeps the furthest episode. Bind a replay to
            // that exact history entry without moving Continue back or storing a URL.
            const history = WatchHistoryService.getById(playback.historyId);
            if (history && history.getProgressKey() !== playback.progressKey) {
                state.replay = { ...playback.episode, historyKey: history.getProgressKey() };
            }
        }
        state.fromDetails = fromDetails;
        if (fromDetails && (listPage === PAGES.MOVIES || listPage === PAGES.SERIES)) {
            state.listPage = listPage;
            state.listState = listState;
        }
    } else return;

    // Never copy stream URLs, credentials, posters or complete media objects.
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* Playback is already paused. */ }
}

export function takePlayback() {
    try {
        const value = localStorage.getItem(KEY);
        if (!value) return null;
        // A read-only store must not restore the same record on every launch.
        localStorage.removeItem(KEY);
        const state = JSON.parse(value);
        const age = Date.now() - state.savedAt;
        if (!Number.isFinite(age) || age < 0 || age >= MAX_AGE) return null;

        const entry = WatchHistoryService.getById(state.historyId);
        if (!entry?.url) return null;
        const ext = entry.url.match(/\.([a-z0-9]+)$/i)?.[1];
        if (!ext) return null;
        const episode = entry.contentType === 'episode';
        const live = entry.contentType === 'live';
        const url = live ? LiveService.getStreamUrl(entry.contentId, ext)
            : episode ? SeriesService.getEpisodeUrl(entry.contentId, ext)
                : VodService.getStreamUrl(entry.contentId, ext);
        // The stored entry must belong to the current account and the exact episode.
        if (url !== entry.url) return null;
        if (state.liveState) {
            if (!live || String(state.liveState.playingId) !== String(entry.contentId)) return null;
            return { liveState: state.liveState };
        }
        if (!Number.isFinite(state.currentTime) || state.currentTime < 0) return null;

        const streamInfo = {
            url, title: entry.name, subtitle: entry.meta, thumbnail: entry.thumbnail,
            contentId: entry.contentId, contentType: entry.contentType,
            seriesId: entry.seriesId, seriesName: entry.seriesName,
            season: entry.season, episodeIdx: entry.episodeIdx,
            startPaused: !live, startTime: state.currentTime,
        };
        if (state.replay) {
            const { contentId, season, episodeIdx, ext, historyKey } = state.replay;
            if (!episode || historyKey !== entry.getProgressKey()) return null;
            if (!/^\d+$/.test(contentId) || !/^\d+$/.test(season) || !/^[a-z0-9]+$/i.test(ext || '')) return null;
            if (!Number.isInteger(episodeIdx) || episodeIdx < 0) return null;
            if (state.progressKey !== `episode:${entry.seriesId}:${season}:${contentId}`) return null;
            Object.assign(streamInfo, {
                contentId, season, episodeIdx, url: SeriesService.getEpisodeUrl(contentId, ext),
                subtitle: 'S' + season + ' · Episode ' + (episodeIdx + 1),
            });
        } else if (entry.getProgressKey() !== state.progressKey) return null;
        if (!state.fromDetails || live) return { streamInfo };
        const itemInfo = episode ? {
            type: 'series',
            item: { series_id: entry.seriesId, name: entry.seriesName || entry.name, cover: entry.thumbnail },
            detailsFocus: { season: String(streamInfo.season), episodeId: String(streamInfo.contentId), scrollTop: 0 },
        } : {
            type: 'movie',
            item: { stream_id: entry.contentId, name: entry.name, cover: entry.thumbnail, container_extension: ext },
        };
        const expectedPage = episode ? PAGES.SERIES : PAGES.MOVIES;
        if (state.listPage !== expectedPage) return { streamInfo, itemInfo };
        const focusedId = String(episode ? entry.seriesId : entry.contentId);
        const listState = state.listState && { ...state.listState, focusedId };
        return { streamInfo, itemInfo, listPage: expectedPage, listState };
    } catch {
        // Missing or damaged storage must never block an authenticated launch.
        return null;
    }
}
