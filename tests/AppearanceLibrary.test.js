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
    assert.deepEqual(preview.values, {
        'appearance.theme': 'light', 'appearance.accent': 'purple', 'appearance.highContrast': true,
        'appearance.focus': 'theme', 'appearance.focusWidth': 'normal',
        'text.family': 'system', 'text.size': 100, 'text.weight': 'default',
    });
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

test('a shipped donor style copies all supported visual choices and filters gated and foreign fields', async () => {
    const { appearanceCapabilities } = await import('../src/integrations/settings/AppearanceAdapter.js');
    const { createCapabilities } = await import('../src/integrations/settings/Capabilities.js');
    const expected = {
        'appearance.accent': 'amber', 'appearance.highContrast': true, 'appearance.focus': 'cyan',
        'appearance.focusWidth': 'thick', 'text.family': 'system', 'text.size': 130, 'text.weight': 'stronger',
    };
    let donorAvailable = true;
    let copied;
    const library = createAppearanceLibrary({
        catalog: createCatalog(),
        supports: createCapabilities(appearanceCapabilities),
        isCurrent: () => true,
        sources: () => donorAvailable ? [{ ownerId: 'donor', styleId: 'donor-style' }] : [],
        readSource: () => ({
            ok: true, revision: 1, values: { ...expected, 'appearance.theme': 'light', 'locale.language': 'ar' },
        }),
        readRecipient: () => ({ revision: 0, values: {} }),
        replaceRecipient: async (_revision, values, guard) => {
            assert.equal(guard(), true);
            copied = values;
            return { ok: true, revision: 1 };
        },
    });
    assert.deepEqual(library.preview(library.list()[0].id).values, expected);
    assert.equal((await library.copy()).ok, true);
    donorAvailable = false;
    assert.deepEqual(copied, expected);
});
