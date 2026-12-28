import { familySavedTarget } from './FamilyTargets.js';
import { viewingPrivacy } from './ViewingPrivacy.js';
import { validSleepCheckpoint } from './SleepTimer.js';
import Settings from '../config/settings.js';
import { accountScope } from './AccountScope.js';
import { isMediaId, matchesPlaybackReference, resolvePlaybackReference } from './PlaybackReference.js';
import { PAGES } from '../config/AppConstants.js';
import LiveService from '../api/LiveService.js';
import SeriesService from '../api/SeriesService.js';
import VodService from '../api/VodService.js';
import WatchHistoryService from './WatchHistoryService.js';

// Only used when webOS discards the hidden page. A normal return clears it.
const KEY = 'iptv_suspended_playback';
const MAX_AGE = 30 * 60 * 1000;
const armedMarkers = new WeakMap();

function access() {
    const scope = accountScope();
    const session = scope?.capture();
    if (scope && !session) return null;
    return {
        session,
        storage: scope ? scope.storage : localStorage,
        key: session ? KEY + '.' + session.ownerId : KEY,
        current: () => !scope || scope.isCurrent(session),
    };
}

function cleanNavigation(state) {
    if (!state) return undefined;
    const safe = {};
    for (const key of ['catIdx', 'chIdx', 'region', 'catScrollTop', 'chScrollTop', 'sidebarIdx', 'gridRow', 'gridCol', 'scrollTop']) {
        if (Number.isFinite(state[key]) && state[key] >= 0) safe[key] = state[key];
    }
    for (const key of ['activeCat', 'focusedCatId', 'activeCatId', 'playingId', 'focusedId']) {
        const value = state[key];
        if (isMediaId(value) || ['__all__', '__last_watched__', '__recent__', '__favourites__'].includes(value)) safe[key] = value;
    }
    if (state.fullscreen === true) safe.fullscreen = true;
    return safe;
}

export function clearPlayback() {
    try {
        const slot = access();
        if (slot?.current()) {
            slot.storage.removeItem(slot.key);
            armedMarkers.delete(slot.session);
        }
    } catch { /* Storage may be unavailable. */ }
}

/** A late sleep event may remove only the marker written by its current producer. */
export function discardSleepRecovery(page) {
    if (!accountScope() || page.isAccountCurrent() !== true) return;
    try {
        const slot = access();
        const marker = armedMarkers.get(slot?.session);
        if (marker?.page !== page || slot.storage.getItem(slot.key) !== marker.value || !slot.current()) return;
        slot.storage.removeItem(slot.key);
        armedMarkers.delete(slot.session);
    } catch { /* Storage may be unavailable. */ }
}

export function savePlayback(page, { fromDetails, listPage, listState } = {}) {
    if (accountScope() && page?.isAccountCurrent?.() !== true) return false;
    if (!viewingPrivacy().history || page?.isRecoveryAllowed?.() === false) return false;
    clearPlayback();
    try { return stagePlayback(page, fromDetails, listPage, listState); }
    catch { return false; }
}

function stagePlayback(page, fromDetails, listPage, listState) {
    const slot = access();
    if (!slot) return false;
    const { session, storage, key, current } = slot;
    const state = { savedAt: Date.now() };
    let actualReference;
    if (page?.constructor.PAGE_ID === PAGES.LIVETV) {
        state.liveState = session ? cleanNavigation(page.getState()) : page.getState();
        if (!state.liveState.playingId) return;
        state.historyId = 'live:' + state.liveState.playingId;
        actualReference = page.getRecoveryReference?.();
    } else if (page?.constructor.PAGE_ID === PAGES.PLAYER) {
        const playback = page.getRecoveryState();
        if (!playback) return;
        actualReference = playback.reference;
        state.historyId = playback.historyId;
        state.progressKey = playback.progressKey;
        state.currentTime = playback.currentTime;
        if (playback.episode) {
            // Continue deliberately keeps the furthest episode. Bind a replay to
            // that exact history entry without moving Continue back or storing a URL.
            const history = WatchHistoryService.getById(playback.historyId);
            if (history && history.getProgressKey() !== playback.progressKey) {
                const { contentId, season, episodeIdx, episodeNumber, ext } = playback.episode;
                state.replay = { contentId, season, episodeIdx, ext, historyKey: history.getProgressKey() };
                if (Number.isSafeInteger(episodeNumber) && episodeNumber > 0) state.replay.episodeNumber = episodeNumber;
                if (session) {
                    state.replay.reference = playback.reference;
                    if (!resolvePlaybackReference(playback.reference, {
                        contentType: 'episode', contentId, season, seriesId: history.seriesId,
                    }, session, Settings)) return false;
                }
            }
        }
        state.fromDetails = fromDetails;
        if (fromDetails && (listPage === PAGES.MOVIES || listPage === PAGES.SERIES)) {
            state.listPage = listPage;
            state.listState = session ? cleanNavigation(listState) : listState;
        }
    } else return;

    if (session) {
        const sleep = page.getSleepCheckpoint?.();
        if (sleep) {
            if (!validSleepCheckpoint(sleep, state.savedAt, !!state.liveState)) return false;
            state.sleep = { value: sleep.value, deadline: sleep.deadline };
        }
        const entry = WatchHistoryService.getById(state.historyId);
        if (!entry) return false;
        const family = accountScope()?.family;
        if (family?.status().enabled && !familyRecoveryAllowed(family, entry, page.getFamilyRecoveryTarget?.())) return false;
        if (entry.contentType === 'live') {
            if (!matchesPlaybackReference(entry.reference, entry, session) ||
                !matchesPlaybackReference(actualReference, entry, session)) return false;
        } else {
            const historyUrl = entry.getPlaybackUrl();
            if (!historyUrl || (!state.replay &&
                resolvePlaybackReference(actualReference, entry, session, Settings) !== historyUrl)) return false;
        }
        state.binding = session;
        state.reference = state.replay ? entry.reference : actualReference;
    }
    if (!current()) return false;
    const value = JSON.stringify(state);
    storage.setItem(key, value);
    if (state.sleep && state.sleep.value !== 'off') armedMarkers.set(session, { page, value });
    return true;
}

function familyRecoveryAllowed(family, entry, verified) {
    const saved = familySavedTarget(family, entry);
    const same = verified?.sourceId === saved.sourceId && verified.type === saved.type && verified.id === saved.id;
    return !family.isLocked(same ? verified : saved);
}

/** Read only opaque intent before the authenticated caller verifies catalogue membership. */
export function familyRecoveryIntent(family) {
    try {
        const slot = access();
        if (!slot?.current() || !viewingPrivacy().history || viewingPrivacy().hideRecent) return null;
        const state = JSON.parse(slot.storage.getItem(slot.key));
        if (!state || !slot.session || Object.keys(slot.session).some(field => slot.session[field] !== state.binding?.[field])) return null;
        const age = Date.now() - state.savedAt;
        if (!Number.isFinite(age) || age < 0 || age >= MAX_AGE) return null;
        const entry = WatchHistoryService.getById(state.historyId);
        if (!entry) return null;
        const target = familySavedTarget(family, entry);
        if (entry.contentType === 'episode') target.episode = {
            seriesId: entry.seriesId,
            contentId: state.replay?.contentId ?? entry.contentId,
            season: state.replay?.season ?? entry.season,
        };
        return target;
    } catch { return null; }
}

export function takePlayback(verifiedFamilyTarget, verifiedEpisode) {
    try {
        const slot = access();
        if (!slot) return null;
        const { session, storage, key, current } = slot;
        const value = storage.getItem(key);
        if (!value) return null;
        // A read-only store must not restore the same record on every launch.
        if (!current()) return null;
        storage.removeItem(key);
        if (storage.getItem(key) != null) return null;
        armedMarkers.delete(session);
        if (!viewingPrivacy().history || viewingPrivacy().hideRecent) return null;
        const state = JSON.parse(value);
        if (session && Object.keys(session).some(field => session[field] !== state.binding?.[field])) return null;
        const age = Date.now() - state.savedAt;
        if (!Number.isFinite(age) || age < 0 || age >= MAX_AGE) return null;

        const entry = WatchHistoryService.getById(state.historyId);
        if (!entry) return null;
        const family = accountScope()?.family;
        if (family?.status().enabled && !familyRecoveryAllowed(family, entry, verifiedFamilyTarget)) return null;
        if (session && state.sleep !== undefined && !validSleepCheckpoint(state.sleep, Date.now(), entry.contentType === 'live')) return null;
        const ext = session ? entry.reference?.extension : entry.url.match(/\.([a-z0-9]+)$/i)?.[1];
        if (!ext) return null;
        const episode = entry.contentType === 'episode';
        const live = entry.contentType === 'live';
        const familyEpisode = episode && family?.status().enabled;
        if (familyEpisode && (!verifiedEpisode ||
            verifiedEpisode.seriesId !== String(entry.seriesId) ||
            String(verifiedEpisode.episode.id) !== String(state.replay?.contentId ?? entry.contentId) ||
            verifiedEpisode.season !== String(state.replay?.season ?? entry.season) ||
            verifiedEpisode.extension !== (state.replay?.ext ?? ext))) return null;
        let url;
        if (session && (live || familyEpisode && state.replay)) {
            if (!matchesPlaybackReference(state.reference, entry, session)) return null;
        } else {
            url = session ? entry.getPlaybackUrl() : live ? LiveService.getStreamUrl(entry.contentId, ext)
                : episode ? SeriesService.getEpisodeUrl(entry.contentId, ext) : VodService.getStreamUrl(entry.contentId, ext);
            if (!url || (session
                ? resolvePlaybackReference(state.reference, entry, session, Settings) !== url
                : url !== entry.url)) return null;
        }
        if (state.liveState) {
            if (!live || String(state.liveState.playingId) !== String(entry.contentId)) return null;
            return session ? { liveState: cleanNavigation(state.liveState), liveReference: state.reference,
                ...(state.sleep && { sleepCheckpoint: state.sleep }) }
                : { liveState: state.liveState };
        }
        if (!Number.isFinite(state.currentTime) || state.currentTime < 0) return null;

        const streamInfo = {
            url, title: entry.name, subtitle: entry.meta, thumbnail: entry.thumbnail,
            contentId: entry.contentId, contentType: entry.contentType,
            seriesId: entry.seriesId, seriesName: entry.seriesName,
            season: entry.season, episodeIdx: entry.episodeIdx, episodeNumber: entry.episodeNumber,
            startPaused: !live, startTime: state.currentTime,
            ...(session && live && { liveReference: state.reference }),
            ...(session && state.sleep && { sleepCheckpoint: state.sleep }),
        };
        if (state.replay) {
            const { contentId, season, episodeIdx, episodeNumber, ext, historyKey } = state.replay;
            if (!episode || historyKey !== entry.getProgressKey()) return null;
            if (!/^\d+$/.test(contentId) || !/^\d+$/.test(season) || !/^[a-z0-9]+$/i.test(ext || '')) return null;
            if (!Number.isInteger(episodeIdx) || episodeIdx < 0) return null;
            if (state.progressKey !== `episode:${entry.seriesId}:${season}:${contentId}`) return null;
            const replayUrl = session ? resolvePlaybackReference(state.replay.reference, {
                contentId, season, seriesId: entry.seriesId, contentType: 'episode',
            }, session, Settings) : SeriesService.getEpisodeUrl(contentId, ext);
            if (!replayUrl || (session && state.replay.reference.extension !== ext)) return null;
            Object.assign(streamInfo, {
                contentId, season, episodeIdx, url: replayUrl,
                subtitle: '',
                episodeNumber: Number.isSafeInteger(episodeNumber) && episodeNumber > 0 ? episodeNumber : undefined,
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
        const listState = state.listState && { ...(session ? cleanNavigation(state.listState) : state.listState), focusedId };
        return { streamInfo, itemInfo, listPage: expectedPage, listState };
    } catch {
        // Missing or damaged storage must never block an authenticated launch.
        return null;
    }
}
