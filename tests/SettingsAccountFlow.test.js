import test from 'node:test';
import assert from 'node:assert/strict';
import { createAccountRetention, RETENTION_MS } from '../src/settings/index.js';
import { createSettingsBridge } from '../src/integrations/settings/SettingsBridge.js';
import SettingsPage from '../src/pages/settings/SettingsPage.js';

const identity = (label, generation = 1) => ({
    ownerId: `owner_${label}_123456789`, styleId: `style_${label}_123456789`,
    sourceId: `source_${label}_123456789`, activationId: `active_${label}_${generation}_123456789`, generation,
});

function setup() {
    let now = 1000;
    let records = [];
    let active;
    const data = new Map();
    const storage = {
        getItem: key => data.get(key) ?? null,
        setItem: (key, value) => data.set(key, value),
        removeItem: key => data.delete(key),
    };
    const retention = createAccountRetention({
        clock: () => now,
        port: {
            read: () => records,
            write: next => { records = next; },
            removeCredentials: () => true, clearTransient: () => true, purge: () => true,
        },
    });
    return {
        retention, storage, records: () => records, time: value => { now = value; },
        async bind(session) {
            const admission = retention.admit(session);
            assert.equal(admission.activate(), true);
            if (admission.returning) session = { ...session, suppressAppearanceOffer: true };
            active?.dispose();
            const current = () => active === bridge;
            const bridge = createSettingsBridge({
                session, storage, retention, isCurrent: current,
                capabilities: { 'appearance.accent': true, 'player.fit': true },
            });
            active = bridge;
            assert.equal((await bridge.initialize()).ok, true);
            return bridge;
        },
    };
}

const commit = (bridge, scope, values) => bridge.writer.commit({
    scope, values, expectedRevision: bridge.reader.getSnapshot().revisions[scope],
});

test('A retains the original after B previews, copies and edits independently', async () => {
    const f = setup();
    const a = identity('alpha');
    const first = await f.bind(a);
    assert.equal((await commit(first, 'appearance', { 'appearance.accent': 'blue' })).ok, true);
    assert.equal((await commit(first, 'account', { 'player.fit': 'fill' })).ok, true);
    const home = new SettingsPage({ reader: first.reader, writer: first.writer, account: first.account, reviewSignOut() {} });
    assert.deepEqual(home._accountItems('account').map(item => item.id), ['account.signOut', 'preferences.resetAll']);
    assert.equal(f.retention.begin(a, Math.floor((1000 + RETENTION_MS) / 60_000)).ok, true);
    f.retention.recover();

    const b = await f.bind(identity('beta'));
    const library = b.appearanceLibrary;
    assert.equal(b.account.shouldOfferAppearance(), true);
    const [style] = library.list();
    assert.deepEqual(Object.keys(style), ['id', 'label']);
    assert.equal(library.preview(style.id).values['appearance.accent'], 'blue');
    assert.equal(b.reader.getSnapshot().effective['appearance.accent'], 'purple');
    assert.equal((await library.copy()).ok, true);
    assert.equal(library.canUndo(), true);
    assert.equal(b.reader.getSnapshot().effective['player.fit'], 'contain');
    assert.equal((await commit(b, 'appearance', { 'appearance.accent': 'teal' })).ok, true);

    const returned = await f.bind(identity('alpha', 2));
    assert.equal(returned.account.shouldOfferAppearance(), false);
    assert.equal(returned.reader.getSnapshot().effective['appearance.accent'], 'blue');
    assert.equal(returned.reader.getSnapshot().effective['player.fit'], 'fill');
    assert.equal(f.records().length, 0);
});

test('copy cannot cross expiry and dismissal is persisted separately from ordinary reset', async () => {
    const f = setup();
    const a = identity('alpha');
    const first = await f.bind(a);
    await commit(first, 'appearance', { 'appearance.accent': 'blue' });
    assert.equal(f.retention.begin(a, 0).ok, false);
    assert.deepEqual(f.records(), []);
    assert.equal(f.retention.begin(a).ok, true);
    f.retention.recover();
    const recipient = identity('beta');
    let b = await f.bind(recipient);
    const [style] = b.appearanceLibrary.list();
    b.appearanceLibrary.preview(style.id);
    let closed = 0;
    b.appearanceLibrary.onPreviewClosed(() => ++closed);
    f.time(1000 + RETENTION_MS);
    assert.equal((await b.appearanceLibrary.copy()).ok, false);
    assert.equal(closed, 1);
    assert.equal(b.reader.getSnapshot().effective['appearance.accent'], 'purple');

    await commit(b, 'account', { 'player.fit': 'cover' });
    assert.equal((await b.account.dismissAppearanceOffer()).ok, true);
    const targets = b.account.resetItems('all');
    assert.deepEqual(targets.map(item => item.id), ['player.fit']);
    assert.equal((await b.writer.resetPreferences({
        scope: 'account', expectedRevision: b.reader.getSnapshot().revisions.account,
    })).ok, true);
    b = await f.bind(recipient);
    assert.equal(b.account.shouldOfferAppearance(), false);
    assert.equal(b.reader.getSnapshot().effective['player.fit'], 'contain');
});

test('Home opens Settings, viewing uses A’s preference and retained B copy survives A’s verified return', async t => {
    const { webcrypto } = await import('node:crypto');
    const { default: auth } = await import('../src/api/XtreamAuth.js');
    const { default: client } = await import('../src/api/XtreamClient.js');
    const { default: CryptoHelper } = await import('../src/utils/CryptoHelper.js');
    const { default: Settings } = await import('../src/config/settings.js');
    const { default: HomePage } = await import('../src/pages/home/home.js');
    const { default: PlayerPage } = await import('../src/pages/player/PlayerPage.js');
    const { default: VideoPlayer } = await import('../src/components/VideoPlayer/VideoPlayer.js');
    const { default: WebOSBackHandler } = await import('../src/utils/WebOSBackHandler.js');
    const { createRetainedAccountScope } = await import('../src/services/RetainedAccountScope.js');
    const { configureAccountScope } = await import('../src/services/AccountScope.js');
    const { playbackPolicy } = await import('../src/services/PlaybackPolicy.js');
    const { EVENTS, PAGES } = await import('../src/config/AppConstants.js');
    const { signOutReview } = await import('../src/pages/settings/AccountText.js');
    const { fixture } = await import('./helpers/SettingsDom.js');
    const { doc, element, pop } = fixture(t);

    let now = 10_000;
    let key;
    const values = new Map();
    let deny = () => false;
    const storage = {
        getItem: name => values.get(name) ?? null,
        setItem(name, value) {
            if (deny(name)) throw new Error('simulated storage denial');
            values.set(name, value);
        },
        removeItem: name => values.delete(name),
    };
    globalThis.localStorage = storage;
    const scope = createRetainedAccountScope({
        storage, crypto: webcrypto, clock: () => now,
        keys: { get: async () => key, provision: async value => key ??= value },
        settingsOptions: { capabilities: {
            'appearance.highContrast': true, 'appearance.accent': true, 'player.fit': true,
        } },
    });
    configureAccountScope(scope);
    t.after(() => {
        auth.logout();
        configureAccountScope(null);
        Settings.forgetConnection();
        delete globalThis.localStorage;
    });
    t.mock.method(CryptoHelper, 'encrypt', async () => 'synthetic-envelope');
    t.mock.method(client, 'execute', async (_endpoint, { connection }) => ({
        user_info: { auth: 1, username: connection.credentials.username },
    }));
    async function login(username) {
        assert.ok(await auth.login('synthetic.invalid', '80', username, 'fixture'));
        return scope.bridge;
    }
    const finish = () => new Promise(resolve => setImmediate(resolve));
    const a = await login('fixture-a');
    await commit(a, 'appearance', { 'appearance.accent': 'blue' });
    await commit(a, 'account', { 'player.fit': 'fill' });

    const host = element();
    let page;
    let action;
    const openSettings = async () => {
        const bridge = scope.bridge;
        page = new SettingsPage({
            reader: bridge.reader, writer: bridge.writer, account: bridge.account,
            library: bridge.appearanceLibrary,
            reviewSignOut: language => signOutReview(scope, language),
            signOut: minute => {
                const result = auth.logout({ clearCredentials: true, expectedDeadlineMinute: minute });
                if (!auth.isAuthenticated()) page.destroy();
                return result;
            },
        });
        WebOSBackHandler.pushPageState(PAGES.SETTINGS);
        await page.mount(host);
    };
    WebOSBackHandler.pushPageState(PAGES.HOME);
    host.addEventListener(EVENTS.HOME_NAVIGATE, event => {
        action = event.detail.target;
        if (action === 'settings') return openSettings();
    });
    const home = new HomePage();
    home._container = host;
    await home._openSettings();
    await finish();
    assert.equal(action, 'settings');
    assert.equal(page.section, 'appearance');
    assert.equal(page.picker.root, undefined);
    page.done.click();
    pop();
    page.destroy();

    const playback = [];
    t.mock.method(VideoPlayer.prototype, 'mount', async () => {});
    t.mock.method(VideoPlayer.prototype, 'destroy', () => {});
    const player = new PlayerPage({ reader: a.reader });
    t.mock.method(player, '_preparePlayback', stream => playback.push({
        id: stream.contentId, fit: playbackPolicy(a.reader.getSnapshot().effective).fit,
    }));
    await player.mount(element(), { contentId: '123', contentType: 'movie' });
    assert.deepEqual(playback, [{ id: '123', fit: 'fill' }]);
    player.destroy();

    await openSettings();
    page._selectSection('account');
    page.rowButtons[0].click();
    await finish();
    assert.equal(doc.activeElement, page.picker.cancel);
    now += 60_000;
    page.picker.keep.click();
    await finish();
    assert.equal(auth.isAuthenticated(), true);
    assert.equal(doc.activeElement, page.picker.cancel);
    deny = name => name === 'iptv_account_retention';
    page.picker.keep.click();
    await finish();
    assert.equal(auth.isAuthenticated(), true);
    assert.match(page.picker.status.textContent, /Could not sign out/);
    deny = () => false;
    page.picker.keep.click();
    await finish();
    assert.equal(auth.isAuthenticated(), false);
    assert.equal(Settings.credentials.username, '');
    const retainedUntil = now + RETENTION_MS;

    const b = await login('fixture-b');
    WebOSBackHandler.pushPageState(PAGES.HOME);
    doc.documentElement.lang = 'ar';
    await openSettings();
    assert.equal(doc.activeElement.textContent, 'لاحقًا');
    page.picker.cancel.click();
    pop();
    page.destroy();
    pop();
    await openSettings();
    page.picker.choices.find(choice => choice.value === 'dismiss').button.click();
    await finish();
    pop();
    assert.equal(b.account.shouldOfferAppearance(), false);
    const openLibrary = () => page.rowButtons[page.rowButtons.length - 2].click();
    openLibrary();
    await finish();
    assert.equal(page.picker.choices[0].button.textContent, 'المظهر ١');
    assert.equal(page.picker.keep.getAttribute('aria-disabled'), 'true');
    page.picker.choices[0].button.click();
    assert.equal(page.picker.options.sample.getAttribute('data-appearance-accent'), 'blue');
    assert.equal(b.reader.getSnapshot().effective['appearance.accent'], 'purple');

    deny = name => name.startsWith('iptv_appearance.');
    page.picker.keep.click();
    await finish();
    assert.match(page.picker.status.textContent, /تعذّر نسخ/);
    assert.equal(page.picker.options.sample.hidden, true);
    assert.equal(b.reader.getSnapshot().effective['appearance.accent'], 'purple');
    deny = () => false;
    page.picker.choices[0].button.click();
    page.picker.keep.click();
    await finish();
    pop();
    assert.equal(b.reader.getSnapshot().effective['appearance.accent'], 'blue');
    assert.equal(b.reader.getSnapshot().effective['player.fit'], 'contain');
    const accentRow = page.rows.children.find(row => row.children[0]?.children[0]?.textContent === 'اللون المميّز');
    assert.equal(accentRow?.children[1].textContent, 'أزرق');
    assert.equal(b.appearanceLibrary.canUndo(), true);
    const undoRow = page.rows.children.find(row => row.children[0]?.children[0]?.textContent === 'التراجع عن نسخ المظهر');
    undoRow.click();
    await finish();
    page.picker.keep.click();
    await finish();
    pop();
    assert.equal(b.reader.getSnapshot().effective['appearance.accent'], 'purple');
    assert.equal(b.appearanceLibrary.canUndo(), false);
    await commit(b, 'appearance', { 'appearance.accent': 'blue' });

    await commit(b, 'account', { 'player.fit': 'cover' });
    page._selectSection('account');
    page.rowButtons[1].click();
    await finish();
    assert.equal(doc.activeElement, page.picker.cancel);
    assert.match(page.picker.detail.textContent, /٢/);
    deny = name => name.startsWith('iptv_preferences.account.');
    page.picker.keep.click();
    await finish();
    pop();
    assert.match(page.status.textContent, /تعذّرت إعادة ضبط بعض التفضيلات/);
    assert.equal(b.reader.getSnapshot().effective['appearance.accent'], 'purple');
    assert.equal(b.reader.getSnapshot().effective['player.fit'], 'cover');
    deny = () => false;
    await commit(b, 'appearance', { 'appearance.accent': 'teal' });
    page.destroy();

    const homeB = new HomePage();
    homeB._container = host;
    homeB._els.btnLogout = element();
    host.addEventListener(EVENTS.HOME_LOGOUT, event => {
        assert.equal(auth.logout({ clearCredentials: true, ...event.detail }), true);
    });
    homeB._handleLogout();
    assert.equal(doc.activeElement.textContent, 'إلغاء');
    homeB._logoutPrompt.confirm.click();
    now = retainedUntil - 1;
    const returned = await login('fixture-a');
    assert.equal(returned.reader.getSnapshot().effective['appearance.accent'], 'blue');
    assert.equal(returned.reader.getSnapshot().effective['player.fit'], 'fill');
    assert.equal(returned.account.shouldOfferAppearance(), false);
    assert.equal(JSON.parse(storage.getItem('iptv_account_retention')).records.length, 1);
    assert.ok([...values.entries()].some(([name, value]) => name.startsWith('iptv_appearance.') &&
        JSON.parse(value).values['appearance.accent'] === 'teal'));
});

test('an expired open sample clears, and field and section resets affect only the reviewed values', async t => {
    const { fixture } = await import('./helpers/SettingsDom.js');
    const { default: WebOSBackHandler } = await import('../src/utils/WebOSBackHandler.js');
    const { doc, element, pop } = fixture(t);
    const f = setup();
    const a = identity('alpha');
    const first = await f.bind(a);
    await commit(first, 'appearance', { 'appearance.accent': 'blue' });
    f.retention.begin(a);
    f.retention.recover();
    const b = await f.bind(identity('beta'));
    await b.account.dismissAppearanceOffer();
    await commit(b, 'appearance', { 'appearance.accent': 'amber' });
    await commit(b, 'account', { 'player.fit': 'cover' });
    const page = new SettingsPage({
        ...b, library: b.appearanceLibrary, reviewSignOut() {}, signOut() {},
    });
    const idle = () => new Promise(resolve => setImmediate(resolve));
    WebOSBackHandler.pushPageState('settings');
    await page.mount(element());
    page.rowButtons[1].click();
    await idle();
    page.picker.choices[0].button.click();
    assert.equal(page.picker.options.sample.hidden, false);
    f.time(1000 + RETENTION_MS);
    assert.equal(b.appearanceLibrary.currentPreview(), null);
    assert.equal(page.picker.options.sample.hidden, true);
    assert.equal(page.picker.keep.getAttribute('aria-disabled'), 'true');
    assert.match(page.picker.status.textContent, /no longer available/);
    page.picker.keep.click();
    assert.equal(b.reader.getSnapshot().effective['appearance.accent'], 'amber');
    page.picker.cancel.click();
    pop();

    const reset = () => page.rowButtons.at(-1).click();
    reset();
    await idle();
    page.picker.choices.find(choice => choice.value === 'appearance.accent').button.click();
    await idle();
    pop();
    await idle();
    assert.equal(doc.activeElement, page.picker.cancel);
    assert.match(page.picker.detail.textContent, /Amber → Purple/);
    page.picker.keep.click();
    await idle();
    pop();
    assert.equal(b.reader.getSnapshot().effective['appearance.accent'], 'purple');
    assert.equal(b.reader.getSnapshot().effective['player.fit'], 'cover');

    page._selectSection('player');
    reset();
    await idle();
    page.picker.choices.find(choice => choice.value === 'player').button.click();
    await idle();
    pop();
    await idle();
    page.picker.keep.click();
    await idle();
    pop();
    assert.equal(b.reader.getSnapshot().effective['player.fit'], 'contain');
    assert.equal(b.account.shouldOfferAppearance(), false);
    page.destroy();
});
