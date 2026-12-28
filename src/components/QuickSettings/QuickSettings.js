import SettingPicker from '../SettingPicker/SettingPicker.js';
import { mapRemoteEvent } from '../../input/RemoteKeyMapper.js';
import { RemoteActions } from '../../input/RemoteActions.js';
import TemplateEngine from '../../utils/templateEngine.js';

const TEMPLATE = 'components/QuickSettings/QuickSettings.html';

export default class QuickSettings {
    constructor(navigation) {
        this.navigation = navigation;
        this.keydown = event => this._onKey(event);
        this.focusin = event => {
            const state = this.state;
            if (!state?.root || state.closing || state.picker.root || state.root.contains(event.target)) return;
            this._focus(state, state.focused);
        };
    }

    get active() { return !!this.state; }

    open(host, background, options) {
        if (this.state) return false;
        const state = this.state = { host, background, options };
        state.picker = new SettingPicker({ translate: options.translate, navigation: this.navigation });
        state.unregister = this.navigation.pushLayer(() => this._dispose(state, state.restoreFocus ?? true));
        state.previousInert = background.inert;
        state.previousHidden = background.getAttribute('aria-hidden');
        background.inert = true;
        background.setAttribute('aria-hidden', 'true');
        if (background.contains(document.activeElement)) document.activeElement.blur();
        document.addEventListener('keydown', this.keydown, true);
        document.addEventListener('focusin', this.focusin);
        this._mount(state);
        return true;
    }

    async _mount(state) {
        try {
            const html = await TemplateEngine.fetch(TEMPLATE);
            if (this.state !== state || state.closing) return;
            if (!state.options.current()) {
                this.close();
                return;
            }

            const wrapper = document.createElement('div');
            wrapper.innerHTML = html;
            state.root = wrapper.firstElementChild;
            state.root.lang = state.options.language;
            state.root.dir = state.options.language.startsWith('ar') ? 'rtl' : 'ltr';
            const query = selector => state.root.querySelector(selector);
            query('#quick-settings-title').textContent = state.options.translate('title');
            query('.quick-settings__info-title').textContent = state.options.translate('information');
            state.rows = query('.quick-settings__controls');
            state.values = query('.quick-settings__values');
            state.close = query('.quick-settings__close');
            state.close.textContent = state.options.translate('close');
            state.close.addEventListener('focus', () => { state.focused = state.close; });
            state.close.addEventListener('click', () => this.close(undefined, true));
            state.host.append(state.root);
            this.refresh();
            this._sample(state);
            if (!state.closing) state.timer = setInterval(() => this._sample(state), 1000);
        } catch {
            if (this.state === state) this.close(undefined, true);
        }
    }

    _sample(state) {
        if (this.state !== state || state.closing) return;
        if (!state.options.current()) {
            this.close();
            return;
        }
        const values = state.options.information();
        if (state.values.textContent !== values) state.values.textContent = values;
    }

    refresh() {
        const state = this.state;
        if (!state?.root || state.closing) return;
        const rows = state.options.rows();
        if (state.pickerRow?.dynamic) {
            const current = rows.find(row => row.id === state.pickerRow.id);
            const changed = !current || current.items.length !== state.pickerRow.items.length ||
                current.items.some((item, index) => item.value !== state.pickerRow.items[index].value ||
                    item.label !== state.pickerRow.items[index].label);
            if (changed) {
                if (state.picker.root) this._closePicker(state);
                else if (state.openingPicker) state.picker.destroy();
            }
        }
        if (state.openingPicker || state.picker.root) return;
        const focused = state.focused?.dataset.choice;
        const wasClose = state.focused === state.close;
        const previousIndex = state.buttons?.indexOf(state.focused) ?? 0;
        state.rows.textContent = '';
        state.buttons = rows.map(row => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'settings-control';
            button.dataset.choice = row.id;
            const label = document.createElement('span');
            const value = document.createElement('bdi');
            label.textContent = row.title;
            value.className = 'quick-settings__row-value';
            value.textContent = row.items.find(item => item.value === row.value)?.label ?? '';
            button.append(label, value);
            button.addEventListener('focus', () => { state.focused = button; });
            button.addEventListener('click', () => this._pick(state, button, row));
            state.rows.append(button);
            return button;
        });
        state.buttons.push(state.close);
        const same = focused && state.buttons.find(button => button.dataset.choice === focused);
        this._focus(state, wasClose ? state.close : same || state.buttons[Math.max(0, Math.min(previousIndex, state.buttons.length - 1))]);
    }

    async _pick(state, invoker, row) {
        if (this.state !== state || state.closing || state.openingPicker || state.picker.root ||
            this.navigation.backRepairDelay?.() || !state.options.current()) return;
        this._focus(state, invoker);
        state.openingPicker = true;
        state.pickerRow = row;
        try {
            const opened = await state.picker.open(state.host, {
                ...row, value: row.initialValue ?? row.value, invoker, background: state.root,
                confirm: value => !state.closing && state.options.current() ? row.confirm(value) : { ok: false },
                onClose: () => {
                    clearTimeout(state.closeTimer);
                    state.openingPicker = false;
                    state.pickerRow = null;
                    state.root.classList.remove('quick-settings--preview');
                    if (state.closing) Promise.resolve().then(() => this._requestClose(state));
                    else this.refresh();
                },
            });
            if (opened && state.picker.root && !state.closing && row.preview) state.root.classList.add('quick-settings--preview');
        } catch {
            state.picker.destroy();
        } finally {
            state.openingPicker = false;
            if (!state.picker.root && this.state === state && !state.closing) {
                state.pickerRow = null;
                this.refresh();
            }
        }
    }

    _focus(state, button) {
        if (!button) return;
        state.focused = button;
        button.focus({ preventScroll: true });
        button.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
    }

    _onKey(event) {
        const state = this.state;
        if (!state || state.picker.root) return;
        const action = mapRemoteEvent(event);
        const { BACK, OK, UP, DOWN } = RemoteActions;
        const tab = event.key === 'Tab';
        event.preventDefault();
        event.stopImmediatePropagation();
        if (state.closing) return;
        if (action === BACK && !event.repeat) {
            this.close(event, true);
        } else if (state.root && !state.openingPicker) {
            if (action === OK && !event.repeat) {
                state.focused?.click();
            } else if (tab || action === UP || action === DOWN) {
                const { buttons } = state;
                const index = buttons.indexOf(state.focused) + (action === UP || tab && event.shiftKey ? -1 : 1);
                this._focus(state, tab ? buttons[(index + buttons.length) % buttons.length] : buttons[index]);
            }
        }
    }

    close(event, restoreFocus = false) {
        const state = this.state;
        if (!state || state.closing) return false;
        state.closing = true;
        state.restoreFocus = restoreFocus;
        if (state.root) state.root.hidden = true;
        clearInterval(state.timer);
        if (state.picker.root) this._closePicker(state, event);
        else {
            state.picker.destroy();
            this._requestClose(state, event);
        }
        return true;
    }

    _closePicker(state, event) {
        const picker = state.picker.root;
        picker.hidden = true;
        this._afterBackRepair(state, event, () => {
            if (state.picker.root === picker) state.picker.close(event);
        });
    }

    _requestClose(state, event) {
        this._afterBackRepair(state, event, () => this.navigation.requestBack(event));
    }

    _afterBackRepair(state, event, close) {
        if (this.state !== state) return;
        clearTimeout(state.closeTimer);
        const delay = event ? 0 : this.navigation.backRepairDelay?.() ?? 0;
        if (delay) state.closeTimer = setTimeout(() => this._afterBackRepair(state, event, close), delay);
        else close();
    }

    destroy() {
        if (this.state) this._dispose(this.state, false, true);
    }

    _dispose(state, restoreFocus, destroying = false) {
        if (this.state !== state) return;
        this.state = null;
        clearInterval(state.timer);
        clearTimeout(state.closeTimer);
        state.picker.destroy();
        state.unregister();
        document.removeEventListener('keydown', this.keydown, true);
        document.removeEventListener('focusin', this.focusin);
        state.root?.remove();
        state.background.inert = state.previousInert;
        if (state.previousHidden === null) state.background.removeAttribute('aria-hidden');
        else state.background.setAttribute('aria-hidden', state.previousHidden);
        if (!destroying) state.options.onClose(restoreFocus);
    }
}
