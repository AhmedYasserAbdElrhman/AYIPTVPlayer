import test from 'node:test';
import assert from 'node:assert/strict';
import LiveTVPage from '../src/pages/livetv/LiveTVPage.js';
import { AccountScope, configureAccountScope } from '../src/services/AccountScope.js';
import ImageCache from '../src/utils/ImageCache.js';
import { fixture } from './helpers/SettingsDom.js';

const drain = () => new Promise(resolve => setImmediate(resolve));
const icon = 'https://example.invalid/icon.png';

function liveLogos(t, fetch) {
    ImageCache.beginPage(null); // Live never opts into warm posters.
    const scope = new AccountScope({});
    scope.bind({}, () => true);
    configureAccountScope(scope);
    const page = new LiveTVPage();
    const { element } = fixture(t, { beforeCleanup: () => page.destroy() });
    const original = globalThis.fetch;
    const observer = globalThis.IntersectionObserver;
    globalThis.fetch = t.mock.fn(fetch);
    globalThis.IntersectionObserver = class {
        constructor(callback) { this.callback = callback; }
        observe(img) { this.image = img; }
        unobserve() {}
        disconnect() {}
    };
    t.after(() => {
        ImageCache.clear();
        configureAccountScope(null);
        globalThis.fetch = original;
        if (observer) globalThis.IntersectionObserver = observer;
        else delete globalThis.IntersectionObserver;
    });
    t.mock.method(page, '_hasFavourite', () => false);
    page._el.chList = element();
    page._setupImgObserver();
    function show(url = icon) {
        page._createChCard({ stream_id: 7, stream_icon: url }, 0);
        const img = page._imgObs.image;
        img.isConnected = true;
        page._imgObs.callback([{ target: img, isIntersecting: true }]);
        return img;
    }
    return { show, scope, fetch: globalThis.fetch };
}

test('Live logo misses survive row recycling only on the current page, with no warm poster reuse', async t => {
    const valid = 'https://example.invalid/available.png';
    const { show, fetch } = liveLogos(t, async url => url === valid
        ? new Response(new Blob(['synthetic'])) : { ok: false, status: 404 });
    show();
    const loaded = show(valid);
    await drain();
    assert.match(loaded.src, /^blob:/);
    loaded.dispatchEvent({ type: 'load' });
    const recycled = show();
    await drain();
    assert.equal(recycled.style.display, 'none');
    assert.equal(fetch.mock.callCount(), 2);

    ImageCache.beginPage(() => true);
    const next = { isConnected: true, classList: { add() {} } };
    ImageCache.load(valid, next);
    ImageCache.load(icon, { isConnected: true, style: {} });
    await drain();
    assert.notEqual(next.src, loaded.src);
    assert.equal(fetch.mock.callCount(), 4);
});

test('a Live logo cannot paint or start another transfer after the account changes', async t => {
    const { show, fetch, scope } = liveLogos(t, async () => new Response(new Blob(['synthetic'])));
    const late = show();
    scope.bind({}, () => true);
    await drain();
    assert.equal(late.src, undefined);
    show('https://example.invalid/other.png');
    assert.equal(fetch.mock.callCount(), 1);
});
