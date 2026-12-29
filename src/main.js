// CSS imports — Vite bundles these into app.css
import './styles/global.css';
import './components/BrowseLayout/StyleViews.css';
import './pages/splash/splash.css';
import './pages/login/login.css';
import './pages/home/home.css';
import './pages/settings/settings.css';
import './pages/livetv/livetv.css';
import './pages/movies/media.css';
import './components/VideoPlayer/VideoPlayer.css';
import './components/QuickSettings/QuickSettings.css';
import './components/MediaCard/MediaCard.css';
import './pages/details/details.css';
import './pages/details/sidebar.css';
import './pages/details/cinematic.css';
import './pages/details/quick-browse.css';
import './pages/player/player.css';
import './components/ResumeAlert/ResumeAlert.css';

import SplashPage from './pages/splash/SplashPage.js';
import LoginPage from './pages/login/login.js';
import HomePage from './pages/home/home.js';
import { signOutReview } from './pages/settings/AccountText.js';
import SettingsPage from './pages/settings/SettingsPage.js';
import FamilyPrompt from './components/FamilyPrompt/FamilyPrompt.js';
import './components/FamilyPrompt/FamilyPrompt.css';
import { admitFamilyItem } from './components/FamilyPrompt/familyAdmission.js';
import { familyTarget, familyPlayTarget, familySavedTarget } from './services/FamilyTargets.js';
import { familyCatalogue } from './api/FamilyCatalogue.js';
import { captureTitleMembership, checkTitleMembership } from './services/TitleMembership.js';
import XtreamAuth from './api/XtreamAuth.js';
import LiveService from './api/LiveService.js';
import XtreamClient from './api/XtreamClient.js';
import VodService from './api/VodService.js';
import EpgService from './api/EpgService.js';
import { playlistStorageKey } from './integrations/settings/PlaylistStorage.js';
import { mapRemoteEvent } from './input/RemoteKeyMapper.js';
import { RemoteActions } from './input/RemoteActions.js';
import SeriesService from './api/SeriesService.js';
import { validGuideZone } from './models/EpgEntry.js';
import { archiveRequest } from './services/GuidePolicy.js';
import { capturePlaybackReference, isMediaId } from './services/PlaybackReference.js';
import Settings from './config/settings.js';
import { createCatalog, SCREEN_STYLE_IDS } from './settings/index.js';
import { liveCapabilitiesForDevice } from './services/LiveOutputPolicy.js';
import { captionStyleIds } from './services/CaptionCues.js';
import { playbackCapabilities } from './services/PlaybackPolicy.js';
import { browseCapabilities, browseValues, createBrowseVisit } from './services/BrowsePolicy.js';
import { createLocaleAdapter, localeCapabilities } from './i18n/LocaleAdapter.js';
import { translate } from './i18n/translate.js';
import { appearanceCapabilities, appStyleCapability, createAppearanceAdapter, screenStyleCapability } from './integrations/settings/AppearanceAdapter.js';
import { createRetentionMaintenance, familyStorageKey } from './integrations/settings/DataActions.js';
import { createDiagnosticsActions } from './services/DiagnosticsActions.js';
import { networkCapabilities } from './services/NetworkPreferences.js';
import { createRetainedAccountScope } from './services/RetainedAccountScope.js';
import { accountScope, captureAccountGuard, configureAccountScope } from './services/AccountScope.js';
import { createScopedViewingActions } from './services/ScopedViewingData.js';
import { invalidateViewingWrites, viewingPrivacy } from './services/ViewingPrivacy.js';
import { savePlayback, clearPlayback, familyRecoveryIntent, takePlayback } from './services/PlaybackRecovery.js';
import LiveTVPage from './pages/livetv/LiveTVPage.js';
import MoviesPage from './pages/movies/MoviesPage.js';
import SeriesPage from './pages/series/SeriesPage.js';
import MediaDetailsPage from './pages/details/MediaDetailsPage.js';
import PlayerPage from './pages/player/PlayerPage.js';
import TemplateEngine from './utils/templateEngine.js';
import { layoutMetrics } from './utils/LayoutMetrics.js';
import templates from 'virtual:templates';
import appinfo from '../webos/appinfo.json' with { type: 'json' };
import WebOSBackHandler from './utils/WebOSBackHandler.js';
import { PAGES, EVENTS, SELECTORS } from './config/AppConstants.js';
import WatchHistoryService from './services/WatchHistoryService.js';
import FavouritesService from './services/FavouritesService.js';
import PlaybackProgressService from './services/PlaybackProgressService.js';
import EpisodeNotificationsService from './services/EpisodeNotificationsService.js';
import ImageCache from './utils/ImageCache.js';
import { checkFollowedSeries } from './services/EpisodeChecks.js';
import { EpisodeCheckScheduler } from './tasks/EpisodeCheckScheduler.js';

function saveDefaultFit(bridge) {
    if (!bridge) return undefined;
    return (value, expectedRevision) => bridge.writer.commit({
        scope: 'account', expectedRevision, values: { 'player.fit': value },
    });
}

// The default package keeps its existing unscoped contrast preference.
function legacySettings(current) {
    const id = 'appearance.highContrast';
    const definition = createCatalog().definitions.find(item => item.id === id);
    return {
        reader: {
            getSnapshot: () => ({ ready: true, effective: { [id]: !!Settings.ui.highContrast }, revisions: {} }),
            listSections: () => [{ id: 'appearance', items: [definition] }],
            subscribe: () => () => {},
        },
        writer: {
            commit({ values }) {
                return Settings.setUiConfig({ highContrast: values[id] }, current);
            },
        },
    };
}

// Activate only this screen's layout. Media defaults keep their next-load timing.
function appStyle(bridge, screenId) {
    const independent = screenId && bridge?.screenStyleEnabled?.(screenId);
    if (!independent && !bridge?.appStyleEnabled) return undefined;
    const id = independent ? screenId : 'appearance.appStyle';
    const reader = bridge.reader;
    let snapshot = reader.getSnapshot();
    if (!snapshot.ready || snapshot.errors?.appearance) return 'sidebar';
    if (snapshot.pending?.includes(id)) {
        bridge.activatePending(id);
        snapshot = reader.getSnapshot();
    }
    return snapshot.ready ? snapshot.effective[id] : undefined;
}

export class App {
    constructor(scope = null, createTrackAdapter, verifyCatchup) {
        this._scope = scope;
        this._familyPrompt = scope?.createFamily && new FamilyPrompt(WebOSBackHandler);
        this._createTrackAdapter = createTrackAdapter;
        this._verifyCatchup = verifyCatchup;
        this._episodes = new EpisodeCheckScheduler({
            run: checkFollowedSeries,
            settings: () => {
                const enabled = XtreamAuth.isAuthenticated() && !this._playlist() && EpisodeNotificationsService.isEnabled();
                const check = accountScope()?.bridge?.reader.getSnapshot().effective?.['notifications.check'] ?? 'startup';
                return { enabled, check, lastSuccess: enabled && check === 'daily' ? EpisodeNotificationsService.lastSuccess() : undefined };
            },
        });
        this._locale = scope ? createLocaleAdapter(document.documentElement) : null;
        this._appearance = scope ? createAppearanceAdapter(document.documentElement, layoutMetrics) : null;
        this._container = null;
        this._currentPage = null;
        this._savedPageState = null;
        this._savedPageId = null;
        this._homeReturn = null;
    }

    async init() {
        this._container = document.querySelector(SELECTORS.APP_CONTAINER);

        if (!this._container) {
            console.error('[App] #app element not found');
            return;
        }

        // Register bundled templates
        TemplateEngine.registerTemplates(templates);

        // Mount splash — renders content into the #splash placeholder in index.html
        this._applyLocale(null);
        this._splash = new SplashPage();
        await this._splash.mount();

        // Install WebOS back button handler to prevent platform exit prompts
        WebOSBackHandler.install();

        // The production entry point supplies no scope until the T6/T11a gate.
        configureAccountScope(this._scope);
        if (this._scope?.retention) {
            const scope = this._scope;
            this._retentionMaintenance = createRetentionMaintenance({
                retention: scope.retention, clock: scope.clock,
                refreshPreview: () => scope.bridge?.appearanceLibrary?.currentPreview(),
            });
        }
        XtreamAuth.onConnectionChanged = () => {
            this._scope?.playlists?.reset();
            clearTimeout(this._playlistExpiryTimer);
            this._playlistExpiryTimer = null;
            this._playlistAccess?.access.revoke();
            this._playlistAccess = null;
            this._familyPrompt?.cancel({ history: false });
            WebOSBackHandler.resetNavigation();
            this._episodes.stop();
            this._unwatchEpisodeSettings?.();
            this._unwatchEpisodeSettings = null;
            WatchHistoryService.invalidate();
            FavouritesService.invalidate();
            PlaybackProgressService.invalidate();
            EpisodeNotificationsService.invalidate();
            this._savedPageId = null;
            this._savedPageState = null;
            this._homeReturn = null;
            this._playerFromDetails = false;
            if (this._currentPage?.constructor.PAGE_ID !== PAGES.LOGIN) this._destroyCurrent();
            this._appearance?.sync(null);
            this._applyLocale(null);
        };
        this._bindGlobalEvents();

        const session = await this._splash.run();
        this._applyAppearance();
        this._retentionMaintenance?.run();
        let visibilityRevision = 0;
        document.addEventListener('visibilitychange', async () => {
            const revision = ++visibilityRevision;
            if (!document.hidden) this._retentionMaintenance?.run();
            if (!XtreamAuth.isAuthenticated()) return;
            if (document.hidden) {
                this._viewingTitle?.membership.revoke();
                this._familyPrompt?.cancel();
                accountScope()?.family?.revoke();
                this._playlistAccess?.access.revoke();
                this._scope?.playlists?.cancel();
                this._episodes.hide();
                this._cancelNotificationDetails();
                this._currentPage?.onBackground?.();
                const playlists = this._scope?.playlists;
                if (this._playlist()) {
                    const intent = this._currentPage?.getPlaylistRecovery?.();
                    if (!intent || !viewingPrivacy().history || !playlists.saveResume(intent)) playlists.clearResume();
                } else {
                    savePlayback(this._currentPage, {
                        fromDetails: this._playerFromDetails,
                        listPage: this._savedPageId,
                        listState: this._savedPageState,
                    });
                }
            } else {
                if (this._expirePlaylistIfNeeded()) return;
                const session = XtreamAuth.getSession();
                const sameAccount = XtreamAuth.captureSessionGuard();
                const current = () => visibilityRevision === revision && !document.hidden &&
                    sameAccount() && !!session && session === XtreamAuth.getSession();
                const playlists = this._scope?.playlists;
                const foregroundPage = this._currentPage;
                const recovery = playlists?.recoverPending(current);
                if (recovery) await recovery;
                if (!current()) return;

                clearPlayback();
                playlists?.clearResume();
                if (playlists && !this._currentPage) await this._showHome(session, true);
                if (!current()) return;
                if (this._currentPage === foregroundPage) foregroundPage?.onForeground?.();
                this._episodes.opportunity();
            }
        });

        if (session) {
            await this._showAuthenticated(session);
        } else {
            await this._showLogin();
        }

        // Start the check while the initial catalogue transfers are still shareable.
        const dismissed = this._splash.dismiss();
        if (session === XtreamAuth.getSession() && session) this._startEpisodeChecks(session);
        await dismissed;
    }

    _startEpisodeChecks(session) {
        if (session !== XtreamAuth.getSession()) return;
        this._episodes.start(session);
        this._unwatchEpisodeSettings?.();
        const reader = accountScope()?.bridge?.reader;
        let previous = reader?.getSnapshot();
        this._unwatchEpisodeSettings = reader?.subscribe(() => {
            const snapshot = reader.getSnapshot();
            const enabledChanged = previous.saved['notifications.enabled'] !== snapshot.saved['notifications.enabled'];
            const scheduleChanged = previous.effective['notifications.check'] !== snapshot.effective['notifications.check'];
            const privacyChanged = previous.effective['privacy.record'] !== snapshot.effective['privacy.record'];
            previous = snapshot;
            if (enabledChanged || scheduleChanged || privacyChanged) this._episodes.hide();
            if (enabledChanged) EpisodeNotificationsService.notifyEnabledChange();
        });
        this._episodes.opportunity({ startup: true });
    }

    _guideContext() {
        if (!accountScope()?.bridge) return undefined;
        return {
            providerZone: () => {
                const zone = XtreamAuth.getSession()?.serverInfo?.timezone;
                return validGuideZone(zone) ? zone : undefined;
            },
            catchup: () => this._catchupContract(),
            checkNow: () => this._episodes.checkNow(),
            playArchive: (entry, channel, current, signal) => this._prepareCatchup(entry, channel, current, signal),
        };
    }

    _catchupContract() {
        const binding = accountScope()?.capture();
        if (!binding || !this._verifyCatchup || !XtreamAuth.getSession()) return null;
        try {
            const contract = this._verifyCatchup({ ownerId: binding.ownerId, sourceId: binding.sourceId });
            return contract?.allowed === true && contract.format === 'xtream-seconds' && validGuideZone(contract.zone)
                ? { ...contract } : null;
        } catch { return null; }
    }

    async _prepareCatchup(entry, selected, current, signal) {
        const page = this._currentPage;
        const session = XtreamAuth.getSession();
        const bridge = accountScope()?.bridge;
        const sameAccount = XtreamAuth.captureSessionGuard();
        const active = () => current() && sameAccount() && session === XtreamAuth.getSession() &&
            page === this._currentPage && !document.hidden;
        const family = this._family();
        const permitted = channel => !family || family.access.allows(familyTarget(family.access, 'live', channel));
        if (!active() || !permitted(selected) || !bridge?.reader.getSnapshot().effective['guide.catchup']) return null;
        try {
            const channel = await LiveService.getArchiveChannel(selected.stream_id, { session, current: active, signal });
            if (!active() || !channel || !permitted(channel) || String(channel.stream_id) !== String(selected.stream_id) ||
                !archiveRequest(entry, channel, Date.now(), this._catchupContract())) return null;
            return () => {
                if (!sameAccount() || page !== this._currentPage || document.hidden) return;
                this._showCatchup(page, entry, channel, session, bridge, sameAccount);
            };
        } catch { return null; }
    }

    async _showCatchup(livePage, entry, channel, session, bridge, sameAccount) {
        const family = this._family();
        const target = family && familyTarget(family.access, 'live', channel);
        if (family && !family.access.allows(target)) return;
        this._savedPageId = PAGES.LIVETV;
        this._savedPageState = { ...livePage.getState(), playingId: null, fullscreen: false };
        clearPlayback();
        this._destroyCurrent();
        const page = this._currentPage = new PlayerPage({
            reader: bridge.reader, navigation: WebOSBackHandler, createTrackAdapter: this._createTrackAdapter,
            family: family && { access: family.access, target },
        });
        WebOSBackHandler.pushPageState(PAGES.CATCHUP);
        const currentArchive = () => page === this._currentPage && !document.hidden && sameAccount() &&
            session === XtreamAuth.getSession() && !session.userInfo?.isExpired?.() &&
            bridge.reader.getSnapshot().effective['guide.catchup'];
        const resolve = channel => archiveRequest(entry, channel, Date.now(), this._catchupContract());
        await page.mount(this._container, {
            contentType: 'catchup',
            title: entry.title || translate('guideUnknownProgram'),
            subtitle: translate('guideWatchArchive'),
            archiveSource: () => {
                if (!currentArchive() || family) return null;
                const request = resolve(channel);
                return request && LiveService.getTimeshiftUrl(request.streamId, request.duration, request.start);
            },
            admitArchive: family ? async (current, allows) => {
                const active = () => current() && currentArchive();
                if (!active()) return null;
                const verified = await LiveService.getArchiveChannel(target.id, { session, current: active });
                const fresh = verified && familyTarget(family.access, 'live', verified);
                if (!fresh || fresh.id !== target.id || !active() || !allows(fresh) || !resolve(verified)) return null;
                return {
                    target: fresh,
                    source: () => {
                        if (!active() || !allows(fresh)) return null;
                        const request = resolve(verified);
                        return request && LiveService.getTimeshiftUrl(request.streamId, request.duration, request.start);
                    },
                };
            } : undefined,
        });
    }

    _applyLocale(reader) {
        if (!this._locale) return;
        this._locale.sync(reader);
        document.title = translate('playerTitle');
    }

    _applyAppearance() {
        if (this._appearance) {
            const reader = accountScope()?.bridge?.reader;
            this._appearance.sync(reader);
            this._applyLocale(reader);
            return;
        }
        document.documentElement.classList.toggle('high-contrast', !!Settings.ui.highContrast);
    }

    // ─── Page navigation ─────────────────────────────────────────

    async _restorePlayback({ liveState, liveReference, sleepCheckpoint, streamInfo, listPage, listState, itemInfo }, admitted) {
        // Rebuild Back destinations without mounting or fetching the intermediate pages.
        WebOSBackHandler.pushPageState(PAGES.HOME);
        if (liveState) return this._showLiveTV(false,
            admitted ? { ...liveState, familyCategoryId: admitted.target.categoryId } : liveState,
            liveReference, sleepCheckpoint);
        if (listPage) {
            this._savedPageId = listPage;
            this._savedPageState = listState;
            WebOSBackHandler.pushPageState(listPage);
        }
        if (itemInfo) WebOSBackHandler.pushPageState(PAGES.DETAILS, { itemInfo });
        await this._showPlayer(streamInfo, true, admitted);
    }

    async _showLogin(skipPush) {
        this._destroyCurrent();
        this._appearance?.sync(null);
        this._applyLocale(null);
        const page = this._currentPage = new LoginPage();
        await page.mount(this._container);
        if (!skipPush && page === this._currentPage) WebOSBackHandler.pushPageState(PAGES.LOGIN);
    }

    async _showAuthenticated(session) {
        if (this._scope?.playlists) {
            await this._scope.playlists.hydrate();
            if (session !== XtreamAuth.getSession()) return;
            if (this._playlist()) {
                this._schedulePlaylistExpiry();
                clearPlayback();
                const intent = this._scope.playlists.takeResume();
                if (intent && viewingPrivacy().history) {
                    await this._showHome(session);
                    if (session !== XtreamAuth.getSession() || !this._playlist()) return;
                    return this._showLiveTV(false, null, null, undefined, undefined, intent);
                }
                return this._showStart(session);
            }
        }
        const family = this._family();
        let admitted;
        if (family) {
            const intent = familyRecoveryIntent(family.access);
            if (intent) {
                admitted = await this._familyAdmission(family, intent, { automatic: true });
                if (session !== XtreamAuth.getSession()) return;
                if (admitted && intent.episode) {
                    admitted.episode = await this._verifyFamilyEpisode(family, admitted.target, intent.episode);
                    if (!admitted.episode) admitted = null;
                }
                if (session !== XtreamAuth.getSession()) return;
                if (!admitted) {
                    clearPlayback();
                    return this._showStart(session);
                }
            }
        }
        const recovery = takePlayback(admitted?.target, admitted?.episode);
        return recovery ? this._restorePlayback(recovery, admitted) : this._showStart(session);
    }

    async _showStart(session) {
        const reader = accountScope()?.bridge?.reader;
        const preference = browseValues(reader)['home.start'];
        const start = this._playlist() && preference !== 'live' ? 'home' : preference;
        const destinations = { live: PAGES.LIVETV, movies: PAGES.MOVIES, series: PAGES.SERIES };
        const target = Object.prototype.hasOwnProperty.call(destinations, start) ? destinations[start] : null;
        if (!target) return this._showHome(session);

        const current = XtreamAuth.captureSessionGuard();
        WebOSBackHandler.pushPageState(PAGES.HOME);
        WebOSBackHandler.pushPageState(target);
        let returned = false;
        const unavailable = page => {
            if (returned || !current() || this._currentPage !== page) return;
            returned = true;
            WebOSBackHandler.requestBack();
        };
        if (target === PAGES.LIVETV) return this._showLiveTV(true, null, null, undefined, unavailable);
        if (target === PAGES.MOVIES) return this._showMovies(true, null, unavailable);
        return this._showSeries(true, null, unavailable);
    }

    async _showHome(session, skipPush, settingsReturn) {
        this._destroyCurrent(PAGES.HOME);
        const bridge = accountScope()?.bridge;
        const reader = bridge?.reader;
        const page = this._currentPage = new HomePage({
            appStyle: appStyle(bridge, SCREEN_STYLE_IDS.home),
            family: this._family(),
            playlist: this._playlist(),
            playlistAccess: this._familyForPlaylist()?.access,
            browse: reader ? browseValues(reader) : undefined,
            signOut: minute => this._currentPage === page && this._signOut(minute),
            onLegacyFollowsRestored: () => {
                if (this._currentPage !== page || session !== XtreamAuth.getSession()) return;
                EpisodeNotificationsService.invalidate();
                this._episodes.stop();
                this._startEpisodeChecks(session);
            },
        });
        const current = XtreamAuth.captureSessionGuard();
        await page.mount(this._container, session);
        if (page !== this._currentPage || !current()) return;
        if (settingsReturn) page.restoreSettingsReturn(settingsReturn);
        if (!skipPush) WebOSBackHandler.pushPageState(PAGES.HOME);
        await page.offerProgressRecovery();
    }

    _showSettings(homeReturn, skipPush = false) {
        const scope = accountScope();
        const current = XtreamAuth.captureSessionGuard();
        const bridge = scope ? scope.bridge : legacySettings(current);
        const diagnostics = scope && bridge ? createDiagnosticsActions(scope,
            () => current() && XtreamAuth.isAuthenticated(), appinfo.version) : undefined;
        const xtreamViewing = createScopedViewingActions(scope, kind => {
            if (kind === 'favourites') FavouritesService.refresh();
            if (kind === 'progress') PlaybackProgressService.invalidate();
        });
        const viewing = () => this._playlist()?.viewingActions ?? xtreamViewing;
        if (homeReturn != null) this._homeReturn = homeReturn;
        this._destroyCurrent();
        const page = this._currentPage = new SettingsPage({
            reader: bridge?.reader, writer: bridge?.writer, applyAppearance: () => this._applyAppearance(),
            account: bridge?.account, library: bridge?.appearanceLibrary, guideContext: this._guideContext(),
            family: scope?.family ? { access: scope.family, prompt: this._familyPrompt,
                activePlaylist: () => this._playlist(), playlistFamily: () => this._familyForPlaylist()?.access } : null,
            playlists: scope?.playlists?.management, activePlaylist: () => this._playlist(),
            viewingActions: xtreamViewing && {
                list: (...args) => viewing()?.list(...args),
                review: (...args) => viewing()?.review(...args),
                remove: (...args) => viewing()?.remove(...args),
            },
            eraseLocal: () => this._currentPage === page && this._eraseLocal(),
            readSummary: scope && bridge ? XtreamAuth.captureAccountSummary() : null, diagnostics,
            reviewSignOut: language => signOutReview(scope, language),
            signOut: minute => this._currentPage === page && this._signOut(minute),
        });
        if (!skipPush) WebOSBackHandler.pushPageState(PAGES.SETTINGS);
        page.mount(this._container).catch(() => {
            if (this._currentPage === page) WebOSBackHandler.requestBack();
        });
    }

    async _showLiveTV(skipPush, restoreState, recoveryReference, sleepCheckpoint, unavailable, selectedChannel) {
        this._leaveForContent();
        const bridge = accountScope()?.bridge;
        const visit = bridge ? createBrowseVisit(bridge, 'live', XtreamAuth.captureSessionGuard()) : undefined;
        const playlist = this._playlist();
        const page = this._currentPage = new LiveTVPage(this._appearance?.metrics(), bridge?.reader,
            bridge && !playlist ? () => XtreamAuth.getSession() : undefined, bridge?.activatePending, saveDefaultFit(bridge),
            this._createTrackAdapter, playlist ? undefined : visit, playlist ? undefined : this._guideContext(),
            playlist ? this._familyForPlaylist(playlist) : this._family(), playlist,
            this._scope?.playlists?.selected().live, appStyle(bridge, SCREEN_STYLE_IDS.live));
        if (!skipPush) WebOSBackHandler.pushPageState(PAGES.LIVETV);
        await this._mountCatalogue(page, callback => page.mount(this._container, playlist ? null : restoreState,
            playlist ? null : recoveryReference, sleepCheckpoint, callback, selectedChannel), unavailable);
    }

    async _mountCatalogue(page, mount, unavailable) {
        try {
            await mount(unavailable && (() => unavailable(page)));
        } catch (error) {
            if (!unavailable) throw error;
            unavailable(page);
        }
    }

    _posterGridMetrics() {
        const bridge = accountScope()?.bridge;
        if (bridge?.reader.getSnapshot().pending?.includes('browse.density')) {
            bridge.activatePending('browse.density');
            this._appearance?.sync(bridge.reader);
        }
        return this._appearance?.metrics();
    }

    async _showMovies(skipPush, restoreState, unavailable) {
        if (this._playlist()) return this._showHome(XtreamAuth.getSession(), true);
        this._leaveForContent(PAGES.MOVIES);
        const current = XtreamAuth.captureSessionGuard();
        const bridge = accountScope()?.bridge;
        const visit = bridge ? createBrowseVisit(bridge, 'movies', current) : undefined;
        const page = this._currentPage = new MoviesPage(
            this._posterGridMetrics(), visit, this._family(), appStyle(bridge, SCREEN_STYLE_IDS.movies),
        );
        await this._mountCatalogue(page, callback => page.mount(this._container, restoreState, callback), unavailable);
        if (!skipPush && page === this._currentPage && current()) WebOSBackHandler.pushPageState(PAGES.MOVIES);
    }

    async _showSeries(skipPush, restoreState, unavailable) {
        if (this._playlist()) return this._showHome(XtreamAuth.getSession(), true);
        this._leaveForContent(PAGES.SERIES);
        const current = XtreamAuth.captureSessionGuard();
        const bridge = accountScope()?.bridge;
        const visit = bridge ? createBrowseVisit(bridge, 'series', current) : undefined;
        const page = this._currentPage = new SeriesPage(
            this._posterGridMetrics(), visit, this._family(), appStyle(bridge, SCREEN_STYLE_IDS.series),
        );
        await this._mountCatalogue(page, callback => page.mount(this._container, restoreState, callback), unavailable);
        if (!skipPush && page === this._currentPage && current()) WebOSBackHandler.pushPageState(PAGES.SERIES);
    }

    _playlist() {
        const source = this._scope?.playlists?.selected();
        return source?.kind === 'playlist' ? source : undefined;
    }

    _familyForPlaylist(source = this._playlist()) {
        const base = accountScope()?.family;
        if (!source || !base?.status().enabled) return;
        if (this._playlistAccess?.source !== source) {
            this._playlistAccess?.access.revoke();
            const access = base.forSource(source.id, source.current);
            if (!access) return;
            this._playlistAccess = { source, access, prompt: this._familyPrompt };
        }
        return this._playlistAccess.access.status().enabled ? this._playlistAccess : undefined;
    }

    _schedulePlaylistExpiry() {
        clearTimeout(this._playlistExpiryTimer);
        this._playlistExpiryTimer = null;
        const seconds = XtreamAuth.getSession()?.userInfo?.expiryTimestamp;
        if (!this._playlist() || !Number.isFinite(seconds)) return;
        const delay = Math.max(0, seconds * 1000 + 1 - Date.now());
        this._playlistExpiryTimer = setTimeout(() => {
            if (!this._expirePlaylistIfNeeded()) this._schedulePlaylistExpiry();
        }, Math.min(delay, 2_147_483_647));
    }

    _expirePlaylistIfNeeded() {
        if (this._playlistExpiryTimer === null || this._playlistExpiryTimer === undefined || !XtreamAuth.isExpired()) return false;
        this._scope?.playlists?.reset();
        this._onPlaylistChanged();
        this._showHome(XtreamAuth.getSession(), true);
        return true;
    }

    _onPlaylistChanged({ reason } = {}) {
        this._familyPrompt?.cancel({ history: false });
        this._scope?.family?.revoke();
        this._playlistAccess?.access.revoke();
        this._playlistAccess = null;
        const binding = this._scope?.capture();
        if (binding) {
            invalidateViewingWrites(binding, 'history', { scope: 'all' });
            invalidateViewingWrites(binding, 'progress', { scope: 'all' });
        }
        clearPlayback();
        this._episodes.hide();
        this._cancelNotificationDetails();
        this._savedPageId = this._savedPageState = null;
        const settingsOpen = this._currentPage?.constructor.PAGE_ID === PAGES.SETTINGS;
        // Keep the Settings return destination while dropping the old source's tab and card.
        this._homeReturn = settingsOpen && this._homeReturn ? {} : null;
        this._playerFromDetails = false;
        if (!settingsOpen) this._destroyCurrent();
        XtreamClient.abortAll();
        LiveService.clearCache();
        SeriesService.clearCache();
        VodService.clearCache();
        EpgService.clearCache();
        ImageCache.clear();
        if (reason === 'storage-recovered' && !document.hidden) this._scope?.playlists?.clearResume();
        this._schedulePlaylistExpiry();
        if (!settingsOpen && !this._currentPage && (reason === 'storage-unavailable' || reason === 'storage-recovered')) {
            const session = XtreamAuth.getSession();
            if (session && !document.hidden) this._showHome(session, true);
        }
    }

    _family() {
        const access = accountScope()?.family;
        return access?.status().enabled ? { access, prompt: this._familyPrompt } : undefined;
    }

    async _familyAdmission(family, target, { automatic = false, verifiedItem, fresh = false, requested = () => true } = {}) {
        const { access, prompt } = family;
        const page = this._currentPage;
        const sameAccount = XtreamAuth.captureSessionGuard();
        const current = () => page === this._currentPage && sameAccount() && !document.hidden &&
            access === accountScope()?.family && requested();
        try {
            const resolve = async fresh => (await familyCatalogue(access, target.type, current, { fresh }))?.entries.get(target.id);
            const entry = verifiedItem ? { target, item: verifiedItem } : await resolve(fresh || access.hasLocks(target.type));
            if (!entry) return null;
            const needsProof = !access.allows(entry.target);
            if (!await admitFamilyItem(access, entry.target, prompt, current, { automatic })) return null;
            const verified = needsProof ? await resolve(true) : entry;
            return verified && current() && access.allows(verified.target) ? verified : null;
        } catch { return null; }
    }

    _cancelNotificationDetails() {
        const request = this._notificationDetailsRequest;
        this._notificationDetailsRequest = null;
        request?.controller.abort();
    }

    async _showDetails(itemInfo, skipPush, returnMembership) {
        if (this._playlist()) return;
        const seriesId = itemInfo.notificationSeriesId == null ? null : String(itemInfo.notificationSeriesId);
        const page = this._currentPage;
        const pending = this._notificationDetailsRequest;
        if (seriesId !== null && pending?.seriesId === seriesId && pending.page === page &&
            pending.skipPush === skipPush && pending.current()) return;
        this._cancelNotificationDetails();
        if (seriesId === null) {
            if (!returnMembership) return this._openDetails(itemInfo, skipPush);
            const sessionCurrent = XtreamAuth.captureSessionGuard();
            const current = () => page === this._currentPage && sessionCurrent() && !document.hidden &&
                WebOSBackHandler.resolveState(history.state)?.entryId === this._viewingTitle?.entryId;
            const target = familyTarget({}, itemInfo.type, itemInfo.item);
            const membership = await checkTitleMembership(returnMembership, itemInfo.type, target.id, current);
            if (!current()) return;
            if (membership === null) return WebOSBackHandler.requestBack();
            const details = membership ? { ...itemInfo, item: membership.item } : itemInfo;
            return this._openDetails(itemInfo, skipPush, { details, current, membership, fresh: !membership });
        }

        const sessionCurrent = XtreamAuth.captureSessionGuard();
        const controller = new AbortController();
        const { signal } = controller;
        const current = () => sessionCurrent() && page === this._currentPage && !document.hidden &&
            this._notificationDetailsRequest === request && !signal.aborted;
        const request = this._notificationDetailsRequest = { page, seriesId, skipPush, controller, current };
        const allowed = () => current() && XtreamAuth.isAuthenticated() && !viewingPrivacy().hideRecent &&
            EpisodeNotificationsService.isEnabled() && EpisodeNotificationsService.isSubscribed(seriesId) &&
            EpisodeNotificationsService.getNewEpisodes().some(result => String(result.seriesId) === seriesId);
        try {
            let item, membership;
            if (allowed()) {
                if (!skipPush) page?.showEpisodeOpening?.(seriesId, controller);
                try {
                    const known = returnMembership ?? (page instanceof HomePage && page.getEpisodeMembership(seriesId));
                    if (known) membership = await checkTitleMembership(known, 'series', seriesId, allowed, signal);
                    if (membership === undefined) {
                        const access = await SeriesService.getEpisodeAccess({ current, signal, seriesIds: [seriesId] });
                        item = access.get(seriesId);
                        membership = captureTitleMembership('series', item);
                    } else if (membership) item = membership.item;
                } catch { /* Keep the previous screen if the provider cannot verify access. */ }
            }
            if (!current()) return;
            if (!item || !allowed()) {
                this._cancelNotificationDetails();
                if (skipPush) WebOSBackHandler.requestBack();
                else page?.onForeground?.();
                return;
            }
            await this._openDetails(itemInfo, skipPush, {
                details: { ...itemInfo, item, type: 'series' }, current, allowed, membership,
            });
        } finally {
            if (this._notificationDetailsRequest === request) this._cancelNotificationDetails();
        }
    }

    async _openDetails(itemInfo, skipPush, { details = itemInfo, current = () => true, allowed = current, membership, fresh = false } = {}) {
        const family = this._family();
        const fromPage = this._currentPage;
        const authorized = () => allowed() && (!membership || membership.current());
        if (!authorized()) return;
        let familyDetails;
        let navigationInfo = itemInfo;
        if (family) {
            const target = familyTarget(family.access, details.type, details.item);
            const admitted = await this._familyAdmission(family, target, {
                automatic: skipPush, verifiedItem: (membership || itemInfo.notificationSeriesId != null) ? details.item : undefined,
                requested: authorized, fresh,
            });
            if (!current()) return;
            if (!admitted || !authorized()) {
                if (skipPush && this._currentPage === fromPage) WebOSBackHandler.requestBack();
                return;
            }
            if (!membership) membership = captureTitleMembership(details.type, admitted.item);
            familyDetails = { ...family, target: admitted.target };
            details = { ...details, item: admitted.item };
            navigationInfo = {
                type: details.type, item: { id: admitted.target.id },
                notificationSeriesId: itemInfo.notificationSeriesId, detailsFocus: details.detailsFocus,
            };
        }
        this._leaveForContent(PAGES.DETAILS, membership);
        const bridge = accountScope()?.bridge;
        const screenId = details.type === 'series' ? SCREEN_STYLE_IDS.seriesDetails
            : details.type === 'movie' ? SCREEN_STYLE_IDS.movieDetails : undefined;
        this._currentPage = new MediaDetailsPage(
            browseValues(bridge?.reader)['browse.artwork'], familyDetails, appStyle(bridge, screenId), this._appearance?.metrics(),
        );
        if (!skipPush) WebOSBackHandler.pushPageState(PAGES.DETAILS, { itemInfo: navigationInfo });
        if (membership?.current()) this._viewingTitle = {
            page: this._currentPage, membership, entryId: WebOSBackHandler.resolveState(history.state)?.entryId,
        };
        await this._currentPage.mount(this._container, details, membership);
    }

    async _verifyFamilyEpisode(family, target, input) {
        const page = this._currentPage;
        const sameAccount = XtreamAuth.captureSessionGuard();
        const current = () => sameAccount() && page === this._currentPage && !document.hidden &&
            (!family || family.access === accountScope()?.family && family.access.allows(target));
        try {
            const episode = await SeriesService.getPlaybackEpisode(input, { current });
            return episode && current() ? episode : null;
        } catch { return null; }
    }

    async _showPlayer(streamInfo, recovery = false, priorAdmission) {
        if (this._playlist()) return;
        const family = this._family();
        const page = this._currentPage;
        const viewing = this._viewingTitle;
        const sessionCurrent = XtreamAuth.captureSessionGuard();
        const target = familyPlayTarget(family?.access ?? {}, streamInfo);
        const routeCurrent = () => page === this._currentPage && sessionCurrent() && !document.hidden;
        const sameTitle = !recovery && viewing?.page === page && page instanceof MediaDetailsPage &&
            viewing.membership.target.type === target.type && viewing.membership.target.id === target.id;
        let membership;
        if (sameTitle) {
            membership = await checkTitleMembership(viewing.membership, target.type, target.id, routeCurrent);
            if (!routeCurrent() || membership === null) return;
            if (!membership && !family) {
                try {
                    const catalogue = await familyCatalogue({}, target.type, routeCurrent, { fresh: true });
                    membership = captureTitleMembership(target.type, catalogue?.entries.get(target.id)?.item);
                } catch { return; }
                if (!membership || !routeCurrent()) return;
            }
        }
        const admitted = membership ?? (family && (priorAdmission ??
            await this._familyAdmission(family, target, { automatic: recovery, fresh: sameTitle })));
        if (family && (!admitted || admitted.target.id !== target.id || admitted.target.type !== target.type ||
            !family.access.allows(admitted.target))) return;
        if ((family || membership) && streamInfo.contentType === 'episode') {
            const fresh = priorAdmission?.episode ?? await this._verifyFamilyEpisode(family, admitted.target, streamInfo);
            if (!routeCurrent()) return;
            if (!fresh || String(fresh.episode.id) !== String(streamInfo.contentId) ||
                fresh.seriesId !== admitted.target.id || fresh.season !== String(streamInfo.season) ||
                family && !family.access.allows(admitted.target) || membership && !membership.current()) {
                membership?.revoke();
                return;
            }
            streamInfo = {
                ...streamInfo, episodes: fresh.episodes, episodeIdx: fresh.index,
                episodeTitle: fresh.episode.title || fresh.episode.name || '',
                episodeNumber: fresh.episode.episode_num ?? fresh.episode.sort,
                url: SeriesService.getEpisodeUrl(fresh.episode.id, fresh.extension),
            };
        }
        let familyPlayback;
        if (family) {
            if (streamInfo.contentType !== 'live' &&
                !capturePlaybackReference(streamInfo, accountScope()?.capture(), Settings)) return;
            if (family.access.isLocked(admitted.target)) clearPlayback();
            familyPlayback = { access: family.access, target: admitted.target };
        }
        this._playerFromDetails = WebOSBackHandler.resolveState(history.state)?.page === PAGES.DETAILS;
        this._leaveForContent(undefined, membership);
        const bridge = accountScope()?.bridge;
        this._currentPage = new PlayerPage({
            reader: bridge?.reader, navigation: bridge ? WebOSBackHandler : undefined,
            liveSession: bridge ? () => XtreamAuth.getSession() : undefined,
            activatePending: bridge?.activatePending, saveFit: saveDefaultFit(bridge),
            createTrackAdapter: this._createTrackAdapter, family: familyPlayback, membership,
        });
        if (membership) this._viewingTitle = { page: this._currentPage, membership, entryId: viewing.entryId };
        WebOSBackHandler.pushPageState(PAGES.PLAYER);
        await this._currentPage.mount(this._container, streamInfo, recovery);
    }

    async _eraseLocal() {
        const result = XtreamAuth.eraseLocal();
        if (!result.retired) return result;
        this._retentionMaintenance?.run();
        this._applyAppearance();
        history.replaceState({ page: PAGES.LOGIN }, '');
        await this._showLogin(true);
        const pending = XtreamAuth.hasPendingErase();
        if (result.ok) this._currentPage?.showEraseComplete?.();
        else if (pending === true) this._currentPage?.showErasePending?.();
        else if (pending === null) this._currentPage?.showAccountStorageUnavailable?.();
        else if (result.unverified) this._currentPage?.showEraseUnverified?.();
        else this._currentPage?.showEraseComplete?.();
        return result;
    }

    async _signOut(expectedDeadlineMinute) {
        if (!XtreamAuth.isAuthenticated()) return false;
        this._currentPage?.onBackground?.();
        const complete = XtreamAuth.logout({ clearCredentials: true, expectedDeadlineMinute });
        if (!complete && XtreamAuth.isAuthenticated()) {
            return false;
        }
        this._retentionMaintenance?.run();
        this._applyAppearance();
        history.replaceState({ page: PAGES.LOGIN }, '');
        await this._showLogin(true);
        if (!complete) this._currentPage?.showCleanupPending?.();
        return complete;
    }

    // ─── Global events ───────────────────────────────────────────

    _bindGlobalEvents() {
        SeriesService.observeEpisodeAccess((seriesIds, entries) => {
            const viewing = this._viewingTitle;
            const denied = viewing?.membership.observeSeries(seriesIds, entries);
            const page = this._currentPage;
            if (denied && page instanceof MediaDetailsPage && viewing.page === page) page.onAccessDenied(viewing.membership);
            if (page instanceof HomePage) page.observeEpisodeAccess(seriesIds, entries);
        });
        if (this._scope?.playlists) window.addEventListener('storage', async event => {
            const source = this._scope.playlists;
            const bound = this._scope.capture();
            if (!bound || event.key !== playlistStorageKey(bound.ownerId)) return;
            this._onPlaylistChanged();
            this._destroyCurrent();
            source.reset();
            await source.hydrate();
            if (this._scope.isCurrent(bound) && !this._currentPage) {
                this._schedulePlaylistExpiry();
                this._showHome(XtreamAuth.getSession(), true);
            }
        });
        if (this._familyPrompt) window.addEventListener('storage', event => {
            const scope = accountScope();
            const bound = scope?.capture();
            if (!bound || event.key !== familyStorageKey(bound.ownerId) || !scope.family?.refresh()) return;
            this._familyPrompt.cancel({ history: false });
            clearPlayback();
            this._showHome(XtreamAuth.getSession());
        });
        document.addEventListener('keydown', event => {
            if (mapRemoteEvent(event) !== RemoteActions.OTHER) this._episodes.opportunity();
        }, true);
        const pointerUse = event => {
            if (this._container.contains(event.target)) this._episodes.opportunity();
        };
        document.addEventListener('click', pointerUse, true);
        document.addEventListener('wheel', pointerUse, { capture: true, passive: true });

        this._container.addEventListener(EVENTS.LOGIN_SUCCESS, async (e) => {
            const { session } = e.detail;
            if (!session || session !== XtreamAuth.getSession()) return;
            this._applyAppearance();
            this._retentionMaintenance?.run();
            await this._showAuthenticated(session);
            this._startEpisodeChecks(session);
        });

        this._container.addEventListener(EVENTS.HOME_NAVIGATE, (e) => {
            if (!XtreamAuth.isAuthenticated()) return;
            this._episodes.opportunity();
            const { target, homeReturn } = e.detail;
            const current = this._currentPage;
            const source = current?.constructor.PAGE_ID;
            const sections = [PAGES.LIVETV, PAGES.MOVIES, PAGES.SERIES];
            const sibling = current?._appStyle === 'cinematic' && sections.includes(source);
            if (target === source || (sibling && (history.state?.layerId || history.state?.fullscreen))) return;
            if (target === PAGES.SETTINGS) {
                if (source === PAGES.HOME) this._showSettings(homeReturn);
                else if (sibling && !this._playlist() && !current.isPreviewActive?.()) {
                    this._savedPageId = source;
                    this._savedPageState = current.getState();
                    this._showSettings(null);
                }
                return;
            }
            if (sibling && target === PAGES.HOME) return WebOSBackHandler.requestBack();
            if (!sections.includes(target) || (this._playlist() && target !== PAGES.LIVETV)) return;
            this._savedPageState = null;
            this._savedPageId = null;
            if (sibling) WebOSBackHandler.replacePageState(target);
            if (target === PAGES.LIVETV) this._showLiveTV(sibling);
            else if (target === PAGES.MOVIES) this._showMovies(sibling);
            else this._showSeries(sibling);
        });

        this._container.addEventListener(EVENTS.HOME_OPEN_ITEM, (e) => {
            if (!XtreamAuth.isAuthenticated()) return;
            this._episodes.opportunity();
            const { itemId } = e.detail;
            this._openHistoryItem(itemId);
        });

        // Listen for detail page requests
        this._container.addEventListener(EVENTS.SHOW_DETAILS, (e) => {
            if (!XtreamAuth.isAuthenticated()) return;
            this._episodes.opportunity();
            this._savedPageState = this._currentPage?.getState?.() || null;
            this._savedPageId = this._currentPage?.constructor?.PAGE_ID || null;
            this._showDetails(e.detail);
        });

        // Any page can request playback — navigate to PlayerPage
        this._container.addEventListener(EVENTS.PLAY_REQUEST, (e) => {
            if (!XtreamAuth.isAuthenticated()) return;
            this._episodes.opportunity();
            if (!this._savedPageState) {
                this._savedPageState = this._currentPage?.getState?.() || null;
                this._savedPageId = this._currentPage?.constructor?.PAGE_ID || null;
            }
            this._showPlayer(e.detail);
        });

        // Handle WebOS back button via History API popstate
        document.addEventListener(EVENTS.WEBOS_BACK, async (e) => {
            this._cancelNotificationDetails();
            const state = e.detail.state;
            // Auth guard: if not authenticated, any back navigation goes to login.
            // This prevents old history entries from showing authenticated pages
            // after logout.
            if (!XtreamAuth.isAuthenticated() && state?.page !== PAGES.LOGIN) {
                this._showLogin(true);
                return;
            }

            // webOS Back may be delivered solely as a popstate. If the prompt
            // consumed it, replace the popped player entry for the next Back.
            if (this._currentPage?.constructor.PAGE_ID === PAGES.PLAYER && this._currentPage.onHistoryBack()) {
                WebOSBackHandler.pushPageState(PAGES.PLAYER);
                return;
            }

            // If we have a recorded state, handle it
            if (state && state.page) {
                // If we're already on this page (e.g. exiting fullscreen),
                // let the page handle it instead of re-creating it.
                if (this._currentPage?.constructor?.PAGE_ID === state.page) {
                    if (typeof this._currentPage.onHistoryBack === 'function') {
                        this._currentPage.onHistoryBack(state);
                    }
                    return;
                }

                if (this._playlist() && [PAGES.MOVIES, PAGES.SERIES, PAGES.DETAILS, PAGES.PLAYER].includes(state.page)) {
                    await this._showHome(XtreamAuth.getSession(), true);
                    return;
                }
                switch (state.page) {
                    case PAGES.HOME: {
                        this._episodes.opportunity();
                        const homeReturn = this._homeReturn;
                        this._homeReturn = null;
                        await this._showHome(XtreamAuth.getSession(), true, homeReturn);
                        break;
                    }
                    case PAGES.SETTINGS: {
                        const home = this._currentPage;
                        if (home?.constructor.PAGE_ID === PAGES.HOME) this._showSettings(home.getSettingsReturn(), true);
                        else WebOSBackHandler.requestBack();
                        break;
                    }
                    case PAGES.LIVETV: {
                        const rsl = this._savedPageId === PAGES.LIVETV ? this._savedPageState : null;
                        this._savedPageState = null;
                        this._savedPageId = null;
                        this._showLiveTV(true, rsl);
                        break;
                    }
                    case PAGES.MOVIES: {
                        const rsm = this._savedPageId === PAGES.MOVIES ? this._savedPageState : null;
                        this._savedPageState = null;
                        this._savedPageId = null;
                        this._showMovies(true, rsm);
                        break;
                    }
                    case PAGES.SERIES: {
                        const rss = this._savedPageId === PAGES.SERIES ? this._savedPageState : null;
                        this._savedPageState = null;
                        this._savedPageId = null;
                        this._showSeries(true, rss);
                        break;
                    }
                    case PAGES.DETAILS:
                        if (state.itemInfo) {
                            const page = this._currentPage;
                            const detailsFocus = page?.getDetailsFocus?.(state.itemInfo.detailsFocus);
                            const viewing = this._viewingTitle;
                            const membership = page instanceof PlayerPage && page.isAccountCurrent() &&
                                viewing?.page === page && viewing.entryId === state.entryId ? viewing.membership : undefined;
                            const itemInfo = detailsFocus ? { ...state.itemInfo, detailsFocus } : state.itemInfo;
                            if (membership) this._showDetails(itemInfo, true, membership);
                            else this._showDetails(itemInfo, true);
                        } else {
                            window.history.back();
                        }
                        break;
                    case PAGES.LOGIN:
                        this._showLogin(true);
                        break;
                }
            } else if (!state) {
                // Empty history - check if on home page, if so trigger exit
                console.log('[App] History empty');
                if (this._currentPage && this._currentPage.constructor.PAGE_ID === PAGES.HOME) {
                    console.log('[App] On home page, triggering exit');
                    WebOSBackHandler.exitApp();
                } else {
                    // On other page, go back to home or login
                    const session = XtreamAuth.getSession();
                    if (session) {
                        const homeReturn = this._homeReturn;
                        this._homeReturn = null;
                        await this._showHome(session, true, homeReturn);
                    } else {
                        this._showLogin(true);
                    }
                }
            }
        });
    }

    async _openHistoryItem(itemId) {
        const source = this._playlist();
        if (source) {
            const [kind, sourceId, contentId, ...rest] = String(itemId).split(':');
            if (kind !== 'playlist' || sourceId !== source.id || rest.length || !source.item(contentId)) return;
            const known = source.favourites().some(item => item.id === itemId) ||
                !viewingPrivacy().hideRecent && source.history().some(item => item.id === itemId);
            if (known) await this._showLiveTV(false, null, null, undefined, undefined, contentId);
            return;
        }
        const family = this._family();
        const entry = viewingPrivacy().hideRecent ? null : WatchHistoryService.getById(itemId);
        const scopedLive = accountScope()?.bridge?.reader;
        if (entry?.contentType === 'episode' && entry.seriesId) {
            return this._showDetails({
                item: {
                    series_id: entry.seriesId,
                    id: entry.seriesId,
                    name: entry.seriesName || entry.name,
                    cover: entry.thumbnail || '',
                },
                type: 'series',
            });
        }
        if (entry) {
            const admitted = family && await this._familyAdmission(family, familySavedTarget(family.access, entry));
            if (family && !admitted) return;
            if (scopedLive && entry.contentType === 'live') {
                if (isMediaId(entry.contentId)) this._showPlayer({
                    title: entry.name, subtitle: 'Live', contentId: entry.contentId,
                    contentType: 'live', thumbnail: entry.thumbnail,
                }, false, admitted);
                return;
            }
            if (entry.contentType !== 'episode' && !entry.getPlaybackUrl()) return;
            if (entry.contentType === 'live') {
                this._showPlayer({
                    url: entry.getPlaybackUrl(),
                    title: entry.name,
                    subtitle: 'Live',
                    contentId: entry.contentId,
                    contentType: 'live',
                    thumbnail: entry.thumbnail,
                });
            } else {
                this._showPlayer({
                    url: entry.getPlaybackUrl(),
                    title: entry.name,
                    subtitle: entry.meta,
                    contentId: entry.contentId,
                    contentType: entry.contentType,
                    thumbnail: entry.thumbnail,
                }, false, admitted);
            }
            return;
        }

        const favs = FavouritesService.getAll();
        const fav = favs.find(f => f.id === itemId);
        if (!fav) {

            return;
        }

        const sep = fav.id.indexOf(':');
        const numericId = sep >= 0 ? fav.id.substring(sep + 1) : fav.id;

        if (scopedLive && fav.type === 'live' && isMediaId(numericId)) {
            this._showPlayer({ title: fav.name, subtitle: 'Live', contentId: numericId,
                contentType: 'live', thumbnail: fav.thumbnail });
        } else if (fav.type === 'series') {
            this._showDetails({
                item: {
                    series_id: numericId,
                    id: numericId,
                    name: fav.name,
                    cover: fav.thumbnail || '',
                },
                type: 'series',
            });
        } else if (fav.type === 'movie') {
            this._showDetails({
                item: {
                    stream_id: numericId,
                    id: numericId,
                    name: fav.name,
                    cover: fav.thumbnail || '',
                },
                type: 'movie',
            });
        }
    }

    _leaveForContent(nextPage, membership) {
        const page = this._currentPage;
        if (page?._appStyle && page.constructor.PAGE_ID === PAGES.HOME) {
            this._homeReturn = page.getSettingsReturn({ focus: true });
        }
        this._destroyCurrent(nextPage, membership);
    }

    _destroyCurrent(nextPage, membership) {
        const prior = this._viewingTitle?.membership;
        if (prior !== membership) prior?.revoke();
        this._viewingTitle = null;
        this._familyPrompt?.cancel({ history: false });
        this._cancelNotificationDetails();
        if (this._currentPage?.destroy) {
            this._currentPage.destroy({ continuingTitle: membership });
        }
        this._currentPage = null;
        // Reuse is opt-in. A page from another source or with family controls
        // must never inherit the previous page's completed posters.
        const browse = [PAGES.HOME, PAGES.MOVIES, PAGES.SERIES, PAGES.DETAILS].includes(nextPage);
        const scope = accountScope();
        const eligible = browse && !this._playlist() && scope?.capture() && scope.family?.status().enabled === false;
        ImageCache.beginPage(eligible ? captureAccountGuard() : null);
    }
}

export function createApp(mediaTracks, { verifyCatchup } = {}) {
    const verified = mediaTracks?.verified === true && typeof mediaTracks.createAdapter === 'function';
    const mediaCapabilities = {};
    if (verified) {
        const ids = ['audio.language', 'audio.description', 'captions.mode', 'captions.language', 'captions.sdh',
            ...(mediaTracks.managedCues === true ? captionStyleIds : [])];
        for (const definition of createCatalog().definitions) {
            if (!ids.includes(definition.id)) continue;
            const supported = mediaTracks.capabilities?.[definition.id];
            if (supported === true) {
                mediaCapabilities[definition.id] = true;
            } else if (Array.isArray(supported)) {
                const allowed = definition.allowed.filter(value => value === definition.defaultValue || supported.includes(value));
                if (allowed.length > 1) mediaCapabilities[definition.id] = allowed;
            }
        }
    }
    let app;
    const scope = createRetainedAccountScope({
        playlistOptions: {
            sessionActive: () => XtreamAuth.isAuthenticated() && !XtreamAuth.isExpired(),
            changed: change => app._onPlaylistChanged(change),
        },
        settingsOptions: { capabilities: {
            ...appearanceCapabilities, ...appStyleCapability, ...screenStyleCapability,
            ...playbackCapabilities, ...liveCapabilitiesForDevice(), ...localeCapabilities,
            ...mediaCapabilities, ...browseCapabilities(), ...networkCapabilities,
            'guide.mode': true, 'guide.zone': true, 'guide.offsetMinutes': true, 'guide.freshness': true,
            'guide.catchup': typeof verifyCatchup === 'function',
            'notifications.enabled': true, 'notifications.check': true,
        } },
    });
    return app = new App(scope, verified ? (video, facts) => mediaTracks.createAdapter(video, facts) : undefined, verifyCatchup);
}
