import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';
import { captureTitleMembership } from '../src/services/TitleMembership.js';
import auth from '../src/api/XtreamAuth.js';
import SeriesService from '../src/api/SeriesService.js';
import { detailsFixture } from './helpers/DetailsDom.js';

function countButtons(element) {
    if (element.className === 'details-ep') return 1;
    return element.children.reduce((sum, child) => sum + countButtons(child), 0);
}

for (const style of ['sidebar', 'cinematic', 'quick-browse']) {
    test(style + ' shows movie progress without an extra action or automatic playback', async t => {
        const { page, mount, app, doc, play } = detailsFixture(t, style);
        await mount('movie');
        assert.equal(app.querySelector('.details-page').dataset.style, style);
        assert.equal(app.querySelector('.details-page').dataset.kind, 'movie');
        assert.equal(page._el.progress.hidden, false);
        assert.equal(page._el.progress.getAttribute('aria-valuenow'), '40');
        assert.equal(doc.activeElement, page._playBtn);
        assert.equal(play.length, 0);
    });

    test(style + ' restores a reordered episode by ID, verifies OK and never mounts the entire season', async t => {
        const { page, info, season, mount, key, doc, play } = detailsFixture(t, style, 'ar', 130);
        const saved = { season: '1', episodeId: '2030', scrollTop: 0 };
        season.unshift({ id: '999' });
        await mount('series', saved);
        assert.equal(page._episodeIdx, 1031);
        assert.ok(page._episodeWindow);
        await new Promise(resolve => setImmediate(resolve));
        const count = countButtons(page._el.episodes);
        assert.ok(count > 0 && count < 30, 'mounted ' + count + ' buttons');
        assert.equal(Number(doc.activeElement.dataset.idx), 1031);
        key('Enter');
        key('Enter', { repeat: true });
        assert.equal(play.length, 1);
        assert.equal(play[0].contentId, saved.episodeId);
        assert.equal(play[0].episodes, season);
        assert.equal(play[0].episodeIdx, 1031);
        assert.equal(info.mock.callCount(), 1);
    });
}

test('only a successful access report denying this title clears an already mounted Details view', async t => {
    register(new URL('./helpers/AppAssetsLoader.js', import.meta.url));
    const { App } = await import('../src/main.js');
    const { page, app, key, play } = detailsFixture(t, 'cinematic');
    t.mock.method(auth, 'isAuthenticated', () => true);
    const item = { series_id: '27', category_id: '4' };
    const membership = captureTitleMembership('series', item);
    let report;
    t.mock.method(SeriesService, 'observeEpisodeAccess', listener => { report = listener; });
    const router = new App();
    router._container = app;
    router._currentPage = page;
    router._viewingTitle = { page, membership };
    router._bindGlobalEvents();
    await page.mount(app, { item, type: 'series' }, membership);
    const clear = t.mock.method(page._art, 'destroy');
    report(['27'], new Map([['27', item]]));
    report(['28'], new Map());
    report(['27'], null);
    assert.equal(membership.current(), false);
    assert.equal(clear.mock.callCount(), 0);
    report(['27'], new Map());
    assert.equal(clear.mock.callCount(), 1);
    assert.equal(page._episodeWindow, null);
    assert.equal(page._item, null);
    key('ArrowDown');
    assert.equal(play.length, 0);
});

test('an obsolete receipt cannot clear a newly admitted view on the same controller', async t => {
    const { page, app } = detailsFixture(t, 'sidebar');
    const item = { series_id: '27', category_id: '4' };
    const first = { current: () => true };
    await page.mount(app, { item, type: 'series' }, first);
    page._clearDetailsView();
    const fresh = { ...item, category_id: '8' };
    await page._mountDetails(fresh);
    page.onAccessDenied(first);
    assert.equal(page._item, fresh);
    assert.ok(page._episodeWindow);
});
