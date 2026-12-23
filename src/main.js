// CSS imports — Vite bundles these into app.css
import './styles/global.css';
import './pages/splash/splash.css';
import './pages/login/login.css';
import './pages/home/home.css';
import './pages/livetv/livetv.css';
import './pages/movies/media.css';
import './components/VideoPlayer/VideoPlayer.css';
import './components/MediaCard/MediaCard.css';
import './pages/details/details.css';
import './pages/player/player.css';
import './components/ResumeAlert/ResumeAlert.css';

import SplashPage from './pages/splash/SplashPage.js';
import LoginPage from './pages/login/login.js';
import HomePage from './pages/home/home.js';
import XtreamAuth from './api/XtreamAuth.js';
import Settings from './config/settings.js';
import { createRetainedAccountScope } from './services/RetainedAccountScope.js';
import { accountScope, configureAccountScope } from './services/AccountScope.js';
import { savePlayback, clearPlayback, takePlayback } from './services/PlaybackRecovery.js';
import LiveTVPage from './pages/livetv/LiveTVPage.js';
import MoviesPage from './pages/movies/MoviesPage.js';
import SeriesPage from './pages/series/SeriesPage.js';
import MediaDetailsPage from './pages/details/MediaDetailsPage.js';
import PlayerPage from './pages/player/PlayerPage.js';
import TemplateEngine from './utils/templateEngine.js';
import templates from 'virtual:templates';
import WebOSBackHandler from './utils/WebOSBackHandler.js';
import { PAGES, EVENTS, SELECTORS } from './config/AppConstants.js';
import WatchHistoryService from './services/WatchHistoryService.js';
import FavouritesService from './services/FavouritesService.js';
import PlaybackProgressService from './services/PlaybackProgressService.js';
import EpisodeNotificationsService from './services/EpisodeNotificationsService.js';
import ImageCache from './utils/ImageCache.js';
import EpisodeCheckTask from './tasks/EpisodeCheckTask.js';

class App {
    constructor(scope = null) {
        this._scope = scope;
        this._container = null;
        this._currentPage = null;
        this._savedPageState = null;
        this._savedPageId = null;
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
        this._splash = new SplashPage();
        await this._splash.mount();

        // Install WebOS back button handler to prevent platform exit prompts
        WebOSBackHandler.install();

        // The production entry point supplies no scope until the T6/T11a gate.
        configureAccountScope(this._scope);
        XtreamAuth.onConnectionChanged = () => {
            WebOSBackHandler.resetNavigation();
            WatchHistoryService.invalidate();
            FavouritesService.invalidate();
            PlaybackProgressService.invalidate();
            EpisodeNotificationsService.invalidate();
            this._savedPageId = null;
            this._savedPageState = null;
            this._playerFromDetails = false;
            if (this._currentPage?.constructor.PAGE_ID !== PAGES.LOGIN) this._destroyCurrent();
        };
        this._bindGlobalEvents();

        const session = await this._splash.run();
        this._applyAppearance();
        this._maintainRetention();
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) this._maintainRetention();
            if (!XtreamAuth.isAuthenticated()) return;
            if (document.hidden) {
                this._currentPage?.onBackground?.();
                savePlayback(this._currentPage, {
                    fromDetails: this._playerFromDetails,
                    listPage: this._savedPageId,
                    listState: this._savedPageState,
                });
            } else {
                clearPlayback();
                this._currentPage?.onForeground?.();
            }
        });

        if (session) {
            const recovery = takePlayback();
            if (recovery) await this._restorePlayback(recovery);
            else await this._showHome(session);
        } else {
            await this._showLogin();
        }

        await this._splash.dismiss();

        // Background new-episode check — never blocks UI
        if (session) {
            EpisodeCheckTask.run().catch(() => {});
        }
    }

    _maintainRetention() {
        clearTimeout(this._retentionTimer);
        const scope = accountScope();
        if (!scope?.retention) return;
        const result = scope.retention.recover();
        scope.bridge?.appearanceLibrary?.currentPreview();
        const deadline = scope.retention.nextDeadline();
        const retry = !result.ok || result.pendingPurge;
        if (deadline === null && !retry) return;
        const remaining = deadline === null ? Infinity : Math.max(0, deadline - scope.clock());
        this._retentionTimer = setTimeout(
            () => this._maintainRetention(), Math.min(remaining, retry ? 60_000 : 2_147_483_647),
        );
    }

    _applyAppearance() {
        const scope = accountScope();
        const enabled = scope ? !!scope.bridge?.reader.getSnapshot().effective['appearance.highContrast']
            : !!Settings.ui.highContrast;
        document.documentElement.classList.toggle('high-contrast', enabled);
    }

    // ─── Page navigation ─────────────────────────────────────────

    async _restorePlayback({ liveState, liveReference, streamInfo, listPage, listState, itemInfo }) {
        // Rebuild Back destinations without mounting or fetching the intermediate pages.
        WebOSBackHandler.pushPageState(PAGES.HOME);
        if (liveState) return this._showLiveTV(false, liveState, liveReference);
        if (listPage) {
            this._savedPageId = listPage;
            this._savedPageState = listState;
            WebOSBackHandler.pushPageState(listPage);
        }
        if (itemInfo) WebOSBackHandler.pushPageState(PAGES.DETAILS, { itemInfo });
        await this._showPlayer(streamInfo);
    }

    async _showLogin(skipPush) {
        this._destroyCurrent();
        const page = this._currentPage = new LoginPage();
        await page.mount(this._container);
        if (!skipPush && page === this._currentPage) WebOSBackHandler.pushPageState(PAGES.LOGIN);
    }

    async _showHome(session, skipPush) {
        this._destroyCurrent();
        const page = this._currentPage = new HomePage();
        const current = XtreamAuth.captureSessionGuard();
        await page.mount(this._container, session);
        if (!skipPush && page === this._currentPage && current()) WebOSBackHandler.pushPageState(PAGES.HOME);
    }

    async _showLiveTV(skipPush, restoreState, recoveryReference) {
        this._destroyCurrent();
        this._currentPage = new LiveTVPage();
        if (!skipPush) WebOSBackHandler.pushPageState(PAGES.LIVETV);
        await this._currentPage.mount(this._container, restoreState, recoveryReference);
    }

    async _showMovies(skipPush, restoreState) {
        this._destroyCurrent();
        const page = this._currentPage = new MoviesPage();
        const current = XtreamAuth.captureSessionGuard();
        await page.mount(this._container, restoreState);
        if (!skipPush && page === this._currentPage && current()) WebOSBackHandler.pushPageState(PAGES.MOVIES);
    }

    async _showSeries(skipPush, restoreState) {
        this._destroyCurrent();
        const page = this._currentPage = new SeriesPage();
        const current = XtreamAuth.captureSessionGuard();
        await page.mount(this._container, restoreState);
        if (!skipPush && page === this._currentPage && current()) WebOSBackHandler.pushPageState(PAGES.SERIES);
    }

    async _showDetails(itemInfo, skipPush) {
        this._destroyCurrent();
        this._currentPage = new MediaDetailsPage();
        if (!skipPush) WebOSBackHandler.pushPageState(PAGES.DETAILS, { itemInfo });
        await this._currentPage.mount(this._container, itemInfo);
    }

    async _showPlayer(streamInfo) {
        this._playerFromDetails = WebOSBackHandler.resolveState(history.state)?.page === PAGES.DETAILS;
        this._destroyCurrent();
        this._currentPage = new PlayerPage();
        WebOSBackHandler.pushPageState(PAGES.PLAYER);
        await this._currentPage.mount(this._container, streamInfo);
    }

    async _signOut() {
        if (!XtreamAuth.isAuthenticated()) return;
        this._currentPage?.onBackground?.();
        const complete = XtreamAuth.logout({ clearCredentials: true });
        if (!complete && XtreamAuth.isAuthenticated()) {
            this._currentPage?.showLogoutFailure?.();
            return;
        }
        this._maintainRetention();
        this._applyAppearance();
        history.replaceState({ page: PAGES.LOGIN }, '');
        await this._showLogin(true);
        if (!complete) this._currentPage?.showCleanupPending?.();
    }

    // ─── Global events ───────────────────────────────────────────

    _bindGlobalEvents() {
        this._container.addEventListener(EVENTS.LOGIN_SUCCESS, async (e) => {
            const { session } = e.detail;
            if (!session || session !== XtreamAuth.getSession()) return;
            this._applyAppearance();
            this._maintainRetention();
            await this._showHome(session);
        });

        this._container.addEventListener(EVENTS.HOME_LOGOUT, () => this._signOut());

        this._container.addEventListener(EVENTS.HOME_NAVIGATE, (e) => {
            if (!XtreamAuth.isAuthenticated()) return;
            this._savedPageState = null;
            this._savedPageId = null;
            const { target } = e.detail;
            if (target === PAGES.LIVETV) {
                this._showLiveTV();
            } else if (target === PAGES.MOVIES) {
                this._showMovies();
            } else if (target === PAGES.SERIES) {
                this._showSeries();
            }
        });

        this._container.addEventListener(EVENTS.HOME_OPEN_ITEM, (e) => {
            if (!XtreamAuth.isAuthenticated()) return;
            const { itemId } = e.detail;
            this._openHistoryItem(itemId);
        });

        // Listen for detail page requests
        this._container.addEventListener(EVENTS.SHOW_DETAILS, (e) => {
            if (!XtreamAuth.isAuthenticated()) return;
            this._savedPageState = this._currentPage?.getState?.() || null;
            this._savedPageId = this._currentPage?.constructor?.PAGE_ID || null;
            this._showDetails(e.detail);
        });

        // Any page can request playback — navigate to PlayerPage
        this._container.addEventListener(EVENTS.PLAY_REQUEST, (e) => {
            if (!XtreamAuth.isAuthenticated()) return;
            if (!this._savedPageState) {
                this._savedPageState = this._currentPage?.getState?.() || null;
                this._savedPageId = this._currentPage?.constructor?.PAGE_ID || null;
            }
            this._showPlayer(e.detail);
        });

        // Handle WebOS back button via History API popstate
        document.addEventListener(EVENTS.WEBOS_BACK, async (e) => {
            const state = e.detail.state;
            if (this._currentPage?.closeLogoutConfirmation?.()) {
                WebOSBackHandler.pushPageState(PAGES.HOME);
                return;
            }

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

                switch (state.page) {
                    case PAGES.HOME:
                        await this._showHome(XtreamAuth.getSession(), true);
                        break;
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
                            this._showDetails(state.itemInfo, true);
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
                        await this._showHome(session, true);
                    } else {
                        this._showLogin(true);
                    }
                }
            }
        });
    }

    _openHistoryItem(itemId) {
        const entry = WatchHistoryService.getById(itemId);
        if (entry) {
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
            } else if (entry.contentType === 'episode' && entry.seriesId) {
                this._showDetails({
                    item: {
                        series_id: entry.seriesId,
                        id: entry.seriesId,
                        name: entry.seriesName || entry.name,
                        cover: entry.thumbnail || '',
                    },
                    type: 'series',
                });
            } else {
                this._showPlayer({
                    url: entry.getPlaybackUrl(),
                    title: entry.name,
                    subtitle: entry.meta,
                    contentId: entry.contentId,
                    contentType: entry.contentType,
                    thumbnail: entry.thumbnail,
                });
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

        if (fav.type === 'series') {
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

    _destroyCurrent() {
        if (this._currentPage?.destroy) {
            this._currentPage.destroy();
        }
        this._currentPage = null;
        // Flush pending image queue from old page
        ImageCache.clear();
    }
}

// Keep the combined storage and lifecycle mode gated until approved for activation.
const RETENTION_ENABLED = false;
function start() {
    const scope = RETENTION_ENABLED ? createRetainedAccountScope() : null;
    const app = new App(scope);
    app.init();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();
