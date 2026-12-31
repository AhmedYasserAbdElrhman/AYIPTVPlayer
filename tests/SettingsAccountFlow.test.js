import test from 'node:test';
import assert from 'node:assert/strict';
import { createAccountRetention, RETENTION_MS } from '../src/settings/index.js';
import { createSettingsBridge } from '../src/integrations/settings/SettingsBridge.js';
import SettingsPage from '../src/pages/settings/SettingsPage.js';

const identity = (label, generation = 1) => ({
    ownerId: `owner_${label}_123456789`, styleId: `style_${label}_123456789`,
    sourceId: `source_${label}_123456789`, activationId: `active_${label}_${generation}_123456789`, generation,
});

function setup({ apply, capabilities } = {}) {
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
                session, storage, retention, isCurrent: current, apply,
                capabilities: { 'appearance.accent': true, 'player.fit': true, ...capabilities },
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

test('the real App signs out to neutral Login and keeps B’s completed copy after A returns', async t => {
    const { register } = await import('node:module');
    const { webcrypto } = await import('node:crypto');
    const { default: auth } = await import('../src/api/XtreamAuth.js');
    const { default: client } = await import('../src/api/XtreamClient.js');
    const { default: CryptoHelper } = await import('../src/utils/CryptoHelper.js');
    const { default: Settings } = await import('../src/config/settings.js');
    const { default: VideoPlayer } = await import('../src/components/VideoPlayer/VideoPlayer.js');
    const { createRetainedAccountScope } = await import('../src/services/RetainedAccountScope.js');
    const { configureAccountScope } = await import('../src/services/AccountScope.js');
    const { playbackPolicy } = await import('../src/services/PlaybackPolicy.js');
    const { EVENTS, PAGES } = await import('../src/config/AppConstants.js');
    const { fixture } = await import('./helpers/SettingsDom.js');
    let app;
    const { doc, app: host, pop } = fixture(t, { beforeCleanup: () => app?._destroyCurrent() });
    register(new URL('./helpers/AppAssetsLoader.js', import.meta.url));
    const { App } = await import('../src/main.js');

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
            'access.motion': true, 'appearance.safeArea': true, 'browse.density': true, 'player.retry': true,
            'locale.language': true, 'locale.clock': true, 'locale.digits': true,
        } },
    });
    t.mock.method(CryptoHelper, 'encrypt', async () => 'synthetic-envelope');
    let requests = 0;
    t.mock.method(Date, 'now', () => now);
    t.mock.method(client, 'execute', async (_endpoint, { connection } = {}) => {
        requests++;
        if (!connection) return [];
        const username = connection.credentials.username;
        return { user_info: {
            auth: 1, username, status: username === 'fixture-a' ? 'Active' : 'fixture-private-status',
            exp_date: username === 'fixture-a' ? '1767488400' : 'Infinity',
            active_cons: username === 'fixture-a' ? '0' : '',
            max_connections: username === 'fixture-a' ? '2' : 0,
            allowed_output_formats: username === 'fixture-a' ? ['ts', 'm3u8'] : ['fixture-private-format'],
        }, server_info: { timestamp_now: 12345, url: 'https://synthetic.invalid/private' } };
    });
    const allowLogin = [];
    const originalTimeout = setTimeout;
    const otherTimers = [];
    t.mock.method(globalThis, 'setTimeout', (callback, delay, ...args) => {
        if (delay === 1000) return allowLogin.push(callback);
        const timer = originalTimeout(callback, delay, ...args);
        otherTimers.push(timer);
        return timer.unref();
    });
    app = new App(scope);
    t.after(() => {
        auth.onConnectionChanged = null;
        auth.logout();
        configureAccountScope(null);
        Settings.forgetConnection();
        Settings._initialized = false;
        delete globalThis.localStorage;
        otherTimers.forEach(timer => clearTimeout(timer));
    });
    await app.init();
    const finish = () => new Promise(resolve => setImmediate(resolve));
    const current = () => app._currentPage;
    const isPage = id => assert.equal(current().constructor.PAGE_ID, id);
    const assertNeutralLogin = () => {
        isPage(PAGES.LOGIN);
        assert.equal(auth.isAuthenticated(), false);
        assert.equal(scope.bridge, null);
        assert.equal(history.state.page, PAGES.LOGIN);
        assert.equal(doc.documentElement.getAttribute('data-scoped-appearance'), undefined);
        assert.equal(doc.documentElement.lang, 'en');
        assert.equal(doc.documentElement.dir, 'ltr');
        for (const field of ['host', 'username', 'password']) assert.equal(current()._els[field].value, '');
    };
    async function login(username) {
        assertNeutralLogin();
        const form = current();
        form._els.host.value = 'synthetic.invalid';
        form._els.port.value = '80';
        form._els.username.value = username;
        form._els.password.value = 'fixture';
        await form._handleLogin();
        assert.equal(allowLogin.length, 1);
        allowLogin.shift()();
        await finish();
        isPage(PAGES.HOME);
        return scope.bridge;
    }
    const openSettings = async () => {
        isPage(PAGES.HOME);
        current()._els.btnSettings.click();
        await finish();
        isPage(PAGES.SETTINGS);
        return current();
    };

    const a = await login('fixture-a');
    const options = { 'access.motion': 'normal', 'appearance.safeArea': 'wider', 'browse.density': 5 };
    assert.equal((await commit(a, 'appearance', { 'appearance.accent': 'blue', ...options })).ok, true);
    await commit(a, 'account', { 'player.fit': 'fill' });
    let page = await openSettings();
    assert.equal(page.section, 'appearance');
    assert.equal(page.picker.root, undefined);
    page.done.click();
    pop();
    await finish();
    isPage(PAGES.HOME);

    const playback = [];
    t.mock.method(VideoPlayer.prototype, 'mount', async () => {});
    t.mock.method(VideoPlayer.prototype, 'destroy', () => {});
    t.mock.method(VideoPlayer.prototype, 'load', function ({ title }) {
        playback.push({ title, fit: playbackPolicy(this._reader.getSnapshot().effective).fit });
    });
    host.dispatchEvent(new CustomEvent(EVENTS.PLAY_REQUEST, {
        detail: { url: 'https://synthetic.invalid/view.mp4', title: 'Synthetic view', startPaused: true },
    }));
    await finish();
    isPage(PAGES.PLAYER);
    assert.deepEqual(playback, [{ title: 'Synthetic view', fit: 'fill' }]);
    pop();
    await finish();

    page = await openSettings();
    page._selectSection('account');
    const summary = page.rowButtons.find(row => row.children[0]?.children[0]?.textContent === 'Subscription');
    assert.ok(summary);
    const oldSummary = auth.captureAccountSummary();
    assert.equal(oldSummary().observedAt, 10_000);
    const beforeSummary = requests;
    const savedValues = [...values];
    summary.focus();
    summary.click();
    await finish();
    assert.equal(requests, beforeSummary);
    assert.deepEqual([...values], savedValues);
    assert.equal(history.state.page, PAGES.SETTINGS);
    assert.equal(doc.activeElement.textContent, 'Done');
    assert.deepEqual(page.picker.buttons.filter(button => button !== page.picker.detail), [page.picker.cancel]);
    assert.match(page.picker.detail.textContent, /Status · Active/);
    assert.match(page.picker.detail.textContent, /Active connections · 0/);
    assert.match(page.picker.detail.textContent, /Maximum connections · 2/);
    assert.match(page.picker.detail.textContent, /MPEG-TS, HLS/);
    const localDate = new Intl.DateTimeFormat('en', {
        year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
        timeZoneName: 'short',
    });
    assert.ok(page.picker.detail.textContent.includes('Expiry · ' + localDate.format(1767488400000)));
    assert.ok(page.picker.detail.textContent.includes('Last verified · ' + localDate.format(10_000)));
    assert.doesNotMatch(page.picker.detail.textContent, /synthetic|fixture/);
    pop();
    assert.equal(doc.activeElement.children[0].children[0].textContent, 'Subscription');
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
    assertNeutralLogin();
    assert.equal(oldSummary(), null);
    const retainedUntil = now + RETENTION_MS;

    const b = await login('fixture-b');
    assert.equal((await commit(b, 'account', { 'locale.language': 'ar' })).ok, true);
    assert.equal(doc.documentElement.dir, 'rtl');
    assert.equal((await commit(b, 'appearance', { 'access.motion': 'reduced' })).ok, true);
    page = await openSettings();
    assert.equal(doc.activeElement.textContent, 'لاحقًا');
    page.picker.cancel.click();
    pop();
    page.done.click();
    pop();
    await finish();
    page = await openSettings();
    page.picker.choices.find(choice => choice.value === 'dismiss').button.click();
    await finish();
    pop();
    assert.equal(b.account.shouldOfferAppearance(), false);
    assert.equal(oldSummary(), null);
    page._selectSection('account');
    page.rowButtons.find(row => row.children[0]?.children[0]?.textContent === 'الاشتراك').click();
    await finish();
    assert.equal(page.picker.root.dir, 'rtl');
    assert.match(page.picker.detail.textContent, /الحالة · غير معروف/);
    assert.match(page.picker.detail.textContent, /انتهاء الاشتراك · غير معروف/);
    assert.match(page.picker.detail.textContent, /الاتصالات النشطة · غير معروف/);
    assert.match(page.picker.detail.textContent, /الحد الأقصى للاتصالات · ٠/);
    assert.doesNotMatch(page.picker.detail.textContent, /Active|fixture|synthetic/);
    page.picker.cancel.click();
    pop();
    page._selectSection('appearance');
    page.rowButtons.find(row => row.children[0]?.children[0]?.textContent === 'المظاهر المحفوظة').click();
    await finish();
    assert.equal(page.picker.choices[0].button.textContent, 'المظهر ١');
    assert.equal(page.picker.keep.getAttribute('aria-disabled'), 'true');
    page.picker.choices[0].button.click();
    const sample = page.picker.options.sample;
    assert.equal(sample.getAttribute('data-appearance-accent'), 'blue');
    assert.equal(sample.getAttribute('data-appearance-motion'), 'normal');
    assert.equal(doc.documentElement.getAttribute('data-appearance-motion'), 'reduced');
    assert.ok(sample.classList.contains('settings-appearance-sample--motion'));
    const screen = sample.children.find(child => child.className === 'settings-safe-area-sample__screen');
    assert.equal(screen.children[0].children.length, 4);
    assert.equal(screen.children[1].children.length, 5);
    assert.equal(b.reader.getSnapshot().effective['appearance.accent'], 'purple');

    deny = name => name.startsWith('iptv_appearance.');
    page.picker.keep.click();
    await finish();
    assert.match(page.picker.status.textContent, /تعذّر نسخ/);
    assert.equal(page.picker.options.sample.hidden, true);
    deny = () => false;
    page.picker.choices[0].button.click();
    page.picker.keep.click();
    await finish();
    pop();
    const accent = page.rows.children.find(row => row.children[0]?.children[0]?.textContent === 'اللون المميّز');
    assert.equal(accent?.children[1].textContent, 'أزرق');
    assert.equal(b.reader.getSnapshot().effective['player.fit'], 'contain');

    await commit(b, 'account', { 'player.fit': 'cover' });
    page._selectSection('account');
    page.rowButtons[1].click();
    await finish();
    assert.match(page.picker.detail.textContent, /٧/);
    page.picker.cancel.click();
    pop();
    page.done.click();
    pop();
    await finish();
    isPage(PAGES.HOME);
    current()._els.btnLogout.click();
    await finish();
    assert.equal(doc.activeElement.textContent, 'إلغاء');
    assert.equal(current().signOutPicker.root.dir, 'rtl');
    current().signOutPicker.keep.click();
    await finish();
    assertNeutralLogin();

    now = retainedUntil - 1;
    const returned = await login('fixture-a');
    assert.equal(returned.reader.getSnapshot().effective['appearance.accent'], 'blue');
    assert.equal(returned.reader.getSnapshot().effective['player.fit'], 'fill');
    assert.equal(returned.account.shouldOfferAppearance(), false);
    assert.equal(JSON.parse(storage.getItem('iptv_account_retention')).records.length, 1);
    await commit(returned, 'appearance', { 'appearance.accent': 'teal' });
    current()._els.btnLogout.click();
    await finish();
    current().signOutPicker.keep.click();
    await finish();
    const returnedB = await login('fixture-b');
    assert.equal(doc.documentElement.lang, 'ar');
    assert.equal(doc.documentElement.dir, 'rtl');
    assert.equal(returnedB.reader.getSnapshot().effective['appearance.accent'], 'blue');
    assert.equal(returnedB.reader.getSnapshot().effective['player.fit'], 'cover');
    assert.equal(returnedB.reader.getSnapshot().effective['browse.density'], 5);

    const { default: MoviesPage } = await import('../src/pages/movies/MoviesPage.js');
    const { default: SeriesPage } = await import('../src/pages/series/SeriesPage.js');
    t.mock.method(MoviesPage.prototype, 'mount', async () => {});
    t.mock.method(SeriesPage.prototype, 'mount', async () => {});
    assert.equal((await commit(returnedB, 'account', { 'player.retry': 'manual' })).ok, true);
    assert.equal((await commit(returnedB, 'appearance', { 'browse.density': 4 })).ok, true);
    assert.equal(returnedB.reader.getSnapshot().effective['browse.density'], 5);
    await app._showMovies(true);
    const movies = current();
    assert.equal(movies._metrics.gridColumns, 4);
    assert.equal(returnedB.reader.getSnapshot().effective['player.retry'], 'current');

    assert.equal((await commit(returnedB, 'appearance', { 'browse.density': 6 })).ok, true);
    assert.equal(movies._metrics.gridColumns, 4);
    assert.equal(returnedB.reader.getSnapshot().effective['browse.density'], 4);
    await app._showSeries(true);
    assert.equal(current()._metrics.gridColumns, 6);
    assert.equal(returnedB.reader.getSnapshot().effective['player.retry'], 'current');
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
    page.picker.keep.focus();
    f.time(1000 + RETENTION_MS);
    assert.equal(b.appearanceLibrary.currentPreview(), null);
    assert.equal(page.picker.options.sample.hidden, true);
    assert.equal(page.picker.keep.getAttribute('aria-disabled'), 'true');
    assert.match(page.picker.status.textContent, /no longer available/);
    assert.equal(doc.activeElement, page.picker.cancel);
    assert.equal(page.picker.choices[0].button.getAttribute('aria-disabled'), 'true');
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

test('copy and undo retry failed effects without rewriting, and reset reports partial writes', async t => {
    const { fixture } = await import('./helpers/SettingsDom.js');
    const { default: WebOSBackHandler } = await import('../src/utils/WebOSBackHandler.js');
    const { element, pop } = fixture(t);
    let denied;
    const f = setup({ apply: values => values['appearance.accent'] !== denied });
    const first = await f.bind(identity('alpha'));
    await commit(first, 'appearance', { 'appearance.accent': 'blue' });
    f.retention.begin(identity('alpha'));
    f.retention.recover();
    const b = await f.bind(identity('beta'));
    await b.account.dismissAppearanceOffer();
    const page = new SettingsPage({
        ...b, library: b.appearanceLibrary, reviewSignOut() {}, signOut() {},
    });
    const idle = () => new Promise(resolve => setImmediate(resolve));
    const findRow = title => page.rowButtons.find(row => row.children[0]?.children[0]?.textContent === title);
    WebOSBackHandler.pushPageState('settings');
    await page.mount(element());

    denied = 'blue';
    findRow('Saved appearances').click();
    await idle();
    page.picker.choices[0].button.click();
    page.picker.keep.click();
    await idle();
    pop();
    assert.match(page.status.textContent, /could not be applied/);
    assert.equal(b.reader.getSnapshot().saved['appearance.accent'], 'blue');
    assert.equal(b.reader.getSnapshot().effective['appearance.accent'], 'purple');
    const copiedRevision = b.reader.getSnapshot().revisions.appearance;
    denied = undefined;
    page.retry.click();
    assert.equal(b.reader.getSnapshot().effective['appearance.accent'], 'blue');
    assert.equal(b.reader.getSnapshot().revisions.appearance, copiedRevision);

    denied = 'purple';
    findRow('Undo appearance copy').click();
    await idle();
    page.picker.keep.click();
    await idle();
    pop();
    assert.match(page.status.textContent, /could not be applied/);
    assert.equal(b.reader.getSnapshot().saved['appearance.accent'], undefined);
    const undoRevision = b.reader.getSnapshot().revisions.appearance;
    denied = undefined;
    page.retry.click();
    assert.equal(b.reader.getSnapshot().effective['appearance.accent'], 'purple');
    assert.equal(b.reader.getSnapshot().revisions.appearance, undoRevision);

    await commit(b, 'appearance', { 'appearance.accent': 'amber' });
    await commit(b, 'account', { 'player.fit': 'cover' });
    page._selectSection('account');
    page.rowButtons[1].click();
    await idle();
    assert.match(page.picker.detail.textContent, /Saved values to reset: 2/);
    const persist = f.storage.setItem;
    f.storage.setItem = (key, value) => {
        if (key.startsWith('iptv_preferences.account.')) throw new Error('synthetic write denied');
        persist(key, value);
    };
    page.picker.keep.click();
    await idle();
    pop();
    assert.match(page.status.textContent, /Reset completed for 1 saved values/);
    assert.equal(b.reader.getSnapshot().effective['appearance.accent'], 'purple');
    assert.equal(b.reader.getSnapshot().effective['player.fit'], 'cover');
    page.destroy();
});

test('the font family reset choice and review use the active language', async t => {
    const { fixture } = await import('./helpers/SettingsDom.js');
    const { default: WebOSBackHandler } = await import('../src/utils/WebOSBackHandler.js');
    const { doc, element, pop } = fixture(t);
    const f = setup({ capabilities: { 'text.family': ['system'], 'text.size': true } });
    const donor = identity('alpha');
    const a = await f.bind(donor);
    await commit(a, 'appearance', { 'appearance.accent': 'blue' });
    f.retention.begin(donor);
    f.retention.recover();
    const b = await f.bind(identity('beta'));
    await b.account.dismissAppearanceOffer();
    b.appearanceLibrary.preview(b.appearanceLibrary.list()[0].id);
    assert.equal((await b.appearanceLibrary.copy()).ok, true);
    const idle = () => new Promise(resolve => setImmediate(resolve));
    for (const [language, family, system] of [['en', 'Font family', 'System'], ['ar', 'نوع الخط', 'النظام']]) {
        doc.documentElement.lang = language;
        const page = new SettingsPage({
            ...b, library: b.appearanceLibrary, reviewSignOut() {}, signOut() {},
        });
        WebOSBackHandler.pushPageState('settings');
        await page.mount(element());
        page._selectSection('typography');
        page.rowButtons.at(-1).click();
        await idle();
        const choice = page.picker.choices.find(item => item.value === 'text.family');
        assert.equal(choice.button.textContent, family);
        choice.button.click();
        await idle();
        pop();
        await idle();
        assert.ok(page.picker.detail.textContent.includes(family + ' · ' + system + ' → ' + system));
        page.picker.cancel.click();
        pop();
        page.destroy();
    }
});

test('motion, margins and density copy as visual IDs and reset only the recipient', async () => {
    const { appearanceCapabilities } = await import('../src/integrations/settings/AppearanceAdapter.js');
    const f = setup({ capabilities: appearanceCapabilities });
    const donorIdentity = identity('visual-options');
    const donor = await f.bind(donorIdentity);
    const visual = { 'access.motion': 'reduced', 'appearance.safeArea': 'wider', 'browse.density': 4 };
    assert.equal((await commit(donor, 'appearance', visual)).ok, true);
    assert.equal((await commit(donor, 'account', { 'player.fit': 'fill' })).ok, true);
    assert.equal(f.retention.begin(donorIdentity).ok, true);
    f.retention.recover();

    const recipient = await f.bind(identity('visual-recipient'));
    const [style] = recipient.appearanceLibrary.list();
    const preview = recipient.appearanceLibrary.preview(style.id);
    for (const [id, value] of Object.entries(visual)) assert.equal(preview.values[id], value);
    assert.equal(Object.hasOwn(preview.values, 'player.fit'), false);
    assert.equal(recipient.reader.getSnapshot().effective['browse.density'], 6);
    assert.equal((await recipient.appearanceLibrary.copy()).ok, true);
    for (const [id, value] of Object.entries(visual)) assert.equal(recipient.reader.getSnapshot().saved[id], value);
    assert.equal(recipient.reader.getSnapshot().effective['browse.density'], 6);
    assert.equal(recipient.activatePending('browse.density').ok, true);
    assert.equal(recipient.reader.getSnapshot().effective['browse.density'], 4);

    const resetIds = recipient.account.resetItems('all').map(item => item.id);
    for (const id of Object.keys(visual)) assert.ok(resetIds.includes(id));
    assert.equal(resetIds.includes('player.fit'), false);
    const reset = await recipient.writer.resetPreferences({
        scope: 'appearance', expectedRevision: recipient.reader.getSnapshot().revisions.appearance,
    });
    assert.equal(reset.ok, true);
    assert.equal(recipient.reader.getSnapshot().effective['browse.density'], 4);
    assert.equal(recipient.activatePending('browse.density').ok, true);
    const restored = recipient.reader.getSnapshot().effective;
    assert.equal(restored['access.motion'], 'system');
    assert.equal(restored['appearance.safeArea'], 'existing');
    assert.equal(restored['browse.density'], 6);
    const returned = await f.bind(identity('visual-options', 2));
    for (const [id, value] of Object.entries(visual)) assert.equal(returned.reader.getSnapshot().saved[id], value);
});

test('default app composition enables scoped Settings and playlists and registers only demonstrated media capabilities', async t => {
    const { register } = await import('node:module');
    register(new URL('./helpers/AppAssetsLoader.js', import.meta.url));
    const previous = { document: globalThis.document, localStorage: globalThis.localStorage };
    t.after(() => {
        for (const [key, value] of Object.entries(previous)) {
            if (value === undefined) delete globalThis[key];
            else globalThis[key] = value;
        }
    });
    const addEventListener = t.mock.fn();
    globalThis.document = { readyState: 'loading', documentElement: {}, addEventListener };
    const values = new Map();
    globalThis.localStorage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
    const { createApp } = await import('../src/main.js?synthetic-media-composition');
    assert.equal(addEventListener.mock.callCount(), 0);
    const adapter = { verified: true };
    const createAdapter = t.mock.fn(() => adapter);
    const app = createApp({ verified: true, createAdapter,
        capabilities: { 'audio.language': ['ar'], 'captions.size': true } });
    assert.ok(app._scope?.playlists?.management);
    assert.equal(app._scope.settingsOptions.capabilities['captions.size'], undefined);
    const video = {};
    const facts = { live: true, requestedTransport: 'hls' };
    assert.equal(app._createTrackAdapter(video, facts), adapter);
    assert.deepEqual(createAdapter.mock.calls[0].arguments, [video, facts]);
    const { default: auth } = await import('../src/api/XtreamAuth.js');
    const { default: client } = await import('../src/api/XtreamClient.js');
    const { default: Settings } = await import('../src/config/settings.js');
    const { default: CryptoHelper } = await import('../src/utils/CryptoHelper.js');
    const { configureAccountScope } = await import('../src/services/AccountScope.js');
    t.after(() => {
        auth.logout();
        configureAccountScope(null);
        Settings.forgetConnection();
        Settings._initialized = false;
    });
    globalThis.localStorage.removeItem = name => values.delete(name);
    t.mock.method(app._scope, '_protect', async () => 'fixture-owner-reference');
    t.mock.method(CryptoHelper, 'encrypt', async () => 'fixture-envelope');
    t.mock.method(client, 'execute', async (_endpoint, { connection }) => ({
        user_info: { auth: 1, username: connection.credentials.username, status: 'Active' },
    }));
    configureAccountScope(app._scope);
    await auth.login('synthetic.invalid', '80', 'media-fixture', 'fixture');
    const bridge = app._scope.bridge;
    assert.equal(bridge.reader.getSnapshot().ready, true);
    const language = bridge.reader.listSections().find(section => section.id === 'media').items[0];
    assert.deepEqual(language.allowed, ['default', 'ar']);
    assert.equal((await commit(bridge, 'account', { 'audio.language': 'ar' })).ok, true);
    assert.equal(addEventListener.mock.callCount(), 0);
});

test('screen style reset reviews the exact inherited target, including a hidden legacy fallback', async t => {
    const { fixture } = await import('./helpers/SettingsDom.js');
    const { default: WebOSBackHandler } = await import('../src/utils/WebOSBackHandler.js');
    const { screenStyleCapability, appStyleCapability } = await import('../src/integrations/settings/AppearanceAdapter.js');
    const { SCREEN_STYLE_IDS } = await import('../src/settings/index.js');
    let page;
    const pageFixture = fixture(t, { beforeCleanup: () => page?.destroy() });
    const f = setup({ capabilities: { ...appStyleCapability, ...screenStyleCapability } });
    const session = identity('screen-reset');
    const key = 'iptv_appearance.' + session.styleId;
    f.storage.setItem(key, JSON.stringify({
        version: 1, ownerId: session.ownerId, styleId: session.styleId, revision: 1, legacyMigrated: true,
        values: { 'appearance.appStyle': 'cinematic' },
    }));
    const bridge = await f.bind(session);
    const { home, live } = SCREEN_STYLE_IDS;
    await commit(bridge, 'appearance', { [home]: 'sidebar', [live]: 'quick-browse' });
    page = new SettingsPage({ ...bridge, reviewSignOut() {}, signOut() {} });
    const idle = () => new Promise(resolve => setImmediate(resolve));
    WebOSBackHandler.pushPageState('settings');
    await page.mount(pageFixture.element());
    const select = async id => {
        page.rowButtons.find(row => row.dataset.setting === 'preferences.reset').click();
        await idle();
        assert.equal(page.picker.choices.some(choice => choice.value === 'appearance.appStyle'), false);
        page.picker.choices.find(choice => choice.value === id).button.click();
        await idle();
        pageFixture.pop();
        await idle();
    };
    const keep = async () => {
        page.picker.keep.click();
        await idle();
        pageFixture.pop();
    };
    await select(home);
    assert.match(page.picker.detail.textContent, /Home · Sidebar → Cinematic/);
    const record = JSON.parse(f.storage.getItem(key));
    f.storage.setItem(key, JSON.stringify({ ...record, revision: record.revision + 1,
        values: { ...record.values, [home]: 'quick-browse' } }));
    page.picker.keep.click();
    await idle();
    assert.match(page.picker.detail.textContent, /Home · Quick Browse → Cinematic/);
    assert.equal(pageFixture.doc.activeElement, page.picker.cancel);
    assert.equal(bridge.reader.getSnapshot().saved[home], 'quick-browse');
    await keep();
    assert.equal(bridge.reader.getSnapshot().saved[home], undefined);
    assert.equal(bridge.reader.getSnapshot().saved[live], 'quick-browse');
    await select('appearance');
    assert.match(page.picker.detail.textContent, /Home · Cinematic → Sidebar/);
    assert.match(page.picker.detail.textContent, /Live TV · Quick Browse → Sidebar/);
    assert.match(page.picker.detail.textContent, /Series Details · Cinematic → Sidebar/);
    assert.doesNotMatch(page.picker.detail.textContent, /App Style ·/);
    await keep();
    assert.equal(bridge.reader.getSnapshot().saved['appearance.appStyle'], undefined);
    assert.equal(bridge.reader.getSnapshot().saved[live], undefined);
});

test('full reset reviews and clears a hidden-only layout record alongside account values', async t => {
    const { fixture } = await import('./helpers/SettingsDom.js');
    const { default: WebOSBackHandler } = await import('../src/utils/WebOSBackHandler.js');
    const { screenStyleCapability } = await import('../src/integrations/settings/AppearanceAdapter.js');
    const f = setup({ capabilities: { 'appearance.screenStyle.home': screenStyleCapability['appearance.screenStyle.home'] } });
    const session = identity('hidden-layout-reset');
    const key = 'iptv_appearance.' + session.styleId;
    const record = JSON.stringify({
        version: 1, ownerId: session.ownerId, styleId: session.styleId, revision: 1, legacyMigrated: true,
        values: { 'appearance.appStyle': 'sidebar', 'appearance.screenStyle.series': 'cinematic' },
    });
    f.storage.setItem(key, record);
    const bridge = await f.bind(session);
    await commit(bridge, 'account', { 'player.fit': 'cover' });
    let page;
    const { element, pop } = fixture(t, { beforeCleanup: () => page?.destroy() });
    page = new SettingsPage({ ...bridge, reviewSignOut() {}, signOut() {} });
    const idle = () => new Promise(resolve => setImmediate(resolve));
    WebOSBackHandler.pushPageState('settings');
    await page.mount(element());
    page._selectSection('account');
    page.rowButtons.find(row => row.dataset.setting === 'preferences.resetAll').click();
    await idle();
    assert.match(page.picker.detail.textContent, /saved screen layouts and their shared fallback/);
    assert.equal(f.storage.getItem(key), record);
    page.picker.keep.click();
    await idle();
    pop();
    assert.deepEqual(bridge.reader.getSnapshot().saved, {});
    assert.match(page.status.textContent, /reset/i);
});
