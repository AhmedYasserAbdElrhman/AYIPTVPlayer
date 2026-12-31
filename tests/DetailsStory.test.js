import assert from 'node:assert/strict';
import test from 'node:test';
import { detailsFixture } from './helpers/DetailsDom.js';
import VodService from '../src/api/VodService.js';

test('Quick Browse labels the full-width movie story only when the description is available', async t => {
    const { page, mount } = detailsFixture(t, 'quick-browse', 'ar');
    await mount('movie');
    assert.equal(page._el.storyLabel.hidden, false);
    assert.equal(page._el.plot.textContent, 'Synopsis');
});

test('incomplete movie information leaves no empty story heading', async t => {
    const { page, mount, doc } = detailsFixture(t, 'quick-browse');
    VodService.getInfo.mock.mockImplementation(async () => ({}));
    await mount('movie');
    assert.equal(page._el.storyLabel.hidden, true);
    assert.equal(page._el.plot.style.display, 'none');
    assert.equal(doc.activeElement, page._playBtn);
});

test('a blank provider synopsis does not expose a Quick Browse story section', async t => {
    const { page, mount } = detailsFixture(t, 'quick-browse');
    VodService.getInfo.mock.mockImplementation(async () => ({ info: { plot: '  \n  ' } }));
    await mount('movie');
    assert.equal(page._el.storyLabel.hidden, true);
    assert.equal(page._el.plot.style.display, 'none');
});
