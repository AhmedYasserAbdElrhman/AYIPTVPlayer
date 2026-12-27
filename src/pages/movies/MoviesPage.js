import CategorySidebar from '../../components/FamilyPrompt/CategorySidebar.js';
import { familyCatalogue } from '../../api/FamilyCatalogue.js';
import { familyTarget } from '../../services/FamilyTargets.js';
import { familyText } from '../../i18n/FamilyText.js';
import { initialCategory, projectCatalogue } from '../../services/BrowsePolicy.js';
import { countLabel, translate as t } from '../../i18n/translate.js';
import { formatters, isRtl } from '../../i18n/formatters.js';
import { applyPosterGridMetrics, layoutMetrics } from '../../utils/LayoutMetrics.js';
import { captureAccountGuard } from '../../services/AccountScope.js';
import TemplateEngine from '../../utils/templateEngine.js';
import { mapRemoteEvent } from '../../input/RemoteKeyMapper.js';
import { RemoteActions } from '../../input/RemoteActions.js';
import VodService from '../../api/VodService.js';
import MediaCard from '../../components/MediaCard/MediaCard.js';
import VirtualList from '../../components/VirtualList/VirtualList.js';
import { EVENTS } from '../../config/AppConstants.js';
import ImageCache from '../../utils/ImageCache.js';

/**
 * Movies Page — LG WebOS optimised
 *
 * Layout: Sidebar (270px) | Grid (VirtualList, 6 columns)
 *
 * PERFORMANCE (same patterns as LiveTV):
 *  1. VirtualList — only visible grid rows in DOM
 *  2. Lazy images — IntersectionObserver, data-src (NOT img.src)
 *  3. Pre-built Map — category switch is O(1), no .filter()
 *  4. Direct className — no classList.toggle in loops
 *  5. Manual scrollTop — no scrollIntoView reflows
 *  6. textContent = '' — no innerHTML clearing
 *  7. Indexed for-loops — no for-of on hot paths
 *  8. Search — debounced, pre-lowered name cache
 *
 * Navigation regions:
 *  0 = Back button
 *  1 = Search input (highlight, OK opens keyboard)
 *  2 = Sidebar categories
 *  3 = Content grid (2D: row/col via VirtualList)
 *  4 = Detail modal actions
 */

const GRID_BUFFER = 2;
const ALL_CATEGORIES_ID = '__all__';
const SEARCH_DELAY = 200;

class MoviesPage {
    static PAGE_ID = 'movies';

    constructor(metrics, browse, family, appStyle) {
        this._appStyle = appStyle;
        this._family = family?.access;
        this._categorySidebar = new CategorySidebar('movie', family,
            () => this._region === 2 && !this._isDestroyed && this._accountCurrent() && this._visCatEls[this._sidebarIdx],
            change => this._updateFamilyLock(change));
        this._browse = browse;
        this._metrics = metrics ?? layoutMetrics();
        this._scopedLayout = Boolean(metrics);
        this._accountCurrent = captureAccountGuard();
        this._container = null;
        this._keyHandler = this._onKey.bind(this);
        this._clockTimer = null;
        this._els = {};

        // Focus
        this._region = 2;   // 0=back, 1=search, 2=sidebar, 3=grid, 4=detail
        this._sidebarIdx = 0;
        this._gridRow = 0;
        this._gridCol = 0;
        this._detailIdx = 0;
        this._prev = null;
        this._inputActive = false;

        // Data
        this._categories = [];
        this._allItems = [];
        this._catItems = [];   // current category items
        this._viewItems = [];   // after search filter
        this._activeCatId = ALL_CATEGORIES_ID;

        // Indexes (pre-built for O(1) lookups)
        this._byCat = new Map();
        this._nameLC = new Map();
        this._catNameLC = [];

        // DOM arrays
        this._catEls = [];
        this._visCatEls = [];

        // Rendering
        this._vlist = null;
        this._imgObs = null;
        this._isDestroyed = false;

        // Search
        this._searchQ = '';
        this._searchTid = null;

        // Detail
        this._detailOpen = false;
        this._detailItem = null;
        this._detailEl = null;
        this._detailBtns = [];
    }

    /* ═══════════════ LIFECYCLE ═══════════════ */

    async mount(container, restoreState, unavailable) {
        this._container = container;
        this._restoreState = restoreState || null;
        await TemplateEngine.load('pages/movies/movies.html', container, () => this._container === container && this._accountCurrent());
        if (this._container !== container || this._isDestroyed || !this._accountCurrent()) return;
        this._container.tabIndex = -1;
        this._container.style.outline = 'none';

        this._cacheDom();
        this._rtl = isRtl() || (this._scopedLayout && getComputedStyle(this._els.contentGrid).direction === 'rtl');
        this._bindEvents();
        this._startClock();
        this._setupImgObserver();

        this._showLoading(true);
        this._setFocus(0);
        this._loadData(unavailable);
    }

    destroy() {
        this._isDestroyed = true;
        document.removeEventListener('keydown', this._keyHandler);
        if (this._clockTimer) clearInterval(this._clockTimer);
        clearTimeout(this._searchTid);
        if (this._vlist) { this._vlist.destroy(); this._vlist = null; }
        if (this._imgObs) { this._imgObs.disconnect(); this._imgObs = null; }
        if (this._container) this._container.innerHTML = '';
        this._catEls = this._visCatEls = [];
        this._byCat.clear();
        this._nameLC.clear();
        this._els = {};
        this._container = null;
    }

    getState() {
        const focused = this._scopedLayout && this._vlist?.getItemAtGrid(this._gridRow, this._gridCol);
        return {
            ...(focused ? { focusedId: String(focused.stream_id) } : {}),
            activeCatId: this._activeCatId,
            sidebarIdx: this._sidebarIdx,
            ...(this._browse ? { focusedCatId: this._visCatEls[this._sidebarIdx]?.dataset.catId } : {}),
            gridRow: this._gridRow,
            gridCol: this._gridCol,
            searchQ: this._searchQ,
            region: this._region,
            scrollTop: this._els.contentGrid ? this._els.contentGrid.scrollTop : 0,
            catScrollTop: this._els.categoryList ? this._els.categoryList.scrollTop : 0,
        };
    }

    _applyRestoredState() {
        const s = this._restoreState;
        if (!s) return;
        this._restoreState = null;

        const requested = String(s.activeCatId ?? ALL_CATEGORIES_ID);
        const category = this._browse ? initialCategory({
            restore: requested, eligible: this._catEls.map(el => el.dataset.catId),
        }) : requested;
        this._selectCategory(category, false);
        this._searchQ = s.searchQ || '';
        this._els.search.value = this._searchQ;
        this._filterItems(s.scrollTop);

        const focusedCategory = this._visCatEls.findIndex(el => el.dataset.catId === s.focusedCatId);
        this._sidebarIdx = focusedCategory >= 0 ? focusedCategory : s.sidebarIdx ?? 0;
        this._els.categoryList.scrollTop = s.catScrollTop || 0;
        this._gridRow = s.gridRow || 0;
        this._gridCol = s.gridCol || 0;
        // After a cold launch the provider may have inserted titles before this card.
        const restored = this._vlist?.getItemAtGrid(this._gridRow, this._gridCol);
        if (s.focusedId != null && String(restored?.stream_id) !== s.focusedId) {
            const index = this._viewItems.findIndex(item => String(item.stream_id) === s.focusedId);
            if (index >= 0) {
                this._gridRow = Math.floor(index / this._metrics.gridColumns);
                this._gridCol = index % this._metrics.gridColumns;
            }
        }
        this._setFocus(s.region ?? 2, this._sidebarIdx);
    }

    /* ═══════════════ DOM CACHE ═══════════════ */

    _cacheDom() {
        const q = s => this._container.querySelector(s);
        this._els = {
            time: q('#topbar-time'),
            itemCount: q('#item-count'),
            selection: q('#grid-selection'),
            btnBack: q('#btn-back'),
            search: q('#grid-search'),
            categoryList: q('#category-list'),
            contentGrid: q('#content-grid'),
            gridEmpty: q('#grid-empty'),
            gridLoading: q('#grid-loading'),
        };
    }

    /* ═══════════════ LAZY IMAGE OBSERVER ═══════════════ */

    _disposeImages(row) {
        for (const img of row.querySelectorAll?.('.mcard__poster-img') ?? []) {
            this._imgObs?.unobserve(img);
            ImageCache.cancel(img);
        }
    }

    _setupImgObserver() {
        this._imgObs = new IntersectionObserver((entries) => {
            if (!this._imgObs || !this._accountCurrent()) return;
            for (let i = 0, n = entries.length; i < n; i++) {
                const e = entries[i];
                if (e.isIntersecting) {
                    const img = e.target;
                    const src = img.dataset.src;
                    if (src) {
                        ImageCache.load(src, img);
                        img.removeAttribute('data-src');
                    }
                    this._imgObs.unobserve(img);
                }
            }
        }, {
            root: this._els.contentGrid,
            rootMargin: '300px 0px',
        });
    }

    /* ═══════════════ EVENTS ═══════════════ */

    _bindEvents() {
        document.addEventListener('keydown', this._keyHandler);
        this._els.btnBack.addEventListener('click', () => this._goBack());

        // Search input
        if (this._els.search) {
            // webOS can deliver input without a preceding DOM focus event.
            const startEditing = () => {
                this._inputActive = true;
                if (this._region !== 1) this._setFocus(1);
            };
            this._els.search.addEventListener('focus', startEditing);
            this._els.search.addEventListener('input', () => {
                startEditing();
                this._searchQ = this._els.search.value;
                this._debouncedFilter();
            });
            this._els.search.addEventListener('blur', () => {
                this._inputActive = false;
                if (this._searchTid !== null) this._filterItems();
            });
        }

        // Event delegation for category clicks (avoids 100+ individual listeners)
        this._els.categoryList.addEventListener('click', (e) => {
            const btn = e.target.closest('.cat-item');
            if (!btn) return;
            const idx = this._visCatEls.indexOf(btn);
            if (idx < 0) return;
            this._setFocus(2, idx);
            if (e.target.closest('.cat-item__lock')) this._categorySidebar.focusLock();
            return this._enter();
        });
    }

    /* ═══════════════ DATA ═══════════════ */

    onBackground() {
        if (!this._family || !this._els.contentGrid) return;
        this._familyLoad = null;
        this._restoreState ??= this.getState();
        this._activeCatId = null;
        this._vlist?.destroy();
        this._vlist = null;
        this._viewItems = this._catItems = [];
        this._catEls = this._visCatEls = [];
        this._els.categoryList.textContent = '';
        this._els.selection.textContent = '';
    }

    _updateFamilyLock({ id, row, label, locked }) {
        this._catNameLC[this._catEls.indexOf(row)] = label.toLowerCase();
        if (locked && this._activeCatId === id) {
            this._activeCatId = ALL_CATEGORIES_ID;
            this._catItems = this._allItems;
            row.classList.remove('cat-item--active');
            this._catEls[0].classList.add('cat-item--active');
        }
        this._filterItems(this._els.contentGrid.scrollTop, true);
    }

    onForeground() {
        if (!this._family || !this._els.contentGrid) return;
        this.onBackground();
        return this._loadData();
    }

    async _loadData(unavailable) {
        const access = this._family;
        // Verify once for this visit, including before the first lock is added.
        const fresh = Boolean(access);
        const request = this._familyLoad = {};
        const current = () => !this._isDestroyed && this._accountCurrent() && (!fresh ||
            this._familyLoad === request && !globalThis.document?.hidden);
        try {
            const verified = fresh ? await familyCatalogue(access, 'movie', current, { fresh: true }) : null;
            if (fresh && !verified) return;
            const [categories, items] = verified ? [verified.groups, [...verified.entries.values()].map(entry => entry.item)]
                : await Promise.all([VodService.getCategories(), VodService.getStreams()]);
            if (!current()) return;

            const values = this._browse?.values ?? {};
            const catalogue = this._browse
                ? projectCatalogue(categories, items, 'movies', values, document.documentElement?.lang || undefined)
                : { categories, items };
            if (!catalogue.items.length && unavailable) return unavailable();
            this._categories = catalogue.categories;
            this._allItems = catalogue.items;
            this._buildIndex();

            this._catItems = this._allItems;
            this._viewItems = this._allItems;
            if (fresh) this._activeCatId = null;
            this._renderCategories();
            if (this._restoreState) this._applyRestoredState();
            else {
                const category = initialCategory({
                    preference: values['browse.startCategory.movies'], last: values['browse.lastCategory.movies'],
                    eligible: this._catEls.map(el => el.dataset.catId),
                });
                this._selectCategory(category, false);
                this._filterItems();
                if (!this._inputActive) this._setFocus(2, this._catEls.findIndex(el => el.dataset.catId === this._activeCatId));
            }
            this._showLoading(false);
        } catch (err) {
            if (!current()) return;
            if (unavailable) return unavailable();
            console.error('[Movies] Load failed');
            this._showLoading(false);
            this._els.gridEmpty.style.display = 'flex';
            this._els.gridEmpty.querySelector('span').textContent = t('failedMovies');
        }
    }

    /** Pre-build category Map + name cache — O(1) category switch, zero-alloc search */
    _buildIndex() {
        this._byCat.clear();
        this._nameLC.clear();

        for (let i = 0, n = this._allItems.length; i < n; i++) {
            const item = this._allItems[i];
            const cid = String(item.category_id);
            let arr = this._byCat.get(cid);
            if (!arr) { arr = []; this._byCat.set(cid, arr); }
            arr.push(item);
            this._nameLC.set(item, (item.name || '').toLowerCase());
        }
    }

    /* ═══════════════ RENDER CATEGORIES ═══════════════ */

    _renderCategories() {
        const list = this._els.categoryList;
        list.textContent = '';   // NOT innerHTML
        this._catEls = [];
        this._catNameLC = [];

        // "All" category
        this._addCat(ALL_CATEGORIES_ID, t('allMovies'), this._allItems.length);

        // Per-category counts from pre-built index
        for (let i = 0, n = this._categories.length; i < n; i++) {
            const c = this._categories[i];
            const arr = this._byCat.get(String(c.category_id));
            this._addCat(c.category_id, c.category_name || t('unknown'), arr ? arr.length : 0);
        }

        if (this._catEls.length) this._catEls[0].className = 'cat-item cat-item--active';
        this._visCatEls = this._catEls.slice();
    }

    _addCat(id, name, count) {
        const { row, label } = this._categorySidebar.createRow(id, name, count);
        row.dataset.catId = String(id);
        this._els.categoryList.appendChild(row);
        this._catEls.push(row);
        this._catNameLC.push(label.toLowerCase());
    }

    /* ═══════════════ RENDER GRID — VirtualList ═══════════════ */

    _renderGrid(scrollTop = 0) {
        if (this._vlist) { this._vlist.destroy(); this._vlist = null; }

        const items = this._viewItems;
        if (!items.length) {
            this._els.gridEmpty.style.display = 'flex';
            this._updateCount();
            return;
        }
        this._els.gridEmpty.style.display = 'none';
        this._updateCount();

        if (this._scopedLayout) applyPosterGridMetrics(this._els.contentGrid, this._metrics);
        this._vlist = new VirtualList({
            container: this._els.contentGrid,
            itemHeight: this._metrics.gridRow,
            columns: this._metrics.gridColumns,
            scrollTop,
            items: items,
            disposeRow: row => this._disposeImages(row),
            buffer: GRID_BUFFER,
            renderItem: (item, index) => this._createCard(item, index),
        });
    }

    _createCard(item, index) {
        const access = this._family;
        const locked = access?.isLocked(familyTarget(access, 'movie', item));
        const safe = locked ? { stream_id: item.stream_id, name: familyText('protectedItem') } : item;
        const card = MediaCard.create(safe, 'movie', this._browse?.values['browse.artwork'], locked);
        const el = card.el;

        // Observe image for lazy loading via ImageCache
        const img = el.querySelector('.mcard__poster-img');
        if (img && this._imgObs) {
            this._imgObs.observe(img);
        }

        el.addEventListener('click', () => {
            this._gridRow = Math.floor(index / this._metrics.gridColumns);
            this._gridCol = index % this._metrics.gridColumns;
            this._setFocus(3);
            this._showDetail(item);
        });

        return el;
    }

    /* ═══════════════ CATEGORY SELECTION — O(1) via Map ═══════════════ */

    _selectCategory(catId, render = true) {
        if (this._categorySidebar.locked(catId)) {
            if (!render) catId = ALL_CATEGORIES_ID;
            else return this._categorySidebar.admit(catId, () => this._applyCategory(catId, true));
        }
        this._applyCategory(catId, render);
    }

    _applyCategory(catId, render) {
        if (render) this._browse?.remember(catId);
        if (this._activeCatId === catId) return;
        this._activeCatId = catId;

        // Direct className — no classList.toggle
        const active = String(catId);
        for (let i = 0, n = this._catEls.length; i < n; i++) {
            this._catEls[i].className =
                this._catEls[i].dataset.catId === active ? 'cat-item cat-item--active' : 'cat-item';
        }
        if (render && this._region === 2 && this._visCatEls[this._sidebarIdx]) {
            this._visCatEls[this._sidebarIdx].className += ' focused';
        }

        // O(1) lookup from pre-built Map
        if (catId === ALL_CATEGORIES_ID) {
            this._catItems = this._allItems;
        } else {
            this._catItems = this._byCat.get(catId) || [];
        }

        if (render) {
            this._searchQ = '';
            this._els.search.value = '';
            this._filterItems();
        }
    }

    /* ═══════════════ SEARCH ═══════════════ */

    _debouncedFilter() {
        clearTimeout(this._searchTid);
        this._searchTid = setTimeout(() => this._filterItems(), SEARCH_DELAY);
    }

    _filterItems(scrollTop = 0, lockChanged = false) {
        clearTimeout(this._searchTid);
        this._searchTid = null;
        const q = this._searchQ.trim().toLowerCase();
        if (!q) {
            this._viewItems = this._catItems;
        } else {
            const access = this._family;
            const masked = access?.captureMask();
            const out = [];
            for (const item of this._catItems) {
                if (masked?.(familyTarget(access, 'movie', item))) continue;
                if (this._nameLC.get(item).includes(q)) out.push(item);
            }
            this._viewItems = out;
        }
        if (lockChanged && this._vlist && this._viewItems.length) {
            this._categorySidebar.updateCards(this._vlist, this._viewItems);
            this._updateCount();
            return;
        }
        this._gridRow = 0;
        this._gridCol = 0;
        this._renderGrid(scrollTop);
    }

    /* ═══════════════ DETAIL NAVIGATION ═══════════════ */

    _showDetail(item) {
        this._container.dispatchEvent(
            new CustomEvent(EVENTS.SHOW_DETAILS, {
                detail: { item, type: 'movie' },
                bubbles: true,
            })
        );
    }

    /* ═══════════════ KEY HANDLER ═══════════════ */

    _onKey(e) {
        const action = mapRemoteEvent(e);
        if (!action) return;

        // Keyboard open
        if (this._inputActive) {
            if (action === RemoteActions.BACK) {
                e.preventDefault();
                this._closeInput();
                return;
            }
            if (action === RemoteActions.DOWN) {
                e.preventDefault();
                this._closeInput();
                this._setFocus(2, this._sidebarIdx);
                return;
            }
            return; // let typing pass
        }

        e.preventDefault();
        e.stopPropagation();

        // The wheel moves the viewport without moving the remote selection.
        if (this._region === 3 && this._vlist && action !== RemoteActions.BACK && action !== RemoteActions.OTHER) {
            const row = this._vlist.nearestVisibleRow(this._gridRow);
            if (row !== this._gridRow || this._prev !== this._vlist.getCellElement(row, this._gridCol)) {
                this._gridRow = row;
                this._setFocus(3);
                if (action !== RemoteActions.OK) return;
            }
        }

        switch (action) {
            case RemoteActions.BACK:
                this._goBack();
                break;
            case RemoteActions.OK: this._enter(); break;
            case RemoteActions.UP: this._up(); break;
            case RemoteActions.DOWN: this._down(); break;
            case RemoteActions.LEFT: this._rtl ? this._right() : this._left(); break;
            case RemoteActions.RIGHT: this._rtl ? this._left() : this._right(); break;
        }
    }

    _closeInput() {
        this._inputActive = false;
        if (this._els.search) this._els.search.blur();
        // A missing blur must not let a late filter replace the next selection.
        if (this._searchTid !== null) this._filterItems();
    }

    /* ═══════════════ NAVIGATION ═══════════════ */

    _up() {
        if (this._region === 2) {
            if (this._sidebarIdx > 0) this._setFocus(2, this._sidebarIdx - 1);
            else if (this._els.search) this._setFocus(1, 0);
            else this._setFocus(0, 0);
        } else if (this._region === 3) {
            if (this._gridRow > 0) {
                this._gridRow--;
                this._setFocus(3);
            } else {
                this._setFocus(0, 0);
            }
        }
    }

    _down() {
        if (this._region === 0) this._setFocus(2, this._sidebarIdx);
        else if (this._region === 1) {
            if (this._els.search) this._els.search.blur();
            this._setFocus(2, 0);
        } else if (this._region === 2) {
            if (this._sidebarIdx < this._visCatEls.length - 1) this._setFocus(2, this._sidebarIdx + 1);
        } else if (this._region === 3) {
            const totalRows = this._vlist ? this._vlist.getRowCount() : 0;
            if (this._gridRow + 1 < totalRows) {
                this._gridRow++;
                const cols = this._vlist.getColumnsInRow(this._gridRow);
                this._gridCol = Math.min(this._gridCol, cols - 1);
                this._setFocus(3);
            }
        }
    }

    _right() {
        if (this._categorySidebar.clearLockFocus()) return;
        if (this._region === 0 || this._region === 1 || this._region === 2) {
            if (this._vlist) {
                this._gridRow = this._vlist.nearestVisibleRow(this._gridRow);
                this._setFocus(3);
            }
        } else if (this._region === 3) {
            const cols = this._vlist ? this._vlist.getColumnsInRow(this._gridRow) : 0;
            if (this._gridCol + 1 < cols) { this._gridCol++; this._setFocus(3); }
        }
    }

    _left() {
        if (this._region === 2) return this._categorySidebar.focusLock();
        if (this._region === 3) {
            if (this._gridCol > 0) { this._gridCol--; this._setFocus(3); }
            else this._setFocus(2, this._sidebarIdx);
        }
    }

    _enter() {
        if (this._region === 0) this._goBack();
        else if (this._region === 1) {
            if (this._els.search) { this._els.search.focus(); this._inputActive = true; }
        } else if (this._region === 2) {
            const el = this._visCatEls[this._sidebarIdx];
            if (el && this._categorySidebar.lockFocus) return this._categorySidebar.toggle(el.dataset.catId);
            if (el) return this._selectCategory(el.dataset.catId);
        } else if (this._region === 3) {
            const idx = this._gridRow * this._metrics.gridColumns + this._gridCol;
            const item = this._viewItems[idx];
            if (item) this._showDetail(item);
        }
    }

    /* ═══════════════ FOCUS — max 2 DOM writes ═══════════════ */

    _setFocus(region, index) {
        this._categorySidebar.clearLockFocus();
        if (region === 2 && !this._visCatEls.length) region = 1;
        if (region === 3 && !this._vlist) region = 1;
        this._region = region;
        let target = null;

        switch (region) {
            case 0:
                target = this._els.btnBack;
                break;
            case 1:
                target = this._els.search ? this._els.search.parentElement : null;
                break;
            case 2:
                this._sidebarIdx = Math.max(0, Math.min(index || 0, this._visCatEls.length - 1));
                target = this._visCatEls[this._sidebarIdx];
                break;
            case 3: {
                if (this._vlist) {
                    this._gridRow = Math.max(0, Math.min(this._gridRow, this._vlist.getRowCount() - 1));
                    this._gridCol = Math.max(0, Math.min(this._gridCol, this._vlist.getColumnsInRow(this._gridRow) - 1));
                    this._vlist.ensureRowVisible(this._gridRow);
                    target = this._vlist.getCellElement(this._gridRow, this._gridCol);
                }
                break;
            }
        }

        // Measure the grid before collapsing the previous card's title.
        this._prev?.classList.remove('focused');
        const selected = region === 3 ? this._vlist.getItemAtGrid(this._gridRow, this._gridCol) : null;
        this._els.selection.textContent = target?.dataset?.familyProtected ? familyText('protectedItem')
            : selected?.name || (region === 3 ? t('untitled') : '');
        if (target) {
            target.className += ' focused';
            if (region === 2) this._scrollCat(target);
            this._prev = target;
        }
    }

    _scrollCat(el) {
        const box = this._els.categoryList;
        if (!box) return;
        const bt = box.getBoundingClientRect();
        const et = el.getBoundingClientRect();
        if (et.top < bt.top + 4) box.scrollTop -= (bt.top - et.top + 12);
        else if (et.bottom > bt.bottom - 4) box.scrollTop += (et.bottom - bt.bottom + 12);
    }

    /* ═══════════════ HELPERS ═══════════════ */

    _updateCount() {
        const n = this._viewItems.length;
        this._els.itemCount.textContent = countLabel('movie', n);
    }

    _showLoading(show) {
        this._els.gridLoading.style.display = show ? 'flex' : 'none';
    }

    _startClock() {
        this._updateClock();
        this._clockTimer = setInterval(() => this._updateClock(), 60000);
    }
    _updateClock() {
        this._els.time.textContent = formatters().clock(new Date());
    }

    _goBack() { window.history.back(); }
}

function _escapeHtml(str) {
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function _escapeAttr(str) {
    return str.replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export default MoviesPage;
