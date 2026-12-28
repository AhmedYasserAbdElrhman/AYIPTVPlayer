import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';

const root = 'https://list.invalid/folder/list.m3u8';
const first = '#EXTINF:-1 tvg-id="same" group-title="أخبار, محلي",قناة, أولى\n../first.m3u8?token=one';
const second = '#EXTINF:-1 tvg-id="same",Second\nhttps://media.invalid/second.m3u8';
const list = rows => '\uFEFF#EXTM3U\r\n' + rows.join('\r\n');
const parser = async (body, options = {}) => {
    const { parsePlaylist } = await import('../src/sources/PlaylistParser.js');
    return parsePlaylist(new Response(body).body, root, { crypto: webcrypto, ...options });
};

test('parses quoted commas, Arabic, BOM, relative URLs and reordered duplicate IDs', async () => {
    const parsed = await parser(list([first, second, first]));
    assert.deepEqual(parsed.counts, { valid: 2, rejected: 1, groups: 2 });
    assert.equal(parsed.entries[0].name, 'قناة, أولى');
    assert.equal(parsed.entries[0].group, 'أخبار, محلي');
    assert.equal(parsed.entries[0].url, 'https://list.invalid/first.m3u8?token=one');
    const refreshed = await parser(list([second, first.replace('token=one', 'token=two')]));
    assert.equal(parsed.entries[0].id, refreshed.entries[1].id);
    assert.notEqual(parsed.entries[0].id, parsed.entries[1].id);
});

test('rejects HLS, ambiguous and executable input even after otherwise valid rows', async () => {
    for (const body of [
        list([first, second, '#EXT-X-TARGETDURATION:9']), list(['#EXT-X-STREAM-INF:BANDWIDTH=5', first]),
        list([first]), '<html>form</html>', list([first, second, '#EXTVLCOPT:http-user-agent=Injected']),
        list([first, second, '/unlabelled.m3u8']), list([first, second, '#EXTINF:-1 tvg-id="unfinished,Stray']),
    ]) await assert.rejects(parser(body), error => ['manifest', 'invalid'].includes(error.code));
});

test('rejects an unsafe stream without exposing its text', async () => {
    const parsed = await parser(list([first, second, '#EXTINF:-1,Bad\njavascript:alert(1)']));
    assert.equal(parsed.counts.rejected, 1);
    assert.equal(parsed.entries.length, 2);
});

test('bounds bytes, lines, entries and read duration and cancels pending reads', async () => {
    for (const limits of [{ bytes: 20 }, { lines: 3 }, { entries: 1 }]) {
        await assert.rejects(parser(list([first, second]), { limits }), error => error.code === 'limit');
    }
    const { fetchPlaylist } = await import('../src/sources/PlaylistSource.js');
    let cancelled = false;
    const fetch = async () => new Response(new ReadableStream({ cancel() { cancelled = true; } }));
    await assert.rejects(fetchPlaylist(root, { fetch, limits: { milliseconds: 5 } }), error => error.code === 'timeout');
    assert.equal(cancelled, true);
    const controller = new AbortController();
    const result = fetchPlaylist(root, { fetch, signal: controller.signal });
    controller.abort();
    await assert.rejects(result, error => error.code === 'cancelled');
});

test('failed CORS or opaque fetch exposes a classified error and uses the explicit safe fetch policy', async () => {
    const { fetchPlaylist } = await import('../src/sources/PlaylistSource.js');
    const fetch = async (_url, options) => {
        assert.equal(options.mode, 'cors');
        assert.equal(options.redirect, 'error');
        assert.equal(options.credentials, 'omit');
        assert.equal(options.cache, 'no-store');
        assert.equal(options.referrerPolicy, 'no-referrer');
        throw new TypeError('private query token');
    };
    await assert.rejects(fetchPlaylist(root, { fetch }), { message: 'unreadable', code: 'unreadable' });
    await assert.rejects(fetchPlaylist(root, { fetch: async () => ({ type: 'opaque' }) }), { code: 'unreadable' });
});

test('rejects positive-duration media segments even without HLS markers', async () => {
    const body = list(['#EXTINF:9,Segment 1\none.ts', '#EXTINF:9,Segment 2\ntwo.ts']);
    await assert.rejects(parser(body), { code: 'manifest' });
});

test('two labels for the same URL do not make a single presentation an independent list', async () => {
    const body = list([first, first.replace('tvg-id="same"', 'tvg-id="alternate-label"')]);
    await assert.rejects(parser(body), { code: 'manifest' });
});

test('rejects literal fragments and collapses equivalent stream addresses', async () => {
    const stream = '#EXTINF:-1 tvg-id="one",One\nhttps://list.invalid/live';
    for (const alias of ['/live#', '/live#unused', 'https://LIST.invalid:443/folder/../live', '/l%69ve', '/live?']) {
        await assert.rejects(parser(list([stream, '#EXTINF:-1 tvg-id="two",Two\n' + alias])), { code: 'manifest' });
    }
    const { safePlaylistUrl } = await import('../src/sources/PlaylistParser.js');
    assert.equal(safePlaylistUrl('/live#', root), null);
    assert.equal(safePlaylistUrl('/live%23', root).pathname, '/live%23');
});
