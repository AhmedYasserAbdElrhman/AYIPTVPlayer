import assert from 'node:assert/strict';
import test from 'node:test';
import { moveInSeries, moviePercent } from '../src/pages/details/DetailsLayout.js';

const base = { season: 1, seasons: 4, episode: 5, count: 10, columns: 4 };
const move = (style, region, dx, dy, patch) => moveInSeries({ ...base, style, region, dx, dy, ...patch });

test('Sidebar crosses the vertical rail in logical directions without skipping the selected season', () => {
    const step = (r, x, y, p) => move('sidebar', r, x, y, { columns: 1, ...p });
    assert.deepEqual(step('seasons', 0, 1), { season: 2 });
    assert.deepEqual(step('seasons', 0, -1), { season: 0 });
    assert.deepEqual(step('seasons', 0, -1, { season: 0 }), { region: 'actions' });
    assert.deepEqual(step('seasons', 1, 0), { episode: 5 });
    assert.deepEqual(step('episodes', -1, 0), { region: 'seasons' });
    assert.deepEqual(step('episodes', 0, 1), { episode: 6 });
    assert.deepEqual(step('episodes', 0, -1, { episode: 0 }), { region: 'actions' });
    assert.equal(step('seasons', 1, 0, { count: 0 }), null);
});

test('Cinematic preserves logical indices outside the visible strip', () => {
    assert.deepEqual(move('cinematic', 'episodes', 1, 0), { episode: 6 });
    assert.deepEqual(move('cinematic', 'episodes', 0, -1), { region: 'seasons' });
    assert.equal(move('cinematic', 'episodes', 0, 1), null);
    assert.deepEqual(move('cinematic', 'seasons', 0, 1), { episode: 5 });
});

test('Quick Browse grid clamps a partial row and never wraps across row edges', () => {
    assert.deepEqual(move('quick-browse', 'episodes', 0, 1, { episode: 7 }), { episode: 9 });
    assert.deepEqual(move('quick-browse', 'episodes', 0, -1, { episode: 9 }), { episode: 5 });
    assert.equal(move('quick-browse', 'episodes', -1, 0, { episode: 4 }), null);
    assert.equal(move('quick-browse', 'episodes', 1, 0, { episode: 7 }), null);
    assert.equal(move('quick-browse', 'episodes', 0, 1, { episode: 9 }), null);
    assert.deepEqual(move('quick-browse', 'episodes', 0, -1, { episode: 2 }), { region: 'seasons' });
});

test('movie progress is derived from a valid resumable position and private visits never read it', () => {
    const read = () => ({ currentTime: 55, duration: 100 });
    const hidden = () => assert.fail('private progress read');
    assert.equal(moviePercent({}, {}, read), 55);
    assert.equal(moviePercent({ hideRecent: true }, {}, hidden), null);
    assert.equal(moviePercent({ progress: false }, {}, hidden), null);
    assert.equal(moviePercent({}, { 'player.resume': 'start-over' }, hidden), null);
    for (const time of [0, 8, 95, 150, NaN]) {
        assert.equal(moviePercent({}, {}, () => ({ currentTime: time, duration: 100 })), null);
    }
    assert.equal(moviePercent({}, {}, () => ({ currentTime: 32 })), null);
});
