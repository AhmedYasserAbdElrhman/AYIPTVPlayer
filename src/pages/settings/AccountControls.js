import { createAppearanceAdapter } from '../../integrations/settings/AppearanceAdapter.js';
import { layoutMetrics } from '../../utils/LayoutMetrics.js';

export default class AccountControls {
    constructor(page, { account, library, reviewSignOut, signOut }) {
        this.page = page;
        this.account = account;
        this.library = library;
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
        return new Intl.NumberFormat(this.page.language).format(count);
    }

    confirmSignOut(invoker) {
        const { page, t } = this;
        let review = this.reviewSignOut(page.language);
        if (!review) {
            page.status.textContent = t('signOutFailed');
            return;
        }
        return page.openPicker({
            title: t('signOut'), detail: review.message, invoker, confirmLabel: t('signOut'),
            confirm: async () => {
                const latest = this.reviewSignOut(page.language);
                if (!latest) return { ok: false, message: t('signOutFailed') };
                if (latest.minute !== review.minute || latest.message !== review.message) {
                    review = latest;
                    return { ok: false, reviewDetail: review.message };
                }
                const result = await this.signOut(latest.minute);
                return result ? { ok: true } : { ok: false, message: t('signOutFailed') };
            },
        });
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
        sample.hidden = true;
        const appearance = createAppearanceAdapter(sample, layoutMetrics);
        let selecting = false;
        let copied = false;
        const clear = () => {
            sample.hidden = true;
            appearance.sync(null);
        };
        const unsubscribe = library.onPreviewClosed(() => {
            clear();
            if (!selecting && !page.picker.busy) page.picker.invalidatePreview(t('copyExpired'));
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
                    page.picker.invalidatePreview(t('copyExpired'));
                    return { ...result, message: t('copyExpired') };
                }
                appearance.sync({ getSnapshot: () => ({ ready: true, effective: result.values }) });
                sample.hidden = false;
                return result;
            },
            cancelPreview: () => { library.cancel(); clear(); },
            confirm: async () => {
                const result = await library.copy();
                copied = result.ok;
                if (copied) return result;
                return { ...result, message: t(['source-unavailable', 'stale-source'].includes(result.error)
                    ? 'copyExpired' : 'copyFailed') };
            },
            onClose: () => {
                this.closeLibrary?.();
                if (copied) page.status.textContent = t('copied');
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
                return result;
            },
            onClose: () => { if (undone) page.status.textContent = t('undone'); },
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

    confirmReset(invoker, section, target = section) {
        const { page, account, t } = this;
        const snapshot = page.reader.getSnapshot();
        const field = target !== section;
        const eligible = account.resetItems(section, snapshot, false)
            .filter(item => !field || item.id === target);
        const changed = eligible.filter(item => snapshot.saved[item.id] !== undefined);
        const scopes = [...new Set(eligible.map(item => item.owner))];
        const unreadable = scopes.some(scope => snapshot.errors[scope]);
        if (!changed.length && !unreadable) {
            page.status.textContent = t('resetNone');
            return;
        }
        const details = [
            t('resetCount').replace('{number}', this.number(changed.length)),
            ...changed.map(item => t(item.nameKey, item.id) + ' · ' +
                page._value(item, snapshot.saved[item.id]) + ' → ' + page._value(item, item.defaultValue)),
            ...(unreadable ? [t('resetBlocked')] : []),
            t('resetPreserve'),
        ];
        let feedback;
        return page.openPicker({
            title: t(section === 'all' ? 'resetAll' : 'reset'), detail: details.join('\n'), invoker,
            confirmLabel: t('resetAction'),
            confirm: async () => {
                const results = await Promise.all(scopes.map(async scope => {
                    const request = { scope, expectedRevision: snapshot.revisions[scope] };
                    try {
                        if (field) return await page.writer.resetPreference({ ...request, id: target });
                        if (section === 'all') return await page.writer.resetPreferences(request);
                        return await page.writer.resetSection({ ...request, section });
                    } catch { return { ok: false }; }
                }));
                if (!page.root) return { ok: false };
                page.applyAppearance?.();
                const count = results.reduce((total, result) => total + (result.changedKeys?.length ?? 0), 0);
                const failed = results.filter(result => !result.ok);
                if (failed.length === results.length) {
                    return { ok: false, error: failed.some(result => result.error === 'conflict') ? 'conflict' : 'reset-failed' };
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
