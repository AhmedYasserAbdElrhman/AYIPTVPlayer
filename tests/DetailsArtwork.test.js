import assert from 'node:assert/strict';
import test from 'node:test';
import ImageCache from '../src/utils/ImageCache.js';

import { createDetailsArtwork } from '../src/pages/details/DetailsArtwork.js';

const COVER = 'https://example.invalid/cover.jpg';
const BACKDROP = 'https://example.invalid/backdrop.jpg';
const STILL = 'https://example.invalid/still.jpg';
const RESPONSE = { ok: true, blob: async () => new Blob(['synthetic'], { type: 'image/jpeg' }) };
const tick = () => new Promise(resolve => setImmediate(resolve));

class Element extends EventTarget {
    children = [];
    attributes = new Map();
    observers = new Set();
    classes = new Set();
    classList = {
        add: name => this.classes.add(name),
        remove: name => this.classes.delete(name),
        contains: name => this.classes.has(name),
    };
    style = {
        set display(value) {
            this.owner.display = value;
            for (const notify of this.owner.observers) queueMicrotask(notify);
        },
        get display() { return this.owner.display || ''; },
        owner: this,
    };
    get isConnected() { return this.parentNode?.isConnected ?? this.connected ?? false; }
    get firstChild() { return this.children[0] ?? null; }
    get src() { return this.attributes.get('src'); }
    set src(value) { this.setAttribute('src', value); }
    setAttribute(name, value) { this.attributes.set(name, value); }
    removeAttribute(name) { this.attributes.delete(name); }
    closest(selector) {
        return selector === '[hidden]' && this.hidden ? this : this.parentNode?.closest(selector);
    }
    appendChild(child) {
        child.parentNode = this;
        this.children.push(child);
    }
    insertBefore(child, before) {
        if (!before) return this.appendChild(child);
        child.parentNode = this;
        this.children.splice(this.children.indexOf(before), 0, child);
    }
    remove() {
        if (!this.parentNode) return;
        this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1);
        this.parentNode = null;
    }
}

class StyleObserver {
    constructor(notify) { this.notify = notify; }
    observe(element) {
        this.element = element;
        element.observers.add(this.notify);
    }
    disconnect() { this.element.observers.delete(this.notify); }
}

function setup(t, options = {}) {
    const pending = [];
    const oldFetch = globalThis.fetch;
    globalThis.fetch = (url, { signal }) => new Promise(resolve => pending.push({ url, signal, resolve }));
    const oldDocument = globalThis.document;
    const oldObserver = globalThis.MutationObserver;
    globalThis.document = { createElement: () => new Element() };
    globalThis.MutationObserver = StyleObserver;
    let allowed = true;
    const root = Object.assign(new Element(), { connected: true });
    const poster = new Element();
    const bg = new Element();
    root.appendChild(poster);
    root.appendChild(bg);
    const artwork = createDetailsArtwork({
        style: 'cinematic', type: 'series', mode: 'normal', poster, bg, current: () => allowed, ...options,
    });
    t.after(() => {
        artwork.destroy();
        ImageCache.clear();
        globalThis.fetch = oldFetch;
        globalThis.document = oldDocument;
        globalThis.MutationObserver = oldObserver;
    });
    return { artwork, poster, bg, root, pending, revoke: () => { allowed = false; } };
}

test('poster styles show the local film placeholder and then the decoded poster', async t => {
    for (const style of ['sidebar', 'quick-browse']) {
        await t.test(style, async t => {
            const { artwork, poster, bg, pending } = setup(t, { style, type: 'movie' });
            artwork.show({});
            const placeholder = poster.firstChild;
            assert.match(placeholder.innerHTML, /class="details-poster-placeholder"/);
            artwork.show({}, { info: { movie_image: COVER, backdrop_path: [BACKDROP] } });
            await tick();
            const image = poster.children[1];
            assert.equal(image.className, 'details-poster-image');
            assert.equal(image.hidden, true);
            assert.deepEqual(pending.map(request => request.url), [COVER]);
            assert.equal(bg.children.length, 0);
            pending[0].resolve(RESPONSE);
            await tick();
            assert.match(image.src, /^blob:/);
            image.dispatchEvent(new Event('load'));
            assert.deepEqual(poster.children, [image]);
            assert.equal(image.hidden, false);
            assert.equal(image.alt, '');
        });
    }
});

test('cinematic details prefer an admitted backdrop to a cover', async t => {
    const { artwork, poster, bg, pending } = setup(t, { type: 'movie' });
    artwork.show({ cover: COVER }, { movie_data: { backdrop_path: ['bad path', BACKDROP] } });
    await tick();
    assert.deepEqual(pending.map(request => request.url), [BACKDROP]);
    assert.equal(poster.children.length, 0);
    const image = bg.firstChild;
    assert.equal(image.className, 'details-backdrop-image');
    pending[0].resolve(RESPONSE);
    await tick();
    image.dispatchEvent(new Event('load'));
    assert.equal(image.hidden, false);
    assert.equal(poster.classList.contains('details-poster--cover-fallback'), false);
});

test('cinematic transfer failure falls back to a cover and decode failure leaves the gradient', async t => {
    const { artwork, poster, bg, pending } = setup(t);
    artwork.show({ cover: COVER }, { info: { backdrop_path: [BACKDROP] } });
    await tick();
    pending[0].resolve({ ok: false });
    await tick();
    assert.equal(bg.children.length, 0);
    assert.deepEqual(pending.map(request => request.url), [BACKDROP, COVER]);
    pending[1].resolve(RESPONSE);
    await tick();
    const image = poster.firstChild;
    assert.equal(poster.classList.contains('details-poster--cover-fallback'), false);
    image.dispatchEvent(new Event('error'));
    assert.equal(poster.children.length, 0);
    assert.equal(poster.classList.contains('details-poster--cover-fallback'), false);
});

test('a cinematic cover uses the fallback class only after decode', async t => {
    const { artwork, poster, bg, pending } = setup(t);
    artwork.show({ cover: COVER });
    await tick();
    artwork.show({ cover: COVER }, { info: { cover: COVER } });
    assert.equal(pending.length, 1);
    const image = poster.firstChild;
    pending[0].resolve(RESPONSE);
    await tick();
    image.dispatchEvent(new Event('load'));
    assert.equal(image.hidden, false);
    assert.equal(bg.children.length, 0);
    assert.equal(poster.classList.contains('details-poster--cover-fallback'), true);
    artwork.destroy();
    assert.equal(poster.classList.contains('details-poster--cover-fallback'), false);
});

test('blocked modes, provider flags and invalid URLs cannot start artwork requests', async t => {
    for (const mode of ['none', 'logos', 'normal']) {
        await t.test(mode, async t => {
            const { artwork, poster, bg, root, pending } = setup(t, { mode });
            const parent = new Element();
            root.appendChild(parent);
            if (mode === 'normal') {
                artwork.show({ locked: '1', cover: COVER, backdrop: BACKDROP });
                await tick();
                assert.equal(pending.length, 0);
                artwork.still({ hidden: true, info: { movie_image: STILL } }, parent);
                artwork.still({ is_locked: 1, info: { movie_image: STILL } }, parent);
                artwork.still({ info: { is_hidden: '1', movie_image: STILL } }, parent);
                await tick();
                assert.equal(pending.length, 0);
                artwork.show({ cover: 'https://user:password@example.invalid/cover.jpg', backdrop: '//example.invalid/x' },
                    { info: { movie_image: 'data:image/jpeg,invalid', backdrop_path: ['javascript:alert(0)', '/am.jpg'] } });
                artwork.still({ info: { movie_image: 'file:///image.jpg' }, cover: STILL }, parent);
            } else {
                artwork.show({ cover: COVER, backdrop: BACKDROP });
                artwork.still({ info: { movie_image: STILL } }, parent);
            }
            await tick();
            assert.equal(pending.length, 0);
            assert.equal(bg.children.length + poster.children.length + parent.children.length, 0);
        });
    }
});

test('an attached cinematic episode gets one still as the first child and recycles it safely', async t => {
    const { artwork, root, pending } = setup(t);
    const row = new Element();
    const label = new Element();
    row.appendChild(label);
    artwork.still({ info: { movie_image: STILL } }, row);
    const previous = row.firstChild;
    const dispose = artwork.still({ info: { movie_image: 'bad', cover_big: STILL } }, row);
    const still = row.firstChild;
    assert.deepEqual(row.children, [still, label]);
    assert.notEqual(still, previous);
    assert.equal(still.className, 'details-episode-still');
    assert.equal(still.hidden, true);
    assert.equal(pending.length, 0);
    root.appendChild(row);
    await tick();
    assert.deepEqual(pending.map(request => request.url), [STILL]);
    pending[0].resolve(RESPONSE);
    await tick();
    still.dispatchEvent(new Event('load'));
    assert.equal(still.hidden, false);
    dispose();
    assert.equal(still.src, undefined);
    assert.deepEqual(row.children, [label]);
});

test('detached, hidden and non-cinematic rows never start still requests', async t => {
    for (const style of ['cinematic', 'sidebar', 'quick-browse']) {
        await t.test(style, async t => {
            const { artwork, root, pending } = setup(t, { style });
            const detached = new Element();
            const hidden = Object.assign(new Element(), { hidden: true });
            root.appendChild(hidden);
            const connected = new Element();
            if (style !== 'cinematic') root.appendChild(connected);
            for (const row of [detached, hidden, connected]) artwork.still({ info: { movie_image: STILL } }, row);
            await tick();
            assert.equal(pending.length, 0);
            assert.ok([detached, hidden, connected].every(row => row.children.length === 0));
        });
    }
});

test('a detached row receives no late image and teardown cancels pending hero and still subscriptions', async t => {
    const { artwork, poster, root, pending } = setup(t);
    const detached = new Element();
    const row = new Element();
    root.appendChild(detached);
    root.appendChild(row);
    artwork.show({ cover: COVER });
    artwork.still({ info: { movie_image: STILL } }, detached);
    artwork.still({ info: { movie_image: 'https://example.invalid/other.jpg' } }, row);
    await tick();
    const image = detached.firstChild;
    const cover = poster.firstChild;
    const still = row.firstChild;
    detached.remove();
    pending[1].resolve(RESPONSE);
    await tick();
    assert.equal(image.src, undefined);
    assert.equal(image.hidden, true);
    artwork.destroy();
    assert.equal(row.firstChild, null);
    assert.ok(pending[0].signal.aborted && pending[2].signal.aborted);
    for (const request of pending) request.resolve(RESPONSE);
    await tick();
    assert.equal(cover.src, undefined);
    assert.equal(still.src, undefined);
    assert.equal(poster.firstChild, null);
});

test('revocation after a blob assignment blocks a decoded backdrop from showing', async t => {
    const { artwork, bg, pending, revoke } = setup(t);
    artwork.show({ backdrop: BACKDROP });
    await tick();
    pending[0].resolve(RESPONSE);
    await tick();
    const image = bg.firstChild;
    assert.match(image.src, /^blob:/);
    revoke();
    image.dispatchEvent(new Event('load'));
    assert.equal(image.hidden, true);
    assert.equal(image.src, undefined);
    assert.equal(bg.firstChild, null);
});

test('a richer Details response supersedes the initial transfer and prevents a late paint', async t => {
    const { artwork, poster, bg, pending } = setup(t);
    artwork.show({ cover: COVER });
    await tick();
    const initial = poster.firstChild;
    artwork.show({ cover: COVER }, { info: { backdrop_path: BACKDROP } });
    await tick();
    assert.equal(pending[0].signal.aborted, true);
    pending[0].resolve(RESPONSE);
    pending[1].resolve(RESPONSE);
    await tick();
    assert.equal(initial.src, undefined);
    assert.equal(poster.firstChild, null);
    assert.match(bg.firstChild.src, /^blob:/);
});

test('a failed poster keeps the local placeholder visible', async t => {
    const { artwork, poster, pending } = setup(t, { style: 'sidebar' });
    artwork.show({ stream_icon: COVER });
    await tick();
    const placeholder = poster.firstChild;
    pending[0].resolve(RESPONSE);
    await tick();
    poster.children[1].dispatchEvent(new Event('error'));
    assert.deepEqual(poster.children, [placeholder]);
});
