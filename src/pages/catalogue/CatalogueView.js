import { sectionHeader, featuredContent } from '../../components/BrowseLayout/StyleViews.js';
import { EVENTS } from '../../config/AppConstants.js';
import { documentLanguage, formatters, isRtl } from '../../i18n/formatters.js';
import { translate as t } from '../../i18n/translate.js';
import { libraryText } from '../settings/LibraryText.js';
import { featureProjection, SORTS } from './CatalogueData.js';

export const REGION = Object.freeze({
    BACK: 0, SEARCH: 1, CATEGORY: 2, GRID: 3,
    CATEGORY_SEARCH: 4, SORT: 5, NAV: 6, FEATURE: 7, STRIP: 8,
});

const { BACK, SEARCH, CATEGORY, GRID, CATEGORY_SEARCH, SORT, NAV, FEATURE, STRIP } = REGION;

function node(tag, className) {
    const element = document.createElement(tag);
    element.className = className;
    return element;
}

function button(className, label, action) {
    const element = node('button', className);
    element.type = 'button';
    element.textContent = label;
    element.addEventListener('click', action);
    return element;
}

export default class CatalogueView {
    constructor(page, container, style) {
        this.page = page;
        this.horizontal = style !== 'sidebar';
        this.cinematic = style === 'cinematic';
        const root = container.querySelector('.media-page');
        root.dataset.catalogueStyle = style;
        const title = container.querySelector('.media-topbar');
        const layout = container.querySelector('.media-layout');
        const rail = page._els.categoryList.parentElement;
        const titleSearch = page._els.search.parentElement;
        const titleControls = node('div', 'catalogue-tools');
        titleSearch.parentElement.insertBefore(titleControls, titleSearch);
        const sort = this.sort = button('catalogue-control catalogue-sort', '', () => {
            page._setFocus(SORT);
            page._cycleSort();
        });
        titleControls.append(titleSearch, sort);

        const categorySearch = this.categorySearch = node('div', 'media-search catalogue-category-search');
        this.categoryInput = node('input', 'catalogue-category-input');
        this.categoryInput.type = 'text';
        this.categoryInput.dir = 'auto';
        this.categoryInput.autocomplete = 'off';
        this.categoryInput.placeholder = t('searchCategories');
        this.categoryInput.setAttribute('aria-label', t('searchCategories'));
        categorySearch.append(this.categoryInput);
        rail.insertBefore(categorySearch, page._els.categoryList);
        rail.setAttribute('aria-label', t('categories'));

        if (this.horizontal) {
            page._els.selection.hidden = true;
            if (this.cinematic) {
                this.mountDrawer(root, rail, titleControls);
                const { root: nav, buttons } = sectionHeader(page._adapter.page, target => {
                    page._container?.dispatchEvent(new CustomEvent(EVENTS.HOME_NAVIGATE, { bubbles: true, detail: { target } }));
                });
                this.nav = buttons;
                buttons.forEach((element, index) => {
                    element.addEventListener('focus', () => page._setFocus(NAV, index));
                });
                title.insertBefore(nav, title.firstChild);
                page._els.btnBack.parentElement.hidden = true;
                this.feature = featuredContent();
                this.featureAction = button('catalogue-control catalogue-detail', isRtl() ? (
                    page._adapter.type === 'movie' ? 'تفاصيل الفيلم' : 'المواسم والحلقات'
                ) : (page._adapter.type === 'movie' ? 'Movie details' : 'Seasons and episodes'), () => {
                    page._setFocus(FEATURE);
                    page._openSelection();
                });
                this.feature.actions.append(this.featureAction);
                layout.insertBefore(this.feature.root, container.querySelector('.media-body'));
                const arrows = node('div', 'catalogue-strip-controls');
                this.stripButtons = [-1, 1].map((direction, index) => {
                    const glyph = (direction < 0) !== isRtl() ? '‹' : '›';
                    const arrow = button('catalogue-control catalogue-strip-arrow', glyph, () => {
                        page._stepStrip(direction);
                    });
                    arrow.setAttribute('aria-label', isRtl() ? ['العناوين السابقة', 'العناوين التالية'][index]
                        : ['Previous titles', 'Next titles'][index]);
                    arrows.append(arrow);
                    return arrow;
                });
                titleControls.append(arrows, page._els.itemCount);
            } else {
                title.insertBefore(titleControls, title.lastElementChild);
            }
        }
        this.updateSort();
    }

    mountDrawer(root, rail, tools) {
        const page = this.page;
        this.chooser = button('catalogue-control catalogue-chooser', t('categories'), () => page._openDrawer());
        this.chooser.setAttribute('aria-controls', 'sidebar');
        this.chooser.setAttribute('aria-expanded', 'false');
        this.chooser.setAttribute('aria-haspopup', 'dialog');
        tools.insertBefore(this.chooser, tools.firstChild);
        this.drawer = rail;
        this.shade = node('div', 'catalogue-shade');
        this.shade.addEventListener('click', () => page._closeDrawer());
        root.append(this.shade, rail);
        rail.setAttribute('role', 'dialog');
        rail.setAttribute('aria-modal', 'true');
        this.position = node('span', 'catalogue-position');
        this.position.dir = 'ltr';
        rail.querySelector('.livetv-sidebar__header')?.append(this.position);
        const icon = page._els.search.parentElement.querySelector('svg')?.cloneNode?.(true);
        if (icon) this.categorySearch.insertBefore(icon, this.categoryInput);
        this.noCategories = node('div', 'catalogue-no-match');
        this.noCategories.textContent = t('noCategories');
        this.noCategories.setAttribute('role', 'status');
        this.noCategories.hidden = true;
        const close = button('catalogue-control catalogue-dismiss', t('back'), () => page._closeDrawer());
        const footer = node('div', 'catalogue-drawer-footer');
        const hint = (key, label) => {
            const wrap = node('span', '');
            const badge = node('kbd', '');
            badge.textContent = key;
            const text = node('span', '');
            text.textContent = label;
            wrap.append(badge, text);
            return wrap;
        };
        footer.append(hint('OK', isRtl() ? 'اختيار' : 'Select'),
            hint(isRtl() ? '←' : '→', isRtl() ? 'بحث' : 'Search'), close);
        rail.append(this.noCategories, footer);
        this.shade.hidden = rail.hidden = true;
    }

    syncPosition() {
        if (!this.position || this.drawer.hidden) return;
        const count = this.page._visCatEls.length;
        const { number } = formatters();
        this.position.textContent = number(count ? this.page._sidebarIdx + 1 : 0) + ' / ' + number(count);
    }

    syncChooser() {
        if (!this.chooser) return;
        const page = this.page;
        const row = page._catEls.find(el => el.dataset.catId === page._activeCatId);
        // The displayed label already accounts for masked groups. Never copy a raw provider name.
        const button = row?.dataset.locked == null ? row : row.children[1];
        const label = button?.children[0]?.textContent || t('categories');
        this.chooser.textContent = label;
        this.chooser.setAttribute('aria-label', t('categories') + ' ' + label);
    }

    updateSort() {
        const language = documentLanguage();
        this.sort.textContent = libraryText('library.' + this.page._sort, language);
        this.sort.setAttribute('aria-label', (isRtl() ? 'الترتيب، ' : 'Sort, ') + this.sort.textContent);
    }

    setStripEnds(index, length) {
        if (!this.stripButtons) return;
        this.stripButtons.forEach((button, position) => {
            button.hidden = length <= this.page._metrics.gridColumns;
            button.setAttribute('aria-disabled', String(position ? index >= length - 1 : index === 0));
        });
    }

    clearFeature() {
        if (!this.featureItem) return;
        this.featureItem = null;
        this.feature.show(null);
    }

    showFeature(item, artwork, current) {
        if (!this.feature) return;
        if (this.featureItem === item) return;
        this.featureItem = item;
        this.feature.show(item ? { ...featureProjection(item, this.page._adapter.type, artwork), current } : null);
    }

    destroy() {
        this.clearFeature();
        this.feature?.destroy();
    }

    controls() {
        const controls = [[CATEGORY_SEARCH], [SEARCH], [SORT]];
        for (const [index, button] of (this.stripButtons || []).entries()) {
            if (!button.hidden) controls.push([STRIP, index]);
        }
        return controls;
    }

    target(region, index) {
        if (region === CATEGORY_SEARCH) return this.drawer?.hidden ? this.chooser : this.categorySearch;
        if (region === SORT) return this.sort;
        if (region === NAV) return this.nav?.[index];
        if (region === FEATURE) return this.feature?.root.hidden ? null : this.featureAction;
        if (region === STRIP) return !this.stripButtons?.[index]?.hidden ? this.stripButtons?.[index] : null;
        return null;
    }

    move(horizontal, vertical) {
        const page = this.page;
        const region = page._region;
        const index = page._controlIndex;
        const focus = (target, position) => page._setFocus(target, position);
        const categories = () => focus(CATEGORY, page._sidebarIdx);
        const grid = () => focus(page._vlist ? GRID : SEARCH);
        const nav = () => this.nav ? focus(NAV, this.navIndex ?? this.nav.findIndex(button => button.dataset.page === page._adapter.page)) : focus(BACK);
        const toolbar = region => focus(region, 0);

        if (this.drawer && !this.drawer.hidden) {
            if (region === CATEGORY_SEARCH) {
                if (vertical > 0 && page._visCatEls.length) categories();
            } else if (region === CATEGORY) {
                if (vertical < 0 && !page._sidebarIdx) focus(CATEGORY_SEARCH);
                else if (vertical) focus(CATEGORY, page._sidebarIdx + vertical);
                else if (horizontal < 0) page._categorySidebar.focusLock();
                else if (horizontal > 0 && !page._categorySidebar.clearLockFocus()) focus(CATEGORY_SEARCH);
            }
            return;
        }
        switch (region) {
            case BACK:
                if (vertical > 0 || horizontal > 0) toolbar(this.horizontal ? SEARCH : CATEGORY_SEARCH);
                break;
            case NAV:
                this.navIndex = index;
                if (horizontal && this.nav[index + horizontal]) focus(NAV, index + horizontal);
                if (vertical > 0) focus(this.feature?.root.hidden ? SEARCH : FEATURE);
                break;
            case FEATURE:
                if (vertical < 0) nav();
                if (vertical > 0) toolbar(this.chooser ? CATEGORY_SEARCH : SEARCH);
                break;
            case CATEGORY_SEARCH:
            case SEARCH:
            case SORT:
            case STRIP: {
                const controls = this.controls();
                const current = controls.findIndex(([key, position = 0]) => key === region && position === index);
                const next = controls[current + horizontal];
                if (horizontal && next) focus(...next);
                if (vertical < 0) {
                    if (this.cinematic && !this.feature.root.hidden) focus(FEATURE);
                    else nav();
                }
                if (vertical > 0) {
                    if (this.chooser) grid();
                    else if (this.horizontal || region === CATEGORY_SEARCH) categories();
                    else grid();
                }
                break;
            }
            case CATEGORY:
                if (page._categorySidebar.lockFocus && (vertical || horizontal > 0)) {
                    page._categorySidebar.clearLockFocus();
                    break;
                }
                if (!this.horizontal) {
                    if (horizontal < 0) page._categorySidebar.focusLock();
                    if (horizontal > 0) grid();
                    if (vertical < 0 && page._sidebarIdx === 0) toolbar(CATEGORY_SEARCH);
                    else if (vertical) focus(CATEGORY, page._sidebarIdx + vertical);
                } else {
                    if (horizontal < 0 && !page._categorySidebar.lockFocus) {
                        page._categorySidebar.focusLock();
                        if (page._categorySidebar.lockFocus) break;
                    }
                    if (horizontal) focus(CATEGORY, page._sidebarIdx + horizontal);
                    if (vertical < 0) toolbar(CATEGORY_SEARCH);
                    if (vertical > 0) grid();
                }
                break;
            case GRID:
                if (horizontal && (page._gridCol + horizontal >= 0) &&
                    (page._gridCol + horizontal < page._vlist.getColumnsInRow(page._gridRow))) {
                    page._gridCol += horizontal;
                    focus(GRID);
                } else if (horizontal < 0 && !this.horizontal) categories();
                if (vertical < 0 && page._gridRow === 0) {
                    if (this.chooser) toolbar(CATEGORY_SEARCH);
                    else if (this.horizontal) categories();
                    else toolbar(SEARCH);
                } else if (vertical) {
                    page._gridRow += vertical;
                    focus(GRID);
                }
                break;
        }
    }
}

export function nextSort(sort) {
    return SORTS[(SORTS.indexOf(sort) + 1) % SORTS.length];
}
