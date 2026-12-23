import { retentionDeadline } from '../../settings/index.js';
import { accountScope, captureAccountGuard } from '../../services/AccountScope.js';
import TemplateEngine from '../../utils/templateEngine.js';
import { mapRemoteEvent } from '../../input/RemoteKeyMapper.js';
import { RemoteActions } from '../../input/RemoteActions.js';
import Settings from '../../config/settings.js';
import WebOSBackHandler from '../../utils/WebOSBackHandler.js';
import { EVENTS } from '../../config/AppConstants.js';
import RecentCard from '../../components/RecentCard/RecentCard.js';
import WatchHistoryService from '../../services/WatchHistoryService.js';
import PlaybackProgressService from '../../services/PlaybackProgressService.js';
import FavouritesService from '../../services/FavouritesService.js';
import LiveService from '../../api/LiveService.js';
import VodService from '../../api/VodService.js';
import SeriesService from '../../api/SeriesService.js';
import EpisodeNotificationsService from '../../services/EpisodeNotificationsService.js';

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

    constructor() {
        this._accountCurrent = captureAccountGuard();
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
        this._prevFocused = null; // cache for perf
        this._scrollFrame = null;

        // Data
        this._session = null;
        this._settingsFocus = null;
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
        this._buildFocusGrid();
        this._bindEvents();
        this._startClock();
        this._populateExpiration();
        this._loadRecentItems();
        this._renderNewEpisodes();
        this._loadCounts();

        this._setFocus(0, 0);
    }

    destroy() {
        this.closeLogoutConfirmation(false);
        document.removeEventListener('keydown', this._keyHandler);
        document.removeEventListener('fav:changed', this._favChangedHandler);
        document.removeEventListener(EVENTS.EPISODES_NEW, this._episodesNewHandler);
        if (this._scrollFrame !== null) cancelAnimationFrame(this._scrollFrame);
        this._scrollFrame = null;
        if (this._clockTimer) clearInterval(this._clockTimer);
        if (this._container) this._container.innerHTML = '';
        this._rows = [];
        this._recentCards = [];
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
            settingsDialog: this._container.querySelector('#home-settings'),
            contrastButton: this._container.querySelector('#settings-contrast'),
            contrastValue: this._container.querySelector('#settings-contrast-value'),
            doneButton: this._container.querySelector('#settings-done'),
            btnLogout: this._container.querySelector('#btn-logout'),
            expDate: this._container.querySelector('#bottom-exp-date'),
            expDays: this._container.querySelector('#bottom-exp-days'),
            expWrap: this._container.querySelector('#bottom-exp'),
            redHint: this._container.querySelector('#red-hint'),
            newEpisodesSection: this._container.querySelector('#row-new-episodes'),
            newEpisodesList: this._container.querySelector('#new-episodes-list'),
        };
    }

    // ─── Focus Grid ────────────────────────────────────────────

    _buildFocusGrid() {
        this._rows = [
            [this._els.cardLive, this._els.cardMovies, this._els.cardSeries],
            [this._els.tabRecent, this._els.tabFavourites],
            [], // Row 2: content cards (recent or favourites)
            [], // Row 3: new episodes (hidden when empty)
            [this._els.btnSettings, this._els.btnLogout],
        ];
    }

    _rebuildContentRow() {
        if (this._showFavourites) {
            this._rows[2] = this._favouriteCards || [];
        } else {
            this._rows[2] = this._recentCards || [];
        }
        if (this._focusRow !== 2) return;
        const cards = this._rows[2];
        if (!cards.length) {
            this._setFocus(1, this._showFavourites ? 1 : 0);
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
            this._favouriteItems = e.detail.list;
            this._recentCards.forEach(card => {
                card.classList.toggle('recent-card--fav', FavouritesService.has(card.dataset.itemId));
            });
            this._renderFavourites();
        };
        document.addEventListener('fav:changed', this._favChangedHandler);

        this._episodesNewHandler = () => this._renderNewEpisodes();
        document.addEventListener(EVENTS.EPISODES_NEW, this._episodesNewHandler);

        this._els.cardLive.addEventListener('click', () => this._navigate('livetv'));
        this._els.cardMovies.addEventListener('click', () => this._navigate('movies'));
        this._els.cardSeries.addEventListener('click', () => this._navigate('series'));
        this._els.tabRecent.addEventListener('click', () => this._selectTab(false));
        this._els.tabFavourites.addEventListener('click', () => this._selectTab(true));
        this._els.btnSettings.addEventListener('click', () => this._openSettings());
        this._els.contrastButton.addEventListener('click', () => this._toggleContrast());
        this._els.doneButton.addEventListener('click', () => history.back());
        this._els.btnLogout.addEventListener('click', () => this._handleLogout());
    }

    // ─── Key Handling ──────────────────────────────────────────

    _onKeyDown(e) {
        const action = mapRemoteEvent(e);
        if (this._logoutPrompt) {
            this._handleLogoutKey(e, action);
            return;
        }
        if (this._settingsFocus) {
            e.preventDefault();
            e.stopPropagation();
            if (action === RemoteActions.UP || action === RemoteActions.LEFT) {
                this._focusSetting(this._els.contrastButton);
            } else if (action === RemoteActions.DOWN || action === RemoteActions.RIGHT) {
                this._focusSetting(this._els.doneButton);
            } else if (action === RemoteActions.OK && !e.repeat) {
                if (this._settingsFocus === this._els.contrastButton) this._toggleContrast();
                else history.back();
            } else if (action === RemoteActions.BACK && !e.repeat) {
                history.back();
            }
            return;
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

        if (action === RemoteActions.RIGHT) {
            e.preventDefault();
            e.stopPropagation();
            nc = this._focusCol + 1;
            if (nc < this._rows[this._focusRow].length) {
                this._setFocus(this._focusRow, nc);
            }
            return;
        }

        if (action === RemoteActions.LEFT) {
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
            this._handleEnter();
            return;
        }

        if (action === RemoteActions.RED) {
            e.preventDefault();
            e.stopPropagation();
            const focusedEl = this._rows[this._focusRow]?.[this._focusCol];
            if (focusedEl?.dataset.itemId) {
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

        if (this._prevFocused) {
            this._prevFocused.classList.remove('focused');
        }

        target.classList.add('focused');
        this._prevFocused = target;

        const prevRow = this._focusRow;
        this._focusRow = row;
        this._focusCol = col;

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
        const cardWidth = card.offsetWidth || 260;
        const STEP = cardWidth + GAP;
        const list = card.parentElement;
        if (!list) return;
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
        this._setFocus(1, showFavourites ? 1 : 0);
        this._switchTab(showFavourites);
    }

    _switchTab(showFavourites) {
        if (this._showFavourites === showFavourites) return;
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
        if (this._settingsFocus) return;
        WebOSBackHandler.pushPageState(HomePage.PAGE_ID, { settings: true });
        this._setFocus(4, 0);
        this._prevFocused.classList.remove('focused');
        this._els.settingsDialog.hidden = false;
        this._renderContrast();
        this._focusSetting(this._els.contrastButton);
    }

    _focusSetting(button) {
        this._settingsFocus?.classList.remove('focused');
        this._settingsFocus = button;
        button.classList.add('focused');
        button.focus({ preventScroll: true });
    }

    async _toggleContrast() {
        if (!this._accountCurrent()) return;
        const scope = accountScope();
        if (scope) {
            const bridge = scope.bridge;
            const view = bridge?.reader.getSnapshot();
            if (!view?.ready) return;
            await bridge.writer.commit({
                scope: 'appearance', expectedRevision: view.revisions.appearance,
                values: { 'appearance.highContrast': !view.effective['appearance.highContrast'] },
            });
            if (!this._accountCurrent() || !this._container) return;
        } else Settings.setUiConfig({ highContrast: !Settings.ui.highContrast });
        this._renderContrast();
        this._focusSetting(this._els.contrastButton);
    }

    _renderContrast() {
        const scope = accountScope();
        const enabled = scope ? !!scope.bridge?.reader.getSnapshot().effective['appearance.highContrast']
            : !!Settings.ui.highContrast;
        document.documentElement.classList.toggle('high-contrast', enabled);
        this._els.contrastButton.setAttribute('aria-pressed', String(enabled));
        this._els.contrastValue.textContent = enabled ? 'On' : 'Off';
    }

    onHistoryBack() {
        if (!this._settingsFocus) return;
        this._settingsFocus.classList.remove('focused');
        this._settingsFocus = null;
        this._els.settingsDialog.hidden = true;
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

        this._els.time.textContent = now.toLocaleTimeString('en-US', {
            hour: '2-digit',
            minute: '2-digit',
            hour12: true
        });

        const options = { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' };
        this._els.date.textContent = now.toLocaleDateString('en-US', options);
    }

    // ─── Expiration — full date text ───────────────────────────

    _populateExpiration() {
        if (!this._session?.userInfo) return;

        const info = this._session.userInfo;
        const expTimestamp = info.expiryTimestamp;

        if (!expTimestamp) {
            this._els.expDate.textContent = 'No expiry';
            this._els.expDays.textContent = '';
            return;
        }

        const exp = new Date(expTimestamp * 1000);
        const now = new Date();
        const diff = exp - now;
        const days = Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)));

        // Format: YYYY-MM-DD
        const y = exp.getFullYear();
        const m = String(exp.getMonth() + 1).padStart(2, '0');
        const d = String(exp.getDate()).padStart(2, '0');

        this._els.expDate.textContent = `${y}-${m}-${d}`;
        this._els.expDays.textContent = `(${days} day${days !== 1 ? 's' : ''} left)`;

        // Colour-code urgency
        if (days <= 3) {
            this._els.expWrap.classList.add('home-bottom__exp--critical');
        } else if (days <= 14) {
            this._els.expWrap.classList.add('home-bottom__exp--warning');
        }
    }

    // ─── Counts ────────────────────────────────────────────────

    _loadCounts() {
        // Warm the same caches the catalogue pages read, without blocking Home.
        for (const service of [LiveService, VodService, SeriesService]) {
            service.getCategories().catch(() => {
                // A failed preload can be retried when the catalogue opens.
            });
        }
        this._loadCount('liveCount', LiveService, () => LiveService.getStreams(), 'channel');
        this._loadCount('moviesCount', VodService, () => VodService.getStreams(), 'movie');
        this._loadCount('seriesCount', SeriesService, () => SeriesService.getSeries(), 'series');
    }

    async _loadCount(key, service, load, label) {
        const target = this._els[key];
        try {
            let length = service.getCachedCount();
            if (length === null) {
                target.textContent = 'Loading…';
                ({ length } = await load());
            }
            if (!this._accountCurrent() || target !== this._els[key]) return;
            const suffix = length === 1 || label === 'series' ? '' : 's';
            target.textContent = `${length} ${label}${suffix}`;
        } catch {
            if (this._accountCurrent() && target === this._els[key]) target.textContent = 'Unavailable';
        }
    }

    // ─── Recent / Favourites ───────────────────────────────────

    _loadRecentItems() {
        if (!this._accountCurrent()) return;
        // Load real watch history from service
        const entries = WatchHistoryService.getRecent(10);
        this._recentItems = entries.map(entry => {
            const progress = PlaybackProgressService.get(entry.getProgressKey());
            return entry.toRecentCard(progress);
        });

        // Favourites from service
        this._favouriteItems = FavouritesService.getAll();

        this._renderFavourites();
        this._renderRecentItems();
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
            cards.splice(removed, 1)[0].remove();
        } else {
            cards.forEach(card => card.remove());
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
            this._recentCards.forEach(c => c.remove());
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

    _hasCaughtUp(result) {
        const episodeId = String(result.episodeId);
        const history = WatchHistoryService.getById('series:' + result.seriesId);
        if (history?.contentId) {
            const caught = String(history.contentId) === episodeId;
            return caught;
        }
        // History trimmed (MAX_ENTRIES) — fall back to playback progress.
        const latest = PlaybackProgressService.getLatestByPrefix('episode:' + result.seriesId + ':');
        if (!latest?.key) {
            return false;
        }
        const contentId = latest.key.split(':')[3];
        const caught = String(contentId) === episodeId;
        return caught;
    }

    _renderNewEpisodes() {
        if (!this._accountCurrent()) return;
        const section = this._els.newEpisodesSection;
        const list = this._els.newEpisodesList;
        if (!section || !list) return;

        const raw = EpisodeNotificationsService.getNewEpisodes();
        const results = raw.filter(r => !this._hasCaughtUp(r));

        const same = results.length === this._newEpisodeItems.length &&
            results.every((r, i) =>
                r.seriesId === this._newEpisodeItems[i].seriesId &&
                r.episodeId === this._newEpisodeItems[i].episodeId);
        if (same) return;

        this._newEpisodeCards.forEach(c => c.remove());
        this._newEpisodeCards = [];
        this._newEpisodeItems = results;

        if (!results.length) {
            section.style.display = 'none';
            this._rows[3] = [];
        } else {
            section.style.display = 'flex';
            results.forEach((r) => {
                const card = RecentCard.create({
                    name: r.seriesName,
                    meta: 'S' + r.season + ' · E' + (r.episodeNum || (r.episodeIdx != null ? r.episodeIdx + 1 : '')) +
                        (r.episodeTitle ? ' — ' + r.episodeTitle : ''),
                    type: 'new',
                    thumbnail: r.thumbnail,
                }, {
                    onClick: () => this._openNewSeries(r.seriesId),
                });
                card.dataset.newSeriesId = String(r.seriesId);
                list.appendChild(card);
                this._newEpisodeCards.push(card);
            });
            this._rows[3] = this._newEpisodeCards;
        }

        if (this._focusRow === 3) {
            if (this._newEpisodeCards.length === 0) {
                if (this._rows[2].length) this._setFocus(2, Math.min(this._focusCol, this._rows[2].length - 1));
                else this._setFocus(1, this._showFavourites ? 1 : 0);
            } else {
                this._setFocus(3, Math.min(this._focusCol, this._newEpisodeCards.length - 1));
            }
        }
    }

    _openNewSeries(seriesId) {
        const item = this._newEpisodeItems.find(
            r => String(r.seriesId) === String(seriesId)
        );
        if (!item) return;
        this._container.dispatchEvent(
            new CustomEvent(EVENTS.SHOW_DETAILS, {
                detail: {
                    item: {
                        series_id: item.seriesId,
                        id: item.seriesId,
                        name: item.seriesName,
                        cover: item.thumbnail || '',
                    },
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
        return RecentCard.create(
            { ...item, isFavourite: FavouritesService.has(item.id) },
            {
                resizeThumbnail,
                onClick: (id) => this._openRecentItem(id),
                onFavToggle: () => this._toggleFavourite(item),
            }
        );
    }

    _toggleFavourite(item) {
        if (!this._accountCurrent()) return;
        FavouritesService.toggle(item);
    }

    // ─── Navigation Events ─────────────────────────────────────

    _navigate(target) {
        this._container.dispatchEvent(
            new CustomEvent(EVENTS.HOME_NAVIGATE, {
                detail: { target },
                bubbles: true,
            })
        );
    }

    showLogoutFailure() {
        const button = this._els.btnLogout;
        if (!button) return;
        button.querySelector('.action-btn__text').textContent = 'Logout failed';
        button.setAttribute('aria-label', 'Logout failed. Check device storage and try again.');
    }

    _logoutWarning() {
        const scope = accountScope();
        if (!scope?.retention) return 'Sign out and remove this account’s local app data from this TV?';
        const deadline = retentionDeadline(scope.clock());
        if (deadline === null) return null;
        const display = new Date(deadline).toLocaleString([], {
            year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
        });
        return 'Your login details will be removed now. Sign back in before ' + display +
            ' to restore your appearance, favorites, history and progress. After 14 days the app deletes your local data when it is running. ' +
            'Other users can copy your appearance during this period. Their completed copies remain theirs.';
    }

    _handleLogout() {
        if (this._logoutPrompt || !this._accountCurrent()) return;
        const warning = this._logoutWarning();
        if (!warning) return this.showLogoutFailure();
        const overlay = document.createElement('div');
        overlay.className = 'resume-alert-overlay';
        const panel = document.createElement('div');
        panel.className = 'resume-alert';
        panel.setAttribute('role', 'alertdialog');
        panel.setAttribute('aria-modal', 'true');
        panel.setAttribute('aria-labelledby', 'logout-warning');
        const text = document.createElement('p');
        text.id = 'logout-warning';
        text.className = 'resume-alert__text';
        text.textContent = warning;
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.textContent = 'Cancel';
        cancel.className = 'resume-alert__btn';
        const confirm = document.createElement('button');
        confirm.type = 'button';
        confirm.textContent = 'Sign out';
        confirm.className = 'resume-alert__btn';
        cancel.addEventListener('click', () => this.closeLogoutConfirmation());
        confirm.addEventListener('click', () => {
            if (!this._accountCurrent()) return this.closeLogoutConfirmation();
            const updated = this._logoutWarning();
            if (!updated) {
                this.closeLogoutConfirmation();
                return this.showLogoutFailure();
            }
            if (updated !== text.textContent) {
                text.textContent = updated;
                this._focusLogoutButton(cancel);
                return;
            }
            this.closeLogoutConfirmation(false);
            this._container.dispatchEvent(new CustomEvent(EVENTS.HOME_LOGOUT, { bubbles: true }));
        });
        const actions = document.createElement('div');
        actions.className = 'resume-alert__buttons';
        actions.append(cancel, confirm);
        panel.append(text, actions);
        overlay.append(panel);
        this._logoutPrompt = { overlay, cancel, confirm };
        this._container.append(overlay);
        this._focusLogoutButton(cancel);
    }

    closeLogoutConfirmation(restoreFocus = true) {
        if (!this._logoutPrompt) return false;
        this._logoutPrompt.overlay.remove();
        this._logoutPrompt = null;
        if (restoreFocus) this._els.btnLogout?.focus();
        return true;
    }

    _focusLogoutButton(button) {
        const { cancel, confirm } = this._logoutPrompt;
        cancel.classList.toggle('focused', button === cancel);
        confirm.classList.toggle('focused', button === confirm);
        button.focus();
    }

    _handleLogoutKey(event, action) {
        const { cancel, confirm } = this._logoutPrompt;
        event.preventDefault();
        event.stopPropagation();
        if (action === RemoteActions.BACK) this.closeLogoutConfirmation();
        else if (action === RemoteActions.LEFT) this._focusLogoutButton(cancel);
        else if (action === RemoteActions.RIGHT) this._focusLogoutButton(confirm);
        else if (event.key === 'Tab') this._focusLogoutButton(document.activeElement === cancel ? confirm : cancel);
        else if (action === RemoteActions.OK && !event.repeat) {
            (document.activeElement === confirm ? confirm : cancel).click();
        }
    }

    _openRecentItem(itemId) {
        if (!this._accountCurrent() || !itemId) return;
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
        this._favouriteItems = FavouritesService.getAll();
        this._renderFavourites();
    }


}

export default HomePage;
