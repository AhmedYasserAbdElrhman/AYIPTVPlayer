import test from 'node:test';
import assert from 'node:assert/strict';
import { createAppearanceLibrary, createCatalog } from '../src/settings/index.js';

function libraryFixture() {
    let eligible = true;
    let revision = 1;
    let recipientCurrent = true;
    let recipient = { revision: 0, values: { 'appearance.theme': 'black' } };
    let beforeWrite = () => {};
    const donor = { ownerId: 'donor', styleId: 'source-style' };
    const library = createAppearanceLibrary({
        catalog: createCatalog(),
        supports: () => true,
        isCurrent: () => recipientCurrent,
        sources: () => eligible ? [donor] : [],
        readSource: () => ({
            ok: true, revision, values: {
                'appearance.theme': 'light', 'appearance.highContrast': true,
                'appearance.accent': 'url(attacker.invalid)', 'locale.language': 'ar', password: 'synthetic',
            },
        }),
        readRecipient: () => recipient,
        replaceRecipient: async (expectedRevision, values, guard) => {
            beforeWrite();
            if (!guard() || recipient.revision !== expectedRevision) return { ok: false, error: 'conflict' };
            recipient = { revision: expectedRevision + 1, values: { ...values } };
            return { ok: true, revision: recipient.revision };
        },
    });
    return {
        library, recipient: () => recipient, expire: () => { eligible = false; },
        changeSource: () => { ++revision; }, changeRecipient: () => { recipientCurrent = false; },
        intercept: fn => { beforeWrite = fn; },
    };
}

test('anonymous preview copies only allowlisted supported choices and supports recipient-only undo', async () => {
    const f = libraryFixture();
    const [card] = f.library.list();
    assert.deepEqual(Object.keys(card).sort(), ['id', 'label']);
    const preview = f.library.preview(card.id);
    assert.deepEqual(preview.values, { 'appearance.theme': 'light', 'appearance.highContrast': true });
    assert.deepEqual(f.recipient().values, { 'appearance.theme': 'black' });
    assert.equal((await f.library.copy()).ok, true);
    f.expire();
    assert.deepEqual(f.recipient().values, preview.values);
    assert.equal((await f.library.undo()).ok, true);
    assert.deepEqual(f.recipient().values, { 'appearance.theme': 'black' });
});

test('preview expiry invalidates the neutral sample and expiration during queued copy prevents retention', async () => {
    const f = libraryFixture();
    f.library.preview(f.library.list()[0].id);
    f.intercept(f.expire);
    assert.equal((await f.library.copy()).ok, false);
    assert.equal(f.library.currentPreview(), null);
    assert.equal(f.recipient().revision, 0);
});

test('source revision and recipient generation are checked at commit', async () => {
    const f = libraryFixture();
    f.library.preview(f.library.list()[0].id);
    f.intercept(f.changeSource);
    assert.equal((await f.library.copy()).ok, false);
    f.intercept(f.changeRecipient);
    f.library.preview(f.library.list()[0].id);
    assert.equal((await f.library.copy()).ok, false);
    assert.equal(f.recipient().revision, 0);
});
