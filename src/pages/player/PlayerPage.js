import Settings from '../../config/settings.js';
import { accountScope, captureAccountGuard } from '../../services/AccountScope.js';
import { capturePlaybackReference } from '../../services/PlaybackReference.js';
import VideoPlayer from '../../components/VideoPlayer/VideoPlayer.js';
import SeriesService from '../../api/SeriesService.js';
import WatchHistoryService from '../../services/WatchHistoryService.js';
import WatchHistoryEntry from '../../models/WatchHistoryEntry.js';
import PlaybackProgressService from '../../services/PlaybackProgressService.js';
import ResumeAlert from '../../components/ResumeAlert/ResumeAlert.js';

/**
 * PlayerPage — standalone fullscreen player page.
 *
 * Instead of embedding VideoPlayer inside each content page,
 * the app navigates HERE for fullscreen playback. The History API
 * handles back-navigation naturally — pressing Back returns to
 * the previous page without any manual keydown toggling.
 *
 * Usage (from main.js):
 *   const page = new PlayerPage();
 *   await page.mount(container, {
 *       url:      'http://...',
 *       title:    'Movie Name',
 *       subtitle: '2024 • Action',
 *       // For series:
 *       episodes:   [...],
 *       episodeIdx: 0,
 *       season:     '1',
 *       // Metadata for history tracking:
 *       contentId:   '123',
 *       contentType: 'movie',
 *       thumbnail:   'http://...',
 *   });
 */

// Extensions natively supported by HTML5 <video> / HLS.js
const SUPPORTED_EXT = new Set(['mp4', 'm3u8', 'ts', 'mkv', 'webm']);
const PROGRESS_INTERVAL = 10_000; // save progress every 10s

class PlayerPage {
    static PAGE_ID = 'player';

    constructor() {
        this._container = null;
        this._accountCurrent = captureAccountGuard();
        this._resumeAlert = new ResumeAlert();
        this._player = new VideoPlayer({
            onRemoteAction: action => this._resumeAlert.handleAction(action),
        });
        this._isDestroyed = false;
        this._resumeLive = false;
        this._pendingPrompt = null;
        this._rootEl = null;
        this._backHandler = () => this._goBack();
        this._channelUpHandler = () => this._prevEpisode();
        this._channelDownHandler = () => this._nextEpisode();

        // Episode navigation state
        this._episodes = null;
        this._episodeIdx = 0;
        this._season = null;
        this._seriesName = '';
        this._seriesId = '';
        this._seriesThumbnail = '';

        // Watch history / progress tracking
        this._historyEntry = null;
        this._progressKey = null;     // episode:{...} per-episode, or same as historyEntryId
        this._progressInterval = null;
    }

    // ─── Lifecycle ──────────────────────────────────────────

    /**
     * Mount the player page and begin playback.
     * @param {HTMLElement} container
     * @param {Object} streamInfo
     */
    async mount(container, streamInfo) {
        this._container = container;
        this._container.innerHTML = '<div class="player-page" id="player-page"></div>';

        const root = this._container.querySelector('#player-page');
        await this._player.mount(root, () => !this._isDestroyed && this._accountCurrent());
        if (this._isDestroyed || !this._accountCurrent()) {
            this._player.destroy();
            return;
        }
        this._rootEl = root;

        // Store episode list for next/prev navigation
        if (streamInfo?.contentType === 'episode' || streamInfo?.episodes?.length) {
            this._episodes = streamInfo.episodes || null;
            this._episodeIdx = streamInfo.episodeIdx || 0;
            this._season = streamInfo.season || '';
            this._seriesName = streamInfo.title || 'Series';
            this._seriesId = streamInfo.seriesId || '';
            this._seriesThumbnail = streamInfo.thumbnail || '';
        }

        // Record in watch history
        this._recordHistory(streamInfo);
        if (!streamInfo?.startPaused) this._showResumeAlertIfNeeded();

        if (streamInfo) {
            this._resumeLive = streamInfo.contentType === 'live' && document.hidden;
            this._player.load({
                url: streamInfo.url,
                title: streamInfo.title || '',
                subtitle: streamInfo.subtitle || '',
                mode: 'fullscreen',
                live: streamInfo.contentType === 'live',
                episodes: !!streamInfo?.episodes?.length,
                startPaused: streamInfo.startPaused,
                startTime: streamInfo.startTime,
            });
        }

        if (streamInfo?.contentType === 'episode' && !this._episodes) {
            this._restoreEpisodeControls(streamInfo.contentId);
        }

        // Listen for VideoPlayer events
        root.addEventListener('player:back', this._backHandler);
        root.addEventListener('player:channel-up', this._channelUpHandler);
        root.addEventListener('player:channel-down', this._channelDownHandler);

        this._startProgressTracking();
    }

    destroy() {
        this._isDestroyed = true;
        this._resumeAlert.dismiss();
        this._stopProgressTracking();

        if (this._rootEl) {
            this._rootEl.removeEventListener('player:back', this._backHandler);
            this._rootEl.removeEventListener('player:channel-up', this._channelUpHandler);
            this._rootEl.removeEventListener('player:channel-down', this._channelDownHandler);
            this._rootEl = null;
        }
        this._player.destroy();
        if (this._container) this._container.innerHTML = '';
        this._container = null;
        this._episodes = null;
    }

    onHistoryBack() {
        return this._resumeAlert.dismiss();
    }

    onBackground() {
        if (this._isDestroyed) return;
        if (this._pendingPrompt) {
            this._rootEl.removeEventListener('canplay', this._pendingPrompt, { capture: true });
            this._pendingPrompt = null;
        }
        this._resumeAlert.dismiss();
        if (this._player.pause() && this._progressKey?.startsWith('live:')) this._resumeLive = true;
        this._saveCurrentProgress(true);
    }

    onForeground() {
        if (this._isDestroyed) return;
        if (this._resumeLive) {
            this._resumeLive = false;
            this._player.resume();
        } else if (this._historyEntry && this._historyEntry.contentType !== 'live') {
            this._player.showControls();
        }
    }

    isAccountCurrent() { return !this._isDestroyed && this._accountCurrent(); }

    getRecoveryState() {
        const entry = this._historyEntry;
        if (!this._accountCurrent() || !entry || !this._player.isActive()) return null;
        return {
            historyId: entry.id,
            progressKey: this._progressKey,
            ...(this._recoveryReference && { reference: this._recoveryReference }),
            currentTime: entry.contentType === 'live' ? 0 : this._player.getRecoveryTime(),
            ...(entry.contentType === 'episode' && {
                episode: {
                    contentId: entry.contentId, season: entry.season, episodeIdx: entry.episodeIdx,
                    ext: entry.url.match(/\.([a-z0-9]+)$/i)?.[1],
                },
            }),
        };
    }

    // ─── Watch History ────────────────────────────────────────

    _recordHistory(streamInfo) {
        if (!this._accountCurrent() || !streamInfo?.contentId) return;

        const entry = WatchHistoryEntry.fromPlayRequest(streamInfo);
        const scope = accountScope();
        this._recoveryReference = scope && capturePlaybackReference(entry, scope.capture(), Settings);
        WatchHistoryService.add(entry, this._accountCurrent);
        this._historyEntry = entry;
        this._progressKey = entry.getProgressKey();
    }

    // ─── Resume Alert ─────────────────────────────────────────

    _showResumeAlertIfNeeded() {
        const key = this._progressKey;
        if (!key || key.startsWith('live:')) return;
        const progress = PlaybackProgressService.get(key);
        if (!progress || progress.currentTime < 10) return;

        // canplay does not bubble. Capture it once, even if startup takes several retries.
        this._pendingPrompt = async () => {
            this._pendingPrompt = null;
            if (this._isDestroyed || !this._accountCurrent() || key !== this._progressKey || document.hidden) return;
            const resume = await this._resumeAlert.show(this._rootEl, progress.currentTime);
            if (this._isDestroyed || !this._accountCurrent() || key !== this._progressKey) return;
            if (resume) this._player.seekTo(progress.currentTime);
            this._player.showControls();
        };
        this._rootEl.addEventListener('canplay', this._pendingPrompt, { capture: true, once: true });
    }

    // ─── Progress Tracking ────────────────────────────────────

    _startProgressTracking() {
        if (!this._accountCurrent() || !this._progressKey) return;
        if (this._progressKey.startsWith('live:')) return;

        this._progressInterval = setInterval(() => {
            this._saveCurrentProgress();
        }, PROGRESS_INTERVAL);
    }

    _stopProgressTracking() {
        if (this._progressInterval) {
            clearInterval(this._progressInterval);
            this._progressInterval = null;
        }
        // Final save on exit
        this._saveCurrentProgress(true);
    }

    _saveCurrentProgress(immediate = false) {
        if (!this._accountCurrent() || !this._progressKey) return;
        if (this._progressKey.startsWith('live:')) return;

        const currentTime = this._player.getCurrentTime();
        const duration = this._player.getDuration();
        if (!duration || !isFinite(duration) || currentTime <= 0) return;

        if (immediate) {
            PlaybackProgressService.saveImmediate(this._progressKey, currentTime, duration);
        } else {
            PlaybackProgressService.save(this._progressKey, currentTime, duration);
        }
    }

    // ─── Episode Navigation ───────────────────────────────────

    async _restoreEpisodeControls(contentId) {
        try {
            const info = await SeriesService.getInfo(this._seriesId);
            if (this._isDestroyed || !this._accountCurrent()) return;
            const episodes = info?.episodes?.[this._season];
            const index = episodes?.findIndex(ep => String(ep.id) === String(contentId)) ?? -1;
            if (index < 0) return;
            this._episodes = episodes;
            this._episodeIdx = index;
            this._player.setEpisodeNavigation(true);
        } catch {
            // The current episode can play even when the season is unavailable.
        }
    }

    _prevEpisode() {
        if (!this._episodes || this._episodeIdx <= 0) return;
        this._stopProgressTracking();
        this._episodeIdx--;
        this._loadEpisode(this._episodes[this._episodeIdx]);
    }

    _nextEpisode() {
        if (!this._episodes || this._episodeIdx >= this._episodes.length - 1) return;
        this._stopProgressTracking();
        this._episodeIdx++;
        this._loadEpisode(this._episodes[this._episodeIdx]);
    }

    _loadEpisode(episode) {
        if (!this.isAccountCurrent()) return;
        const rawExt = episode.container_extension || 'mp4';
        const ext = SUPPORTED_EXT.has(rawExt) ? rawExt : 'mp4';
        const url = SeriesService.getEpisodeUrl(episode.id, ext);
        const epTitle = episode.title || episode.name || 'Episode ' + (episode.episode_num || '');

        this._player.load({
            url,
            title: this._seriesName,
            subtitle: 'S' + this._season + ' · ' + epTitle,
            mode: 'fullscreen',
            episodes: true,
        });

        // Update history for the new episode
        this._recordHistory({
            url,
            title: this._seriesName,
            subtitle: 'S' + this._season + ' · ' + epTitle,
            contentId: String(episode.id),
            contentType: 'episode',
            seriesId: this._seriesId,
            seriesName: this._seriesName,
            season: this._season,
            episodeIdx: this._episodeIdx,
            thumbnail: this._seriesThumbnail,
        });

        this._startProgressTracking();
    }

    // ─── Navigation ─────────────────────────────────────────

    _goBack() {
        window.history.back();
    }
}

export default PlayerPage;
