import { familyCatalogue } from '../../api/FamilyCatalogue.js';
import { familyText as t } from '../../i18n/FamilyText.js';
import { familyTarget } from '../../services/FamilyTargets.js';

const WINDOW = 36;

export default class FamilyControls {
    constructor(page, { access, prompt }) {
        this.page = page;
        this.access = access;
        this.prompt = prompt;
    }

    items(section) {
        if (section !== 'family') return [];
        const state = this.access.status();
        if (!state.available) return [];
        const commands = state.enabled ? {
            manage: button => this.manage(button),
            change: button => this.configure(button, true),
            disable: button => this.disable(button),
        } : { enable: button => this.configure(button) };
        return Object.entries(commands).map(([name, run]) => ({
            id: ['enable', 'manage'].includes(name) ? 'family.lock' : 'family.' + name, nameKey: 'family.' + name, helpKey: 'family.' + name + '.help', run,
        }));
    }

    get current() { return !!this.page.root && !this.page.backRequested && !document.hidden; }

    async proof(invoker, title, help, verify) {
        const result = await this.prompt.open({ invoker, title, help, action: t('submit'), verify: (pin, open) => verify(pin, 'pin', () => this.current && open()) });
        if (result?.recovery !== true || !this.current) return result;
        return this.prompt.open({
            invoker, title: t('recovery'), help: t('enterRecovery'), recovery: true, verify: (code, open) => verify(code, 'recovery', () => this.current && open()),
        });
    }

    async configure(button, change = false) {
        const pin = await this.prompt.open({ title: t('newPin'), help: t('family.enable.help'), invoker: button });
        if (!pin || !this.current) return;
        const confirmation = await this.prompt.open({
            title: t('confirmPin'), invoker: button, verify: (value, open) => value !== pin
                ? { ok: false, code: 'mismatch' }
                : change ? { ok: true } : this.access.activate(pin, () => this.current && open()),
        });
        if (!confirmation?.ok || !this.current) return;
        const result = change ? await this.proof(button, t('currentPin'), t('family.change.help'),
            (secret, kind, current) => this.access.changePin(pin, secret, kind, current)) : confirmation;
        if (!result?.ok || !this.current) return;
        await this.prompt.open({
            title: t('recovery'), help: t('saveRecovery'), invoker: button,
            display: result.recovery.match(/.{4}/g).join(' '), action: t('savedRecovery'),
        });
        this.refresh();
    }

    async disable(button) {
        const outcome = await this.proof(button, t('family.disable'), t('family.disable.help'),
            (secret, kind, current) => this.access.disable(secret, kind, current));
        if (outcome?.ok) this.refresh();
    }

    refresh() {
        if (!this.current) return;
        this.page.libraryControls.invalidateCategories();
        this.page.refresh();
        this.page._focus(this.page.rowButtons[this.page.rowIndex] || this.page.done);
    }

    choose(button, title, items, next) {
        let choice;
        return this.page.openPicker({
            title, invoker: button, items, actionChoices: true,
            confirm: value => { choice = value; return { ok: true }; },
            onClose: () => {
                if (choice !== undefined && this.current) next(choice, this.page.rowButtons[this.page.rowIndex] || button);
            },
        });
    }

    manage(button) {
        this.choose(button, t('family.manage'), ['live', 'movie', 'series'].map(type => ({ label: t(type), value: type })),
            (type, invoker) => this.choose(invoker, t(type), ['items', 'groups'].map(value => ({ value, label: t(value) })),
                (scope, selected) => this.load(type, selected, scope === 'groups')));
    }

    async load(type, button, groups) {
        const current = () => this.current && this.page.rowButtons.includes(button);
        this.page.busy = true;
        this.page.status.textContent = this.page.t('library.loading');
        try {
            const catalogue = await familyCatalogue(this.access, type, current);
            if (!catalogue || !current()) return;
            const entries = groups ? catalogue.groups.map(item => ({ item, target: familyTarget(this.access, type, item, true) }))
                : [...catalogue.entries.values()];
            this.page.busy = false;
            this.page.status.textContent = '';
            if (!entries.length) {
                this.page.status.textContent = t('noEntries');
                return;
            }
            this.list(button, entries, 0);
        } catch {
            if (current()) this.page.status.textContent = t('unavailable');
        } finally {
            this.page.busy = false;
        }
    }

    list(button, entries, start) {
        const slice = entries.slice(start, start + WINDOW);
        const items = slice.map(({ item, target }, index) => ({
            value: String(index),
            label: this.access.isLocked(target) ? t(target.category ? 'protectedGroup' : 'protectedItem')
                : item.category_name || item.name || t('empty'),
        }));
        if (start) items.unshift({ value: 'previous', label: t('prevResults') });
        if (start + WINDOW < entries.length) items.push({ value: 'next', label: t('nextResults') });
        this.choose(button, t('itemList'), items, (value, invoker) => {
            if (value === 'previous') return this.list(invoker, entries, start - WINDOW);
            if (value === 'next') return this.list(invoker, entries, start + WINDOW);
            return this.toggle(invoker, slice[Number(value)].target, () => this.list(invoker, entries, start));
        });
    }

    async toggle(button, target, back) {
        const locked = this.access.hasLock(target);
        const outcome = await this.proof(button, t(locked ? 'unlock' : 'lock'), t('lockHelp'),
            (secret, kind, current) => this.access.setLock(target, !locked, secret, kind, current));
        if (!outcome?.ok || !this.current) return;
        this.page.libraryControls.invalidateCategories();
        this.page.status.textContent = t(locked ? 'unlocked' : 'locked');
        back();
    }
}
