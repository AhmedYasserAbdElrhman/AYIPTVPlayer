import { PAGES } from '../../config/AppConstants.js';
import SettingPicker, { dismissEditing } from '../../components/SettingPicker/SettingPicker.js';
import { RemoteActions } from '../../input/RemoteActions.js';
import { mapRemoteEvent } from '../../input/RemoteKeyMapper.js';
import TemplateEngine from '../../utils/templateEngine.js';
import WebOSBackHandler from '../../utils/WebOSBackHandler.js';

const CONTRAST = 'appearance.highContrast';
const SECTION_ORDER = ['appearance', 'typography', 'accessibility', 'locale', 'player', 'live',
    'media', 'library', 'guide', 'notifications', 'privacy', 'account', 'network', 'about'];
const TEXT = {
    settings: ['Settings', 'الإعدادات'],
    sections: ['Settings sections', 'أقسام الإعدادات'],
    done: ['Done', 'تم'],
    'section.appearance': ['Appearance', 'المظهر'],
    'settings.appearance.highContrast.name': ['High contrast', 'تباين عالٍ'],
    'settings.appearance.highContrast.help': [
        'Brighter secondary text and stronger focus outlines.',
        'نص ثانوي أكثر سطوعًا وإطار أوضح للعنصر المحدد.',
    ],
    on: ['On', 'تشغيل'], off: ['Off', 'إيقاف'], cancel: ['Cancel', 'إلغاء'],
    keep: ['Keep', 'احتفاظ'], restore: ['Restore', 'استعادة'], confirm: ['Confirm', 'تأكيد'],
    retry: ['Retry', 'إعادة المحاولة'], extraTime: ['More time', 'وقت إضافي'],
    noTimeout: ['No timeout', 'بلا مؤقت'], saving: ['Saving…', 'جارٍ الحفظ…'],
    previewTimed: ['Temporary preview · restores after 15 seconds.', 'معاينة مؤقتة · تتم الاستعادة بعد ١٥ ثانية.'],
    previewExtended: ['Temporary preview · restores after 30 seconds.', 'معاينة مؤقتة · تتم الاستعادة بعد ٣٠ ثانية.'],
    previewUnlimited: ['Temporary preview · choose Keep or Restore.', 'معاينة مؤقتة · اختر الاحتفاظ أو الاستعادة.'],
    previewFailed: ['Preview unavailable.', 'المعاينة غير متاحة.'],
    saveFailed: ['Could not save. Try again.', 'تعذّر الحفظ. حاول مجددًا.'],
    conflict: ['Settings changed. Review the current value and try again.', 'تغيّرت الإعدادات. راجع القيمة الحالية وحاول مجددًا.'],
    effectFailed: ['Saved. The change could not be applied.', 'تم الحفظ. تعذّر تطبيق التغيير.'],
    retryEffect: ['Retry applying', 'إعادة محاولة التطبيق'],
    next: ['Saved for next use', 'محفوظ للاستخدام التالي'],
    unavailable: ['Settings are currently unavailable.', 'الإعدادات غير متاحة حاليًا.'],
};

function defaultTranslate(key, language) {
    return TEXT[key]?.[language.startsWith('ar') ? 1 : 0];
}

export default class SettingsPage {
    static PAGE_ID = PAGES.SETTINGS;

    constructor({ reader, writer, applyAppearance, translate = defaultTranslate, navigation = WebOSBackHandler }) {
        this.reader = reader;
        this.writer = writer;
        this.applyAppearance = applyAppearance;
        this.translate = translate;
        this.navigation = navigation;
        this.rowMemory = new Map();
        this.keydown = event => this._onKey(event);
        this.t = (key, fallback = key) => this.translate(key, this.language) ?? fallback;
    }

    async mount(container) {
        this.container = container;
        this.unwatchPage = this.navigation.watchPage(() => this.dismissKeyboard());
        this.language = document.documentElement.lang || 'en';
        await TemplateEngine.load('pages/settings/settings.html', container, () => this.container === container);
        if (this.container !== container) return;
        this.root = container.querySelector('.settings-page');
        this.root.lang = this.language;
        if (this.language.startsWith('ar')) this.root.dir = 'rtl';
        const query = selector => this.root.querySelector(selector);
        query('#settings-title').textContent = this.t('settings');
        this.rail = query('.settings-page__rail');
        this.rail.setAttribute('aria-label', this.t('sections'));
        this.done = query('.settings-page__done');
        this.done.textContent = this.t('done');
        this.done.addEventListener('click', () => this._back());
        this.heading = query('#settings-section-title');
        this.rows = query('.settings-page__rows');
        this.status = query('.settings-page__status');
        this.picker = new SettingPicker({ translate: this.t, navigation: this.navigation });
        this.unsubscribe = this.reader?.subscribe(() => {
            this.applyAppearance?.();
            if (!this.busy && !this.picker.root) this.refresh();
        });
        this.refresh();
        document.addEventListener('keydown', this.keydown, true);
    }

    refresh() {
        if (!this.root) return;
        const focused = document.activeElement;
        const railFocus = this.sectionButtons?.includes(focused);
        const restoreFocus = !this.sectionButtons || this.root.contains(focused);
        const previous = this.sections?.findIndex(section => section.id === this.section) ?? 0;
        const snapshot = this.reader?.getSnapshot();
        this.snapshot = snapshot;
        const sections = [...(this.reader?.listSections() || [])];
        const order = id => {
            const index = SECTION_ORDER.indexOf(id);
            return index < 0 ? SECTION_ORDER.length : index;
        };
        sections.sort((a, b) => order(a.id) - order(b.id));
        this.sections = sections;
        this.section = sections.some(section => section.id === this.section) ? this.section :
            sections[Math.max(0, Math.min(previous, sections.length - 1))]?.id;

        this.rail.textContent = '';
        this.sectionButtons = sections.map(({ id }) => {
            const title = this.t('section.' + id, id);
            const button = this._button(title, () => this._selectSection(id));
            if (id === this.section) button.setAttribute('aria-current', 'true');
            this.rail.append(button);
            return button;
        });
        this.rail.append(this.done);
        this.heading.textContent = this.section ? this.t('section.' + this.section, this.section) : '';
        this._renderRows();
        if (restoreFocus) {
            const sectionIndex = sections.findIndex(s => s.id === this.section);
            const target = focused === this.done ? this.done :
                railFocus ? this.sectionButtons[sectionIndex] : this.rowButtons[this.rowIndex];
            this._focus(target || this.done);
        }
    }

    _selectSection(id) {
        if (this.section === id) return;
        const previous = this.sections.findIndex(section => section.id === this.section);
        const next = this.sections.findIndex(section => section.id === id);
        this.sectionButtons[previous]?.removeAttribute('aria-current');
        this.sectionButtons[next].setAttribute('aria-current', 'true');
        this.section = id;
        this.heading.textContent = this.t('section.' + id, id);
        this._renderRows();
        this._focus(this.sectionButtons[next]);
    }

    _renderRows() {
        const items = this.sections.find(section => section.id === this.section)?.items || [];
        const remembered = this.rowMemory.get(this.section);
        const target = remembered?.id ?? (!remembered ? CONTRAST : undefined);
        const match = items.findIndex(item => item.id === target);
        this.rowIndex = match >= 0 ? match : Math.min(remembered?.index ?? 0, Math.max(0, items.length - 1));
        this.rows.textContent = '';
        this.rowButtons = items.map((item, index) => {
            const value = this.snapshot.effective[item.id];
            const title = this.t(item.nameKey, item.id);
            const help = this.t(item.helpKey, '');
            const button = this._button('', () => this._activate(item, button, title, help));
            button.classList.add('settings-page__row');
            button.addEventListener('focus', () => {
                this.rowIndex = index;
                this.rowMemory.set(this.section, { id: item.id, index });
            });
            const copy = document.createElement('span');
            copy.className = 'settings-page__copy';
            const label = document.createElement('span');
            label.textContent = title;
            const description = document.createElement('small');
            description.textContent = help;
            copy.append(label, description);
            const state = document.createElement('span');
            state.className = 'settings-page__value';
            state.textContent = this._value(item, value);
            if (this.snapshot.pending?.includes(item.id)) {
                state.textContent += ' · ' + this.t('next') + ' · ' + this._value(item, this.snapshot.saved[item.id] ?? item.defaultValue);
            }
            if (item.control === 'toggle') button.setAttribute('aria-pressed', String(value));
            button.append(copy, state);
            this.rows.append(button);
            return button;
        });
        this.status.textContent = items.length ? '' : this.t('unavailable');
        this.retry = null;
        if (this.failedEffect) this._showEffectRetry();
    }

    _button(label, click) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'settings-control';
        button.textContent = label;
        button.addEventListener('click', click);
        return button;
    }

    _value(item, value) {
        return typeof value === 'boolean' ? this.t(value ? 'on' : 'off') :
            this.t('settings.' + item.id + '.value.' + value, String(value));
    }

    _focus(button) {
        if (!button) return;
        button.focus({ preventScroll: true });
        button.scrollIntoView?.({ block: 'nearest' });
    }

    _back(event) {
        if (this.dismissKeyboard()) {
            this.navigation.expectEditorBack(event);
            return;
        }
        if (this.picker.opening) this.picker.destroy();
        this.backRequested = true;
        this.navigation.requestBack(event);
    }

    dismissKeyboard() {
        if (!this.root || !dismissEditing(this.root)) return false;
        this._focus(this.rowButtons[this.rowIndex] || this.done);
        return true;
    }

    _onKey(event) {
        if (this.picker.root) return;
        const action = mapRemoteEvent(event);
        const { BACK, OK, LEFT, RIGHT, UP, DOWN } = RemoteActions;
        if (![BACK, OK, LEFT, RIGHT, UP, DOWN].includes(action)) return;
        const active = document.activeElement;
        if (action !== BACK && active?.matches('input, textarea, [contenteditable="true"]')) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (action === BACK) {
            if (!event.repeat) this._back(event);
            return;
        }
        if (this.picker.opening || this.backRequested) return;
        if (action === OK) {
            if (!event.repeat) {
                if (this.root.contains(active)) active.click();
                else this._focus(this.rowButtons[this.rowIndex] || this.done);
            }
            return;
        }
        const rail = [...this.sectionButtons, this.done];
        const pane = this.retry ? [...this.rowButtons, this.retry] : this.rowButtons;
        const inRail = rail.includes(active);
        const toPane = getComputedStyle(this.root).direction === 'rtl' ? LEFT : RIGHT;
        if (!this.root.contains(active)) this._focus(this.rowButtons[this.rowIndex] || this.done);
        else if (inRail && action === toPane) this._focus(pane[this.rowIndex]);
        else if (!inRail && action === (toPane === LEFT ? RIGHT : LEFT)) {
            this._focus(this.sectionButtons[this.sections.findIndex(s => s.id === this.section)] || this.done);
        } else if (action === UP || action === DOWN) {
            const buttons = inRail ? rail : pane;
            const target = buttons[buttons.indexOf(active) + (action === UP ? -1 : 1)];
            this._focus(target);
            const section = this.sections[this.sectionButtons.indexOf(target)];
            if (inRail && section) this._selectSection(section.id);
        }
    }

    _request(item, value, snapshot = this.reader.getSnapshot()) {
        return { scope: item.owner, expectedRevision: snapshot.revisions[item.owner], values: { [item.id]: value } };
    }

    async _activate(item, button, title, help) {
        if (this.backRequested || this.busy || this.picker.root || this.picker.opening) return;
        const snapshot = this.reader.getSnapshot();
        if (!snapshot.ready) return;
        if (item.control === 'toggle') {
            this.busy = true;
            const result = await this._commit(this._request(item, !snapshot.effective[item.id], snapshot));
            if (!this.root) return;
            this.busy = false;
            this.refresh();
            if (!result.ok) this.status.textContent = this.t(result.error === 'conflict' ? 'conflict' : 'saveFailed');
            return;
        }
        let base = snapshot;
        await this.openPicker({
            title, detail: help, invoker: button,
            items: item.allowed.map(value => ({ value, label: this._value(item, value) })),
            value: snapshot.saved[item.id] ?? item.defaultValue,
            preview: item.effectiveAt === 'now' ? value => {
                const result = this.writer.preview(this._request(item, value, base));
                this.applyAppearance?.();
                return result;
            } : undefined,
            cancelPreview: () => {
                this.writer.cancelPreview();
                this.applyAppearance?.();
            },
            confirm: async value => {
                const result = await this._commit(this._request(item, value, base));
                if (result.error === 'conflict') base = this.reader.getSnapshot();
                return result;
            },
        });
    }

    async openPicker(options) {
        try {
            return await this.picker.open(this.container, {
                background: this.root, ...options,
                onClose: () => {
                    this.refresh();
                    options.onClose?.();
                },
            });
        } catch {
            this.picker.destroy();
            if (this.root) this.status.textContent = this.t('unavailable');
            return false;
        }
    }

    async _commit(request) {
        let result;
        try { result = await this.writer.commit(request); }
        catch { result = { ok: false }; }
        if (result.ok || this.root) this.applyAppearance?.();
        if (this.root) {
            if (result.ok) this.failedEffect = ['failed', 'rollback-failed'].includes(result.effectStatus);
        }
        return result;
    }

    _showEffectRetry() {
        this.status.textContent = this.t('effectFailed');
        this.retry = this._button(this.t('retryEffect'), () => {
            this.writer.retryEffects();
            if (this.reader.getSnapshot().effectStatus === 'applied') {
                this.failedEffect = false;
                this.applyAppearance?.();
                this.refresh();
            }
        });
        this.rows.append(this.retry);
    }

    onBackground() {
        this.picker?.onBackground();
    }

    destroy() {
        document.removeEventListener('keydown', this.keydown, true);
        this.unsubscribe?.();
        this.unwatchPage?.();
        this.picker?.destroy();
        if (this.container) this.container.innerHTML = '';
        this.container = null;
        this.root = null;
    }
}
