import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './helpers/SettingsDom.js';
import { configureAccountScope } from '../src/services/AccountScope.js';
import LiveTVPage from '../src/pages/livetv/LiveTVPage.js';
import { visibleRows, programWindow, LiveTimeline } from '../src/pages/livetv/LiveTimeline.js';

const halfHour = 1_800_000;
const channels = Array.from({ length: 30 }, (_, stream_id) => ({ stream_id: stream_id + 1 }));

test('only intersecting virtual rows can enter the visible guide window', () => {
    assert.deepEqual(visibleRows(channels, 84, 84, 168), channels.slice(1, 3));
    assert.deepEqual(visibleRows(channels, 84, 83, 168), channels.slice(0, 3));
    assert.equal(visibleRows(channels, 84, 0, 2000).length, 8);
    assert.deepEqual(visibleRows(channels, 84, 84, 0), []);
});

test('program positions are clipped to a two-hour window and keep missing gaps', () => {
    const items = [{ start: 0, end: 2 }, { start: 4, end: 6 }, { start: 8, end: 11 }, { start: 14, end: 18 }];
    const programs = items.map(({ start, end }) => ({ start: start * halfHour, end: end * halfHour }));
    const cells = programWindow(programs, 5 * halfHour);
    assert.deepEqual(cells.map(({ offset, width }) => [offset, width]), [[0, 25], [75, 25]]);
});

test('guide viewport permission requires a verified foreground and no per-channel family checks', () => {
    const page = new LiveTVPage();
    page._appStyle = 'quick-browse';
    page._family = { hasLocks: () => false };
    page.isAccountCurrent = () => true;
    assert.equal(page._canShowTimeline(), false);
    page._verifiedLive = true;
    assert.equal(page._canShowTimeline(), true);
    page._family.hasLocks = () => true;
    assert.equal(page._canShowTimeline(), false);
    page._family.hasLocks = () => false;
    page._familyVisibility = {};
    assert.equal(page._canShowTimeline(), false);
});

test('time movement stays local, clears on revoke and never tunes', t => {
    const { element } = fixture(t);
    const programs = Array.from({ length: 6 }, (_, i) => ({ title: 'Slot ' + i,
        start: i * halfHour, end: (i + 1) * halfHour }));
    t.mock.method(Date, 'now', () => 500);
    let admitted = true;
    const guide = {
        setVisibleChannels: t.mock.fn(() => admitted),
        getVisiblePrograms: () => admitted ? { programs, stale: false } : null,
        clearVisibleChannels() {},
    };
    const box = element();
    box.clientHeight = 168;
    box.scrollTop = 0;
    box.parentElement = element();
    box.parentElement.append(box);
    const timeline = new LiveTimeline(box, guide, 84, () => 'time');
    const card = element();
    box.append(card);
    const lane = timeline.attach(card, 0);
    timeline.update(channels, 0);
    assert.equal(lane.children.length, 4);
    assert.equal(timeline.move(-1), false);
    for (let step = 0; step < 5; step++) assert.ok(timeline.move(1));
    assert.ok(timeline.active);
    assert.equal(guide.setVisibleChannels.mock.callCount(), 1);
    assert.equal(lane.children[0].textContent, 'Slot 4');
    admitted = false;
    timeline.update(channels, 0);
    assert.equal(timeline.active, false);
    assert.equal(lane.children.length, 0);
    timeline.destroy();
});

test('scroll transfers an offscreen channel focus without tuning or leaving the guide anchored to an old row', t => {
    const page = new LiveTVPage();
    page._timeline = { update: t.mock.fn(), suspend: t.mock.fn() };
    page._guide = {};
    page._region = 4;
    page._chIdx = 0;
    page._vlist = { nearestVisibleRow: () => 12 };
    t.mock.method(page, '_canShowTimeline', () => true);
    const focus = t.mock.method(page, '_focusTo', () => {});
    const tune = t.mock.method(page, '_activateChannel', () => {});
    page._syncTimeline(true);
    assert.deepEqual(focus.mock.calls.map(call => call.arguments), [[4, 12]]);
    assert.equal(tune.mock.callCount(), 0);
});

test('overlapping programs advance to the uncovered part of the next interval', t => {
    const { element } = fixture(t);
    t.mock.method(Date, 'now', () => 500);
    const programs = [{ title: 'First', start: 0, end: 2 * halfHour },
        { title: 'Covered', start: 0, end: halfHour },
        { title: 'Second', start: halfHour, end: 3 * halfHour }];
    const guide = { setVisibleChannels: () => true, getVisiblePrograms: () => ({ programs }) };
    const box = element();
    box.parentElement = element();
    box.clientHeight = 84;
    box.scrollTop = 0;
    const timeline = new LiveTimeline(box, guide, 84, String);
    const lane = timeline.attach(element(), 0);
    timeline.update(channels, 0);
    timeline.move(1);
    timeline.move(1);
    assert.equal(lane.children[1].textContent, 'Second');
    assert.ok(lane.children[1].classList.contains('is-current'));
    assert.equal(timeline.move(1), false);
    timeline.destroy();
});

test('a partially visible program remains actionable when focusing its row resets the viewport', t => {
    fixture(t);
    const page = new LiveTVPage();
    let visible = true;
    page._guide = { getVisiblePrograms: () => visible ? { programs: [{}] } : null, show: t.mock.fn() };
    page._timeline = { attach() {} };
    page._viewStreams = channels;
    t.mock.method(page, '_focusTo', () => { visible = false; });
    t.mock.method(page, '_hasFavourite', () => false);
    const card = page._createChCard(channels[5], 5);
    card.dispatchEvent({ type: 'click', target: { closest: () => true } });
    assert.equal(page._guide.show.mock.callCount(), 1);
    card.dispatchEvent({ type: 'click', target: { closest: () => true } });
    assert.equal(page._guide.show.mock.callCount(), 1);
});

test('scoped Channel mode can verify a viewport before the owner configures a Family PIN', t => {
    const { element } = fixture(t);
    const access = { sourceId: 'synthetic', status: () => ({ enabled: false }), hasLocks: () => false };
    configureAccountScope({ family: access, capture: () => ({}), isCurrent: () => true, dispose() {} });
    t.after(() => configureAccountScope(null));
    const page = new LiveTVPage();
    page._appStyle = 'quick-browse';
    page._reader = { getSnapshot: () => ({ effective: { 'guide.mode': 'channel' } }) };
    page._guideContext = { providerZone: () => 'UTC' };
    page._container = element();
    page._el = { guideOpen: element(), guideRefresh: element(), chList: element() };
    page._el.chList.parentElement = element();
    page._mountGuide();
    assert.ok(page._timeline);
    assert.equal(page._canShowTimeline(), false);
    page._verifiedLive = true;
    assert.equal(page._canShowTimeline(), true);
    assert.equal(page._family, undefined);
    access.hasLocks = () => true;
    assert.equal(page._canShowTimeline(), false);
    page._timeline.destroy();
    page._guide.destroy();
});
