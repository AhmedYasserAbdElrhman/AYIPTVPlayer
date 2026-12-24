import { mapRemoteEvent } from '../../input/RemoteKeyMapper.js';
import { RemoteActions } from '../../input/RemoteActions.js';
import TemplateEngine from '../../utils/templateEngine.js';
import WebOSBackHandler from '../../utils/WebOSBackHandler.js';

const TEMPLATE = 'components/SettingPicker/SettingPicker.html';
const PREVIEW_TIME = 15_000;
const EDITOR = 'input:not([readonly]), textarea:not([readonly]), [contenteditable="true"]';

export function dismissEditing(root) {
    const active = document.activeElement;
    if (!root.contains(active) || !active?.matches(EDITOR)) {
        return false;
    }
    active.blur();
    return true;
}

export default class SettingPicker {
    constructor({ translate, navigation = WebOSBackHandler }) {
        this.t = translate;
        this.navigation = navigation;
        this.keydown = event => this._onKey(event);
        this.focusin = event => {
            if (this.root && !this.root.hidden && !this.root.contains(event.target)) this._focus(this.focused || this.cancel);
        };
    }

    /**
     * items: [{ value, label }]. detail can be a function read after the template loads.
     * Omit confirm for a read-only dialog with one dismiss action.
     * toggle and selected implement multi-selection. Arrows move focus without changing selection.
     * preview is synchronous and reversible. An optional sample element sits beside the dialog.
     * confirm returns { ok } or an outcome with effectStatus.
     * cancelPreview and onClose are called during teardown. The invoker is restored after popstate.
     */
    async open(host, options) {
        if (this.opening || this.root) return false;
        const pending = this.opening = {};
        const html = await TemplateEngine.fetch(TEMPLATE);
        if (this.opening !== pending) return false;
        this.opening = null;
        this.options = options;
        this.value = options.value;
        this.hasChoice = Boolean(options.items?.length);
        const wrapper = document.createElement('div');
        wrapper.innerHTML = html;
        this.root = wrapper.firstElementChild;
        this.root.dir = options.direction || getComputedStyle(options.background || host).direction;
        this.root.lang = options.background?.lang || document.documentElement.lang;
        const query = selector => this.root.querySelector(selector);
        query('#setting-picker-title').textContent = options.title;
        this.detail = query('#setting-picker-detail');
        this.detail.textContent = (typeof options.detail === 'function' ? options.detail() : options.detail) || '';
        if (options.scrollDetailLabel) {
            this.detail.classList.add('setting-picker__detail--scrollable');
            this.detail.setAttribute('role', 'region');
            this.detail.setAttribute('aria-label', options.scrollDetailLabel);
            this.detail.tabIndex = -1;
        }
        this.status = query('.setting-picker__status');
        this.choices = (options.items || []).map(({ label, value }) => {
            const button = this._button(label, () => {
                if (this._select(value) && options.actionChoices) this._confirm();
            });
            button.setAttribute('aria-pressed', String(options.selected ? options.selected(value) : value === this.value));
            query('.setting-picker__options').append(button);
            return { button, value };
        });
        const actions = query('.setting-picker__actions');
        this.cancel = this._button(options.cancelLabel || this.t(options.preview ? 'restore' : 'cancel'), () => this.close());
        this.keep = this._button(options.confirmLabel || this.t(this.hasChoice ? 'keep' : 'confirm'), () => this._confirm());
        this.buttons = [...this.choices.map(choice => choice.button), this.cancel];
        if (options.editor) {
            const edit = this._button(options.editorLabel, () => options.editor.focus());
            query('.setting-picker__options').append(edit, options.editor);
            this.buttons.unshift(edit);
        }
        if (options.scrollDetailLabel) this.buttons.unshift(this.detail);
        actions.append(this.cancel);
        if (!options.actionChoices && options.confirm) {
            this.buttons.push(this.keep);
            actions.append(this.keep);
        }
        if (options.requirePreview) this.keep.setAttribute('aria-disabled', 'true');
        if (options.preview && !options.noPreviewTimer) {
            const extend = this._button(this.t('extraTime'), () => this._startTimer(true));
            const noTimeout = this._button(this.t('noTimeout'), () => {
                this.noTimeout = true;
                this._startTimer();
            });
            actions.append(extend, noTimeout);
            this.buttons.push(extend, noTimeout);
        }
        this.unregister = this.navigation.pushLayer(() => this._dispose(true), () => this._dismissEditing());
        if (options.background) {
            this.previousInert = options.background.inert;
            options.background.inert = true;
            options.background.setAttribute('aria-hidden', 'true');
        }
        if (options.sample) this.root.append(options.sample);
        host.append(this.root);
        document.addEventListener('keydown', this.keydown, true);
        document.addEventListener('focusin', this.focusin);
        this._focus(this.choices.find(choice => choice.value === this.value)?.button ||
            (options.toggle ? this.choices[0]?.button : null) || this.cancel);
        return true;
    }

    _button(label, click) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'settings-control';
        button.textContent = label;
        button.addEventListener('click', () => {
            if (!this.root || this.closing || button.getAttribute('aria-disabled') === 'true') return;
            this._focus(button);
            click();
        });
        return button;
    }

    _focus(button) {
        this.focused = button;
        button.focus({ preventScroll: true });
        button.scrollIntoView?.({ block: 'nearest' });
    }

    _select(value) {
        if (this.busy || this.committed) return false;
        if (this.options.toggle) {
            this.options.toggle(value);
            for (const choice of this.choices) {
                choice.button.setAttribute('aria-pressed', String(this.options.selected(choice.value)));
            }
            return true;
        }
        if (this.options.preview && value !== this.value) {
            const result = this.options.preview(value);
            if (!result?.ok) {
                if (result?.unavailable) this.invalidatePreview(result.message, value);
                else this.status.textContent = result?.message || this.t('previewFailed');
                return false;
            }
            this.previewing = true;
            this.keep.removeAttribute('aria-disabled');
            this.status.textContent = '';
            this._startTimer();
        }
        this.value = value;
        for (const choice of this.choices) choice.button.setAttribute('aria-pressed', String(choice.value === value));
        this.keep.textContent = this.options.confirmLabel || this.t('keep');
        if (!this.previewing) this.status.textContent = '';
        return true;
    }

    _startTimer(extend = false) {
        clearTimeout(this.timer);
        if (extend && !this.noTimeout) this.duration = 30_000;
        if (!this.previewing) return;
        if (this.options.noPreviewTimer) return;
        if (!this.noTimeout) this.timer = setTimeout(() => this.close(), this.duration || PREVIEW_TIME);
        this.status.textContent = this.t(this.noTimeout ? 'previewUnlimited' : this.duration ? 'previewExtended' : 'previewTimed');
    }

    async _confirm() {
        if (this.busy || this.committed ||
            (this.options.requirePreview && !this.previewing)) return;
        this.busy = true;
        this.keep.setAttribute('aria-disabled', 'true');
        clearTimeout(this.timer);
        this.status.textContent = this.options.pendingLabel || this.t('saving');
        const root = this.root;
        let result;
        try {
            result = await this.options.confirm(this.value);
        } catch {
            result = { ok: false };
        }
        if (this.root !== root || this.closing) return;
        this.busy = false;
        if (!this.options.requirePreview) this.keep.removeAttribute('aria-disabled');
        if (result?.ok) {
            this.committed = true;
            this.close();
            return;
        }
        this.options.cancelPreview?.();
        this.previewing = false;
        if (this.options.requirePreview) {
            this.invalidatePreview(undefined, result?.unavailable ? this.value : undefined);
        }
        if (result?.reviewDetail) {
            this.detail.textContent = result.reviewDetail;
            this.status.textContent = '';
        } else {
            this.keep.textContent = this.options.confirmLabel || this.t('retry');
            this.status.textContent = result?.message || this.t(result?.error === 'conflict' ? 'conflict' : 'saveFailed');
        }
        this._focus(this.cancel);
    }

    _onKey(event) {
        if (!this.root) return;
        const action = mapRemoteEvent(event);
        const { UP, DOWN, LEFT, RIGHT, OK, BACK, OTHER } = RemoteActions;
        const tab = event.key === 'Tab';
        const editing = document.activeElement?.matches(EDITOR);
        if ((action === OTHER && !tab) || (editing && action !== BACK && !tab)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (this.closing) return;
        if (action === BACK) {
            if (!event.repeat) {
                if (this._dismissEditing()) this.navigation.expectEditorBack(event);
                else this.close(event);
            }
            return;
        }
        if (this.focused === this.detail && (action === UP || action === DOWN)) {
            const bottom = this.detail.scrollHeight - this.detail.clientHeight;
            const top = this.detail.scrollTop;
            const step = this.detail.clientHeight * 0.75;
            const next = Math.max(0, Math.min(bottom, top + (action === UP ? -step : step)));
            if (top !== next) {
                this.detail.scrollTop = next;
                return;
            }
        }
        if (action === OK) {
            if (event.repeat) return;
            const choice = this.choices.find(item => item.button === this.focused);
            if (choice) {
                if (this._select(choice.value) && this.options.confirmOnChoice !== false) this._confirm();
            } else this.focused?.click();
            return;
        }
        const rtl = getComputedStyle(this.root).direction === 'rtl';
        const vertical = action === UP || action === DOWN;
        if (!tab && !vertical && action !== LEFT && action !== RIGHT) return;
        const delta = (action === UP || action === (rtl ? RIGHT : LEFT) || tab && event.shiftKey) ? -1 : 1;
        const buttons = this.buttons.filter(button =>
            button.getAttribute('aria-disabled') !== 'true' &&
            (button !== this.detail || button.scrollHeight > button.clientHeight));
        const index = buttons.indexOf(this.focused);
        const next = index + delta;
        const target = tab ? buttons[(next + buttons.length) % buttons.length] : buttons[next];
        if (!target) return;
        this._focus(target);
        const choice = this.choices.find(item => item.button === target);
        if (choice && !tab && !this.options.toggle) this._select(choice.value);
    }

    _dismissEditing() {
        if (!dismissEditing(this.root)) return false;
        this._focus(this.focused || this.cancel);
        return true;
    }

    close(event) {
        if (!this.root || this.closing) return;
        this.closing = true;
        if (!this.committed) this.options.onCancel?.();
        this._cancelPreview();
        this.navigation.requestBack(event);
    }

    _cancelPreview() {
        clearTimeout(this.timer);
        if (this.previewing && !this.committed) this.options.cancelPreview?.();
        this.previewing = false;
    }

    invalidatePreview(message, unavailableValue) {
        if (!this.root || this.closing) return;
        this.previewing = false;
        this.value = undefined;
        if (this.options.requirePreview) this.keep.setAttribute('aria-disabled', 'true');
        for (const { button, value } of this.choices) {
            button.setAttribute('aria-pressed', 'false');
            if (value === unavailableValue) button.setAttribute('aria-disabled', 'true');
        }
        const focused = document.activeElement;
        if (focused?.getAttribute('aria-disabled') === 'true') {
            this._focus(this.choices.find(({ button }) => button.getAttribute('aria-disabled') !== 'true')?.button ||
                this.cancel);
        }
        if (message) this.status.textContent = message;
    }

    onBackground() {
        if (this.previewing && !this.committed) this.close();
    }

    destroy() {
        this.opening = null;
        this._dispose(false);
    }

    _dispose(restoreFocus) {
        if (!this.root) return;
        this._cancelPreview();
        this.unregister();
        document.removeEventListener('keydown', this.keydown, true);
        document.removeEventListener('focusin', this.focusin);
        this.root.remove();
        this.root = null;
        this.focused = null;
        this.closing = false;
        this.busy = false;
        this.committed = false;
        this.noTimeout = false;
        this.duration = undefined;
        const { invoker, background, onClose, onDispose } = this.options;
        this.options = null;
        if (background) {
            background.inert = this.previousInert;
            background.removeAttribute('aria-hidden');
        }
        onDispose?.();
        if (restoreFocus) {
            if (!background?.hidden) invoker?.focus({ preventScroll: true });
            onClose?.();
        }
    }
}
