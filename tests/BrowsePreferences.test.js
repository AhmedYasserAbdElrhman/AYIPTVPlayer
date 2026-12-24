import test from 'node:test';
import assert from 'node:assert/strict';
import { createCatalog } from '../src/settings/index.js';

test('library preference defaults and provider category values belong to the active account', () => {
    const catalog = createCatalog();
    const expected = {
        'home.start': 'home', 'home.tab': 'recent', 'home.recentCount': 10,
        'browse.sort.live': 'provider', 'browse.sort.movies': 'provider', 'browse.sort.series': 'provider',
        'browse.startCategory.movies': 'all', 'browse.hiddenCategories.series': '',
        'browse.artwork': 'normal', 'live.recentDays': 7,
    };
    for (const [id, value] of Object.entries(expected)) {
        const definition = catalog.definitions.find(item => item.id === id);
        assert.equal(definition?.owner, 'account', id);
        assert.equal(definition.defaultValue, value, id);
    }
    assert.equal(catalog.valid('account', { 'browse.startCategory.movies': 'category-219' }), true);
    assert.equal(catalog.valid('account', { 'browse.hiddenCategories.series': '12,21' }), true);
    assert.equal(catalog.valid('account', { 'browse.startCategory.movies': 'my search text' }), false);
    assert.equal(catalog.valid('account', { 'browse.hiddenCategories.series': '12,12' }), false);
    assert.equal(catalog.valid('appearance', { 'home.start': 'live' }), false);
});

test('catalogue projection preserves provider arrays and stable ties while hiding groups', async () => {
    const { projectCatalogue, initialCategory, recentlyAdded } = await import('../src/services/BrowsePolicy.js');
    const cats = [{ category_id: '10' }, { category_id: '20' }, { category_id: '30', locked: true }];
    const items = [
        { id: 1, category_id: '20', name: 'Hidden', added: 1700000000 },
        { id: 2, category_id: '10', name: 'Same' },
        { id: 3, category_id: '10', name: 'Same', added: '1700000000000' },
        { id: 4, category_id: '10', name: 'Alpha', added: '1699900000' },
        { id: 5, category_id: '30', name: 'Locked' },
    ];
    const values = { 'browse.hiddenCategories.live': '20', 'browse.sort.live': 'name' };
    const byName = projectCatalogue(cats, items, 'live', values);
    assert.deepEqual(byName.categories.map(item => item.category_id), ['10']);
    assert.deepEqual(byName.items.map(item => item.id), [4, 2, 3]);
    assert.deepEqual(items.map(item => item.id), [1, 2, 3, 4, 5]);
    const byDate = projectCatalogue(cats, items, 'live', { ...values, 'browse.sort.live': 'newest' });
    assert.deepEqual(byDate.items.map(item => item.id), [3, 4, 2]);
    assert.deepEqual(recentlyAdded(byDate.items, 3, 1700200000000).map(item => item.id), [3]);
    assert.equal(initialCategory({ restore: '20', preference: 'category-10', eligible: ['10'] }), '__all__');
    assert.equal(initialCategory({ preference: 'last', last: '10', eligible: ['10'] }), '10');
    assert.equal(initialCategory({ preference: 'category-30', eligible: ['10'] }), '__all__');
    assert.equal(initialCategory({ preference: 'favorites', eligible: ['10', '__favourites__'] }), '__favourites__');
});

test('authenticated start seeds exactly one Home return and requests it once on failure', async t => {
    const { register } = await import('node:module');
    const { fixture } = await import('./helpers/SettingsDom.js');
    const { configureAccountScope } = await import('../src/services/AccountScope.js');
    const { default: LiveTVPage } = await import('../src/pages/livetv/LiveTVPage.js');
    const { default: auth } = await import('../src/api/XtreamAuth.js');
    const { PAGES } = await import('../src/config/AppConstants.js');
    const f = fixture(t);
    register(new URL('./helpers/AppAssetsLoader.js', import.meta.url));
    const { App } = await import('../src/main.js');
    const scope = {
        bridge: { reader: { getSnapshot: () => ({ ready: true, saved: { 'home.start': 'live' } }) } },
        capture: () => ({}), isCurrent: () => true, dispose() {},
    };
    configureAccountScope(scope);
    t.after(() => configureAccountScope(null));
    t.mock.method(auth, 'captureSessionGuard', () => () => true);
    const mount = t.mock.method(LiveTVPage.prototype, 'mount', async (_container, restore, reference, sleep, unavailable) => {
        assert.equal(restore, null);
        assert.equal(reference, null);
        assert.equal(sleep, undefined);
        unavailable();
        unavailable();
    });
    const app = new App();
    app._container = f.app;
    await app._showStart({});
    assert.equal(mount.mock.callCount(), 1);
    assert.deepEqual(f.stack.map(state => state.page).filter(Boolean), [PAGES.HOME, PAGES.LIVETV]);
    assert.equal(f.requests(), 1);
});

test('Arabic hidden-group picker toggles multiple groups on OK and pointer and saves on Keep', async t => {
    const { fixture } = await import('./helpers/SettingsDom.js');
    const { createSettingsBridge } = await import('../src/integrations/settings/SettingsBridge.js');
    const { browseCapabilities } = await import('../src/services/BrowsePolicy.js');
    const { default: VodService } = await import('../src/api/VodService.js');
    const { default: SettingsPage } = await import('../src/pages/settings/SettingsPage.js');
    const { default: WebOSBackHandler } = await import('../src/utils/WebOSBackHandler.js');
    let page;
    const { doc, app, key, pop, requests } = fixture(t, { beforeCleanup: () => page?.destroy() });
    doc.documentElement.lang = 'ar';
    const values = new Map();
    const bridge = createSettingsBridge({
        session: { ownerId: 'synthetic-owner', styleId: 'synthetic-appearance', generation: 1 },
        isCurrent: () => true,
        capabilities: browseCapabilities(),
        storage: { getItem: id => values.get(id) ?? null, setItem: (id, value) => values.set(id, value) },
    });
    page = new SettingsPage(bridge);
    t.after(() => bridge.dispose());
    await bridge.initialize();
    t.mock.method(VodService, 'getCategories', async () => [
        { category_id: '42', category_name: 'دراما' },
        { category_id: '51', category_name: 'English' },
        { category_id: '52', category_name: 'Locked', is_locked: '1' },
    ]);
    WebOSBackHandler.pushPageState('settings');
    await page.mount(app);
    const library = page.sectionButtons.find(button => button.textContent === 'المكتبة');
    library.click();
    const row = page.rowButtons.find(button => button.children[0].children[0].textContent === 'تنظيم مجموعات الأفلام');
    row.focus();
    row.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(page.picker.root.dir, 'rtl');
    const [first, second] = page.picker.choices;
    assert.deepEqual(page.picker.choices.map(choice => choice.value), ['42', '51', 'restore']);
    key('ArrowDown');
    assert.equal(second.button.getAttribute('aria-pressed'), 'false');
    key('ArrowUp');
    key('Enter');
    assert.equal(first.button.getAttribute('aria-pressed'), 'true');
    second.button.click();
    assert.equal(second.button.getAttribute('aria-pressed'), 'true');
    assert.equal(bridge.reader.getSnapshot().saved['browse.hiddenCategories.movies'], undefined);
    page.picker.keep.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(bridge.reader.getSnapshot().saved['browse.hiddenCategories.movies'], '42,51');
    assert.equal(requests(), 1);
    pop();
    assert.equal(page.picker.root, null);
    assert.match(doc.activeElement.children[0].children[0].textContent, /الأفلام/);
});

test('Last category saves a validated ID for the active owner and ignores stale work', async () => {
    const { createSettingsBridge } = await import('../src/integrations/settings/SettingsBridge.js');
    const { browseCapabilities, createBrowseVisit } = await import('../src/services/BrowsePolicy.js');
    const saved = new Map();
    const storage = { getItem: id => saved.get(id) ?? null, setItem: (id, value) => saved.set(id, value) };
    const owner = async (id, generation) => {
        const bridge = createSettingsBridge({
            session: { ownerId: id, styleId: id + '-style', generation }, isCurrent: () => true, storage,
            capabilities: browseCapabilities(),
        });
        await bridge.initialize();
        return bridge;
    };
    const first = await owner('synthetic-owner-a', 1);
    const second = await owner('synthetic-owner-b', 2);
    let current = true;
    const visit = createBrowseVisit(first, 'series', () => current);
    visit.remember('42');
    visit.remember('56');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(first.reader.getSnapshot().effective['browse.lastCategory.series'], 'category-56');
    assert.equal(second.reader.getSnapshot().effective['browse.lastCategory.series'], 'all');
    visit.remember('93');
    current = false;
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(first.reader.getSnapshot().saved['browse.lastCategory.series'], 'category-56');
    first.dispose();
    second.dispose();
});

test('Details leaves blocked covers untouched and ignores native image delivery after teardown', async t => {
    const { default: DetailsPage } = await import('../src/pages/details/MediaDetailsPage.js');
    const originalDocument = globalThis.document;
    const images = [];
    globalThis.document = {
        createElement() {
            const image = { removeAttribute: name => { delete image[name]; } };
            images.push(image);
            return image;
        },
        removeEventListener() {},
    };
    t.after(() => { globalThis.document = originalDocument; });
    const details = mode => {
        const page = new DetailsPage(mode);
        page._item = { name: 'Synthetic title', cover: 'https://example.invalid/poster' };
        page._type = 'movie';
        page._el = { poster: { appendChild() {} }, title: {}, bg: { style: {} } };
        page._populateInitial();
        return page;
    };
    const blocked = details('logos');
    assert.equal(images.length, 0);
    assert.equal(blocked._el.title.textContent, 'Synthetic title');
    assert.match(blocked._el.poster.innerHTML, /details-poster__placeholder/);
    const allowed = details('normal');
    const deliver = images[0].onload;
    allowed.destroy();
    assert.equal(images[0].src, undefined);
    deliver();
    assert.equal(allowed._el.bg.style.backgroundImage, undefined);
});
