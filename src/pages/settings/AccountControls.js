import { formatters } from '../../i18n/formatters.js';
import { signOutPickerOptions, subscriptionDetail } from './AccountText.js';
import { createAppearanceAdapter } from '../../integrations/settings/AppearanceAdapter.js';
import { layoutMetrics } from '../../utils/LayoutMetrics.js';

export default class AccountControls {
    constructor(page, { account, library, readSummary, reviewSignOut, signOut }) {
        this.page = page;
        this.account = account;
        this.library = library;
        this.readSummary = readSummary;
        this.reviewSignOut = reviewSignOut;
        this.signOut = signOut;
        this.t = page.t;
    }

    items(section) {
        const action = (id, nameKey, helpKey, run) => ({ id, nameKey, helpKey, run });
        if (section === 'account') {
            return [
                action('account.signOut', 'signOut', 'signOutHelp', button => this.confirmSignOut(button)),
                ...(this.account ? [
                    action('preferences.resetAll', 'resetAll', 'resetAllHelp', button => this.confirmReset(button, 'all')),
                ] : []),
                ...(this.readSummary ? [
                    action('account.summary', 'subscription', 'subscriptionHelp', button => this.openSummary(button)),
                ] : []),
            ];
        }
        const items = [];
        if (section === 'appearance' && this.library) {
            items.push(action('appearance.library', 'library', 'libraryHelp', button => this.browse(button)));
            if (this.library.canUndo()) {
                items.push(action('appearance.undo', 'undoCopy', 'undoHelp', button => this.undo(button)));
            }
        }
        if (this.account?.resetItems(section, undefined, false).length) {
            items.push(action('preferences.reset', 'reset', 'resetHelp', button => this.selectReset(button, section)));
        }
        return items;
    }

    number(count) {
        return formatters(this.page.language).number(count);
    }

    openSummary(invoker) {
        const { page, t } = this;
        return page.openPicker({
            invoker, title: t('subscription'), cancelLabel: t('done'), scrollDetailLabel: t('subscription'),
            detail: () => subscriptionDetail(this.readSummary(), page.language),
        });
    }

    confirmSignOut(invoker) {
        const { page, t, signOut } = this;
        const options = signOutPickerOptions({
            invoker, t, signOut, reviewSignOut: () => this.reviewSignOut(page.language),
        });
        if (options) return page.openPicker(options);
        page.status.textContent = t('signOutFailed');
    }

    offer() {
        const { page, account, library, t } = this;
        if (!account?.shouldOfferAppearance() || !library?.list().length) return;
        let browse = false;
        return page.openPicker({
            title: t('library'), detail: t('offerDetail'), invoker: page.rowButtons[page.rowIndex],
            cancelLabel: t('later'), actionChoices: true,
            items: [{ value: 'browse', label: t('browse') }, { value: 'dismiss', label: t('dismiss') }],
            confirm: async value => {
                const result = await account.dismissAppearanceOffer();
                browse = result.ok && value === 'browse';
                return result;
            },
            onClose: () => {
                if (browse) this.browse(page.rowButtons[page.rowIndex]);
            },
        });
    }

    async browse(invoker) {
        const { page, library, t } = this;
        const cards = library.list();
        if (!cards.length) {
            page.status.textContent = t('copyNone');
            return;
        }
        const sample = page._appearanceSample();
        sample.classList.add('settings-appearance-sample--motion');
        const screen = page._previewScreen();
        const posters = document.createElement('div');
        posters.className = 'settings-safe-area-sample__posters';
        screen.append(posters);
        sample.append(screen);
        sample.hidden = true;
        const appearance = createAppearanceAdapter(sample, layoutMetrics);
        let selecting = false;
        let copied = false;
        const clear = () => {
            sample.hidden = true;
            appearance.sync(null);
            posters.textContent = '';
        };
        const unsubscribe = library.onPreviewClosed(() => {
            clear();
            if (!selecting && !page.picker.busy) page.picker.invalidatePreview(t('copyExpired'), page.picker.value);
        });
        this.closeLibrary = () => {
            unsubscribe();
            library.cancel();
            clear();
            this.closeLibrary = null;
        };
        const opened = await page.openPicker({
            title: t('library'), detail: t('copyDetail'), sample, invoker, confirmLabel: t('copyAppearance'),
            cancelLabel: t('cancel'), noPreviewTimer: true, confirmOnChoice: false, requirePreview: true,
            items: cards.map(({ id }, index) => ({
                value: id, label: t('style').replace('{number}', this.number(index + 1)),
            })),
            preview: id => {
                selecting = true;
                const result = library.preview(id);
                selecting = false;
                if (!result.ok) {
                    return { ...result, unavailable: result.error === 'source-unavailable', message: t('copyExpired') };
                }
                appearance.sync({ getSnapshot: () => ({ ready: true, effective: result.values }) });
                posters.textContent = '';
                for (let column = 0; column < appearance.metrics().gridColumns; column += 1) {
                    posters.append(document.createElement('span'));
                }
                sample.hidden = false;
                return result;
            },
            cancelPreview: () => { library.cancel(); clear(); },
            confirm: async () => {
                const result = await library.copy();
                copied = result.ok;
                if (copied) {
                    page.recordEffect(result);
                    return result;
                }
                const unavailable = ['source-unavailable', 'stale-source'].includes(result.error);
                return { ...result, unavailable, message: t(unavailable ? 'copyExpired' : 'copyFailed') };
            },
            onClose: () => {
                this.closeLibrary?.();
                if (copied && !page.failedEffect) page.status.textContent = t('copied');
            },
        });
        if (!opened) this.closeLibrary?.();
    }

    undo(invoker) {
        const { page, library, t } = this;
        let undone = false;
        return page.openPicker({
            title: t('undoCopy'), detail: t('undoHelp'), invoker, confirmLabel: t('undoCopy'),
            confirm: async () => {
                const result = await library.undo();
                undone = result.ok;
                if (undone) page.recordEffect(result);
                return result;
            },
            onClose: () => { if (undone && !page.failedEffect) page.status.textContent = t('undone'); },
        });
    }

    selectReset(invoker, section) {
        const { page, account, t } = this;
        let target;
        return page.openPicker({
            title: t('reset'), detail: t('resetSelect'), invoker, actionChoices: true,
            items: [
                { value: section, label: t('resetSection') },
                ...account.resetItems(section, undefined, false).map(item => ({
                    value: item.id, label: t(item.nameKey, item.id),
                })),
            ],
            confirm: value => {
                if (!value) return { ok: false, message: t('resetSelect') };
                target = value;
                return { ok: true };
            },
            onClose: () => {
                if (target) this.confirmReset(page.rowButtons[page.rowIndex], section, target);
            },
        });
    }

    _resetReview(section, target, snapshot) {
        const { page, account, t } = this;
        const field = target !== section;
        const eligible = account.resetItems(section, snapshot, false)
            .filter(item => !field || item.id === target);
        const changed = eligible.filter(item => snapshot.saved[item.id] !== undefined);
        const scopes = [...new Set(eligible.map(item => item.owner))];
        const values = (item, before, after) => t(item.nameKey, item.id) + ' · ' +
            page._value(item, before) + ' → ' + page._value(item, after);
        const requestFor = scope => ({
            scope, expectedRevision: snapshot.revisions[scope],
            ...(field ? { id: target } : section === 'all' ? {} : { section }),
        });
        if (page.reader.getResetPlan && (section === 'appearance' || section === 'all')) {
            if (!field && !scopes.includes('appearance')) scopes.push('appearance');
            if (section === 'all' && snapshot.errors.account && !scopes.includes('account')) scopes.push('account');
            const relevant = scopes.map(requestFor).map(request => ({ request, plan: page.reader.getResetPlan(request) }))
                .filter(({ plan }) => !plan.ok || plan.changed);
            if (!relevant.length) return null;
            const rows = relevant.flatMap(({ plan }) => (plan.items || []).map(({ id, beforeValue, afterValue }) => {
                const item = eligible.find(row => row.id === id);
                return item ? values(item, beforeValue, afterValue) : null;
            }).filter(Boolean));
            return {
                requests: relevant.map(({ request }) => request),
                details: [
                    ...(rows.length ? [t('screenStyle.resetReview'), ...rows] : []),
                    ...(!field && relevant.some(({ request, plan }) => request.scope === 'appearance' && plan.changed)
                        ? [t('screenStyle.resetLayouts')] : []),
                    ...(relevant.some(({ plan }) => !plan.ok) ? [t('resetBlocked')] : []),
                    t('resetPreserve'),
                ],
            };
        }
        const unreadable = scopes.some(scope => snapshot.errors[scope]);
        if (!changed.length && !unreadable) return null;
        return {
            requests: scopes.map(requestFor),
            details: [
                t('resetCount').replace('{number}', this.number(changed.length)),
                ...changed.map(item => values(item, snapshot.saved[item.id], item.defaultValue)),
                ...(unreadable ? [t('resetBlocked')] : []),
                t('resetPreserve'),
            ],
        };
    }

    confirmReset(invoker, section, target = section) {
        const { page, t } = this;
        let snapshot = page.reader.getSnapshot();
        let review = this._resetReview(section, target, snapshot);
        if (!review) {
            page.status.textContent = t('resetNone');
            return;
        }
        let feedback;
        return page.openPicker({
            title: t(section === 'all' ? 'resetAll' : 'reset'), detail: review.details.join('\n'), invoker,
            confirmLabel: t('resetAction'), scrollDetailLabel: t('reviewResetValues'),
            confirm: async () => {
                if (!review) {
                    feedback = t('resetNone');
                    return { ok: true };
                }
                const results = await Promise.all(review.requests.map(async request => {
                    try {
                        if (request.id) return await page.writer.resetPreference(request);
                        if (request.section) return await page.writer.resetSection(request);
                        return await page.writer.resetPreferences(request);
                    } catch { return { ok: false }; }
                }));
                if (!page.root) return { ok: false };
                page.applyAppearance?.();
                const count = results.reduce((total, result) => total + (result.changedKeys?.length ?? 0), 0);
                const failed = results.filter(result => !result.ok);
                if (failed.length === results.length) {
                    const conflict = failed.some(result => result.error === 'conflict');
                    if (conflict && page.reader.getResetPlan && ['appearance', 'all'].includes(section)) {
                        const latest = page.reader.getSnapshot();
                        if (latest.ready && review.requests.some(({ scope }) => latest.revisions[scope] !== snapshot.revisions[scope])) {
                            snapshot = latest;
                            review = this._resetReview(section, target, snapshot);
                            return { ok: false, reviewDetail: [t('screenStyle.resetUpdated'),
                                ...(review?.details ?? [t('resetNone')])].join('\n') };
                        }
                    }
                    return { ok: false, error: conflict ? 'conflict' : 'reset-failed' };
                }
                if (results.some(result => ['failed', 'rollback-failed'].includes(result.effectStatus))) {
                    page.failedEffect = true;
                }
                feedback = failed.length ? t('resetPartial').replace('{number}', this.number(count)) : t('resetDone');
                return { ok: true };
            },
            onClose: () => {
                if (feedback && !page.failedEffect) page.status.textContent = feedback;
                else if (feedback) page.status.textContent = feedback + ' ' + t('effectFailed');
            },
        });
    }
}
