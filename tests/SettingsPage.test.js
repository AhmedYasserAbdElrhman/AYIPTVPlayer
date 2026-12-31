import { fixture } from './helpers/SettingsDom.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import SettingsPage from '../src/pages/settings/SettingsPage.js';
import { PAGES } from '../src/config/AppConstants.js';
import { createCatalog } from '../src/settings/domain/definitions.js';

import SettingPicker from '../src/components/SettingPicker/SettingPicker.js';
import WebOSBackHandler from '../src/utils/WebOSBackHandler.js';
import { liveCapabilities } from '../src/services/LiveOutputPolicy.js';

test('Settings is a dedicated page with the App route ID', () => {
    assert.equal(SettingsPage.PAGE_ID, 'settings');
    assert.equal(SettingsPage.PAGE_ID, PAGES.SETTINGS);
});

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
        f.key('ArrowRight');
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
    assert.equal(page.rowButtons.length, 7);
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
    assert.equal(page.rowButtons.length, 6);
    page.destroy();
});

test('a long reset summary is reachable and scrollable from default Cancel with the remote', async t => {
    const { doc, element, key } = fixture(t);
    WebOSBackHandler.pushPageState('settings');
    const picker = new SettingPicker({ translate: value => value });
    await picker.open(element(), {
        title: 'Reset preferences', detail: 'Long reset summary',
        scrollDetailLabel: 'Review reset values', confirm: () => ({ ok: true }),
    });
    picker.detail.clientHeight = 400;
    picker.detail.scrollHeight = 1100;
    picker.detail.scrollTop = 0;
    assert.equal(doc.activeElement, picker.cancel);
    key('ArrowUp');
    assert.equal(doc.activeElement, picker.detail);
    key('ArrowDown');
    assert.ok(picker.detail.scrollTop > 0);
    assert.equal(doc.activeElement, picker.detail);
    picker.detail.scrollTop = 700;
    key('ArrowDown');
    assert.equal(doc.activeElement, picker.cancel);
    key('ArrowRight');
    assert.equal(doc.activeElement, picker.keep);
    picker.destroy();
});

test('successful untimed re-preview clears an expired or failed copy message', async t => {
    const { element } = fixture(t);
    WebOSBackHandler.pushPageState('settings');
    const picker = new SettingPicker({ translate: value => value });
    await picker.open(element(), {
        title: 'Saved appearances',
        items: [{ value: 1, label: 'Style 1' }, { value: 2, label: 'Style 2' }],
        noPreviewTimer: true,
        requirePreview: true,
        confirm: () => ({ ok: false, message: 'Could not copy this appearance.' }),
        preview: () => ({ ok: true }),
    });
    picker.choices[0].button.click();
    picker.invalidatePreview('Style 1 expired.', 1);
    assert.equal(picker.status.textContent, 'Style 1 expired.');
    picker.choices[1].button.click();
    assert.equal(picker.status.textContent, '');
    await picker._confirm();
    assert.equal(picker.status.textContent, 'Could not copy this appearance.');
    picker.choices[1].button.click();
    assert.equal(picker.status.textContent, '');
    picker.destroy();
});

test('Arabic wider margins preview all four corners and Back restores scoped geometry', async t => {
    const { doc, element, key, pop } = fixture(t);
    const { createSettingsBridge } = await import('../src/integrations/settings/SettingsBridge.js');
    const { appearanceCapabilities } = await import('../src/integrations/settings/AppearanceAdapter.js');
    doc.documentElement.lang = 'ar';
    const stored = new Map();
    const bridge = createSettingsBridge({
        session: { ownerId: 'margin-test-owner', styleId: 'margin-test-style', generation: 1 },
        isCurrent: () => true, storage: {
            getItem: name => stored.get(name) ?? null,
            setItem: (name, value) => stored.set(name, value),
        },
        capabilities: appearanceCapabilities,
    });
    assert.equal((await bridge.initialize()).ok, true);
    const large = await bridge.writer.commit({
        scope: 'appearance', expectedRevision: bridge.reader.getSnapshot().revisions.appearance,
        values: { 'text.size': 130 },
    });
    assert.equal(large.ok, true);
    const page = new SettingsPage(bridge);
    await page.mount(element());
    const margins = page.rowButtons.find(row => row.children[0]?.children[0]?.textContent === 'هوامش الشاشة');
    assert.ok(margins);
    margins.focus();
    margins.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(page.picker.root.dir, 'rtl');
    assert.equal(page.picker.options.sample.children[0].children[0].children.length, 4);
    page.picker.choices[1].button.click();
    assert.equal(bridge.reader.getSnapshot().effective['appearance.safeArea'], 'wider');
    assert.equal(bridge.reader.getSnapshot().saved['appearance.safeArea'], undefined);
    key('Escape');
    pop();
    assert.equal(bridge.reader.getSnapshot().effective['appearance.safeArea'], 'existing');
    assert.equal(doc.activeElement, page.rowButtons[page.rowIndex]);
    assert.match(doc.activeElement.children[0].children[0].textContent, /هوامش الشاشة/);
    const density = page.rowButtons.find(row => row.children[0]?.children[0]?.textContent === 'حجم البطاقات');
    density.focus();
    density.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(page.picker.choices[1].button.textContent, '٥ أعمدة');
    page.picker.choices[1].button.click();
    assert.equal(bridge.reader.getSnapshot().effective['browse.density'], 6);
    page.picker.keep.click();
    await new Promise(resolve => setImmediate(resolve));
    pop();
    assert.equal(bridge.reader.getSnapshot().saved['browse.density'], 5);
    assert.equal(bridge.reader.getSnapshot().effective['browse.density'], 6);
    assert.deepEqual(bridge.reader.getSnapshot().pending, ['browse.density']);
    assert.equal(bridge.reader.getSnapshot().effective['text.size'], 130);
    page.destroy();
    bridge.dispose();
});

test('verified caption capabilities activate localized Settings and a reversible cue sample', async t => {
    const { doc, element, key, pop } = fixture(t);
    const { createSettingsBridge } = await import('../src/integrations/settings/SettingsBridge.js');
    doc.documentElement.lang = 'ar';
    const bridge = createSettingsBridge({
        session: { ownerId: 'media-test-owner', styleId: 'media-test-style', generation: 1 },
        isCurrent: () => true, storage: { getItem: () => null },
        capabilities: { 'captions.size': true, 'captions.background': true },
    });
    assert.ok((await bridge.initialize()).ok);
    const page = new SettingsPage(bridge);
    await page.mount(element());
    assert.deepEqual(bridge.reader.listSections().map(section => section.id), ['media']);
    page.rowButtons[0].click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(page.picker.root.dir, 'rtl');
    const sample = page.picker.options.sample;
    assert.match(sample.children[0].textContent, /١.*\n.*٢/);
    page.picker.choices.at(-1).button.click();
    assert.equal(sample.children[0].dataset.size, '150');
    assert.equal(bridge.reader.getSnapshot().effective['captions.size'], 100);
    key('Escape');
    pop();
    assert.equal(bridge.reader.getSnapshot().effective['captions.size'], 100);
    assert.equal(doc.activeElement, page.rowButtons[0]);
    page.destroy();
    bridge.dispose();
});

test('inline choices keep the rail in place, mirror arrows, and offer one preview timer control', async t => {
    const { doc, element, key, pop, stack } = fixture(t, { beforeCleanup: () => page.destroy() });
    doc.documentElement.lang = 'ar';
    const clock = new Map();
    let sequence = 0;
    t.mock.method(globalThis, 'setTimeout', (fn, delay) => {
        clock.set(++sequence, { fn, delay });
        return sequence;
    });
    t.mock.method(globalThis, 'clearTimeout', token => clock.delete(token));
    const { createSettingsBridge } = await import('../src/integrations/settings/SettingsBridge.js');
    const bridge = createSettingsBridge({
        session: { ownerId: 'preview-owner', styleId: 'preview-style', generation: 1 },
        isCurrent: () => true, storage: { getItem: () => null }, capabilities: { 'text.size': true },
    });
    await bridge.initialize();
    const page = new SettingsPage(bridge);
    t.after(() => bridge.dispose());
    WebOSBackHandler.pushPageState('settings');
    await page.mount(element());
    key('Enter');
    await new Promise(resolve => setImmediate(resolve));
    const picker = page.picker;
    assert.equal(picker.root.parent, page.layout);
    assert.equal(page.rail.inert, true);
    assert.equal(page.pane.getAttribute('aria-hidden'), 'true');
    assert.equal(doc.activeElement, picker.choices[0].button);
    key('ArrowRight');
    assert.equal(doc.activeElement, picker.choices[0].button);
    key('ArrowLeft');
    assert.equal(picker.value, 115);
    assert.equal(picker.stepper.label.textContent, '١١٥٪');
    assert.match(picker.announcement.textContent, /١٥/);
    assert.match(picker.timerButton.getAttribute('aria-label'), /تغيير/);
    assert.equal(picker.choices[1].button.getAttribute('aria-pressed'), 'true');
    assert.deepEqual([...clock.values()].map(timer => timer.delay), [15000]);
    picker.stepper.next.click();
    assert.equal(picker.value, 130);
    assert.equal(picker.stepper.next.getAttribute('aria-disabled'), 'true');
    assert.equal(doc.activeElement, picker.choices[2].button);
    key('ArrowLeft');
    assert.equal(doc.activeElement, picker.choices[2].button);
    key('ArrowDown');
    assert.equal(doc.activeElement, picker.timerButton);
    key('Enter');
    assert.deepEqual([...clock.values()].map(timer => timer.delay), [30000]);
    key('Enter');
    assert.equal(clock.size, 0);
    key('ArrowUp');
    picker.stepper.previous.click();
    assert.equal(picker.value, 115);
    assert.equal(clock.size, 0);
    assert.equal(stack.length, 2);
    key('ArrowDown');
    key('ArrowDown');
    assert.equal(doc.activeElement, picker.keep);
    key('ArrowLeft');
    assert.equal(doc.activeElement, picker.cancel);
    key('Enter');
    pop();
    assert.equal(bridge.reader.getSnapshot().effective['text.size'], 100);
    assert.equal(page.pane.getAttribute('aria-hidden'), undefined);
    assert.ok(!page.rail.inert);
    assert.equal(doc.activeElement, page.rowButtons[0]);
    key('Enter');
    await new Promise(resolve => setImmediate(resolve));
    key('ArrowLeft');
    assert.deepEqual([...clock.values()].map(timer => timer.delay), [15000]);
    [...clock.values()][0].fn();
    pop();
    assert.equal(bridge.reader.getSnapshot().effective['text.size'], 100);
    assert.equal(clock.size, 0);
});

test('a long inline list keeps every option reachable and commits only on OK', async t => {
    const { doc, element, key, pop } = fixture(t, { beforeCleanup: () => page.destroy() });
    const option = createCatalog().definitions.find(item => item.id === 'guide.offsetMinutes');
    const reader = {
        listSections: () => [{ id: 'guide', items: [option] }],
        getSnapshot: () => ({ ready: true, effective: { [option.id]: 0 }, saved: {}, revisions: { account: 1 } }),
        subscribe: () => () => {},
    };
    const commit = t.mock.fn(async () => ({ ok: true }));
    const page = new SettingsPage({ reader, writer: { commit } });
    WebOSBackHandler.pushPageState('settings');
    await page.mount(element());
    key('Enter');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(page.picker.root.parent, page.layout);
    assert.ok(!page.picker.stepper);
    assert.equal(page.picker.choices.length, 105);
    for (let i = 0; i < 56; ++i) key('ArrowDown');
    assert.equal(doc.activeElement, page.picker.choices.at(-1).button);
    assert.equal(commit.mock.callCount(), 0);
    key('Enter');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(commit.mock.calls[0].arguments[0].values[option.id], 840);
    pop();
    assert.equal(doc.activeElement, page.rowButtons[0]);
});

test('Live output explains unavailable TS and skips it until the available choices include it', async t => {
    const { doc, element, key, pop } = fixture(t);
    const option = createCatalog().definitions.find(item => item.id === 'live.output');
    for (const verified of [false, true]) {
        doc.documentElement.lang = verified ? 'en' : 'ar';
        const allowed = verified ? option.allowed : liveCapabilities['live.output'];
        const reader = {
            listSections: () => [{ id: 'live', items: [{ ...option, allowed }] }],
            getSnapshot: () => ({
                ready: true, effective: { [option.id]: 'auto' }, saved: {}, revisions: { account: 1 },
            }),
            subscribe: () => () => {},
        };
        const commit = t.mock.fn(async () => ({ ok: true }));
        const page = new SettingsPage({ reader, writer: { commit } });
        try {
            WebOSBackHandler.pushPageState('settings');
            await page.mount(element());
            key('Enter');
            await new Promise(resolve => setImmediate(resolve));
            const { choices, keep } = page.picker;
            assert.deepEqual(choices.map(choice => choice.value), ['auto', 'hls', 'ts']);
            assert.match(choices[1].label, /HLS \(\.m3u8\)/);
            assert.match(choices[2].label, /MPEG-TS \(\.ts\)/);
            if (verified) {
                key('ArrowRight');
                key('ArrowRight');
                assert.equal(doc.activeElement, choices[2].button);
                assert.notEqual(choices[2].button.getAttribute('aria-disabled'), 'true');
            } else {
                assert.equal(choices[2].button.getAttribute('aria-disabled'), 'true');
                assert.equal(choices[2].button.children[0].textContent, 'غير متاح على هذا التلفزيون');
                choices[2].button.click();
                assert.equal(doc.activeElement, choices[0].button);
                key('ArrowDown');
                assert.equal(doc.activeElement, choices[1].button);
                key('ArrowDown');
                assert.notEqual(doc.activeElement, choices[2].button);
                key('ArrowDown');
                assert.equal(doc.activeElement, keep);
            }
            assert.equal(commit.mock.callCount(), 0);
            key('Enter');
            await new Promise(resolve => setImmediate(resolve));
            assert.deepEqual(commit.mock.calls.map(call => call.arguments[0].values), [
                { [option.id]: verified ? 'ts' : 'hls' },
            ]);
            pop();
            assert.equal(doc.activeElement, page.rowButtons[0]);
        } finally {
            page.destroy();
        }
    }
});

test('remote focus survives returning to the rail and closing a choice without native focus events', async t => {
    const { doc, element, key, pop } = fixture(t, { beforeCleanup: () => page.destroy() });
    const contrast = item('appearance.highContrast');
    const focus = item('appearance.focus', { control: 'choice', allowed: ['theme', 'white'] });
    const reader = {
        listSections: () => [{ id: 'appearance', items: [contrast, focus] }, { id: 'player', items: [] }],
        getSnapshot: () => ({ ready: true, effective: { [focus.id]: 'theme' }, saved: {} }),
        subscribe: () => () => {},
    };
    const page = new SettingsPage({ reader, writer: {} });
    WebOSBackHandler.pushPageState('settings');
    await page.mount(element());
    const row = page.rowButtons[1];
    row.focus = () => { doc.activeElement = row; };
    key('ArrowDown');
    key('ArrowLeft');
    key('ArrowDown');
    key('ArrowUp');
    key('ArrowRight');
    assert.equal(doc.activeElement, page.rowButtons[1]);
    key('Enter');
    await new Promise(resolve => setImmediate(resolve));
    key('Escape');
    pop();
    assert.equal(doc.activeElement, page.rowButtons[1]);
});

const APP_STYLE = 'appearance.appStyle';

async function mountAppStyle(t, { language = 'en', capabilities, isCurrent, storage, setup, independent = false, initialized = true } = {}) {
    let page;
    const f = fixture(t, { beforeCleanup: () => page?.destroy() });
    f.doc.documentElement.lang = language;
    const { createSettingsBridge } = await import('../src/integrations/settings/SettingsBridge.js');
    const { appearanceCapabilities, appStyleCapability, screenStyleCapability } = await import('../src/integrations/settings/AppearanceAdapter.js');
    const bridge = createSettingsBridge({
        session: { ownerId: 'picker-owner', styleId: 'picker-record', generation: 1 },
        isCurrent: isCurrent ?? (() => true),
        storage: storage ?? { getItem: () => null },
        capabilities: capabilities ?? { ...appearanceCapabilities, ...appStyleCapability,
            ...(independent && screenStyleCapability) },
    });
    t.after(() => bridge.dispose());
    assert.equal((await bridge.initialize()).ok, initialized);
    await setup?.(bridge);
    const writer = {
        ...bridge.writer,
        commit: t.mock.fn(bridge.writer.commit),
        preview: t.mock.fn(bridge.writer.preview),
        cancelPreview: t.mock.fn(bridge.writer.cancelPreview),
    };
    WebOSBackHandler.pushPageState(PAGES.HOME);
    WebOSBackHandler.pushPageState(PAGES.SETTINGS);
    page = new SettingsPage({ reader: bridge.reader, writer });
    await page.mount(f.element());
    const row = (id = APP_STYLE) => page.rowButtons.find(button => button.dataset.setting === id);
    const open = async id => {
        row(id).click();
        await new Promise(resolve => setImmediate(resolve));
        return page.picker;
    };
    return { ...f, bridge, writer, page, row, open };
}

function appStyleRequest(bridge, value) {
    return {
        scope: 'appearance', expectedRevision: bridge.reader.getSnapshot().revisions.appearance,
        values: { [APP_STYLE]: value },
    };
}

test('app style is available only through the Settings capability', async t => {
    const f = await mountAppStyle(t, { capabilities: { 'appearance.highContrast': true } });
    assert.equal(f.row(), undefined);
    assert.equal(f.doc.activeElement.dataset.setting, 'appearance.highContrast');
});

test('app style previews the three local layouts with mirrored arrows, pointer and one Back layer', async t => {
    const f = await mountAppStyle(t, { language: 'ar' });
    const before = f.bridge.reader.getSnapshot();
    assert.equal(f.doc.activeElement.dataset.setting, 'appearance.highContrast');
    assert.equal(f.row().children[0].children[0].textContent, 'تصميم التطبيق');
    const picker = await f.open();
    const { sample } = picker.options;
    assert.equal(picker.root.dir, 'rtl');
    assert.equal(picker.root.parent, f.page.layout);
    assert.equal(f.page.rail.inert, true);
    assert.equal(sample.dataset.appStyle, 'sidebar');
    assert.equal(picker.choices[0].label, 'أقسام جانبية');
    assert.equal(picker.choices[1].label, 'سينمائي');
    assert.equal(picker.choices[2].label, 'تصفّح سريع');
    const firstScreen = sample.children[1];
    f.key('ArrowLeft');
    assert.equal(sample.dataset.appStyle, 'cinematic');
    assert.notEqual(sample.children[1], firstScreen);
    picker.stepper.next.click();
    assert.equal(sample.dataset.appStyle, 'quick-browse');
    f.key('ArrowRight');
    assert.equal(sample.dataset.appStyle, 'cinematic');
    picker.choices[0].button.click();
    assert.equal(sample.dataset.appStyle, 'sidebar');
    assert.equal(picker.options.noPreviewTimer, true);
    assert.equal(picker.timer, undefined);
    assert.ok(!picker.timerButton);
    assert.deepEqual(f.bridge.reader.getSnapshot(), before);
    assert.equal(f.stack.length, 3);
    assert.equal(f.writer.preview.mock.callCount(), 0);
    assert.equal(f.writer.commit.mock.callCount(), 0);
    f.key('Escape');
    f.pop();
    assert.equal(f.writer.cancelPreview.mock.callCount(), 0);
    assert.equal(f.page.rail.inert, undefined);
    assert.equal(f.doc.activeElement, f.row());
    assert.equal(f.popEvents.length, 0);
    assert.equal(f.bridge.reader.getSnapshot().saved[APP_STYLE], undefined);
});

test('app style Keep saves once and the next preview starts at the pending selection', async t => {
    const memory = new Map();
    const put = t.mock.fn((key, value) => memory.set(key, value));
    const f = await mountAppStyle(t, { storage: { getItem: key => memory.get(key) ?? null, setItem: put } });
    assert.equal(f.row().children[0].children[0].textContent, 'App Style');
    const picker = await f.open();
    assert.deepEqual(picker.choices.map(choice => choice.label), ['Sidebar', 'Cinematic', 'Quick Browse']);
    assert.equal(picker.options.sample.dataset.appStyle, 'sidebar');
    f.key('ArrowRight');
    assert.equal(put.mock.callCount(), 0);
    f.key('Enter');
    f.key('Enter', { repeat: true });
    picker.keep.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(f.writer.commit.mock.callCount(), 1);
    assert.equal(put.mock.callCount(), 1);
    f.pop();
    assert.equal(f.bridge.reader.getSnapshot().effective[APP_STYLE], 'sidebar');
    assert.equal(f.bridge.reader.getSnapshot().saved[APP_STYLE], 'cinematic');
    assert.match(f.row().children[1].textContent, /Saved for next use.*Cinematic/);
    assert.equal((await f.open()).options.sample.dataset.appStyle, 'cinematic');
    f.page.onBackground();
    f.pop();
    assert.equal(picker.root, null);
    assert.equal(f.doc.activeElement, f.row());
    assert.equal(put.mock.callCount(), 1);
});

test('app style save failure preserves the deferred value and can retry after quota recovers', async t => {
    let quota = true;
    const memory = new Map();
    const f = await mountAppStyle(t, { storage: {
        getItem: key => memory.get(key) ?? null,
        setItem: (key, value) => {
            if (quota) throw new Error('quota');
            memory.set(key, value);
        },
    } });
    const picker = await f.open();
    picker.choices[2].button.click();
    picker.keep.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.match(picker.status.textContent, /Could not save/);
    assert.equal(picker.options.sample.dataset.appStyle, 'quick-browse');
    assert.equal(f.bridge.reader.getSnapshot().saved[APP_STYLE], undefined);
    assert.equal(f.requests(), 0);
    quota = false;
    picker.keep.click();
    await new Promise(resolve => setImmediate(resolve));
    f.pop();
    assert.equal(f.bridge.reader.getSnapshot().saved[APP_STYLE], 'quick-browse');
});

test('app style stale sessions cannot save a local candidate', async t => {
    let current = true;
    const put = t.mock.fn();
    const f = await mountAppStyle(t, { isCurrent: () => current, storage: { getItem: () => null, setItem: put } });
    const picker = await f.open();
    f.key('ArrowRight');
    current = false;
    f.key('Enter');
    await new Promise(resolve => setImmediate(resolve));
    assert.match(picker.status.textContent, /Could not save/);
    assert.equal(put.mock.callCount(), 0);
    f.key('Escape');
    f.pop();
    assert.equal(picker.root, null);
});

test('app style conflict shows the newer saved choice and Back preserves the pending reset', async t => {
    const memory = new Map();
    const f = await mountAppStyle(t, {
        storage: { getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) },
        async setup(bridge) {
            assert.ok((await bridge.writer.commit(appStyleRequest(bridge, 'cinematic'))).ok);
            assert.ok(bridge.activatePending(APP_STYLE).ok);
        },
    });
    const picker = await f.open();
    f.key('ArrowRight');
    assert.equal(picker.options.sample.dataset.appStyle, 'quick-browse');
    assert.ok((await f.bridge.writer.resetPreference({
        scope: 'appearance', expectedRevision: 1, id: APP_STYLE,
    })).ok);
    picker.keep.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.match(picker.status.textContent, /Settings changed.*Sidebar/);
    assert.equal(f.requests(), 0);
    f.key('Escape');
    f.pop();
    assert.equal(f.bridge.reader.getSnapshot().effective[APP_STYLE], 'cinematic');
    assert.equal(f.bridge.reader.getSnapshot().saved[APP_STYLE], undefined);
    assert.match(f.row().children[1].textContent, /Saved for next use.*Sidebar/);
    assert.equal((await f.open()).options.sample.dataset.appStyle, 'sidebar');
});

const SCREEN_IDS = ['home', 'live', 'movies', 'series', 'movieDetails', 'seriesDetails']
    .map(screen => 'appearance.screenStyle.' + screen);

test('screen style rows show six local samples and save only the selected screen', async t => {
    const memory = new Map();
    const get = t.mock.fn(key => memory.get(key) ?? null);
    const put = t.mock.fn((key, value) => memory.set(key, value));
    const f = await mountAppStyle(t, {
        independent: true, language: 'ar', storage: { getItem: get, setItem: put },
    });
    const reads = get.mock.callCount();
    assert.equal(f.row(), undefined);
    assert.deepEqual(f.page.rowButtons.filter(button => SCREEN_IDS.includes(button.dataset.setting))
        .map(button => button.dataset.setting), SCREEN_IDS);
    for (const id of SCREEN_IDS) {
        f.row(id).focus();
        assert.ok(f.page.screenStyleSample, 'the focused layout row has a local sample');
        assert.equal(f.page.screenStyleSample.sample.dataset.screen, id.split('.').at(-1));
        const picker = await f.open(id);
        const { sample } = picker.options;
        assert.equal(sample.dataset.screen, id.split('.').at(-1));
        assert.equal(picker.root.dir, 'rtl');
        f.key('ArrowLeft');
        assert.equal(sample.dataset.appStyle, 'cinematic');
        picker.stepper.next.click();
        assert.equal(sample.dataset.appStyle, 'quick-browse');
        f.key('Escape');
        f.pop();
        assert.equal(f.doc.activeElement, f.row(id));
    }
    assert.equal(get.mock.callCount(), reads);
    assert.equal(put.mock.callCount(), 0);
    assert.equal(f.writer.preview.mock.callCount(), 0);
    assert.equal(f.requests(), SCREEN_IDS.length);
    assert.deepEqual(f.popEvents, []);
    const id = SCREEN_IDS.at(-1);
    const picker = await f.open(id);
    picker.choices[2].button.click();
    f.key('Enter');
    f.key('Enter', { repeat: true });
    picker.keep.click();
    await new Promise(resolve => setImmediate(resolve));
    f.pop();
    assert.equal(f.writer.commit.mock.callCount(), 1);
    assert.deepEqual(f.bridge.reader.getSnapshot().saved, { [id]: 'quick-browse' });
    assert.deepEqual(f.bridge.reader.getSnapshot().pending, [id]);
    assert.equal(f.bridge.reader.getSnapshot().effective[id], 'sidebar');
    assert.match(f.row(id).children[1].textContent, /أقسام جانبية.*تصفّح سريع/);
    assert.equal((await f.open(id)).options.sample.dataset.appStyle, 'quick-browse');
    f.page.onBackground();
    f.pop();
    assert.equal(f.doc.activeElement, f.row(id));
});

test('screen style picks can explicitly keep the inherited layout and retry at a refreshed revision', async t => {
    const memory = new Map([['iptv_appearance.picker-record', JSON.stringify({
        version: 1, ownerId: 'picker-owner', styleId: 'picker-record', revision: 1, legacyMigrated: true,
        values: { [APP_STYLE]: 'cinematic' },
    })]]);
    const f = await mountAppStyle(t, {
        independent: true,
        storage: { getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) },
    });
    const id = SCREEN_IDS[0];
    const picker = await f.open(id);
    assert.equal(picker.options.value, 'cinematic');
    picker.choices[0].button.click();
    const [key, content] = [...memory][0];
    const record = JSON.parse(content);
    memory.set(key, JSON.stringify({ ...record, revision: record.revision + 1,
        values: { ...record.values, [id]: 'quick-browse' } }));
    picker.keep.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.match(picker.status.textContent, /Settings changed.*Quick Browse/);
    assert.equal(f.bridge.reader.getSnapshot().saved[id], 'quick-browse');
    picker.keep.click();
    await new Promise(resolve => setImmediate(resolve));
    f.pop();
    assert.equal(f.bridge.reader.getSnapshot().saved[id], 'sidebar');
    assert.equal(f.bridge.reader.getSnapshot().saved[SCREEN_IDS[1]], undefined);

    const next = await f.open(SCREEN_IDS[1]);
    assert.equal(next.options.value, 'cinematic');
    next.keep.click();
    await new Promise(resolve => setImmediate(resolve));
    f.pop();
    assert.equal(f.bridge.reader.getSnapshot().saved[SCREEN_IDS[1]], 'cinematic');
});

test('screen style preview closes during background and identity teardown', async t => {
    const { default: TemplateEngine } = await import('../src/utils/templateEngine.js');
    let current = true;
    const put = t.mock.fn();
    const f = await mountAppStyle(t, {
        independent: true, isCurrent: () => current, storage: { getItem: () => null, setItem: put },
    });
    let loadPicker;
    TemplateEngine.fetch.mock.mockImplementationOnce(() => new Promise(resolve => { loadPicker = resolve; }));
    const opening = f.open(SCREEN_IDS[1]);
    f.page.onBackground();
    loadPicker('picker');
    const picker = await opening;
    assert.ok(!picker.root);
    assert.equal(f.stack.length, 2);

    await f.open(SCREEN_IDS[2]);
    f.key('ArrowRight');
    current = false;
    f.key('Enter');
    await new Promise(resolve => setImmediate(resolve));
    assert.match(picker.status.textContent, /Could not save/);
    f.page.destroy();
    assert.equal(picker.root, null);
    assert.equal(put.mock.callCount(), 0);
});

test('screen style picker excludes unsupported choices and previews the inherited target', async t => {
    const id = SCREEN_IDS[0];
    const get = t.mock.fn(key => key.endsWith('picker-record') ? JSON.stringify({
        version: 1, ownerId: 'picker-owner', styleId: 'picker-record', revision: 1, legacyMigrated: true,
        values: { [APP_STYLE]: 'cinematic', [id]: 'quick-browse' },
    }) : null);
    const put = t.mock.fn();
    const f = await mountAppStyle(t, {
        capabilities: { [id]: ['sidebar', 'cinematic'] },
        storage: { getItem: get, setItem: put },
    });
    const picker = await f.open(id);
    assert.equal(picker.options.value, 'cinematic');
    assert.deepEqual(picker.choices.map(choice => choice.value), ['sidebar', 'cinematic']);
    assert.equal(f.bridge.reader.getSnapshot().saved[id], 'quick-browse');
    f.key('Escape');
    f.pop();
    assert.equal(put.mock.callCount(), 0);
});

for (const [state, data] of [['corrupt', '{'], ['future', '{"version":2}']]) {
    test('screen style has no preview or write for a ' + state + ' appearance record', async t => {
        const put = t.mock.fn();
        const f = await mountAppStyle(t, {
            independent: true, initialized: false,
            storage: { getItem: key => key.endsWith('picker-record') ? data : null, setItem: put },
        });
        assert.ok(f.bridge.reader.getSnapshot().errors.appearance);
        assert.equal(f.page.screenStyleSample, null);
        assert.ok(SCREEN_IDS.every(id => f.row(id) === undefined));
        assert.equal(put.mock.callCount(), 0);
    });
}

test('the 18 screen samples have distinct miniature structures', async t => {
    const f = await mountAppStyle(t, { independent: true });
    const structure = node => [node.className, ...node.children.map(structure)];
    const variants = [];
    for (const id of SCREEN_IDS) {
        const picker = await f.open(id);
        const { sample } = picker.options;
        for (const choice of picker.choices) {
            choice.button.click();
            variants.push(JSON.stringify(structure(sample.children[1])));
        }
        f.key('Escape');
        f.pop();
    }
    assert.equal(new Set(variants).size, 18);
});

for (const [language, storyLabel] of [['en', 'Story'], ['ar', 'القصة']]) {
    test('Movie Details previews show the Sidebar summary and Quick Browse story in ' + language, async t => {
        const f = await mountAppStyle(t, { independent: true, language });
        const picker = await f.open('appearance.screenStyle.movieDetails');
        const { sample } = picker.options;
        const role = node => node.className.replace('app-style-preview__', '');
        const sidebar = sample.children[1];
        assert.deepEqual(sidebar.children.map(role), ['sample-summary']);
        const [poster, summary] = sidebar.children[0].children;
        assert.equal(role(poster), 'tile');
        assert.deepEqual(summary.children.map(role), ['program', 'sample-story', 'sample-progress', 'sample-tabs']);
        picker.choices[2].button.click();
        const [compact, story] = sample.children[1].children;
        assert.equal(role(compact.children[0]), 'tile');
        assert.equal(role(compact.children[1].children.at(-1)), 'sample-actions');
        assert.equal(role(story), 'sample-story');
        assert.equal(story.children[0].textContent, storyLabel);
    });
}

test('screen layout preview follows remote focus without a focus event', async t => {
    const f = await mountAppStyle(t, { independent: true });
    const home = f.row(SCREEN_IDS[0]);
    const live = f.row(SCREEN_IDS[1]);
    const sample = () => f.page.screenStyleSample.sample;
    const append = t.mock.method(f.page.pane, 'append');
    live.focus = () => { f.doc.activeElement = live; };
    assert.equal(f.doc.activeElement, home);
    assert.equal(sample().dataset.screen, 'home');

    f.key('ArrowDown');
    assert.equal(f.doc.activeElement, live);
    assert.equal(f.page.rowMemory.get('appearance').id, SCREEN_IDS[1]);
    assert.equal(sample().dataset.screen, 'live');
    assert.equal(append.mock.callCount(), 1);

    f.key('ArrowUp');
    assert.equal(f.doc.activeElement, home);
    assert.equal(sample().dataset.screen, 'home');
    assert.equal(append.mock.callCount(), 2);

    const oldMovies = f.row(SCREEN_IDS[2]);
    f.page.refresh();
    const refreshed = sample();
    oldMovies.focus();
    assert.equal(sample(), refreshed);
});
