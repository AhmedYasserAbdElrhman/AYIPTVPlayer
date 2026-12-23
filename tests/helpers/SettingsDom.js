import assert from 'node:assert/strict';
import TemplateEngine from '../../src/utils/templateEngine.js';
import WebOSBackHandler from '../../src/utils/WebOSBackHandler.js';

export function fixture(t) {
    const listeners = new Map();
    const windowEvents = new Map();
    const doc = {
        documentElement: { lang: 'en' },
        addEventListener(type, listener) {
            if (!listeners.has(type)) listeners.set(type, new Set());
            listeners.get(type).add(listener);
        },
        removeEventListener(type, listener) { listeners.get(type)?.delete(listener); },
        createElement: tag => element(tag),
        dispatchEvent() {},
    };
    function element(tag = 'div') {
        const attrs = {};
        const events = new Map();
        const selectors = new Map();
        let content = '';
        return {
            children: [], dir: '', dataset: {}, classList: { add() {}, remove() {}, toggle() {} },
            style: { setProperty() {}, removeProperty() {} },
            get textContent() { return content; },
            set textContent(value) {
                content = value;
                this.children = [];
            },
            set innerHTML(value) {
                this.textContent = '';
                if (value === 'picker') this.firstElementChild = element();
            },
            querySelector(selector) {
                if (!selectors.has(selector)) {
                    const child = element();
                    this.append(child);
                    selectors.set(selector, child);
                }
                return selectors.get(selector);
            },
            append(...children) {
                for (const child of children) {
                    child.remove();
                    child.parent = this;
                    this.children.push(child);
                }
            },
            remove() {
                if (!this.parent) return;
                this.parent.children = this.parent.children.filter(child => child !== this);
                this.parent = null;
            },
            contains(child) { return this === child || this.children.some(node => node.contains(child)); },
            setAttribute(name, value) { attrs[name] = value; },
            removeAttribute(name) { delete attrs[name]; },
            getAttribute(name) { return attrs[name]; },
            matches(selector) { return tag === 'input' && selector.includes('input'); },
            addEventListener(type, listener) { events.set(type, listener); },
            removeEventListener(type) { events.delete(type); },
            dispatchEvent(event) { return events.get(event.type)?.(event); },
            blur() { doc.activeElement = undefined; },
            focus() {
                doc.activeElement = this;
                events.get('focus')?.();
                for (const listener of listeners.get('focusin') || []) listener({ target: this });
            },
            click() { events.get('click')?.(); },
        };
    }
    const saved = Object.fromEntries(['document', 'window', 'history', 'getComputedStyle', 'CustomEvent']
        .map(key => [key, globalThis[key]]));
    t.after(() => {
        WebOSBackHandler.uninstall();
        WebOSBackHandler.resetNavigation();
        for (const [key, value] of Object.entries(saved)) {
            if (value === undefined) delete globalThis[key];
            else globalThis[key] = value;
        }
    });
    const stack = [];
    const popEvents = [];
    let requests = 0;
    let index = -1;
    globalThis.document = doc;
    globalThis.window = {
        location: { href: 'https://synthetic.invalid/' },
        addEventListener(type, listener) { windowEvents.set(type, listener); },
        removeEventListener(type) { windowEvents.delete(type); },
    };
    globalThis.getComputedStyle = node => ({ direction: node.dir || 'ltr' });
    globalThis.CustomEvent = class { constructor(type, { detail }) { Object.assign(this, { type, detail }); } };
    globalThis.history = {
        get state() { return stack[index]; },
        pushState(state) { stack.splice(++index, stack.length, state); },
        back() { requests++; },
    };
    doc.dispatchEvent = event => popEvents.push(event.detail.state);
    WebOSBackHandler.install();
    function pop() {
        assert.ok(index >= 0);
        WebOSBackHandler._handleBackPressed(stack[--index]);
    }
    function key(key, properties) {
        const event = {
            key, preventDefault() { this.prevented = true; },
            stopImmediatePropagation() { this.stopped = true; },
            stopPropagation() { this.stopped = true; }, ...properties,
        };
        windowEvents.get('keydown')?.(event);
        if (event.stopped) return event;
        for (const listener of [...listeners.get('keydown') || []]) {
            listener(event);
            if (event.stopped) break;
        }
        return event;
    }
    t.mock.method(TemplateEngine, 'fetch', async path => path.includes('SettingPicker') ? 'picker' : 'page');
    return {
        doc, element, key, pop, popEvents, listeners, stack, requests: () => requests,
        forward() { WebOSBackHandler._handleBackPressed(stack[++index]); },
    };
}
