import assert from 'node:assert/strict';
import test from 'node:test';
import { eligibleNextEpisode, playbackPolicy } from '../src/services/PlaybackPolicy.js';
import SleepTimer, { validSleepCheckpoint } from '../src/services/SleepTimer.js';

test('next requires an identified active and adjacent episode in the same season', () => {
    const active = { id: '7', season: 1 };
    const next = { id: '8', season: 1 };
    const candidate = (episodes, id = '7') => eligibleNextEpisode(episodes, 0, id, '1');
    assert.equal(candidate([active, next]), next);
    for (const episode of [null, { ...next, id: '7' }, { ...next, season: 2 },
        { ...next, locked: '1' }, { ...next, hidden: true }, { ...next, failed: true }]) {
        assert.equal(candidate([active, episode]), null);
    }
    assert.equal(candidate([active, next], '4'), null);
    assert.equal(playbackPolicy().nextEpisode, 'off');
    assert.equal(playbackPolicy({ 'player.nextEpisode': 'auto' }).nextEpisode, 'auto');
});

test('sleep is an absolute deadline that can warn, restore and expire exactly once', () => {
    let now = 1_000;
    let expired = 0;
    const timer = new SleepTimer({ now: () => now, change: () => {}, expire: () => ++expired });
    timer.start(15, false);
    const checkpoint = timer.checkpoint();
    assert.deepEqual(checkpoint, { value: 15, deadline: 901_000 });
    assert.equal(validSleepCheckpoint(checkpoint, now), true);
    now += 14 * 60_000;
    assert.equal(timer.status().warning, true);
    timer.destroy();
    const restored = new SleepTimer({ now: () => now, change: () => {}, expire: () => ++expired });
    restored.restore(checkpoint, false);
    assert.equal(restored.status().seconds, 60);
    now = checkpoint.deadline;
    assert.equal(validSleepCheckpoint(checkpoint, now), false);
    assert.equal(restored.check(), false);
    assert.equal(restored.check(), true);
    assert.equal(expired, 1);
    restored.destroy();
});

test('end-of-item uses VOD end and is unavailable on Live', () => {
    let expired = 0;
    const timer = new SleepTimer({ change: () => {}, expire: () => ++expired });
    assert.equal(timer.start('end', true), false);
    assert.equal(timer.start('end', false), true);
    assert.equal(timer.check(false), true);
    assert.equal(timer.check(true), false);
    assert.equal(timer.check(true), true);
    assert.equal(expired, 1);
});

test('restore reports expiry when the deadline passes during validation and normalizes untimed checkpoints', () => {
    let calls = 0;
    let expired = 0;
    const timer = new SleepTimer({ now: () => ++calls < 2 ? 49 : 50, change: () => {}, expire: () => ++expired });
    assert.equal(timer.restore({ value: 15, deadline: 50 }, false), false);
    assert.equal(expired, 1);
    assert.equal(timer.restore({ value: 'end' }, false), true);
    assert.deepEqual(timer.checkpoint(), { value: 'end', deadline: null });
    assert.equal(expired, 1);
    timer.destroy();
});
