import test from 'node:test';
import assert from 'node:assert/strict';
import { createCatalog, createSettings } from '../src/settings/index.js';
import { getAuthErrorMessage } from '../src/pages/login/AuthErrorMapper.js';

import { readFile } from 'node:fs/promises';
import en from '../src/i18n/en.js';
import ar from '../src/i18n/ar.js';
import { createFormatters, isolate, localeOptions } from '../src/i18n/formatters.js';
import { createLocaleAdapter, localeCapabilities } from '../src/i18n/LocaleAdapter.js';
import { countLabel } from '../src/i18n/translate.js';
import { createMemoryPreferences } from '../src/integrations/settings/PreferencesStorage.js';
import SettingsPage from '../src/pages/settings/SettingsPage.js';
import TemplateEngine from '../src/utils/templateEngine.js';
import WebOSBackHandler from '../src/utils/WebOSBackHandler.js';
import { fixture } from './helpers/SettingsDom.js';

test('account locale preferences have stable defaults and choices', () => {
    const items = createCatalog().definitions.filter(item => item.section === 'locale');
    assert.deepEqual(items.map(({ id, owner, defaultValue, allowed }) => [id, owner, defaultValue, allowed]), [
        ['locale.language', 'account', 'en', ['en', 'ar', 'tv']],
        ['locale.clock', 'account', '12-hour', ['12-hour', '24-hour', 'locale']],
        ['locale.digits', 'account', 'locale', ['locale', 'latin', 'arabic-indic']],
    ]);
});

test('authentication failure is localized without exposing raw provider text', () => {
    const error = new Error('Authentication failed for synthetic-provider-user');
    assert.equal(getAuthErrorMessage(error, 'en'), 'Invalid username or password.');
    assert.equal(getAuthErrorMessage(error, 'ar'), 'اسم المستخدم أو كلمة المرور غير صحيحة.');
});

test('template translation keeps both catalogs in parity and reloads the same bundled markup in either language', async t => {
    const fetchTemplate = TemplateEngine.fetch.bind(TemplateEngine);
    const { doc } = fixture(t);
    assert.deepEqual(Object.keys(ar).sort(), Object.keys(en).sort());
    for (const key of Object.keys(en)) {
        assert.deepEqual(en[key].match(/\{\w+\}/g)?.sort(), ar[key].match(/\{\w+\}/g)?.sort(), key);
    }

    const surfaces = [
        ['pages/home/home.html', 'Favourites', 'المفضلة'],
        ['pages/livetv/livetv.html', 'Search channels', 'البحث عن القنوات'],
        ['pages/movies/movies.html', 'Search movies', 'البحث عن الأفلام'],
        ['pages/series/series.html', 'Search series', 'البحث عن المسلسلات'],
        ['pages/details/details.html', 'aria-label="Seasons"', 'aria-label="المواسم"'],
        ['pages/login/login.html', 'Server host is required', 'عنوان الخادم مطلوب'],
        ['pages/splash/splash.html', 'Initializing', 'جارٍ بدء التشغيل'],
        ['components/VideoPlayer/VideoPlayer.html', 'aria-label="Previous"', 'aria-label="السابق"'],
        ['components/VideoPlayer/VideoPlayer.html', 'aria-label="Seek"', 'aria-label="التقديم والترجيع"'],
        ['components/ResumeAlert/ResumeAlert.html', 'Continue watching?', 'هل تريد متابعة المشاهدة؟'],
    ];
    for (const [path, english, arabic] of surfaces) {
        const source = await readFile(new URL('../src/' + path, import.meta.url), 'utf8');
        for (const [, key] of source.matchAll(/\{\{t:(\w+)\}\}/g)) {
            assert.ok(en[key] && ar[key], path + ' ' + key);
        }
        TemplateEngine.registerTemplates({ [path]: source });
        doc.documentElement.lang = 'en';
        assert.ok((await fetchTemplate(path)).includes(english), path);
        doc.documentElement.lang = 'ar';
        const html = await fetchTemplate(path);
        assert.ok(html.includes(arabic), path);
        assert.doesNotMatch(html, /\{\{t:/);
    }
    doc.documentElement.setAttribute('data-locale-digits', 'latin');
    const mixed = 'قناة A-12:443';
    assert.match(countLabel('channel', 5), /5/);
    assert.equal(isolate(mixed), '\u2068' + mixed + '\u2069');
    assert.equal(mixed, 'قناة A-12:443');
});

test('clock formats midnight and noon, separates chosen numerals and keeps elapsed media time', () => {
    const midnight = new Date(2026, 11, 22, 0, 7);
    const noon = new Date(2026, 11, 22, 12, 7);
    const english = createFormatters(localeOptions({ 'locale.language': 'en' }));
    assert.match(english.clock(midnight), /12:07.*AM/);
    assert.match(english.clock(noon), /12:07.*PM/);
    const arabicLatin = createFormatters(localeOptions({
        'locale.language': 'ar', 'locale.digits': 'latin', 'locale.clock': '24-hour',
    }));
    assert.equal(arabicLatin.clock(midnight), '00:07');
    assert.equal(arabicLatin.clock(noon), '12:07');
    assert.match(arabicLatin.date(noon), /2026/);
    const englishArabic = createFormatters(localeOptions({
        'locale.language': 'en', 'locale.digits': 'arabic-indic', 'locale.clock': '24-hour',
    }));
    assert.equal(englishArabic.clock(midnight), '٠٠:٠٧');
    assert.equal(englishArabic.elapsed(3661), '١:٠١:٠١');
    assert.equal(englishArabic.date(new Date(NaN)), '');
    const nativeClock = createFormatters(localeOptions({ 'locale.language': 'ar', 'locale.clock': 'locale' }));
    assert.equal(nativeClock.clock(noon), new Intl.DateTimeFormat('ar-u-ca-gregory-nu-arab', { hour: '2-digit', minute: '2-digit' }).format(noon));
});

test('Settings confirms a language once, maintains its picker while selecting and restores the stored owner', async t => {
    const { app, doc, pop } = fixture(t);
    const adapter = createLocaleAdapter(doc.documentElement, 'fr-CA');
    const repository = createMemoryPreferences();
    let current = true;
    const options = {
        repository, session: { ownerId: 'locale-fixture', styleId: 'neutral', generation: 1 },
        isCurrent: () => current, supports: setting => localeCapabilities[setting.id] === true,
    };
    const core = createSettings(options);
    await core.initialize();
    adapter.sync(core);
    assert.equal(doc.documentElement.lang, 'en');
    assert.equal(doc.documentElement.dir, 'ltr');
    WebOSBackHandler.pushPageState('home');
    WebOSBackHandler.pushPageState('settings');
    const page = new SettingsPage({ reader: core, writer: core });
    await page.mount(app);
    assert.equal(page.section, 'locale');
    page.rowButtons[0].click();
    await new Promise(resolve => setImmediate(resolve));
    page.picker.choices.find(choice => choice.value === 'ar').button.click();
    assert.equal(doc.documentElement.lang, 'en');
    assert.equal(page.picker.root.dir, 'ltr');
    assert.deepEqual(core.getSnapshot().saved, {});
    page.picker.keep.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(doc.documentElement.lang, 'ar');
    assert.equal(page.picker.root.dir, 'ltr');
    assert.equal(page.picker.root.lang, 'en');
    pop();
    assert.equal(page.root.dir, 'rtl');
    assert.equal(page.done.textContent, 'تم');
    assert.equal(doc.activeElement, page.rowButtons[0]);
    assert.equal(core.getSnapshot().saved['locale.language'], 'ar');
    page.destroy();

    current = false;
    adapter.sync(null);
    assert.equal(doc.documentElement.lang, 'en');
    assert.equal(doc.documentElement.dir, 'ltr');
    const restored = createSettings({ ...options, isCurrent: () => true });
    await restored.initialize();
    adapter.sync(restored);
    assert.equal(doc.documentElement.lang, 'ar');
    adapter.sync(null);
    assert.equal(localeOptions({ 'locale.language': 'tv' }, 'ar-EG').language, 'ar');
    assert.equal(localeOptions({ 'locale.language': 'tv' }, null).language, 'en');
});

test('Arabic uses plural nouns for counts from three through ten and keeps the chosen digits', t => {
    const { doc } = fixture(t);
    doc.documentElement.lang = 'ar';
    assert.equal(countLabel('channel', 3), '٣ قنوات');
    assert.equal(countLabel('movie', 10), '١٠ أفلام');
    assert.equal(countLabel('channel', 11), '١١ قناة');
    doc.documentElement.setAttribute('data-locale-digits', 'latin');
    assert.equal(countLabel('series', 5), '5 مسلسلات');
});

test('a new-episode check stores provider titles and leaves a missing title empty', async t => {
    const { checkFollowedSeries } = await import('../src/services/EpisodeChecks.js');
    const { default: client } = await import('../src/api/XtreamClient.js');
    const { default: auth } = await import('../src/api/XtreamAuth.js');
    const { default: notifications } = await import('../src/services/EpisodeNotificationsService.js');
    const { default: history } = await import('../src/services/WatchHistoryService.js');
    const { default: progress } = await import('../src/services/PlaybackProgressService.js');
    t.mock.method(auth, 'isAuthenticated', () => true);
    t.mock.method(auth, 'captureSessionGuard', () => () => true);
    t.mock.method(notifications, 'isEnabled', () => true);
    t.mock.method(notifications, 'getSubscriptions', () => ['11', '12'].map(seriesId => ({ seriesId, baselineEpisodeIds: [] })));
    t.mock.method(notifications, 'getNewEpisodes', () => []);
    const write = t.mock.method(notifications, 'setCheckResults', () => {});
    t.mock.method(history, 'getById', () => null);
    t.mock.method(progress, 'getLatestByPrefix', () => null);
    const { default: series } = await import('../src/api/SeriesService.js');
    t.mock.method(series, 'getEpisodeAccess', async () => new Map([['11', {}], ['12', {}]]));
    t.mock.method(client, 'execute', async (_query, { requestId }) => ({
        episodes: { 1: [{ id: 5, episode_num: 5, ...(requestId === 'epcheck_12' && { title: 'Episode 5' }) }] },
    }));
    await checkFollowedSeries();
    const byId = Object.fromEntries(write.mock.calls[0].arguments[0].map(result => [result.seriesId, result.episodeTitle]));
    assert.deepEqual(byId, { 11: '', 12: 'Episode 5' });
});
