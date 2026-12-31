import { familyTarget, familySavedTarget } from '../../services/FamilyTargets.js';
import { familyText } from '../../i18n/FamilyText.js';
import { familyCatalogue } from '../../api/FamilyCatalogue.js';
import { allowsArtwork, eligibleItems, hiddenCategoryIds, providerItemAllowed, providerOpenCategories } from '../../services/BrowsePolicy.js';
import { countLabel, daysLeft, translate as t } from '../../i18n/translate.js';
import { formatters, isRtl, isolate } from '../../i18n/formatters.js';
import SettingPicker from '../../components/SettingPicker/SettingPicker.js';
import { accountText, signOutPickerOptions, signOutReview } from '../settings/AccountText.js';
import { viewingPrivacy } from '../../services/ViewingPrivacy.js';
import { takeLegacyViewingRecovery } from '../../services/LegacyViewingRecovery.js';
import { accountScope, captureAccountGuard } from '../../services/AccountScope.js';
import TemplateEngine from '../../utils/templateEngine.js';
import { mapRemoteEvent } from '../../input/RemoteKeyMapper.js';
import { RemoteActions } from '../../input/RemoteActions.js';
import { createHomeView, homeMove } from './HomeStyles.js';
import { resumePosition } from '../../services/PlaybackPolicy.js';
import { EVENTS, PAGES } from '../../config/AppConstants.js';
import RecentCard from '../../components/RecentCard/RecentCard.js';
import WatchHistoryService from '../../services/WatchHistoryService.js';
import PlaybackProgressService from '../../services/PlaybackProgressService.js';
import FavouritesService from '../../services/FavouritesService.js';
import LiveService from '../../api/LiveService.js';
import VodService from '../../api/VodService.js';
import SeriesService from '../../api/SeriesService.js';
import { canShowEpisodes, observeEpisodes, readEpisodes } from '../../services/EpisodeFeed.js';
import { captureTitleMembership } from '../../services/TitleMembership.js';
import { createHomeArtworkCache, createHomeArtworkWarmup } from '../../integrations/settings/HomeArtworkStorage.js';

const FIRST_SCREEN_CARDS = 8;

function catalogueArtwork(item) {
    const url = item?.cover || item?.stream_icon;
    if (!url) return '';
    try {
        const parsed = new URL(url);
        if (['http:', 'https:'].includes(parsed.protocol) && !parsed.username && !parsed.password) return parsed.href;
    } catch { /* Leave the placeholder for invalid provider URLs. */ }
    return '';
}

/**
 * Home page controller — Smart TV remote optimised.
 *
 * Performance notes (WebOS):
 *  - Focus uses border-color ONLY (no scale, no box-shadow)
 *  - setFocus touches exactly 2 DOM elements per keypress
 *  - scrollIntoView is instant (no smooth — causes frame drops)
 *  - will-change: border-color set in CSS on all focusables
 *  - Transitions at 80ms (fast, single property, cheap)
 *
 * Navigation uses a 2D grid mapped by rows:
 *  Row 0 → category cards (Live TV, Movies, Series)
 *  Row 1 → tab buttons (Last Watched, Favourites)
 *  Row 2 → content cards (whichever tab is active)
 *  Row 3 → new episodes (hidden when empty)
 *  Row 4 → settings, logout
 *  ArrowDown / ArrowUp → move between rows (empty rows are skipped)
 *  ArrowLeft / ArrowRight → move within row
 *  Enter/OK → activate focused element
 */

class HomePage {
    static PAGE_ID = 'home';

    constructor({ signOut, browse, family, playlist, playlistAccess, onLegacyFollowsRestored, appStyle } = {}) {
        this._appStyle = appStyle;
        this._playlist = playlist;
        this._playlistAccess = playlistAccess;
        this._family = family?.access;
        this._familyCategories = new Map();
        this._unavailableTypes = new Set();
        this._artwork = new Map();
        this._resume = new Map();
        this._signOut = signOut;
        this._onLegacyFollowsRestored = onLegacyFollowsRestored;
        this._scopedBrowse = Boolean(browse);
        this._browse = browse ?? {};
        this._recentCount = this._browse['home.recentCount'] ?? 10;
        this._accountCurrent = captureAccountGuard();
        const scope = accountScope();
        const binding = scope?.retention && scope.capture();
        if (binding && browse && !playlist) {
            this._previewCache = createHomeArtworkCache(scope.storage, binding,
                () => !this._isDestroyed && this._accountCurrent());
            this._previewWarmup = createHomeArtworkWarmup();
        }
        this._container = null;
        this._keyHandler = this._onKeyDown.bind(this);
        this._clockTimer = null;
        this._els = {};

        // Focus state
        this._focusRow = 0;
        this._focusCol = 0;
        this._rows = [];
        this._recentCards = [];
        this._favouriteCards = [];
        this._newEpisodeCards = [];
        this._newEpisodeItems = [];
        this._keepEpisodeTab = false;
        this._prevFocused = null; // cache for perf
        this._scrollFrame = null;

        // Data
        this._session = null;
        this._contentPositions = [null, null];
        this._showFavourites = false;
        this._recentItems = [];
        this._favouriteItems = [];
    }

    // ─── Lifecycle ─────────────────────────────────────────────

    async mount(container, session) {
        this._container = container;
        this._session = session;

        await TemplateEngine.load('pages/home/home.html', container, () => this._container === container && this._accountCurrent());
        if (this._container !== container || this._isDestroyed || !this._accountCurrent()) return;

        this._container.setAttribute('tabindex', '-1');
        this._container.style.outline = 'none';

        this._cacheDom();
        if (this._playlist) {
            this._els.cardMovies.hidden = true;
            this._els.cardSeries.hidden = true;
            this._els.cardMovies.style.display = 'none';
            this._els.cardSeries.style.display = 'none';
        }
        this._els.btnLogout.querySelector('.action-btn__text').textContent =
            accountText('signOut', document.documentElement.lang || 'en');
        if (this._appStyle) {
            this._view = createHomeView(this._appStyle, container, this._els, {
                playlist: this._playlist,
                navigate: target => this._section(target),
                open: () => this._activateFeature(false),
                toggle: () => this._activateFeature(true),
                rotate: delta => {
                    this._setFocus(5, delta < 0 ? 2 : 3);
                    this._refreshFeature(delta);
                },
                episodes: () => this._selectEpisodes(),
                step: (row, delta) => this._stepRow(row ?? (this._showEpisodes ? 3 : 2), delta),
            });
        }
        this._buildFocusGrid();
        this._bindEvents();
        this._startClock();
        this._populateExpiration();
        if (this._family && !this._playlist) this._checkFamilyCategories();
        else this._loadRecentItems();
        this._renderNewEpisodes({ sharePending: true });
        this._loadCounts();

        this._setFocus(this._view?.feature ? 5 : 0, 0);
    }

    onBackground() {
        this._episodeOpening?.controller.abort();
        if (this._view) {
            this._background = true;
            this._loadGeneration = null;
            this._view.present?.(null, false);
            this._previewWarmup?.stop();
            this._unavailableTypes.clear();
            this._familyCategories.clear();
            this._artwork.clear();
        }
        if (this._progressPicker?.opening) {
            this._progressPicker.destroy();
            this._progressPicker = null;
        } else this._progressPicker?.close();
        this._familyMembershipRequest = null;
        if (this._family || this._view) {
            this._familyCategories.clear();
            this._loadRecentItems();
        }
        this._episodeAccess?.abort();
        this._episodeAccess = null;
        this._applyEpisodeResults([]);
    }

    onForeground() {
        if (this._view) {
            this._background = false;
            if (this._previewCache) this._previewWarmup = createHomeArtworkWarmup();
            if (!this._family || this._playlist) this._loadRecentItems();
            this._loadCounts();
        }
        this._checkFamilyCategories();
        this._renderNewEpisodes();
        this.offerProgressRecovery();
    }

    destroy() {
        this._episodeOpening?.controller.abort();
        this._isDestroyed = true;
        this._newEpisodeMembership?.clear();
        if (this._cancelEpisodeReturn) this._container?.removeEventListener('click', this._cancelEpisodeReturn, true);
        this._view?.feature?.destroy();
        this._view = null;
        this._familyCategories.clear();
        this._previewWarmup?.stop();
        this._artwork.clear();
        this._progressPicker?.destroy();
        this._episodeAccess?.abort();
        this.signOutPicker?.destroy();
        document.removeEventListener('keydown', this._keyHandler);
        document.removeEventListener('fav:changed', this._favChangedHandler);
        this._stopEpisodes?.();
        if (this._scrollFrame !== null) cancelAnimationFrame(this._scrollFrame);
        this._scrollFrame = null;
        if (this._clockTimer) clearInterval(this._clockTimer);
        for (const cards of [this._recentCards, this._favouriteCards, this._newEpisodeCards]) {
            cards.forEach(card => RecentCard.release(card));
        }
        if (this._container) this._container.innerHTML = '';
        this._rows = [];
        this._recentCards = [];
        this._favouriteCards = [];
        this._newEpisodeCards = [];
        this._prevFocused = null;
        this._els = {};
        this._container = null;
    }

    // ─── DOM References ────────────────────────────────────────

    _cacheDom() {
        this._els = {
            time: this._container.querySelector('#topbar-time'),
            date: this._container.querySelector('#topbar-date'),
            cardLive: this._container.querySelector('#card-livetv'),
            cardMovies: this._container.querySelector('#card-movies'),
            cardSeries: this._container.querySelector('#card-series'),
            liveCount: this._container.querySelector('#card-livetv-count'),
            moviesCount: this._container.querySelector('#card-movies-count'),
            seriesCount: this._container.querySelector('#card-series-count'),
            tabRecent: this._container.querySelector('#tab-recent'),
            tabFavourites: this._container.querySelector('#tab-favourites'),
            favouritesList: this._container.querySelector('#favourites-list'),
            favouritesEmpty: this._container.querySelector('#favourites-empty'),
            recentList: this._container.querySelector('#recent-list'),
            recentEmpty: this._container.querySelector('#recent-empty'),
            btnSettings: this._container.querySelector('#btn-settings'),
            btnLogout: this._container.querySelector('#btn-logout'),
            expDate: this._container.querySelector('#bottom-exp-date'),
            expDays: this._container.querySelector('#bottom-exp-days'),
            expWrap: this._container.querySelector('#bottom-exp'),
            redHint: this._container.querySelector('#red-hint'),
            newEpisodesSection: this._container.querySelector('#row-new-episodes'),
            newEpisodesList: this._container.querySelector('#new-episodes-list'),
            episodeOpeningStatus: this._container.querySelector('#episode-opening-status'),
        };
    }

    // ─── Focus Grid ────────────────────────────────────────────

    _buildFocusGrid() {
        this._rows = [
            this._playlist ? [this._els.cardLive] : [this._els.cardLive, this._els.cardMovies, this._els.cardSeries],
            this._recentHidden() ? [this._els.tabFavourites] : [this._els.tabRecent, this._els.tabFavourites],
            [], // Row 2: content cards (recent or favourites)
            [], // Row 3: new episodes (hidden when empty)
            [this._els.btnSettings, this._els.btnLogout],
        ];
        if (this._view?.rail) this._rows[0].unshift(this._view.home);
        if (this._view?.header) this._rows[0] = this._view.header.buttons.slice(0, -1);
        if (this._view?.feature) this._rows[5] = [];
        this._syncTabs();
    }

    _activeTab() {
        if (this._showEpisodes) return this._view.tabEpisodes;
        return this._showFavourites ? this._els.tabFavourites : this._els.tabRecent;
    }

    _syncTabs() {
        if (!this._view) return;
        const episodes = this._newEpisodeCards.length > 0 || this._keepEpisodeTab;
        if (!episodes) this._showEpisodes = false;
        const { tabEpisodes, showTab, controls, episodeControls } = this._view;
        if (tabEpisodes) {
            showTab(this._activeTab(), episodes);
            this._rows[1] = [this._els.tabRecent, this._els.tabFavourites, tabEpisodes].filter(tab => !tab.hidden);
        }
        controls.hidden = this._rows[this._showEpisodes ? 3 : 2].length < 2;
        if (episodeControls) episodeControls.hidden = this._rows[3].length < 2;
    }

    _selectEpisodes() {
        if (!this._rows[3]?.length) return;
        this._showEpisodes = true;
        this._syncTabs();
        this._setFocus(1, this._rows[1].indexOf(this._view.tabEpisodes));
    }

    _stepRow(row, delta) {
        const cards = this._rows[row];
        if (!cards?.length) return;
        const col = this._focusRow === row ? this._focusCol : 0;
        this._setFocus(row, Math.max(0, Math.min(cards.length - 1, col + delta)));
    }

    _section(target) {
        if (this._isDestroyed || this._background || !this._accountCurrent()) return;
        if (target === PAGES.HOME) return this._setFocus(5, 0);
        if (target === PAGES.SETTINGS) return this._openSettings();
        const col = this._rows[0].findIndex(button => button.dataset.page === target);
        if (col >= 0) this._setFocus(0, col);
        this._navigate(target);
    }

    _rebuildContentRow() {
        if (this._showFavourites) {
            this._rows[2] = this._favouriteCards || [];
        } else {
            this._rows[2] = this._recentCards || [];
        }
        this._syncTabs();
        if (this._focusRow !== 2) return;
        const cards = this._rows[2];
        if (!cards.length) {
            this._setFocus(1, this._rows[1].indexOf(this._showFavourites ? this._els.tabFavourites : this._els.tabRecent));
            return;
        }
        const id = this._prevFocused?.dataset.itemId;
        const index = cards.findIndex(card => card.dataset.itemId === id);
        this._setFocus(2, index >= 0 ? index : Math.min(this._focusCol, cards.length - 1));
    }

    // ─── Events ────────────────────────────────────────────────

    _bindEvents() {
        document.addEventListener('keydown', this._keyHandler);
        this._favChangedHandler = (e) => {
            if (this._playlist || this._background || !this._accountCurrent()) return;
            this._favouriteItems = e.detail.list;
            this._prunePreviews();
            this._recentCards.forEach(card => {
                card.classList.toggle('recent-card--fav', !card.dataset.familyProtected && FavouritesService.has(card.dataset.itemId));
            });
            this._renderFavourites();
            this._refreshFeature();
        };
        document.addEventListener('fav:changed', this._favChangedHandler);

        if (!this._playlist) {
            this._stopEpisodes = observeEpisodes({
                family: this._family,
                refresh: () => this._renderNewEpisodes(),
                update: (cards, access) => {
                    this._episodeAccess?.abort();
                    this._episodeAccess = null;
                    this._applyEpisodeResults(cards, { access });
                },
            });
        }

        for (const [button, target] of [[this._els.cardLive, 'livetv'], [this._els.cardMovies, 'movies'],
            [this._els.cardSeries, 'series']]) {
            if (this._view) button.dataset.page = target;
            button.addEventListener('click', () => this._view ? this._section(target) : this._navigate(target));
        }
        this._els.tabRecent.addEventListener('click', () => this._selectTab(false));
        this._els.tabFavourites.addEventListener('click', () => this._selectTab(true));
        if (!this._view?.header) this._els.btnSettings.addEventListener('click', () => this._openSettings());
        if (this._view) {
            this._cancelEpisodeReturn = () => { this._pendingEpisode = null; };
            this._container.addEventListener('click', this._cancelEpisodeReturn, true);
            for (const list of [this._els.recentList, this._els.favouritesList, this._els.newEpisodesList]) {
                list.addEventListener('wheel', event => {
                    if (!event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
                    event.preventDefault();
                    this._cancelEpisodeReturn();
                    this._stepRow(list === this._els.newEpisodesList ? 3 : 2, Math.sign(event.deltaY));
                }, { passive: false });
            }
        }
        this._els.btnLogout.addEventListener('click', () => this._handleLogout());
    }

    // ─── Key Handling ──────────────────────────────────────────

    _onKeyDown(e) {
        const action = mapRemoteEvent(e);
        if (action === RemoteActions.BACK) this._episodeOpening?.controller.abort();
        if (this._progressPicker) return;
        if (this.signOutPicker?.opening || this.signOutPicker?.root) {
            if (this.signOutPicker.opening && action === RemoteActions.BACK && !e.repeat) {
                e.preventDefault();
                this.signOutPicker.destroy();
                this._focusLogout();
            }
            return;
        }
        if (this._view) {
            if (this._background || !this._accountCurrent()) return;
            this._pendingEpisode = null;
            if ([RemoteActions.DOWN, RemoteActions.UP, RemoteActions.LEFT, RemoteActions.RIGHT].includes(action)) {
                e.preventDefault();
                e.stopPropagation();
                const pos = this._contentPositions[Number(this._showFavourites)];
                const next = homeMove(this._view, this._rows, this._focusRow, this._focusCol, action,
                    this._activeTab(), this._showEpisodes ? 0 : pos?.col ?? 0);
                if (next) this._setFocus(...next);
                return;
            }
        }
        let nr, nc;

        if (action === RemoteActions.DOWN) {
            e.preventDefault();
            e.stopPropagation();
            nr = this._focusRow + 1;
            while (nr < this._rows.length && this._rows[nr].length === 0) {
                nr++;
            }
            if (nr < this._rows.length) {
                this._setFocus(nr, 0);
            }
            return;
        }

        if (action === RemoteActions.UP) {
            e.preventDefault();
            e.stopPropagation();
            nr = this._focusRow - 1;
            while (nr >= 0 && this._rows[nr].length === 0) {
                nr--;
            }
            if (nr >= 0) {
                this._setFocus(nr, Math.min(this._focusCol, this._rows[nr].length - 1));
            }
            return;
        }

        if (action === (isRtl() ? RemoteActions.LEFT : RemoteActions.RIGHT)) {
            e.preventDefault();
            e.stopPropagation();
            nc = this._focusCol + 1;
            if (nc < this._rows[this._focusRow].length) {
                this._setFocus(this._focusRow, nc);
            }
            return;
        }

        if (action === (isRtl() ? RemoteActions.RIGHT : RemoteActions.LEFT)) {
            e.preventDefault();
            e.stopPropagation();
            nc = this._focusCol - 1;
            if (nc >= 0) {
                this._setFocus(this._focusRow, nc);
            }
            return;
        }

        if (action === RemoteActions.OK) {
            e.preventDefault();
            e.stopPropagation();
            if (!e.repeat) this._handleEnter();
            return;
        }

        if (action === RemoteActions.RED) {
            e.preventDefault();
            e.stopPropagation();
            if (this._focusRow === 5) return this._activateFeature(true);
            const focusedEl = this._rows[this._focusRow]?.[this._focusCol];
            if (focusedEl?.dataset.itemId && !focusedEl.dataset.familyProtected) {
                const allItems = this._showFavourites ? this._favouriteItems : this._recentItems;
                const item = allItems.find(i => i.id === focusedEl.dataset.itemId);
                if (item) this._toggleFavourite(item);
            }
            return;
        }

        // BACK: WebOS intercepted via WebOSBackHandler, no need to handle here
    }

    // ─── Focus — performance-optimised ─────────────────────────

    /**
     * Only touches 2 DOM elements per call:
     *  1. Remove .focused from previous
     *  2. Add .focused to new target
     * No looping all elements. Instant scroll (no smooth).
     */
    _setFocus(row, col) {
        const target = this._rows[row]?.[col];
        if (!target) return;
        const opening = this._episodeOpening;
        if (opening && target.dataset.newSeriesId !== opening.seriesId) opening.controller.abort();

        if (this._prevFocused) {
            this._prevFocused.classList.remove('focused');
        }

        target.classList.add('focused');
        if (this._view) target.focus({ preventScroll: true });
        this._prevFocused = target;

        const prevRow = this._focusRow;
        this._focusRow = row;
        this._focusCol = col;
        if (row === 2) this._contentPositions[Number(this._showFavourites)] = { id: target.dataset.itemId, col };

        if (this._els.redHint && row !== prevRow) {
            this._els.redHint.classList.toggle('visible', row === 2);
        }

        // Repeated arrows can arrive in one frame. Keep OK synchronous, but
        // measure only the last focused card after its title has expanded.
        if ((row === 2 || row === 3) && target.parentElement && this._scrollFrame === null) {
            this._scrollFrame = requestAnimationFrame(() => {
                this._scrollFrame = null;
                if (this._focusRow === 2 || this._focusRow === 3) {
                    this._scrollCard(this._prevFocused, this._focusCol);
                }
            });
        }
    }

    _scrollCard(card, col) {
        const GAP = 20;
        const list = card.parentElement;
        if (!list) return;
        if (isRtl()) {
            const bounds = list.getBoundingClientRect();
            const target = card.getBoundingClientRect();
            if (target.left < bounds.left) list.scrollLeft += target.left - bounds.left - GAP;
            else if (target.right > bounds.right) list.scrollLeft += target.right - bounds.right + GAP;
            return;
        }
        const cardWidth = card.offsetWidth || 260;
        const STEP = cardWidth + GAP;
        const cw = list.clientWidth;
        const cardStart = col * STEP;
        const cardEnd = cardStart + cardWidth;
        const sl = list.scrollLeft;
        if (cardStart < sl) {
            list.scrollLeft = cardStart > GAP ? cardStart - GAP : 0;
        } else if (cardEnd > sl + cw) {
            list.scrollLeft = cardEnd - cw + GAP;
        }
    }

    _handleEnter() {
        const focused = this._rows[this._focusRow]?.[this._focusCol];
        if (!focused) return;
        if (this._view) return focused.click();

        if (focused === this._els.cardLive) return this._navigate('livetv');
        if (focused === this._els.cardMovies) return this._navigate('movies');
        if (focused === this._els.cardSeries) return this._navigate('series');
        if (focused === this._els.btnSettings) return this._openSettings();
        if (focused === this._els.btnLogout) return this._handleLogout();

        // Tab buttons
        if (focused === this._els.tabRecent) {
            this._switchTab(false);
            return;
        }
        if (focused === this._els.tabFavourites) {
            this._switchTab(true);
            return;
        }

        // Content card
        if (focused.dataset.newSeriesId) {
            this._openNewSeries(focused.dataset.newSeriesId);
            return;
        }
        if (focused.dataset.itemId) {
            this._openRecentItem(focused.dataset.itemId);
        }
    }

    // ─── Tab Toggle ────────────────────────────────────────────

    _selectTab(showFavourites) {
        const tab = showFavourites ? this._els.tabFavourites : this._els.tabRecent;
        const index = this._rows[1].indexOf(tab);
        if (index < 0) return;
        this._setFocus(1, index);
        this._switchTab(showFavourites);
    }

    _switchTab(showFavourites) {
        if (!showFavourites && this._recentHidden()) return;
        if (this._showFavourites === showFavourites && !this._showEpisodes) return;
        this._showEpisodes = false;
        this._showFavourites = showFavourites;

        // Update tab active state
        this._els.tabRecent.classList.toggle('home-row__tab--active', !showFavourites);
        this._els.tabFavourites.classList.toggle('home-row__tab--active', showFavourites);

        // Toggle list visibility
        this._els.recentList.classList.toggle('home-row__list--hidden', showFavourites);
        this._els.favouritesList.classList.toggle('home-row__list--hidden', !showFavourites);

        // Rebuild the content row in focus grid
        this._rebuildContentRow();
    }

    _openSettings() {
        if (this._progressPicker || this.signOutPicker?.opening || this.signOutPicker?.root || !this._accountCurrent()) return;
        this._navigate('settings', this.getSettingsReturn());
    }

    getSettingsReturn({ focus = false } = {}) {
        const cards = this._rows[2];
        const list = cards?.[0]?.parentElement;
        let position = this._contentPositions[Number(this._showFavourites)];
        if (list?.getBoundingClientRect && this._scrollFrame === null) {
            const rtl = getComputedStyle(list).direction === 'rtl';
            const bounds = list.getBoundingClientRect();
            let start = 0;
            let end = cards.length;
            while (start < end) {
                const middle = Math.floor((start + end) / 2);
                const card = cards[middle].getBoundingClientRect();
                const offscreen = rtl ? card.left >= bounds.right : card.right <= bounds.left;
                if (offscreen) start = middle + 1;
                else end = middle;
            }
            const visible = cards[start];
            if (visible) {
                const side = rtl ? 'right' : 'left';
                position = {
                    id: visible.dataset.itemId, col: start,
                    offset: (visible.getBoundingClientRect()[side] - bounds[side]) * (rtl ? -1 : 1),
                };
            }
        }
        const state = { showFavourites: this._showFavourites, position };
        if (focus && this._view) {
            const target = this._prevFocused?.dataset;
            state.anchor = { row: this._focusRow, col: this._focusCol, page: target?.page,
                id: target?.itemId || target?.newSeriesId, feature: this._featured?.id };
        }
        return state;
    }

    _restoreHomeFocus(anchor) {
        const { row, col, id, page } = anchor;
        if (row === 3 && !this._rows[3].length) {
            this._pendingEpisode = anchor;
            return this._setFocus(1, this._rows[1].indexOf(this._activeTab()));
        }
        if (row === 3 && this._view.tabEpisodes) this._selectEpisodes();
        if (row === 5 && anchor.feature && this._view.feature) {
            this._preferredFeature = anchor.feature;
            this._refreshFeature();
        }
        const choices = this._rows[row];
        if (!choices?.length) return this._setFocus(0, 0);
        const match = choices.findIndex(el => (id && id === (el.dataset.itemId || el.dataset.newSeriesId)) ||
            (page && page === el.dataset.page));
        this._setFocus(row, match >= 0 ? match : Math.min(col, choices.length - 1));
    }

    restoreSettingsReturn({ showFavourites, position, anchor }) {
        if (typeof showFavourites === 'boolean') this._switchTab(showFavourites);
        const cards = this._rows[2];
        if (showFavourites === this._showFavourites && position && cards.length) {
            const match = cards.findIndex(card => card.dataset.itemId === position.id);
            const col = match < 0 ? Math.min(position.col, cards.length - 1) : match;
            this._contentPositions[Number(showFavourites)] = { id: cards[col].dataset.itemId, col };
            const card = cards[col];
            const list = card.parentElement;
            if (list?.getBoundingClientRect && Number.isFinite(position.offset)) {
                const rtl = getComputedStyle(list).direction === 'rtl';
                const side = rtl ? 'right' : 'left';
                const target = position.offset * (rtl ? -1 : 1);
                list.scrollLeft += card.getBoundingClientRect()[side] - list.getBoundingClientRect()[side] - target;
            } else if (list) this._scrollCard(card, col);
        }
        if (anchor && this._view) return this._restoreHomeFocus(anchor);
        this._setFocus(4, 0);
        this._els.btnSettings.focus({ preventScroll: true });
    }

    // ─── Clock ─────────────────────────────────────────────────

    _startClock() {
        this._updateClock();
        this._clockTimer = setInterval(() => this._updateClock(), 30000);
    }

    _updateClock() {
        const now = new Date();

        const locale = formatters();
        this._els.time.textContent = locale.clock(now);
        this._els.date.textContent = locale.date(now, true);
    }

    // ─── Expiration — full date text ───────────────────────────

    _populateExpiration() {
        if (!this._session?.userInfo) return;

        const info = this._session.userInfo;
        const expTimestamp = info.expiryTimestamp;

        if (!expTimestamp) {
            this._els.expDate.textContent = t('noExpiry');
            this._els.expDays.textContent = '';
            return;
        }

        const exp = new Date(expTimestamp * 1000);
        const now = new Date();
        const diff = exp - now;
        const days = Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)));

        const locale = formatters();
        this._els.expDate.textContent = locale.date(exp);
        this._els.expDays.textContent = daysLeft(days);

        // Colour-code urgency
        if (days <= 3) {
            this._els.expWrap.classList.add('home-bottom__exp--critical');
        } else if (days <= 14) {
            this._els.expWrap.classList.add('home-bottom__exp--warning');
        }
    }

    // ─── Counts ────────────────────────────────────────────────

    _loadCounts() {
        if (this._view) this._loadGeneration = {};
        if (this._playlist) {
            return this._loadCount('liveCount', this._playlist, () => this._playlist.getStreams(), 'channel', 'live',
                this._playlist.getCategories());
        }
        // Warm the catalogue caches without blocking Home.
        const categories = service => service.getCategories().catch(() => null);
        this._loadCount('liveCount', LiveService, () => LiveService.getStreams(), 'channel', 'live', categories(LiveService));
        this._loadCount('moviesCount', VodService, () => VodService.getStreams(), 'movie', 'movies', categories(VodService));
        this._loadCount('seriesCount', SeriesService, () => SeriesService.getSeries(), 'series', 'series', categories(SeriesService));
    }

    async _loadCount(key, service, load, label, type, categories) {
        const target = this._els[key];
        const generation = this._loadGeneration;
        const kind = type === 'movies' ? 'movie' : type;
        const verifiesSaved = () => this._view && !this._playlist && !this._family?.hasLocks(kind);
        const current = () => this._accountCurrent() && target === this._els[key] && generation === this._loadGeneration;
        try {
            let length = this._scopedBrowse ? null : service.getCachedCount();
            if (length === null) {
                target.textContent = t('loading');
                if (this._scopedBrowse) {
                    const [items, groups] = await Promise.all([load(), categories]);
                    if (!current()) return;
                    const visible = eligibleItems(items, type, this._browse, groups ?? []);
                    length = visible.length;
                    if (verifiesSaved()) this._verifySaved(kind, items, groups);
                    if (groups) this._attachCatalogueArt(kind, visible, groups);
                } else {
                    ({ length } = await load());
                }
            }
            if (!current()) return;
            target.textContent = countLabel(label, length);
        } catch {
            if (!current()) return;
            target.textContent = t('unavailable');
            if (verifiesSaved()) this._acceptMembership(kind, null);
        }
    }

    // ─── Recent / Favourites ───────────────────────────────────

    // Index only the saved IDs. Check duplicates before filtering, including denied rows.
    _verifySaved(type, items, groups) {
        const wanted = new Set([...this._recentItems, ...this._favouriteItems]
            .filter(item => item.type === type).map(item => item.id.split(':')[1]));
        if (!wanted.size) return;
        const open = providerOpenCategories(groups);
        const entries = new Map();
        for (const item of items) {
            const id = String(type === 'series' ? item.series_id : item.stream_id);
            if (!wanted.has(id)) continue;
            entries.set(id, !entries.has(id) && providerItemAllowed(item, open) ?
                { item, target: familyTarget(this._family ?? {}, type, item) } : null);
        }
        this._acceptMembership(type, entries);
    }

    _acceptMembership(type, entries) {
        if (entries) {
            this._familyCategories.set(type, entries);
            this._unavailableTypes.delete(type);
        } else {
            this._familyCategories.delete(type);
            this._unavailableTypes.add(type);
        }
        for (const [items, cards, list] of [
            [this._recentItems, this._recentCards, this._els.recentList],
            [this._favouriteItems, this._favouriteCards, this._els.favouritesList],
        ]) {
            items.forEach((item, index) => {
                if (item.type !== type) return;
                // A refresh can revoke an already visible card as well as resolve a pending one.
                if (!this._savedMedia(item)) this._artwork.delete(item.id);
                const previous = cards[index];
                const card = this._createRecentCard(item, { resizeThumbnail: items === this._recentItems });
                RecentCard.release(previous);
                list.replaceChild(card, previous);
                cards[index] = card;
                if (previous === this._prevFocused) this._setFocus(2, index);
            });
        }
        this._decodePreviews();
        this._refreshFeature();
    }

    _savedMedia(item) {
        if (!item || this._background || this._isDestroyed) return null;
        if (this._playlist) {
            const channel = this._playlist.item(item.contentId);
            const access = this._playlistAccess;
            return channel && !(access && access.isLocked(familyTarget(access, 'live', channel))) ? channel : null;
        }
        const entry = this._familyCategories.get(item.type)?.get(item.id.split(':')[1]);
        if (!entry || this._family?.isLocked(entry.target)) return null;
        const section = item.type === 'movie' ? 'movies' : item.type;
        return hiddenCategoryIds(this._browse, section).has(entry.target.categoryId) ? null : entry.item;
    }

    _refreshFeature(delta = 0) {
        if (!this._view?.feature || this._background || !this._accountCurrent()) return;
        const recent = this._recentHidden() ? [] : this._recentItems;
        const candidates = recent.filter(item => this._resume.has(item.id))
            .concat(recent.filter(item => !this._resume.has(item.id)));
        const seen = new Set(recent.map(item => item.id));
        candidates.push(...this._favouriteItems.filter(item => !seen.has(item.id)));
        const available = candidates.filter(item => this._savedMedia(item));
        const selected = available.findIndex(item => item.id === (this._preferredFeature || this._featured?.id));
        const index = delta && available.length ? (Math.max(0, selected) + delta + available.length) % available.length :
            this._preferredFeature && selected >= 0 ? selected : 0;
        const item = this._featured = available[index];
        if (delta) this._preferredFeature = item?.id;
        let feature = { title: t('home'), eyebrow: 'AY IPTV' };
        if (item) {
            const media = this._savedMedia(item);
            const kind = t(item.type === 'series' ? 'seriesTitle' : item.type);
            const seconds = this._resume.get(item.id);
            feature = {
                id: item.id, title: item.name || kind,
                current: () => this._accountCurrent() && this._featured === item && !!this._savedMedia(item),
                eyebrow: t(seen.has(item.id) ? 'lastWatched' : 'favourites'),
                meta: [kind, this._displayMeta(item)].filter(Boolean).join(' · '),
                seconds, progress: item.progress, favourite: this._hasFavourite(item.id),
                backdrop: media.backdrop_path, cover: catalogueArtwork(media), artwork: this._browse['browse.artwork'],
            };
        }
        this._rows[5] = this._view.present(feature, available.length > 1);
        if (this._focusRow === 5 && !this._rows[5].includes(this._prevFocused)) this._setFocus(5, 0);
    }

    _activateFeature(toggle) {
        if (this._isDestroyed || this._background || !this._accountCurrent()) return;
        const item = this._featured;
        if (!item) {
            if (toggle) return;
            this._setFocus(5, 0);
            return this._navigate(PAGES.LIVETV);
        }
        if (!this._savedMedia(item)) return this._refreshFeature();
        this._setFocus(5, toggle ? 1 : 0);
        if (toggle) this._toggleFavourite(item);
        else this._openRecentItem(item.id, true);
    }

    _allowsPreview(id, category) {
        const [type] = id.split(':');
        const browseType = type === 'movie' ? 'movies' : type;
        return allowsArtwork(this._browse['browse.artwork'], type) && !this._family?.hasLocks(type) &&
            !this._family?.isLocked(familySavedTarget(this._family, { id, type })) &&
            !hiddenCategoryIds(this._browse, browseType).has(category);
    }

    _prunePreviews() {
        if (!this._previewCache) return;
        const visible = new Set([...this._recentItems, ...this._favouriteItems].map(item => item.id));
        // Reserve the first screen of both tabs even when Favourites exceeds the cache budget.
        const firstCards = new Set([this._recentItems, this._favouriteItems]
            .flatMap(row => row.slice(0, FIRST_SCREEN_CARDS).map(item => item.id)));
        this._previewCache.prune((id, category) => visible.has(id) && this._allowsPreview(id, category), firstCards);
    }

    // Scoped records omit provider URLs. Keep only the current Home rows' matches
    // and attach them in place so late catalogues cannot reset remote focus.
    _attachCatalogueArt(type, items, groups) {
        const artwork = this._browse['browse.artwork'];
        if (this._playlist || !allowsArtwork(artwork, type) || this._family?.hasLocks(type)) return;
        const wanted = new Set();
        for (const item of [...this._recentItems, ...this._favouriteItems]) {
            if (item.type === type && !item.thumbnail && (!this._view || this._savedMedia(item))) {
                wanted.add(item.id.slice(type.length + 1));
            }
        }
        if (!wanted.size) return;
        let open;
        try { open = providerOpenCategories(groups); } catch { return; }
        const matches = new Map();
        for (const item of items) {
            const id = String(type === 'series' ? item.series_id : item.stream_id);
            if (!wanted.has(id) || !providerItemAllowed(item, open)) continue;
            matches.set(id, matches.has(id) ? null : { url: catalogueArtwork(item), category: String(item.category_id) });
        }
        this._previewCache?.prune((id, category) => !id.startsWith(type + ':') ||
            matches.get(id.slice(type.length + 1))?.category === category);
        for (const id of wanted) {
            const match = matches.get(id);
            if (!match?.url) continue;
            const itemId = type + ':' + id;
            this._artwork.set(itemId, match.url);
            this._previewWarmup?.add(itemId, match.url, () =>
                !this._isDestroyed && this._accountCurrent() && this._previewCache.needsPreview(itemId) &&
                this._artwork.get(itemId) === match.url && this._allowsPreview(itemId, match.category) &&
                (this._recentItems.some(item => item.id === itemId) || this._favouriteItems.some(item => item.id === itemId)),
            preview => this._previewCache.put(itemId, match.category, preview));
        }
        for (const cards of [this._recentCards, this._favouriteCards]) {
            for (const card of cards) {
                const { itemId, familyProtected } = card.dataset;
                if (familyProtected || !itemId.startsWith(type + ':')) continue;
                const match = matches.get(itemId.slice(type.length + 1));
                const url = match?.url;
                if (url) RecentCard.setThumbnail(card, url, {
                    type, artwork, resizeThumbnail: cards === this._recentCards, current: this._accountCurrent,
                    ...(this._previewCache && { replace: true, crossOrigin: true,
                        onLoad: img => this._previewWarmup?.supply(itemId, url, img) }),
                });
                else if (this._previewCache && !this._previewCache.get(itemId)) {
                    card.querySelector('img[data-cached-artwork]')?.remove();
                }
            }
        }
    }

    _checkFamilyCategories() {
        const access = this._family;
        if (!access || this._playlist) return;
        const types = ['live', 'movie', 'series'].filter(type => access.hasLocks(type));
        this._familyCategories.clear();
        for (const type of types) this._unavailableTypes.delete(type);
        this._loadRecentItems();
        const request = this._familyMembershipRequest = {};
        const current = () => this._familyMembershipRequest === request && this._accountCurrent() &&
            !this._isDestroyed && !globalThis.document?.hidden;
        for (const type of types) {
            familyCatalogue(access, type, current, { fresh: true }).then(catalogue => {
                if (!catalogue || !current()) return;
                if (this._view) this._acceptMembership(type, catalogue.entries);
                else {
                    this._familyCategories.set(type, catalogue.entries);
                    this._loadRecentItems();
                }
            }).catch(() => {
                if (this._view && current()) this._acceptMembership(type, null);
            });
        }
    }

    _recentHidden() {
        return this._recentCount === 0 || viewingPrivacy().hideRecent;
    }

    _loadRecentItems() {
        if (!this._accountCurrent() || this._isDestroyed || !this._els.tabRecent) return;
        const hidden = this._recentHidden();
        if (hidden) this._els.tabRecent.hidden = true;
        if (hidden || (!this._loaded && this._browse['home.tab'] === 'favorites')) this._switchTab(true);
        if (this._view) this._loaded = true;
        this._resume.clear();
        const entries = hidden || this._playlist ? [] : WatchHistoryService.getRecent(this._recentCount);
        this._recentItems = this._playlist && !hidden ? this._playlist.history().slice(0, this._recentCount) : entries.map(entry => {
            const progress = PlaybackProgressService.get(entry.getProgressKey());
            if (this._view?.feature && entry.contentType !== 'live' && this._browse['player.resume'] !== 'start-over') {
                const seconds = resumePosition(progress);
                if (seconds != null) this._resume.set(entry.id, seconds);
            }
            return entry.toRecentCard(progress);
        });

        // Favourites from service
        this._favouriteItems = this._playlist ? this._playlist.favourites() : FavouritesService.getAll();
        this._prunePreviews();

        this._renderFavourites();
        this._renderRecentItems();

        this._refreshFeature();
        this._decodePreviews();
    }

    _decodePreviews() {
        // Start decoding local previews before webOS composites the first visible row.
        if (!this._previewCache) return;
        const active = this._showFavourites ? this._favouriteCards : this._recentCards;
        for (const card of active.slice(0, FIRST_SCREEN_CARDS)) {
            const image = card.querySelector?.('img[data-cached-artwork]');
            image?.decode?.().catch(() => { /* Native artwork can still replace it. */ });
        }
    }

    _removeCard(card) {
        RecentCard.release(card);
        card.remove();
    }

    _renderFavourites() {
        const items = this._favouriteItems;
        const list = this._els.favouritesList;

        const cards = this._favouriteCards;
        this._els.favouritesEmpty.style.display = items.length ? 'none' : 'flex';

        // Keep decoded posters and the horizontal scroll offset on a single removal.
        const removed = cards.length === items.length + 1
            ? cards.findIndex((card, i) => card.dataset.itemId !== items[i]?.id)
            : -1;
        if (removed >= 0 && items.every((item, i) => cards[i < removed ? i : i + 1].dataset.itemId === item.id)) {
            this._removeCard(cards.splice(removed, 1)[0]);
        } else {
            cards.forEach(card => this._removeCard(card));
            this._favouriteCards = items.map(item => {
                const card = this._createRecentCard(item);
                list.appendChild(card);
                return card;
            });
        }
        this._rebuildContentRow();
    }

    _renderRecentItems() {
        const items = this._recentItems;
        const list = this._els.recentList;

        if (this._recentCards) {
            this._recentCards.forEach(card => this._removeCard(card));
        }
        this._recentCards = [];

        if (items.length === 0) {
            this._els.recentEmpty.style.display = 'flex';
        } else {
            this._els.recentEmpty.style.display = 'none';
            items.forEach((item) => {
                const card = this._createRecentCard(item, { resizeThumbnail: true });
                list.appendChild(card);
                this._recentCards.push(card);
            });
        }
        this._rebuildContentRow();
    }

    // ─── New Episodes ──────────────────────────────────────────

    async _renderNewEpisodes({ sharePending = false } = {}) {
        if (!this._accountCurrent() || this._isDestroyed || !this._els.newEpisodesSection || !this._els.newEpisodesList) return;
        this._episodeAccess?.abort();
        if (this._playlist || !canShowEpisodes()) {
            this._pendingEpisode = null;
            this._applyEpisodeResults([]);
            return;
        }
        if (this._view) {
            if (this._focusRow === 3) this._pendingEpisode = this.getSettingsReturn({ focus: true }).anchor;
            // Clear unverified cards and the count immediately, keeping only the focused tab.
            const tab = this._view.tabEpisodes;
            this._applyEpisodeResults([], { keepTab: !!tab && this._prevFocused === tab });
        } else {
            this._els.newEpisodesSection.style.display = 'none';
            this._rows[3] = [];
        }
        const controller = this._episodeAccess = new AbortController();
        const current = () => !this._isDestroyed && this._accountCurrent() && !globalThis.document?.hidden &&
            this._episodeAccess === controller && !controller.signal.aborted;
        try {
            let access;
            const cards = await readEpisodes({
                current, signal: controller.signal, family: this._family, sharePending,
                verified: verified => { access = verified; },
            });
            if (current()) this._applyEpisodeResults(cards, { access });
        } catch {
            if (current()) this._applyEpisodeResults([]);
        } finally {
            if (this._episodeAccess === controller) this._episodeAccess = null;
        }
    }

    _applyEpisodeResults(results, { keepTab = false, access } = {}) {
        this._newEpisodeMembership = new Map();
        for (const card of results) {
            if (card.familyProtected) continue;
            const id = String(card.seriesId);
            const membership = captureTitleMembership('series', access?.get(id));
            if (membership) this._newEpisodeMembership.set(id, membership);
        }
        const section = this._els.newEpisodesSection;
        const list = this._els.newEpisodesList;
        if (!section || !list) return;
        const same = results.length === this._newEpisodeItems.length &&
            results.every((r, i) => {
                const previous = this._newEpisodeItems[i];
                return r.seriesId === previous.seriesId && r.familyProtected === previous.familyProtected && r.episodeId === previous.episodeId &&
                    r.seriesName === previous.seriesName && r.episodeTitle === previous.episodeTitle &&
                    r.season === previous.season && r.episodeNum === previous.episodeNum &&
                    r.episodeIdx === previous.episodeIdx && r.thumbnail === previous.thumbnail;
            });
        if (same && !results.length && !this._keepEpisodeTab) return;
        this._keepEpisodeTab = keepTab;
        const focusedSeries = this._focusRow === 3 ? this._newEpisodeItems[this._focusCol]?.seriesId : undefined;
        if (!same) {
            this._newEpisodeCards.forEach(card => this._removeCard(card));
            this._newEpisodeItems = results;
            if (this._view) {
                const series = new Set();
                for (const item of results) {
                    if (!item.familyProtected && item.seriesId != null) series.add(String(item.seriesId));
                }
                this._view.setEpisodeCount(series.size);
            }
            this._newEpisodeCards = results.map(r => {
                const locale = formatters();
                const number = locale.digits(r.episodeNum || (r.episodeIdx != null ? r.episodeIdx + 1 : ''));
                const episode = r.episodeTitle ? isolate(r.episodeTitle) : t('episode', { number }).trim();
                const card = RecentCard.create(r.familyProtected ? { familyProtected: true } : {
                    name: r.seriesName || t('seriesTitle'),
                    meta: t('seasonShort', { number: locale.digits(r.season) }) + ' · ' +
                        t('episodeShort', { number }) + ' — ' + episode,
                    type: 'new',
                    thumbnail: r.thumbnail,
                }, {
                    artwork: this._browse['browse.artwork'], current: this._accountCurrent,
                    onClick: () => this._openNewSeries(r.seriesId),
                });
                card.dataset.newSeriesId = String(r.seriesId);
                list.appendChild(card);
                return card;
            });
        }

        section.style.display = results.length ? 'flex' : 'none';
        this._rows[3] = this._newEpisodeCards;
        if (this._view) {
            this._syncTabs();
            if (this._pendingEpisode && results.length) {
                const anchor = this._pendingEpisode;
                this._pendingEpisode = null;
                return this._restoreHomeFocus(anchor);
            }
            if (this._focusRow === 1 && !this._rows[1].includes(this._prevFocused)) {
                this._setFocus(1, this._rows[1].indexOf(this._activeTab()));
            }
            if (this._view.tabEpisodes && this._focusRow === 3 && !results.length) {
                return this._setFocus(1, this._rows[1].indexOf(this._activeTab()));
            }
        }
        if (this._focusRow !== 3) return;
        if (!results.length) {
            if (this._rows[2].length) this._setFocus(2, Math.min(this._focusCol, this._rows[2].length - 1));
            else this._setFocus(1, this._rows[1].indexOf(this._showFavourites ? this._els.tabFavourites : this._els.tabRecent));
            return;
        }
        const match = results.findIndex(result => result.seriesId === focusedSeries);
        const col = match >= 0 ? match : Math.min(this._focusCol, results.length - 1);
        if (this._prevFocused !== this._newEpisodeCards[col]) this._setFocus(3, col);
    }

    observeEpisodeAccess(seriesIds, entries) {
        for (const membership of this._newEpisodeMembership?.values() ?? []) membership.observeSeries(seriesIds, entries);
    }

    getEpisodeMembership(seriesId) {
        if (this._isDestroyed || this._background || !canShowEpisodes()) return;
        return this._newEpisodeMembership?.get(seriesId);
    }

    showEpisodeOpening(seriesId, controller) {
        const container = this._container;
        const status = this._els.episodeOpeningStatus;
        const onFocus = event => {
            if (event.target.dataset?.newSeriesId !== seriesId) controller.abort();
        };
        this._episodeOpening = { seriesId, controller };
        controller.signal.addEventListener('abort', () => {
            container?.removeEventListener('focusin', onFocus);
            if (this._episodeOpening?.controller !== controller) return;
            this._episodeOpening = null;
            if (status) status.textContent = '';
        }, { once: true });
        container?.addEventListener('focusin', onFocus);
        if (status) status.textContent = t('loading');
    }

    _openNewSeries(seriesId) {
        if (!this._rows[3]?.length || this._background) return;
        const item = this._newEpisodeItems.find(
            r => String(r.seriesId) === String(seriesId)
        );
        if (!item || !this._accountCurrent() || !canShowEpisodes()) return;
        this._setFocus(3, this._newEpisodeItems.indexOf(item));
        this._container.dispatchEvent(
            new CustomEvent(EVENTS.SHOW_DETAILS, {
                detail: {
                    notificationSeriesId: String(item.seriesId),
                    type: 'series',
                },
                bubbles: true,
            })
        );
    }

    _renderList() {
        // Obsolete, keeping as dummy if called anywhere else
        this._renderFavourites();
        this._renderRecentItems();
    }

    _createRecentCard(item, { resizeThumbnail = false } = {}) {
        const access = this._playlist ? this._playlistAccess : this._family;
        if (this._view && !this._savedMedia(item)) {
            const entries = this._familyCategories.get(item.type);
            const target = entries?.get(item.id.split(':')[1])?.target;
            const channel = this._playlist?.item(item.contentId);
            const locked = channel ? access?.isLocked(familyTarget(access, 'live', channel))
                : target && access?.isLocked(target);
            const pending = !this._playlist && !entries && !this._unavailableTypes.has(item.type);
            const maskReason = locked ? 'locked' : pending ? 'loading' : 'unavailable';
            return RecentCard.create({ id: item.id, familyProtected: true, maskReason },
                { onClick: id => this._openRecentItem(id) });
        }
        let thumbnail = item.thumbnail || this._artwork.get(item.id);
        if (access && this._playlist) {
            const channel = this._playlist.item(item.contentId);
            if (!channel || access.isLocked(familyTarget(access, 'live', channel))) {
                return RecentCard.create({ id: item.id, familyProtected: true }, { onClick: id => this._openRecentItem(id) });
            }
        } else if (access) {
            const target = familySavedTarget(access, item);
            const catalogue = this._familyCategories.get(target.type);
            const verified = catalogue?.get(target.id);
            if ((access.hasLocks(target.type) && !verified) || access.isLocked(verified?.target ?? target)) {
                return RecentCard.create({ id: item.id, familyProtected: true }, { onClick: id => this._openRecentItem(id) });
            }
            // Locked catalogues are refreshed independently on foreground.
            if (verified && (!this._view || access.hasLocks(item.type)) && allowsArtwork(this._browse['browse.artwork'], item.type)) {
                const hidden = hiddenCategoryIds(this._browse, item.type === 'movie' ? 'movies' : item.type);
                if (!hidden.has(verified.target.categoryId)) thumbnail = catalogueArtwork(verified.item);
            }
        }
        const meta = this._displayMeta(item);
        const cached = !thumbnail && this._previewCache?.get(item.id);
        if (cached && this._allowsPreview(item.id, cached.category)) thumbnail = cached.preview;
        return RecentCard.create(
            { ...item, thumbnail, meta, isFavourite: this._hasFavourite(item.id) },
            {
                resizeThumbnail, cached: !!cached && thumbnail === cached.preview,
                artwork: this._browse['browse.artwork'], current: this._accountCurrent,
                onClick: (id) => this._openRecentItem(id),
                onFavToggle: () => this._toggleFavourite(item),
            }
        );
    }

    _displayMeta(item) {
        const locale = formatters();
        const episode = item.type === 'series' && /^S(\d+) · E(\d+)$/.exec(item.meta);
        const year = item.type === 'movie' && /^\d{4}$/.test(item.meta);
        return episode
            ? t('seasonShort', { number: locale.digits(episode[1]) }) + ' · ' +
                t('episodeShort', { number: locale.digits(episode[2]) })
            : item.type === 'live' && item.meta === 'Live' ? t('liveBadge') : isolate(year ? locale.digits(item.meta) : item.meta || '');
    }

    _hasFavourite(id) {
        return this._playlist ? this._playlist.favourites().some(item => item.id === id) : FavouritesService.has(id);
    }

    _toggleFavourite(item) {
        if (!this._accountCurrent() || this._isDestroyed || (this._view && !this._savedMedia(item))) return;
        if (!this._playlist) FavouritesService.toggle(item);
        else {
            const channel = this._playlist.item(item.contentId);
            if (!channel || this._playlistAccess?.isLocked(familyTarget(this._playlistAccess, 'live', channel))) return;
            if (this._playlist.toggleFavourite(item.contentId)) this._loadRecentItems();
        }
    }

    // ─── Navigation Events ─────────────────────────────────────

    _navigate(target, homeReturn) {
        this._container.dispatchEvent(
            new CustomEvent(EVENTS.HOME_NAVIGATE, {
                detail: homeReturn ? { target, homeReturn } : { target },
                bubbles: true,
            })
        );
    }

    async offerProgressRecovery(from = 0) {
        if (!this._canOfferLegacyRecovery()) return;
        const kinds = ['progress', 'favourites', 'notifications'];
        for (let i = from; i < kinds.length; i++) {
            const kind = kinds[i];
            const recover = kind === 'progress' ? PlaybackProgressService.takeLegacyRecovery() :
                takeLegacyViewingRecovery(kind);
            if (!recover) continue;
            await this._openLegacyRecovery(kind, recover, () => this.offerProgressRecovery(i + 1));
            return;
        }
    }

    _canOfferLegacyRecovery() {
        return !this._playlist && !this._isDestroyed && !this._progressPicker && !this.signOutPicker?.root &&
            !this.signOutPicker?.opening && !document.hidden && this._accountCurrent();
    }

    async _openLegacyRecovery(kind, recover, next, attested = false) {
        if (!this._canOfferLegacyRecovery()) return;
        const language = document.documentElement.lang || 'en';
        const text = key => accountText(key, language);
        const title = { progress: 'restoreProgress', favourites: 'restoreFavourites', notifications: 'restoreFollows' }[kind];
        const picker = this._progressPicker = new SettingPicker({ translate: text });
        let accepted = false;
        try {
            const opened = await picker.open(this._container, {
                title: text(title),
                detail: text(attested ? 'restoreAttestedDetail' : title + 'Detail'),
                ...(attested ? {} : {
                    items: [{ value: 'attest', label: text('attestLegacyOwnership') }],
                    actionChoices: true,
                }),
                cancelLabel: text('later'), confirmLabel: text('restorePositions'), pendingLabel: text('restoringPositions'),
                invoker: this._prevFocused, background: this._container.querySelector('.home-page'),
                direction: language.startsWith('ar') ? 'rtl' : undefined,
                confirm: value => {
                    accepted = !this._isDestroyed && !document.hidden && this._accountCurrent() &&
                        (attested ? recover(true) : value === 'attest');
                    if (accepted && attested && kind === 'notifications' && this._accountCurrent() && !this._isDestroyed) {
                        this._onLegacyFollowsRestored?.();
                    }
                    return accepted ? { ok: true } : { ok: false, message: text('restorePositionsFailed') };
                },
                onDispose: () => { if (this._progressPicker === picker) this._progressPicker = null; },
                onClose: () => {
                    if (!this._canOfferLegacyRecovery()) return;
                    if (accepted && !attested) return this._openLegacyRecovery(kind, recover, next, true);
                    if (accepted && kind !== 'notifications') this.refreshRecentItems();
                    if (accepted && kind === 'favourites') this._loadCounts();
                    next();
                },
            });
            if (!opened && this._progressPicker === picker) this._progressPicker = null;
        } catch {
            picker.destroy();
            if (this._progressPicker === picker) this._progressPicker = null;
        }
    }

    _focusLogout() {
        const button = this._els.btnLogout;
        this._setFocus(4, this._rows[4]?.indexOf(button));
        button?.focus();
    }

    async _handleLogout() {
        if (this._progressPicker || this.signOutPicker?.opening || this.signOutPicker?.root || !this._accountCurrent()) return;
        const language = document.documentElement.lang || 'en';
        const t = key => accountText(key, language);
        const invoker = this._els.btnLogout;
        const options = signOutPickerOptions({
            invoker, t, reviewSignOut: () => signOutReview(accountScope(), language),
            signOut: minute => this._accountCurrent() && this._signOut?.(minute),
        });
        if (options) {
            this.signOutPicker = new SettingPicker({ translate: t });
            try {
                await this.signOutPicker.open(this._container, {
                    ...options, background: this._container.querySelector('.home-page'),
                    direction: language.startsWith('ar') ? 'rtl' : undefined,
                    onClose: () => this._focusLogout(),
                });
                return;
            } catch {
                this.signOutPicker.destroy();
            }
        }
        const message = t('signOutFailed');
        invoker.querySelector('.action-btn__text').textContent = message;
        invoker.setAttribute('aria-label', message);
        this._focusLogout();
    }

    _openRecentItem(itemId, featured = false) {
        if (this._background || this._isDestroyed) return;
        if (this._view && !featured) {
            const index = this._rows[2].findIndex(card => card.dataset.itemId === itemId);
            if (index < 0) return;
            this._setFocus(2, index);
        }
        if (!this._accountCurrent() || !itemId || (viewingPrivacy().hideRecent && !this._hasFavourite(itemId))) return;
        this._container.dispatchEvent(
            new CustomEvent(EVENTS.HOME_OPEN_ITEM, {
                detail: { itemId },
                bubbles: true,
            })
        );
    }

    // ─── Public API ────────────────────────────────────────────

    setRecentItems(items) {
        this._recentItems = items;
        this._renderRecentItems();
    }

    refreshRecentItems() {
        this._loadRecentItems();
    }

    setFavouriteItems(items) {
        if (!this._accountCurrent()) return;
        items.forEach(item => FavouritesService.add(item));
        this._favouriteItems = this._playlist ? this._playlist.favourites() : FavouritesService.getAll();
        this._renderFavourites();
    }


}

export default HomePage;
