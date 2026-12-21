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
import LiveService from './api/LiveService.js';
import VodService from './api/VodService.js';
import SeriesService from './api/SeriesService.js';
import Settings from './config/settings.js';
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
import ImageCache from './utils/ImageCache.js';
import EpisodeCheckTask from './tasks/EpisodeCheckTask.js';

class App {
    constructor() {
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

        this._bindGlobalEvents();

        const session = await this._splash.run();
        document.documentElement.classList.toggle('high-contrast', !!Settings.ui.highContrast);
        document.addEventListener('visibilitychange', () => {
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
            clearPlayback();
            await this._showLogin();
        }

        await this._splash.dismiss();

        // Background new-episode check — never blocks UI
        if (session) {
            EpisodeCheckTask.run().catch(() => {});
        }
    }

    // ─── Page navigation ─────────────────────────────────────────

    async _restorePlayback({ liveState, streamInfo, listPage, listState, itemInfo }) {
        // Rebuild Back destinations without mounting or fetching the intermediate pages.
        WebOSBackHandler.pushPageState(PAGES.HOME);
        if (liveState) return this._showLiveTV(false, liveState);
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
        this._currentPage = new LoginPage();
        await this._currentPage.mount(this._container);
        if (!skipPush) WebOSBackHandler.pushPageState(PAGES.LOGIN);
    }

    async _showHome(session, skipPush) {
        this._destroyCurrent();
        this._currentPage = new HomePage();
        await this._currentPage.mount(this._container, session);
        if (!skipPush) WebOSBackHandler.pushPageState(PAGES.HOME);
    }

    async _showLiveTV(skipPush, restoreState) {
        this._destroyCurrent();
        this._currentPage = new LiveTVPage();
        if (!skipPush) WebOSBackHandler.pushPageState(PAGES.LIVETV);
        await this._currentPage.mount(this._container, restoreState);
    }

    async _showMovies(skipPush, restoreState) {
        this._destroyCurrent();
        this._currentPage = new MoviesPage();
        await this._currentPage.mount(this._container, restoreState);
        if (!skipPush) WebOSBackHandler.pushPageState(PAGES.MOVIES);
    }

    async _showSeries(skipPush, restoreState) {
        this._destroyCurrent();
        this._currentPage = new SeriesPage();
        await this._currentPage.mount(this._container, restoreState);
        if (!skipPush) WebOSBackHandler.pushPageState(PAGES.SERIES);
    }

    async _showDetails(itemInfo, skipPush) {
        this._destroyCurrent();
        this._currentPage = new MediaDetailsPage();
        if (!skipPush) WebOSBackHandler.pushPageState(PAGES.DETAILS, { itemInfo });
        await this._currentPage.mount(this._container, itemInfo);
    }

    async _showPlayer(streamInfo) {
        this._playerFromDetails = history.state?.page === PAGES.DETAILS;
        this._destroyCurrent();
        this._currentPage = new PlayerPage();
        WebOSBackHandler.pushPageState(PAGES.PLAYER);
        await this._currentPage.mount(this._container, streamInfo);
    }

    // ─── Global events ───────────────────────────────────────────

    _bindGlobalEvents() {
        this._container.addEventListener(EVENTS.LOGIN_SUCCESS, async (e) => {
            const { session } = e.detail;
            await this._showHome(session);
        });

        this._container.addEventListener(EVENTS.HOME_LOGOUT, () => {
            localStorage.clear();
            LiveService.clearCache();
            VodService.clearCache();
            SeriesService.clearCache();
            XtreamAuth.logout();
            // Replace current history entry with login so the back button
            // cannot return the user to authenticated pages after logout.
            history.replaceState({ page: PAGES.LOGIN }, '');
            this._showLogin(true);
        });

        this._container.addEventListener(EVENTS.HOME_NAVIGATE, (e) => {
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
            const { itemId } = e.detail;
            this._openHistoryItem(itemId);
        });

        // Listen for detail page requests
        this._container.addEventListener(EVENTS.SHOW_DETAILS, (e) => {
            this._savedPageState = this._currentPage?.getState?.() || null;
            this._savedPageId = this._currentPage?.constructor?.PAGE_ID || null;
            this._showDetails(e.detail);
        });

        // Any page can request playback — navigate to PlayerPage
        this._container.addEventListener(EVENTS.PLAY_REQUEST, (e) => {
            if (!this._savedPageState) {
                this._savedPageState = this._currentPage?.getState?.() || null;
                this._savedPageId = this._currentPage?.constructor?.PAGE_ID || null;
            }
            this._showPlayer(e.detail);
        });

        // Handle WebOS back button via History API popstate
        document.addEventListener(EVENTS.WEBOS_BACK, async (e) => {
            console.log('[App] Back button pressed, state:', e.detail.state);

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
            if (entry.contentType === 'live') {
                this._showPlayer({
                    url: entry.url,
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
                    url: entry.url,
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
            console.warn('[App] Item not found:', itemId);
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

// Wait for DOM to be ready before initializing
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        const app = new App();
        app.init();
    });
} else {
    // DOM already ready
    const app = new App();
    app.init();
}