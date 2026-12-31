import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import Watch from '../src/services/WatchHistoryService.js';
import Notifications from '../src/services/EpisodeNotificationsService.js';
import { detailsFixture } from './helpers/DetailsDom.js';

const stylesheet = new URL('../src/pages/details/sidebar.css', import.meta.url);

test('Sidebar styles assign the movie poster and the vertical series rail to their own layouts', () => {
    assert.ok(existsSync(stylesheet), 'Sidebar needs its own stylesheet');
    const css = readFileSync(stylesheet, 'utf8');
    const movie = css.match(/\[data-style=sidebar\]\[data-kind=movie\] \.details-content\s*\{([^}]+)\}/)?.[1] || '';
    const series = css.match(/\[data-style=sidebar\]\[data-kind=series\] \.details-content\s*\{([^}]+)\}/)?.[1] || '';
    const rail = css.match(/\[data-kind=series\] \.details-seasons\s*\{([^}]+)\}/)?.[1] || '';
    assert.match(movie, /grid-template-columns:\s*552px /);
    assert.match(series, /grid-template-columns:\s*392px /);
    assert.match(series, /"poster summary summary"\s*"poster seasons episodes"/);
    assert.match(rail, /flex-direction:\s*column/);
    assert.match(rail, /overflow-y:\s*auto/);
});

test('Sidebar preserves short action labels and lets the Continue title wrap', () => {
    assert.ok(existsSync(stylesheet), 'Sidebar needs its own stylesheet');
    const css = readFileSync(stylesheet, 'utf8');
    const row = css.match(/\[data-kind=series\] #details-actions\s*\{[^}]*flex-wrap:\s*nowrap[^}]*\}/);
    const button = css.match(/\[data-kind=series\] #details-actions button\s*\{[^}]*white-space:\s*nowrap[^}]*\}/);
    const preview = css.match(/\.details-play--continue span\s*\{[^}]*white-space:\s*normal[^}]*\}/);
    assert.ok(row, 'series actions should stay together horizontally');
    assert.ok(button, 'keep short labels intact');
    assert.ok(preview, 'let the episode title use another line');
});

for (const { lang, forward, reverse } of [
    { lang: 'en', forward: 'ArrowRight', reverse: 'ArrowLeft' },
    { lang: 'ar', forward: 'ArrowLeft', reverse: 'ArrowRight' },
]) {
    test('Sidebar crosses between seasons and a single episode column in ' + lang, async t => {
        const { page, mount, key, doc, play } = detailsFixture(t, 'sidebar', lang, 130);
        doc.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
        await mount('series');

        const firstSeason = page._el.seasons.children[0];
        key('ArrowDown');
        assert.equal(doc.activeElement, firstSeason);
        assert.equal(String(firstSeason.getAttribute('aria-pressed')), 'true');
        key(forward);
        const firstEpisode = doc.activeElement;
        assert.equal(firstEpisode.className, 'details-ep');
        assert.equal(Number(firstEpisode.dataset.idx), 0);
        assert.equal(firstSeason.classList.contains('focused'), false);
        key('ArrowDown');
        assert.equal(Number(doc.activeElement.dataset.idx), 1);
        key(reverse);
        assert.equal(doc.activeElement, firstSeason);
        assert.equal(firstEpisode.classList.contains('focused'), false);
        assert.equal(play.length, 0);
    });
}

test('Sidebar keeps focus on an empty season and enters the next populated season with OK', async t => {
    const { page, mount, key, doc, play, info } = detailsFixture(t, 'sidebar');
    await mount('series');

    const [first, empty, next] = page._el.seasons.children;
    key('ArrowDown');
    key('ArrowDown');
    assert.equal(doc.activeElement, empty);
    assert.equal(first.getAttribute('aria-pressed'), 'false');
    assert.equal(empty.getAttribute('aria-pressed'), 'true');
    assert.notEqual(page._el.episodes.textContent.trim(), '');
    assert.equal(page._el.episodes.children.length, 0);
    key('Enter');
    key('ArrowRight');
    assert.equal(doc.activeElement, empty);
    assert.equal(play.length, 0);

    key('ArrowDown');
    assert.equal(doc.activeElement, next);
    assert.equal(empty.getAttribute('aria-pressed'), 'false');
    assert.equal(next.getAttribute('aria-pressed'), 'true');
    key('Enter');
    assert.equal(doc.activeElement.className, 'details-ep');
    key('Enter');
    assert.equal(play.length, 1);
    assert.equal(play[0].contentId, '9000');
    assert.equal(info.mock.callCount(), 1);
});

test('Sidebar reaches all four enabled series actions in reading order at 130 percent', async t => {
    const { page, mount, key, doc, play, season } = detailsFixture(t, 'sidebar', 'ar', 130);
    doc.documentElement.dir = 'rtl';
    Watch.getById.mock.mockImplementation(() => ({ season: '1', episodeIdx: 0 }));
    Notifications.isEnabled.mock.mockImplementation(() => true);
    season[0].title = 'عنوان طويل للفصل الأول من الموسم الأول';
    await mount('series');

    const actions = [
        page._el.actions.querySelector('#details-continue'),
        ...['details-fav', 'details-reset', 'details-notify'].map(id =>
            page._el.actions.children.find(button => button.id === id)),
    ];
    assert.ok(actions.every(Boolean));
    assert.equal(doc.activeElement, actions[0]);
    for (let index = 1; index < actions.length; index++) {
        key('ArrowLeft');
        assert.equal(doc.activeElement, actions[index]);
        assert.equal(actions[index - 1].classList.contains('focused'), false);
    }
    assert.equal(play.length, 0);
});
