import test from 'node:test';
import assert from 'node:assert/strict';
import { createCatalog } from '../src/settings/index.js';

function luminance(hex) {
    const values = hex.match(/../g).map(value => Number.parseInt(value, 16) / 255);
    const linear = values.map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

const contrast = (light, dark) => (luminance(light) + 0.05) / (luminance(dark) + 0.05);

test('the catalogue describes the visual controls and system fallback as appearance-owned', () => {
    const byId = new Map(createCatalog().definitions.map(item => [item.id, item]));
    const defaults = {
        'appearance.highContrast': false,
        'appearance.theme': 'dark',
        'appearance.accent': 'purple',
        'appearance.focus': 'theme',
        'appearance.focusWidth': 'normal',
        'text.family': 'system',
        'text.size': 100,
        'text.weight': 'default',
        'access.motion': 'system',
        'appearance.safeArea': 'existing',
        'browse.density': 6,
    };
    for (const [id, value] of Object.entries(defaults)) {
        assert.equal(byId.get(id)?.owner, 'appearance', id);
        assert.equal(byId.get(id).defaultValue, value, id);
    }
    assert.deepEqual(byId.get('text.family').allowed, ['system']);
});

test('the scoped appearance follows preview, cancel, commit, relaunch and logout', async () => {
    const { createAppearanceAdapter, appearanceCapabilities } =
        await import('../src/integrations/settings/AppearanceAdapter.js');
    const { createSettingsBridge } = await import('../src/integrations/settings/SettingsBridge.js');
    const attributes = new Map();
    const css = new Map();
    const classes = new Set();
    const root = {
        setAttribute: (key, value) => attributes.set(key, value),
        removeAttribute: key => attributes.delete(key),
        classList: { toggle: (key, on) => on ? classes.add(key) : classes.delete(key) },
        style: { setProperty: (key, value) => css.set(key, value), removeProperty: key => css.delete(key) },
    };
    const { layoutMetrics } = await import('../src/utils/LayoutMetrics.js');
    const adapter = createAppearanceAdapter(root, layoutMetrics);
    const session = { ownerId: 'owner-for-appearance', styleId: 'style-for-appearance', generation: 1 };
    const records = new Map();
    const storage = {
        getItem: key => records.get(key) ?? null,
        setItem: (key, value) => records.set(key, value),
        removeItem: key => records.delete(key),
    };
    const connect = async identity => {
        const bridge = createSettingsBridge({
            session: identity, isCurrent: () => true, storage, capabilities: appearanceCapabilities,
        });
        assert.equal((await bridge.initialize()).ok, true);
        adapter.sync(bridge.reader);
        return bridge;
    };
    const bridge = await connect(session);
    const choices = bridge.reader.listSections().flatMap(section => section.items);
    assert.deepEqual(choices.find(item => item.id === 'appearance.theme').allowed, ['dark', 'black']);
    assert.equal(choices.some(item => item.id === 'text.family'), false);
    const values = {
        'appearance.theme': 'black',
        'appearance.accent': 'teal',
        'appearance.focus': 'white',
        'appearance.focusWidth': 'thick',
        'appearance.highContrast': true,
        'text.size': 130,
        'text.weight': 'stronger',
        'access.motion': 'reduced',
        'appearance.safeArea': 'wider',
        'browse.density': 5,
    };
    const request = { scope: 'appearance', expectedRevision: bridge.reader.getSnapshot().revisions.appearance, values };
    assert.equal(bridge.writer.preview(request).ok, true);
    adapter.sync(bridge.reader);
    assert.equal(attributes.get('data-appearance-theme'), 'black');
    assert.equal(attributes.get('data-appearance-accent'), 'teal');
    assert.equal(attributes.get('data-appearance-focus'), 'white');
    assert.equal(css.get('--focus-width'), '5px');
    assert.equal(attributes.get('data-appearance-motion'), 'reduced');
    assert.equal(css.get('--safe-area-x'), '96px');
    assert.equal(css.get('--safe-area-y'), '54px');
    assert.equal(adapter.metrics().gridColumns, 4);
    assert.ok(classes.has('high-contrast'));
    assert.equal(bridge.writer.cancelPreview().ok, true);
    adapter.sync(bridge.reader);
    assert.equal(attributes.get('data-appearance-theme'), 'dark');
    assert.equal(attributes.get('data-appearance-accent'), 'purple');
    assert.equal(adapter.metrics().gridColumns, 6);
    assert.equal(bridge.reader.getSnapshot().saved['text.size'], undefined);
    assert.equal(attributes.get('data-appearance-motion'), 'system');
    assert.equal(css.get('--safe-area-x'), '60px');
    assert.equal(css.get('--safe-area-y'), '30px');
    assert.equal((await bridge.writer.commit(request)).ok, true);
    assert.equal(adapter.metrics().gridColumns, 4);
    assert.equal(attributes.get('data-appearance-weight'), 'stronger');
    adapter.sync(null);
    bridge.dispose();
    assert.equal(attributes.size, 0);
    assert.equal(css.size, 0);
    assert.equal(classes.size, 0);
    const other = await connect({ ownerId: 'different-owner-id', styleId: 'different-style-id', generation: 2 });
    assert.equal(adapter.metrics().gridColumns, 6);
    other.dispose();
    const relaunched = await connect(session);
    assert.equal(adapter.metrics().gridColumns, 4);
    assert.ok(classes.has('high-contrast'));
    const result = await relaunched.writer.commit({
        scope: 'appearance', expectedRevision: relaunched.reader.getSnapshot().revisions.appearance,
        values: { 'appearance.highContrast': false },
    });
    assert.equal(result.ok, true);
    assert.equal(classes.has('high-contrast'), false);
    assert.equal(attributes.get('data-appearance-focus'), 'white');
    assert.equal(attributes.get('data-appearance-theme'), 'black');
    assert.equal(attributes.get('data-appearance-accent'), 'teal');
});

test('scoped gradient headlines and white button type use distinct contrast-checked colors', async () => {
    const { readFileSync } = await import('node:fs');
    const css = path => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');
    const palette = css('styles/global.css');
    const colors = key => [...palette.matchAll(new RegExp('--' + key + ': #(\\w{6});', 'g'))].map(match => match[1]);
    for (const key of ['appearance-button-start', 'appearance-button-end']) {
        const endpoints = colors(key);
        assert.equal(endpoints.length, 5);
        for (const color of endpoints) assert.ok(contrast('ffffff', color) >= 4.5, color);
    }
    for (const key of ['accent', 'accent-hover']) {
        for (const color of colors(key).slice(-5)) assert.ok(contrast(color, '1a1a28') >= 4.5, color);
    }
    for (const path of ['pages/home/home.css', 'pages/movies/media.css', 'pages/livetv/livetv.css']) {
        assert.match(css(path), /background: var\(--appearance-progress,[^;]+;\s*-webkit-background-clip: text;/);
    }
});

test('high contrast replaces scoped theme and accent tokens without replacing the saved selections', async () => {
    const { readFileSync } = await import('node:fs');
    const css = readFileSync(new URL('../src/styles/global.css', import.meta.url), 'utf8');
    const block = css.match(/:root\[data-scoped-appearance\]\.high-contrast\s*\{([^}]+)\}/)?.[1] ?? '';
    for (const token of ['bg-primary', 'bg-secondary', 'bg-card', 'bg-input', 'bg-input-focus',
        'accent', 'accent-hover', 'appearance-accent-rgb', 'appearance-button-start', 'appearance-button-end']) {
        assert.match(block, new RegExp('--' + token + ':'));
    }
    assert.match(block, /--border-focus: #ffeb3b/);
});

test('scoped player progress has a stable track and distinct edges over white or black frames', async () => {
    const { readFileSync } = await import('node:fs');
    const css = path => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');
    const player = css('components/VideoPlayer/VideoPlayer.css');
    const palette = css('styles/global.css');
    assert.match(player, /background: var\(--appearance-progress-track, rgba\(/);
    assert.match(player, /box-shadow: var\(--appearance-progress-outline, none\)/);
    const track = palette.match(/--appearance-progress-track: #(\w{6});/)?.[1];
    const darkEdge = palette.match(/--appearance-progress-outline: 0 0 0 2px #(\w{6}),/)?.[1];
    const lightEdge = palette.match(/--appearance-progress-outline: [^;]+0 0 0 3px #(\w{6});/)?.[1];
    assert.ok(track && darkEdge && lightEdge);
    assert.ok(contrast('ffffff', darkEdge) >= 3);
    assert.ok(contrast(lightEdge, '000000') >= 3);
    for (const match of palette.matchAll(/--accent(?:-hover)?: #(\w{6});/g)) {
        assert.ok(contrast(match[1], track) >= 3, match[1]);
    }
});

test('search and Details focus consume scoped input and focus width tokens', async () => {
    const { readFileSync } = await import('node:fs');
    const css = path => readFileSync(new URL('../src/pages/' + path, import.meta.url), 'utf8');
    assert.match(css('movies/media.css'), /\.media-search\s*\{[^}]+background: var\(--appearance-input, #0e0e16\)/);
    assert.match(css('details/details.css'), /\.details-plot\.focused\s*\{[^}]+outline: var\(--focus-width, 3px\)/);
});
