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
        this.groups = new WeakMap();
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
        const select = document.createElement('button');
        const row = target ? document.createElement('div') : select;
        row.className = 'cat-item';
        if (target) {
            this.groups.set(row, { name, count });
            const lock = document.createElement('button');
            lock.className = 'cat-item__lock';
            select.className = 'cat-item__select';
            row.appendChild(lock);
            row.appendChild(select);
        }
        const label = document.createElement('span');
        label.className = 'cat-item__name';
        label.dir = 'auto';
        const total = document.createElement('span');
        total.className = 'cat-item__count';
        select.appendChild(label);
        select.appendChild(total);
        this.updateRow(row, name, count, target && this.access.isLocked(target));
        return { row, label: label.textContent };
    }

    updateRow(row, name, count, locked) {
        let select = row;
        if (this.groups.has(row)) {
            row.dataset.locked = String(locked);
            row.children[0].setAttribute('aria-label', t(locked ? 'unlockCategory' : 'lockCategory'));
            select = row.children[1];
        }
        const [label, total] = select.children;
        label.textContent = locked ? t('protectedGroup') : name;
        total.textContent = locked ? '' : formatters().number(count);
        return label.textContent;
    }

    updateCards(list, items) {
        const masked = this.access.captureMask();
        list.updateItems(items, (item, cell) =>
            masked(familyTarget(this.access, this.type, item)) !== Boolean(cell.dataset.familyProtected));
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
        if (!result?.ok || !current()) return;
        const { name, count } = this.groups.get(row);
        const locked = this.access.isLocked(target);
        // A wrapped name must not shift neighbouring rows when it is masked.
        row.style.minHeight = locked ? row.offsetHeight + 'px' : '';
        const label = this.updateRow(row, name, count, locked);
        this.clearLockFocus();
        this.changed({ id, row, label, locked });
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
