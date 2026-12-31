import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { detailsFixture } from './helpers/DetailsDom.js';

for (const [language, size, count, forward, back] of [
    ['en', 100, 5, 'ArrowRight', 'ArrowLeft'],
    ['en', 115, 4, 'ArrowRight', 'ArrowLeft'],
    ['ar', 130, 3, 'ArrowLeft', 'ArrowRight'],
]) {
    test('Cinematic mounts a ' + count + '-card strip and moves logically in ' + language, async t => {
        const { doc, page, mount, key, play, info } = detailsFixture(t, 'cinematic', language, size);
        await mount('series');

        key('ArrowDown');
        assert.equal(doc.activeElement.dataset.season, '1');
        key(forward);
        assert.equal(doc.activeElement.dataset.season, '2');
        key('ArrowDown');
        assert.equal(doc.activeElement.dataset.season, '2', 'empty season keeps its selected tab');

        const disposed = [];
        t.mock.method(page._art, 'still', episode => () => disposed.push(episode.id));
        key(back);
        assert.equal(doc.activeElement.dataset.season, '1');
        key('Enter');
        const strip = page._el.episodes.children[0];
        assert.equal(strip.className, 'catalogue-strip');
        assert.equal(strip.children.length, count);
        const first = doc.activeElement;
        assert.equal(Number(first.dataset.idx), 0);

        for (let index = 0; index < count; index++) key(forward);
        assert.equal(strip.children.length, count);
        assert.equal(Number(doc.activeElement.dataset.idx), count);
        assert.equal(first.classList.contains('focused'), false);
        assert.equal(strip.contains(first), false);
        assert.deepEqual(disposed, ['1000']);
        assert.equal(strip.children.filter(button => button.classList.contains('focused')).length, 1);

        key('ArrowUp');
        assert.equal(doc.activeElement.dataset.season, '1');
        assert.equal(play.length, 0);
        assert.equal(info.mock.callCount(), 1);
    });
}

test('Cinematic CSS scopes the full-bleed artwork and strip to the mounted style', async () => {
    const css = await readFile(new URL('../src/pages/details/cinematic.css', import.meta.url), 'utf8')
        .catch(error => {
            if (error.code !== 'ENOENT') throw error;
            return '';
        });
    const scope = '.details-page[data-style=cinematic]';
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, '').match(/[^{}]+\{[^{}]*\}/g) ?? [];
    assert.ok(rules.length, 'Cinematic has its own stylesheet');
    for (const rule of rules) {
        const selectors = rule.slice(0, rule.indexOf('{')).split(',');
        assert.ok(selectors.every(selector => selector.includes(scope)), rule);
    }
    assert.match(css, /\.details-bg::after\s*\{[^}]*linear-gradient/);
    assert.match(css, /\[dir=rtl\][^{]*\{[^}]*--cinematic-scrim-direction:\s*to left/);
    // 1180 px of summary plus 96 px of safe area occupies 66.5% of the TV viewport.
    assert.match(css, /rgba\(0, 0, 0, 0\.7\) 67%, transparent 82%/);
    assert.match(css, /\.details-backdrop-image\s*\{[^}]*object-fit:\s*cover/);
    assert.match(css, /\.details-poster\.details-poster--cover-fallback\s*\{[^}]*display:\s*block/);
    assert.match(css, /\.details-seasons\s*\{[^}]*overflow-x:\s*auto/);
    assert.match(css, /\.catalogue-strip\s*\{[^}]*grid-template-rows:[^;}]+;/);
    assert.match(css, /\.details-episode-still\s*\{[^}]*object-fit:\s*cover/);
});
