import test from 'node:test';
import assert from 'node:assert/strict';
import { MediaTracks } from '../src/services/MediaTracks.js';

test('requires verified switching and offers only meaningful alternatives', () => {
    const track = id => ({ id, language: 'en' });
    const adapter = { read: () => ({ options: [track('one'), track('two')] }), select: () => true };
    assert.equal(new MediaTracks(adapter).options('audio'), null);
    adapter.verified = true;
    const tracks = new MediaTracks(adapter);
    assert.equal(tracks.options('audio').options.length, 2);
    adapter.read = () => ({ options: [track('one')] });
    assert.equal(tracks.options('audio'), null);
    adapter.read = () => ({ options: [track('one'), track('two')], switchable: false });
    assert.equal(tracks.options('audio'), null);
});

test('restores a logical choice after delayed retry data and discards it on a new source', () => {
    let state = null;
    let announce;
    const writes = [];
    const adapter = {
        verified: true,
        read: () => state,
        select(kind, id) { writes.push([kind, id]); state.selected = id; return true; },
        subscribe(callback) { announce = callback; return () => { announce = null; }; },
    };
    const tracks = new MediaTracks(adapter);
    assert.equal(tracks.options('captions'), null);
    state = { options: [{ id: 'default' }, { id: 'off' }], selected: 'default' };
    announce();
    assert.equal(tracks.select('captions', 'off'), true);
    tracks.beforeLoad();
    assert.equal(tracks.options('captions'), null);
    state = null;
    announce();
    state = { options: [{ id: 'off' }, { id: 'default' }], selected: 'default' };
    announce();
    assert.deepEqual(writes, [['captions', 'off'], ['captions', 'off']]);
    tracks.destroy();
    assert.equal(announce, null);
    new MediaTracks(adapter).refresh();
    assert.equal(writes.length, 2);
});

test('applies exact language before description and respects a manual choice after retry', () => {
    const audio = {
        options: [
            { id: 'source', role: 'default' },
            { id: 'description', language: 'ar', description: true },
            { id: 'egypt', language: 'ar-EG' },
        ], selected: 'source',
    };
    const adapter = {
        verified: true,
        read: kind => kind === 'audio' ? audio : null,
        select(kind, id) { audio.selected = id; return true; },
    };
    const tracks = new MediaTracks(adapter);
    tracks.setPreferences({ 'audio.language': 'ar-EG', 'audio.description': true }, 'en');
    tracks.refresh();
    assert.equal(audio.selected, 'egypt');
    assert.equal(tracks.select('audio', 'description'), true);
    tracks.beforeLoad();
    audio.selected = 'source';
    tracks.refresh();
    assert.equal(audio.selected, 'description');
});

test('optional off preserves explicitly forced captions, and unknown audio is never inferred', () => {
    const states = {
        audio: { options: [{ id: 'unknown' }], selected: 'unknown' },
        captions: {
            options: [{ id: 'off', role: 'off' }, { id: 'forced', language: 'ar', forced: true },
                { id: 'ordinary', language: 'ar', forced: false }], selected: 'ordinary',
        },
    };
    const tracks = new MediaTracks({
        verified: true, read: kind => states[kind],
        select(kind, id) { states[kind].selected = id; return true; },
    });
    tracks.setPreferences({ 'captions.mode': 'off' }, 'ar');
    tracks.refresh();
    assert.equal(states.captions.selected, 'forced');
    tracks.setPreferences({ 'captions.mode': 'different' }, 'ar');
    assert.equal(states.captions.selected, 'forced');
});

test('delayed metadata retries a failed preference and selects explicit SDH without guessing tags', () => {
    let state;
    let callback;
    let attempt = 0;
    const tracks = new MediaTracks({
        verified: true, read: kind => kind === 'captions' ? state : null,
        select(kind, id) {
            if (++attempt === 1) return false;
            state.selected = id;
            return true;
        },
        subscribe(notify) { callback = notify; },
    });
    tracks.setPreferences({ 'captions.mode': 'preferred', 'captions.sdh': true }, 'ar-EG');
    tracks.beforeLoad();
    callback();
    state = { options: [{ id: 'unknown', sdh: true }, { id: 'standard', language: 'ar' },
        { id: 'sdh', language: 'ar', sdh: true }], selected: 'unknown', forcedKnown: true };
    callback();
    assert.equal(state.selected, 'unknown');
    callback();
    assert.equal(state.selected, 'sdh');
});

test('managed cues shift relative to media time without mutation and expose session-scoped delay', () => {
    const cue = { startTime: 1, endTime: 2, text: '<b>السطر ١</b>\nالسطر ٢' };
    const tracks = new MediaTracks({
        verified: true, managedCues: true,
        read: kind => kind === 'captions' ? { options: [{ id: 'managed', managed: true }], selected: 'managed' } : null,
        select: () => false, readCues: () => [cue],
    });
    tracks.refresh();
    assert.equal(tracks.setDelay(300), false);
    assert.equal(tracks.setDelay(500), true);
    assert.equal(tracks.captionText(1), '');
    assert.equal(tracks.captionText(1.5), cue.text);
    assert.equal(tracks.captionText(2.5), '');
    tracks.beforeLoad();
    assert.equal(tracks.captionText(1.5), '');
    tracks.refresh();
    assert.equal(tracks.captionText(1.5), cue.text);
    assert.equal(cue.startTime, 1);
    tracks.destroy();
    assert.equal(tracks.captionText(1.5), '');
});

test('source behavior preserves native output until a preference actually overrides it', () => {
    const captions = {
        options: [{ id: 'default', role: 'default' }, { id: 'off', role: 'off' },
            { id: 'untagged', forced: false }, { id: 'arabic', language: 'ar', forced: false }],
        selected: 'untagged',
    };
    const writes = [];
    const tracks = new MediaTracks({
        verified: true,
        read: kind => kind === 'captions' ? captions : null,
        select(kind, id) { writes.push(id); captions.selected = id; return true; },
    });
    tracks.setPreferences({ 'captions.mode': 'source' }, 'ar');
    assert.deepEqual(writes, []);
    tracks.setPreferences({ 'captions.mode': 'preferred' }, 'ar');
    tracks.setPreferences({ 'captions.mode': 'source' }, 'ar');
    assert.deepEqual(writes, ['arabic', 'default']);
});

test('optional off leaves current captions alone when forced metadata is missing', () => {
    const writes = [];
    const tracks = new MediaTracks({
        verified: true,
        read: kind => kind === 'captions' ? {
            options: [{ id: 'default', role: 'default' }, { id: 'unknown' }, { id: 'off', role: 'off' }],
            selected: 'unknown',
        } : null,
        select(kind, id) { writes.push(id); return true; },
    });
    tracks.setPreferences({ 'captions.mode': 'off' }, 'en');
    assert.deepEqual(writes, []);
});

test('catalog UI caption language follows Arabic and can restore a source that started Off', () => {
    const captions = { selected: null, options: [
        { id: 'off', role: 'off' }, { id: 'arabic', language: 'ar', sdh: true }, { id: 'english', language: 'en' },
    ] };
    const tracks = new MediaTracks({
        verified: true, read: kind => kind === 'captions' ? captions : null,
        select(kind, id) { captions.selected = id; return true; },
    });
    tracks.setPreferences({ 'captions.mode': 'preferred', 'captions.language': 'ui', 'captions.sdh': true }, 'ar');
    assert.equal(captions.selected, 'arabic');
    tracks.setPreferences({ 'captions.mode': 'source', 'captions.language': 'ui' }, 'ar');
    assert.equal(captions.selected, 'off');
});

test('automatic caption suppression keeps the active forced or potentially forced track', () => {
    const captions = { selected: 'active', options: [
        { id: 'off', role: 'off' }, { id: 'active', language: 'fr', forced: true },
        { id: 'unrelated', language: 'en', forced: true },
    ] };
    const tracks = new MediaTracks({
        verified: true, read: kind => kind === 'captions' ? captions : null,
        select(kind, id) { captions.selected = id; return true; },
    });
    tracks.setPreferences({ 'captions.mode': 'off', 'captions.language': 'en' }, 'en');
    assert.equal(captions.selected, 'active');
    delete captions.options[1].forced;
    tracks.setPreferences({ 'captions.mode': 'forced', 'captions.language': 'en' }, 'en');
    assert.equal(captions.selected, 'active');
});

test('preferred and different-language captions preserve an active forced track', () => {
    const captions = { selected: 'forced', options: [
        { id: 'ordinary', language: 'en', forced: false }, { id: 'forced', language: 'fr', forced: true },
    ] };
    const audio = { selected: 'french', options: [{ id: 'french', language: 'fr' }] };
    const tracks = new MediaTracks({
        verified: true, read: kind => kind === 'captions' ? captions : audio,
        select(kind, id) { captions.selected = id; return true; },
    });
    for (const mode of ['preferred', 'different']) {
        tracks.setPreferences({ 'captions.mode': mode, 'captions.language': 'en' }, 'en');
        assert.equal(captions.selected, 'forced');
    }
});

test('optional Off suppresses a classified ordinary track when only unrelated forced tracks are offered', () => {
    const captions = { selected: 'ordinary', options: [
        { id: 'off', role: 'off' }, { id: 'ordinary', language: 'en', forced: false },
        { id: 'forced', language: 'fr', forced: true },
    ] };
    const tracks = new MediaTracks({
        verified: true, read: kind => kind === 'captions' ? captions : null,
        select(kind, id) { captions.selected = id; return true; },
    });
    tracks.setPreferences({ 'captions.mode': 'off', 'captions.language': 'en' }, 'en');
    assert.equal(captions.selected, 'off');
});

test('source behavior restores Off when the adapter initially omits its selection', () => {
    const captions = { options: [
        { id: 'off', role: 'off' }, { id: 'arabic', language: 'ar', forced: false },
    ] };
    const tracks = new MediaTracks({
        verified: true, read: kind => kind === 'captions' ? captions : null,
        select(kind, id) { captions.selected = id; return true; },
    });
    tracks.setPreferences({ 'captions.mode': 'preferred', 'captions.language': 'ui' }, 'ar');
    assert.equal(captions.selected, 'arabic');
    tracks.setPreferences({ 'captions.mode': 'source' }, 'ar');
    assert.equal(captions.selected, 'off');
});

test('audio description follows the actual source-default track language before the Default shortcut or current audio', () => {
    const audio = { selected: 'current', defaultId: 'english', options: [
        { id: 'shortcut', role: 'default' }, { id: 'current', language: 'ar' },
        { id: 'arabic-ad', language: 'ar', description: true }, { id: 'english', language: 'en' },
        { id: 'english-ad', language: 'en', description: true },
    ] };
    const tracks = new MediaTracks({
        verified: true, read: kind => kind === 'audio' ? audio : null,
        select(kind, id) { audio.selected = id; return true; },
    });
    tracks.setPreferences({ 'audio.language': 'default', 'audio.description': true }, 'ar');
    assert.equal(audio.selected, 'english-ad');
});
