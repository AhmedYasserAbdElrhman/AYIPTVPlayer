import { formatters, isolate } from '../../i18n/formatters.js';
import { translate as t } from '../../i18n/translate.js';
import SleepTimer from '../../services/SleepTimer.js';
import { liveOutputLabel } from '../../services/LiveOutputPolicy.js';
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
import QuickSettings from '../QuickSettings/QuickSettings.js';
import { captionStyle } from '../../services/CaptionCues.js';
import { captionDelays, languageTag, MediaTracks } from '../../services/MediaTracks.js';
import { playbackPolicy, seekTarget, streamInformation, videoFitText, videoFitOptions, sleepOptions } from '../../services/PlaybackPolicy.js';

// ─── Constants ───────────────────────────────────────────────
const MAX_RETRIES = 5;
const WEBOS_RETRIES = 2;
const RETRY_DELAY = 2000; // ms between retries
const LOADING_DEBOUNCE = 300; // ms before showing spinner
const STARTUP_PROGRESS = 2; // seconds of media time, excluding seeks
// Slow native HLS loads on LG can take more than 13s before metadata.
const CONNECT_TIMEOUT = 25000;
const STARTUP_STALL_TIMEOUT = 12000;
// Release the native pause even if a decoder needs play() to complete a seek.
const SEEK_PAUSE_LIMIT = 5000;
const SEEK_TOLERANCE = 0.25; // seconds, allow rounded media timestamps

const QUICK_TEXT = {
    title: ['Quick settings', 'إعدادات سريعة'],
    fit: ['Video fit for this item', 'ملاءمة الفيديو لهذا العنصر'],
    defaultFit: ['Default video fit', 'ملاءمة الفيديو الافتراضية'],
    defaultHelp: [
        'The saved default applies immediately unless you have chosen a fit for the current item.',
        'تسري الملاءمة الافتراضية المحفوظة فورًا ما لم تختر ملاءمة خاصة بالعنصر الحالي.',
    ],
    saveDefault: ['Save as default', 'حفظ كافتراضي'],
    information: ['Stream information', 'معلومات البث'],
    close: ['Back to playback', 'رجوع إلى التشغيل'],
    audio: ['Audio track', 'مسار الصوت'],
    captions: ['Caption track', 'مسار الترجمة'],
    trackHelp: ['This choice applies to the current item. Numbered tracks may have missing language or type information.', 'ينطبق هذا الاختيار على العنصر الحالي. قد تفتقر المسارات المرقّمة إلى معلومات اللغة أو النوع.'],
    description: ['Audio description', 'وصف صوتي'],
    forced: ['Forced', 'إلزامية'],
    sdh: ['Sound descriptions', 'وصف الأصوات'],
    delay: ['Caption delay', 'تأخير الترجمة'],
    delayHelp: ['Positive values show captions later. Resets for the next item.', 'تُظهر القيم الموجبة الترجمة لاحقًا. يُعاد الضبط عند تشغيل العنصر التالي.'],
    track: ['Track', 'المسار'],
    sourceDefault: ['Source default', 'افتراضي المصدر'],
    off: ['Off', 'إيقاف'],
    unknown: ['Unknown language', 'لغة غير معروفة'],
    cancel: ['Cancel', 'إلغاء'],
    keep: ['Keep', 'احتفاظ'],
    restore: ['Restore', 'استعادة'],
    extraTime: ['More time', 'وقت إضافي'],
    noTimeout: ['No time limit', 'دون حد زمني'],
    previewTimed: ['Preview restores after 15 seconds.', 'تُستعاد الملاءمة بعد ١٥ ثانية.'],
    previewExtended: ['Preview restores after 30 seconds.', 'تُستعاد الملاءمة بعد ٣٠ ثانية.'],
    previewUnlimited: ['Preview stays until you close or keep it.', 'تستمر المعاينة حتى الإغلاق أو الاحتفاظ.'],
    previewFailed: ['Could not preview this fit.', 'تعذّرت معاينة هذه الملاءمة.'],
    saving: ['Applying…', 'جارٍ التطبيق…'],
    retry: ['Retry', 'إعادة المحاولة'],
    conflict: ['Settings changed. Try again.', 'تغيّرت الإعدادات. حاول مجددًا.'],
    saveFailed: ['Could not apply this choice. Try again or cancel.', 'تعذّر تطبيق هذا الاختيار. حاول مجددًا أو ألغِ.'],
};

class VideoPlayer {
    constructor({ onRemoteAction, reader, navigation, saveFit, createTrackAdapter, canOpenPlaybackLayer, canResumeLive, onSleep } = {}) {
        this._reader = reader;
        this._navigation = navigation;
        this._saveFit = saveFit;
        this._createTrackAdapter = createTrackAdapter;
        this._onSleep = onSleep;
        this._canOpenPlaybackLayer = canOpenPlaybackLayer;
        this._canResumeLive = canResumeLive;
        if (reader && navigation) this._quick = new QuickSettings(navigation);
        this._policy = playbackPolicy();
        this._infoRetries = 0;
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
        this._reopenAttempt = null;
        this._savedTime = 0; // position to restore after retry
        this._pendingRestoreTime = 0;
        this._seekPause = null;
        this._queuedSeek = null;
        this._awaitingSeek = false;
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
            if (!this.checkSleep() || !this.isActive() || this._accessPending || this._paused ||
                this._seekPause || this._retryOnOK || this._terminalFailure) this._els.video.pause();
            else this._syncPlayState(true);
        };
        this._onPause = () => {
            if (!this._isLive && this._els.video.paused === false && this._isWebOSHttp()) return;
            this._stopCaptionClock();
            if (!this._seekPause) this._syncPlayState(false);
            this._renderCaptions();
        };
        this._onEnded = () => this._handleEnded();
        this._onError = () => this._handleError();
        this._onLoadedMeta = () => this._onMetadataReady();
        this._onDurationChange = () => {
            if (!this._reader) return;
            this._updateTimelineDuration();
            this._restorePosition();
        };
        this._onProgress = () => {
            if (this._reader) this._restorePosition();
        };
        this._onWaiting = () => {
            this._stopCaptionClock();
            if (!this.isActive() || this._paused || this._retryOnOK || this._els.video.error || this._retryTimer !== null) return;
            clearTimeout(this._loadingTimer);
            this._loadingTimer = setTimeout(() => this._showLoading(true), LOADING_DEBOUNCE);
        };
        this._onCanPlay = () => {
            this._showLoading(false);
            if (this._reader) this._restorePosition();
            this._checkSeekPause();
        };
        this._onPlaying = () => {
            if (!this.isActive() || this._accessPending || this._paused || this._seekPause || this._retryOnOK || this._terminalFailure) {
                this._els.video.pause();
                return;
            }
            if (this._els.video.error) return;
            if (!this._els.video.ended && this._hasCurrentMediaSource() && this._endedInfo === this._currentInfo) {
                this._endedInfo = null;
                this.invalidateNextEpisode();
            }
            this._cancelRetry();
            this._showLoading(false);
            this._captionClockRunning = true;
            this._renderCaptions();
        };
        this._onCaptionTime = () => this._renderCaptions();
        this._onSeeked = () => {
            this._renderCaptions();
            this._checkSeekPause(true);
        };
        this._onTimeUpdate = () => {
            this._renderCaptions();
            const video = this._els.video;
            if (this._startupTimer === null || video.paused || video.seeking || video.error) return;
            if (this._awaitingSeek) {
                if (video.readyState < 2 || !this._hasCurrentMediaSource()) return;
                const previous = this._seekSample;
                const time = video.currentTime;
                if (time === previous) return;
                this._seekSample = time;
                // The pre-seek clock can still tick briefly before the decoder jumps.
                if (previous === null || time < previous ||
                    (previous < this._savedTime && time - previous >= STARTUP_PROGRESS)) {
                    this._progressStart = time;
                    this._watchStartup(STARTUP_STALL_TIMEOUT);
                    return;
                }
                // Off-target samples need sustained playback before replacing the recovery target.
                if (Math.abs(previous - this._savedTime) <= SEEK_TOLERANCE ||
                    time - this._progressStart >= STARTUP_PROGRESS) this._awaitingSeek = false;
            }
            if (this._reader && this._pendingRestoreTime > 0 && video.currentTime > this._lastPosition &&
                video.readyState >= 2 && this._hasCurrentMediaSource()) {
                // Once media advances while the recovery target is unavailable, keep the new playback position.
                this._pendingRestoreTime = 0;
                this._savedTime = 0;
            }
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
            if (!this._reader || !this._pendingRestoreTime) this._savedTime = 0;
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
        this._syncPreferences();
        this._unsubscribePreferences = this._reader?.subscribe(() => this._syncPreferences());
    }

    _syncPreferences() {
        if (!this._reader) return;
        const snapshot = this._reader.getSnapshot();
        const previous = this._policy;
        this._policy = playbackPolicy(snapshot?.ready ? snapshot.effective : undefined);
        const video = this._els.video;
        if (previous.fit !== this._policy.fit || !video.style.objectFit) this._applyFit();
        if (this._els.quickButton) this._els.quickButton.hidden = !this._quick || !snapshot?.ready;
        if (snapshot?.ready) {
            this._syncTrackPreferences(snapshot);
            this._quick?.refresh();
        } else {
            this.closeQuickSettings();
            this.invalidateNextEpisode();
            this._clearCaptions();
        }
        if (this._nextPrompt && this._policy.nextEpisode === 'off') this.cancelNextEpisode();
        if (previous.controls !== this._policy.controls &&
            this._els.overlay.classList.contains('vplayer__overlay--visible')) this._showOverlay();
    }

    destroy() {
        if (!this._isMounted) return;

        this._sleep?.destroy();
        this._disposeNextEpisode();
        this._unsubscribePreferences?.();
        this._quick?.destroy();
        this._tracks?.destroy();
        this._clearCaptions();
        this._seekReadyCheck = null;
        this._cancelInformationEffects();
        this._disposeInformation();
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
     * live?: boolean, episodes?: boolean, startPaused?: boolean, startTime?: number,
     * observedTransport?: 'hls'|'ts', trackAdapter?: object }} info
     * Only a source adapter with verified transport evidence should set observedTransport.
     */
    load(info) {
        if (!this._isMounted || !this.checkSleep()) return;
        this.cancelNextEpisode();
        this._cancelInformationEffects();
        this._endedInfo = null;
        this._endDelivery = null;
        if (!this._prepareSleep(info)) return;
        this._sleepExpired = false;
        if (this._els.sleepBack) this._els.sleepBack.hidden = true;

        this.closeStreamInformation();
        this.closeQuickSettings();
        this._itemFit = this._previewFit = undefined;
        this._currentInfo = info;
        this._accessPending = false;
        this._maskReopen(false);
        this._activeLiveOutput = info.liveOutput;
        this._activeLiveUrl = undefined;
        this._alternateUsed = false;
        this._liveReleased = false;
        this._clearLiveWait();
        if (this._quick) this._applyFit();
        this._bindTracks(info, info.trackAdapter);
        this._terminalFailure = false;
        const prefs = this._reader?.getSnapshot();
        this._retryPolicy = prefs?.ready ? prefs.saved?.['player.retry'] : undefined;
        this._retryCount = 0;
        this._infoRetries = 0;
        if (this._reader) this._syncPlayState(false);
        this._paused = !!info.startPaused || document.hidden === true;
        this._savedTime = Number.isFinite(info.startTime) ? info.startTime : 0;
        this._cancelRetry();

        // Reset previous state
        this._setPlaybackError();
        this._isLive = !!info.live;
        if (this._els.errorRetry) {
            this._els.errorRetry.textContent = this._isLive ? t('liveReconnect') : this._quickText('retry');
        }

        // Apply live mode immediately if caller says it's live
        if (this._isLive) {
            this._els.root.classList.add('vplayer--live');
        } else {
            this._els.root.classList.remove('vplayer--live');
        }

        this.setEpisodeNavigation(!!info.episodes);
        this.refreshChannelNavigation();

        // Update overlay text
        this._els.title.textContent = info.title || '';
        this._els.subtitle.textContent = info.liveOutput
            ? liveOutputLabel(info.liveOutput, document.documentElement?.lang?.startsWith('ar'))
            : info.live && info.subtitle === 'Live' ? t('liveBadge') : info.subtitle || '';

        // Set mode
        if (info.mode === 'fullscreen') {
            this.enterFullscreen();
        } else {
            this.enterMini();
        }

        // Load source (HLS or native)
        if (this._currentInfo !== info) return;
        this._loadSource(info.url);
        if (this._currentInfo === info) this._showOverlay();
    }

    restoreSleepBeforeLive(sleepCheckpoint, fullscreen) {
        if (!sleepCheckpoint) return true;
        return this._prepareSleep({ live: true, sleepCheckpoint, mode: fullscreen ? 'fullscreen' : 'mini' });
    }

    _prepareSleep(info) {
        const snapshot = this._reader?.getSnapshot();
        const values = snapshot?.ready ? snapshot.effective : undefined;
        const sleepSupported = values?.['player.sleep'] !== undefined &&
            this._reader.listSections?.().some(section => section.items.some(item => item.id === 'player.sleep')) !== false;
        if (!this._sleep && sleepSupported) {
            const sleep = this._sleep = new SleepTimer({
                change: status => this._renderSleep(status),
                expire: () => {
                    if (!this._currentInfo) this._isFullscreen = info.mode === 'fullscreen';
                    this._expireSleep();
                },
            });
            if (info.sleepCheckpoint) {
                if (!sleep.restore(info.sleepCheckpoint, info.live)) {
                    if (this._sleep === sleep) this.stopExpiredRecovery(info.mode === 'fullscreen');
                    return false;
                }
            } else if (!sleep.start(values['player.sleep'], info.live)) {
                if (this._sleep !== sleep) return false;
                sleep.start('off', info.live);
            }
        }
        return true;
    }

    isWaitingForLive() { return this._liveWaiting === true; }

    getLiveOutput() { return this._activeLiveOutput; }

    /** Returns whether playback was requested, including a pending automatic retry. */
    pause({ keepQueuedSeek = false } = {}) {
        if (!this.isActive() || this._paused) {
            this._queuedSeek = null;
            return false;
        }
        const video = this._els.video;
        const wasActive = !this._terminalFailure && !video.ended &&
            ((!video.error && !this._retryOnOK) || this._retryTimer !== null || this._reopenAttempt !== null);
        this._paused = true;
        this._cancelInformationEffects();
        this._cancelStartup(keepQueuedSeek);
        this._cancelRetry();
        this._showLoading(false);
        video.pause();
        this._syncPlayState(false);
        if (video.error && wasActive) this._els.errorText.textContent = t('pausedRetry');
        if (this._isFullscreen) this._showOverlay();
        return wasActive;
    }

    releaseLiveSource() {
        if (!this._isLive || !this.isActive() || this._liveReleased) return false;
        this._liveReleased = true;
        this._clearCaptions();
        this._tracks?.beforeLoad();
        this._cancelInformationEffects();
        const video = this._els.video;
        video.removeAttribute('src');
        video.load();
        return true;
    }

    waitForLive(reconnect) {
        if (!this.isActive() || this._terminalFailure) return;
        this._liveWaiting = true;
        this._liveReconnectAction = reconnect;
        this.releaseLiveSource();
        this._setPlaybackError(liveOutputLabel({ reason: 'wait-for-ok' },
            globalThis.document?.documentElement?.lang?.startsWith('ar')));
        if (this._isFullscreen) {
            this.showControls();
            if (this._els.liveReconnect) {
                this._els.liveReconnect.hidden = false;
                this._els.liveReconnect.focus();
            }
        }
    }

    _clearLiveWait() {
        this._liveWaiting = false;
        this._liveReconnectAction = undefined;
        if (this._els.liveReconnect) this._els.liveReconnect.hidden = true;
    }

    _confirmLiveReturn() {
        if (!this._liveWaiting || globalThis.document?.hidden || !this.checkSleep()) return;
        const reconnect = this._liveReconnectAction;
        this._clearLiveWait();
        if (reconnect) {
            this._els.errorText.textContent = liveOutputLabel({ reason: 'channel-loading' },
                globalThis.document?.documentElement?.lang?.startsWith('ar'));
            reconnect();
        } else this.resume();
    }

    resume() {
        if (this._seekPause || this._accessPending || !this.checkSleep() || !this.isActive() || this._terminalFailure || globalThis.document?.hidden || this._retryTimer !== null || this._reopenAttempt) return;
        if (this._liveWaiting) return this._confirmLiveReturn();
        if (this._isLive && this._canResumeLive?.() === false) return;
        const video = this._els.video;
        if (!this._paused && !video.paused && !video.error) return;
        this._paused = false;
        this._clearLiveWait();
        // Reconnect live streams at the live edge instead of replaying stale buffers.
        if (this._isLive || video.error) this._retrySource(!!video.error);
        else this._playVideo();
    }

    cancelSeekResume() {
        this._queuedSeek = null;
        if (this._seekPause) this.pause();
    }

    setAccessPending(pending) {
        this._accessPending = pending;
        if (!this.isActive()) return;
        if (pending) {
            this.cancelSeekResume();
            this.cancelPendingRetry();
        }
        this._setVisible(!pending);
    }

    /**
     * Stop playback and hide the player.
     */
    stop() {
        if (!this._isMounted) return;
        this.cancelNextEpisode();
        this._sleep?.destroy();
        this._sleep = null;
        this._sleepExpired = false;
        this._renderSleep({ value: 'off' });
        this._cancelInformationEffects();
        this.closeStreamInformation();
        this.closeQuickSettings();
        this._tracks?.destroy();
        this._clearCaptions();
        this._cancelStartup();
        this._cancelRetry();
        clearTimeout(this._overlayTimer);
        const video = this._els.video;
        video.pause();
        video.removeAttribute('src');
        video.load();
        this._stopProgressLoop();
        this._showLoading(false);
        this._setVisible(false);
        this._removeKeyHandler();
        this._currentInfo = null;
        this._accessPending = false;
        this._maskReopen(false);
        if (this._els.title) this._els.title.textContent = '';
        if (this._els.subtitle) this._els.subtitle.textContent = '';
        this._clearLiveWait();
        this._liveReleased = false;
    }

    enterFullscreen() {
        if (!this._isMounted) return;
        this._isFullscreen = true;
        if (!this.checkSleep()) return;
        this._els.root.classList.add('vplayer--fullscreen');
        this._els.root.classList.remove('vplayer--mini');
        this._setVisible(true);
        this._installKeyHandler();
        this.showControls();
        this._dispatchEvent('player:fullscreen');
    }

    enterMini() {
        if (!this._isMounted) return;
        this.closeQuickSettings();
        this._isFullscreen = false;
        if (!this.checkSleep()) return;
        this._els.root.classList.add('vplayer--mini');
        this._els.root.classList.remove('vplayer--fullscreen');
        if (this._reader) {
            clearTimeout(this._overlayTimer);
            this._overlayTimer = null;
            this._stopProgressLoop();
        }
        this._setVisible(true);
        this._removeKeyHandler(); // parent page handles keys in mini mode
        this._dispatchEvent('player:mini');
    }

    setSubtitle(text) {
        this._els.subtitle.textContent = text;
    }

    setEpisodeNavigation(enabled) {
        // Keep the same button selected when a restored season finishes loading.
        const hadNavigation = this._hasNavButtons();
        this._els.root.classList.toggle('vplayer--has-nav', enabled);
        this.refreshChannelNavigation();
        if (hadNavigation !== this._hasNavButtons()) this._focusCol = enabled ? 1 : 0;
    }

    refreshChannelNavigation() {
        if (!this._els.root) return;
        const disabled = this._currentInfo?.channelNavigation?.() === false;
        this._els.root.classList.toggle('vplayer--no-channel-nav', disabled);
        if (this._channelNavigationDisabled === disabled) return;
        this._channelNavigationDisabled = disabled;
        if (this.isActive() && this._isFullscreen && this._isLive) this.showControls();
    }

    isActive() {
        return this._isMounted && this._currentInfo !== null;
    }

    isFullscreen() {
        return this._isFullscreen;
    }

    retryIfFailed() {
        if (this._accessPending) return false;
        if (this._isLive && this._canResumeLive?.() === false) return false;
        if (!this.checkSleep() || !this.isActive() || !this._retryOnOK || this._terminalFailure || this._retryTimer !== null || this._reopenAttempt || globalThis.document?.hidden) return false;
        this._retryCount = 0;
        this._paused = false;
        this._retrySource();
        return true;
    }

    getCurrentTime() {
        const video = this._els.video;
        // Skip progress saves while the native player reports an unconfirmed position.
        return !video || this._awaitingSeek || video.seeking || video.error || (this._reader && this._pendingRestoreTime > 0)
            ? 0 : video.currentTime;
    }

    getRecoveryTime() {
        // A pending seek/retry is a valid restart target, but isn't watched progress.
        return this._queuedSeek?.target ?? (this.getCurrentTime() || this._savedTime);
    }

    getDuration() {
        return this._els.video?.duration || 0;
    }

    showControls() {
        if (!this._isMounted || !this._isFullscreen || this._quick?.active || this._sleepExpired) return;
        this._focusRow = 1;
        this._focusCol = this._hasNavButtons() ? 1 : 0;
        this._showOverlay();
        if (!this._focusRetry()) this._updateFocus();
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
            errorRetry: root.querySelector('.vplayer__error-retry'),
            liveReconnect: root.querySelector('.vplayer__live-reconnect'),
            infoButton: root.querySelector('.vplayer__info-btn'),
            quickButton: root.querySelector('.vplayer__quick-btn'),
            infoPanel: root.querySelector('.vplayer__stream-info'),
            infoTitle: root.querySelector('.vplayer__stream-title'),
            infoValues: root.querySelector('.vplayer__stream-values'),
            infoClose: root.querySelector('.vplayer__stream-close'),
            nextPrompt: root.querySelector('.vplayer__next-prompt'),
            nextCountdown: root.querySelector('.vplayer__next-countdown'),
            nextPlay: root.querySelector('.vplayer__next-play'),
            nextCancel: root.querySelector('.vplayer__next-cancel'),
            sleepStatus: this._container.querySelector('.vplayer__sleep'),
            sleepText: this._container.querySelector('.vplayer__sleep-text'),
            sleepAnnouncement: this._container.querySelector('.vplayer__sleep-announcement'),
            sleepBack: this._container.querySelector('.vplayer__sleep-back'),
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
        v.addEventListener('seeking', this._onCaptionTime);
        v.addEventListener('seeked', this._onSeeked);
        v.addEventListener('pause', this._onPause);
        v.addEventListener('ended', this._onEnded);
        v.addEventListener('error', this._onError);
        v.addEventListener('loadedmetadata', this._onLoadedMeta);
        v.addEventListener('durationchange', this._onDurationChange);
        v.addEventListener('progress', this._onProgress);
        v.addEventListener('waiting', this._onWaiting);
        v.addEventListener('canplay', this._onCanPlay);

    }

    _bindControls() {
        const { root, playBtn, prevBtn, nextBtn, progressTrack, infoButton, infoClose, quickButton } = this._els;
        if (infoButton && this._reader) {
            infoButton.hidden = false;
            infoButton.setAttribute('aria-label', this._infoText('Stream information', 'معلومات البث'));
            infoButton.addEventListener('click', () => this.openStreamInformation());
            infoClose.addEventListener('click', () => this.closeStreamInformation(undefined, true));
        }
        if (quickButton && this._quick) {
            root.classList.add('vplayer--quick-controls');
            quickButton.setAttribute('aria-label', this._quickText('title'));
            quickButton.addEventListener('click', () => this.openQuickSettings());
        }
        this._els.nextPlay?.addEventListener('click', () => this._closeNextEpisode(true));
        this._els.nextCancel?.addEventListener('click', () => this._closeNextEpisode());
        const { errorRetry } = this._els;
        if (errorRetry) {
            errorRetry.hidden = true;
            errorRetry.addEventListener('click', () => {
                if (!errorRetry.hidden && this._isFullscreen && !this._selectionActive && !this._information &&
                    !this._quick?.active && !this._nextPrompt && !this._navigation?.backRepairDelay?.()) this.retryIfFailed();
            });
        }
        this._els.liveReconnect?.addEventListener('click', () => this._confirmLiveReturn());
        this._els.sleepBack?.addEventListener('click', () => this._dispatchEvent('player:back'));
        root.addEventListener('mousemove', () => {
            if (this._isFullscreen) this._showOverlay();
        });
        root.addEventListener('click', () => {
            if (this._isFullscreen) this._showOverlay();
        });
        for (const button of [prevBtn, playBtn, nextBtn]) {
            button.addEventListener('click', () => {
                if (this._selectionActive || this._nextPrompt || this._information || this._quick?.active) return;
                this._focusRow = 1;
                this._focusCol = this._getControlButtons().indexOf(button);
                this._updateFocus();
                this._activateFocused();
            });
        }
        progressTrack.addEventListener('click', e => {
            const { left, width } = progressTrack.getBoundingClientRect();
            if (!width || this._isLive || this._selectionActive || this._nextPrompt || this._information || this._quick?.active) return;
            this._focusRow = 0;
            this._updateFocus();
            this.seekTo((e.clientX - left) / width * this.getDuration(), { manual: true });
        });
    }

    _unbindVideoEvents() {
        const v = this._els.video;
        if (!v) return;
        v.removeEventListener('play', this._onPlay);
        v.removeEventListener('playing', this._onPlaying);
        v.removeEventListener('timeupdate', this._onTimeUpdate);
        v.removeEventListener('seeking', this._onCaptionTime);
        v.removeEventListener('seeked', this._onSeeked);
        v.removeEventListener('pause', this._onPause);
        v.removeEventListener('ended', this._onEnded);
        v.removeEventListener('error', this._onError);
        v.removeEventListener('loadedmetadata', this._onLoadedMeta);
        v.removeEventListener('durationchange', this._onDurationChange);
        v.removeEventListener('progress', this._onProgress);
        v.removeEventListener('waiting', this._onWaiting);
        v.removeEventListener('canplay', this._onCanPlay);
    }

    // ─── Source Loading ─────────────────────────────────────────

    _loadSource(url) {
        if (!this.checkSleep()) return;
        this._cancelInformationEffects();
        const video = this._els.video;
        this._progressStart = 0;
        this._pendingRestoreTime = this._savedTime;
        this._awaitingSeek = false;
        if (this._reader) this._resetTimeline();
        this._retryOnOK = false;
        this._cancelStartup();
        clearTimeout(this._loadingTimer);
        this._showLoading(true);
        this._clearCaptions();
        this._tracks?.beforeLoad(this._trackSourceFacts(this._currentInfo));
        this._syncTrackPreferences(this._reader?.getSnapshot?.());
        this._liveReleased = false;
        video.src = url;
        video.load();
        if (!this._paused) this._playVideo();
    }

    _playVideo() {
        if (this._accessPending || !this.checkSleep() || this._terminalFailure) return;
        const video = this._els.video;
        if (this._awaitingSeek) this._seekSample = null;
        this._watchStartup(CONNECT_TIMEOUT);
        const request = video.play();
        this._playRequest = request;
        request?.catch(() => {
            // The same video element is reused when switching channels.
            if (this._playRequest !== request || !this.isActive() || this._paused || this._terminalFailure || video.error) return;
            this._cancelStartup();
            this._syncPlayState(false);
            this._showLoading(false);
            this._retryOnOK = true;
            this._clearCaptions();
            this._setPlaybackError(t('failedRetry'), true);
            if (this._reader) this._afterInformationCloses(() => this._dispatchEvent('player:error', { retryable: true }));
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
        const timer = this._startupTimer = setTimeout(() => {
            if (this._startupTimer !== timer || !this.isActive() || this._paused || document.hidden || video.ended || video.error) return;
            if (!video.paused && !video.seeking && video.currentTime > this._lastPosition) {
                this._onTimeUpdate();
                // An unusable sample leaves this expired timer in place.
                if (this._startupTimer !== timer) return;
            }
            // Allow one more interval when bytes are still reaching the playhead.
            if (allowBufferGrace && (video.seeking || bufferedEnd() > initialEnd)) {
                this._watchStartup(STARTUP_STALL_TIMEOUT, false);
                return;
            }
            this._handleError(true);
        }, delay);
    }

    _cancelStartup(keepQueuedSeek = false) {
        if (!keepQueuedSeek) this._queuedSeek = null;
        clearTimeout(this._seekPause?.timer);
        this._seekPause = null;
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
        if (this._accessPending && action !== RemoteActions.BACK) return;

        // Use a single document listener so remote OK/Back cannot act on both layers.
        if (this._quick?.active || this._handleNextAction(action, e) || this._onRemoteAction?.(action, e)) return;
        if (this._sleepExpired) {
            if (action === RemoteActions.BACK || action === RemoteActions.OK) this._dispatchEvent('player:back', { input: e });
            return;
        }
        if (this._information) {
            if (action === RemoteActions.BACK || action === RemoteActions.OK) {
                this.closeStreamInformation(action === RemoteActions.BACK ? e : undefined, true);
            }
            return;
        }

        if (action === RemoteActions.BACK) {
            this._cancelInformationEffects();
            this.cancelSeekResume();
            this.cancelPendingRetry();
            this._dispatchEvent('player:back', { input: e });
            return;
        }

        if (this._liveWaiting) {
            if (action === RemoteActions.OK) this._confirmLiveReturn();
            return;
        }

        if (action === RemoteActions.OK && (this._retryTimer !== null || this._reopenAttempt || this.retryIfFailed())) return;

        if (this._reopenAttempt || this._els.errorRetry?.hidden === false) {
            if (this._isLive && this._hasNavButtons()) {
                if (action === RemoteActions.UP || action === RemoteActions.CHANNEL_UP) this._dispatchEvent('player:channel-up');
                if (action === RemoteActions.DOWN || action === RemoteActions.CHANNEL_DOWN) this._dispatchEvent('player:channel-down');
            }
            return;
        }

        // Show overlay on any key if hidden
        const overlayVisible = this._els.overlay.classList.contains('vplayer__overlay--visible');
        if (!overlayVisible) {
            this.showControls();
            if (!this._reader ||
                ![RemoteActions.CHANNEL_UP, RemoteActions.CHANNEL_DOWN].includes(action)) return;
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
                this._seek(-this._policy.seek);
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
                this._seek(this._policy.seek);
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
                if (this._hasNavButtons()) this._dispatchEvent('player:channel-up');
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
                if (this._hasNavButtons()) this._dispatchEvent('player:channel-down');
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
                if (this._hasNavButtons()) this._dispatchEvent('player:channel-up');
            } else {
                this._seek(this._policy.fastSeek);
            }
            this._showOverlay();
            return;
        }

        if (action === RemoteActions.CHANNEL_DOWN) {
            if (this._isLive) {
                if (this._hasNavButtons()) this._dispatchEvent('player:channel-down');
            } else {
                this._seek(-this._policy.fastSeek);
            }
            this._showOverlay();
            return;
        }
    }

    // ─── Focus Management ─────────────────────────────────────

    _hasNavButtons() {
        return (this._els.root.classList.contains('vplayer--live') && this._currentInfo?.channelNavigation?.() !== false) ||
            this._els.root.classList.contains('vplayer--has-nav');
    }

    _getControlButtons() {
        const buttons = this._hasNavButtons() ? [this._els.prevBtn, this._els.playBtn, this._els.nextBtn] : [this._els.playBtn];
        if (this._reader && this._els.infoButton) buttons.push(this._els.infoButton);
        if (this._els.quickButton && !this._els.quickButton.hidden) buttons.push(this._els.quickButton);
        return buttons;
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
        if (this._liveWaiting) return this.resume();
        const btns = this._getControlButtons();
        const btn = btns[this._focusCol];
        if (btn === this._els.playBtn) {
            this._togglePlay();
        } else if (btn === this._els.prevBtn) {
            this._dispatchEvent('player:channel-up');
        } else if (btn === this._els.nextBtn) {
            this._dispatchEvent('player:channel-down');
        } else if (btn === this._els.infoButton) {
            this.openStreamInformation();
        } else if (btn === this._els.quickButton) {
            this.openQuickSettings();
        }
    }

    // ─── Playback Controls ───────────────────────────────────

    _togglePlay() {
        if (this._paused || (this._els.video.paused && !this._seekPause)) {
            this._flushSeek();
            this.resume();
        } else this.pause({ keepQueuedSeek: true });
    }

    _seek(seconds) {
        const position = this._queuedSeek?.target ?? (this._awaitingSeek ? this._savedTime : this._els.video.currentTime);
        this.seekTo(position + seconds, { manual: true });
    }

    _queueSeek(target) {
        // A rapid A → B → A can leave the native decoder stuck seeking. Keep the first
        // write immediate and submit only a changed final target at the microtask checkpoint.
        const same = Math.abs(target - this._savedTime) < 1e-9; // fractional step round-off only
        if (this._queuedSeek) {
            this._queuedSeek.target = same ? this._savedTime : target;
            return;
        }
        if (same) return;
        const queued = this._queuedSeek = { target, source: this._els.video.src };
        Promise.resolve().then(() => {
            if (this._queuedSeek === queued) this._flushSeek();
        });
    }

    _flushSeek() {
        const queued = this._queuedSeek;
        this._queuedSeek = null;
        if (!queued || queued.target === this._savedTime) return;
        const video = this._els.video;
        if (!this.isActive() || video.src !== queued.source || !this._hasCurrentMediaSource() ||
            video.error || video.ended || globalThis.document?.hidden || this._accountCurrent?.() === false ||
            this._retryOnOK || this._terminalFailure || this._reopenAttempt || !this.checkSleep()) return;
        this.seekTo(queued.target, { manual: true, exact: true, coalesce: false });
    }

    _pauseForSeek() {
        // LG can report the requested time and then land early when seeking while playing.
        // Retire the old play promise before pause() can reject it, keeping the user's intent.
        this._cancelStartup();
        const video = this._els.video;
        const pending = this._seekPause = { source: video.src };
        pending.timer = setTimeout(() => this._releaseSeekPause(pending), SEEK_PAUSE_LIMIT);
        if (!video.paused) video.pause();
    }

    _checkSeekPause(seeked = false) {
        if (!this._awaitingSeek || (this._queuedSeek && this._queuedSeek.target !== this._savedTime)) return;
        const video = this._els.video;
        if (video.seeking || video.error || !this._hasCurrentMediaSource() ||
            Math.abs(video.currentTime - this._savedTime) > SEEK_TOLERANCE) return;
        const pending = this._seekPause;
        if (!pending) {
            if (!seeked) return;
            this._awaitingSeek = false;
            // A late seeked may arrive before the first timeupdate at the new position.
            this._progressStart = video.currentTime;
            if (this._startupTimer !== null) this._watchStartup(STARTUP_STALL_TIMEOUT);
            return;
        }
        if (seeked) pending.seeked = true;
        if (pending.seeked && video.readyState >= 3) {
            this._awaitingSeek = false;
            this._releaseSeekPause(pending);
        }
    }

    _releaseSeekPause(pending) {
        if (this._seekPause !== pending) return;
        this._cancelStartup();
        const video = this._els.video;
        if (!this.isActive() || this._paused || this._isLive || this._retryOnOK || video.error || video.ended ||
            this._accountCurrent?.() === false || video.src !== pending.source || !this._hasCurrentMediaSource()) return;
        this.resume();
    }

    seekTo(seconds, { exact = false, manual = false, coalesce = true } = {}) {
        const video = this._els.video;
        if (!video || this._accessPending || this._isLive || this._retryTimer !== null || (this._reader && video.error)) return false;
        const target = seekTarget(seconds, video.duration, this._reader ? video.seekable : undefined);
        if (target === null || (exact && target !== seconds)) return false;
        const manualWebOS = manual && this._isWebOSHttp();
        if (manualWebOS && coalesce && this._awaitingSeek && video.seeking) {
            this._queueSeek(target);
            return true;
        }
        this._queuedSeek = null;
        if (manualWebOS && !this._paused && !video.ended && (this._seekPause || video.paused === false)) {
            if (!this.isActive() || this._accountCurrent?.() === false || globalThis.document?.hidden ||
                this._retryOnOK || this._terminalFailure || this._reopenAttempt || video.error ||
                !this._hasCurrentMediaSource() || !this.checkSleep()) return false;
            // Let the native player reach the end without a play() that could restart it.
            if (target < video.duration) this._pauseForSeek();
            else if (this._seekPause) this._releaseSeekPause(this._seekPause);
        }
        try {
            video.currentTime = target;
        } catch {
            if (this._seekPause) this._releaseSeekPause(this._seekPause);
            return false;
        }
        // A paused user can still seek again before the native clock reflects the last target.
        this._awaitingSeek = manualWebOS && (target < video.duration || video.seeking);
        if (!manual && this._seekPause) this._releaseSeekPause(this._seekPause);
        // Keep the target for a normal retry if the decoder loses its position on error.
        this._savedTime = target;
        this._renderCaptions();
        this._pendingRestoreTime = 0;
        this._progressStart = target;
        if (this._startupTimer !== null) this._watchStartup(CONNECT_TIMEOUT);
        if (!this._isPlaying) this._updateProgress();
        return true;
    }

    /** The caller disposes the readiness observer for this media load. */
    onSeekReady(callback) {
        const video = this._els.video;
        const currentInfo = this._currentInfo;
        const notify = () => {
            if (this._seekReadyCheck !== notify || !this.isActive() || this._currentInfo !== currentInfo ||
                this._nextPrompt || this._information || this._quick?.active || this._informationSettlement || this._isLive || video.error || video.seeking ||
                !(video.readyState >= 3) || !Number.isFinite(video.duration) ||
                !this._hasCurrentMediaSource()) return;
            callback(video.duration, video.seekable);
        };
        const events = ['canplay', 'progress', 'durationchange'];
        this._seekReadyCheck = notify;
        events.forEach(event => video.addEventListener(event, notify));
        return () => {
            if (this._seekReadyCheck === notify) {
                this._seekReadyCheck = null;
                if (!this._informationSettlement?.afterClose) this._cancelInformationSettlement();
            }
            events.forEach(event => video.removeEventListener(event, notify));
        };
    }

    isPlaying() {
        return this.isActive() && !this._paused && (!!this._seekPause || !this._els.video.paused) && !this._els.video.ended;
    }

    holdControls(held) {
        this._selectionActive = held;
        if (this.isActive()) this._showOverlay();
    }

    _hasCurrentMediaSource() {
        const video = this._els.video;
        return !video.currentSrc || video.currentSrc === video.src;
    }

    _restorePosition() {
        if (!this.isActive() || this._pendingRestoreTime <= 0 || !this._hasCurrentMediaSource()) return;
        const { duration } = this._els.video;
        if (Number.isFinite(duration) && duration > 0 && this._pendingRestoreTime > duration) {
            this._pendingRestoreTime = 0;
            this._savedTime = 0;
            return;
        }
        this.seekTo(this._pendingRestoreTime, { exact: true });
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
            this._setPlaybackError();
        } else {
            clearTimeout(this._overlayTimer);
            this._stopProgressLoop();
            if (this._reader && this._isFullscreen) this._showOverlay();
        }
    }

    _handleEnded() {
        if (this._awaitingSeek && !this.hasEndedVod()) return;
        this._clearCaptions();
        this._cancelStartup();
        this._syncPlayState(false);
        this._showOverlay();
        const info = this._currentInfo;
        const actual = this.hasEndedVod();
        if (actual && this._endedInfo === info) return;
        const delivery = this._endDelivery = {};
        if (actual) {
            this._endedInfo = info;
            this._cancelRetry();
        }
        if (!this.checkSleep(actual)) return;
        const visible = !document.hidden;
        this._afterInformationCloses(() => {
            if (this._currentInfo === info) this._dispatchEvent('player:ended', { actual: actual && visible && this._endDelivery === delivery && !document.hidden });
        });
    }

    hasEndedVod() {
        const video = this._els.video;
        return this.isActive() && !this._isLive && video?.ended === true &&
            !this._terminalFailure && !this._retryOnOK && !video.error && this._hasCurrentMediaSource();
    }

    canAdvanceEpisode() {
        return this.hasEndedVod() && this._endedInfo === this._currentInfo &&
            !document.hidden && this._accountCurrent?.() !== false && this.checkSleep();
    }

    openNextEpisode({ auto, current, play }) {
        const { nextPrompt, nextCountdown, nextCancel, overlay } = this._els;
        if (!nextPrompt || this._nextPrompt || !current() || !this.canAdvanceEpisode()) return false;
        const state = this._nextPrompt = { current, play, selected: nextCancel };
        if (this._navigation) state.unregister = this._navigation.pushLayer(() => this._disposeNextEpisode(true));
        state.inert = overlay.inert;
        overlay.inert = true;
        nextPrompt.hidden = false;
        nextCancel.focus();
        nextCountdown.hidden = !auto;
        if (auto) {
            const deadline = Date.now() + 10_000;
            const tick = () => {
                if (this._nextPrompt !== state || state.closing) return;
                if (!current() || !this.canAdvanceEpisode()) {
                    this.cancelNextEpisode();
                    return;
                }
                const remaining = deadline - Date.now();
                if (remaining <= 0) this._closeNextEpisode(true);
                else {
                    nextCountdown.textContent = t('nextEpisodeCountdown', { seconds: formatters().number(Math.ceil(remaining / 1000)) });
                    state.timer = setTimeout(tick, (remaining % 1000) || 1000);
                }
            };
            tick();
        }
        return true;
    }

    cancelNextEpisode() { return this._closeNextEpisode(); }

    invalidateNextEpisode() {
        this._endDelivery = null;
        this.cancelNextEpisode();
    }

    _closeNextEpisode(play = false, event) {
        const state = this._nextPrompt;
        if (!state) return false;
        if (!play) state.advance = false;
        if (state.closing) return true;
        state.advance = play;
        state.closing = true;
        clearTimeout(state.timer);
        this._els.nextPrompt.hidden = true;
        if (state.unregister) this._navigation.requestBack(event);
        else this._disposeNextEpisode(true);
        return true;
    }

    _disposeNextEpisode(settle = false) {
        const state = this._nextPrompt;
        if (!state) return;
        this._nextPrompt = null;
        clearTimeout(state.timer);
        state.unregister?.();
        this._els.nextPrompt.hidden = true;
        this._els.overlay.inert = state.inert;
        if (settle && state.advance) {
            this._afterInformationCloses(() => {
                if (state.current() && this.canAdvanceEpisode()) state.play();
            });
        } else if (settle && this._sleepExpired && !document.hidden) {
            this._els.sleepBack?.focus();
        } else if (settle && this.isActive() && !document.hidden) {
            this.showControls();
            if (this._seekReadyCheck) this._afterInformationCloses(() => this._seekReadyCheck?.());
        }
    }

    _handleNextAction(action, event) {
        const state = this._nextPrompt;
        if (!state) return false;
        if (action === RemoteActions.BACK) return this._closeNextEpisode(false, event);
        if (state.closing) return true;
        const { nextCancel, nextPlay } = this._els;
        if (action === RemoteActions.OK) {
            (document.activeElement === nextPlay || document.activeElement === nextCancel
                ? document.activeElement : state.selected).click();
        } else if (event.key === 'Tab') {
            state.selected = document.activeElement === nextPlay ? nextCancel : nextPlay;
            state.selected.focus();
        } else if (action === RemoteActions.LEFT || action === RemoteActions.RIGHT) {
            const leading = document.documentElement?.dir === 'rtl' ? RemoteActions.RIGHT : RemoteActions.LEFT;
            state.selected = action === leading ? nextPlay : nextCancel;
            state.selected.focus();
        }
        return true;
    }

    getSleepCheckpoint() { return this._sleep?.checkpoint(); }

    checkSleep(ended = false) { return this._sleep?.check(ended) ?? true; }

    _renderSleep({ value, seconds, warning }) {
        const { sleepStatus, sleepText, sleepAnnouncement } = this._els;
        if (!sleepStatus || (value === 'off' && sleepStatus.hidden)) return;
        sleepStatus.hidden = value === 'off';
        sleepStatus.classList.toggle('vplayer__sleep--fullscreen', this._isFullscreen);
        sleepStatus.classList.toggle('vplayer__sleep--warning', !!warning);
        const text = value === 'off' ? '' : value === 'end' ? t('sleepEnd') :
            t(warning ? 'sleepWarning' : 'sleepRemaining', { time: formatters().elapsed(seconds) });
        if (sleepText.textContent !== text) sleepText.textContent = text;
        const announcement = warning ? t('sleepWarningAnnouncement') : '';
        if (sleepAnnouncement.textContent !== announcement) sleepAnnouncement.textContent = announcement;
    }

    stopExpiredRecovery(fullscreen = false) {
        this._isFullscreen = fullscreen;
        this._expireSleep();
    }

    dismissSleepNotice() {
        if (!this._sleepExpired) return;
        this._sleepExpired = false;
        this._removeKeyHandler();
        this._renderSleep({ value: 'off' });
    }

    _expireSleep() {
        this._onSleep?.();
        this.stop();
        if (this._accountCurrent?.() === false) return;
        this._sleepExpired = true;
        const { sleepStatus, sleepText, sleepBack, sleepAnnouncement } = this._els;
        if (!sleepStatus) return;
        sleepStatus.classList.toggle('vplayer__sleep--fullscreen', this._isFullscreen);
        sleepStatus.hidden = false;
        sleepText.textContent = sleepAnnouncement.textContent = t('sleepStopped');
        sleepBack.hidden = !this._isFullscreen;
        if (this._isFullscreen) {
            this._installKeyHandler();
            if (!document.hidden && !this._quick?.active && !this._information) sleepBack.focus();
        }
    }

    _isWebOSHttp() {
        return /^https?:\/\//i.test(this._activeLiveUrl ?? this._currentInfo?.url)
            && /web[o0]s/i.test(globalThis.navigator?.userAgent);
    }

    _retryLimit(code) {
        // On LG, a failed HTTP request can surface as a source error, even mid-stream.
        if (code === 4 && this._isWebOSHttp()) {
            const selected = (this._activeLiveOutput ?? this._currentInfo.liveOutput)?.format;
            if (!this._isLive || (selected ? selected === 'hls' : /\.m3u8(?:[?#]|$)/i.test(this._currentInfo.url))) {
                return WEBOS_RETRIES;
            }
        }
        return !code || code <= 2 ? MAX_RETRIES : 0;
    }

    cancelPendingRetry() {
        if (this._retryTimer === null && this._reopenAttempt === null) return;
        this._cancelRetry();
        this._retryOnOK = true;
        this._setPlaybackError(t('pausedRetry'), true);
    }

    _cancelRetry() {
        clearTimeout(this._retryTimer);
        this._retryTimer = null;
        this._reopenAttempt = null;
    }

    _maskReopen(masked) {
        this._els.root?.classList.toggle('vplayer--verifying-source', masked);
        if (masked) {
            this.closeStreamInformation();
            this.closeQuickSettings();
        }
    }

    _retrySource(count = true, useAlternate = false) {
        this._retryTimer = null;
        const info = this._currentInfo;
        const canReopen = () => this.isActive() && this._currentInfo === info &&
            !this._accessPending && !this._paused && !this._terminalFailure && !globalThis.document?.hidden && this._accountCurrent?.() !== false &&
            (!this._isLive || this._canResumeLive?.() !== false);
        if (!this.checkSleep() || !canReopen() || this._reopenAttempt) return;
        if (!useAlternate && !info.authorizeReopen) {
            this._reloadCurrentSource(count);
            return;
        }
        if (info.maskReopen) {
            this._maskReopen(true);
            info.onVerifySource?.(true);
        }
        const request = this._reopenAttempt = { restoreFocus: this._els.errorRetry?.hidden === false };
        if (this._els.errorText) {
            this._setPlaybackError(this._infoText('Checking playback access…', 'جارٍ التحقق من إمكانية التشغيل…'));
        }
        const reloadAdmittedSource = url => {
            if (info.maskReopen || info.onVerifySource || request.restoreFocus) this._reloadCurrentSource(count, url, request);
            else this._reloadCurrentSource(count, url);
        };
        const current = () => this._reopenAttempt === request && canReopen();
        const settle = decision => {
            if (!this.checkSleep() || !current()) return;
            this._reopenAttempt = null;
            if (useAlternate && decision.url) {
                const { format, reason, url } = decision;
                this._activeLiveOutput = { format, reason };
                this._activeLiveUrl = url;
                if (this._els.subtitle) this.setSubtitle(liveOutputLabel(this._activeLiveOutput,
                    globalThis.document?.documentElement?.lang?.startsWith('ar')));
                info.onAlternate?.(this._activeLiveOutput);
                if (!canReopen()) return;
                this._bindTracks(info);
                reloadAdmittedSource();
                return;
            }
            if (!useAlternate && (this._isLive ? decision.format : decision.allowed === true)) {
                reloadAdmittedSource(decision.url);
                return;
            }
            if (['family-protected', 'channel-unavailable'].includes(decision.reason) && !decision.retryable && info.onAccessDenied) {
                info.onAccessDenied();
                return;
            }
            const retryable = decision.retryable === true || (useAlternate && !decision.reason);
            const failure = decision.reason ?? 'channel-unavailable';
            this._terminalFailure = !retryable;
            this._retryOnOK = retryable;
            this._showLoading(false);
            const reason = useAlternate && !decision.reason ? t('playbackError') :
                liveOutputLabel({ reason: failure }, globalThis.document?.documentElement?.lang?.startsWith('ar'));
            const prompt = retryable ? this._infoText(' Press OK to retry.', ' اضغط OK لإعادة المحاولة.') : '';
            this._setPlaybackError(reason + prompt, retryable);
            this._afterInformationCloses(() => this._dispatchEvent('player:error', {
                retryable, outputFailure: decision.reason,
            }));
        };
        const admission = useAlternate ? info.resolveAlternate(current) :
            info.authorizeReopen(current, this._activeLiveOutput?.format);
        admission.then(settle, () => settle({ reason: 'catalogue-unavailable', retryable: true }));
    }

    _reloadCurrentSource(count, admittedUrl, admission) {
        if (count) this._infoRetries++;
        const info = this._currentInfo;
        const restoreFocus = this._isFullscreen &&
            (this._liveReleased || admission?.restoreFocus || this._els.errorRetry?.hidden === false);
        this._setPlaybackError();
        this._loadSource(admittedUrl ?? this._activeLiveUrl ?? info.url);
        if (this._currentInfo !== info) return;
        if (admission) {
            this._maskReopen(false);
            info.onVerifySource?.(false);
        }
        if (restoreFocus && this._currentInfo === info) this.showControls();
    }

    _handleError(timedOut = false) {
        const video = this._els.video;
        const code = video.error?.code;
        if (!this._currentInfo || this._liveReleased || this._terminalFailure || ((this._retryTimer !== null || this._reopenAttempt) && code !== 3)) return;
        if (code === 3) {
            timedOut = false;
            this._cancelRetry();
        }
        this._cancelStartup();
        this._syncPlayState(false);
        this._showLoading(false);

        this._clearCaptions();
        const eligible = timedOut ? WEBOS_RETRIES : this._retryLimit(code);
        this._terminalFailure = !eligible;
        const policy = this._retryPolicy ?? this._currentInfo.retry;
        const retryLimit = this._alternateUsed || policy === 'manual' ? 0 : policy === 'once' ? Math.min(eligible, 1) : eligible;
        let msg = timedOut ? t('playbackTimeout') : t('playbackError');
        if (timedOut) {
            this._retryOnOK = true;
            video.pause();
        }
        if (code === 2) msg = t('networkError');
        if (code === 3) msg = t('decodeError');
        if (code === 4) msg = t('videoLoadError');

        if (eligible && !this._isLive && !this._awaitingSeek && !video.seeking && (!this._reader || !this._pendingRestoreTime)) {
            this._savedTime = video.currentTime || this._savedTime;
        }
        if (this._paused) {
            this._retryOnOK = !!eligible;
            this._setPlaybackError(eligible ? t('pausedRetry') : msg, !!eligible);
            if (!eligible) this.closeQuickSettings();
            if (this._reader) this._dispatchEvent('player:interrupted');
            return;
        }
        if (this._retryCount < retryLimit && !this._information?.closing) {
            this._retryCount++;
            console.log(`[VideoPlayer] Retry ${this._retryCount}/${retryLimit}`);

            this._setPlaybackError(t('retrying', {
                reason: msg, attempt: formatters().number(this._retryCount), limit: formatters().number(retryLimit),
            }));

            const timer = setTimeout(() => {
                if (this._retryTimer === timer) this._retrySource();
            }, RETRY_DELAY);
            this._retryTimer = timer;
            if (this._reader) this._dispatchEvent('player:interrupted');
            return;
        }

        const status = video.error?.statusCode;
        const alternateEligible = (timedOut && !code) || code === 2;
        if (eligible && alternateEligible && status !== 401 && status !== 403 && policy !== 'manual' &&
            !this._alternateUsed && this._currentInfo.resolveAlternate && !this._information?.closing) {
            this._alternateUsed = true;
            this._setPlaybackError(liveOutputLabel({ reason: 'alternate-output' },
                globalThis.document?.documentElement?.lang?.startsWith('ar')));
            const timer = setTimeout(() => {
                if (this._retryTimer === timer) this._retrySource(true, true);
            }, RETRY_DELAY);
            this._retryTimer = timer;
            return;
        }

        // Non-recoverable or retries exhausted — show final error
        this._retryOnOK = eligible > 0;
        console.warn(`[VideoPlayer] Playback failed (code ${code})`);
        if (eligible) msg += '. ' + t('retryPrompt');
        this._setPlaybackError(msg, this._retryOnOK);
        this._afterInformationCloses(() =>
            this._dispatchEvent('player:error', { code, message: msg, retryable: this._retryOnOK }));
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
            const elapsed = this._formatTime(v.currentTime);
            this._els.timeCurrent.textContent = elapsed;
            this._els.progressTrack?.setAttribute?.('aria-valuenow', String(Math.max(0, Math.min(100, Math.round(pct)))));
            this._els.progressTrack?.setAttribute?.('aria-valuetext', elapsed);
        }
    }

    _resetTimeline() {
        this._lastTimeSec = -1;
        this._els.timeTotal.textContent = '--:--';
        this._els.timeCurrent.textContent = formatters().elapsed(0);
        this._els.progressTrack?.setAttribute?.('aria-valuenow', '0');
        this._els.progressTrack?.removeAttribute?.('aria-valuetext');
        this._els.progressFill.style.width = '0%';
    }

    _updateTimelineDuration() {
        if (!this.isActive() || this._isLive || !this._hasCurrentMediaSource()) return;
        const duration = this._els.video.duration;
        if (Number.isFinite(duration) && duration > 0) {
            this._els.timeTotal.textContent = this._formatTime(duration);
            this._updateProgress();
        } else {
            this._resetTimeline();
        }
    }

    _onMetadataReady() {
        if (!this.isActive() || this._retryOnOK || this._els.video.error) return;
        this._cancelRetry();
        this._tracks?.refresh();
        this._setPlaybackError();
        // A paused metadata-only load may not emit canplay until the first OK.
        if (this._paused) this._showLoading(false);
        if (this._reader) {
            this._updateTimelineDuration();
            this._restorePosition();
            return;
        }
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
        if (this._reader && !this._isFullscreen) return;
        this._els.overlay.classList.add('vplayer__overlay--visible');
        if (this._isPlaying && this._rafId === null) this._startProgressLoop();
        clearTimeout(this._overlayTimer);

        this._overlayTimer = null;
        if (this._isPlaying && !this._seekPause && this._policy.controls !== 'always' && !this._selectionActive &&
            !this._information && !this._quick?.active && !this._retryOnOK && !this._els.video.error && this._retryTimer === null) {
            this._overlayTimer = setTimeout(() => {
                this._overlayTimer = null;
                if (this._quick && this._els.overlay.contains?.(document.activeElement)) document.activeElement.blur();
                this._els.overlay.classList.remove('vplayer__overlay--visible');
                this._stopProgressLoop();
            }, this._policy.controls * 1000);
        }
    }

    _quickText(key) {
        const label = this._infoText(...QUICK_TEXT[key]);
        return key === 'previewTimed' || key === 'previewExtended' ? formatters().digits(label) : label;
    }

    _applyFit() {
        this._els.video.style.objectFit = this._previewFit ?? this._itemFit ?? this._policy.fit;
    }

    openQuickSettings() {
        if (!this._quick || this._quick.active || !this._reader.getSnapshot()?.ready ||
            !this.isActive() || !this._isFullscreen || this._selectionActive || this._nextPrompt || this._information ||
            this._informationSettlement || this._navigation.backRepairDelay?.() || this._terminalFailure ||
            this._liveWaiting || this._retryOnOK || this._els.video.error || document.hidden || this._accountCurrent?.() === false ||
            this._canOpenPlaybackLayer?.() === false) return false;

        const info = this._currentInfo;
        const language = document.documentElement.lang || 'en';
        const current = () => this._currentInfo === info && this.isActive() && this._isFullscreen &&
            !document.hidden && this._accountCurrent?.() !== false && this._reader.getSnapshot()?.ready;
        this._quick.open(this._els.root, this._els.overlay, {
            language, current,
            translate: key => this._quickText(key),
            rows: () => this._quickRows(language, current),
            information: () => this._informationText(this.getStreamInformation()),
            onClose: restoreFocus => {
                const complete = this._quickAfterClose;
                this._quickAfterClose = null;
                if (this._sleepExpired && !document.hidden) this._els.sleepBack?.focus();
                if (!current()) return;
                this._showOverlay();
                if (restoreFocus) {
                    this._focusRow = 1;
                    this._focusCol = this._getControlButtons().indexOf(this._els.quickButton);
                    this._updateFocus();
                }
                if (complete || this._seekReadyCheck) this._settleInformationEffects(complete);
            },
        });
        this._showOverlay();
        return true;
    }

    closeQuickSettings() {
        if (this._previewFit !== undefined) {
            this._previewFit = undefined;
            this._applyFit();
        }
        return this._quick?.close();
    }

    _bindTracks(info, itemAdapter) {
        this._tracks?.destroy();
        this._tracks = null;
        this._clearCaptions();
        if (!this._quick) return;
        let adapter = itemAdapter;
        try {
            adapter ??= this._createTrackAdapter?.(this._els.video, this._trackSourceFacts(info));
        } catch {
            // A missing adapter leaves the native track behavior intact.
        }
        this._tracks = new MediaTracks(adapter,
            () => this._currentInfo === info && !this._liveReleased &&
                this._accountCurrent?.() !== false && this._reader.getSnapshot()?.ready === true,
            () => {
                this._renderCaptions();
                this._quick.refresh();
            });
    }

    _trackSourceFacts(info) {
        return {
            live: !!info?.live,
            observedTransport: this._activeLiveUrl ? undefined : info?.observedTransport,
            requestedTransport: this._activeLiveOutput?.format,
        };
    }

    _syncTrackPreferences(snapshot) {
        this._tracks?.setPreferences(snapshot?.ready ? snapshot.effective : undefined,
            globalThis.document?.documentElement?.lang);
        this._renderCaptions();
    }

    _stopCaptionClock() {
        this._captionClockRunning = false;
        this._cancelPendingCaptionFrame();
    }

    _cancelPendingCaptionFrame() {
        this._captionFrame = null;
        this._cancelCaptionFrame?.();
        this._cancelCaptionFrame = null;
    }

    _scheduleCaptionFrame(video) {
        if (!this._captionClockRunning || video.paused || !this._tracks?.canDelay) {
            this._cancelPendingCaptionFrame();
            return;
        }
        if (this._captionFrame) return;
        const deliver = (_, frame) => {
            if (this._captionFrame !== deliver) return;
            this._captionFrame = this._cancelCaptionFrame = null;
            this._renderCaptions(frame?.mediaTime);
        };
        if (typeof video.requestVideoFrameCallback === 'function' && typeof video.cancelVideoFrameCallback === 'function') {
            this._captionFrame = deliver;
            const id = video.requestVideoFrameCallback(deliver);
            this._cancelCaptionFrame = () => video.cancelVideoFrameCallback(id);
        } else if (typeof globalThis.requestAnimationFrame === 'function' && typeof globalThis.cancelAnimationFrame === 'function') {
            this._captionFrame = deliver;
            const id = requestAnimationFrame(deliver);
            this._cancelCaptionFrame = () => cancelAnimationFrame(id);
        }
    }

    _clearCaptions() {
        this._stopCaptionClock();
        this._hideCaptionText();
    }

    _hideCaptionText() {
        const cue = this._els.captionText;
        if (cue?.textContent) {
            cue.hidden = true;
            cue.textContent = '';
        }
    }

    _renderCaptions(mediaTime) {
        const video = this._els.video;
        if (!video || video.error || video.ended || video.seeking || globalThis.document?.hidden ||
            this._retryOnOK || this._terminalFailure || this._accountCurrent?.() === false) {
            this._cancelPendingCaptionFrame();
            this._hideCaptionText();
            return;
        }
        this._scheduleCaptionFrame(video);
        const text = this._tracks?.captionText(Number.isFinite(mediaTime) ? mediaTime : video.currentTime);
        if (!text) {
            this._hideCaptionText();
            return;
        }
        if (!this._els.captionText) {
            const cue = this._els.captionText = document.createElement('div');
            cue.className = 'caption-text vplayer__captions';
            cue.dir = 'auto';
            this._els.root.append(cue);
        }
        const cue = this._els.captionText;
        if (cue.textContent !== text) cue.textContent = text;
        captionStyle(cue, this._reader.getSnapshot()?.effective);
        cue.hidden = false;
    }

    _trackLabel(track, index, language) {
        if (track.role === 'default') return this._quickText('sourceDefault');
        if (track.role === 'off') return this._quickText('off');
        const tag = languageTag(track.language);
        const parts = [
            this._quickText('track') + ' ' + formatters(language).number(index + 1),
            tag ? isolate(track.language) : this._quickText('unknown'),
        ];
        for (const flag of ['description', 'forced', 'sdh']) {
            if (track[flag] === true) parts.push(this._quickText(flag));
        }
        return parts.join(' · ');
    }

    _quickRows(language, current) {
        const t = key => this._quickText(key);
        const items = videoFitOptions(language);
        const detail = this._infoText(...videoFitText.help);
        const rows = [{
            id: 'fit', title: t('fit'), detail, items,
            value: this._itemFit ?? this._policy.fit,
            preview: value => {
                if (!current()) return { ok: false };
                this._previewFit = value;
                this._applyFit();
                return { ok: true };
            },
            cancelPreview: () => {
                if (current()) {
                    this._previewFit = undefined;
                    this._applyFit();
                }
            },
            confirm: value => {
                this._previewFit = undefined;
                this._itemFit = value;
                this._applyFit();
                return { ok: true };
            },
        }];
        if (this._saveFit) {
            let revision = this._reader.getSnapshot()?.revisions?.account;
            rows.push({
                id: 'default', title: t('defaultFit'), detail: t('defaultHelp'), items,
                value: this._policy.fit, initialValue: this._itemFit ?? this._policy.fit, confirmLabel: t('saveDefault'),
                confirm: async value => {
                    const result = await this._saveFit(value, revision);
                    if (current() && result?.error === 'conflict') revision = this._reader.getSnapshot()?.revisions?.account;
                    return result;
                },
            });
        }
        if (this._sleep) {
            const label = value => {
                const key = value === 'off' ? 'sleepOff' : value === 'end' ? 'sleepEnd' : 'sleepMinutes';
                return this._sleepLabel(key, value, language);
            };
            rows.push({
                id: 'sleep', title: this._sleepLabel('sleepTitle', 0, language),
                detail: this._sleepLabel('sleepSessionHelp', 0, language),
                value: this._sleep.value,
                items: sleepOptions.filter(value => !this._isLive || value !== 'end')
                    .map(value => ({ value, label: label(value) })),
                confirm: value => ({ ok: this.checkSleep() && this._sleep?.start(value, this._isLive) === true }),
            });
        }
        const info = this._currentInfo;
        const editor = info.liveEditor;
        if (editor) {
            const value = editor.value();
            const label = value => value === 'inherit' ? this._infoText('Use global', 'استخدم الإعداد العام')
                : value === 'hls' ? 'HLS (.m3u8)' : 'MPEG-TS (.ts)';
            rows.push({
                id: 'channel-output',
                title: this._infoText('Output for this channel', 'صيغة هذه القناة'),
                detail: this._infoText('Saved for the next tune.', 'يُحفظ للضبط التالي.'),
                items: [...new Set([...editor.options, value])].map(value => ({ value, label: label(value) })),
                value,
                confirm: value => current() ? editor.save(value) : { ok: false },
            });
            if (info.reopenLive && value !== info.savedChannelOutput) {
                const reopen = this._infoText('Reopen now', 'أعد الفتح الآن');
                rows.push({
                    id: 'reopen-live',
                    title: reopen,
                    detail: this._infoText('Reconnect using the saved output.', 'أعد الاتصال باستخدام الصيغة المحفوظة.'),
                    value: 'reopen',
                    items: [{ value: 'reopen', label: reopen }],
                    confirmLabel: reopen,
                    confirm: () => {
                        if (!current() || !this.checkSleep()) return { ok: false };
                        this.afterPlaybackLayersClose(() => {
                            if (current() && this.checkSleep()) info.reopenLive(value);
                        });
                        return { ok: true };
                    },
                });
            }
        }
        for (const kind of ['audio', 'captions']) {
            const tracks = this._tracks?.options(kind);
            if (!tracks) continue;
            rows.push({
                id: kind, dynamic: true, title: t(kind), detail: t('trackHelp'), value: tracks.selected,
                items: tracks.options.map((track, index) => ({
                    value: track.id,
                    label: this._trackLabel(track, index, language),
                })),
                confirm: value => ({ ok: current() && this._tracks.select(kind, value) }),
            });
        }
        if (this._tracks?.canDelay) {
            rows.push({
                id: 'caption-delay', dynamic: true, title: t('delay'), detail: t('delayHelp'), value: this._tracks.delay,
                items: captionDelays.map(value => ({
                    value,
                    label: (value > 0 ? '+' : '') + formatters(language).number(value / 1000) + (language.startsWith('ar') ? ' ث' : ' s'),
                })),
                confirm: value => ({ ok: current() && this._tracks.setDelay(value) }),
            });
        }
        return rows;
    }

    _sleepLabel(key, value, language) {
        return t(key, { minutes: Number.isFinite(value) ? formatters(language).number(value) : '' }, language);
    }

    openStreamInformation() {
        if (!this._reader?.getSnapshot()?.ready || !this.isActive() || !this._isFullscreen ||
            this._accountCurrent?.() === false || this._selectionActive || this._nextPrompt || this._quick?.active || this._information ||
            this._informationSettlement || this._retryOnOK || this._els.video.error ||
            this._canOpenPlaybackLayer?.() === false) return false;
        const { infoPanel, infoClose, infoTitle } = this._els;
        if (!infoPanel) return false;
        const state = this._information = { invoker: document.activeElement };
        state.unregister = this._navigation?.pushLayer(() => this._disposeInformation(state.restoreFocus ?? true));
        infoTitle.textContent = this._infoText('Stream information', 'معلومات البث');
        infoClose.textContent = this._infoText('Close', 'إغلاق');
        infoPanel.hidden = false;
        this._sampleInformation();
        state.timer = setInterval(() => this._sampleInformation(), 1000);
        infoClose.focus();
        this._showOverlay();
        return true;
    }

    closeStreamInformation(event, restoreFocus = false) {
        const state = this._information;
        if (!state || state.closing) return false;
        state.closing = true;
        this.cancelPendingRetry();
        state.restoreFocus = restoreFocus;
        clearInterval(state.timer);
        this._els.infoPanel.hidden = true;
        if (state.unregister) this._navigation.requestBack(event);
        else this._disposeInformation(restoreFocus);
        return true;
    }

    _cancelInformationSettlement() {
        clearTimeout(this._informationSettlement?.timer);
        this._informationSettlement = null;
    }

    _cancelInformationEffects() {
        this._cancelInformationSettlement();
        if (this._information) this._information.afterClose = null;
        this._quickAfterClose = null;
    }

    afterPlaybackLayersClose(complete) { this._afterInformationCloses(complete); }

    _afterInformationCloses(complete) {
        if (this._quick?.active) {
            this._quickAfterClose = complete;
            this.closeQuickSettings();
            return;
        }
        const state = this._information;
        if (state) {
            state.afterClose = complete;
            this.closeStreamInformation();
        } else if (this._informationSettlement) {
            this._informationSettlement.afterClose = complete;
        } else {
            const delay = this._navigation?.backRepairDelay?.() ?? 0;
            if (delay > 0) this._settleInformationEffects(complete, delay);
            else complete();
        }
    }

    _settleInformationEffects(afterClose, delay = this._navigation?.backRepairDelay?.() ?? 0) {
        const info = this._currentInfo;
        const settlement = this._informationSettlement = { afterClose };
        const finish = () => {
            if (this._informationSettlement !== settlement) return;
            this._informationSettlement = null;
            if (!this.isActive() || this._currentInfo !== info || this._accountCurrent?.() === false) return;
            settlement.afterClose?.();
            if (this._currentInfo === info) {
                this._focusRetry();
                this._seekReadyCheck?.();
            }
        };
        // Finish outside the popstate dispatch and leave time for a paired late native Back.
        if (delay > 0) settlement.timer = setTimeout(finish, delay);
        else Promise.resolve().then(finish);
    }

    _disposeInformation(restoreFocus = false) {
        const state = this._information;
        if (!state) return;
        if (!state.closing) this.cancelPendingRetry();
        clearInterval(state.timer);
        state.unregister?.();
        this._information = null;
        this._els.infoPanel.hidden = true;
        this._els.infoValues.textContent = '';
        if (restoreFocus && this.isActive()) {
            const col = this._getControlButtons().indexOf(state.invoker);
            if (col >= 0) {
                this._focusRow = 1;
                this._focusCol = col;
                this._updateFocus();
            } else this.showControls();
        }
        if (this.isActive()) this._showOverlay();
        if (state.afterClose || this._seekReadyCheck) this._settleInformationEffects(state.afterClose);
    }

    _infoText(english, arabic) {
        return globalThis.document?.documentElement?.lang?.startsWith('ar') ? arabic : english;
    }

    getStreamInformation() {
        if (!this.isActive() || this._accountCurrent?.() === false) return null;
        return streamInformation(this._els.video, this._currentInfo.observedTransport, this._infoRetries);
    }

    _sampleInformation() {
        const sample = this.getStreamInformation();
        if (!sample) {
            this.closeStreamInformation();
            return;
        }
        this._els.infoValues.textContent = this._informationText(sample);
    }

    _informationText(sample) {
        if (!sample) return '';
        const rows = [];
        const liveOutput = this._activeLiveOutput ?? this._currentInfo.liveOutput;
        if (liveOutput) {
            rows.push(liveOutputLabel(liveOutput, document.documentElement?.lang?.startsWith('ar')));
        }
        if (sample.transport) rows.push(this._infoText('Transport', 'النقل') + ' · ' + isolate(sample.transport.toUpperCase()));
        if (sample.width) rows.push(this._infoText('Dimensions', 'الأبعاد') + ' · ' + isolate(formatters().digits(sample.width + ' × ' + sample.height)));
        if (sample.buffer !== undefined) rows.push(this._infoText('Buffer', 'المخزون المؤقت') + ' · ' +
            formatters().decimal(sample.buffer) + this._infoText(' s', ' ث'));
        rows.push(this._infoText('Retries', 'إعادات المحاولة') + ' · ' + formatters().number(sample.retries));
        return rows.join('\n');
    }

    _setPlaybackError(message = '', offerRetry = false) {
        const { errorWrap, errorText, errorRetry } = this._els;
        if (message) errorText.textContent = message;
        errorWrap.classList.toggle('vplayer__error--active', !!message);
        if (errorRetry) errorRetry.hidden = !offerRetry;
        if (offerRetry) this._focusRetry();
    }

    _focusRetry() {
        const { errorRetry } = this._els;
        if (!errorRetry || errorRetry.hidden || !this.isActive() || !this._isFullscreen || this._accessPending || this._selectionActive ||
            this._nextPrompt || this._information || this._informationSettlement || this._quick?.active ||
            globalThis.document?.hidden || this._accountCurrent?.() === false) return false;
        errorRetry.focus();
        return true;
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
        return formatters().elapsed(sec);
    }

    _dispatchEvent(name, detail = {}) {
        if (!this._container) return;
        this._container.dispatchEvent(
            new CustomEvent(name, { detail, bubbles: true })
        );
    }
}

export default VideoPlayer;
