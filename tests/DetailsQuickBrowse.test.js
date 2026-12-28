import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { detailsFixture } from './helpers/DetailsDom.js';

const stylesheet = new URL('../src/pages/details/quick-browse.css', import.meta.url);
const scope = '.details-page[data-style=quick-browse]';

function rule(css, selector) {
    const start = css.indexOf(selector + ' {');
    assert.notEqual(start, -1, 'missing ' + selector);
    return css.slice(start, css.indexOf('}', start));
}

test('Quick Browse movie places its story beneath the poster and actions', async t => {
    const { app, doc, page, mount } = detailsFixture(t, 'quick-browse');
    await mount('movie');
    const root = app.querySelector('.details-page');
    assert.equal(root.dataset.kind, 'movie');
    assert.equal(root.dataset.style, 'quick-browse');
    assert.equal(page._el.plot.textContent, 'Synopsis');
    assert.equal(doc.activeElement, page._playBtn);

    const css = readFileSync(stylesheet, 'utf8');
    const movie = scope + '[data-kind=movie]';
    assert.match(rule(css, movie + ' .details-story-label'), /grid-column:\s*1\s*\/\s*-1/);
    assert.match(rule(css, movie + ' .details-plot'), /grid-column:\s*1\s*\/\s*-1/);
    assert.match(rule(css, movie + ' .details-plot'), /grid-row:\s*story/);
});

test('Quick Browse mirrors season and column movement while clamping a ragged grid', async t => {
    const { season, page, doc, key, mount, play } = detailsFixture(t, 'quick-browse', 'ar', 130);
    season.splice(5);
    await mount('series');
    const focusedEpisode = () => Number(doc.activeElement.dataset.idx);
    const focusedSeason = () => String(doc.activeElement.dataset.season);

    key('ArrowDown');
    assert.equal(focusedSeason(), '1');
    key('ArrowLeft');
    assert.equal(focusedSeason(), '2');
    assert.equal(doc.activeElement.getAttribute('aria-pressed'), 'true');
    key('Enter');
    assert.equal(focusedSeason(), '2');
    assert.equal(play.length, 0);
    key('ArrowRight');
    assert.equal(focusedSeason(), '1');
    key('Enter');
    assert.equal(focusedEpisode(), 0);
    key('ArrowLeft');
    key('ArrowLeft');
    assert.equal(focusedEpisode(), 2);
    key('ArrowDown');
    assert.equal(focusedEpisode(), 4);
    key('ArrowLeft');
    assert.equal(focusedEpisode(), 4);
    key('ArrowUp');
    assert.equal(focusedEpisode(), 1);
    key('ArrowUp');
    assert.equal(doc.activeElement, page._seasonBtns[0]);

    const css = readFileSync(stylesheet, 'utf8');
    assert.match(rule(css, scope + ' .vlist__row'), /repeat\(var\(--episode-columns\),\s*minmax\(0,\s*1fr\)\)/);
    assert.match(rule(css, scope + ' .details-seasons'), /overflow-x:\s*auto/);
});

test('Quick Browse uses four logical columns at standard text size', async t => {
    const { season, doc, key, mount, play } = detailsFixture(t, 'quick-browse');
    season.splice(6);
    await mount('series', { season: '1', episodeId: season[1].id, scrollTop: 0 });
    assert.equal(doc.activeElement.dataset.idx, 1);
    key('ArrowDown');
    assert.equal(doc.activeElement.dataset.idx, 5);
    key('Enter');
    assert.equal(play.length, 1);
    assert.equal(play[0].contentId, season[5].id);
    assert.equal(play[0].episodes, season);
});
