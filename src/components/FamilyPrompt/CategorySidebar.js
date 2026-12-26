import { familyText as t } from '../../i18n/FamilyText.js';
import { formatters } from '../../i18n/formatters.js';
import { familyTarget } from '../../services/FamilyTargets.js';
import { toggleFamilyLock } from './familyAdmission.js';

/** Shared Movies, Series and Live rows. Synthetic shortcuts never represent a provider group. */
export default class CategorySidebar {
    constructor(type, family, currentRow, changed) {
        this.type = type;
        this.access = family?.access;
        this.prompt = family?.prompt;
        this.currentRow = currentRow;
        this.changed = changed;
    }

    target(id) {
        if (!this.access || !(/^\d+$/.test(id) || this.type === 'live' && /^[a-f0-9]{64}$/.test(id))) return;
        return familyTarget(this.access, this.type, { id }, true);
    }

    locked(id) {
        const target = this.target(id);
        return target && this.access.isLocked(target);
    }

    createRow(id, name, count) {
        const target = this.target(id);
        const locked = target && this.access.isLocked(target);
        const select = document.createElement('button');
        const row = target ? document.createElement('div') : select;
        row.className = 'cat-item';
        if (target) {
            row.dataset.locked = String(locked);
            const lock = document.createElement('button');
            lock.className = 'cat-item__lock';
            lock.setAttribute('aria-label', t(locked ? 'unlockCategory' : 'lockCategory'));
            select.className = 'cat-item__select';
            row.appendChild(lock);
            row.appendChild(select);
        }
        const label = document.createElement('span');
        label.className = 'cat-item__name';
        label.dir = 'auto';
        label.textContent = locked ? t('protectedGroup') : name;
        const total = document.createElement('span');
        total.className = 'cat-item__count';
        if (!locked) total.textContent = formatters().number(count);
        select.appendChild(label);
        select.appendChild(total);
        return { row, label: label.textContent };
    }

    focusLock() {
        const row = this.currentRow();
        if (!row || row.dataset.locked === undefined) return;
        this.lockFocus = row;
        row.dataset.lockFocus = 'true';
    }

    clearLockFocus() {
        if (!this.lockFocus) return false;
        delete this.lockFocus.dataset.lockFocus;
        this.lockFocus = null;
        return true;
    }

    async toggle(id) {
        const row = this.lockFocus;
        const target = this.target(id);
        const current = () => !document.hidden && row === this.currentRow() && row === this.lockFocus;
        if (!row || !target || !current()) return;
        const result = await toggleFamilyLock({
            access: this.access, target, prompt: this.prompt, current, invoker: row.children[0],
        });
        if (result?.ok && current()) await this.changed();
    }

    async admit(id, select) {
        const row = this.currentRow();
        const target = this.target(id);
        const current = () => !document.hidden && row === this.currentRow() && this.access.lockReason(target) === 'category';
        if (!row || !this.prompt || !current()) return;
        // Consume PIN proof only for this selection. Never grant access to the whole group or its items.
        const proof = await this.prompt.open({
            title: t('openCategory'), help: t('openCategoryHelp'), invoker: row.children[1],
            verify: (pin, open) => this.access.authorizeManagement(pin, 'pin', () => current() && open()),
        });
        if (proof?.current?.() && current()) select();
    }
}
