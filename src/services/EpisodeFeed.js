import SeriesService from '../api/SeriesService.js';
import { captureAccountGuard } from './AccountScope.js';
import EpisodeNotificationsService from './EpisodeNotificationsService.js';
import { familyTarget } from './FamilyTargets.js';
import { onEpisodeCheck } from './EpisodeChecks.js';
import { viewingPrivacy } from './ViewingPrivacy.js';
import WatchHistoryService from './WatchHistoryService.js';

export function canShowEpisodes() {
    return !globalThis.document?.hidden && !viewingPrivacy().hideRecent && EpisodeNotificationsService.isEnabled();
}

function visibleEpisodes(access, family) {
    if (!canShowEpisodes()) return [];
    const policy = viewingPrivacy();
    const cards = [];
    for (const result of EpisodeNotificationsService.getNewEpisodes()) {
        const series = access.get(String(result.seriesId));
        if (!series || WatchHistoryService.getWatchedEpisodeId(result.seriesId, policy) === String(result.episodeId)) continue;
        if (family?.isLocked(familyTarget(family, 'series', series))) {
            cards.push({ seriesId: result.seriesId, familyProtected: true });
        } else {
            cards.push({ ...result, seriesName: series.name || '', thumbnail: series.cover || '' });
        }
    }
    return cards;
}

// Persisted notifications carry no proof that the provider still allows the series.
export async function readEpisodes({ current, signal, family, sharePending, verified }) {
    if (!current() || !canShowEpisodes()) return [];
    const seriesIds = EpisodeNotificationsService.getNewEpisodes().map(result => result.seriesId);
    if (!seriesIds.length) return [];
    const access = await SeriesService.getEpisodeAccess({ current, signal, seriesIds, sharePending });
    if (!current()) return [];
    verified?.(access);
    return visibleEpisodes(access, family);
}

export function observeEpisodes({ family, refresh, update }) {
    const current = captureAccountGuard();
    const unsubscribe = EpisodeNotificationsService.onSubscriptionChange(refresh);
    const stopChecks = onEpisodeCheck(access => {
        if (current()) update(visibleEpisodes(access, family), access);
    });
    return () => {
        unsubscribe();
        stopChecks();
    };
}
