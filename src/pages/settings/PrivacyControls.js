import { familyTarget } from '../../services/FamilyTargets.js';
import { familyText } from '../../i18n/FamilyText.js';
import { formatters, isolate } from '../../i18n/formatters.js';

const actions = {
    history: 'privacy.clearHistory',
    progress: 'privacy.clearProgress',
    favourites: 'favourites.manage',
};

export default class PrivacyControls {
    constructor(page, viewingActions, eraseLocal) {
        this.page = page;
        this.commands = viewingActions;
        this.eraseLocal = eraseLocal;
        this.t = page.t;
    }

    items(section) {
        if (section === 'account' && this.eraseLocal) {
            return [this.item('account.eraseLocal', button => this.confirmErase(button))];
        }
        if (section !== 'privacy') return [];
        return Object.entries(actions).filter(([kind]) => kind !== 'progress' || !this.page.activePlaylist?.()).map(([kind, id]) =>
            this.item(id, button => this.openScopes(kind, button)));
    }

    item(id, run) {
        return { id, nameKey: id, helpKey: id + '.help', run };
    }

    choices(title, detail, invoker, items, selected) {
        let choice;
        return this.page.openPicker({
            title, detail, invoker, items, actionChoices: true,
            confirm: value => { choice = value; return { ok: true }; },
            onClose: () => {
                if (choice !== undefined) selected(choice, this.page.rowButtons[this.page.rowIndex]);
            },
        });
    }

    openScopes(kind, invoker) {
        const { page, t, commands } = this;
        const entries = commands.list(kind);
        if (!entries) {
            page.status.textContent = t('privacy.dataUnavailable');
            return;
        }
        const types = [...new Set(entries.map(entry => entry.id.split(':')[0]))];
        const series = kind === 'progress' ? [...new Set(entries.map(item => item.id.split(':'))
            .filter(([type]) => type === 'episode' || type === 'series').map(([, id]) => id))] : [];
        const options = [
            { value: 'all', label: t('privacy.all') },
            ...types.map(type => ({ value: type, label: t('privacy.' + type) })),
        ];
        if (entries.length) options.push({ value: 'item', label: t('privacy.chooseItem') });
        if (series.length) options.push({ value: 'series-scope', label: t('privacy.chooseSeries') });
        const title = t(actions[kind]);
        return this.choices(title, t('privacy.chooseScope'), invoker, options, (value, button) => {
            if (value === 'item' || value === 'series-scope') {
                const list = value === 'item' ? entries : series.map(id => ({ id: 'series:' + id }));
                const items = list.map(item => ({ value: item.id, label: this.itemLabel(item) }));
                return this.choices(title, t(value === 'item' ? 'privacy.chooseItem' : 'privacy.chooseSeries'),
                    button, items, (id, invoker) => {
                        const target = value === 'item' ? { scope: 'item', id } : { scope: 'series', id: id.split(':')[1] };
                        this.confirmRemove(kind, target, invoker, this.itemLabel(list.find(item => item.id === id)));
                    });
            }
            const target = value === 'all' ? { scope: 'all' } : { scope: 'type', id: value };
            return this.confirmRemove(kind, target, button, t('privacy.' + value));
        });
    }

    itemLabel({ id, name }) {
        const [type, identifier, season, episode] = id.split(':');
        const playlist = this.page.activePlaylist?.();
        const access = playlist ? this.page.playlistFamily?.() : this.page.family;
        const item = playlist ? playlist.item(identifier) : { id: identifier };
        if (access?.isLocked(familyTarget(access, type === 'episode' ? 'series' : type, item))) {
            return familyText('protectedItem', this.page.language);
        }
        const { digits } = formatters(this.page.language);
        const label = this.t('privacy.' + type + 'Id').replace('{id}', digits(identifier))
            .replace('{season}', digits(season ?? '')).replace('{episode}', digits(episode ?? ''));
        return name ? isolate(name) + ' · ' + label : label;
    }

    confirmRemove(kind, target, invoker, label) {
        const { t, page, commands } = this;
        let review = commands.review(kind, target);
        if (!review) {
            page.status.textContent = t('privacy.dataUnavailable');
            return;
        }
        const number = formatters(page.language).number;
        const detail = () => [label, t('privacy.count').replace('{count}', number(review.count)),
            t(actions[kind] + '.detail')].join('\n');
        let removed;
        return page.openPicker({
            title: t(actions[kind]), detail: detail(), invoker, confirmLabel: t('privacy.remove'),
            confirm: () => {
                const result = commands.remove(review);
                if (result.ok) {
                    removed = result.count;
                    return result;
                }
                if (result.error === 'pending') return { ...result, message: t('sources.pending') };
                if (result.error === 'conflict') {
                    review = commands.review(kind, target);
                    if (review) return { ...result, reviewDetail: t('privacy.changed') + '\n' + detail() };
                    return { ...result, message: t('privacy.dataUnavailable') };
                }
                return { ...result, message: t(result.error === 'partial-remove' ? 'privacy.partialRemove' : 'privacy.removeFailed') };
            },
            onClose: () => {
                if (removed !== undefined) page.status.textContent = t('privacy.removed').replace('{count}', number(removed));
            },
        });
    }

    confirmErase(invoker) {
        const { page, t } = this;
        if (page.family?.status().enabled) {
            page.status.textContent = t('family.eraseBlocked');
            return;
        }
        return page.openPicker({
            title: t('account.eraseLocal'), detail: t('account.eraseLocal.detail'), invoker,
            confirmLabel: t('account.eraseLocal.confirm'),
            confirm: async () => {
                const result = await this.eraseLocal();
                return result?.ok ? result : { ok: false, message: t('account.eraseLocal.failed') };
            },
        });
    }
}
