import test from 'node:test';
import assert from 'node:assert/strict';
import { videoFitOptions } from '../src/services/PlaybackPolicy.js';
import TemplateEngine from '../src/utils/templateEngine.js';
import QuickSettings from '../src/components/QuickSettings/QuickSettings.js';

test('Quick Settings shares all three localized fit values', () => {
    const fit = videoFitOptions('ar');
    assert.deepEqual(fit.map(item => item.value), ['contain', 'cover', 'fill']);
    assert.ok(fit.every(item => /[\u0600-\u06ff]/.test(item.label)));
});

test('Back during delayed template readiness never opens the retired panel', async t => {
    const listeners = new Map();
    const document = {
        addEventListener: (type, handler) => listeners.set(type, handler),
        removeEventListener: type => listeners.delete(type),
    };
    const previous = globalThis.document;
    globalThis.document = document;
    t.after(() => { globalThis.document = previous; });
    let resolve;
    t.mock.method(TemplateEngine, 'fetch', () => new Promise(done => { resolve = done; }));
    let pop;
    const navigation = {
        pushLayer(callback) { pop = callback; return () => { pop = null; }; },
        requestBack: t.mock.fn(),
    };
    const host = { append: t.mock.fn() };
    const background = {
        contains: () => false,
        getAttribute: () => null,
        setAttribute() {},
        removeAttribute() {},
    };
    const close = t.mock.fn();
    const settings = new QuickSettings(navigation);
    assert.equal(settings.open(host, background, { onClose: close }), true);
    assert.equal(settings.open(host, background, {}), false);
    listeners.get('keydown')({
        key: 'Escape', preventDefault() {}, stopImmediatePropagation() {},
    });
    assert.equal(navigation.requestBack.mock.callCount(), 1);
    pop();
    resolve('late template');
    await Promise.resolve();
    assert.equal(settings.active, false);
    assert.equal(host.append.mock.callCount(), 0);
    assert.equal(close.mock.callCount(), 1);
    assert.equal(listeners.size, 0);
});
