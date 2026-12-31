import CategorySidebar from '../../components/FamilyPrompt/CategorySidebar.js';
import { familyCatalogue } from '../../api/FamilyCatalogue.js';
import { familyTarget } from '../../services/FamilyTargets.js';
import { familyText } from '../../i18n/FamilyText.js';
import { admitFamilyItem, toggleFamilyLock } from '../../components/FamilyPrompt/familyAdmission.js';
import { catalogueFreshness } from '../../services/NetworkPreferences.js';
import LiveGuide from './LiveGuide.js';
import { LiveTimeline } from './LiveTimeline.js';
import { mountLiveLayout } from './LiveLayout.js';
import { allowsArtwork, initialCategory, lockedCategory, projectCatalogue, recentlyAdded } from '../../services/BrowsePolicy.js';
import { countLabel, translate as t } from '../../i18n/translate.js';
import { formatters, isRtl } from '../../i18n/formatters.js';
import { hasVerifiedLiveTs, liveOutputLabel } from '../../services/LiveOutputPolicy.js';
import { layoutMetrics } from '../../utils/LayoutMetrics.js';
import WebOSBackHandler from '../../utils/WebOSBackHandler.js';
import Settings from '../../config/settings.js';
import { validSleepCheckpoint } from '../../services/SleepTimer.js';
import { capturePlaybackReference, isMediaId, matchesPlaybackReference, resolvePlaybackReference } from '../../services/PlaybackReference.js';
import { captureViewingWrite, viewingPrivacy } from '../../services/ViewingPrivacy.js';
import { accountScope, captureAccountGuard } from '../../services/AccountScope.js';
import TemplateEngine from '../../utils/templateEngine.js';
import { mapRemoteEvent } from '../../input/RemoteKeyMapper.js';
import { RemoteActions } from '../../input/RemoteActions.js';
import LiveService from '../../api/LiveService.js';
import VideoPlayer from '../../components/VideoPlayer/VideoPlayer.js';
import ImageCache from '../../utils/ImageCache.js';
import VirtualList from '../../components/VirtualList/VirtualList.js';
import { EVENTS, PAGES } from '../../config/AppConstants.js';
import WatchHistoryEntry from '../../models/WatchHistoryEntry.js';
import WatchHistoryService from '../../services/WatchHistoryService.js';
import FavouritesService from '../../services/FavouritesService.js';

/**
 * LiveTV Page — LG WebOS TV
 *
 * Layout: [Sidebar 340px] [Channels 480px] [Player and controls]
 *
 * CRITICAL PERF RULES:
 *  1. Images: NEVER set img.src on creation. data-src + IntersectionObserver only
 *  2. Channels: VirtualList — only visible rows in DOM
 *  3. Fullscreen: CSS class on player-slot (position:fixed) — NO DOM moves
 *  4. Focus: direct className assignment, no transitions
 *  5. Category switch: pre-built Map, O(1) lookup
 *  6. Search: debounced, pre-lowered name cache
 *
 * Navigation regions:
 *  0 = Back button
 *  1 = Category search (highlight only, OK opens keyboard)
 *  2 = Sidebar list
 *  3 = Channel search (highlight only, OK opens keyboard)
 *  4 = Channel list (VirtualList)
 *  5 = Fullscreen button
 *  6 = Stop button
 *  7 = Use Auto once
 *  8 = Channel guide
 *  9 = Refresh now and next
 * 10 = Channel lock
 * 11 = Inline category selector
 * 12 = Cinematic navigation
 */

const ALL_CAT_ID = '__all__';
const LAST_WATCHED_CAT_ID = '__last_watched__';
const RECENT_CAT_ID = '__recent__';
const FAV_CAT_ID = '__favourites__';
const SEARCH_DELAY = 200;
const CH_COLUMNS = 1;    // single column
const CH_BUFFER = 3;    // extra rows above/below viewport

class LiveTVPage {
    static PAGE_ID = 'livetv';

    constructor(metrics = layoutMetrics(), reader, liveSession, activatePending, saveFit, createTrackAdapter, browse, guideContext, family, playlist, xtreamLive = LiveService, appStyle) {
        this._appStyle = appStyle;
        this._playlist = playlist;
        this._xtreamLive = xtreamLive;
        this._family = family?.access;
        this._categorySidebar = new CategorySidebar('live', family,
            () => this._region === 2 && this.isAccountCurrent() && this._visCatEls[this._catIdx],
            change => this._updateFamilyLock(change));
        this._familyPrompt = family?.prompt;
        this._browse = browse;
        this._guideContext = guideContext;
        this._activatePending = activatePending;
        this._reader = reader;
        this._liveSession = liveSession;
        this._metrics = metrics;
        this._accountCurrent = captureAccountGuard();
        this._container = null;
        this._keyHandler = this._onKey.bind(this);
        this._clockTimer = null;
        this._el = {};

        // Focus
        this._region = 2;
        this._catIdx = 0;
        this._chIdx = 0;
        this._prev = null;
        this._browseInput = { focus: 0, categorySearch: 0, channelSearch: 0 };
        this._inputActive = false;

        // Data
        this._cats = [];
        this._allStreams = [];
        this._catStreams = [];
        this._viewStreams = [];
        this._activeCat = ALL_CAT_ID;
        this._playingId = null;
        this._isFS = false;     // fullscreen state

        // Indexes
        this._byCat = new Map();
        this._streamById = new Map();
        this._recentList = [];
        this._lastWatchedList = [];
        this._favChannelList = [];
        this._nameLC = new Map();
        this._catNameLC = [];
        this._favChangedHandler = null;

        // DOM arrays
        this._catEls = [];
        this._visCatEls = [];
        this._resumeLive = false;

        // Search
        this._catQ = '';
        this._chQ = '';
        this._searchTid = null;

        // Components
        this._player = new VideoPlayer({
            reader, saveFit, createTrackAdapter, navigation: reader ? WebOSBackHandler : undefined,
            canOpenPlaybackLayer: () => !this._tuneRequest,
            canResumeLive: playlist ? () => this.isAccountCurrent() && this._familyCanPlay(this._guidePlaying) : undefined,
            onSleep: () => this._clearPlaybackState(true),
        });
        this._vlist = null;   // VirtualList instance
        this._imgObs = null;   // IntersectionObserver for lazy images
        this._destroyed = false;
    }

    /* ═══════════════ LIFECYCLE ═══════════════ */

    async mount(container, restoreState, recoveryReference = null, sleepCheckpoint, unavailable, selectedChannel) {
        this._restoreSleep = sleepCheckpoint;
        this._container = container;
        this._restoreState = restoreState || null;
        this._recoveryReference = recoveryReference;
        await TemplateEngine.load('pages/livetv/livetv.html', container, () => this._container === container && !this._destroyed && this._accountCurrent());
        if (this._container !== container || this._destroyed || !this._accountCurrent()) return;
        this._container.tabIndex = -1;
        this._container.style.outline = 'none';

        this._cache();
        if (this._appStyle) {
            this._nav = mountLiveLayout(container, this._appStyle, this._el, {
                playlist: Boolean(this._playlist),
                canVisit: target => this.isAccountCurrent() && !this._isFS &&
                    (target !== PAGES.SETTINGS || !this.isPreviewActive()),
                open: () => this._openCategories(),
                step: delta => this._stepCategory(delta),
            });
        }
        this._mountGuide();
        this._bind();
        this._clockStart();
        this._setupImgObserver();

        this._focusTo(0, 0);
        const inputAtOpen = { ...this._browseInput };

        // Player mounts inside the panel slot
        await this._player.mount(this._el.playerMount, () => !this._destroyed && this._accountCurrent());
        if (this._destroyed || !this._accountCurrent()) return;
        this._el.count.textContent = t('loadingChannels');
        if (this._playlist) {
            this._playlistOpening = { unavailable, selectedChannel, inputAtOpen };
            const loading = this._loadPlaylistOpening();
            if (selectedChannel) await loading;
        } else {
            this._loadData(unavailable, inputAtOpen);
        }
    }

    async _loadPlaylistOpening() {
        const opening = this._playlistOpening;
        if (!opening || opening.attempt || !this.isAccountCurrent() || globalThis.document?.hidden) return;
        const attempt = opening.attempt = {};
        try {
            let mayFocusReconnect = false;
            const loaded = await this._loadData(opening.unavailable, opening.inputAtOpen, restoreFocus => {
                mayFocusReconnect = restoreFocus;
            });
            if (opening.attempt !== attempt || !this.isAccountCurrent() || globalThis.document?.hidden) return;
            this._playlistOpening = null;
            if (!loaded || !opening.selectedChannel) return;
            const { selectedChannel } = opening;
            const intent = typeof selectedChannel === 'object' ? selectedChannel : null;
            const stream = this._streamById.get(String(intent?.id ?? selectedChannel));
            if (stream && !intent) await this._activateChannel(stream, true);
            if (stream && intent?.automatic && !this._familyLocked(stream) &&
                (!intent.sleep || validSleepCheckpoint(intent.sleep, Date.now(), true))) {
                this._returnTune = { stream, fullscreen: intent.fullscreen, sleep: intent.sleep };
                if (this._waitOnReturn()) this._offerReturnedTune({ reason: 'wait-for-ok' }, mayFocusReconnect);
                else await this._resumeReturnedTune(mayFocusReconnect);
            }
        } finally {
            if (opening.attempt === attempt) opening.attempt = null;
        }
    }

    destroy() {
        this._familyLease?.release();
        clearTimeout(this._familyGuideExpiry);
        this._destroyed = true;
        this._tuneRequest?.controller?.abort();
        this._tuneRequest = null;
        this._timeline?.destroy();
        this._timeline = null;
        this._guide?.destroy();
        document.removeEventListener('keydown', this._keyHandler);
        this._unwatchBack?.();
        if (this._favChangedHandler) document.removeEventListener('fav:changed', this._favChangedHandler);
        clearInterval(this._clockTimer);
        clearTimeout(this._searchTid);
        if (this._vlist) { this._vlist.destroy(); this._vlist = null; }
        if (this._imgObs) { this._imgObs.disconnect(); this._imgObs = null; }
        this._player.destroy();
        if (this._container) this._container.innerHTML = '';
        this._catEls = this._visCatEls = [];
        this._byCat.clear();
        this._nameLC.clear();
        this._el = {};
        this._nav = this._labelRow = this._prev = null;
    }

    isAccountCurrent() { return !this._destroyed && this._accountCurrent() && (!this._playlist || this._playlist.current()); }

    getSleepCheckpoint() { return this._returnTune?.sleep ?? this._restoreSleep ?? this._player.getSleepCheckpoint(); }

    getFamilyRecoveryTarget() {
        const stream = this._guidePlaying ?? this._returnTune?.stream;
        return this._family && stream ? this._familyTarget(stream) : undefined;
    }

    isRecoveryAllowed() {
        if (this._playlist) return false;
        const stream = this._guidePlaying ?? this._returnTune?.stream;
        return !this._familyLocked(stream) && this._historyCurrent?.() !== false;
    }

    getPlaylistRecovery() {
        const stream = this._guidePlaying ?? this._returnTune?.stream;
        if (!this._playlist || !this.isAccountCurrent() || !stream || this._familyLocked(stream) ||
            this._historyCurrent?.() === false) return null;
        return { id: stream.stream_id, sourceId: this._playlist.id, fullscreen: this._returnTune?.fullscreen ?? this._isFS,
            sleep: this.getSleepCheckpoint() };
    }

    isPreviewActive() { return this._player.isActive() || Boolean(this._tuneRequest || this._returnTune); }

    getRecoveryReference() { return this._returnTune?.reference ?? this._recoveryReference; }

    getState() {
        // A second suspension can happen before the replacement catalogue arrives.
        if (this._restoreState) return this._restoreState;
        return {
            activeCat: this._activeCat,
            catIdx: this._catIdx,
            chIdx: this._chIdx,
            focusedId: this._viewStreams[this._chIdx]?.stream_id,
            focusedCatId: this._visCatEls[this._catIdx]?.dataset.cid,
            region: this._region,
            ...(this._nav ? { navPage: this._nav[this._navIndex]?.dataset.page } : {}),
            catQ: this._catQ,
            chQ: this._chQ,
            playingId: this._returnTune?.stream.stream_id ?? this._playingId,
            fullscreen: this._returnTune?.fullscreen ?? this._isFS,
            catScrollTop: this._el.catList ? this._el.catList.scrollTop : 0,
            chScrollTop: this._el.chList ? this._el.chList.scrollTop : 0,
        };
    }

    onBackground() {
        this._verifiedLive = false;
        this._timeline?.suspend();
        if (this._playlistOpening) {
            this._playlistOpening.attempt = null;
            this._familyLoad = null;
        }
        if (this._family || this._timeline) {
            this._familyVisibility = {};
            if (this._family && this._el.infoName) this._el.infoName.textContent = t('noSelectedChannel');
        }
        clearTimeout(this._familyGuideExpiry);
        if (this._family) this._guide?.recheck();
        this._guide?.hide();
        if ((this._family || this._timeline) && this._el.catList) {
            this._familyLoad = null;
            this._familyReturnState = { ...this.getState(), playingId: null };
            this._vlist?.destroy();
            this._vlist = null;
            this._el.catList.textContent = '';
            this._viewStreams = this._catStreams = [];
            this._syncFamilyLock();
            this._catEls = this._visCatEls = [];
            this._labelRow = null;
            this._syncStyleControls();
            this._guide?.select(null);
        }
        if (this._familyLocked(this._guidePlaying ?? this._returnTune?.stream ?? this._autoCandidate?.stream)) {
            this._cancelTune(true);
            this._stop();
            if (this._isFS) this._goBack();
            return;
        }
        this._cancelTune();
        if (!this._player.checkSleep()) return;
        if (this._player.pause()) this._resumeLive = true;
        if (this._family && this._player.isActive()) this._player.setAccessPending(true);
        if (this._resumeLive && this._waitOnReturn()) this._player.releaseLiveSource();
        this._player.closeStreamInformation();
        this._player.closeQuickSettings();
    }

    async onForeground() {
        const focusAtReturn = this._browseInput.focus;
        const view = this._familyVisibility;
        if (!view) {
            if (this._playlistOpening) await this._loadPlaylistOpening();
            return this._resumeForeground(this._browseInput.focus === focusAtReturn);
        }
        if (view.checking) return;
        view.checking = true;
        const session = this._liveSession?.();
        const current = () => this._familyVisibility === view && this.isAccountCurrent() &&
            session === this._liveSession?.() && !globalThis.document?.hidden;
        const browsing = !this._playlistOpening && this._familyReturnState;
        if (browsing) this._restoreState = browsing;
        this._familyReturnState = null;
        if (!this._family) {
            // A suspended timeline needs fresh membership, but the existing preview can resume immediately.
            if (!current()) return;
            this._familyVisibility = null;
            this._resumeForeground();
            if (browsing) await this._loadData();
            return;
        }
        const playing = this._guidePlaying || this._returnTune?.stream;
        try {
            const [, verified] = await Promise.all([
                browsing ? this._loadData() : null,
                playing ? this._playlist ? this._playlist.item(playing.stream_id) :
                    this._xtreamLive.getArchiveChannel(playing.stream_id, { session, current }) : null,
            ]);
            if (!current()) return;
            if (playing && (!verified || String(verified.stream_id) !== String(playing.stream_id) ||
                !this._familyCanPlay(verified))) return this._blockFamilyChannel();
            this._familyVisibility = null;
            if (verified && this._guidePlaying) {
                this._guidePlaying = verified;
                this._el.infoName.textContent = this._familyLocked(verified) ? familyText('protectedItem') : verified.name || t('unknown');
            }
            if (verified && this._returnTune) this._returnTune.stream = verified;
            if (playing && this._player.isActive()) this._player.setAccessPending(false);
            this._syncGuideChannel();
            if (this._playlistOpening) await this._loadPlaylistOpening();
            this._resumeForeground(this._browseInput.focus === focusAtReturn);
        } catch {
            if (current()) this._blockFamilyChannel();
        }
    }

    _blockFamilyChannel() {
        this._familyVisibility = null;
        this._stop();
        if (this._isFS) this._goBack();
    }

    _resumeForeground(focusReconnect = true) {
        if (this._playlist && (!this.isAccountCurrent() || globalThis.document?.hidden)) return;
        this._guide?.resume();
        if (!this._player.checkSleep()) return;
        if (this._returnTune) {
            if (this._waitOnReturn()) {
                const status = this._autoCandidate?.resume ? this._outputDecision : { reason: 'wait-for-ok' };
                this._offerReturnedTune(status, focusReconnect);
            } else this._resumeReturnedTune(focusReconnect);
            return;
        }
        if (!this._resumeLive) return;
        if (this._waitOnReturn()) {
            this._resumeLive = false;
            this._player.waitForLive();
            if (!this._isFS) this._setOutputInfo({ reason: 'wait-for-ok' }, { resume: true });
            return;
        }
        this._resumeLive = false;
        this._player.resume();
    }

    _waitOnReturn() {
        return (this._liveSession || this._playlist) && this._reader?.getSnapshot().effective?.['live.onReturn'] === 'wait';
    }

    _offerReturnedTune(status, focusReconnect) {
        this._setOutputInfo(status, { resume: true });
        if (focusReconnect && !this._inputActive && this._el.outputAuto) this._focusTo(7, 0);
    }

    async _resumeReturnedTune(focusReconnect = true) {
        const waiting = this._returnTune;
        if (globalThis.document?.hidden || !this.isAccountCurrent() || this._tuneRequest || this._familyVisibility) return;
        if (!waiting) {
            this._setOutputInfo(this._player.getLiveOutput(), null);
            this._resumeLive = false;
            this._player.resume();
            return;
        }
        if (waiting.sleep && !validSleepCheckpoint(waiting.sleep, Date.now(), true)) {
            this._player.stopExpiredRecovery();
            return;
        }
        const loaded = await this._requestTune(waiting.stream, false, false, waiting.fullscreen, waiting.sleep, {
            returning: waiting, focusReconnect,
        });
        if (loaded && waiting.fullscreen) this._goFullscreen();
        if (!this._isFS && this._region === 7 && !this._autoCandidate && !globalThis.document?.hidden) {
            this._focusTo(4, this._chIdx);
        }
    }

    _applyRestoredState({ restoreFocus = true, categoryQuery, channelQuery } = {}) {
        const s = this._restoreState;
        if (!s) return;
        this._restoreState = null;

        if (s.activeCat && this._catEls.some(el => el.dataset.cid === String(s.activeCat))) {
            this._pickCat(String(s.activeCat), false);
        }
        this._el.catSearch.value = this._catQ = categoryQuery ?? s.catQ ?? '';
        this._filterCats();
        this._el.chSearch.value = this._chQ = channelQuery ?? s.chQ ?? '';
        this._filterCh(s.chScrollTop || 0);
        this._el.catList.scrollTop = s.catScrollTop || 0;
        this._catIdx = Math.max(0, Math.min(s.catIdx || 0, this._visCatEls.length - 1));
        this._chIdx = Math.max(0, Math.min(s.chIdx || 0, this._viewStreams.length - 1));
        // Last Watched can move the selected row and insert a sidebar category.
        const catIndex = this._visCatEls.findIndex(el => el.dataset.cid === s.focusedCatId);
        if (catIndex >= 0) this._catIdx = catIndex;
        const focused = this._streamById.get(String(s.focusedId));
        const channelIndex = focused ? this._viewStreams.indexOf(focused) : -1;
        if (channelIndex >= 0) this._chIdx = channelIndex;
        if (restoreFocus) {
            if (this._nav && s.navPage) this._navIndex = this._nav.findIndex(el => el.dataset.page === s.navPage);
            this._focusTo(s.region ?? 2, s.region === 4 ? this._chIdx : s.region === 12 ? this._navIndex ?? 1 : this._catIdx);
        }
        if (s.playingId == null) return;
        const stream = this._streamById.get(String(s.playingId));
        const reference = this._recoveryReference;
        this._recoveryReference = null;
        const sleep = this._restoreSleep;
        this._restoreSleep = undefined;
        if (sleep && !validSleepCheckpoint(sleep, Date.now(), true)) {
            this._player.stopExpiredRecovery();
            return;
        }
        if (this._liveSession) {
            // The saved ID is an intent. Warm or stale browse rows cannot authorize a tune.
            const target = this._family && stream ? stream : { stream_id: s.playingId, category_id: s.familyCategoryId };
            if (this._familyLocked(target)) {
                this._setOutputInfo({ reason: 'channel-unavailable' }, null);
                return;
            }
            if (!isMediaId(s.playingId) || (reference && !this._matchesRecoveryStream(reference, target))) {
                this._setOutputInfo({ reason: 'channel-unavailable' }, null);
                return;
            }
            this._returnTune = { stream: target, fullscreen: s.fullscreen === true, reference, sleep, recovery: true };
            if (!this._player.restoreSleepBeforeLive(sleep, false)) return;
            if (this._waitOnReturn() || globalThis.document?.hidden) {
                this._offerReturnedTune({ reason: 'wait-for-ok' }, restoreFocus);
                return;
            }
            return this._resumeReturnedTune(restoreFocus);
        }
        if (stream && (!reference || this._matchesRecoveryStream(reference, stream)) &&
            this._play(stream, false, false, s.fullscreen === true, sleep) && s.fullscreen) this._goFullscreen();
    }

    /* ═══════════════ DOM CACHE ═══════════════ */

    _cache() {
        const q = s => this._container.querySelector(s);
        this._el = {
            time: q('#topbar-time'),
            count: q('#channel-count'),
            back: q('#btn-back'),
            catList: q('#category-list'),
            catEmpty: q('#category-empty'),
            chList: q('#channel-list'),
            empty: q('#grid-empty'),
            catSearch: q('#cat-search'),
            chSearch: q('#ch-search'),
            infoName: q('#info-ch-name'),
            infoStop: q('#info-btn-stop'),
            infoFs: q('#info-btn-fullscreen'),
            playerMount: q('#player-mount'),
            playerPanel: q('#info-panel'),
            outputStatus: q('#live-output-status'),
            outputAuto: q('#live-output-auto'),
            familyLock: q('#live-family-lock'),
            guideOpen: q('#guide-open'),
            guideRefresh: q('#guide-summary-refresh'),
        };
    }

    _mountGuide() {
        const values = this._reader?.getSnapshot().effective;
        if (!this._guideContext || !values || values['guide.mode'] === 'off' || !this._el.guideOpen) return;
        const q = selector => this._container.querySelector(selector);
        this._guide = new LiveGuide({
            root: q('.livetv-layout'), summary: q('#guide-summary'), actions: q('#guide-summary-actions'),
            open: this._el.guideOpen,
            refresh: this._el.guideRefresh, dialog: q('#guide-dialog'), values,
            current: () => this.isAccountCurrent(),
            allowChannel: channel => this._guideChannelAllowed(channel),
            allowVisibleChannels: () => this._canShowTimeline(),
            remainingChannel: channel => this._family?.remaining(this._familyTarget(channel)),
            verifyChannel: this._family ? (channel, current, signal) => this._family.hasLocks('live')
                ? LiveService.getArchiveChannel(channel.stream_id, { session: this._liveSession(), current, signal })
                : channel : undefined,
            ...this._guideContext,
            restoreFocus: () => {
                this._focusTo(8, 0);
                if (!this._el.guideOpen.hidden) this._el.guideOpen.focus();
            },
        });
        // A scoped source can verify catalogue membership even when PIN controls are disabled.
        if (this._appStyle === 'quick-browse' && values['guide.mode'] === 'channel' && !this._playlist) {
            this._timelineAccess = this._family ?? accountScope()?.family;
            if (!this._timelineAccess) return;
            const zone = values['guide.zone'] === 'provider' ? this._guideContext.providerZone() : undefined;
            const clock = formatters(undefined, zone);
            this._timeline = new LiveTimeline(this._el.chList, this._guide, this._metrics.liveRow,
                instant => clock.clock(new Date(instant)), () => this._syncTimeline(true));
        }
    }

    _canShowTimeline() {
        const access = this._family ?? this._timelineAccess;
        return this._appStyle === 'quick-browse' && this._verifiedLive === true && !this._playlist &&
            !this._familyVisibility && !this._isFS && !this._tuneRequest && !this._destroyed &&
            !globalThis.document?.hidden && this.isAccountCurrent() && !!access && !access.hasLocks('live');
    }

    _syncTimeline(scrolled = false) {
        if (!this._timeline) return;
        if (!this._canShowTimeline() || this._guide.layer || !this._vlist) return this._timeline.suspend();
        if (scrolled && this._region === 4) {
            const nearest = this._vlist.nearestVisibleRow(this._chIdx);
            if (nearest !== this._chIdx || this._prev !== this._vlist.getCellElement(nearest, 0)) {
                this._focusTo(4, nearest);
                return;
            }
        }
        this._timeline.update(this._viewStreams, this._region === 4 ? this._chIdx : null);
    }

    _familyTarget(stream) { return familyTarget(this._family, 'live', stream); }

    _familyLocked(stream) {
        return !!stream && this._family?.isLocked(this._familyTarget(stream));
    }

    _familyCanPlay(stream) {
        if (!this._family) return true;
        const target = this._familyTarget(stream);
        return this._family.allows(target) || this._familyLease?.allows(target) === true;
    }

    _guideChannelAllowed(channel) {
        const session = this._liveSession?.();
        const access = this._family ?? this._timelineAccess;
        const permitted = !access || access.allows(familyTarget(access, 'live', channel));
        return !this._familyVisibility && permitted && this.isAccountCurrent() && !!session && !session.userInfo?.isExpired?.() && !lockedCategory(channel) &&
            /^\d{1,24}$/.test(String(channel.stream_id)) && Number(channel.stream_id) > 0 &&
            !this._lockedGuideGroups?.has(String(channel.category_id));
    }

    _syncGuideChannel() {
        this._syncStyleControls();
        if (!this._guide) return;
        const focused = this._region >= 4 && this._region <= 10;
        const channel = (focused && this._viewStreams[this._chIdx]) || this._guidePlaying || null;
        this._guide.select(channel);
        this._syncTimeline();
        clearTimeout(this._familyGuideExpiry);
        const remaining = channel && this._family?.remaining(this._familyTarget(channel));
        if (remaining) this._familyGuideExpiry = setTimeout(() => this._guide?.recheck(), remaining);
    }

    _syncFamilyLock() {
        const button = this._el.familyLock;
        if (!button || !this._family) return;
        const stream = this._viewStreams[this._chIdx];
        button.hidden = !stream;
        if (stream) button.textContent = familyText(this._family.hasLock(this._familyTarget(stream)) ? 'unlockChannel' : 'lockChannel');
    }

    async _toggleFamilyLock() {
        const stream = this._viewStreams[this._chIdx];
        if (!this._family || !stream) return;
        const current = () => this.isAccountCurrent() && !globalThis.document?.hidden &&
            stream === this._viewStreams[this._chIdx];
        const result = await toggleFamilyLock({
            access: this._family, target: this._familyTarget(stream), prompt: this._familyPrompt,
            invoker: this._el.familyLock, current,
        });
        if (!result?.ok || !current()) return;
        this._updateFamilyLock();
    }

    _updateFamilyLock(group) {
        if (this._familyLocked(this._guidePlaying ?? this._returnTune?.stream ?? this._autoCandidate?.stream)) this._stop();
        this._guide?.recheck();
        if (group) {
            const { id, row, label, locked } = group;
            this._catNameLC[this._catEls.indexOf(row)] = label.toLowerCase();
            if (locked && this._activeCat === id) {
                this._activeCat = ALL_CAT_ID;
                this._catStreams = this._allStreams;
                row.classList.remove('cat-item--active');
                this._catEls[0].classList.add('cat-item--active');
            }
            if (this._catQ.trim()) {
                const index = this._catIdx;
                this._filterCats();
                this._focusTo(2, index);
            }
        }
        this._filterCh(this._el.chList.scrollTop, true);
        this._syncStyleControls();
        this._syncFamilyLock();
        // Stopping the active channel can move focus to a card that was just replaced.
        if (this._region === 4 || (this._region === 10 && this._el.familyLock.hidden)) {
            this._focusTo(4, this._chIdx);
        }
    }

    _focusInfo() {
        if (this._autoCandidate) this._focusTo(7, 0);
        else if (this._el.guideOpen && !this._el.guideOpen.hidden) this._focusTo(8, 0);
        else if (this._el.guideRefresh && !this._el.guideRefresh.hidden) this._focusTo(9, 0);
        else if (this._player.isActive()) this._focusTo(5, 0);
        else if (this._el.familyLock && !this._el.familyLock.hidden) this._focusTo(10, 0);
    }

    /* ═══════════════ LAZY IMAGE OBSERVER ═══════════════ */

    _setupImgObserver() {
        const pageScope = Symbol();
        const current = () => this._imgObs === observer && this.isAccountCurrent();
        const observer = new IntersectionObserver((entries) => {
            if (!current()) return;
            for (let i = 0, n = entries.length; i < n; i++) {
                const e = entries[i];
                if (e.isIntersecting) {
                    const img = e.target;
                    const src = img.dataset.src;
                    if (src) {
                        ImageCache.load(src, img, current, pageScope);
                        img.removeAttribute('data-src');
                    }
                    this._imgObs.unobserve(img);
                }
            }
        }, {
            root: this._el.chList,
            rootMargin: '200px 0px',  // start loading 200px before visible
        });
        this._imgObs = observer;
    }

    /* ═══════════════ EVENTS ═══════════════ */

    _bind() {
        document.addEventListener('keydown', this._keyHandler);
        this._watchBack();

        this._nav?.forEach((button, index) => {
            button.addEventListener('focus', () => this._focusTo(12, index));
        });
        this._el.back.addEventListener('click', () => this._goBack());

        this._el.playerMount.addEventListener('click', () => {
            if (!this._isFS && this._player.isActive()) this._goFullscreen();
        });

        this._el.outputAuto?.addEventListener('click', () => this._useAutoOnce());
        this._el.familyLock?.addEventListener('click', () => this._toggleFamilyLock());
        this._el.infoStop.addEventListener('click', () => this._stop());
        this._el.infoFs.addEventListener('click', () => this._goFullscreen());

        // Player events — back from fullscreen
        this._el.playerMount.addEventListener('player:back', e => {
            if (this._isFS) this._goBack(e.detail?.input);
            else this._stop();
        });
        this._el.playerMount.addEventListener('player:error', e => {
            if (e.detail?.retryable) return; // Keep the existing OK prompt and channel selection.
            if (this._isFS) this._goBack();
            this._stop();
            if (e.detail?.outputFailure) this._setOutputInfo({ reason: e.detail.outputFailure }, null);
        });

        // Channel switching from fullscreen player
        this._el.playerMount.addEventListener('player:channel-up', () => this._switchChannel(-1));
        this._el.playerMount.addEventListener('player:channel-down', () => this._switchChannel(1));

        // Search inputs
        this._el.catSearch.addEventListener('input', () => {
            this._browseInput.categorySearch++;
            this._catQ = this._el.catSearch.value;
            this._filterCats();
        });
        this._el.chSearch.addEventListener('input', () => {
            this._browseInput.channelSearch++;
            this._chQ = this._el.chSearch.value;
            this._debouncedFilterCh();
        });
        this._el.catSearch.addEventListener('focus', () => { this._inputActive = true; this._focusTo(1, 0); });
        this._el.chSearch.addEventListener('focus', () => { this._inputActive = true; this._focusTo(3, 0); });
        this._el.catSearch.addEventListener('blur', () => { this._inputActive = false; });
        this._el.chSearch.addEventListener('blur', () => {
            this._inputActive = false;
            if (this._searchTid !== null) this._filterCh();
        });

        this._favChangedHandler = () => {
            this._rebuildFavChannelList();
            if (this._activeCat === FAV_CAT_ID) {
                const index = this._chIdx;
                this._catStreams = this._favChannelList;
                this._filterCh(this._el.chList.scrollTop);
                if (this._region === 4) this._focusTo(4, index);
            } else {
                for (const el of this._el.chList.querySelectorAll('.ch-card')) {
                    el.classList.toggle('ch-card--fav', !el.dataset.familyProtected && this._hasFavourite(el.dataset.sid));
                }
            }
            // Update fav category count in sidebar
            this._updateFavCatCount();
        };
        document.addEventListener('fav:changed', this._favChangedHandler);

        // Event delegation for category clicks (avoids 100+ individual listeners)
        this._el.catList.addEventListener('click', (e) => {
            const btn = e.target.closest('.cat-item');
            if (!btn) return;
            const idx = this._visCatEls.indexOf(btn);
            if (idx < 0) return;
            this._focusTo(2, idx);
            if (e.target.closest('.cat-item__lock')) this._categorySidebar.focusLock();
            return this._enter();
        });
    }

    /* ═══════════════ DATA ═══════════════ */

    async _loadData(unavailable, inputAtOpen = { ...this._browseInput }, recordFocusEligibility) {
        const access = this._family ?? this._timelineAccess;
        // Verify once for this visit, including before the first lock is added.
        const fresh = !this._playlist && Boolean(access);
        const request = this._familyLoad = {};
        const current = () => this.isAccountCurrent() && (!fresh && !this._playlist ||
            this._familyLoad === request && !globalThis.document?.hidden);
        try {
            let verified = null;
            if (fresh) {
                this._verifiedLive = false;
                try {
                    verified = await familyCatalogue(access, 'live', current, {
                        fresh: true, browseFallback: !this._family,
                    });
                } catch (error) {
                    // Only ordinary no-PIN browsing may use its existing cache policy after a refresh failure.
                    if (this._family || error?.statusCode === 401 || error?.statusCode === 403) throw error;
                }
                if (!current() || (this._family && !verified)) return false;
            }
            const timed = Number.isFinite(catalogueFreshness());
            const [cats, streams] = verified ? [verified.groups, [...verified.entries.values()].map(entry => entry.item)]
                : await Promise.all([
                    this._playlist ? this._playlist.getCategories() : this._xtreamLive.getCategories(),
                    this._playlist ? this._playlist.getStreams() : this._liveSession && !timed ?
                        this._xtreamLive.getPlaybackStreams() : this._xtreamLive.getStreams(),
                ]);
            if (!current()) return false;

            const values = this._browse?.values ?? {};
            const catalogue = this._browse
                ? projectCatalogue(cats, streams, 'live', values, document.documentElement?.lang || undefined)
                : { categories: cats, items: streams };
            if (!catalogue.items.length && unavailable) return unavailable();
            this._verifiedLive = !!verified;
            this._cats = catalogue.categories;
            if (this._guide) this._lockedGuideGroups = new Set(cats.filter(lockedCategory).map(cat => String(cat.category_id)));
            this._allStreams = catalogue.items;
            this._buildIndex();

            this._catStreams = this._allStreams;
            this._viewStreams = this._allStreams;
            this._activeCat = ALL_CAT_ID;
            this._el.count.textContent = countLabel('channel', this._allStreams.length);

            this._renderCats();
            const { focus, categorySearch, channelSearch } = this._browseInput;
            const restoreFocus = focus === inputAtOpen.focus && !this._inputActive;
            recordFocusEligibility?.(restoreFocus);
            if (this._restoreState) {
                await this._applyRestoredState({
                    restoreFocus,
                    categoryQuery: categorySearch !== inputAtOpen.categorySearch ? this._catQ : undefined,
                    channelQuery: channelSearch !== inputAtOpen.channelSearch ? this._chQ : undefined,
                });
            } else {
                const category = initialCategory({
                    preference: values['browse.startCategory.live'], last: values['browse.lastCategory.live'],
                    eligible: this._catEls.map(el => el.dataset.cid),
                });
                this._pickCat(category, false);
                this._filterCats();
                this._filterCh();
                const index = this._visCatEls.findIndex(el => el.dataset.cid === this._activeCat);
                if (restoreFocus) {
                    if (this._el.category) this._focusTo(11, 0);
                    else this._focusTo(2, index);
                }
            }
            return true;
        } catch (e) {
            if (!current()) return false;
            if (unavailable) return unavailable();
            console.error('[LiveTV] Load failed');
            this._el.empty.style.display = 'flex';
            this._el.empty.querySelector('span').textContent = t('failedChannels');
        }
    }

    _buildIndex() {
        this._byCat.clear();
        this._nameLC.clear();
        this._streamById.clear();
        this._recentList = recentlyAdded(this._allStreams, this._browse?.values['live.recentDays'] ?? 7, Date.now());

        for (let i = 0, n = this._allStreams.length; i < n; i++) {
            const s = this._allStreams[i];

            const cid = String(s.category_id);
            let a = this._byCat.get(cid);
            if (!a) { a = []; this._byCat.set(cid, a); }
            a.push(s);

            this._nameLC.set(s, (s.name || '').toLowerCase());
        }

        for (const s of this._allStreams) {
            this._streamById.set(String(s.stream_id), s);
        }

        // Build last-watched list from watch history
        const liveHistory = viewingPrivacy().hideRecent ? [] : this._playlist ? this._playlist.history() :
            WatchHistoryService.getRecent(50).filter(e => e.contentType === 'live');
        this._lastWatchedList = [];
        for (const entry of liveHistory) {
            const stream = this._streamById.get(String(entry.contentId));
            if (stream) this._lastWatchedList.push(stream);
        }

        this._rebuildFavChannelList();
    }

    _rebuildFavChannelList() {
        const ids = this._playlist ? this._playlist.favourites().map(item => item.contentId) :
            FavouritesService.getAll().filter(item => item.type === 'live').map(item => String(item.id).replace('live:', ''));
        this._playlistFavouriteIds = this._playlist ? new Set(ids) : null;
        this._favChannelList = ids.map(id => this._streamById.get(id)).filter(Boolean);
    }

    _hasFavourite(id) {
        return this._playlist ? this._playlistFavouriteIds?.has(String(id)) : FavouritesService.has('live:' + id);
    }

    _toggleChannelFavourite(stream) {
        if (!this.isAccountCurrent() || !stream || this._familyLocked(stream)) return;
        if (!this._playlist) {
            FavouritesService.toggle({ id: 'live:' + stream.stream_id, name: stream.name || '', type: 'live',
                thumbnail: stream.stream_icon || '', meta: '' });
        } else if (this._playlist.toggleFavourite(stream.stream_id)) {
            this._favChangedHandler?.();
        }
    }

    _updateFavCatCount() {
        for (let i = 0; i < this._catEls.length; i++) {
            if (this._catEls[i].dataset.cid === FAV_CAT_ID) {
                const cs = this._catEls[i].querySelector('.cat-item__count');
                if (cs) cs.textContent = formatters().number(this._favChannelList.length);
                break;
            }
        }
    }

    /* ═══════════════ RENDER CATEGORIES ═══════════════ */

    _renderCats() {
        const list = this._el.catList;
        list.textContent = '';
        this._catEls = [];
        this._catNameLC = [];

        this._addCat(ALL_CAT_ID, t('allChannels'), this._allStreams.length);
        if (this._favChannelList.length > 0) {
            this._addCat(FAV_CAT_ID, '♥ ' + t('favourites'), this._favChannelList.length);
        }
        if (this._lastWatchedList.length > 0) {
            this._addCat(LAST_WATCHED_CAT_ID, '★ ' + t('lastWatched'), this._lastWatchedList.length);
        }
        if (!this._playlist) this._addCat(RECENT_CAT_ID, '★ ' + t('recentlyAdded'), this._recentList.length);

        for (let i = 0, n = this._cats.length; i < n; i++) {
            const c = this._cats[i];
            const arr = this._byCat.get(String(c.category_id));
            this._addCat(c.category_id, c.category_name || t('unknown'), arr ? arr.length : 0);
        }

        if (this._catEls.length) this._catEls[0].className = 'cat-item cat-item--active';
        this._visCatEls = this._catEls.slice();
        this._labelRow = null;
        this._syncStyleControls();
    }

    _addCat(id, name, count) {
        const { row, label } = this._categorySidebar.createRow(id, name, count);
        row.dataset.cid = String(id);
        this._el.catList.appendChild(row);
        this._catEls.push(row);
        this._catNameLC.push(label.toLowerCase());
    }

    /* ═══════════════ RENDER CHANNELS — VirtualList + lazy images ═══════════════ */

    _renderCh(scrollTop = 0) {
        // Destroy previous VirtualList
        if (this._vlist) {
            this._vlist.destroy();
            this._vlist = null;
        }

        const streams = this._viewStreams;
        if (!streams.length) {
            this._el.empty.style.display = 'flex';
            this._el.count.textContent = countLabel('channel', 0);
            return;
        }
        this._el.empty.style.display = 'none';
        this._el.count.textContent = countLabel('channel', streams.length);

        // Create VirtualList — only renders visible rows
        this._vlist = new VirtualList({
            container: this._el.chList,
            itemHeight: this._metrics.liveRow,
            columns: CH_COLUMNS,
            scrollTop,
            items: streams,
            disposeRow: row => {
                if (this._timeline) {
                    const card = row.matches('.ch-card') ? row : row.querySelector('.ch-card');
                    if (card) this._timeline.detach(Number(card.dataset.idx));
                }
                for (const img of row.querySelectorAll?.('.ch-card__logo img') ?? []) {
                    this._imgObs?.unobserve(img);
                    ImageCache.cancel(img);
                }
            },
            buffer: CH_BUFFER,
            renderItem: (stream, index) => this._createChCard(stream, index),
        });
    }

    _createChCard(stream, index) {
        const el = document.createElement('button');
        const sid = String(stream.stream_id || '');
        const pid = this._playingId ? String(this._playingId) : null;
        const locked = this._familyLocked(stream);
        if (locked) el.dataset.familyProtected = 'true';

        el.className = (pid && sid === pid) ? 'ch-card ch-card--playing' : 'ch-card';
        el.dataset.sid = sid;
        el.dataset.idx = index;

        // Logo — NEVER set .src directly, use data-src for lazy loading
        const logo = document.createElement('div');
        logo.className = 'ch-card__logo';
        if (locked) logo.classList.add('family-protected__icon');
        else logo.textContent = Array.from(stream.name || 'TV').slice(0, 2).join('');
        logo.setAttribute('aria-hidden', 'true');
        if (!locked && stream.stream_icon && allowsArtwork(this._browse?.values['browse.artwork'], 'live')) {
            const img = document.createElement('img');
            img.dataset.src = stream.stream_icon;  // NOT img.src!
            img.alt = '';
            img.decoding = 'async';
            img.onerror = function () { this.style.display = 'none'; };
            logo.appendChild(img);
            // Observe for lazy loading
            if (this._imgObs) this._imgObs.observe(img);
        }
        el.appendChild(logo);

        // Name only — no channel number
        const nm = document.createElement('span');
        nm.className = 'ch-card__name';
        nm.dir = 'auto';
        nm.textContent = locked ? familyText('protectedItem') : stream.name || t('unknownChannel');
        el.appendChild(nm);

        // Fav indicator
        const favDiv = document.createElement('div');
        favDiv.className = 'ch-card__fav';
        favDiv.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>';
        el.appendChild(favDiv);
        if (!locked && this._hasFavourite(sid)) el.classList.add('ch-card--fav');
        if ((this._playlist || this._appStyle) && !locked) {
            favDiv.setAttribute('title', t('favourites'));
            favDiv.addEventListener('click', event => {
                event.stopPropagation();
                this._toggleChannelFavourite(stream);
            });
        }

        this._timeline?.attach(el, index);
        el.addEventListener('click', event => {
            if (this._timeline && event.target.closest('.live-program')) {
                if (this._viewStreams[index] !== stream || !this._guide.getVisiblePrograms(sid)) return;
                // Focusing a clipped last row can scroll and replace the short guide window.
                this._focusTo(4, index);
                this._guide.show();
                return;
            }
            this._chIdx = index;
            this._focusTo(4, index);
            this._activateChannel(stream);
        });

        return el;
    }

    /* ═══════════════ CATEGORY SELECTION ═══════════════ */

    _pickCat(catId, render = true) {
        if (this._categorySidebar.locked(catId)) {
            if (!render) catId = ALL_CAT_ID;
            else return this._categorySidebar.admit(catId, () => this._applyCategory(catId, true));
        }
        this._applyCategory(catId, render);
    }

    _openCategories() {
        const index = this._visCatEls.findIndex(el => el.dataset.cid === this._activeCat);
        this._focusTo(2, Math.max(0, index));
    }

    _stepCategory(delta) {
        this._focusTo(11, 0);
        const rows = this._visCatEls;
        if (!rows.length) return this._focusTo(1, 0);
        const index = rows.findIndex(row => row.dataset.cid === this._activeCat);
        const next = index < 0 ? (delta > 0 ? 0 : rows.length - 1) : (index + delta + rows.length) % rows.length;
        const id = rows[next].dataset.cid;
        // The PIN prompt must be anchored to the current, still-present category row.
        if (this._categorySidebar.locked(id)) this._focusTo(2, next);
        return this._pickCat(id);
    }

    _syncStyleControls() {
        const { category } = this._el;
        if (!category) return;
        if (this._labelRow?.dataset.cid !== this._activeCat) {
            this._labelRow = this._catEls.find(row => row.dataset.cid === this._activeCat);
        }
        const name = !this._familyVisibility && this._labelRow?.querySelector('.cat-item__name')?.textContent;
        const label = name || t('categories');
        if (this._appStyle === 'quick-browse' && this._playingId == null && this._el.infoName) {
            const stream = !this._familyVisibility && this._viewStreams[this._chIdx];
            const title = !stream ? t('noSelectedChannel') : this._familyLocked(stream)
                ? familyText('protectedItem') : stream.name || t('unknownChannel');
            if (this._el.infoName.textContent !== title) this._el.infoName.textContent = title;
        }
        if (category.textContent !== label) {
            category.textContent = label;
            category.setAttribute('aria-label', t('categories') + ' · ' + label);
        }
        const settings = this._nav?.find(el => el.dataset.page === PAGES.SETTINGS);
        if (settings) {
            settings.hidden = this.isPreviewActive();
            if (settings.hidden && this._prev === settings) this._focusTo(12, 1);
        }
    }

    _applyCategory(catId, render) {
        const leaveDrawer = render && this._el.drawer && this._region === 2;
        if (leaveDrawer) this._focusTo(11, 0);
        if (render) this._browse?.remember(catId);
        if (this._activeCat === catId) return;
        this._activeCat = catId;

        const active = String(catId);
        for (let i = 0, n = this._catEls.length; i < n; i++) {
            this._catEls[i].className =
                this._catEls[i].dataset.cid === active ? 'cat-item cat-item--active' : 'cat-item';
        }
        if (render && this._region === 2 && this._visCatEls[this._catIdx]) {
            this._visCatEls[this._catIdx].className += ' focused';
        }

        if (catId === ALL_CAT_ID) {
            this._catStreams = this._allStreams;
        } else if (catId === FAV_CAT_ID) {
            this._catStreams = this._favChannelList;
        } else if (catId === LAST_WATCHED_CAT_ID) {
            this._catStreams = this._lastWatchedList;
        } else if (catId === RECENT_CAT_ID) {
            this._catStreams = this._recentList;
        } else {
            this._catStreams = this._byCat.get(catId) || [];
        }

        this._viewStreams = this._catStreams;
        this._chIdx = 0;
        if (render) {
            this._chQ = '';
            if (this._el.chSearch) this._el.chSearch.value = '';
            this._renderCh();
        }
        this._player.refreshChannelNavigation();
        this._syncGuideChannel();
    }

    /* ═══════════════ SEARCH ═══════════════ */

    _filterCats() {
        const q = this._catQ.trim().toLowerCase();
        this._visCatEls = [];

        for (let i = 0, n = this._catEls.length; i < n; i++) {
            if (!q || this._catNameLC[i].includes(q)) {
                this._catEls[i].style.display = '';
                this._visCatEls.push(this._catEls[i]);
            } else {
                this._catEls[i].style.display = 'none';
            }
        }
        this._el.catEmpty.style.display = this._visCatEls.length ? 'none' : 'block';
        this._catIdx = 0;
    }

    _debouncedFilterCh() {
        clearTimeout(this._searchTid);
        this._searchTid = setTimeout(() => this._filterCh(), SEARCH_DELAY);
    }

    _filterCh(scrollTop = 0, lockChanged = false) {
        const selected = lockChanged && this._viewStreams[this._chIdx];
        clearTimeout(this._searchTid);
        this._searchTid = null;
        const q = this._chQ.trim().toLowerCase();
        if (!q) {
            this._viewStreams = this._catStreams;
        } else {
            const out = [];
            const masked = this._family?.captureMask();
            for (const stream of this._catStreams) {
                if (masked?.(this._familyTarget(stream))) continue;
                if (this._nameLC.get(stream).includes(q)) out.push(stream);
            }
            this._viewStreams = out;
        }
        if (lockChanged && this._vlist && this._viewStreams.length) {
            const index = this._viewStreams[this._chIdx] === selected ? this._chIdx : this._viewStreams.indexOf(selected);
            if (index < 0) this._chIdx = Math.min(this._chIdx, this._viewStreams.length - 1);
            else this._chIdx = index;
            this._categorySidebar.updateCards(this._vlist, this._viewStreams);
            this._el.count.textContent = countLabel('channel', this._viewStreams.length);
        } else {
            this._chIdx = 0;
            this._renderCh(scrollTop);
        }
        this._player.refreshChannelNavigation();
        this._syncGuideChannel();
    }

    /* ═══════════════ PLAYBACK ═══════════════ */

    _streamUrl(stream) {
        return this._xtreamLive.getStreamUrl(stream.stream_id, stream.container_extension || 'm3u8');
    }

    _matchesRecoveryStream(reference, stream) {
        const item = { contentType: 'live', contentId: stream.stream_id };
        const binding = accountScope()?.capture();
        if (this._liveSession) return matchesPlaybackReference(reference, item, binding);
        const url = resolvePlaybackReference(reference, item, binding, Settings);
        return !!url && url === this._streamUrl(stream);
    }

    async _activateChannel(stream, preferFullscreen = false) {
        if (!stream || this._familyVisibility) return;
        if (this._family && !this._familyCanPlay(stream)) {
            const current = () => this.isAccountCurrent() && !globalThis.document?.hidden;
            if (!await admitFamilyItem(this._family, this._familyTarget(stream), this._familyPrompt, current)) return;
        }
        if (this._returnTune && String(this._returnTune.stream.stream_id) === String(stream.stream_id)) {
            return this._resumeReturnedTune();
        }
        this._returnTune = null;
        if (String(stream.stream_id) === String(this._playingId)) {
            this._cancelTune();
            this._goFullscreen();
        } else {
            const fullscreen = preferFullscreen || (this._liveSession || this._playlist) &&
                this._reader?.getSnapshot().saved?.['live.openMode'] === 'fullscreen';
            if (await this._requestTune(stream, true, false, fullscreen) && fullscreen) this._goFullscreen();
        }
    }

    _setOutputInfo(decision, candidate) {
        this._syncStyleControls();
        this._outputDecision = decision;
        this._autoCandidate = candidate;
        const { outputStatus, outputAuto } = this._el;
        if (!outputStatus || !outputAuto) return;
        const arabic = document.documentElement?.lang?.startsWith('ar');
        const autoText = arabic ? 'استخدم تلقائي لهذه المرة' : 'Use Auto once';
        outputAuto.textContent = candidate?.resume ? t('liveReconnect') : autoText;
        outputAuto.hidden = !candidate;
        outputStatus.textContent = decision ? liveOutputLabel(decision, arabic) : '';
        outputStatus.hidden = !decision;
    }

    async _useAutoOnce() {
        const candidate = this._autoCandidate;
        if (!candidate) return;
        if (candidate.resume) return this._resumeReturnedTune();
        if (this._region === 7) this._focusTo(4, this._chIdx);
        const loaded = await this._requestTune(candidate.stream, candidate.record, true, candidate.fullscreen, candidate.sleepCheckpoint);
        if (loaded && candidate.fullscreen) this._goFullscreen();
    }

    async _requestTune(stream, record = true, autoOnce = false, fullscreen = this._isFS, sleepCheckpoint, options = {}) {
        if (this._familyVisibility || ((this._liveSession || this._family || this._playlist) && globalThis.document?.hidden) ||
            !this._player.checkSleep() || !this._familyCanPlay(stream)) return false;
        if (this._playlist) {
            const admitted = this._playlist.resolve(stream.stream_id, row => this._familyCanPlay(row));
            if (options.returning && this._returnTune === options.returning) this._returnTune = null;
            this._setOutputInfo(admitted ? null : { reason: 'channel-unavailable' }, null);
            return !!admitted && this._play(admitted.channel, record, false, fullscreen, sleepCheckpoint);
        }
        if (!this._liveSession) return this._play(stream, record, autoOnce, fullscreen);
        const session = this._liveSession();
        const previous = this._tuneRequest?.previous ?? { decision: this._outputDecision, candidate: this._autoCandidate };
        const historyCurrent = captureViewingWrite('history', 'live:' + stream.stream_id);
        const recovery = options.returning?.recovery === true;
        const controller = recovery ? new AbortController() : undefined;
        this._tuneRequest?.controller?.abort();
        const request = this._tuneRequest = { previous, controller };
        this._timeline?.suspend();
        const current = () => this._tuneRequest === request && this.isAccountCurrent() &&
            this._liveSession() === session && !globalThis.document?.hidden && this._familyCanPlay(stream);
        this._player.cancelPendingRetry();
        const checkingCurrent = this._family && String(stream.stream_id) === String(this._playingId);
        if (checkingCurrent) {
            this._player.pause();
            this._player.setAccessPending(true);
            this._guide?.hide();
            this._el.infoName.textContent = t('noSelectedChannel');
        }
        this._setOutputInfo({ reason: 'channel-loading' }, null);
        const focusAtRequest = this._browseInput.focus;
        let result = recovery
            ? await this._xtreamLive.getRecoveryChannel(stream.stream_id, { session, current, signal: controller.signal })
            : await this._xtreamLive.getPlaybackChannel(stream.stream_id, { session, current,
                allowChannel: this._family ? channel => this._familyCanPlay(channel) : undefined });
        if (!current()) return false;
        this._tuneRequest = null;
        this._syncTimeline();
        if (sleepCheckpoint && !validSleepCheckpoint(sleepCheckpoint, Date.now(), true)) {
            this._player.stopExpiredRecovery();
            return false;
        }
        const reference = recovery ? options.returning.reference : null;
        if (reference && result.channel && !this._matchesRecoveryStream(reference, result.channel)) {
            result = { reason: 'channel-unavailable' };
        }
        if (options.returning && this._returnTune === options.returning) {
            if (result.retryable) {
                const mayFocusReconnect = options.focusReconnect && this._browseInput.focus === focusAtRequest;
                this._offerReturnedTune(result, mayFocusReconnect);
                return false;
            }
            this._returnTune = null;
        }
        if (result.channel) return this._play(result.channel, record, autoOnce, fullscreen, sleepCheckpoint,
            options.acceptedChannelOutput, historyCurrent, reference);
        if (checkingCurrent || options.acceptedChannelOutput !== undefined) this._stop();
        this._setOutputInfo(result, result.retryable && autoOnce ? previous.candidate : null);
        if (this._isFS) this._goBack();
        return false;
    }

    _cancelTune(discardRecovery = false) {
        if (discardRecovery) {
            this._returnTune = null;
            if (this._restoreState?.playingId != null) {
                this._restoreState = { ...this._restoreState, playingId: null, fullscreen: false };
                this._recoveryReference = null;
                this._restoreSleep = undefined;
            }
        }
        const pending = this._tuneRequest;
        if (!pending) return;
        this._tuneRequest = null;
        pending.controller?.abort();
        this._syncTimeline();
        this._setOutputInfo(pending.previous.decision, pending.previous.candidate);
    }

    _play(stream, record = true, autoOnce = false, fullscreen = this._isFS, sleepCheckpoint, acceptedChannelOutput,
        historyCurrent = captureViewingWrite('history', 'live:' + stream.stream_id), recoveryReference = null) {
        if (!this.isAccountCurrent() || !this._player.checkSleep() || !this._familyCanPlay(stream) ||
            (this._family && globalThis.document?.hidden)) return false;
        if (sleepCheckpoint && !validSleepCheckpoint(sleepCheckpoint, Date.now(), true)) {
            this._player.stopExpiredRecovery(fullscreen);
            return false;
        }
        let output;
        let session;
        let selection;
        if (this._liveSession) {
            const snapshot = this._reader.getSnapshot();
            session = this._liveSession();
            selection = { session, output: snapshot.saved?.['live.output'], autoOnce, acceptedChannelOutput,
                tsVerified: hasVerifiedLiveTs(this._reader),
                allowChannel: this._family ? channel => this._familyCanPlay(channel) : undefined,
                alternate: snapshot.effective?.['live.alternate'] === true };
            output = this._xtreamLive.resolvePlayback(stream, {
                ...selection, current: () => this.isAccountCurrent() && snapshot.ready,
            });
            if (recoveryReference && output.extension !== recoveryReference.extension) {
                this._setOutputInfo({ reason: 'channel-unavailable' }, null);
                return false;
            }
            if (!output.url) {
                if (acceptedChannelOutput !== undefined) this._stop();
                this._setOutputInfo(output, output.autoAvailable ? { stream, record, fullscreen, sleepCheckpoint } : null);
                if (this._isFS) this._goBack();
                return false;
            }
            const { format, reason } = output;
            this._setOutputInfo({ format, reason }, null);
        }
        const playlist = this._playlist;
        const fromPlaylist = playlist?.resolve(stream.stream_id, row => this._familyCanPlay(row));
        if (playlist && (!fromPlaylist || globalThis.document?.hidden)) return false;
        const url = fromPlaylist?.url ?? output?.url ?? this._streamUrl(stream);
        if (playlist && /\.ts(?:[?#]|$)/i.test(url) && !hasVerifiedLiveTs(this._reader)) {
            this._setOutputInfo({ reason: 'ts-unverified' }, null);
            return false;
        }

        const target = this._family && this._familyTarget(stream);
        if (this._family && !this._familyLease?.allows(target)) {
            const lease = this._family.beginPlayback(target);
            if (!lease) return false;
            this._familyLease?.release();
            this._familyLease = lease;
        }
        const protectedItem = this._familyLocked(stream);
        this._playingId = stream.stream_id;
        this._guidePlaying = stream;
        this._syncGuideChannel();
        this._el.infoName.textContent = protectedItem ? familyText('protectedItem') : stream.name || t('unknown');
        this._el.playerPanel.classList.add('info-panel--active');

        // Mark playing card — only update visible ones
        const sid = String(stream.stream_id);
        for (const el of this._el.chList.querySelectorAll('.ch-card')) {
            el.classList.toggle('ch-card--playing', el.dataset.sid === sid);
        }

        this._activatePending?.();
        this._player.load({
            url,
            title: protectedItem ? familyText('protectedItem') : stream.name || t('live'),
            subtitle: 'Live',
            mode: this._isFS && (this._liveSession || playlist) ? 'fullscreen' : 'mini',
            live: true,
            sleepCheckpoint,
            maskReopen: !!this._family,
            onAccessDenied: this._family ? () => this._blockFamilyChannel() : undefined,
            onVerifySource: this._family ? pending => {
                this._el.infoName.textContent = pending ? t('noSelectedChannel')
                    : this._familyLocked(stream) ? familyText('protectedItem') : stream.name || t('unknown');
                if (pending) this._guide?.hide();
                else this._syncGuideChannel();
            } : undefined,
            ...(playlist && {
                channelNavigation: () => this._viewStreams.length > 1,
                authorizeReopen: async current => {
                    const fresh = current() && this.isAccountCurrent() &&
                        playlist.resolve(sid, row => this._familyCanPlay(row));
                    return fresh ? { url: fresh.url, format: /\.m3u8(?:[?#]|$)/i.test(fresh.url) ? 'hls' : 'playlist' }
                        : { reason: 'channel-unavailable' };
                },
            }),
            ...(output && {
                liveOutput: { format: output.format, reason: output.reason },
                savedChannelOutput: acceptedChannelOutput ?? output.editor?.value(),
                channelNavigation: () => this._viewStreams.length > 1,
                liveEditor: output.editor,
                reopenLive: acceptedChannelOutput => this._requestTune(stream, false, false, this._isFS,
                    undefined, { acceptedChannelOutput }),
                authorizeReopen: (current, format) => this._xtreamLive.checkReopen(sid, {
                    session, output: format ?? output.format, tsVerified: selection.tsVerified,
                    allowChannel: selection.allowChannel,
                    current: () => current() && this.isAccountCurrent() && this._familyCanPlay(stream) && this._liveSession() === session,
                }),
                ...(output.alternate && { resolveAlternate: current => this._xtreamLive.resolveAlternate(sid, {
                    ...selection, current: () => current() && this.isAccountCurrent() && this._familyCanPlay(stream) && this._liveSession() === session,
                }, output.format) }),
                onAlternate: decision => this._setOutputInfo(decision, null),
            }),
        });

        this._syncStyleControls();
        if (document.hidden) this._resumeLive = true;
        if (playlist) {
            if (record || !this._historyCurrent) this._historyCurrent = historyCurrent;
            if (record && viewingPrivacy().history && historyCurrent()) playlist.record(sid);
            return true;
        }
        // Record in watch history
        const entry = WatchHistoryEntry.fromPlayRequest({
            url,
            title: stream.name || 'Live TV',
            subtitle: 'Live',
            contentId: String(stream.stream_id || ''),
            contentType: 'live',
            thumbnail: stream.stream_icon || '',
        });
        const scope = accountScope();
        this._recoveryReference = scope && capturePlaybackReference(entry, scope.capture(), Settings);
        if (record || !this._historyCurrent) this._historyCurrent = historyCurrent;
        if (record && historyCurrent()) WatchHistoryService.add(entry, this._accountCurrent);
        return true;
    }

    _usesScopedLiveControls() {
        return Boolean(this._liveSession || this._playlist);
    }

    async _switchChannel(direction) {
        const length = this._viewStreams.length;
        if (length < 2 || this._player.isWaitingForLive()) return;
        const playingIndex = this._usesScopedLiveControls()
            ? this._viewStreams.findIndex(stream => String(stream.stream_id) === String(this._playingId)) : -1;
        const wraps = this._usesScopedLiveControls() && this._reader?.getSnapshot().effective?.['live.wrap'] === true;
        const target = (playingIndex >= 0 ? playingIndex : this._chIdx) + direction;
        const newIdx = wraps ? (target + length) % length : target;
        if (newIdx < 0 || newIdx >= length ||
            String(this._viewStreams[newIdx].stream_id) === String(this._playingId)) return;
        const stream = this._viewStreams[newIdx];
        if (!stream) return;
        if (this._family && !this._familyCanPlay(stream)) {
            const current = () => this.isAccountCurrent() && !globalThis.document?.hidden &&
                this._viewStreams[newIdx] === stream && String(this._playingId) !== String(stream.stream_id);
            if (!await admitFamilyItem(this._family, this._familyTarget(stream), this._familyPrompt, current)) return;
        }
        this._chIdx = newIdx;
        // Legacy fullscreen tuning reloads in mini before returning to its existing fullscreen entry.
        if (await this._requestTune(stream) && !this._usesScopedLiveControls()) this._player.enterFullscreen();
    }

    _stop() {
        this._player.stop();
        this._clearPlaybackState();
    }

    _clearPlaybackState(slept = false) {
        this._familyLease?.release();
        this._familyLease = null;
        this._tuneRequest?.controller?.abort();
        this._tuneRequest = null;
        this._returnTune = null;
        this._resumeLive = false;
        this._setOutputInfo(null, null);
        if (slept && !this._isFS && this._el.outputStatus) {
            this._el.outputStatus.textContent = t('sleepStopped');
            this._el.outputStatus.hidden = false;
        }
        this._playingId = null;
        this._guidePlaying = null;
        if (!this._isFS) this._el.playerPanel.classList.remove('info-panel--active');
        this._el.infoName.textContent = t('noSelectedChannel');
        if (this._region >= 5) this._focusTo(4, this._chIdx);
        this._syncGuideChannel();

        for (const el of this._el.chList.querySelectorAll('.ch-card--playing')) {
            el.classList.toggle('ch-card--playing', false);
        }
    }

    /**
     * Fullscreen: let VideoPlayer handle it entirely.
     * VideoPlayer has its own fullscreen UI (title, controls, progress).
     * We just tell it to go fullscreen and hand over key control.
     */
    _goFullscreen() {
        if (!this._accountCurrent()) return;
        if (this._isFS || !this._player.isActive()) return;
        if (this._autoCandidate?.resume) return this._resumeReturnedTune();
        if (this._player.retryIfFailed()) return;
        this._isFS = true;
        this._timeline?.suspend();
        this._player.enterFullscreen();
        document.removeEventListener('keydown', this._keyHandler);
        // Push a history entry so back exits fullscreen (not the page)
        if (!history.state?.fullscreen) {
            WebOSBackHandler.pushPageState(LiveTVPage.PAGE_ID, { fullscreen: true });
        }
        this._watchBack();
    }

    _watchBack() {
        if (!this._usesScopedLiveControls()) return;
        this._unwatchBack?.();
        this._unwatchBack = WebOSBackHandler.watchPage(() => {
            this._cancelTune(true);
            if (this._isFS) return false;
            if (this._inputActive) {
                this._closeInput(this._region === 1);
                return true;
            }
            if (this._timeline?.active) {
                this._timeline.resetCursor();
                this._syncTimeline();
                return true;
            }
            if (this._el.drawer && !this._el.drawer.hidden) {
                this._focusTo(11, 0);
                return true;
            }
            if (this._autoCandidate) {
                if (this._autoCandidate.resume) this._stop();
                this._setOutputInfo(null, null);
                this._focusTo(4, this._chIdx);
                return true;
            }
            if (!this._player.isActive()) return false;
            this._stop();
            return true;
        });
    }

    _exitFullscreen() {
        this._player.cancelPendingRetry();
        this._isFS = false;
        if (this._player.isActive()) {
            this._player.enterMini();
            if (this._player.isWaitingForLive()) this._setOutputInfo({ reason: 'wait-for-ok' }, { resume: true });
        }
        else {
            this._player.dismissSleepNotice();
            if (this._playingId == null) this._el.playerPanel?.classList.remove('info-panel--active');
        }
        this._focusTo(this._region, this._region === 4 ? this._chIdx : this._catIdx);
        this._watchBack();
        document.addEventListener('keydown', this._keyHandler);
    }

    /**
     * Called by main.js when a back-navigation lands on this same page
     * (e.g. popping a fullscreen history entry).
     */
    onHistoryBack(state) {
        if (this._restoreState || this._returnTune?.recovery) this._cancelTune(true);
        if (this._isFS && !state?.fullscreen) {
            this._exitFullscreen();
        }
    }

    /* ═══════════════ KEY HANDLER ═══════════════ */

    _onKey(e) {
        if (this._isFS || this._guide?.layer) return;

        const action = mapRemoteEvent(e);
        if (!action) return;
        if (this._usesScopedLiveControls() && action === RemoteActions.BACK) {
            e.preventDefault();
            e.stopPropagation();
            this._goBack(e);
            return;
        }
        if (this._usesScopedLiveControls() && e.repeat && action === RemoteActions.OK) {
            e.preventDefault();
            return;
        }

        // Keyboard is open — let typing pass
        if (this._inputActive) {
            const isC = this._region === 1;
            if (action === RemoteActions.BACK) {
                e.preventDefault();
                this._closeInput(isC);
                return;
            }
            if (action === RemoteActions.DOWN) {
                e.preventDefault();
                this._closeInput(isC);
                this._focusTo(isC ? 2 : 4, isC ? this._catIdx : this._chIdx);
                return;
            }
            if (action === RemoteActions.UP) {
                e.preventDefault();
                this._closeInput(isC);
                this._focusTo(0, 0);
                return;
            }
            return; // typing
        }

        e.preventDefault();
        e.stopPropagation();

        if (this._region === 4 && this._vlist && action !== RemoteActions.BACK && action !== RemoteActions.OTHER) {
            const row = this._vlist.nearestVisibleRow(this._chIdx);
            if (row !== this._chIdx || this._prev !== this._vlist.getCellElement(row, 0)) {
                this._focusTo(4, row);
                if (action !== RemoteActions.OK) return;
            }
        }

        switch (action) {
            case RemoteActions.BACK:
                if (this._autoCandidate && !this._player.isActive()) {
                    this._setOutputInfo(null, null);
                    this._focusTo(4, this._chIdx);
                }
                else this._player.isActive() ? this._stop() : this._goBack();
                break;
            case RemoteActions.OK: this._enter(); break;
            case RemoteActions.CHANNEL_UP:
                if (this._usesScopedLiveControls() && this._player.isActive()) this._switchChannel(-1);
                break;
            case RemoteActions.CHANNEL_DOWN:
                if (this._usesScopedLiveControls() && this._player.isActive()) this._switchChannel(1);
                break;
            case RemoteActions.UP: this._up(); break;
            case RemoteActions.DOWN: this._down(); break;
            case RemoteActions.LEFT: isRtl() ? this._right() : this._left(); break;
            case RemoteActions.RIGHT: isRtl() ? this._left() : this._right(); break;
            case RemoteActions.RED:
                if (this._region === 4) {
                    this._toggleChannelFavourite(this._viewStreams[this._chIdx]);
                }
                break;
        }
    }

    _closeInput(isCat) {
        this._inputActive = false;
        const inp = isCat ? this._el.catSearch : this._el.chSearch;
        inp.blur();
        this._focusTo(isCat ? 1 : 3, 0);
    }

    /* ═══════════════ NAVIGATION ═══════════════ */

    _up() {
        if (this._el.category) {
            if (this._region === 1) return this._focusTo(11, 0);
            if (this._region === 11) return this._focusTo(0, 0);
            if (this._region === 3) return this._focusTo(this._nav ? 11 : 0, 0);
            if (this._region === 4 && this._chIdx === 0 && !this._nav) return this._focusTo(11, 0);
        }
        if (this._appStyle && (this._region === 1 || this._region === 3)) return this._focusTo(0, 0);
        switch (this._region) {
            case 0: break;
            case 2:
                if (this._catIdx > 0) this._focusTo(2, this._catIdx - 1);
                else this._focusTo(1, 0);
                break;
            case 4:
                if (this._chIdx > 0) this._focusTo(4, this._chIdx - 1);
                else this._focusTo(3, 0);
                break;
            case 9:
                if (this._el.guideOpen && !this._el.guideOpen.hidden) this._focusTo(8, 0);
                else this._focusTo(4, this._chIdx);
                break;
            case 7: case 5: case 8:
                if (this._region === 5 && this._el.guideRefresh && !this._el.guideRefresh.hidden) this._focusTo(9, 0);
                else this._focusTo(4, this._chIdx);
                break;
            case 10:
                this._focusTo(4, this._chIdx);
                break;
            case 6:
                this._focusTo(5, 0);
                break;
        }
    }

    _down() {
        if (this._el.category) {
            if (this._region === 0 || this._region === 12) return this._focusTo(11, 0);
            if (this._region === 11) return this._focusTo(this._nav ? 3 : 4, this._chIdx);
            if (this._region === 3 && !this._nav) return this._focusTo(11, 0);
        }
        switch (this._region) {
            case 0:
                this._focusTo(2, this._catIdx);
                break;
            case 1:
                this._el.catSearch.blur();
                this._focusTo(2, 0);
                break;
            case 2:
                if (this._catIdx < this._visCatEls.length - 1) this._focusTo(2, this._catIdx + 1);
                break;
            case 3:
                this._el.chSearch.blur();
                this._focusTo(4, 0);
                break;
            case 4:
                if (this._chIdx < this._viewStreams.length - 1) this._focusTo(4, this._chIdx + 1);
                else this._focusInfo();
                break;
            case 7:
                if (this._el.guideOpen && !this._el.guideOpen.hidden) this._focusTo(8, 0);
                else if (this._el.guideRefresh && !this._el.guideRefresh.hidden) this._focusTo(9, 0);
                break;
            case 8:
                this._focusTo(9, 0);
                break;
            case 9:
                if (this._player.isActive()) this._focusTo(5, 0);
                break;
            case 5:
                this._focusTo(6, 0);
                break;
            case 6:
                if (this._el.familyLock && !this._el.familyLock.hidden) this._focusTo(10, 0);
                break;
        }
    }

    _right() {
        if (this._region === 4 && this._timeline?.move(1)) return;
        if (this._categorySidebar.clearLockFocus()) return;
        if (this._region === 12) return this._focusTo(12, this._navIndex + 1);
        if (this._region === 11) return this._stepCategory(1);
        if (this._el.category && this._region === 0) return this._focusTo(3, 0);
        if (this._el.drawer && !this._el.drawer.hidden) return this._focusTo(11, 0);
        switch (this._region) {
            case 0: case 1: case 2:
                if (this._viewStreams.length) this._focusTo(4, this._chIdx);
                else this._focusInfo();
                break;
            case 3: case 4:
                this._focusInfo();
                break;
            case 5: case 6: case 7: case 8: case 9:
                if (this._el.familyLock && !this._el.familyLock.hidden) this._focusTo(10, 0);
                break;
        }
    }

    _left() {
        if (this._region === 4 && this._timeline?.move(-1)) return;
        if (this._region === 12) return this._focusTo(12, this._navIndex - 1);
        if (this._region === 11) return this._stepCategory(-1);
        if (this._el.category && this._region === 3) return this._focusTo(this._nav ? 11 : 0, 0);
        if (this._el.category && this._region === 4) return this._focusTo(11, 0);
        if (this._region === 2) return this._categorySidebar.focusLock();
        switch (this._region) {
            case 3: case 4:
                this._focusTo(2, this._catIdx);
                break;
            case 5: case 6: case 7: case 8: case 9: case 10:
                this._focusTo(4, this._chIdx);
                break;
        }
    }

    _enter() {
        switch (this._region) {
            case 0: this._goBack(); break;
            case 11: return this._openCategories();
            case 12: return this._nav[this._navIndex].click();
            case 1:
                this._el.catSearch.focus();
                this._inputActive = true;
                break;
            case 2: {
                const el = this._visCatEls[this._catIdx];
                if (el && this._categorySidebar.lockFocus) return this._categorySidebar.toggle(el.dataset.cid);
                if (el) return this._pickCat(el.dataset.cid);
                break;
            }
            case 3:
                this._el.chSearch.focus();
                this._inputActive = true;
                break;
            case 4: {
                if (this._timeline?.active) return this._guide.show();
                return this._activateChannel(this._viewStreams[this._chIdx]);
            }
            case 5:
                if (this._player.isActive()) this._goFullscreen();
                break;
            case 10:
                return this._toggleFamilyLock();
            case 7:
                return this._useAutoOnce();
            case 8:
                return this._guide?.show();
            case 9:
                return this._guide?.refreshSummary();
            case 6:
                this._stop();
                break;
        }
    }

    /* ═══════════════ FOCUS — 2 DOM writes max ═══════════════ */

    _focusTo(region, index) {
        this._browseInput.focus++;
        this._categorySidebar.clearLockFocus();
        // Remove old
        if (this._prev) {
            const c = this._prev.className;
            if (c.includes(' focused')) {
                this._prev.className = c.replace(' focused', '');
            }
        }

        if ((region === 5 || region === 6) && !this._player.isActive()) {
            region = 4;
            index = this._chIdx;
        }
        if ((region === 7 && !this._autoCandidate) || (region === 8 && this._el.guideOpen?.hidden !== false) ||
            (region === 9 && this._el.guideRefresh?.hidden !== false)) { region = 4; index = this._chIdx; }
        if (region === 2 && !this._visCatEls.length) region = 1;
        if (region === 4 && !this._vlist) region = 3;
        if (region === 10 && this._el.familyLock?.hidden !== false) region = 3;
        if ((region === 11 && !this._el.category) || (region === 12 && !this._nav)) region = 0;
        if (region === 0 && this._nav) { region = 12; index = this._navIndex ?? 1; }
        if (this._el.drawer) {
            this._el.drawer.hidden = region !== 1 && region !== 2;
            this._el.category.setAttribute('aria-expanded', String(!this._el.drawer.hidden));
        }
        this._region = region;
        let target = null;

        switch (region) {
            case 11:
                target = this._el.category;
                break;
            case 12: {
                const last = this._nav.length - 1;
                const limit = this._nav[last].dataset.page === PAGES.SETTINGS && this.isPreviewActive() ? last - 1 : last;
                this._navIndex = Math.max(0, Math.min(limit, index));
                target = this._nav[this._navIndex];
                break;
            }
            case 0:
                target = this._el.back;
                break;
            case 1:
                target = this._el.catSearch.parentElement;
                break;
            case 2:
                this._catIdx = Math.max(0, Math.min(index, this._visCatEls.length - 1));
                target = this._visCatEls[this._catIdx];
                break;
            case 3:
                target = this._el.chSearch.parentElement;
                break;
            case 4: {
                this._chIdx = Math.max(0, Math.min(index, this._viewStreams.length - 1));
                // VirtualList: ensure row is visible, then get cell element
                if (this._vlist) {
                    const row = Math.floor(this._chIdx / CH_COLUMNS);
                    const col = this._chIdx % CH_COLUMNS;
                    this._vlist.ensureRowVisible(row);
                    target = this._vlist.getCellElement(row, col);
                }
                break;
            }
            case 5:
                target = this._el.infoFs;
                break;
            case 8:
                target = this._el.guideOpen;
                break;
            case 9:
                target = this._el.guideRefresh;
                break;
            case 10:
                target = this._el.familyLock;
                break;
            case 7:
                target = this._el.outputAuto;
                break;
            case 6:
                target = this._el.infoStop;
                break;
        }

        if (target) {
            target.className += ' focused';
            // For categories, manual scroll
            if (region === 2) this._scrollTarget(target);
            this._prev = target;
        }
        this._syncGuideChannel();
        this._syncFamilyLock();
    }

    _scrollTarget(el) {
        const box = this._el.catList;
        if (!box) return;
        const bt = box.getBoundingClientRect();
        const et = el.getBoundingClientRect();
        if (et.top < bt.top + 4) {
            box.scrollTop -= (bt.top - et.top + 12);
        } else if (et.bottom > bt.bottom - 4) {
            box.scrollTop += (et.bottom - bt.bottom + 12);
        }
    }

    /* ═══════════════ CLOCK ═══════════════ */

    _clockStart() {
        this._clockTick();
        this._clockTimer = setInterval(() => this._clockTick(), 30000);
    }

    _clockTick() {
        this._el.time.textContent = formatters().clock(new Date());
        this._guide?.tick();
        this._syncTimeline();
    }

    _goBack(event) {
        this._cancelTune(true);
        if (this._usesScopedLiveControls()) WebOSBackHandler.requestBack(event);
        else window.history.back();
    }
}

export default LiveTVPage;
