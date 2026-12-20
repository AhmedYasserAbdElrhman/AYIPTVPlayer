import test from 'node:test';
import assert from 'node:assert/strict';
import SplashPage from '../src/pages/splash/SplashPage.js';
import XtreamAuth from '../src/api/XtreamAuth.js';
import Settings from '../src/config/settings.js';
import Cache from '../src/utils/cache.js';
import { fetchWithCache } from '../src/utils/cacheHelpers.js';

test('startup routes to Home as soon as authentication finishes', async t => {
    const splash = new SplashPage();
    const session = {};
    t.mock.method(Settings, 'init', async () => {});
    t.mock.method(splash, '_hasSavedCredentials', () => true);
    t.mock.method(XtreamAuth, 'restoreSession', async () => session);
    splash._preloadContent = () => assert.fail('catalogue preload blocks startup');
    assert.equal(await splash.run(), session);
});

test('Home and catalogue share a pending load, but errors can be retried', async () => {
    const cache = new Cache();
    let calls = 0;
    const load = () => fetchWithCache(cache, 'items', async () => { calls++; return [42]; });
    await Promise.all([load(), load()]);
    assert.equal(calls, 1);
    cache.clear();
    await assert.rejects(fetchWithCache(cache, 'items', async () => { throw new Error('offline'); }));
    assert.deepEqual(await load(), [42]);
    assert.equal(calls, 2);
});

test('an old request cannot overwrite the current catalogue after cache reset or refresh', async () => {
    for (const forceRefresh of [false, true]) {
        const cache = new Cache();
        let finish;
        const first = fetchWithCache(cache, 'items', () => new Promise(resolve => { finish = resolve; }));
        if (!forceRefresh) cache.clear();
        await fetchWithCache(cache, 'items', async () => ['new'], { forceRefresh });
        finish(['old']);
        await first;
        assert.deepEqual(cache.get('items'), ['new']);
    }
});
