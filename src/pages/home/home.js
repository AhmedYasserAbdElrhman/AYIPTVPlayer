import TemplateEngine from '../../utils/templateEngine.js';
import { mapRemoteEvent } from '../../input/RemoteKeyMapper.js';
import { RemoteActions } from '../../input/RemoteActions.js';
import { EVENTS } from '../../config/AppConstants.js';
import RecentCard from '../../components/RecentCard/RecentCard.js';
import WatchHistoryService from '../../services/WatchHistoryService.js';
import PlaybackProgressService from '../../services/PlaybackProgressService.js';
import FavouritesService from '../../services/FavouritesService.js';
import LiveService from '../../api/LiveService.js';
import VodService from '../../api/VodService.js';
import SeriesService from '../../api/SeriesService.js';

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
 *  Row 3 → settings, logout
 *  ArrowDown / ArrowUp → move between rows (empty rows are skipped)
 *  ArrowLeft / ArrowRight → move within row
 *  Enter/OK → activate focused element
 */

class HomePage {
    static PAGE_ID = 'home';

    constructor() {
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
        this._prevFocused = null; // cache for perf
        this._rowListWidth = 0;  // cached on first scroll

        // Data
        this._session = null;
        this._showFavourites = false;
        this._recentItems = [];
        this._favouriteItems = [];
    }

    // ─── Lifecycle ─────────────────────────────────────────────

    async mount(container, session) {
        this._container = container;
        this._session = session;

        await TemplateEngine.load('pages/home/home.html', this._container);

        this._container.setAttribute('tabindex', '-1');
        this._container.style.outline = 'none';

        this._cacheDom();
        this._buildFocusGrid();
        this._bindEvents();
        this._startClock();
        this._populateExpiration();
        this._loadRecentItems();
        this._loadCounts();

        this._setFocus(0, 0);
    }

    destroy() {
        document.removeEventListener('keydown', this._keyHandler);
        document.removeEventListener('fav:changed', this._favChangedHandler);
        if (this._clockTimer) clearInterval(this._clockTimer);
        if (this._container) this._container.innerHTML = '';
        this._rows = [];
        this._recentCards = [];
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
        };
    }

    // ─── Focus Grid ────────────────────────────────────────────

    _buildFocusGrid() {
        this._rows = [
            [this._els.cardLive, this._els.cardMovies, this._els.cardSeries],
            [this._els.tabRecent, this._els.tabFavourites],
            [], // Row 2: content cards (recent or favourites)
            [this._els.btnSettings, this._els.btnLogout],
        ];
    }

    _rebuildContentRow() {
        if (this._showFavourites) {
            this._rows[2] = this._favouriteCards || [];
        } else {
            this._rows[2] = this._recentCards || [];
        }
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

        this._els.cardLive.addEventListener('click', () => this._navigate('livetv'));
        this._els.cardMovies.addEventListener('click', () => this._navigate('movies'));
        this._els.cardSeries.addEventListener('click', () => this._navigate('series'));
        this._els.btnSettings.addEventListener('click', () => this._navigate('settings'));
        this._els.btnLogout.addEventListener('click', () => this._handleLogout());
    }

    // ─── Key Handling ──────────────────────────────────────────

    _onKeyDown(e) {
        console.log("Key pressed: " + e);
        const action = mapRemoteEvent(e);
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

        // Instant scroll for content row only — manual scrollLeft avoids reflow on WebOS
        if (row === 2 && col >= 0) {
            this._scrollCard(target, col);
        }
    }

    _scrollCard(card, col) {
        const CARD_W = 260;
        const GAP = 20;
        const STEP = CARD_W + GAP;
        const list = card.parentElement;
        if (!list) return;
        if (!this._rowListWidth) this._rowListWidth = list.clientWidth || 1776;
        const cw = this._rowListWidth;
        const cardStart = col * STEP;
        const cardEnd = cardStart + CARD_W;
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
        if (focused === this._els.btnSettings) return this._navigate('settings');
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
        if (focused.dataset.itemId) {
            this._openRecentItem(focused.dataset.itemId);
        }
    }

    // ─── Tab Toggle ────────────────────────────────────────────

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

    /**
     * Update category counts externally after data loads.
     */
    setCounts(live, movies, series) {
        this._els.liveCount.textContent = `${live} channel${live !== 1 ? 's' : ''}`;
        this._els.moviesCount.textContent = `${movies} movie${movies !== 1 ? 's' : ''}`;
        this._els.seriesCount.textContent = `${series} series`;
    }

    _loadCounts() {
        const live = LiveService.getCachedCount();
        const movies = VodService.getCachedCount();
        const series = SeriesService.getCachedCount();
        if (live != null && movies != null && series != null) {
            this.setCounts(live, movies, series);
        }
    }

    // ─── Recent / Favourites ───────────────────────────────────

    _loadRecentItems() {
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

        if (this._favouriteCards) {
            this._favouriteCards.forEach(c => c.remove());
        }
        this._favouriteCards = [];

        if (items.length === 0) {
            this._els.favouritesEmpty.style.display = 'flex';
        } else {
            this._els.favouritesEmpty.style.display = 'none';
            items.forEach((item) => {
                const card = this._createRecentCard(item);
                list.appendChild(card);
                this._favouriteCards.push(card);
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
                const card = this._createRecentCard(item);
                list.appendChild(card);
                this._recentCards.push(card);
            });
        }
        this._rebuildContentRow();
    }

    _renderList() {
        // Obsolete, keeping as dummy if called anywhere else
        this._renderFavourites();
        this._renderRecentItems();
    }

    _createRecentCard(item) {
        return RecentCard.create(
            { ...item, isFavourite: FavouritesService.has(item.id) },
            {
                onClick: (id) => this._openRecentItem(id),
                onFavToggle: () => this._toggleFavourite(item),
            }
        );
    }

    _toggleFavourite(item) {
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

    _handleLogout() {
        this._container.dispatchEvent(
            new CustomEvent(EVENTS.HOME_LOGOUT, { bubbles: true })
        );
    }

    _openRecentItem(itemId) {
        if (!itemId) return;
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
        items.forEach(item => FavouritesService.add(item));
        this._favouriteItems = FavouritesService.getAll();
        this._renderFavourites();
    }


}

export default HomePage;
