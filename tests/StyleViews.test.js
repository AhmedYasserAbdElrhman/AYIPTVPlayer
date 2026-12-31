import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './helpers/SettingsDom.js';
import ImageCache from '../src/utils/ImageCache.js';
import { PAGES } from '../src/config/AppConstants.js';

const views = () => import('../src/components/BrowseLayout/StyleViews.js');

test('Cinematic header reports real destinations and filters unsupported playlist and Settings actions', async t => {
    fixture(t);
    const { sectionHeader } = await views();
    const visits = [];
    const header = sectionHeader(PAGES.MOVIES, target => visits.push(target));
    assert.deepEqual(header.buttons.map(button => button.dataset.page), ['home', 'livetv', 'movies', 'series', 'settings']);
    assert.equal(header.buttons[2].getAttribute('aria-current'), 'page');
    header.buttons[1].click();
    assert.deepEqual(visits, ['livetv']);
    const live = sectionHeader(PAGES.LIVETV, () => {}, { playlist: true, settings: false });
    assert.deepEqual(live.buttons.map(button => button.dataset.page), ['home', 'livetv']);
});

test('feature text is immediate, superseded art never loads, invalid URLs and masked selections show no artwork', async t => {
    const { element } = fixture(t);
    const { featuredContent } = await views();
    let fire;
    t.mock.method(globalThis, 'setTimeout', fn => { fire = fn; return 1; });
    t.mock.method(globalThis, 'clearTimeout', () => { fire = undefined; });
    const load = t.mock.method(ImageCache, 'load', () => {});
    const cancel = t.mock.method(ImageCache, 'cancel', () => {});
    const feature = featuredContent();
    element().append(feature.root);
    feature.show({ title: 'First', cover: 'https://example.invalid/one' });
    feature.show({ title: 'Second', backdrop: ['https://example.invalid/two'] });
    assert.equal(feature.title.textContent, 'Second');
    assert.equal(load.mock.callCount(), 0);
    fire();
    assert.equal(load.mock.calls[0].arguments[0], 'https://example.invalid/two');
    feature.show({ title: 'Private', cover: 'https://example.invalid/private', locked: true });
    assert.ok(cancel.mock.callCount());
    assert.equal(feature.title.textContent, '');
    assert.equal(feature.root.hidden, true);
    feature.show({ title: 'Text only', cover: 'javascript:alert(1)' });
    assert.equal(fire, undefined);
    feature.show({ title: 'Hidden', cover: 'https://example.invalid/muted', artwork: 'none' });
    assert.equal(fire, undefined);
    feature.show({ title: 'Destroy', cover: 'https://example.invalid/later' });
    feature.destroy();
    assert.equal(fire, undefined);
    assert.equal(load.mock.callCount(), 1);
});

test('a delayed feature rechecks the active projection before requesting any art', async t => {
    const { element } = fixture(t);
    const { featuredContent } = await views();
    let fire;
    t.mock.method(globalThis, 'setTimeout', callback => { fire = callback; return 1; });
    const load = t.mock.method(ImageCache, 'load', () => {});
    const feature = featuredContent();
    element().append(feature.root);
    let allowed = true;
    feature.show({ title: 'Ready', cover: 'https://example.invalid/cover', current: () => allowed });
    allowed = false;
    fire();
    assert.equal(load.mock.callCount(), 0);
    feature.destroy();
});
