import LiveService from '../../api/LiveService.js';
import VodService from '../../api/VodService.js';
import SeriesService from '../../api/SeriesService.js';
import { formatters, isolate } from '../../i18n/formatters.js';
import { familyTarget } from '../../services/FamilyTargets.js';
import { familyText } from '../../i18n/FamilyText.js';
import { dateAdded, eligibleItems, lockedCategory } from '../../services/BrowsePolicy.js';

const services = {
    live: [LiveService, () => LiveService.getStreams()],
    movies: [VodService, () => VodService.getStreams()],
    series: [SeriesService, () => SeriesService.getSeries()],
};

export default class LibraryControls {
    constructor(page) {
        this.page = page;
        this.names = new Map();
    }

    invalidateCategories() {
        this.names.clear();
        if (this.categoryLookup) {
            this.categoryLookup = null;
            this.page.busy = false;
        }
    }

    value(item, value) {
        const { page } = this;
        const { number } = formatters(page.language);
        if (value === undefined) value = item.defaultValue;
        if (item.format === 'categories') {
            return value ? page.t('library.groups').replace('{count}', number(value.split(',').length)) : page.t('library.noGroups');
        }
        if (value === 0) return page.t('library.hidden');
        if (item.id === 'live.recentDays') return page.t('library.days').replace('{count}', number(value));
        if (typeof value === 'number') return number(value);
        if (value.startsWith('category-')) {
            const id = value.slice(9);
            if (this._protected(item.id.split('.').pop(), id)) return familyText('protectedGroup', page.language);
            return this.names.get(item.id.split('.').pop())?.get(id) ??
                page.t('library.category').replace('{id}', isolate(id));
        }
        if (item.id === 'browse.lastCategory.live' && value === 'recent') {
            return page.t('library.recentlyAdded');
        }
        return page.t('library.' + value, value);
    }

    _protected(type, id) {
        const access = this.page.family;
        return access?.isLocked(familyTarget(access, type === 'movies' ? 'movie' : type, { id }, true));
    }

    async activate(item, button, title, help, base) {
        const { page } = this;
        const type = item.id.split('.').pop();
        let allowed = item.allowed;
        let names = new Map();
        let warning = '';
        if (item.format || item.id.startsWith('browse.sort.')) {
            const [service, load] = services[type];
            const lookup = this.categoryLookup = {};
            const active = () => page.root && !page.backRequested && page.rowButtons.includes(button) && !this.backgrounded;
            page.busy = true;
            page.status.textContent = page.t('library.loading');
            try {
                const categories = await service.getCategories();
                const hidden = new Set((base.saved['browse.hiddenCategories.' + type] || '').split(','));
                names = new Map(categories
                    .filter(category => /^\d{1,24}$/.test(category.category_id) && !lockedCategory(category) &&
                        (item.format === 'categories' || !hidden.has(String(category.category_id))))
                    .map(category => [String(category.category_id), this._protected(type, category.category_id)
                        ? familyText('protectedGroup', page.language)
                        : category.category_name || page.t('library.category').replace('{id}', category.category_id)]));
                if (!item.format && this.categoryLookup === lookup && active()) {
                    if (!eligibleItems(await load(), type, base.saved, categories).some(value => dateAdded(value))) {
                        allowed = allowed.filter(value => value !== 'newest');
                    }
                }
            } catch {
                warning = page.t('library.unavailable');
                if (!item.format) allowed = allowed.filter(value => value !== 'newest');
            } finally {
                if (this.categoryLookup === lookup) page.busy = false;
            }
            if (this.categoryLookup !== lookup) return;
            this.categoryLookup = null;
            if (!active()) {
                if (page.root) page.status.textContent = '';
                return;
            }
            this.names.set(type, names);
            page.status.textContent = '';
        }
        const saved = base.saved[item.id] ?? item.defaultValue;
        const detail = warning ? help + ' ' + warning : help;
        const commit = async value => {
            const result = await page._commit(page._request(item, value, base));
            if (result.error === 'conflict') base = page.reader.getSnapshot();
            return result;
        };
        if (item.format === 'categories') {
            const selected = new Set(saved ? saved.split(',') : []);
            const options = new Map(names);
            for (const id of selected) {
                if (!options.has(id)) options.set(id, page.t('library.category').replace('{id}', isolate(id)));
            }
            const toggle = value => {
                if (value === 'restore') selected.clear();
                else if (selected.has(value)) selected.delete(value);
                else selected.add(value);
            };
            return page.openPicker({
                title, detail: detail + ' ' + page.t('library.toggleHelp'), invoker: button,
                items: [...options].map(([value, label]) => ({ value, label }))
                    .concat({ value: 'restore', label: page.t('library.restore') }),
                selected: value => value === 'restore' ? !selected.size : selected.has(value),
                toggle, confirm: () => commit([...selected].join(',')), confirmOnChoice: false,
            });
        }
        if (item.format === 'category') allowed = [...allowed, ...[...names.keys()].map(id => 'category-' + id)];
        return page.openPicker({
            title, detail, invoker: button,
            items: allowed.map(value => ({ value, label: this.value(item, value) })),
            value: allowed.includes(saved) ? saved : item.defaultValue,
            confirm: commit,
        });
    }
}
