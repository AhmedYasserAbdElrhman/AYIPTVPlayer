import { familyCatalogue } from '../../api/FamilyCatalogue.js';
import { familyText as t } from '../../i18n/FamilyText.js';
import { proveFamilyAdmin, toggleFamilyLock } from '../../components/FamilyPrompt/familyAdmission.js';
import { familyTarget } from '../../services/FamilyTargets.js';

const WINDOW = 36;

export default class FamilyControls {
    constructor(page, { access, prompt, activePlaylist, playlistFamily }) {
        this.page = page;
        this.access = access;
        this.prompt = prompt;
        this.activePlaylist = activePlaylist;
        this.playlistFamily = playlistFamily;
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

    proof(invoker, title, help, verify) {
        return proveFamilyAdmin({ invoker, title, help, prompt: this.prompt, current: () => this.current }, verify);
    }

    endManagement(close = false) {
        if (!this.management) return;
        this.management = null;
        clearTimeout(this.managementTimer);
        if (close && this.managementPicker && this.page.picker.root === this.managementPicker) {
            this.managementPicker.textContent = '';
            this.page.picker.close();
        } else if (this.managementOpening) {
            this.page.picker.destroy();
        }
        this.managementPicker = this.managementOpening = null;
    }

    async configure(button, change = false) {
        const pin = await this.prompt.open({ title: t('newPin'), help: t('family.enable.help'), invoker: button });
        if (!pin || !this.current) return;
        const confirmation = await this.prompt.open({
            title: t('confirmPin'), invoker: button, verify: (value, open) => value !== pin
                ? { ok: false, code: 'mismatch' }
                : change ? { ok: true } : this.access.stageActivation(pin, () => this.current && open()),
        });
        if (!confirmation?.ok || !this.current) return;
        const result = change ? await this.proof(button, t('currentPin'), t('family.change.help'),
            (secret, kind, current) => this.access.stagePinChange(pin, secret, kind, current)) : confirmation;
        if (!result?.ok || !this.current) return;
        const acknowledged = await this.prompt.open({
            title: t('recovery'), help: t('saveRecovery'), invoker: button,
            display: result.recovery.match(/.{4}/g).join(' '), action: t('savedRecovery'),
            verify: (_, open) => result.commit(() => this.current && open()),
        });
        if (acknowledged?.ok) this.refresh();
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

    async choose(button, title, items, next) {
        if (!this.current || !this.management?.current()) return;
        const opening = this.managementOpening = {};
        let choice;
        const opened = await this.page.openPicker({
            title, invoker: button, items, actionChoices: true,
            confirm: value => { choice = value; return { ok: true }; },
            onClose: () => {
                this.managementPicker = null;
                if (choice !== undefined && this.current && this.management?.current()) {
                    next(choice, this.page.rowButtons[this.page.rowIndex] || button);
                } else this.endManagement();
            },
        });
        if (this.managementOpening !== opening) return;
        this.managementOpening = null;
        this.managementPicker = opened ? this.page.picker.root : null;
        if (!opened) this.endManagement();
    }

    async manage(button) {
        const proof = await this.proof(button, t('parentProof'), t('parentHelp'),
            (secret, kind, current) => this.access.authorizeManagement(secret, kind, current));
        if (!this.current || !proof?.current?.()) return;
        this.endManagement();
        this.management = proof;
        this.managementTimer = setTimeout(() => this.endManagement(true), 120_000);
        const scopes = (type, invoker) => this.choose(invoker, t(type),
            ['items', 'groups'].map(value => ({ value, label: t(value) })),
            (scope, selected) => this.load(type, selected, scope === 'groups'));
        if (this.activePlaylist?.()) return scopes('live', button);
        this.choose(button, t('family.manage'), ['live', 'movie', 'series'].map(type => ({ label: t(type), value: type })), scopes);
    }

    async load(type, button, groups) {
        const current = () => this.current && this.management?.current() && this.page.rowButtons.includes(button);
        this.page.busy = true;
        this.page.status.textContent = this.page.t('library.loading');
        try {
            const playlist = this.activePlaylist?.();
            const access = playlist ? this.playlistFamily?.() : this.access;
            if (!access) return;
            const catalogue = playlist ? null : await familyCatalogue(access, type, current, { fresh: true });
            if (!playlist && !catalogue || !current()) return;
            const entries = playlist ? (await (groups ? playlist.getCategories() : playlist.getStreams()))
                .map(item => ({ item, target: familyTarget(access, type, item, groups) })) :
                groups ? catalogue.groups.map(item => ({ item, target: familyTarget(access, type, item, true) }))
                    : [...catalogue.entries.values()];
            if (!current() || playlist && !playlist.current()) return;
            this.page.busy = false;
            this.page.status.textContent = '';
            if (!entries.length) {
                this.page.status.textContent = t('noEntries');
                return;
            }
            const names = entry => entry.item.category_name || entry.item.name || t('empty');
            const collator = new Intl.Collator(this.page.language, { numeric: true, sensitivity: 'base' });
            entries.sort((a, b) => collator.compare(names(a), names(b)));
            if (entries.length <= WINDOW) return this.list(button, entries, 0);
            const buckets = new Map();
            for (const entry of entries) {
                const key = Array.from(names(entry).trim())[0]?.toLocaleUpperCase(this.page.language) || '…';
                if (!buckets.has(key)) buckets.set(key, []);
                buckets.get(key).push(entry);
            }
            this.choose(button, t('firstLetter'), [...buckets].map(([value, entries]) => ({
                value, label: value + ' · ' + entries.length,
            })), (value, invoker) => this.list(invoker, buckets.get(value), 0));
        } catch {
            if (current()) this.page.status.textContent = t('unavailable');
        } finally {
            this.page.busy = false;
        }
    }

    list(button, entries, start) {
        if (!this.current || !this.management?.current()) return;
        const slice = entries.slice(start, start + WINDOW);
        const items = slice.map(({ item, target }, index) => ({
            value: String(index),
            label: (item.category_name || item.name || t('empty')) + ' · ' +
                t((this.playlistFamily?.() || this.access).hasLock(target) ? 'locked' : 'unlocked'),
        }));
        if (start) items.unshift({ value: 'previous', label: t('prevResults') });
        if (start + WINDOW < entries.length) items.push({ value: 'next', label: t('nextResults') });
        this.choose(button, t('itemList'), items, (value, invoker) => {
            if (value === 'previous') return this.list(invoker, entries, start - WINDOW);
            if (value === 'next') return this.list(invoker, entries, start + WINDOW);
            return this.toggle(invoker, slice[Number(value)].target);
        });
    }

    async toggle(button, target) {
        if (!this.management?.current()) return;
        const access = this.playlistFamily?.() || this.access;
        const outcome = await toggleFamilyLock({
            access, target, prompt: this.prompt, current: () => this.current, invoker: button,
        });
        this.endManagement();
        if (!outcome?.ok || !this.current) return;
        this.page.libraryControls.invalidateCategories();
        this.page.status.textContent = t(access.hasLock(target) ? 'locked' : 'unlocked');
    }
}
