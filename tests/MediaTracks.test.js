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
