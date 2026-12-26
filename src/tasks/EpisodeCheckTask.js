import { accountScope } from '../services/AccountScope.js';
import { familyTarget } from '../services/FamilyTargets.js';
import { isMediaExtension, isMediaId } from '../services/PlaybackReference.js';
import client from '../api/XtreamClient.js';
import SeriesService from '../api/SeriesService.js';
import { Endpoint } from '../api/router.js';
import XtreamAuth from '../api/XtreamAuth.js';
import EpisodeNotificationsService from '../services/EpisodeNotificationsService.js';
import WatchHistoryService from '../services/WatchHistoryService.js';
import { captureViewingWrite, viewingPrivacy } from '../services/ViewingPrivacy.js';
import PlaybackProgressService from '../services/PlaybackProgressService.js';

const CHECK_CONCURRENCY = 3;

/**
 * Returns the ID of the furthest-watched episode for a series.
 * History first; progress fallback for trimmed history.
 */
function _watchedEpisodeId(seriesId) {
    const policy = viewingPrivacy();
    const history = policy.history && WatchHistoryService.getById('series:' + seriesId);
    if (history?.contentId) return String(history.contentId);

    const latest = policy.progress && PlaybackProgressService.getLatestByPrefix('episode:' + seriesId + ':');
    if (latest?.key) {
        const contentId = latest.key.split(':')[3];
        if (contentId) return String(contentId);
    }
    return null;
}

function _flattenEpisodes(episodes) {
    const list = [];
    for (const seasonKey of Object.keys(episodes || {})) {
        const epList = episodes[seasonKey];
        if (!isMediaId(seasonKey) || !Array.isArray(epList)) throw new Error('Invalid episode listing');
        for (const ep of epList) {
            const extension = ep?.container_extension ?? 'mp4';
            if (!isMediaId(ep?.id) || !isMediaExtension(extension)) throw new Error('Invalid episode');
            list.push({
                id: String(ep.id),
                season: seasonKey,
                episodeNum: Number(ep.episode_num || ep.sort || 0),
                title: ep.title || ep.name || '',
                containerExtension: extension,
            });
        }
    }
    list.sort((a, b) => {
        const seasonDiff = Number(a.season) - Number(b.season);
        return seasonDiff !== 0 ? seasonDiff : a.episodeNum - b.episodeNum;
    });
    return list;
}

function _findNextNew(subscription, flatEpisodes, rawEpisodes, watchedId) {
    const baseline = new Set(subscription.baselineEpisodeIds);
    // Only episodes strictly after the current watched position count as new —
    // IDs are stable, indices shift when the provider inserts episodes.
    let watchedPos = -1;
    if (watchedId) {
        watchedPos = flatEpisodes.findIndex(ep => ep.id === watchedId);
    }
    const newEp = flatEpisodes.find((ep, i) => i > watchedPos && !baseline.has(ep.id));
    if (!newEp) return null;
    const rawList = rawEpisodes?.[newEp.season] || [];
    const episodeIdx = rawList.findIndex(ep => String(ep.id) === newEp.id);
    return {
        seriesId: subscription.seriesId,
        seriesName: subscription.seriesName,
        thumbnail: subscription.thumbnail,
        season: newEp.season,
        episodeNum: newEp.episodeNum,
        episodeIdx,
        episodeId: newEp.id,
        episodeTitle: newEp.title,
        containerExtension: newEp.containerExtension,
    };
}

class EpisodeCheckTask {
    static async run({ current: scheduled = () => !globalThis.document?.hidden, signal, clock = Date.now } = {}) {
        if (!EpisodeNotificationsService.isEnabled() || !XtreamAuth.isAuthenticated()) return 'unavailable';
        const check = EpisodeNotificationsService.captureCheck();
        const accountCurrent = XtreamAuth.captureSessionGuard();
        const historyCurrent = captureViewingWrite('history');
        const progressCurrent = captureViewingWrite('progress');
        const policy = viewingPrivacy();
        const current = () => {
            if (!scheduled() || signal?.aborted || !accountCurrent() || !check.current() ||
                !historyCurrent() || !progressCurrent()) return false;
            const now = viewingPrivacy();
            return now.history === policy.history && now.progress === policy.progress;
        };
        const followed = EpisodeNotificationsService.getSubscriptions();
        if (!followed.length) return 'empty';
        let access;
        try { access = await SeriesService.getEpisodeAccess({ current, signal, seriesIds: followed.map(sub => sub.seriesId) }); }
        catch { return current() ? 'failed' : 'cancelled'; }
        if (!current()) return 'cancelled';
        const family = accountScope()?.family;
        const allowed = id => {
            const item = access.get(id);
            return !!item && (!family?.status().enabled || !family.isLocked(familyTarget(family, 'series', item)));
        };
        const subscriptions = followed.filter(sub => allowed(sub.seriesId));
        if (!subscriptions.length) return 'empty';

        const previous = EpisodeNotificationsService.getNewEpisodes();
        const results = [];
        const failedIds = new Set();
        let nextIdx = 0;

        const worker = async () => {
            while (current() && nextIdx < subscriptions.length) {
                const sub = subscriptions[nextIdx++];
                if (!allowed(sub.seriesId)) continue;
                try {
                    const info = await client.execute(Endpoint.seriesInfo(sub.seriesId), {
                        requestId: `epcheck_${sub.seriesId}`, current, signal,
                    });
                    if (!current()) return;
                    if (!info?.episodes || typeof info.episodes !== 'object' || Array.isArray(info.episodes)) {
                        throw new Error('Invalid series response');
                    }
                    const flat = _flattenEpisodes(info.episodes);
                    const watchedId = _watchedEpisodeId(sub.seriesId);
                    const result = _findNextNew(sub, flat, info?.episodes, watchedId);
                    if (result) results.push(result);
                } catch (_) { failedIds.add(sub.seriesId); }
            }
        };

        const workers = [];
        const count = Math.min(CHECK_CONCURRENCY, subscriptions.length);
        for (let i = 0; i < count; i++) workers.push(worker());
        await Promise.all(workers);

        results.sort((a, b) => {
            const seasonDiff = Number(a.season) - Number(b.season);
            if (seasonDiff !== 0) return seasonDiff;
            const idxDiff = a.episodeIdx - b.episodeIdx;
            if (idxDiff !== 0) return idxDiff;
            return String(a.seriesName).localeCompare(String(b.seriesName));
        });

        for (const id of failedIds) {
            const prev = previous.find(r => r.seriesId === id);
            if (prev) results.push(prev);
        }

        if (!current()) return 'cancelled';
        if (failedIds.size === subscriptions.length) return 'failed';
        try { access = await SeriesService.getEpisodeAccess({ current, signal, seriesIds: subscriptions.map(sub => sub.seriesId) }); }
        catch { return current() ? 'failed' : 'cancelled'; }
        if (!current()) return 'cancelled';
        const admitted = subscriptions.filter(sub => allowed(sub.seriesId));
        if (!admitted.length) return 'empty';
        const failures = admitted.filter(sub => failedIds.has(sub.seriesId)).length;
        if (failures === admitted.length) return 'failed';
        const successTime = failures || admitted.length !== subscriptions.length ? undefined : clock();
        const allowedResults = results.filter(result => allowed(result.seriesId));
        if (!EpisodeNotificationsService.setCheckResults(allowedResults, current, successTime, access)) return 'failed';
        return successTime === undefined ? 'partial' : 'complete';
    }
}

export default EpisodeCheckTask;
