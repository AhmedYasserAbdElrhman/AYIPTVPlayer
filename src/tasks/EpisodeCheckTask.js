import { isMediaExtension, isMediaId } from '../services/PlaybackReference.js';
import client from '../api/XtreamClient.js';
import { Endpoint } from '../api/router.js';

const CHECK_CONCURRENCY = 3;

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

export async function scanEpisodes({ subscriptions, allowed, current, signal, watchedEpisodeId }) {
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
                const watchedId = watchedEpisodeId(sub.seriesId);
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

    return { results, failedIds };
}
