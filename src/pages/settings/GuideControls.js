import { familyTarget } from '../../services/FamilyTargets.js';
import { familyText } from '../../i18n/FamilyText.js';
import EpisodeNotificationsService from '../../services/EpisodeNotificationsService.js';
import { formatters, isolate } from '../../i18n/formatters.js';

export default class GuideControls {
    constructor(page, context) {
        this.page = page;
        this.context = context;
    }

    items(section) {
        if (!this.context || section !== 'notifications') return [];
        return [
            ['notifications.checkNow', button => this.checkNow(button)],
            ['notifications.manage', button => this.manage(button)],
        ].map(([id, run]) => ({ id, nameKey: id, helpKey: id + '.help', run }));
    }

    enabled(fallback) {
        return this.context ? EpisodeNotificationsService.isEnabled() : fallback;
    }

    enableNewlyRestoredChecks() {
        if (!this.context) return null;
        const result = EpisodeNotificationsService.enableNewlyRestoredChecks();
        if (result) this.context.onEpisodeChecksEnabled?.();
        return result === null ? null : { ok: result };
    }

    value(item, value) {
        if (item.id === 'guide.zone' && !this.context?.providerZone()) return 'tv';
        if (typeof value !== 'number' || item.section !== 'guide') return value;
        const number = formatters(this.page.language).number(value);
        return this.page.t('guide.minutes').replace('{count}', value > 0 && item.id === 'guide.offsetMinutes' ? '+' + number : number);
    }

    async checkNow(button) {
        const { page } = this;
        const active = () => page.root && !page.backRequested && page.rowButtons.includes(button);
        page.status.textContent = page.t('notifications.loading');
        page.busy = true;
        try {
            const result = await this.context.checkNow();
            if (active()) page.status.textContent = page.t('notifications.' + result, page.t('notifications.failed'));
        } catch {
            if (active()) page.status.textContent = page.t('notifications.failed');
        } finally {
            page.busy = false;
        }
    }

    manage(invoker) {
        const { page } = this;
        const subscriptions = EpisodeNotificationsService.listForManagement();
        if (!subscriptions?.length) {
            page.status.textContent = page.t(subscriptions ? 'notifications.empty' : 'notifications.unavailable');
            return;
        }
        const items = [
            ...subscriptions.map(sub => ({
                value: sub.seriesId,
                label: page.family?.isLocked(familyTarget(page.family, 'series', { id: sub.seriesId }))
                    ? familyText('protectedItem', page.language) : sub.seriesName ? isolate(sub.seriesName) :
                    page.t('notifications.series').replace('{id}', formatters(page.language).digits(sub.seriesId)),
            })),
            { value: 'all', label: page.t('notifications.all') },
        ];
        let selected;
        return page.openPicker({
            title: page.t('notifications.manage'), detail: page.t('notifications.manage.help'), invoker,
            items, actionChoices: true,
            confirm: value => {
                selected = { label: items.find(item => item.value === value).label,
                    review: EpisodeNotificationsService.reviewRemoval(value === 'all' ? undefined : value) };
                return selected.review ? { ok: true } : { ok: false, message: page.t('notifications.unavailable') };
            },
            onClose: () => {
                if (selected?.review && page.root && !page.backRequested) {
                    this.confirmRemoval(selected, page.rowButtons[page.rowIndex]);
                }
            },
        });
    }

    confirmRemoval({ label, review }, invoker) {
        const { page } = this;
        const count = formatters(page.language).number(review.ids.length);
        const detail = [label, page.t('notifications.count').replace('{count}', count), page.t('notifications.removeDetail')].join('\n');
        let removed = false;
        return page.openPicker({
            title: page.t('notifications.remove'), detail, invoker, confirmLabel: page.t('notifications.remove'),
            confirm: () => {
                const result = EpisodeNotificationsService.removeReviewed(review);
                removed = result.ok;
                return removed ? result : { ...result, message: page.t(result.error === 'conflict' ?
                    'notifications.changed' : 'saveFailed') };
            },
            onClose: () => {
                if (removed && page.root) page.status.textContent = page.t('notifications.removed');
            },
        });
    }
}
