import assert from 'node:assert/strict';
import test from 'node:test';
import { detailsFixture } from './helpers/DetailsDom.js';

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
        assert.ok(page._episodeEls.length < 30);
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
