import WebOSBackHandler from '../../utils/WebOSBackHandler.js';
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
import MediaCard from '../../components/MediaCard/MediaCard.js';
import VirtualList from '../../components/VirtualList/VirtualList.js';
import { catalogueMetrics, catalogueShortcuts, detailsItem, eligibleCatalogueItems, SHORTCUTS, SORTS } from './CatalogueData.js';
import CatalogueView, { nextSort, REGION } from './CatalogueView.js';
import CatalogueStrip from './CatalogueStrip.js';
import { libraryText } from '../settings/LibraryText.js';
import { viewingPrivacy } from '../../services/ViewingPrivacy.js';
import FavouritesService from '../../services/FavouritesService.js';
import WatchHistoryService from '../../services/WatchHistoryService.js';
import { EVENTS } from '../../config/AppConstants.js';
import ImageCache from '../../utils/ImageCache.js';

const { BACK, SEARCH, CATEGORY, GRID, CATEGORY_SEARCH, SORT, NAV, FEATURE, STRIP, DRAWER_CLOSE } = REGION;
const SHORTCUT_LABELS = new Map([
    [SHORTCUTS.favourites, 'favorites'],
    [SHORTCUTS.watched, 'watched'],
    [SHORTCUTS.recent, 'recentlyAdded'],
]);
const GRID_BUFFER = 2;
const ALL_CATEGORIES_ID = '__all__';
const SEARCH_DELAY = 200;

export default class CataloguePage {
    constructor(adapter, metrics, browse, family, appStyle) {
        this._adapter = adapter;
        this._appStyle = appStyle;
        this._family = family?.access;
        this._categorySidebar = new CategorySidebar(adapter.type, family,
            () => this._region === 2 && !this._isDestroyed && this._accountCurrent() && this._visCatEls[this._sidebarIdx],
            change => this._updateFamilyLock(change));
        this._browse = browse;
        const sort = browse?.values['browse.sort.' + adapter.page];
        this._sort = SORTS.includes(sort) ? sort : 'provider';
        this._categoryQ = '';
        this._metrics = catalogueMetrics(metrics ?? layoutMetrics(), appStyle);
        this._scopedLayout = Boolean(metrics || appStyle);
        this._accountCurrent = captureAccountGuard();
        this._container = null;
        this._keyHandler = this._onKey.bind(this);
        this._clockTimer = null;
        this._els = {};

        // Focus
        this._region = CATEGORY;
        this._sidebarIdx = 0;
        this._gridRow = 0;
        this._gridCol = 0;
        this._prev = null;
        this._inputActive = null;
        this._focusVersion = 0;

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
        this._titleEditVersion = 0;
        this._categoryEditVersion = 0;
    }

    /* ═══════════════ LIFECYCLE ═══════════════ */

    async mount(container, restoreState, unavailable) {
        this._container = container;
        this._restoreState = restoreState || null;
        await TemplateEngine.load(this._adapter.template, container, () => this._container === container && this._accountCurrent());
        if (this._container !== container || this._isDestroyed || !this._accountCurrent()) return;
        this._container.tabIndex = -1;
        this._container.style.outline = 'none';

        this._cacheDom();
        this._rtl = isRtl() || (this._scopedLayout && getComputedStyle(this._els.contentGrid).direction === 'rtl');
        if (this._appStyle) this._view = new CatalogueView(this, container, this._appStyle);
        this._bindEvents();
        this._startClock();
        this._setupImgObserver();

        this._showLoading(true);
        this._setFocus(this._view?.cinematic ? NAV : BACK);
        this._loadData(unavailable);
    }

    destroy() {
        this._isDestroyed = true;
        this._unwatchBack?.();
        this._view?.destroy();
        this._view = null;
        this._prev = null;
        this._categorySidebar.clearLockFocus();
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
            ...(focused ? { focusedId: String(this._adapter.id(focused)) } : {}),
            ...(this._view ? { sort: this._sort, categoryQ: this._categoryQ, controlIndex: this._controlIndex } : {}),
            activeCatId: this._activeCatId,
            sidebarIdx: this._sidebarIdx,
            ...(this._browse || this._view ? { focusedCatId: this._visCatEls[this._sidebarIdx]?.dataset.catId } : {}),
            gridRow: this._gridRow,
            gridCol: this._gridCol,
            searchQ: this._searchQ,
            region: this._region,
            scrollTop: this._els.contentGrid ? this._els.contentGrid.scrollTop : 0,
            catScrollTop: this._els.categoryList ? this._els.categoryList.scrollTop : 0,
            ...(this._view?.horizontal ? { catScrollLeft: this._els.categoryList.scrollLeft } : {}),
        };
    }

    _applyRestoredState(restoreFocus = true, { keepTitleQuery = false, keepCategoryQuery = false } = {}) {
        const s = this._restoreState;
        if (!s) return;
        this._restoreState = null;

        const requested = String(s.activeCatId ?? ALL_CATEGORIES_ID);
        const category = this._browse || this._view ? initialCategory({
            restore: requested, eligible: this._catEls.map(el => el.dataset.catId),
        }) : requested;
        this._selectCategory(category, false);
        if (this._view) {
            if (SORTS.includes(s.sort) && s.sort !== this._sort) {
                this._sort = s.sort;
                this._applySort();
            }
            if (!keepCategoryQuery) {
                this._view.categoryInput.value = this._categoryQ = this._view.drawer ? '' : s.categoryQ || '';
            }
            this._filterCategories();
        }
        if (!keepTitleQuery) this._els.search.value = this._searchQ = s.searchQ || '';
        this._filterItems(keepTitleQuery ? 0 : s.scrollTop, { restoring: true });

        const focusedCategory = this._visCatEls.findIndex(el => el.dataset.catId === s.focusedCatId);
        if (!keepCategoryQuery) {
            this._sidebarIdx = s.sidebarIdx ?? 0;
            this._els.categoryList.scrollTop = s.catScrollTop || 0;
            if (this._view?.horizontal) this._els.categoryList.scrollLeft = s.catScrollLeft || 0;
        }
        if (focusedCategory >= 0) this._sidebarIdx = focusedCategory;
        if (!keepTitleQuery) {
            this._gridRow = s.gridRow || 0;
            this._gridCol = s.gridCol || 0;
        }
        // After a cold launch the provider may have inserted titles before this card.
        const restored = this._vlist?.getItemAtGrid(this._gridRow, this._gridCol);
        if (s.focusedId != null && String(this._adapter.id(restored)) !== s.focusedId) {
            const index = this._viewItems.findIndex(item => String(this._adapter.id(item)) === s.focusedId);
            if (index >= 0) {
                this._setGridIndex(index);
            }
        }
        if (this._view?.cinematic && this._vlist) {
            this._gridRow = 0;
            this._gridCol = Math.max(0, Math.min(this._gridCol, this._viewItems.length - 1));
        }
        const region = s.region ?? CATEGORY;
        this._updateFeature();
        if (restoreFocus) this._setFocus(region, region === CATEGORY ? this._sidebarIdx : s.controlIndex);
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

        this._bindSearch(this._els.search, SEARCH, value => {
            this._titleEditVersion++;
            this._searchQ = value;
            this._debouncedFilter();
        });
        this._bindSearch(this._view?.categoryInput, CATEGORY_SEARCH, value => {
            this._categoryEditVersion++;
            this._categoryQ = value;
            this._filterCategories();
        });

        // Event delegation for category clicks (avoids 100+ individual listeners)
        this._els.categoryList.addEventListener('click', (e) => {
            const btn = e.target.closest('.cat-item');
            if (!btn) return;
            const idx = this._visCatEls.indexOf(btn);
            if (idx < 0) return;
            this._setFocus(CATEGORY, idx, Boolean(e.target.closest('.cat-item__lock')));
            return this._enter();
        });
    }

    _bindSearch(input, region, update) {
        if (!input) return;
        const start = () => {
            if (region === SEARCH && this._view?.drawerOpen) return false;
            this._watchEditor();
            this._inputActive = input;
            if (this._region !== region) this._setFocus(region);
            return true;
        };
        input.addEventListener('focus', start);
        input.addEventListener('input', () => {
            if (start()) update(input.value);
        });
        input.addEventListener('blur', () => {
            if (this._inputActive === input) this._inputActive = null;
            if (region === SEARCH && this._searchTid !== null) this._filterItems();
        });
    }

    /* ═══════════════ DATA ═══════════════ */

    onBackground() {
        this._closeDrawer();
        this._view?.clearFeature();
        if (!this._family || !this._els.contentGrid) return;
        this._familyLoad = null;
        this._closeInput();
        this._view?.clearFeature();
        this._categorySidebar.clearLockFocus();
        this._restoreState ??= this.getState();
        if (this._view) {
            this._providerItems = this._shortcuts = this._badges = null;
            this._categories = this._allItems = [];
            this._byCat.clear();
            this._nameLC.clear();
            this._catNameLC = [];
            this._view.setStripEnds(0, 0);
        }
        this._activeCatId = null;
        this._view?.syncChooser();
        this._prev = null;
        this._vlist?.destroy();
        this._vlist = null;
        this._viewItems = this._catItems = [];
        this._catEls = this._visCatEls = [];
        this._els.categoryList.textContent = '';
        this._els.selection.textContent = '';
        if (this._view) this._updateCount();
    }

    _updateFamilyLock({ id, row, label, locked }) {
        this._catNameLC[this._catEls.indexOf(row)] = label.toLowerCase();
        if (locked && this._activeCatId === id) {
            this._activeCatId = ALL_CATEGORIES_ID;
            this._catItems = this._allItems;
            row.classList.remove('cat-item--active');
            this._catEls[0].classList.add('cat-item--active');
        }
        if (this._view) {
            this._view.clearFeature();
            this._applySort();
            this._filterCategories();
        }
        this._filterItems(this._els.contentGrid.scrollTop, { lockChanged: true });
    }

    onForeground() {
        if (!this._els.contentGrid) return;
        if (!this._family) return this._updateFeature();
        this.onBackground();
        return this._loadData();
    }

    async _loadData(unavailable) {
        const access = this._family;
        // Verify once for this visit, including before the first lock is added.
        const fresh = Boolean(access);
        const request = this._familyLoad = {};
        const focusVersion = this._focusVersion;
        const titleEditVersion = this._titleEditVersion;
        const categoryEditVersion = this._categoryEditVersion;
        const current = () => !this._isDestroyed && this._accountCurrent() && (!fresh ||
            this._familyLoad === request && !globalThis.document?.hidden);
        try {
            const verified = fresh ? await familyCatalogue(access, this._adapter.type, current, { fresh: true }) : null;
            if (fresh && !verified) return;
            const [categories, items] = verified ? [verified.groups, [...verified.entries.values()].map(entry => entry.item)]
                : await this._adapter.load();
            if (!current()) return;

            const restoreFocus = !this._inputActive && this._focusVersion === focusVersion;
            const values = this._browse?.values ?? {};
            const styleValues = this._view ? { ...values, ['browse.sort.' + this._adapter.page]: 'provider' } : values;
            const eligible = this._view && !fresh ? eligibleCatalogueItems(categories, items, this._adapter.id) : items;
            const catalogue = this._browse || this._view
                ? projectCatalogue(categories, eligible, this._adapter.page, styleValues, document.documentElement?.lang || undefined)
                : { categories, items };
            if (!catalogue.items.length && unavailable) return unavailable();
            this._categories = catalogue.categories;
            this._providerItems = catalogue.items;
            this._allItems = catalogue.items;
            if (this._view) this._applySort();
            else this._buildIndex();

            this._catItems = this._allItems;
            this._viewItems = this._allItems;
            if (fresh) this._activeCatId = null;
            this._renderCategories();
            if (this._restoreState) {
                this._applyRestoredState(restoreFocus, {
                    keepTitleQuery: this._titleEditVersion !== titleEditVersion,
                    keepCategoryQuery: this._categoryEditVersion !== categoryEditVersion,
                });
            } else {
                const category = initialCategory({
                    preference: values['browse.startCategory.' + this._adapter.page], last: values['browse.lastCategory.' + this._adapter.page],
                    eligible: this._catEls.map(el => el.dataset.catId),
                });
                this._selectCategory(category, false);
                this._filterItems();
                this._filterCategories();
                if (restoreFocus) {
                    this._setFocus(CATEGORY, this._visCatEls.findIndex(el => el.dataset.catId === this._activeCatId));
                }
            }
            this._showLoading(false);
        } catch (err) {
            if (!current()) return;
            if (unavailable) return unavailable();
            console.error('[' + this._adapter.page + '] Load failed');
            this._showLoading(false);
            this._els.gridEmpty.style.display = 'flex';
            this._els.gridEmpty.querySelector('span').textContent = t(this._adapter.failed);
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
            this._nameLC.set(item, typeof item.name === 'string' ? item.name.toLowerCase() : '');
        }
    }

    /* ═══════════════ RENDER CATEGORIES ═══════════════ */

    _renderCategories() {
        const list = this._els.categoryList;
        list.textContent = '';   // NOT innerHTML
        this._catEls = [];
        this._catNameLC = [];

        // "All" category
        this._addCat(ALL_CATEGORIES_ID, t(this._adapter.all), this._allItems.length);

        if (this._view) {
            for (const [id, items] of this._shortcuts) {
                this._addCat(id, this._shortcutLabel(id), items.length);
            }
        }

        // Per-category counts from pre-built index
        for (let i = 0, n = this._categories.length; i < n; i++) {
            const c = this._categories[i];
            const arr = this._byCat.get(String(c.category_id));
            this._addCat(c.category_id, c.category_name || t('unknown'), arr ? arr.length : 0);
        }

        if (this._catEls.length) this._catEls[0].className = 'cat-item cat-item--active';
        this._visCatEls = this._catEls.slice();
    }

    _shortcutLabel(id) {
        return libraryText('library.' + SHORTCUT_LABELS.get(id), isRtl() ? 'ar' : 'en');
    }

    _refreshShortcuts() {
        const access = this._family;
        const mask = access?.captureMask();
        const { hideRecent } = viewingPrivacy();
        this._shortcuts = catalogueShortcuts(this._allItems, {
            type: this._adapter.type,
            id: this._adapter.id,
            favourites: FavouritesService.getAll(),
            history: hideRecent ? [] : WatchHistoryService.getRecent(),
            masked: item => mask?.(familyTarget(access, this._adapter.type, item)),
            hideRecent,
        });
        if (this._sort !== 'provider') {
            const order = new Map(this._allItems.map((item, index) => [item, index]));
            for (const items of this._shortcuts.values()) items.sort((a, b) => order.get(a) - order.get(b));
        }
        this._badges = new Map();
        if (this._adapter.type === 'series') {
            for (const id of [SHORTCUTS.watched, SHORTCUTS.recent]) {
                for (const item of this._shortcuts.get(id) || []) {
                    if (!this._badges.has(item)) this._badges.set(item, this._shortcutLabel(id));
                }
            }
        }
        for (const row of this._catEls) {
            if (!SHORTCUT_LABELS.has(row.dataset.catId)) continue;
            const items = this._shortcuts.get(row.dataset.catId);
            row.hidden = !items;
            if (items) this._categorySidebar.updateRow(row, this._shortcutLabel(row.dataset.catId), items.length, false);
        }
        if (this._shortcuts.has(this._activeCatId)) this._catItems = this._shortcuts.get(this._activeCatId);
        else if (SHORTCUT_LABELS.has(this._activeCatId)) this._applyCategory(ALL_CATEGORIES_ID, false);
    }

    _applySort() {
        this._allItems = this._providerItems;
        if (this._sort !== 'provider') {
            const access = this._family;
            const mask = access?.captureMask();
            const visible = [];
            const protectedItems = [];
            for (const item of this._providerItems) {
                const list = mask?.(familyTarget(access, this._adapter.type, item)) ? protectedItems : visible;
                list.push(item);
            }
            const { items } = projectCatalogue(this._categories, visible, this._adapter.page, {
                ['browse.sort.' + this._adapter.page]: this._sort,
            }, document.documentElement?.lang || undefined);
            this._allItems = [...items, ...protectedItems];
        }
        this._buildIndex();
        this._refreshShortcuts();
        this._catItems = this._itemsForCategory(this._activeCatId);
        this._view.updateSort();
    }

    _cycleSort() {
        if (!this._providerItems || !this._accountCurrent() || document.hidden) return;
        this._sort = nextSort(this._sort);
        this._applySort();
        this._filterItems();
    }

    _filterCategories() {
        if (!this._view) return;
        const anchor = this._visCatEls[this._sidebarIdx];
        const query = this._categoryQ.trim().toLowerCase();
        this._visCatEls = this._catEls.filter((row, i) => {
            const id = row.dataset.catId;
            row.hidden = (SHORTCUT_LABELS.has(id) && !this._shortcuts?.has(id)) ||
                !this._catNameLC[i].includes(query);
            return !row.hidden;
        });
        const found = this._visCatEls.indexOf(anchor);
        this._sidebarIdx = found < 0 ? 0 : found;
        this._view.syncChooser();
        this._view.syncPosition();
        if (this._view.noCategories) this._view.noCategories.hidden = this._visCatEls.length > 0;
        if (this._region === CATEGORY) this._setFocus(CATEGORY, this._sidebarIdx);
    }

    _itemsForCategory(id) {
        return id === ALL_CATEGORIES_ID ? this._allItems : this._shortcuts?.get(id) ?? this._byCat.get(id) ?? [];
    }

    _setGridIndex(index) {
        const columns = this._metrics.gridColumns;
        this._gridRow = this._view?.cinematic ? 0 : Math.floor(index / columns);
        this._gridCol = this._view?.cinematic ? index : index % columns;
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
        const List = this._view?.cinematic ? CatalogueStrip : VirtualList;
        this._vlist = new List({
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
        const locked = access?.isLocked(familyTarget(access, this._adapter.type, item));
        const safe = locked ? { [this._adapter.idKey]: this._adapter.id(item), name: familyText('protectedItem') } : item;
        const card = MediaCard.create(safe, this._adapter.type, this._browse?.values['browse.artwork'], locked);
        const el = card.el;

        // Observe image for lazy loading via ImageCache
        const img = el.querySelector('.mcard__poster-img');
        if (img && this._imgObs) {
            this._imgObs.observe(img);
        }

        const badge = !locked && this._badges?.get(item);
        if (badge) {
            const label = document.createElement('span');
            label.className = 'catalogue-badge';
            label.textContent = badge;
            el.appendChild(label);
        }

        el.addEventListener('click', () => {
            if (this._view && this._viewItems[index] !== item) return;
            this._setGridIndex(index);
            this._setFocus(GRID);
            this._showDetail(item);
        });

        return el;
    }

    /* ═══════════════ CATEGORY SELECTION — O(1) via Map ═══════════════ */

    _watchEditor() {
        // The router pushes the catalogue history entry after mount. Bind on interaction.
        if (!this._unwatchBack && globalThis.history?.state) {
            this._unwatchBack = WebOSBackHandler.watchPage(() => this._dismissEditor());
        }
    }

    _openDrawer() {
        const view = this._view;
        if (!view?.drawer?.hidden || !this._catEls.length || !this._accountCurrent() || document.hidden) return;
        this._closeInput();
        this._watchEditor();
        const active = this._visCatEls.findIndex(el => el.dataset.catId === this._activeCatId);
        view.openDrawer(() => this._setFocus(CATEGORY, Math.max(0, active)));
    }

    _closeDrawer() {
        const view = this._view;
        if (!view?.drawerOpen) return false;
        this._closeInput();
        view.closeDrawer();
        view.categoryInput.value = this._categoryQ = '';
        this._setFocus(this._vlist ? GRID : CATEGORY_SEARCH);
        this._filterCategories();
        this._prev?.focus({ preventScroll: true });
        return true;
    }

    _dismissEditor() {
        if (!this._inputActive) return this._closeDrawer();
        this._closeInput();
        this._view?.syncDrawerFocus();
        return true;
    }

    _selectCategory(catId, render = true) {
        if (this._categorySidebar.locked(catId)) {
            if (!render) catId = ALL_CATEGORIES_ID;
            else return this._categorySidebar.admit(catId, () => this._applyCategory(catId, true));
        }
        this._applyCategory(catId, render);
    }

    _applyCategory(catId, render) {
        if (render) this._browse?.remember(catId);
        if (this._activeCatId === catId) {
            if (render) this._closeDrawer();
            return;
        }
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

        this._catItems = this._itemsForCategory(catId);

        if (render) {
            this._searchQ = '';
            this._els.search.value = '';
            this._filterItems();
            this._closeDrawer();
        }
    }

    /* ═══════════════ SEARCH ═══════════════ */

    _debouncedFilter() {
        clearTimeout(this._searchTid);
        this._searchTid = setTimeout(() => this._filterItems(), SEARCH_DELAY);
    }

    _filterItems(scrollTop = 0, { lockChanged = false, restoring = false } = {}) {
        clearTimeout(this._searchTid);
        this._searchTid = null;
        const previous = this._view ? this._vlist?.getItemAtGrid(this._gridRow, this._gridCol) : null;
        const q = this._searchQ.trim().toLowerCase();
        if (!q) {
            this._viewItems = this._catItems;
        } else {
            const access = this._family;
            const masked = access?.captureMask();
            const out = [];
            for (const item of this._catItems) {
                if (masked?.(familyTarget(access, this._adapter.type, item))) continue;
                if (this._nameLC.get(item).includes(q)) out.push(item);
            }
            this._viewItems = out;
        }
        if (lockChanged && !this._view && this._vlist && this._viewItems.length) {
            this._categorySidebar.updateCards(this._vlist, this._viewItems);
            this._updateCount();
            return;
        }
        const index = previous ? this._viewItems.indexOf(previous) : -1;
        this._setGridIndex(Math.max(0, index));
        this._renderGrid(scrollTop);
        if (this._view && !restoring) {
            if (this._region === GRID || this._region === FEATURE || this._region === STRIP) {
                this._setFocus(this._vlist ? this._region : SEARCH, this._controlIndex);
            }
            this._updateFeature();
        }
    }

    _heroAllowed(item) {
        const access = this._family;
        return !this._isDestroyed && this._accountCurrent() && !document.hidden &&
            this._vlist?.getItemAtGrid(this._gridRow, this._gridCol) === item &&
            (!access || !access.isLocked(familyTarget(access, this._adapter.type, item)));
    }

    _updateFeature() {
        if (!this._view?.cinematic) return;
        this._vlist?.ensureColumnVisible(this._gridCol);
        const item = this._vlist?.getItemAtGrid(0, this._gridCol);
        if (item && this._heroAllowed(item)) {
            this._view.showFeature(item, this._browse?.values['browse.artwork'], () => this._heroAllowed(item));
        } else this._view.clearFeature();
        this._view.setStripEnds(this._gridCol, this._viewItems.length);
        if (this._region === FEATURE && this._view.feature.root.hidden) this._setFocus(SEARCH);
    }

    _stepStrip(direction) {
        const length = this._viewItems.length;
        if (!length) return;
        this._gridCol = Math.max(0, Math.min(this._gridCol + direction, length - 1));
        this._setFocus(GRID);
        this._prev?.focus({ preventScroll: true });
    }

    /* ═══════════════ DETAIL NAVIGATION ═══════════════ */

    _showDetail(item) {
        if (!this._container || this._isDestroyed || !this._accountCurrent() ||
            (this._view && globalThis.document?.hidden)) return;
        const access = this._family;
        const locked = access?.isLocked(familyTarget(access, this._adapter.type, item));
        this._container.dispatchEvent(
            new CustomEvent(EVENTS.SHOW_DETAILS, {
                detail: { item: this._appStyle ? detailsItem(item, this._adapter, locked) : item, type: this._adapter.type },
                bubbles: true,
            })
        );
    }

    /* ═══════════════ KEY HANDLER ═══════════════ */

    _onKey(e) {
        if (this._view?.handleDrawerTab(e)) return;
        const action = mapRemoteEvent(e);
        if (!action) return;

        if (action === RemoteActions.BACK) {
            e.preventDefault();
            e.stopPropagation();
            if (e.repeat) return;
            if (e.key === 'Escape' && this._dismissEditor()) return;
            return WebOSBackHandler.requestBack(e);
        }
        if (this._view?.drawer && e.repeat && action === RemoteActions.OK) {
            e.preventDefault();
            return;
        }

        // Keyboard open
        if (this._inputActive) {
            if (action === RemoteActions.DOWN) {
                e.preventDefault();
                const category = this._region === CATEGORY_SEARCH || (this._view?.horizontal && !this._view.drawer);
                this._closeInput();
                if (!this._view || category) this._setFocus(CATEGORY, this._sidebarIdx);
                else this._setFocus(this._vlist ? GRID : SEARCH);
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

        if (this._view) {
            if (action !== RemoteActions.OTHER) this._view.reconcileDrawerRow();
            const horizontal = (Number(action === RemoteActions.RIGHT) - Number(action === RemoteActions.LEFT)) * (this._rtl ? -1 : 1);
            const vertical = Number(action === RemoteActions.DOWN) - Number(action === RemoteActions.UP);
            if (horizontal || vertical) return this._view.move(horizontal, vertical);
        }
        switch (action) {
            case RemoteActions.OK: this._enter(); break;
            case RemoteActions.UP: this._up(); break;
            case RemoteActions.DOWN: this._down(); break;
            case RemoteActions.LEFT: this._rtl ? this._right() : this._left(); break;
            case RemoteActions.RIGHT: this._rtl ? this._left() : this._right(); break;
        }
    }

    _closeInput() {
        const input = this._inputActive;
        this._inputActive = null;
        if (input) input.blur();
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
            this._els.search?.focus();
        } else if (this._region === 2) {
            const el = this._visCatEls[this._sidebarIdx];
            if (el && this._categorySidebar.lockFocus) return this._categorySidebar.toggle(el.dataset.catId);
            if (el) return this._selectCategory(el.dataset.catId);
        } else if (this._region === 3) {
            this._openSelection();
        } else if (this._region === CATEGORY_SEARCH) {
            if (this._view.drawer?.hidden) return this._openDrawer();
            this._view.categoryInput.focus();
        } else if (this._region === SORT) {
            this._cycleSort();
        } else if (this._region >= NAV) {
            const target = this._view.target(this._region, this._controlIndex);
            if (target) target.click();
            else this._setFocus(this._region, this._controlIndex);
        }
    }

    _openSelection() {
        const item = this._vlist?.getItemAtGrid(this._gridRow, this._gridCol);
        if (item) this._showDetail(item);
    }

    /* ═══════════════ FOCUS ═══════════════ */

    _setFocus(region, index, lock = false) {
        if (this._view?.drawerOpen && region !== CATEGORY && region !== CATEGORY_SEARCH && region !== DRAWER_CLOSE) return;
        this._focusVersion++;
        this._categorySidebar.clearLockFocus();
        if (region === STRIP && this._view?.stripButtons && !this._view.target(STRIP, index)) {
            const controls = this._view.controls();
            [region, index] = controls[controls.length - 1];
        }
        if (this._view && region === NAV && index == null) {
            index = this._view.nav?.findIndex(button => button.dataset.page === this._adapter.page);
        }
        if (this._view && (region === BACK && this._view.cinematic ||
            region === CATEGORY_SEARCH && !this._view.categorySearch ||
            region >= SORT && !this._view.target(region, index ?? 0))) {
            return this._setFocus(region === BACK ? NAV : SEARCH);
        }
        if (!this._view && region > GRID) region = SEARCH;
        if (region === CATEGORY && this._view?.drawer?.hidden) {
            region = CATEGORY_SEARCH;
            index = 0;
        }
        if (region === CATEGORY && !this._visCatEls.length) region = this._view ? CATEGORY_SEARCH : SEARCH;
        if (region === 3 && !this._vlist) region = 1;
        this._region = region;
        this._controlIndex = index ?? 0;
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
                if (lock) this._categorySidebar.focusLock();
                this._view?.syncPosition();
                break;
            case 3: {
                if (this._vlist) {
                    this._gridRow = Math.max(0, Math.min(this._gridRow, this._vlist.getRowCount() - 1));
                    this._gridCol = Math.max(0, Math.min(this._gridCol, this._vlist.getColumnsInRow(this._gridRow) - 1));
                    this._vlist.ensureRowVisible(this._gridRow);
                    this._vlist.ensureColumnVisible?.(this._gridCol);
                    target = this._vlist.getCellElement(this._gridRow, this._gridCol);
                }
                break;
            }
            default:
                target = this._view?.target(region, this._controlIndex);
        }

        // Measure the grid before collapsing the previous card's title.
        this._prev?.classList.remove('focused');
        const selected = region === 3 ? this._vlist.getItemAtGrid(this._gridRow, this._gridCol) : null;
        const masked = target?.dataset?.familyProtected || (selected && !target && this._family?.isLocked(
            familyTarget(this._family, this._adapter.type, selected)));
        this._els.selection.textContent = masked ? familyText('protectedItem')
            : selected?.name || (region === GRID ? t('untitled') : '');
        if (target) {
            target.classList.add('focused');
            if (region === 2) this._scrollCat(target);
            this._prev = target;
        }
        if (region === GRID) this._updateFeature();
        this._view?.syncDrawerFocus();
    }

    _scrollCat(el) {
        const box = this._els.categoryList;
        if (!box) return;
        const bt = box.getBoundingClientRect();
        const et = el.getBoundingClientRect();
        if (this._view?.horizontal && !this._view.drawer) {
            if (et.left < bt.left) box.scrollLeft += et.left - bt.left;
            else if (et.right > bt.right) box.scrollLeft += et.right - bt.right;
            return;
        }
        if (et.top < bt.top + 4) box.scrollTop -= (bt.top - et.top + 12);
        else if (et.bottom > bt.bottom - 4) box.scrollTop += (et.bottom - bt.bottom + 12);
    }

    /* ═══════════════ HELPERS ═══════════════ */

    _updateCount() {
        const n = this._viewItems.length;
        this._els.itemCount.textContent = countLabel(this._adapter.type, n);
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
