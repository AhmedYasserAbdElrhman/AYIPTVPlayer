import assert from 'node:assert/strict';
import test from 'node:test';
import RecentCard from '../src/components/RecentCard/RecentCard.js';

function fixture(t) {
    const original = globalThis.createImageBitmap;
    const drawImage = t.mock.fn();
    const resize = t.mock.fn();
    globalThis.createImageBitmap = resize;
    globalThis.document = {
        createElement(tag) {
            if (tag === 'canvas') return { getContext: () => ({ drawImage }), setAttribute() {} };
            return Object.assign(new EventTarget(), {
                dataset: {}, style: {}, isConnected: true,
                remove() { this.isConnected = false; },
                querySelector() { return this; },
                insertBefore(image) { this.image = image; },
                replaceWith(canvas) { this.replacement = canvas; },
            });
        },
    };
    t.after(() => {
        delete globalThis.document;
        if (original) globalThis.createImageBitmap = original;
        else delete globalThis.createImageBitmap;
    });
    const item = { id: 'movie:7', name: 'Test', thumbnail: 'https://example.invalid/poster.jpg' };
    const image = (resizeThumbnail = true, width = 1240, height = 1269) => {
        const card = RecentCard.create(item, { resizeThumbnail });
        return Object.assign(card.image, { naturalWidth: width, naturalHeight: height });
    };
    return { image, resize, drawImage, item };
}

async function load(image) {
    image.dispatchEvent(new Event('load'));
    await new Promise(resolve => setImmediate(resolve));
}

test('large Last Watched artwork is prepared once at card size without changing the source', async t => {
    const { image, resize, drawImage, item } = fixture(t);
    const img = image();
    await load(img);
    await load(img);
    assert.equal(resize.mock.callCount(), 0);
    assert.equal(img.replacement.width, 260);
    assert.equal(img.replacement.height, 266);
    assert.equal(drawImage.mock.callCount(), 1);
    assert.deepEqual(drawImage.mock.calls[0].arguments, [img, 0, 0, 260, 266]);
    assert.equal(item.thumbnail, 'https://example.invalid/poster.jpg');
});

test('ordinary posters and cards outside Last Watched keep the native image', async t => {
    const { image, drawImage } = fixture(t);
    await load(image(true, 342, 513));
    await load(image(false));
    assert.equal(drawImage.mock.callCount(), 0);
});

test('very wide artwork stays bounded and older devices can keep the native image', async t => {
    const { image, drawImage } = fixture(t);
    const wide = image(true, 4000, 1000);
    await load(wide);
    assert.equal(wide.replacement.width, 520);
    assert.equal(wide.replacement.height, 130);

    const create = document.createElement;
    document.createElement = tag => tag === 'canvas' ? { setAttribute() {}, getContext: () => null } : create(tag);
    const unsupported = image();
    await load(unsupported);
    assert.equal(unsupported.replacement, undefined);
    assert.equal(drawImage.mock.callCount(), 1);
});

test('a failed draw keeps the poster and late loads after leaving Home do no work', async t => {
    const { image, drawImage } = fixture(t);
    drawImage.mock.mockImplementationOnce(() => { throw new Error('unsupported resize'); });
    const failed = image();
    await load(failed);
    assert.equal(failed.replacement, undefined);
    const detached = image();
    detached.isConnected = false;
    await load(detached);
    assert.equal(detached.replacement, undefined);
    assert.equal(drawImage.mock.callCount(), 1);
});

test('restricted artwork omits the native image request and retains the card', t => {
    fixture(t);
    const item = { name: 'Synthetic', thumbnail: 'https://example.invalid/image' };
    assert.equal(RecentCard.create({ ...item, type: 'movie' }, { artwork: 'logos' }).image, undefined);
    assert.equal(RecentCard.create({ ...item, type: 'live' }, { artwork: 'none' }).image, undefined);
    assert.equal(RecentCard.create({ ...item, type: 'live' }, { artwork: 'logos' }).image.src, item.thumbnail);
});

test('delayed catalogue artwork uses the existing card and the Last Watched resize guard', async t => {
    const { item, drawImage } = fixture(t);
    const card = RecentCard.create({ ...item, thumbnail: '', type: 'movie' });
    assert.equal(card.image, undefined);
    let active = true;
    const options = { type: 'movie', current: () => active, resizeThumbnail: true };
    RecentCard.setThumbnail(card, item.thumbnail, options);
    assert.equal(card.image.src, item.thumbnail);
    active = false;
    await load(Object.assign(card.image, { naturalWidth: 800, naturalHeight: 1200 }));
    assert.equal(drawImage.mock.callCount(), 0);
});

test('delayed thumbnails cannot reveal protected cards or override artwork preferences', t => {
    const { item } = fixture(t);
    const card = RecentCard.create({ id: 'movie:7', type: 'movie' });
    RecentCard.setThumbnail(card, item.thumbnail, { type: 'movie', artwork: 'logos' });
    assert.equal(card.image, undefined);
    card.dataset.familyProtected = 'true';
    RecentCard.setThumbnail(card, item.thumbnail, { type: 'movie' });
    assert.equal(card.image, undefined);
});

test('a refreshed image replaces the cached thumbnail only after it loads', async t => {
    const { item } = fixture(t);
    const card = RecentCard.create({ ...item, type: 'movie' });
    const cached = card.image;
    card.querySelector = selector => selector === 'img, canvas' ? cached : card;
    const options = { type: 'movie', replace: true };
    RecentCard.setThumbnail(card, 'https://example.invalid/new.jpg', options);
    const failed = card.image;
    assert.equal(failed.style.opacity, '0');
    failed.dispatchEvent(new Event('error'));
    assert.equal(failed.isConnected, false);
    assert.equal(cached.isConnected, true);
    RecentCard.setThumbnail(card, 'https://example.invalid/new.jpg', options);
    await load(card.image);
    assert.equal(cached.isConnected, false);
    assert.equal(card.image.style.opacity, '');
});
