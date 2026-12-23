/**
 * VideoPlayer — reusable, TV-optimised video player component.
 *
 * Features:
 *  - Netflix-style controls overlay with slide-up title and gradient
 *  - Mini player (picture-in-picture style) and fullscreen modes
 *  - TV remote controls: OK → play/pause, Back → exit, Left/Right → seek
 *  - Native HLS/video playback
 *  - Loading spinner overlay during buffering
 *  - Overlay auto-hides after 4s of inactivity
 *  - Minimal DOM writes for WebOS performance
 *
 * Usage:
 *   const player = new VideoPlayer();
 *   await player.mount(containerEl);
 *   player.load({ url, title, subtitle, mode: 'mini' | 'fullscreen' });
 *   player.destroy();
 */

import { mapRemoteEvent } from '../../input/RemoteKeyMapper.js';
import { RemoteActions } from '../../input/RemoteActions.js';
import TemplateEngine from '../../utils/templateEngine.js';

// ─── Constants ───────────────────────────────────────────────
const OVERLAY_TIMEOUT = 4000;
const SEEK_STEP = 10;   // seconds
const SEEK_FAST_STEP = 30;   // seconds (long-press style)
const MAX_RETRIES = 5;
const WEBOS_RETRIES = 2;
const RETRY_DELAY = 2000; // ms between retries
const LOADING_DEBOUNCE = 300; // ms before showing spinner
const STARTUP_PROGRESS = 2; // seconds of media time, excluding seeks
// Slow native HLS loads on LG can take more than 13s before metadata.
const CONNECT_TIMEOUT = 25000;
const STARTUP_STALL_TIMEOUT = 12000;

class VideoPlayer {
    constructor({ onRemoteAction } = {}) {
        this._container = null;
        this._els = {};
        this._keyHandler = this._onKeyDown.bind(this);
        this._onRemoteAction = onRemoteAction;
        this._overlayTimer = null;
        this._rafId = null;
        this._isPlaying = false;
        this._paused = false;
        this._isFullscreen = false;
        this._isMounted = false;
        this._isLive = false;
        this._currentInfo = null;

        // Retry state
        this._retryCount = 0;
        this._retryTimer = null;
        this._savedTime = 0; // position to restore after retry
        this._playRequest = null;
        this._startupTimer = null;
        this._lastPosition = 0;
        this._progressStart = 0;
        this._retryOnOK = false;

        // Loading debounce timer
        this._loadingTimer = null;

        // Focus: row 0 = progress bar, row 1 = controls buttons
        this._focusRow = 1;  // default: controls row
        this._focusCol = 1;  // default: play button (middle)

        // Throttle: only update time text once per second
        this._lastTimeSec = -1;

        // Bind event callbacks once to avoid GC churn
        this._onPlay = () => {
            if (!this.isActive() || this._paused || this._retryOnOK) this._els.video.pause();
            else this._syncPlayState(true);
        };
        this._onPause = () => this._syncPlayState(false);
        this._onEnded = () => this._handleEnded();
        this._onError = () => this._handleError();
        this._onLoadedMeta = () => this._onMetadataReady();
        this._onWaiting = () => {
            if (!this.isActive() || this._paused || this._retryOnOK || this._els.video.error || this._retryTimer !== null) return;
            clearTimeout(this._loadingTimer);
            this._loadingTimer = setTimeout(() => this._showLoading(true), LOADING_DEBOUNCE);
        };
        this._onCanPlay = () => this._showLoading(false);
        this._onPlaying = () => {
            if (!this.isActive() || this._paused || this._retryOnOK) {
                this._els.video.pause();
                return;
            }
            if (this._els.video.error) return;
            this._cancelRetry();
            this._showLoading(false);
        };
        this._onTimeUpdate = () => {
            const video = this._els.video;
            if (this._startupTimer === null || video.paused || video.seeking || video.error) return;
            // A live-edge timestamp jump can precede the very first decoded frame.
            if (this._isLive && video.currentTime - this._lastPosition > STARTUP_PROGRESS) {
                this._progressStart = video.currentTime;
            }
            // webOS can report playing and then freeze on the first frame.
            if (video.currentTime - this._progressStart < STARTUP_PROGRESS) {
                if (video.currentTime > this._lastPosition) this._watchStartup(STARTUP_STALL_TIMEOUT);
                return;
            }
            this._cancelStartup();
            this._retryCount = 0;
            this._savedTime = 0;
        };
    }

    // ─── Lifecycle ───────────────────────────────────────────

    async mount(container, current = () => true) {
        if (this._isMounted) return;
        this._container = container;
        this._accountCurrent = current;
        await TemplateEngine.load('components/VideoPlayer/VideoPlayer.html', container, current);
        if (!current()) return;
        this._cacheDom();
        this._bindVideoEvents();
        this._bindControls();
        this._isMounted = true;
    }

    destroy() {
        if (!this._isMounted) return;

        this._removeKeyHandler();
        this._unbindVideoEvents();
        this._stopProgressLoop();
        clearTimeout(this._overlayTimer);
        this._cancelStartup();
        this._cancelRetry();
        clearTimeout(this._loadingTimer);

        if (this._els.video) {
            this._els.video.pause();
            this._els.video.removeAttribute('src');
            this._els.video.load(); // release resources
        }

        if (this._container) this._container.innerHTML = '';
        this._els = {};
        this._container = null;
        this._isMounted = false;
        this._currentInfo = null;
    }

    // ─── Public API ──────────────────────────────────────────

    /**
     * Load and play a stream.
     * @param {{ url: string, title?: string, subtitle?: string, mode?: 'mini'|'fullscreen',
     * live?: boolean, episodes?: boolean, startPaused?: boolean, startTime?: number }} info
     */
    load(info) {
        if (!this._isMounted) return;

        this._currentInfo = info;
        this._retryCount = 0;
        this._paused = !!info.startPaused || document.hidden === true;
        this._savedTime = Number.isFinite(info.startTime) ? info.startTime : 0;
        this._cancelRetry();

        // Reset previous state
        this._els.errorWrap.classList.remove('vplayer__error--active');
        this._isLive = !!info.live;

        // Apply live mode immediately if caller says it's live
        if (this._isLive) {
            this._els.root.classList.add('vplayer--live');
        } else {
            this._els.root.classList.remove('vplayer--live');
        }

        this.setEpisodeNavigation(!!info.episodes);

        // Update overlay text
        this._els.title.textContent = info.title || '';
        this._els.subtitle.textContent = info.subtitle || '';

        // Set mode
        if (info.mode === 'fullscreen') {
            this.enterFullscreen();
        } else {
            this.enterMini();
        }

        // Load source (HLS or native)
        this._loadSource(info.url);
        this._showOverlay();
    }

    /** Returns whether playback was requested, including a pending automatic retry. */
    pause() {
        if (!this.isActive() || this._paused) return false;
        const video = this._els.video;
        const wasActive = !video.ended && (!video.error || this._retryTimer !== null);
        this._paused = true;
        this._cancelStartup();
        this._cancelRetry();
        this._showLoading(false);
        video.pause();
        this._syncPlayState(false);
        if (video.error && wasActive) this._els.errorText.textContent = 'Playback paused. Press OK to retry.';
        if (this._isFullscreen) this._showOverlay();
        return wasActive;
    }

    resume() {
        if (!this.isActive() || document.hidden || this._retryTimer !== null) return;
        const video = this._els.video;
        if (!this._paused && !video.paused && !video.error) return;
        this._paused = false;
        // Reconnect live streams at the live edge instead of replaying stale buffers.
        if (this._isLive || video.error) this._retrySource();
        else this._playVideo();
    }

    /**
     * Stop playback and hide the player.
     */
    stop() {
        if (!this._isMounted) return;
        this._cancelStartup();
        this._cancelRetry();
        const video = this._els.video;
        video.pause();
        video.removeAttribute('src');
        video.load();
        this._stopProgressLoop();
        this._showLoading(false);
        this._setVisible(false);
        this._removeKeyHandler();
        this._currentInfo = null;
    }

    enterFullscreen() {
        if (!this._isMounted) return;
        this._isFullscreen = true;
        this._els.root.classList.add('vplayer--fullscreen');
        this._els.root.classList.remove('vplayer--mini');
        this._setVisible(true);
        this._installKeyHandler();
        this.showControls();
        this._dispatchEvent('player:fullscreen');
    }

    enterMini() {
        if (!this._isMounted) return;
        this._isFullscreen = false;
        this._els.root.classList.add('vplayer--mini');
        this._els.root.classList.remove('vplayer--fullscreen');
        this._setVisible(true);
        this._removeKeyHandler(); // parent page handles keys in mini mode
        this._dispatchEvent('player:mini');
    }

    setEpisodeNavigation(enabled) {
        // Keep the same button selected when a restored season finishes loading.
        const hadNavigation = this._hasNavButtons();
        this._els.root.classList.toggle('vplayer--has-nav', enabled);
        if (hadNavigation !== this._hasNavButtons()) this._focusCol = enabled ? 1 : 0;
    }

    isActive() {
        return this._isMounted && this._currentInfo !== null;
    }

    isFullscreen() {
        return this._isFullscreen;
    }

    retryIfFailed() {
        if (!this.isActive() || !this._retryOnOK || this._retryTimer !== null) return false;
        this._retryCount = 0;
        this._paused = false;
        this._retrySource();
        return true;
    }

    getCurrentTime() {
        const video = this._els.video;
        // Skip progress saves while the native player reports an unconfirmed position.
        return !video || video.seeking || video.error ? 0 : video.currentTime;
    }

    getRecoveryTime() {
        // A pending seek/retry is a valid restart target, but isn't watched progress.
        return this.getCurrentTime() || this._savedTime;
    }

    getDuration() {
        return this._els.video?.duration || 0;
    }

    showControls() {
        if (!this._isMounted || !this._isFullscreen) return;
        this._focusRow = 1;
        this._focusCol = this._hasNavButtons() ? 1 : 0;
        this._updateFocus();
        this._showOverlay();
    }

    _cacheDom() {
        const root = this._container.querySelector('.vplayer');
        this._els = {
            root,
            video: root.querySelector('.vplayer__video'),
            overlay: root.querySelector('.vplayer__overlay'),
            info: root.querySelector('.vplayer__info'),
            title: root.querySelector('.vplayer__title'),
            subtitle: root.querySelector('.vplayer__subtitle'),
            progressTrack: root.querySelector('.vplayer__progress-track'),
            progressFill: root.querySelector('.vplayer__progress-fill'),
            timeCurrent: root.querySelector('.vplayer__time-current'),
            timeTotal: root.querySelector('.vplayer__time-total'),
            playBtn: root.querySelector('.vplayer__play-btn'),
            prevBtn: root.querySelector('.vplayer__prev-btn'),
            nextBtn: root.querySelector('.vplayer__next-btn'),
            loading: root.querySelector('.vplayer__loading'),
            errorWrap: root.querySelector('.vplayer__error'),
            errorText: root.querySelector('.vplayer__error-text'),
        };
        // Set initial play icon text
        const icon = this._els.playBtn?.querySelector('.vplayer__play-icon');
        if (icon) icon.textContent = '▶';
    }

    // ─── Video Events ────────────────────────────────────────

    _bindVideoEvents() {
        const v = this._els.video;
        v.addEventListener('play', this._onPlay);
        v.addEventListener('playing', this._onPlaying);
        v.addEventListener('timeupdate', this._onTimeUpdate);
        v.addEventListener('pause', this._onPause);
        v.addEventListener('ended', this._onEnded);
        v.addEventListener('error', this._onError);
        v.addEventListener('loadedmetadata', this._onLoadedMeta);
        v.addEventListener('waiting', this._onWaiting);
        v.addEventListener('canplay', this._onCanPlay);

    }

    _bindControls() {
        const { root, playBtn, prevBtn, nextBtn, progressTrack } = this._els;
        root.addEventListener('mousemove', () => {
            if (this._isFullscreen) this._showOverlay();
        });
        root.addEventListener('click', () => {
            if (this._isFullscreen) this._showOverlay();
        });
        for (const button of [prevBtn, playBtn, nextBtn]) {
            button.addEventListener('click', () => {
                this._focusRow = 1;
                this._focusCol = this._getControlButtons().indexOf(button);
                this._updateFocus();
                this._activateFocused();
            });
        }
        progressTrack.addEventListener('click', e => {
            const { left, width } = progressTrack.getBoundingClientRect();
            if (!width || this._isLive) return;
            this._focusRow = 0;
            this._updateFocus();
            this.seekTo((e.clientX - left) / width * this.getDuration());
        });
    }

    _unbindVideoEvents() {
        const v = this._els.video;
        if (!v) return;
        v.removeEventListener('play', this._onPlay);
        v.removeEventListener('playing', this._onPlaying);
        v.removeEventListener('timeupdate', this._onTimeUpdate);
        v.removeEventListener('pause', this._onPause);
        v.removeEventListener('ended', this._onEnded);
        v.removeEventListener('error', this._onError);
        v.removeEventListener('loadedmetadata', this._onLoadedMeta);
        v.removeEventListener('waiting', this._onWaiting);
        v.removeEventListener('canplay', this._onCanPlay);
    }

    // ─── Source Loading ─────────────────────────────────────────

    _loadSource(url) {
        const video = this._els.video;
        this._progressStart = 0;
        this._retryOnOK = false;
        this._cancelStartup();
        clearTimeout(this._loadingTimer);
        this._showLoading(true);
        video.src = url;
        video.load();
        if (!this._paused) this._playVideo();
    }

    _playVideo() {
        const video = this._els.video;
        this._watchStartup(CONNECT_TIMEOUT);
        const request = video.play();
        this._playRequest = request;
        request?.catch(() => {
            // The same video element is reused when switching channels.
            if (this._playRequest !== request || !this.isActive() || this._paused || video.error) return;
            this._cancelStartup();
            this._syncPlayState(false);
            this._showLoading(false);
            this._retryOnOK = true;
            this._els.errorText.textContent = 'Playback failed. Press OK to retry.';
            this._els.errorWrap.classList.add('vplayer__error--active');
        });
    }

    _watchStartup(delay, allowBufferGrace = true) {
        const video = this._els.video;
        this._lastPosition = video.currentTime;
        const bufferedEnd = () => {
            const ranges = video.buffered;
            if (!ranges) return 0;
            for (let i = 0; i < ranges.length; i++) {
                if (ranges.start(i) <= video.currentTime && ranges.end(i) >= video.currentTime) return ranges.end(i);
            }
            return 0;
        };
        const initialEnd = bufferedEnd();
        clearTimeout(this._startupTimer);
        this._startupTimer = setTimeout(() => {
            if (!this.isActive() || this._paused || document.hidden || video.ended || video.error) return;
            if (!video.paused && !video.seeking && video.currentTime > this._lastPosition) {
                this._onTimeUpdate();
                return;
            }
            // Allow one more interval when bytes are still reaching the playhead.
            if (allowBufferGrace && (video.seeking || bufferedEnd() > initialEnd)) {
                this._watchStartup(STARTUP_STALL_TIMEOUT, false);
                return;
            }
            this._handleError(true);
        }, delay);
    }

    _cancelStartup() {
        clearTimeout(this._startupTimer);
        this._startupTimer = null;
        this._playRequest = null;
    }

    // ─── Key Handling (fullscreen only) ──────────────────────

    _installKeyHandler() {
        document.addEventListener('keydown', this._keyHandler);
    }

    _removeKeyHandler() {
        document.removeEventListener('keydown', this._keyHandler);
    }

    _onKeyDown(e) {
        const action = mapRemoteEvent(e);
        if (!action) return;

        e.preventDefault();
        e.stopPropagation();

        if (e.repeat && (action === RemoteActions.OK || action === RemoteActions.BACK)) return;

        // Use a single document listener so remote OK/Back cannot act on both layers.
        if (this._onRemoteAction?.(action)) return;

        if (action === RemoteActions.BACK) {
            this._dispatchEvent('player:back');
            return;
        }

        if (action === RemoteActions.OK && (this._retryTimer !== null || this.retryIfFailed())) return;

        // Show overlay on any key if hidden
        const overlayVisible = this._els.overlay.classList.contains('vplayer__overlay--visible');
        if (!overlayVisible) {
            this.showControls();
            return;
        }

        // ── OK: activate focused item ──
        if (action === RemoteActions.OK) {
            this._activateFocused();
            this._showOverlay();
            return;
        }

        // ── LEFT / RIGHT ──
        if (action === RemoteActions.LEFT) {
            if (this._focusRow === 0) {
                // On progress bar → seek backward
                this._seek(-SEEK_STEP);
            } else {
                // On controls row → navigate between buttons
                this._moveFocusCol(-1);
            }
            this._showOverlay();
            return;
        }

        if (action === RemoteActions.RIGHT) {
            if (this._focusRow === 0) {
                // On progress bar → seek forward
                this._seek(SEEK_STEP);
            } else {
                // On controls row → navigate between buttons
                this._moveFocusCol(1);
            }
            this._showOverlay();
            return;
        }

        // ── UP / DOWN: navigate between progress bar and controls row ──
        if (action === RemoteActions.UP) {
            if (this._isLive) {
                this._dispatchEvent('player:channel-up');
            } else if (this._focusRow === 1) {
                // Move up to progress bar
                this._focusRow = 0;
                this._updateFocus();
            }
            this._showOverlay();
            return;
        }

        if (action === RemoteActions.DOWN) {
            if (this._isLive) {
                this._dispatchEvent('player:channel-down');
            } else if (this._focusRow === 0) {
                // Move down to controls row
                this._focusRow = 1;
                this._updateFocus();
            }
            this._showOverlay();
            return;
        }

        // ── CHANNEL UP/DOWN: channel switch (live) or fast seek (VOD) ──
        if (action === RemoteActions.CHANNEL_UP) {
            if (this._isLive) {
                this._dispatchEvent('player:channel-up');
            } else {
                this._seek(SEEK_FAST_STEP);
            }
            this._showOverlay();
            return;
        }

        if (action === RemoteActions.CHANNEL_DOWN) {
            if (this._isLive) {
                this._dispatchEvent('player:channel-down');
            } else {
                this._seek(-SEEK_FAST_STEP);
            }
            this._showOverlay();
            return;
        }
    }

    // ─── Focus Management ─────────────────────────────────────

    _hasNavButtons() {
        return this._els.root.classList.contains('vplayer--live') ||
            this._els.root.classList.contains('vplayer--has-nav');
    }

    _getControlButtons() {
        if (this._hasNavButtons()) {
            return [this._els.prevBtn, this._els.playBtn, this._els.nextBtn];
        }
        return [this._els.playBtn];
    }

    _moveFocusCol(dir) {
        const btns = this._getControlButtons();
        this._focusCol = Math.max(0, Math.min(btns.length - 1, this._focusCol + dir));
        this._updateFocus();
    }

    _updateFocus() {
        const btns = this._getControlButtons();
        // Blur all control buttons
        btns.forEach(btn => btn?.blur());
        // Blur progress track
        this._els.progressTrack?.blur();

        if (this._focusRow === 0 && !this._isLive) {
            // Focus progress bar
            this._els.progressTrack?.focus();
        } else {
            // Focus the active control button
            const btn = btns[this._focusCol];
            btn?.focus();
        }
    }

    _activateFocused() {
        if (this._focusRow === 0) {
            this._togglePlay();
            return;
        }
        const btns = this._getControlButtons();
        const btn = btns[this._focusCol];
        if (btn === this._els.playBtn) {
            this._togglePlay();
        } else if (btn === this._els.prevBtn) {
            this._dispatchEvent('player:channel-up');
        } else if (btn === this._els.nextBtn) {
            this._dispatchEvent('player:channel-down');
        }
    }

    // ─── Playback Controls ───────────────────────────────────

    _togglePlay() {
        if (this._paused || this._els.video.paused) this.resume();
        else this.pause();
    }

    _seek(seconds) {
        this.seekTo(this._els.video.currentTime + seconds);
    }

    seekTo(seconds) {
        const video = this._els.video;
        if (!video || this._isLive || this._retryTimer !== null || !Number.isFinite(seconds)) return;
        if (!video.duration || !Number.isFinite(video.duration)) return;

        // Keep the target for a normal retry if the decoder loses its position on error.
        this._savedTime = Math.max(0, Math.min(video.duration, seconds));
        this._progressStart = this._savedTime;
        video.currentTime = this._savedTime;
        if (this._startupTimer !== null) this._watchStartup(CONNECT_TIMEOUT);
        if (!this._isPlaying) this._updateProgress();
    }

    _syncPlayState(playing) {
        this._isPlaying = playing;

        // Toggle CSS class + icon text
        this._els.playBtn?.classList.toggle('vplayer__play-btn--paused', playing);
        const icon = this._els.playBtn?.querySelector('.vplayer__play-icon');
        if (icon) icon.textContent = playing ? '❚❚' : '▶';

        if (playing) {
            // Progress rAF loop only runs when overlay is visible
            const overlayVisible = this._els.overlay.classList.contains('vplayer__overlay--visible');
            if (overlayVisible) this._showOverlay();
            this._els.errorWrap.classList.remove('vplayer__error--active');
        } else {
            clearTimeout(this._overlayTimer);
            this._stopProgressLoop();
        }
    }

    _handleEnded() {
        this._cancelStartup();
        this._syncPlayState(false);
        this._showOverlay();
        this._dispatchEvent('player:ended');
    }

    _isWebOSHttp() {
        return /^https?:\/\//i.test(this._currentInfo?.url)
            && /web[o0]s/i.test(globalThis.navigator?.userAgent);
    }

    _retryLimit(code) {
        // On LG, a failed HTTP request can surface as a source error, even mid-stream.
        if (code === 4 && this._isWebOSHttp()) {
            if (!this._isLive || /\.m3u8(?:[?#]|$)/i.test(this._currentInfo.url)) return WEBOS_RETRIES;
        }
        return !code || code <= 2 ? MAX_RETRIES : 0;
    }

    _cancelRetry() {
        clearTimeout(this._retryTimer);
        this._retryTimer = null;
    }

    _retrySource() {
        this._retryTimer = null;
        if (!this._isMounted || !this._currentInfo || this._paused || this._accountCurrent?.() === false) return;
        this._els.errorWrap.classList.remove('vplayer__error--active');
        this._loadSource(this._currentInfo.url);
    }

    _handleError(timedOut = false) {
        if (!this._currentInfo || this._retryTimer !== null) return;
        this._cancelStartup();
        this._syncPlayState(false);
        this._showLoading(false);

        const video = this._els.video;
        const code = video.error?.code;
        const retryLimit = timedOut ? WEBOS_RETRIES : this._retryLimit(code);
        let msg = timedOut ? 'Playback timed out' : 'Playback error';
        if (timedOut) {
            this._retryOnOK = true;
            video.pause();
        }
        if (code === 2) msg = 'Network error';
        if (code === 3) msg = 'Decode error';
        if (code === 4) msg = retryLimit ? 'Could not load video' : 'Source not supported';

        if (retryLimit && !this._isLive && !video.seeking) this._savedTime = video.currentTime || this._savedTime;
        if (this._paused) {
            this._els.errorText.textContent = 'Playback paused. Press OK to retry.';
            this._els.errorWrap.classList.add('vplayer__error--active');
            return;
        }
        if (this._retryCount < retryLimit) {
            this._retryCount++;
            console.log(`[VideoPlayer] Retry ${this._retryCount}/${retryLimit}`);

            this._els.errorText.textContent = `${msg} — Retrying (${this._retryCount}/${retryLimit})…`;
            this._els.errorWrap.classList.add('vplayer__error--active');

            this._retryTimer = setTimeout(() => this._retrySource(), RETRY_DELAY);
            return;
        }

        // Non-recoverable or retries exhausted — show final error
        this._retryOnOK = retryLimit > 0;
        console.warn(`[VideoPlayer] Playback failed (code ${code})`);
        if (retryLimit) msg += '. Press OK to retry.';
        this._els.errorText.textContent = msg;
        this._els.errorWrap.classList.add('vplayer__error--active');
        this._dispatchEvent('player:error', { code, message: msg, retryable: this._retryOnOK });
    }

    // ─── Progress Loop (rAF for smooth bar, minimal DOM) ────

    _startProgressLoop() {
        this._stopProgressLoop();
        const tick = () => {
            this._updateProgress();
            this._rafId = requestAnimationFrame(tick);
        };
        this._rafId = requestAnimationFrame(tick);
    }

    _stopProgressLoop() {
        if (this._rafId) {
            cancelAnimationFrame(this._rafId);
            this._rafId = null;
        }
    }

    _updateProgress() {
        const v = this._els.video;
        if (!v.duration || !isFinite(v.duration)) return;

        const pct = (v.currentTime / v.duration) * 100;
        this._els.progressFill.style.width = pct + '%';

        // Throttle text updates to once/sec — no visual difference, saves allocations
        const sec = Math.floor(v.currentTime);
        if (sec !== this._lastTimeSec) {
            this._lastTimeSec = sec;
            this._els.timeCurrent.textContent = this._formatTime(v.currentTime);
        }
    }

    _onMetadataReady() {
        if (!this.isActive() || this._retryOnOK || this._els.video.error) return;
        this._cancelRetry();
        this._els.errorWrap.classList.remove('vplayer__error--active');
        // A paused metadata-only load may not emit canplay until the first OK.
        if (this._paused) this._showLoading(false);
        const v = this._els.video;
        if (!this._isLive && v.duration && isFinite(v.duration)) {
            this._els.root.classList.remove('vplayer--live');
            this._els.timeTotal.textContent = this._formatTime(v.duration);
            if (this._savedTime > 0) this.seekTo(this._savedTime);
        } else {
            // Live stream — hide progress/time, show LIVE badge
            this._isLive = true;
            this._els.root.classList.add('vplayer--live');
        }
    }

    // ─── Overlay ─────────────────────────────────────────────

    _showOverlay() {
        this._els.overlay.classList.add('vplayer__overlay--visible');
        if (this._isPlaying && this._rafId === null) this._startProgressLoop();
        clearTimeout(this._overlayTimer);

        if (this._isPlaying) {
            this._overlayTimer = setTimeout(() => {
                this._els.overlay.classList.remove('vplayer__overlay--visible');
                this._stopProgressLoop();
            }, OVERLAY_TIMEOUT);
        }
    }

    // ─── Loading ─────────────────────────────────────────────

    _showLoading(show) {
        if (!this._els.loading) return;
        this._els.loading.classList.toggle('vplayer__loading--active', show);
        if (!show) clearTimeout(this._loadingTimer);
    }

    // ─── Helpers ─────────────────────────────────────────────

    _setVisible(visible) {
        this._els.root.style.display = visible ? '' : 'none';
    }

    _formatTime(sec) {
        const s = Math.floor(sec);
        const h = Math.floor(s / 3600);
        const m = Math.floor((s % 3600) / 60);
        const ss = s % 60;
        if (h > 0) {
            return `${h}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
        }
        return `${m}:${String(ss).padStart(2, '0')}`;
    }

    _dispatchEvent(name, detail = {}) {
        if (!this._container) return;
        this._container.dispatchEvent(
            new CustomEvent(name, { detail, bubbles: true })
        );
    }
}

export default VideoPlayer;
