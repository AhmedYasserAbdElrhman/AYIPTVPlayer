import { scanEpisodes } from '../tasks/EpisodeCheckTask.js';
import { accountScope } from './AccountScope.js';
import { familyTarget } from './FamilyTargets.js';
import SeriesService from '../api/SeriesService.js';
import XtreamAuth from '../api/XtreamAuth.js';
import EpisodeNotificationsService from './EpisodeNotificationsService.js';
import WatchHistoryService from './WatchHistoryService.js';
import { captureViewingWrite, viewingPrivacy } from './ViewingPrivacy.js';

const observers = new Set();

export function onEpisodeCheck(listener) {
    observers.add(listener);
    return () => observers.delete(listener);
}

function notifyObservers(access) {
    for (const listener of observers) {
        try { listener(access); }
        catch { console.warn('[EpisodeChecks] Failed to refresh episode view'); }
    }
}

function checkGuard(scheduled, signal) {
    const check = EpisodeNotificationsService.captureCheck();
    const accountCurrent = XtreamAuth.captureSessionGuard();
    const historyCurrent = captureViewingWrite('history');
    const progressCurrent = captureViewingWrite('progress');
    const policy = viewingPrivacy();
    return () => {
        if (!scheduled() || signal?.aborted || !accountCurrent() || !check.current() ||
            !historyCurrent() || !progressCurrent()) return false;
        const now = viewingPrivacy();
        return now.history === policy.history && now.progress === policy.progress;
    };
}

function allowedSeries(access) {
    const family = accountScope()?.family;
    return id => {
        const item = access.get(id);
        return !!item && (!family?.status().enabled || !family.isLocked(familyTarget(family, 'series', item)));
    };
}

// Verify source membership before requesting details and again after the workers finish.
export async function checkFollowedSeries({
    current: scheduled = () => !globalThis.document?.hidden, signal, clock = Date.now, startup = false,
} = {}) {
    if (!EpisodeNotificationsService.isEnabled() || !XtreamAuth.isAuthenticated()) return 'unavailable';
    const current = checkGuard(scheduled, signal);
    const followed = EpisodeNotificationsService.getSubscriptions();
    if (!followed.length) return 'empty';
    const seriesIds = followed.map(sub => sub.seriesId);
    let initial;
    try {
        initial = await SeriesService.getEpisodeAccess({ current, signal, seriesIds, sharePending: startup });
    } catch {
        return current() ? 'failed' : 'cancelled';
    }
    if (!current()) return 'cancelled';
    const allowed = allowedSeries(initial);
    const subscriptions = followed.filter(sub => allowed(sub.seriesId));
    if (!subscriptions.length) {
        notifyObservers(initial);
        return 'empty';
    }

    const { results, failedIds } = await scanEpisodes({
        subscriptions, allowed, current, signal,
        watchedEpisodeId: id => WatchHistoryService.getWatchedEpisodeId(id),
    });
    if (!current()) return 'cancelled';
    if (failedIds.size === subscriptions.length) return 'failed';

    let access;
    try {
        access = await SeriesService.getEpisodeAccess({ current, signal, seriesIds });
    } catch {
        return current() ? 'failed' : 'cancelled';
    }
    if (!current()) return 'cancelled';
    const admitted = allowedSeries(access);
    const remaining = subscriptions.filter(sub => admitted(sub.seriesId));
    if (!remaining.length) {
        notifyObservers(access);
        return 'empty';
    }
    const failures = remaining.filter(sub => failedIds.has(sub.seriesId)).length;
    if (failures === remaining.length) return 'failed';
    const successTime = failures || remaining.length !== subscriptions.length ? undefined : clock();
    const saved = EpisodeNotificationsService.getNewEpisodes().filter(result => failedIds.has(result.seriesId));
    const eligible = [...results, ...saved].filter(result => admitted(result.seriesId));
    if (!EpisodeNotificationsService.setCheckResults(eligible, current, successTime)) return 'failed';
    if (current()) notifyObservers(access);
    return successTime === undefined ? 'partial' : 'complete';
}
