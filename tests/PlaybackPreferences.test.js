import assert from 'node:assert/strict';
import test from 'node:test';
import { playbackPolicy, seekTarget, resumePosition, streamInformation } from '../src/services/PlaybackPolicy.js';
import { createCatalog } from '../src/settings/domain/definitions.js';

test('playback defaults and valid seek pairs are enforced at the domain and consumer boundaries', () => {
    assert.deepEqual(playbackPolicy(), { controls: 4, seek: 10, fastSeek: 30, fit: 'contain', resume: 'ask', prompt: 8, nextEpisode: 'off' });
    const pair = { 'player.seekSeconds': 30, 'player.fastSeekSeconds': 15 };
    assert.equal(createCatalog().valid('account', pair), false);
    assert.equal(playbackPolicy(pair).seek, 10);
    assert.equal(playbackPolicy(pair).fastSeek, 30);
    assert.equal(createCatalog().valid('account', { ...pair, 'player.fastSeekSeconds': 60 }), true);
});

test('seek respects duration and snaps to the nearest reachable boundary', () => {
    const ranges = { length: 2, start: index => [10, 60][index], end: index => [40, 100][index] };
    assert.equal(seekTarget(0, 100, ranges), 10);
    assert.equal(seekTarget(52, 100, ranges), 60);
    assert.equal(seekTarget(300, 100, ranges), 100);
    assert.equal(seekTarget(30, Infinity, ranges), null);
    assert.equal(seekTarget(30, 100, { length: 0 }), null);
});

test('resume rejects early, completed and unavailable positions', () => {
    const ranges = { length: 1, start: () => 0, end: () => 100 };
    assert.equal(resumePosition({ currentTime: 9, duration: 100 }), null);
    assert.equal(resumePosition({ currentTime: 10, duration: 100 }, 100, ranges), 10);
    assert.equal(resumePosition({ currentTime: 94, duration: 100 }, 100, ranges), 94);
    assert.equal(resumePosition({ currentTime: 95, duration: 100 }), null);
    assert.equal(resumePosition({ currentTime: 94, duration: 100 }, 90, ranges), null);
    assert.equal(resumePosition({ currentTime: 20, duration: 100 }, 100, { length: 0 }), null);
});

test('stream information emits only measured, allowlisted fields', () => {
    const video = { videoWidth: 1920, videoHeight: 1080, currentTime: 25,
        buffered: { length: 2, start: i => i * 20, end: i => i * 20 + 10 }, src: 'private' };
    assert.deepEqual(streamInformation(video, 'private', 3), { width: 1920, height: 1080, buffer: 5, retries: 3 });
    assert.deepEqual(streamInformation({}, 'hls', 0), { transport: 'hls', retries: 0 });
});
