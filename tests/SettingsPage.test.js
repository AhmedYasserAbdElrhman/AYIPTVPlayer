import test from 'node:test';
import assert from 'node:assert/strict';
import SettingsPage from '../src/pages/settings/SettingsPage.js';
import { PAGES } from '../src/config/AppConstants.js';
import { createCatalog } from '../src/settings/domain/definitions.js';

import SettingPicker from '../src/components/SettingPicker/SettingPicker.js';
import TemplateEngine from '../src/utils/templateEngine.js';
import WebOSBackHandler from '../src/utils/WebOSBackHandler.js';

test('Settings is a dedicated page with the App route ID', () => {
    assert.equal(SettingsPage.PAGE_ID, 'settings');
    assert.equal(SettingsPage.PAGE_ID, PAGES.SETTINGS);
});

function fixture(t) {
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
            children: [], dir: '', classList: { add() {} },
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
            stopImmediatePropagation() { this.stopped = true; }, ...properties,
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

function item(id, extra = {}) {
    return {
        id, owner: 'appearance', allowed: [false, true], control: 'toggle',
        effectiveAt: 'now', nameKey: 'settings.' + id + '.name',
        helpKey: 'settings.' + id + '.help', ...extra,
    };
}

test('sections render one pane, remember rows, reconcile removal and mirror arrows in RTL', async t => {
    const { doc, element, key } = fixture(t);
    doc.documentElement.lang = 'ar';
    const contrast = item('appearance.highContrast');
    const sample = item('appearance.sample');
    let sections = [
        { id: 'appearance', items: [sample, contrast, item('appearance.third')] },
        { id: 'player', items: [item('player.example')] },
    ];
    const reader = {
        listSections: () => sections,
        getSnapshot: () => ({ ready: true, effective: {}, saved: {} }),
        subscribe: () => () => {},
    };
    const page = new SettingsPage({ reader, writer: {} });
    await page.mount(element());
    assert.equal(page.root.dir, 'rtl');
    assert.equal(doc.activeElement, page.rowButtons[1]);
    assert.equal(page.rows.children.length, 3);
    key('ArrowRight');
    assert.equal(doc.activeElement, page.sectionButtons[0]);
    key('ArrowDown');
    assert.equal(page.section, 'player');
    assert.equal(page.rows.children.length, 1);
    key('ArrowLeft');
    assert.equal(doc.activeElement, page.rowButtons[0]);
    key('ArrowDown');
    assert.equal(doc.activeElement, page.rowButtons[0]);
    key('ArrowRight');
    key('ArrowUp');
    key('ArrowLeft');
    assert.equal(doc.activeElement, page.rowButtons[1]);

    sections = [{ id: 'appearance', items: [sample, item('appearance.third')] }];
    page.refresh();
    assert.equal(doc.activeElement, page.rowButtons[1]);
    page.destroy();
});

test('Settings and a choice picker unwind 20 visits with balanced listeners and no per-arrow entries', async t => {
    const f = fixture(t);
    const contrast = item('appearance.highContrast');
    const choice = item('appearance.seconds', { allowed: [4, 12], defaultValue: 4, control: 'choice' });
    const operations = [];
    const subscribers = new Set();
    let effective = { [contrast.id]: false, [choice.id]: 4 };
    let saved = { ...effective };
    let revision = 0;
    const reader = {
        listSections: () => [{ id: 'appearance', items: [contrast, choice] }],
        getSnapshot: () => ({ ready: true, effective, saved, revisions: { appearance: revision } }),
        subscribe(listener) { subscribers.add(listener); return () => subscribers.delete(listener); },
    };
    const writer = {
        preview({ values }) {
            operations.push('preview');
            effective = { ...saved, ...values };
            return { ok: true };
        },
        cancelPreview() { effective = saved; },
        async commit({ expectedRevision, values }) {
            assert.equal(expectedRevision, revision++);
            operations.push('commit');
            saved = effective = { ...effective, ...values };
            for (const listener of subscribers) listener();
            return { ok: true, effectStatus: 'applied' };
        },
    };
    WebOSBackHandler.pushPageState(PAGES.HOME);
    for (let i = 0; i < 20; i++) {
        WebOSBackHandler.pushPageState(PAGES.SETTINGS);
        const page = new SettingsPage({ reader, writer });
        await page.mount(f.element());
        f.key('Enter');
        f.key('Enter', { repeat: true });
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(saved[contrast.id], i % 2 === 0);
        f.key('ArrowDown');
        f.key('Enter');
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(f.stack.length, 3);
        assert.equal(f.doc.activeElement, page.picker.choices[0].button);
        f.key('ArrowDown');
        assert.equal(effective[choice.id], 12);
        assert.equal(f.stack.length, 3);
        if (i % 3 === 0) f.key('Escape');
        if (i % 3 === 1) f.key('Unidentified', { keyCode: 461 });
        f.pop();
        assert.equal(f.popEvents.length, i);
        assert.equal(effective[choice.id], 4);
        assert.equal(f.doc.activeElement, page.rowButtons[1]);
        page.done.click();
        f.pop();
        assert.equal(f.popEvents.at(-1).page, PAGES.HOME);
        page.destroy();
        assert.equal(f.listeners.get('keydown').size, 0);
        assert.equal(f.listeners.get('focusin').size, 0);
        assert.equal(subscribers.size, 0);
    }
    assert.equal(operations.filter(action => action === 'commit').length, 20);
    assert.equal(f.requests(), 27);
});

test('picker defaults to Cancel, traps focus, recovers from failure and closes once over fullscreen', async t => {
    const f = fixture(t);
    WebOSBackHandler.pushPageState(PAGES.LIVETV, { fullscreen: true });
    const host = f.element();
    const background = f.element();
    const invoker = f.element('button');
    host.append(background);
    background.append(invoker);
    let attempts = 0;
    let finish;
    const picker = new SettingPicker({ translate: key => key });
    await picker.open(host, {
        title: 'Clear local test cache', detail: 'This device · 2 cached images',
        confirm: () => {
            attempts++;
            return new Promise(resolve => { finish = resolve; });
        }, background, invoker,
    });
    assert.equal(f.doc.activeElement, picker.cancel);
    invoker.focus();
    assert.equal(f.doc.activeElement, picker.cancel);
    f.key('Tab', { shiftKey: true });
    assert.equal(f.doc.activeElement, picker.keep);
    f.key('Enter');
    f.key('Enter', { repeat: true });
    picker.keep.click();
    assert.equal(attempts, 1);
    finish({ ok: false });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(f.doc.activeElement, picker.cancel);
    assert.equal(picker.keep.textContent, 'retry');

    // A History-only Back first dismisses an exposed editing control.
    const field = f.element('input');
    picker.root.append(field);
    field.focus();
    f.pop();
    assert.ok(picker.root);
    assert.equal(f.doc.activeElement, picker.cancel);

    picker.keep.click();
    assert.equal(attempts, 2);
    f.key('Escape');
    f.key('Escape');
    assert.equal(f.requests(), 1);
    assert.ok(picker.root);
    f.pop();
    assert.equal(f.popEvents.length, 0);
    assert.equal(history.state.fullscreen, true);
    assert.equal(f.doc.activeElement, invoker);
    finish({ ok: true });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(f.requests(), 1);
});

test('key-only native Back requests one history traversal after its delivery window', async t => {
    const f = fixture(t);
    WebOSBackHandler.pushPageState(PAGES.PLAYER);
    const picker = new SettingPicker({ translate: key => key });
    await picker.open(f.element(), { title: 'Synthetic action', confirm: () => ({ ok: true }) });
    f.key('Unidentified', { keyCode: 461 });
    f.key('Unidentified', { keyCode: 461, repeat: true });
    assert.equal(f.requests(), 0);
    await new Promise(resolve => setTimeout(resolve, 125));
    assert.equal(f.requests(), 1);
    assert.ok(picker.root);
    f.pop();
    assert.equal(picker.root, null);
    assert.equal(history.state.page, PAGES.PLAYER);
    assert.equal(f.popEvents.length, 0);
});

test('a preview can be extended, made untimed, cancelled by hiding, or confirmed once', async t => {
    const f = fixture(t);
    const timers = new Map();
    let nextTimer = 0;
    t.mock.method(globalThis, 'setTimeout', (callback, delay) => {
        timers.set(++nextTimer, { callback, delay });
        return nextTimer;
    });
    t.mock.method(globalThis, 'clearTimeout', id => timers.delete(id));
    WebOSBackHandler.pushPageState(PAGES.SETTINGS);
    const picker = new SettingPicker({ translate: key => key });
    let preview;
    let saved = 4;
    const options = {
        title: 'Synthetic duration',
        items: [{ label: '4 s', value: 4 }, { label: '12 s', value: 12 }],
        value: saved,
        preview: value => {
            preview = value;
            return { ok: true };
        },
        cancelPreview() { preview = undefined; },
        confirm(value) {
            saved = value;
            preview = undefined;
            return { ok: true };
        },
    };
    await picker.open(f.element(), options);
    f.key('ArrowDown');
    assert.equal(preview, 12);
    assert.equal([...timers.values()][0].delay, 15_000);
    picker.buttons.at(-2).click();
    assert.equal([...timers.values()][0].delay, 30_000);
    picker.buttons.at(-1).click();
    assert.equal(timers.size, 0);
    picker.onBackground();
    assert.equal(preview, undefined);
    f.pop();
    assert.equal(saved, 4);

    await picker.open(f.element(), options);
    f.key('ArrowDown');
    f.key('Enter');
    f.key('Enter', { repeat: true });
    await Promise.resolve();
    assert.equal(saved, 12);
    assert.equal(preview, undefined);
    assert.equal(timers.size, 0);
    f.pop();
    assert.equal(f.requests(), 2);
});

test('history-first Back consumes its paired native key before playback sees it', async t => {
    const f = fixture(t);
    WebOSBackHandler.pushPageState(PAGES.PLAYER);
    let underlying = 0;
    f.doc.addEventListener('keydown', () => underlying++);
    const picker = new SettingPicker({ translate: key => key });
    await picker.open(f.element(), { title: 'Synthetic action', confirm: () => ({ ok: true }) });
    f.pop();
    assert.equal(picker.root, null);
    f.key('Unidentified', { keyCode: 461 });
    assert.equal(underlying, 0);
    assert.equal(f.popEvents.length, 0);
});

test('an editor key and its native pop dismiss the editor and preserve the picker', async t => {
    const f = fixture(t);
    WebOSBackHandler.pushPageState(PAGES.SETTINGS);
    const picker = new SettingPicker({ translate: key => key });
    await picker.open(f.element(), { title: 'Synthetic action', confirm: () => ({ ok: true }) });
    const input = f.element('input');
    picker.root.append(input);
    input.focus();
    f.key('Unidentified', { keyCode: 461 });
    assert.equal(f.doc.activeElement, picker.cancel);
    f.pop();
    assert.ok(picker.root);
    assert.equal(f.popEvents.length, 0);
});

test('late platform pop after a native key fallback leaves the player mounted', async t => {
    const f = fixture(t);
    WebOSBackHandler.pushPageState(PAGES.HOME);
    WebOSBackHandler.pushPageState(PAGES.PLAYER);
    const picker = new SettingPicker({ translate: key => key });
    await picker.open(f.element(), { title: 'Synthetic action', confirm: () => ({ ok: true }) });
    f.key('Unidentified', { keyCode: 461 });
    await new Promise(resolve => setTimeout(resolve, 125));
    assert.equal(f.requests(), 1);
    f.pop();
    f.pop();
    assert.equal(history.state.page, PAGES.PLAYER);
    assert.equal(f.popEvents.length, 0);
    f.key('Escape');
    f.pop();
    assert.equal(f.popEvents.at(-1).page, PAGES.HOME);
});

test('Forward skips a retired picker entry without dispatching it to the App', async t => {
    const f = fixture(t);
    WebOSBackHandler.pushPageState(PAGES.HOME);
    WebOSBackHandler.pushPageState(PAGES.SETTINGS);
    const picker = new SettingPicker({ translate: key => key });
    await picker.open(f.element(), { title: 'Synthetic action', confirm: () => ({ ok: true }) });
    picker.cancel.click();
    f.pop();
    assert.equal(f.requests(), 1);
    f.forward();
    assert.equal(f.requests(), 2);
    f.pop();
    assert.equal(history.state.page, PAGES.SETTINGS);
    assert.equal(f.popEvents.length, 0);
    f.pop();
    assert.equal(f.popEvents.at(-1).page, PAGES.HOME);
    f.forward();
    assert.equal(f.popEvents.at(-1).page, PAGES.SETTINGS);
});

test('Arabic appearance sample uses mixed-script copy and Back restores the standard size', async t => {
    const { doc, element, key, pop } = fixture(t);
    const { createSettingsBridge } = await import('../src/integrations/settings/SettingsBridge.js');
    const { appearanceCapabilities } = await import('../src/integrations/settings/AppearanceAdapter.js');
    doc.documentElement.lang = 'ar';
    const bridge = createSettingsBridge({
        session: { ownerId: 'sample-test-owner', styleId: 'sample-test-style', generation: 1 },
        isCurrent: () => true, storage: { getItem: () => null },
        capabilities: appearanceCapabilities,
    });
    await bridge.initialize();
    const page = new SettingsPage(bridge);
    await page.mount(element());
    key('ArrowRight');
    key('ArrowDown');
    assert.equal(page.section, 'typography');
    key('ArrowLeft');
    key('Enter');
    await new Promise(resolve => setImmediate(resolve));
    assert.match(page.picker.choices[2].button.textContent, /١٣٠/);
    assert.equal(page.picker.root.dir, 'rtl');
    const sample = page.picker.root.children.find(child => child.className === 'settings-appearance-sample');
    assert.match(sample.children[1].textContent, /١٢٣.*TV/);
    key('ArrowLeft');
    key('ArrowLeft');
    assert.equal(bridge.reader.getSnapshot().effective['text.size'], 130);
    key('Escape');
    pop();
    assert.equal(bridge.reader.getSnapshot().effective['text.size'], 100);
    assert.equal(doc.activeElement, page.rowButtons[0]);
    page.destroy();
    bridge.dispose();
});

test('a previously saved unavailable background starts the picker on the effective supported choice', async t => {
    const { element } = fixture(t);
    const { createSettingsBridge } = await import('../src/integrations/settings/SettingsBridge.js');
    const { appearanceCapabilities } = await import('../src/integrations/settings/AppearanceAdapter.js');
    const ownerId = 'sample-test-owner';
    const styleId = 'sample-test-style';
    const bridge = createSettingsBridge({
        session: { ownerId, styleId, generation: 1 },
        isCurrent: () => true, capabilities: appearanceCapabilities,
        storage: { getItem: key => key === 'iptv_appearance.' + styleId ? JSON.stringify({
            version: 1, revision: 1, ownerId, styleId, values: { 'appearance.theme': 'light' },
        }) : null },
    });
    assert.ok((await bridge.initialize()).ok);
    const page = new SettingsPage(bridge);
    await page.mount(element());
    page.rowButtons[0].click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(page.picker.value, 'dark');
    assert.deepEqual(page.picker.choices.map(choice => choice.value), ['dark', 'black']);
    page.destroy();
    bridge.dispose();
});

test('playback shows one seek-pair picker and commits both allowed values under one revision', async t => {
    const f = fixture(t);
    const items = createCatalog().definitions.filter(definition =>
        definition.section === 'player' && definition.id !== 'player.retry');
    const effective = Object.fromEntries(items.map(item => [item.id, item.defaultValue]));
    const snapshot = { ready: true, effective, saved: {}, revisions: { account: 7 } };
    const reader = {
        listSections: () => [{ id: 'player', items }],
        getSnapshot: () => snapshot,
        subscribe: () => () => {},
    };
    const commit = t.mock.fn(async () => ({ ok: true }));
    const page = new SettingsPage({ reader, writer: { commit } });
    WebOSBackHandler.pushPageState(PAGES.SETTINGS);
    await page.mount(f.element());
    assert.equal(page.rowButtons.length, 5);
    page.rowButtons[1].click();
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(!page.picker.choices.some(choice => choice.value === '30/15'));
    page.picker.choices.find(choice => choice.value === '30/60').button.click();
    page.picker.keep.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(commit.mock.calls.map(call => call.arguments[0]), [{
        scope: 'account', expectedRevision: 7, values: { 'player.seekSeconds': 30, 'player.fastSeekSeconds': 60 },
    }]);
    f.pop();
    snapshot.effective['player.resume'] = 'auto';
    page.refresh();
    assert.equal(page.rowButtons.length, 4);
    page.destroy();
});
