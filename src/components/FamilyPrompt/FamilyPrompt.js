import { familyText as t } from '../../i18n/FamilyText.js';
import { mapRemoteEvent } from '../../input/RemoteKeyMapper.js';
import { RemoteActions } from '../../input/RemoteActions.js';

function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
}

/** One transient History layer. Proof entry stays in the dialog closure. */
export default class FamilyPrompt {
    constructor(navigation) {
        this.navigation = navigation;
    }

    open({ title, help, invoker, action, recovery = false, display, verify }) {
        if (this.closeLayer || document.hidden || this.navigation.backRepairDelay?.()) return Promise.resolve(undefined);
        return new Promise(resolve => {
            const restore = invoker ?? document.activeElement;
            const root = element('div', 'family-dialog');
            const panel = element('section', 'family-dialog__panel');
            panel.setAttribute('role', 'dialog');
            panel.setAttribute('aria-modal', 'true');
            panel.setAttribute('aria-label', title);
            root.append(panel);
            panel.append(element('h2', '', title), element('p', 'family-dialog__help', help));
            const value = element('output', 'family-dialog__value');
            value.dir = 'ltr';
            const status = element('div', 'family-dialog__status');
            status.setAttribute('role', 'status');
            const keys = element('div', 'family-dialog__keys');
            const actions = element('div', 'family-dialog__actions');
            panel.append(value, status, keys, actions);
            let secret = '';
            let result;
            let closed = false;
            let busy = false;
            let closing = false;
            const max = recovery ? 32 : 4;
            const button = (where, label, run) => {
                const node = element('button', '', label);
                node.type = 'button';
                node.addEventListener('click', run);
                where.append(node);
                return node;
            };
            const paint = () => { value.textContent = display ?? ('●'.repeat(secret.length) + '○'.repeat(max - secret.length)); };
            const append = character => {
                if (busy || closing || secret.length === max) return;
                secret += character;
                paint();
            };
            const remove = () => {
                if (busy || closing) return;
                secret = secret.slice(0, -1);
                paint();
            };
            const close = event => {
                if (closing) return;
                closing = true;
                secret = '';
                value.textContent = '';
                this.navigation.requestBack(event);
            };
            const submit = async () => {
                if (busy || closing) return;
                if (display && !verify) {
                    close();
                    return;
                }
                if (!display && secret.length !== max) {
                    status.textContent = t('invalid');
                    return;
                }
                if (!verify) {
                    result = secret;
                    close();
                    return;
                }
                busy = true;
                status.textContent = t('busy');
                const input = secret;
                secret = '';
                if (!display) paint();
                let response;
                try { response = await verify(input, () => !closed && !closing && !document.hidden); }
                catch { response = { ok: false, code: 'unavailable' }; }
                busy = false;
                if (closed || closing) return;
                if (response.ok) {
                    result = response;
                    close();
                } else status.textContent = t(response.code) ?? t('unavailable');
            };
            const keypad = [];
            if (!display) {
                for (const character of recovery ? '0123456789ABCDEF' : '1234567890') {
                    keypad.push(button(keys, character, () => append(character)));
                }
                const erase = button(keys, '⌫', remove);
                erase.setAttribute('aria-label', t(recovery ? 'clearCharacter' : 'clear'));
                keypad.push(erase);
            }
            const cancel = (!display || verify) && button(actions, t('cancel'), () => close());
            const confirm = button(actions, action ?? t('submit'), submit);
            const switchProof = !display && !recovery && action && button(actions, t('otherProof'), () => {
                if (!busy && !closing) {
                    result = { recovery: true };
                    close();
                }
            });
            const actionButtons = [cancel, confirm, switchProof].filter(Boolean);
            const allButtons = [...keypad, ...actionButtons];
            const keydown = event => {
                const route = mapRemoteEvent(event);
                const { BACK, OK, UP, DOWN, LEFT, RIGHT } = RemoteActions;
                const code = event.keyCode;
                const key = event.key === 'Unidentified' && code >= 48 && code <= 57
                    ? String(code - 48) : String(event.key).toUpperCase();
                const typed = !display && (recovery ? /^[0-9A-F]$/ : /^[0-9]$/).test(key);
                if (!typed && route === RemoteActions.OTHER && event.key !== 'Backspace' && event.key !== 'Tab') return;
                event.preventDefault();
                event.stopImmediatePropagation();
                if (closing) return;
                if (event.repeat && (route === OK || route === BACK || typed)) return;
                if (route === BACK) return close(event);
                if (typed) return append(key);
                if (event.key === 'Backspace') return remove();
                const index = Math.max(0, allButtons.indexOf(document.activeElement));
                if (route === OK) return allButtons[index].click();
                if (event.key === 'Tab') {
                    return allButtons[(index + (event.shiftKey ? allButtons.length - 1 : 1)) % allButtons.length].focus();
                }
                const fromKeys = index < keypad.length;
                const rtl = !fromKeys && document.documentElement.lang?.startsWith('ar');
                const delta = (route === RIGHT ? 1 : -1) * (rtl ? -1 : 1);
                let next = index;
                if (route === UP && fromKeys) next = Math.max(0, index - 4);
                if (route === UP && !fromKeys && keypad.length) next = keypad.length - 1;
                if (route === DOWN && fromKeys) next = index + 4 < keypad.length ? index + 4 : keypad.length;
                if (route === RIGHT || route === LEFT) {
                    const low = fromKeys ? Math.floor(index / 4) * 4 : keypad.length;
                    const high = fromKeys ? Math.min(low + 3, keypad.length - 1) : allButtons.length - 1;
                    next = Math.min(high, Math.max(low, index + delta));
                }
                allButtons[next]?.focus();
            };
            let unregister;
            const finish = () => {
                if (closed) return;
                closed = true;
                secret = '';
                value.textContent = '';
                this.closeLayer = null;
                unregister?.();
                root.remove();
                window.removeEventListener('keydown', keydown, true);
                if (restore?.isConnected && !document.hidden) restore.focus();
                resolve(result);
                result = undefined;
            };
            this.closeLayer = ({ history = true } = {}) => {
                result = undefined;
                if (history) close();
                else finish();
            };
            unregister = this.navigation.pushLayer(finish);
            paint();
            document.body.append(root);
            window.addEventListener('keydown', keydown, true);
            (cancel || confirm).focus();
        });
    }

    cancel(options) { this.closeLayer?.(options); }
}
