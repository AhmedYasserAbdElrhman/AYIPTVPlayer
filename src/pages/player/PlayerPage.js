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
        this._resumeAlert = new ResumeAlert();
        this._player = new VideoPlayer({
            onRemoteAction: action => this._resumeAlert.handleAction(action),
        });
        this._isDestroyed = false;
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
        this._historyEntryId = null;  // series:{id} or movie:{id}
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
        await this._player.mount(root);
        this._rootEl = root;

        // Store episode list for next/prev navigation
        if (streamInfo?.episodes?.length) {
            this._episodes = streamInfo.episodes;
            this._episodeIdx = streamInfo.episodeIdx || 0;
            this._season = streamInfo.season || '';
            this._seriesName = streamInfo.title || 'Series';
            this._seriesId = streamInfo.seriesId || '';
            this._seriesThumbnail = streamInfo.thumbnail || '';
        }

        // Record in watch history
        this._recordHistory(streamInfo);
        this._showResumeAlertIfNeeded();

        if (streamInfo) {
            this._player.load({
                url: streamInfo.url,
                title: streamInfo.title || '',
                subtitle: streamInfo.subtitle || '',
                mode: 'fullscreen',
                live: streamInfo.contentType === 'live',
                episodes: !!streamInfo?.episodes?.length,
            });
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

    // ─── Watch History ────────────────────────────────────────

    _recordHistory(streamInfo) {
        if (!streamInfo?.contentId) return;

        const entry = WatchHistoryEntry.fromPlayRequest(streamInfo);
        WatchHistoryService.add(entry);
        this._historyEntryId = entry.id;
        this._progressKey = entry.getProgressKey();
    }

    // ─── Resume Alert ─────────────────────────────────────────

    _showResumeAlertIfNeeded() {
        const key = this._progressKey;
        if (!key || key.startsWith('live:')) return;
        const progress = PlaybackProgressService.get(key);
        if (!progress || progress.currentTime < 10) return;

        // canplay does not bubble. Capture it once, even if startup takes several retries.
        this._rootEl.addEventListener('canplay', async () => {
            if (this._isDestroyed || key !== this._progressKey) return;
            const resume = await this._resumeAlert.show(this._rootEl, progress.currentTime);
            if (this._isDestroyed || key !== this._progressKey) return;
            if (resume) this._player.seekTo(progress.currentTime);
            this._player.showControls();
        }, { capture: true, once: true });
    }

    // ─── Progress Tracking ────────────────────────────────────

    _startProgressTracking() {
        if (!this._progressKey) return;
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
        if (!this._progressKey) return;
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
