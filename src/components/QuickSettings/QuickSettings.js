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
        if (!state?.root || state.openingPicker || state.picker.root || state.closing) return;
        const focused = state.focused?.dataset.choice;
        const wasClose = state.focused === state.close;
        state.rows.textContent = '';
        state.buttons = state.options.rows().map(row => {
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
        this._focus(state, (wasClose ? state.close : focused && state.buttons.find(button => button.dataset.choice === focused))
            || state.buttons[0]);
    }

    async _pick(state, invoker, row) {
        if (this.state !== state || state.closing || state.openingPicker || state.picker.root || !state.options.current()) return;
        this._focus(state, invoker);
        state.openingPicker = true;
        try {
            await state.picker.open(state.host, {
                ...row, value: row.initialValue ?? row.value, invoker, background: state.root,
                confirm: value => !state.closing && state.options.current() ? row.confirm(value) : { ok: false },
                onClose: () => {
                    if (state.closing) {
                        const delay = this.navigation.backRepairDelay?.() ?? 0;
                        if (delay) state.closeTimer = setTimeout(() => this._requestClose(state), delay);
                        else Promise.resolve().then(() => this._requestClose(state));
                    } else this.refresh();
                },
            });
        } catch {
            state.picker.destroy();
        } finally {
            state.openingPicker = false;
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
        if (state.picker.root) {
            state.picker.close(event);
            if (state.picker.root) state.picker.root.hidden = true;
        } else {
            state.picker.destroy();
            this._requestClose(state, event);
        }
        return true;
    }

    _requestClose(state, event) {
        if (this.state === state) this.navigation.requestBack(event);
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
