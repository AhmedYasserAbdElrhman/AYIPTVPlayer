import { familyText } from '../../i18n/FamilyText.js';
import { familyTarget } from '../../services/FamilyTargets.js';
import { formatters, isolate } from '../../i18n/formatters.js';
import { translate as t } from '../../i18n/translate.js';
import { mapRemoteEvent } from '../../input/RemoteKeyMapper.js';
import { RemoteActions } from '../../input/RemoteActions.js';
import Settings from '../../config/settings.js';
import { captureViewingWrite, viewingPrivacy } from '../../services/ViewingPrivacy.js';
import { accountScope, captureAccountGuard } from '../../services/AccountScope.js';
import { hasVerifiedLiveTs, liveOutputLabel } from '../../services/LiveOutputPolicy.js';
import LiveService from '../../api/LiveService.js';
import { discardSleepRecovery } from '../../services/PlaybackRecovery.js';
import { capturePlaybackReference } from '../../services/PlaybackReference.js';
import VideoPlayer from '../../components/VideoPlayer/VideoPlayer.js';
import SeriesService from '../../api/SeriesService.js';
import { familyCatalogue } from '../../api/FamilyCatalogue.js';
import { checkTitleMembership } from '../../services/TitleMembership.js';
import WatchHistoryService from '../../services/WatchHistoryService.js';
import WatchHistoryEntry from '../../models/WatchHistoryEntry.js';
import PlaybackProgressService from '../../services/PlaybackProgressService.js';
import ResumeAlert from '../../components/ResumeAlert/ResumeAlert.js';
import { validSleepCheckpoint } from '../../services/SleepTimer.js';
import { eligibleNextEpisode, playbackPolicy, resumePosition } from '../../services/PlaybackPolicy.js';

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

    constructor({ reader, navigation, liveSession, activatePending, saveFit, createTrackAdapter, family, membership } = {}) {
        this._family = family;
        this._titleMembership = membership;
        this._liveSession = liveSession;
        this._activatePending = activatePending;
        this._reader = reader;
        this._navigation = navigation;
        this._container = null;
        this._accountCurrent = captureAccountGuard();
        this._resumeAlert = new ResumeAlert(navigation);
        this._player = new VideoPlayer({
            reader, navigation, saveFit, createTrackAdapter,
            canOpenPlaybackLayer: () => !this._resumeAlert.isOpen() && !this._pendingLiveTune && !this._suspendedLiveTune,
            canResumeLive: () => !this._pendingLiveTune && !this._suspendedLiveTune,
            onSleep: () => this._stopForSleep(),
            onRemoteAction: (action, event) => this._resumeAlert.handleAction(action, event),
        });
        this._isDestroyed = false;
        this._resumeLive = false;
        this._pendingPrompt = null;
        this._rootEl = null;
        this._backHandler = e => this._goBack(e.detail?.input);
        this._channelUpHandler = () => this._prevEpisode();
        this._channelDownHandler = () => this._nextEpisode();
        this._automationEpoch = 0;
        this._interruptionHandler = () => {
            this._cancelNext();
            if (this._resumeAlert.isOpen()) this._cancelResume();
        };
        this._terminalHandler = event => {
            const resumeClose = this._resumeAlert.whenClosed();
            this._cancelResume();
            this._player.closeStreamInformation();
            this._player.closeQuickSettings();
            if (event.type !== 'player:ended' || !event.detail?.actual) {
                this._cancelNext();
                return;
            }
            if (!resumeClose) {
                this._offerNextEpisode();
                return;
            }
            const epoch = this._automationEpoch;
            const current = () => this.isAccountCurrent() && this._automationEpoch === epoch && !document.hidden;
            resumeClose.then(() => {
                if (!current()) return;
                this._player.afterPlaybackLayersClose(() => {
                    if (current()) this._offerNextEpisode();
                });
            });
        };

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
    async mount(container, streamInfo, recovery = false) {
        this._container = container;
        this._container.innerHTML = '<div class="player-page" id="player-page"></div>';

        const root = this._container.querySelector('#player-page');
        if (this._family || this._titleMembership && streamInfo?.contentType === 'episode') {
            this._familyMount = { interrupted: !!globalThis.document?.hidden };
        }
        await this._player.mount(root, () => !this._isDestroyed && this._accountCurrent());
        if (this._isDestroyed || !this._accountCurrent()) {
            this._player.destroy();
            return;
        }
        this._rootEl = root;
        if (this._titleMembership && !this._titleMembership.current() && !this._familyMount?.interrupted) {
            this._familyMount = null;
            return this._blockFamilyPlayback();
        }
        let verified;
        if (this._familyMount && (this._familyMount.interrupted || streamInfo?.contentType === 'catchup')) {
            if (!globalThis.document?.hidden) this._showLiveBlocked({ reason: 'family-checking' });
            do {
                verified = await this._verifyMountedFamilyMedia(streamInfo);
                if (!this.isAccountCurrent()) return;
                if (!verified) return this._blockFamilyPlayback();
            } while (this._familyMount?.interrupted);
            this._clearLiveStatus();
        }
        this._familyMount = null;
        if (!this._familyAllowed()) {
            this._showLiveBlocked({ reason: 'family-protected' });
            return;
        }
        if (streamInfo?.contentType === 'live' && this._reader && this._navigation) {
            this._unwatchBack = this._navigation.watchPage(() => {
                this._pendingLiveTune = null;
                this._suspendedLiveTune = null;
                this._player.cancelPendingRetry();
                return false;
            });
        }

        // Store episode list for next/prev navigation
        if (streamInfo?.contentType === 'episode' || streamInfo?.episodes?.length) {
            this._episodes = streamInfo.episodes || null;
            this._episodeIdx = streamInfo.episodeIdx || 0;
            this._season = streamInfo.season || '';
            this._seriesName = streamInfo.seriesName || streamInfo.title || '';
            this._seriesId = streamInfo.seriesId || '';
            this._seriesThumbnail = streamInfo.thumbnail || '';
        }

        if (streamInfo?.contentType === 'live' && this._liveSession) {
            if ((recovery && this._waitOnReturn()) || document.hidden) {
                this._suspendedLiveTune = { info: streamInfo, autoOnce: false };
                if (this._player.restoreSleepBeforeLive(streamInfo.sleepCheckpoint, true) && !document.hidden) {
                    this._offerLiveReturn();
                }
            } else {
                this._showLiveBlocked({ reason: 'channel-loading' });
                await this._prepareLivePlayback(streamInfo);
            }
            if (!this.isAccountCurrent()) return;
        } else if (streamInfo?.contentType === 'catchup') {
            this._transientArchive = true;
            const url = this._family ? verified?.url : streamInfo.archiveSource?.();
            if (!url) {
                this._showLiveBlocked({ reason: 'catchup-unavailable' });
                return;
            }
            this._preparePlayback({ ...streamInfo, url }, false, true, false);
        } else if (streamInfo) {
            this._resumeLive = streamInfo.contentType === 'live' && document.hidden;
            this._preparePlayback(streamInfo, !!streamInfo.episodes?.length, true);
        }

        if (streamInfo?.contentType === 'episode' && !this._episodes) {
            this._restoreEpisodeControls(streamInfo.contentId);
        }

        // Listen for VideoPlayer events
        root.addEventListener('player:back', this._backHandler);
        root.addEventListener('player:channel-up', this._channelUpHandler);
        root.addEventListener('player:channel-down', this._channelDownHandler);
        if (this._reader) {
            root.addEventListener('player:error', this._terminalHandler);
            root.addEventListener('player:ended', this._terminalHandler);
            root.addEventListener('player:interrupted', this._interruptionHandler);
        }

        this._startProgressTracking();
    }

    destroy({ continuingTitle } = {}) {
        if (this._titleMembership !== continuingTitle) this._titleMembership?.revoke();
        this._titleMembership = null;
        const mounted = this._familyMount;
        this._familyMount = null;
        mounted?.wake?.();
        this._familyLease?.release();
        this._isDestroyed = true;
        this._abortEpisodeSwitch();
        ++this._automationEpoch;
        this._unwatchBack?.();
        this._clearLiveStatus();
        this._cancelResume(true);
        this._stopProgressTracking();

        if (this._rootEl) {
            this._rootEl.removeEventListener('player:back', this._backHandler);
            this._rootEl.removeEventListener('player:channel-up', this._channelUpHandler);
            this._rootEl.removeEventListener('player:channel-down', this._channelDownHandler);
            this._rootEl.removeEventListener('player:error', this._terminalHandler);
            this._rootEl.removeEventListener('player:ended', this._terminalHandler);
            this._rootEl.removeEventListener('player:interrupted', this._interruptionHandler);
            this._rootEl = null;
        }
        this._player.destroy();
        if (this._container) this._container.innerHTML = '';
        this._container = null;
        this._episodes = null;
    }

    onHistoryBack() {
        if (!this._navigation && this._resumeAlert.dismiss()) return true;
        this._player.cancelSeekResume();
        this._abortEpisodeSwitch();
        return false;
    }

    _familyAllowed(target = this._family?.target) {
        return !this._family || this._family.access.allows(target) || this._familyLease?.allows(target) === true;
    }

    _familyLocked() {
        return this._family?.access.isLocked(this._family.target) === true;
    }

    _blockFamilyPlayback() {
        this._cancelNext();
        this._cancelResume();
        this._stopProgressTracking();
        this._familyLease?.release();
        this._progressKey = this._historyEntry = this._recoveryReference = null;
        this._pendingLiveTune = this._suspendedLiveTune = this._episodes = null;
        this._familyMedia = this._familyForeground = null;
        this._seriesName = this._seriesThumbnail = '';
        this._resumeLive = false;
        this._clearLiveStatus();
        this._player.stop();
        if (this._rootEl) this._showLiveBlocked({ reason: 'family-protected' });
    }

    onBackground() {
        this._titleMembership?.revoke();
        if (this._isDestroyed) return;
        if (this._familyMount) {
            this._familyMount.interrupted = true;
            return;
        }
        if (this._familyLocked()) return this._blockFamilyPlayback();
        this._cancelNext();
        this._cancelResume();
        if (this._familyMedia && this._player.isActive()) {
            this._familyForeground = {};
            this._player.setAccessPending(true);
        }
        if (!this._player.checkSleep(this._player.hasEndedVod())) return;
        this._suspendedLiveTune = this._pendingLiveTune ?? this._suspendedLiveTune;
        this._pendingLiveTune = null;
        if (this._player.pause() && this._progressKey?.startsWith('live:')) this._resumeLive = true;
        if ((this._resumeLive || this._suspendedLiveTune) && this._waitOnReturn()) this._player.releaseLiveSource();
        this._player.closeStreamInformation();
        this._player.closeQuickSettings();
        this._saveCurrentProgress(true);
    }

    onForeground() {
        if (this._familyMount) {
            this._familyMount.wake?.();
            return;
        }
        if (this._isDestroyed || !this._player.checkSleep(this._player.hasEndedVod())) return;
        if (this._familyForeground) return this._verifyForegroundMedia();
        return this._continueForeground();
    }

    _continueForeground() {
        if (this._suspendedLiveTune) {
            if (this._waitOnReturn()) this._offerLiveReturn();
            else this._continueLiveReturn();
        } else if (this._resumeLive) {
            if (this._waitOnReturn()) this._player.waitForLive();
            else this._player.resume();
            this._resumeLive = false;
        } else if (this._historyEntry && this._historyEntry.contentType !== 'live') {
            this._player.showControls();
        }
    }

    async _verifyMountedFamilyMedia(info) {
        const mount = this._familyMount;
        const alive = () => mount === this._familyMount && this.isAccountCurrent();
        while (alive()) {
            if (globalThis.document?.hidden) {
                await new Promise(resolve => { mount.wake = resolve; });
                mount.wake = null;
                continue;
            }
            mount.interrupted = false;
            const current = () => alive() && !mount.interrupted && !globalThis.document?.hidden;
            try {
                const media = this._familyMediaDescriptor(info);
                const verified = this._family ? await this._verifyFamilyMedia(media, current)
                    : await this._verifyEpisodeSwitch(media, current, undefined, false);
                if (!alive()) return null;
                if (!current()) continue;
                if (!verified) return null;
                const url = verified.source?.();
                if (info.contentType === 'catchup' && !url) return null;
                if (this._family) this._family = { ...this._family, target: verified.target };
                return { url };
            } catch {
                if (current()) return null;
            }
        }
        return null;
    }

    async _verifyForegroundMedia() {
        const view = this._familyForeground;
        const info = this._familyMedia;
        if (!info || view.checking) return;
        view.checking = true;
        const current = () => this._familyForeground === view && this._familyMedia === info &&
            this.isAccountCurrent() && this._player.isActive() && !globalThis.document?.hidden;
        try {
            const verified = this._family ? await this._verifyFamilyMedia(info, current)
                : await this._verifyEpisodeSwitch(info, current, undefined, false);
            if (!current()) return;
            if (!verified) return this._blockFamilyPlayback();
            if (this._family) this._family = { ...this._family, target: verified.target };
            this._familyForeground = null;
            this._player.setAccessPending(false);
            this._continueForeground();
        } catch {
            if (current()) this._blockFamilyPlayback();
        }
    }

    async _verifyFamilyMedia(info, current, signal) {
        const { access, target } = this._family;
        if (!current()) return null;
        if (info.contentType === 'catchup') {
            return info.admitArchive?.(current, candidate => candidate.id === target.id && this._familyAllowed(candidate));
        }
        if (info.contentType === 'live') {
            const session = this._liveSession?.();
            const active = () => current() && session === this._liveSession?.();
            const channel = await LiveService.getArchiveChannel(target.id, { session, current: active });
            const fresh = channel && familyTarget(access, 'live', channel);
            return fresh?.id === target.id && active() && this._familyAllowed(fresh) ? { target: fresh } : null;
        }
        if (info.contentType === 'movie') {
            const catalogue = await familyCatalogue(access, 'movie', current, { fresh: true });
            const entry = catalogue?.entries.get(target.id);
            return entry && current() && this._familyAllowed(entry.target) ? entry : null;
        }
        const sources = await SeriesService.getEpisodeAccess({ current, signal, seriesIds: [target.id] });
        const item = sources.get(target.id);
        const verified = item && familyTarget(access, 'series', item);
        const allowed = () => current() && verified?.id === target.id && this._familyAllowed(verified);
        if (!allowed()) return null;
        const episode = await SeriesService.getPlaybackEpisode(info, { current: allowed, signal });
        if (!episode || !allowed() || (info.extension && info.extension !== episode.extension)) return null;
        return { target: verified, episode };
    }

    async _verifyEpisodeSwitch(info, current, signal, useMembership = true) {
        const id = String(info.seriesId);
        const membership = useMembership && this._titleMembership
            ? await checkTitleMembership(this._titleMembership, 'series', id, current, signal) : undefined;
        if (!current() || membership === null) return null;
        if (!membership && this._family) return this._verifyFamilyMedia(info, current, signal);
        const access = accountScope()?.family ?? this._family?.access;
        const item = membership?.item ??
            (await SeriesService.getEpisodeAccess({ current, signal, seriesIds: [id] })).get(id);
        if (!item) return null;
        const target = familyTarget(access ?? {}, 'series', item);
        const allowed = () => current() && target.id === id && (!membership || membership.current()) &&
            (!access || !access.status().enabled || !access.isLocked(target));
        if (!allowed()) return null;
        try {
            const episode = await SeriesService.getPlaybackEpisode(info, { current: allowed, signal });
            if (episode && allowed() && (!info.extension || info.extension === episode.extension)) {
                return { episode, target, membership };
            }
        } catch { /* A rejected episode observation ends membership reuse. */ }
        if (current()) membership?.revoke();
        return null;
    }

    async _authorizeFamilyMediaReopen(info, decoderCurrent) {
        const current = () => decoderCurrent() && info === this._familyMedia && !this._familyForeground &&
            this.isAccountCurrent() && !globalThis.document?.hidden;
        try {
            const verified = this._family ? await this._verifyFamilyMedia(info, current)
                : await this._verifyEpisodeSwitch(info, current, undefined, false);
            if (!verified || !current()) return { reason: 'family-protected' };
            if (this._family) this._family = { ...this._family, target: verified.target };
            if (info.contentType === 'catchup') {
                const url = verified.source?.();
                return url ? { allowed: true, url } : { reason: 'family-protected' };
            }
            return { allowed: true };
        } catch {
            return { reason: 'catalogue-unavailable', retryable: true };
        }
    }

    _waitOnReturn() {
        return this._liveSession && this._reader?.getSnapshot().effective?.['live.onReturn'] === 'wait';
    }

    _offerLiveReturn() {
        const waiting = this._suspendedLiveTune;
        this._clearLiveStatus();
        const reconnect = () => {
            if (this._suspendedLiveTune === waiting) this._continueLiveReturn();
        };
        if (this._player.isActive()) this._player.waitForLive(reconnect);
        else this._showLiveBlocked({ reason: 'wait-for-ok', resume: true }, reconnect);
    }

    _continueLiveReturn() {
        const request = this._suspendedLiveTune;
        if (!request || document.hidden || !this.isAccountCurrent() || !this._player.checkSleep()) return;
        this._suspendedLiveTune = null;
        this._clearLiveStatus();
        if (!this._player.isActive()) this._showLiveBlocked({ reason: 'channel-loading' });
        return this._prepareLivePlayback(request.info, request.autoOnce, request.record, request.acceptedChannelOutput);
    }

    isAccountCurrent() { return !this._isDestroyed && this._accountCurrent(); }

    getDetailsFocus(previous) {
        const entry = this._historyEntry;
        if (!this._reader || entry?.contentType !== 'episode') return previous;
        return {
            season: String(entry.season),
            episodeId: String(entry.contentId),
            scrollTop: String(previous?.episodeId) === String(entry.contentId) ? previous.scrollTop : 0,
        };
    }

    getSleepCheckpoint() {
        return this._player.getSleepCheckpoint() ?? this._suspendedLiveTune?.info.sleepCheckpoint;
    }

    _stopForSleep() {
        this._familyLease?.release();
        discardSleepRecovery(this);
        this._cancelNext();
        this._cancelResume();
        this._pendingLiveTune = null;
        this._suspendedLiveTune = null;
        this._resumeLive = false;
        this._stopProgressTracking();
        this._progressKey = null;
        this._clearLiveStatus();
    }

    getFamilyRecoveryTarget() { return this._family?.target; }

    isRecoveryAllowed() {
        return !this._transientArchive && !this._familyLocked() && this._historyCurrent?.() !== false && this._progressCurrent?.() !== false;
    }

    getRecoveryState() {
        const pending = this._suspendedLiveTune?.info;
        if (pending?.liveReference && this.isAccountCurrent()) {
            const progressKey = 'live:' + pending.contentId;
            return { historyId: progressKey, progressKey, reference: pending.liveReference, currentTime: 0 };
        }
        const entry = this._historyEntry;
        if (!this._accountCurrent() || !entry || !this._player.isActive()) return null;
        if (this.getSleepCheckpoint()?.value === 'end' && this._player.hasEndedVod()) return null;
        return {
            historyId: entry.id,
            progressKey: this._progressKey,
            ...(this._recoveryReference && { reference: this._recoveryReference }),
            currentTime: entry.contentType === 'live' ? 0 : this._player.getRecoveryTime(),
            ...(entry.contentType === 'episode' && {
                episode: {
                    contentId: entry.contentId, season: entry.season, episodeIdx: entry.episodeIdx, episodeNumber: entry.episodeNumber,
                    ext: entry.url.match(/\.([a-z0-9]+)$/i)?.[1],
                },
            }),
        };
    }

    // ─── Watch History ────────────────────────────────────────

    _recordHistory(streamInfo, historyCurrent) {
        if (!this._accountCurrent() || !streamInfo?.contentId) return;

        const entry = WatchHistoryEntry.fromPlayRequest(streamInfo);
        const scope = accountScope();
        this._recoveryReference = scope && capturePlaybackReference(entry, scope.capture(), Settings);
        this._historyCurrent = historyCurrent ?? captureViewingWrite('history', entry.id);
        this._historyEntry = entry;
        this._progressKey = entry.getProgressKey();
        this._progressCurrent = captureViewingWrite('progress', this._progressKey);
        if (this._historyCurrent()) WatchHistoryService.add(entry, this._accountCurrent);
    }

    // ─── Resume Alert ─────────────────────────────────────────

    async _prepareLivePlayback(info, autoOnce = false, record = true, acceptedChannelOutput) {
        if (globalThis.document?.hidden || this._familyForeground || !this.isAccountCurrent() ||
            !this._player.checkSleep() || !this._familyAllowed()) return;
        if (info.sleepCheckpoint && !validSleepCheckpoint(info.sleepCheckpoint, Date.now(), true)) {
            this._clearLiveStatus();
            this._player.stopExpiredRecovery(true);
            return;
        }
        const session = this._liveSession();
        const historyCurrent = info.historyCurrent ?? captureViewingWrite('history', 'live:' + info.contentId);
        info = { ...info, historyCurrent };
        const request = this._pendingLiveTune = { info, autoOnce, record, acceptedChannelOutput };
        if (!record) {
            this._player.cancelPendingRetry();
            this._player.pause();
        }
        if (this._family && this._player.isActive()) this._player.setAccessPending(true);
        const current = () => this._pendingLiveTune === request &&
            this.isAccountCurrent() && this._liveSession() === session && !globalThis.document?.hidden && this._familyAllowed();
        const allowChannel = this._family ? channel => this._familyAllowed(
            familyTarget(this._family.access, 'live', channel)) : undefined;
        const result = await LiveService.getPlaybackChannel(info.contentId, { session, current, allowChannel });
        if (!current() || !this._player.checkSleep()) return;
        const snapshot = this._reader.getSnapshot();
        const selection = { session, output: snapshot.saved?.['live.output'], autoOnce, acceptedChannelOutput,
            tsVerified: hasVerifiedLiveTs(this._reader), allowChannel,
            alternate: snapshot.effective?.['live.alternate'] === true };
        if (this._family && result.channel) {
            const target = familyTarget(this._family.access, 'live', result.channel);
            if (target.id !== this._family.target.id || !this._familyAllowed(target)) {
                return this._blockFamilyPlayback();
            }
            this._family = { ...this._family, target };
        }
        const output = result.channel ? LiveService.resolvePlayback(result.channel, {
            ...selection, current: () => current() && snapshot.ready,
        }) : result;
        this._pendingLiveTune = null;
        this._clearLiveStatus();
        if (!output.url) {
            if (this._family && output.reason === 'channel-unavailable') return this._blockFamilyPlayback();
            if (!record || this._family) this._player.stop();
            let offered = true;
            this._showLiveBlocked(output, () => {
                if (!offered || !this.isAccountCurrent() || this._liveSession() !== session) return;
                offered = false;
                this._clearLiveStatus();
                this._showLiveBlocked({ reason: 'channel-loading' });
                return this._prepareLivePlayback(info, true, record, acceptedChannelOutput);
            });
            return;
        }
        this._resumeLive = false;
        this._preparePlayback({
            ...info, url: output.url, observedTransport: undefined,
            liveOutput: { format: output.format, reason: output.reason },
            savedChannelOutput: acceptedChannelOutput ?? output.editor?.value(),
            channelNavigation: () => false,
            liveEditor: output.editor,
            reopenLive: acceptedChannelOutput => this._prepareLivePlayback({
                ...info, sleepCheckpoint: this._player.getSleepCheckpoint(),
            }, false, false, acceptedChannelOutput),
            authorizeReopen: (current, format) => LiveService.checkReopen(info.contentId, {
                session, output: format ?? output.format, tsVerified: selection.tsVerified, allowChannel,
                current: () => current() && this.isAccountCurrent() && this._familyAllowed() && this._liveSession() === session,
            }),
            ...(output.alternate && { resolveAlternate: current => LiveService.resolveAlternate(info.contentId, {
                ...selection, current: () => current() && this.isAccountCurrent() && this._familyAllowed() && this._liveSession() === session,
            }, output.format) }),
        }, false, true, record);
    }

    _showLiveBlocked(output, useAuto) {
        const arabic = document.documentElement?.lang?.startsWith('ar');
        const panel = this._liveStatus = document.createElement('section');
        panel.className = 'player-page__live-status';
        const message = document.createElement('p');
        message.setAttribute('role', 'status');
        message.textContent = output.reason === 'family-protected' ? familyText('protectedItem')
            : output.reason === 'family-checking' ? familyText('busy')
                : output.reason === 'catchup-unavailable' ? t('guideArchiveUnavailable') : liveOutputLabel(output, arabic);
        const back = document.createElement('button');
        back.type = 'button';
        back.textContent = arabic ? 'رجوع' : 'Back';
        back.addEventListener('click', () => this._goBack());
        const card = document.createElement('div');
        card.className = 'player-page__status-card';
        const actions = document.createElement('div');
        actions.className = 'player-page__status-actions';
        actions.append(back);
        card.append(message, actions);
        panel.append(card);
        let auto;
        if (output.autoAvailable || output.resume) {
            auto = document.createElement('button');
            auto.type = 'button';
            auto.textContent = output.resume ? t('liveReconnect') : arabic ? 'استخدم تلقائي لهذه المرة' : 'Use Auto once';
            auto.addEventListener('click', useAuto);
            actions.append(auto);
        }
        this._rootEl.append(panel);
        (output.resume ? auto : back).focus();
        this._liveStatusKey = event => {
            const action = mapRemoteEvent(event);
            if (action === RemoteActions.BACK) this._goBack(event);
            else if (action === RemoteActions.OK && !event.repeat) {
                const focused = document.activeElement;
                if (focused === back || focused === auto) focused?.click();
            }
            else if (auto && [RemoteActions.UP, RemoteActions.DOWN, RemoteActions.LEFT, RemoteActions.RIGHT].includes(action)) {
                (document.activeElement === auto ? back : auto).focus();
            } else return;
            event.preventDefault();
        };
        document.addEventListener('keydown', this._liveStatusKey);
    }

    _clearLiveStatus() {
        if (!this._liveStatus) return;
        document.removeEventListener('keydown', this._liveStatusKey);
        this._liveStatus.remove();
        this._liveStatus = null;
    }

    _displaySubtitle(info) {
        const subtitle = info.subtitle || '';
        if (info.contentType === 'live' && subtitle === 'Live') return t('liveBadge');
        const locale = formatters();
        if (info.contentType !== 'episode' || info.season == null) return /^\d{4}$/.test(subtitle) ? locale.digits(subtitle) : subtitle;
        const prefix = 'S' + info.season + ' · ';
        const text = Object.prototype.hasOwnProperty.call(info, 'episodeTitle') ? info.episodeTitle :
            (subtitle.startsWith(prefix) ? subtitle.slice(prefix.length) : subtitle);
        const number = info.episodeNumber ?? ((info.episodeIdx ?? 0) + 1);
        const episode = text || t('episode', { number: locale.digits(number) });
        return t('seasonShort', { number: locale.digits(info.season) }) + ' · ' + isolate(episode);
    }

    _familyMediaDescriptor(info) {
        return {
            contentType: info.contentType, contentId: info.contentId, season: info.season, seriesId: info.seriesId,
            extension: typeof info.url === 'string' ? info.url.match(/\.([a-z0-9]+)$/i)?.[1] : undefined,
            admitArchive: info.admitArchive,
        };
    }

    _preparePlayback(info, episodes, initial = false, record = true) {
        if (!this._familyAllowed() || (this._family && globalThis.document?.hidden)) return;
        if (this._family && !this._familyLease?.allows(this._family.target)) {
            this._familyLease = this._family.access.beginPlayback(this._family.target);
            if (!this._familyLease) return;
        }
        const protectedItem = this._familyLocked();
        this._cancelNext();
        if (!this._player.checkSleep()) return;
        if (info.sleepCheckpoint && !validSleepCheckpoint(info.sleepCheckpoint, Date.now(), info.contentType === 'live')) {
            this._player.stopExpiredRecovery(true);
            return;
        }
        this._cancelResume();
        this._activatePending?.();
        if (record) this._recordHistory(info, info.historyCurrent);
        if (!this._reader && initial && !info.startPaused) this._showResumeAlertIfNeeded();
        const media = this._family || this._titleMembership && info.contentType === 'episode'
            ? this._familyMediaDescriptor(info) : null;
        this._familyMedia = media;
        this._player.load({
            url: info.url,
            title: protectedItem ? familyText('protectedItem')
                : info.title || info.seriesName || t(info.contentType === 'episode' ? 'seriesTitle' : info.contentType === 'live' ? 'live' : 'movie'),
            subtitle: protectedItem ? '' : this._displaySubtitle(info),
            mode: 'fullscreen',
            live: info.contentType === 'live',
            episodes,
            startPaused: info.startPaused,
            startTime: info.startTime,
            sleepCheckpoint: info.sleepCheckpoint,
            observedTransport: info.observedTransport,
            liveOutput: info.liveOutput,
            authorizeReopen: media && !info.liveOutput && info.contentType !== 'live'
                ? current => this._authorizeFamilyMediaReopen(media, current) : info.authorizeReopen,
            maskReopen: !!media,
            onAccessDenied: media ? () => this._blockFamilyPlayback() : undefined,
            resolveAlternate: info.resolveAlternate,
            liveEditor: info.liveEditor,
            savedChannelOutput: info.savedChannelOutput,
            reopenLive: info.reopenLive,
            channelNavigation: info.channelNavigation,
        });
        if (this._reader && !info.startPaused && ['movie', 'episode'].includes(info.contentType)) {
            this._prepareResume();
        }
    }

    _cancelResume(destroy = false) {
        this._resumeAttempt = null;
        this._releaseSeekReady?.();
        this._releaseSeekReady = null;
        if (this._pendingPrompt) {
            this._rootEl?.removeEventListener('canplay', this._pendingPrompt, { capture: true });
            this._pendingPrompt = null;
        }
        if (destroy) this._resumeAlert.destroy();
        else this._resumeAlert.dismiss();
        if (this._reader) this._player.holdControls(false);
    }

    _prepareResume() {
        if (!this._progressKey || document.hidden || viewingPrivacy().hideRecent) return;
        const snapshot = this._reader.getSnapshot();
        if (!snapshot?.ready) return;
        const policy = playbackPolicy(snapshot.effective);
        if (policy.resume === 'start-over') return;
        const progress = PlaybackProgressService.get(this._progressKey);
        if (resumePosition(progress) === null) return;
        const attempt = this._resumeAttempt = {};
        const current = () => this.isAccountCurrent() && this._progressCurrent?.() !== false &&
            this._resumeAttempt === attempt && !document.hidden && !viewingPrivacy().hideRecent;
        this._releaseSeekReady = this._player.onSeekReady(async (duration, ranges) => {
            if (!current()) return;
            const position = resumePosition(progress, duration, ranges);
            if (position === null) return;
            if (policy.resume === 'auto' && !this._player.seekTo(position, { exact: true })) return;
            this._releaseSeekReady();
            this._releaseSeekReady = null;
            if (policy.resume === 'auto') return;

            const resumePlaying = policy.prompt === 'until-answered' && this._player.isPlaying();
            this._player.holdControls(true);
            if (policy.prompt === 'until-answered') this._player.pause();
            const resume = await this._resumeAlert.show(this._rootEl, position, policy.prompt);
            if (!current()) return;
            this._resumeAttempt = null;
            if (resume) this._player.seekTo(position, { exact: true });
            this._player.holdControls(false);
            if (resumePlaying && this._player.checkSleep()) this._player.resume();
            this._player.showControls();
        });
    }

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
        if (!this._accountCurrent() || !this._progressKey || this._progressCurrent?.() === false) return;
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
        if (!this._familyAllowed()) return;
        try {
            const info = await SeriesService.getInfo(this._seriesId);
            const playing = this._historyEntry;
            if (!this.isAccountCurrent() || !this._familyAllowed() || String(playing?.contentId) !== String(contentId)) return;
            const episodes = info?.episodes?.[this._season];
            const index = episodes?.findIndex(ep => String(ep.id) === String(contentId)) ?? -1;
            if (index < 0) return;
            this._episodes = episodes;
            this._episodeIdx = index;
            const episode = episodes[index];
            const title = episode.title || episode.name;
            const number = episode.episode_num ?? episode.sort;
            if (!this._familyLocked() && (title || number != null)) {
                this._player.setSubtitle(this._displaySubtitle({
                    contentType: 'episode', season: this._season, subtitle: playing.meta,
                    episodeNumber: number ?? playing.episodeNumber, episodeIdx: index,
                    ...(title && { episodeTitle: title }),
                }));
            }
            this._player.setEpisodeNavigation(true);
        } catch {
            // The current episode can play even when the season is unavailable.
        }
    }

    _abortEpisodeSwitch() {
        const request = this._familyEpisodeRequest;
        this._familyEpisodeRequest = null;
        request?.controller.abort();
    }

    _cancelNext() {
        this._abortEpisodeSwitch();
        ++this._automationEpoch;
        this._player.invalidateNextEpisode();
    }

    _offerNextEpisode() {
        const snapshot = this._reader?.getSnapshot();
        const active = this._historyEntry;
        const epoch = this._automationEpoch;
        const next = () => eligibleNextEpisode(this._episodes, this._episodeIdx, active?.contentId, this._season);
        const episode = next();
        const mode = () => {
            const prefs = this._reader.getSnapshot();
            return prefs?.ready ? playbackPolicy(prefs.effective).nextEpisode : 'off';
        };
        if (!snapshot?.ready || active?.contentType !== 'episode' || !episode) return;
        const offeredMode = mode();
        if (offeredMode === 'off') return;
        const current = () => this.isAccountCurrent() && this._automationEpoch === epoch &&
            this._historyEntry === active && next() === episode && mode() === offeredMode && this._familyAllowed();
        this._saveCurrentProgress(true);
        this._player.openNextEpisode({ current, auto: offeredMode === 'auto', play: () => this._nextEpisode() });
    }

    _prevEpisode() {
        if (this._family && !this._family.access.allows(this._family.target)) return;
        if (!this._episodes || this._episodeIdx <= 0 || !this.isAccountCurrent() || !this._player.checkSleep()) return;
        if (this._family || this._titleMembership) return this._loadEpisode(this._episodes[this._episodeIdx - 1]);
        this._stopProgressTracking();
        this._episodeIdx--;
        return this._loadEpisode(this._episodes[this._episodeIdx]);
    }

    _nextEpisode() {
        if (!this._episodes || this._episodeIdx >= this._episodes.length - 1 || !this.isAccountCurrent() ||
            !this._familyAllowed() || !this._player.checkSleep()) return;
        if (this._family || this._titleMembership) {
            const next = eligibleNextEpisode(this._episodes, this._episodeIdx, this._historyEntry?.contentId, this._season);
            return next && this._loadEpisode(next);
        }
        this._stopProgressTracking();
        this._episodeIdx++;
        return this._loadEpisode(this._episodes[this._episodeIdx]);
    }

    async _loadEpisode(episode) {
        if (!this.isAccountCurrent() || !episode || !this._familyAllowed()) return;
        let extension = episode.container_extension || 'mp4';
        if (this._family || this._titleMembership) {
            if (this._familyForeground || globalThis.document?.hidden) return;
            const old = this._historyEntry;
            const contentId = String(episode.id);
            const pending = this._familyEpisodeRequest;
            if (pending?.contentId === contentId && pending.from === old) return;
            pending?.controller.abort();
            const controller = new AbortController();
            const request = this._familyEpisodeRequest = { contentId, from: old, controller };
            const current = () => this._familyEpisodeRequest === request && this._historyEntry === old &&
                this.isAccountCurrent() && !this._familyForeground && !globalThis.document?.hidden && this._familyAllowed();
            let verified;
            try {
                verified = await this._verifyEpisodeSwitch({
                    contentType: 'episode', seriesId: this._seriesId, season: this._season, contentId,
                }, current, controller.signal);
                if (!verified || !current() || !this._player.checkSleep() || !current() ||
                    verified.membership && !verified.membership.current()) return;
            } catch {
                return; // Keep the active episode and its tracking on failed verification.
            } finally {
                if (this._familyEpisodeRequest === request) this._familyEpisodeRequest = null;
            }
            const { episode: fresh, target } = verified;
            this._stopProgressTracking();
            if (this._family) this._family = { ...this._family, target };
            episode = fresh.episode;
            this._episodes = fresh.episodes;
            this._episodeIdx = fresh.index;
            extension = fresh.extension;
        }
        const ext = this._family || this._titleMembership || SUPPORTED_EXT.has(extension) ? extension : 'mp4';
        const url = SeriesService.getEpisodeUrl(episode.id, ext);
        const epTitle = episode.title || episode.name;

        this._preparePlayback({
            url,
            title: this._seriesName,
            subtitle: epTitle ? 'S' + this._season + ' · ' + epTitle : '',
            episodeTitle: epTitle,
            episodeNumber: episode.episode_num ?? episode.sort,
            contentId: String(episode.id),
            contentType: 'episode',
            seriesId: this._seriesId,
            seriesName: this._seriesName,
            season: this._season,
            episodeIdx: this._episodeIdx,
            thumbnail: this._seriesThumbnail,
        }, true);

        this._startProgressTracking();
    }

    // ─── Navigation ─────────────────────────────────────────

    _goBack(event) {
        if (this._familyEpisodeRequest) this._cancelNext();
        if (this._unwatchBack) {
            this._pendingLiveTune = null;
            this._suspendedLiveTune = null;
            this._player.cancelPendingRetry();
            this._navigation.requestBack(event);
        } else if (this._navigation) this._navigation.requestBack(event);
        else window.history.back();
    }
}

export default PlayerPage;
