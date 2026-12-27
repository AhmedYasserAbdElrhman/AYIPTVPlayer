import test from 'node:test';
import assert from 'node:assert/strict';
import LiveTVPage from '../src/pages/livetv/LiveTVPage.js';
import LiveService from '../src/api/LiveService.js';
import { configureAccountScope } from '../src/services/AccountScope.js';

function pageFor(style) {
    const page = new LiveTVPage();
    page._appStyle = style;
    const control = () => ({ className: 'control', dataset: {}, setAttribute() {} });
    page._el = {
        chSearch: { parentElement: control(), blur() {} }, back: control(), catSearch: { parentElement: control() },
        category: control(), drawer: control(), familyLock: { hidden: true },
    };
    page._catEls = page._visCatEls = ['__all__', '21', '22'].map(cid => ({
        ...control(), dataset: { cid }, querySelector: () => ({ textContent: 'Label ' + cid }),
    }));
    return page;
}

for (const style of ['cinematic', 'quick-browse']) {
    test(style + ' switches categories through admission, preserves masked labels and never tunes on focus', t => {
        const page = pageFor(style);
        const pick = t.mock.method(page, '_pickCat', () => {});
        const activate = t.mock.method(page, '_activateChannel', () => {});
        page._focusTo(11, 0);
        page._right();
        page._left();
        assert.deepEqual(pick.mock.calls.map(c => c.arguments[0]), ['21', '22']);
        page._enter();
        assert.equal(page._region, 2);
        assert.equal(page._el.drawer.hidden, false);
        page._right();
        assert.equal(page._region, 11);
        assert.equal(page._el.drawer.hidden, true);
        assert.equal(activate.mock.callCount(), 0);
        page._catEls[1].querySelector = () => ({ textContent: 'Protected' });
        page._activeCat = '21';
        page._focusTo(11, 0);
        assert.equal(page._el.category.textContent, 'Protected');
    });
}

test('Live restore across styles maps hidden navigation to a visible control', () => {
    const page = pageFor('sidebar');
    delete page._el.category;
    delete page._el.drawer;
    for (const region of [11, 12]) {
        page._focusTo(region, 0);
        assert.equal(page._prev, page._el.back);
    }
    page._focusTo(2, 1);
    assert.equal(page._prev, page._catEls[1]);
});

test('Cinematic navigation skips Settings while a tune is pending and restores it when idle', () => {
    const page = pageFor('cinematic');
    const nav = page._nav = ['home', 'livetv', 'movies', 'series', 'settings']
        .map(page => ({ dataset: { page }, className: 'link' }));
    page._tuneRequest = {};
    page._focusTo(0, 0);
    assert.equal(page._prev, nav[1]);
    page._right();
    page._right();
    page._right();
    assert.equal(page._prev, nav[3]);
    assert.equal(nav[4].hidden, true);
    page._tuneRequest = null;
    page._focusTo(12, 3);
    page._right();
    assert.equal(page._prev, nav[4]);
    assert.equal(nav[4].hidden, false);
    page._down();
    assert.equal(page._region, 11);
    page._up();
    assert.equal(page._prev, nav[4]);
});

test('Quick Browse derives its idle title only from the selected permitted channel and leaves active video titles alone', t => {
    const page = pageFor('quick-browse');
    page._el.infoName = { textContent: '' };
    page._viewStreams = [{ stream_id: '1', name: 'Morning TV' }];
    page._focusTo(11, 0);
    assert.equal(page._el.infoName.textContent, 'Morning TV');
    t.mock.method(page, '_familyLocked', () => true);
    page._syncStyleControls();
    assert.doesNotMatch(page._el.infoName.textContent, /Morning TV/);
    page._playingId = '2';
    page._el.infoName.textContent = 'Playing';
    page._syncStyleControls();
    assert.equal(page._el.infoName.textContent, 'Playing');
});

test('fresh compact entry waits for a deliberate channel selection before requesting a summary', async t => {
    const page = pageFor('cinematic');
    page._el.count = {};
    page._vlist = { ensureRowVisible() {}, getCellElement: () => ({ className: 'ch-card' }) };
    page._xtreamLive = { getCategories: async () => [], getStreams: async () => [{ stream_id: 1 }] };
    page._guide = { select: t.mock.fn() };
    t.mock.method(page, 'isAccountCurrent', () => true);
    for (const method of ['_buildIndex', '_renderCats', '_filterCats', '_filterCh']) {
        t.mock.method(page, method, () => {});
    }
    assert.ok(await page._loadData(() => assert.fail('catalogue unavailable')));
    assert.equal(page._region, 11);
    assert.equal(page._guide.select.mock.calls.at(-1).arguments[0], null);
});

test('inline arrows hand a locked entry to its actual drawer row before checking the PIN', async t => {
    const page = pageFor('quick-browse');
    const row = page._catEls[1];
    row.children = [{}, {}];
    let prompted = false;
    page.isAccountCurrent = () => true;
    page._categorySidebar.access = {
        sourceId: 'synthetic', isLocked: () => true, lockReason: () => 'category',
    };
    page._categorySidebar.prompt = {
        open: async ({ invoker }) => { prompted = true; assert.equal(invoker, row.children[1]); return null; },
    };
    const old = globalThis.document;
    globalThis.document = { hidden: false };
    t.after(() => { globalThis.document = old; });
    page._stepCategory(1);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(prompted, true);
    assert.equal(page._prev, row);
    assert.equal(page._activeCat, '__all__');
});

test('no-PIN preview keeps its title and resumes before the optional timeline refresh settles', async t => {
    const page = pageFor('quick-browse');
    page._playingId = 1;
    page._guidePlaying = { stream_id: 1, name: 'Local test' };
    page._timeline = { suspend() {} };
    page._verifiedLive = true;
    page._el.infoName = { textContent: 'Local test' };
    page._el.catList = {};
    page._player = {
        checkSleep: () => true, pause: () => true, resume: t.mock.fn(),
        closeStreamInformation() {}, closeQuickSettings() {},
    };
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    t.mock.method(page, '_loadData', () => pending);
    page.onBackground();
    const returned = page.onForeground();
    assert.equal(page._player.resume.mock.callCount(), 1);
    assert.equal(page._el.infoName.textContent, 'Local test');
    assert.equal(page._verifiedLive, false);
    release(true);
    await returned;
    assert.equal(page._player.resume.mock.callCount(), 1);
});

test('only a transient no-PIN timeline failure permits ordinary timed browse, with no viewport grant', async t => {
    const reader = { getSnapshot: () => ({ ready: true, effective: { 'catalogue.refresh': '6-hours' } }) };
    configureAccountScope({ bridge: { reader }, capture: () => ({}), isCurrent: () => true, dispose() {} });
    t.after(() => configureAccountScope(null));
    let statusCode = 503;
    t.mock.method(LiveService, 'getCategories', async () => { throw Object.assign(new Error(), { statusCode }); });
    t.mock.method(LiveService, 'getStreams', async () => []);
    const cached = [{ stream_id: 21, category_id: 1 }];
    const getStreams = t.mock.fn(async () => cached);
    for (const [status, family, allowed] of [[503, false, true], [401, false, false], [403, false, false], [503, true, false]]) {
        statusCode = status;
        const page = pageFor('quick-browse');
        page._timelineAccess = { hasLocks: () => false };
        if (family) page._family = page._timelineAccess;
        page._liveSession = () => ({});
        page._el.count = {};
        page._xtreamLive = { getCategories: async () => [{ category_id: 1 }], getStreams };
        for (const method of ['_buildIndex', '_renderCats', '_pickCat', '_filterCats', '_filterCh', '_focusTo']) {
            t.mock.method(page, method, () => {});
        }
        assert.equal(await page._loadData(() => false), allowed);
        assert.equal(page._canShowTimeline(), false);
        if (allowed) assert.deepEqual(page._allStreams, cached);
    }
    assert.equal(getStreams.mock.callCount(), 1);
});

test('a delayed provider denial prevents cached no-PIN browsing after an early stream failure', async t => {
    const reader = { getSnapshot: () => ({ ready: true, effective: { 'catalogue.refresh': 'session' } }) };
    configureAccountScope({ bridge: { reader }, capture: () => ({}), isCurrent: () => true, dispose() {} });
    t.after(() => configureAccountScope(null));
    let deny;
    t.mock.method(LiveService, 'getCategories', () => new Promise((_, reject) => { deny = reject; }));
    t.mock.method(LiveService, 'getStreams', async () => { throw Object.assign(new Error(), { statusCode: 503 }); });
    const page = pageFor('quick-browse');
    page._timelineAccess = { hasLocks: () => false };
    page._liveSession = () => ({});
    const getCategories = t.mock.fn(async () => []);
    page._xtreamLive = { getCategories, getPlaybackStreams: async () => [] };
    const loading = page._loadData(() => false);
    await new Promise(resolve => setImmediate(resolve));
    deny(Object.assign(new Error(), { statusCode: 403 }));
    assert.equal(await loading, false);
    assert.equal(getCategories.mock.callCount(), 0);
    assert.equal(page._canShowTimeline(), false);
});
