import test from 'node:test';
import assert from 'node:assert/strict';
import EpgService from '../src/api/EpgService.js';
import LiveGuide from '../src/pages/livetv/LiveGuide.js';
import { fixture } from './helpers/SettingsDom.js';

const settle = () => new Promise(resolve => setTimeout(resolve, 230));
const flush = () => new Promise(resolve => setImmediate(resolve));
const channel = id => ({ stream_id: id, category_id: '7', name: 'Channel ' + id });
const start = Date.parse('2026-12-27T10:00:00Z');
const end = start + 3_600_000;
const listing = (title = 'Synthetic program', stale = false) => ({
    stale,
    data: { epg_listings: [{ title, start_timestamp: start / 1000, stop_timestamp: end / 1000 }] },
});

function createGuide(t, options = {}) {
    let guide;
    const { doc, element } = fixture(t, { beforeCleanup: () => guide.destroy() });
    const values = { 'guide.mode': 'channel', 'guide.offsetMinutes': 15, 'guide.freshness': 15 };
    const summary = element();
    guide = new LiveGuide({
        root: element(), summary, open: element('button'), refresh: element('button'), dialog: element(),
        current: () => true, allowChannel: () => true, values, providerZone: () => 'UTC', ...options,
    });
    return { guide, doc, summary };
}

test('the visible guide uses only bounded short requests and returns corrected stale and empty listings', async t => {
    const { guide } = createGuide(t);
    const six = channel(6);
    const changes = [];
    const full = t.mock.method(EpgService, 'getFullEpg', () => assert.fail('Timeline requested a full guide'));
    const short = t.mock.method(EpgService, 'getShortEpg', async (id, limit, options) => {
        assert.equal(limit, 8);
        assert.equal(options.freshness, 15);
        assert.equal(options.providerZone, 'UTC');
        assert.equal(options.current(), true);
        return id === 6 ? listing('Synthetic six', true) : { data: null, stale: false };
    });
    guide.select(six);
    guide.setVisibleChannels([channel(0), channel('bad'), channel(5), channel('5'), six, channel(7),
        channel(8), channel(9), channel(10), channel(11), channel(12), channel(13), channel(14)], () => {
        changes.push(guide.getVisiblePrograms(6));
    });
    assert.equal(guide.getVisiblePrograms(6), null);
    assert.equal(short.mock.callCount(), 0);
    await settle();
    assert.deepEqual(short.mock.calls.map(call => call.arguments[0]), [6, 7, 8, 9]);
    assert.equal(full.mock.callCount(), 0);
    assert.equal(guide.getVisiblePrograms(5), null);
    assert.equal(guide.getVisiblePrograms(10), null);
    assert.deepEqual(guide.getVisiblePrograms('7'), { programs: [], stale: false });
    assert.deepEqual(guide.getVisiblePrograms('6'), {
        programs: [{ title: 'Synthetic six', start: start + 900_000, end: end + 900_000 }], stale: true,
    });
    assert.equal(changes.at(0), null);
    assert.deepEqual(changes.at(-1), guide.getVisiblePrograms('6'));
    await guide.refreshSummary();
    assert.deepEqual(short.mock.calls.at(-1).arguments.slice(0, 2), [6, 8]);
    assert.equal(short.mock.calls.at(-1).arguments[2].force, true);
});

test('a superseded window shares the short request cap with the previous selected summary', async t => {
    const { guide } = createGuide(t);
    const requests = [];
    let active = 0;
    let peak = 0;
    const short = t.mock.method(EpgService, 'getShortEpg', (id, _limit, options) => new Promise(resolve => {
        peak = Math.max(peak, ++active);
        requests.push({
            id, options, complete() {
                active--;
                resolve(listing('Synthetic ' + id));
            },
        });
    }));
    guide.select(channel(1));
    await settle();
    guide.setVisibleChannels([channel(2), channel(3), channel(4)], () => {});
    await settle();
    assert.deepEqual(requests.map(request => request.id), [1, 2]);
    assert.equal(requests[0].options.signal.aborted, true);
    const next = [channel(5), channel(6)];
    const notify = () => {};
    guide.setVisibleChannels(next, notify);
    guide.setVisibleChannels([...next], notify);
    await settle();
    assert.equal(requests[1].options.signal.aborted, true);
    assert.equal(short.mock.callCount(), 2);
    requests[0].complete();
    await flush();
    assert.equal(requests.at(-1).id, 5);
    requests[1].complete();
    await flush();
    assert.equal(requests.at(-1).id, 6);
    requests[2].complete();
    requests[3].complete();
    await flush();
    assert.equal(peak, 2);
    assert.equal(guide.getVisiblePrograms(2), null);
    assert.equal(guide.getVisiblePrograms(5).programs[0].title, 'Synthetic 5');
    guide.clearVisibleChannels();
    assert.equal(guide.getVisiblePrograms(5), null);
    await settle();
    assert.equal(requests.at(-1).id, 1);
    requests.at(-1).complete();
    await flush();
});

test('visible authorization gates both requests and displayed data and clears an expiring grant', async t => {
    let granted = true;
    let deadline;
    let finish;
    const verified = [];
    const { guide, summary } = createGuide(t, {
        allowChannel: row => !row.blocked && row.stream_id !== 1 && (row.stream_id !== 4 || granted),
        allowVisibleChannels: () => true,
        verifyChannel: async (row, current, signal) => {
            assert.equal(current(), true);
            assert.equal(signal.aborted, false);
            verified.push(row.stream_id);
            if (row.stream_id === 2) return channel(20);
            if (row.stream_id === 3) return { ...row, blocked: true };
            return { ...row };
        },
        remainingChannel: row => row.stream_id === 4 && deadline ? Math.max(deadline - Date.now(), 0) : 0,
    });
    const short = t.mock.method(EpgService, 'getShortEpg', (id, _limit, options) => {
        if (id === 4) return Promise.resolve(listing());
        return new Promise(resolve => { finish = { resolve, options }; });
    });
    const rows = [1, 2, 3, 4, 5].map(channel);
    guide.select(rows[3]);
    let last;
    guide.setVisibleChannels(rows, () => { last = guide.getVisiblePrograms(4); });
    await settle();
    assert.deepEqual(verified, [2, 3, 4, 5]);
    assert.deepEqual(short.mock.calls.map(call => call.arguments[0]), [4, 5]);
    assert.equal(last.programs[0].title, 'Synthetic program');
    deadline = Date.now() + 20;
    guide.recheck();
    await new Promise(resolve => setTimeout(() => { granted = false; resolve(); }, 10));
    assert.equal(guide.getVisiblePrograms(4), null);
    await new Promise(resolve => setTimeout(resolve, 35));
    assert.equal(last, null);
    assert.doesNotMatch(summary.textContent, /Synthetic program/);
    guide.hide();
    assert.equal(finish.options.signal.aborted, true);
    finish.resolve(listing());
    await flush();
    assert.equal(guide.getVisiblePrograms(5), null);
});

test('visible listings require channel mode and an active foreground timeline', async t => {
    let current = true;
    const values = { 'guide.mode': 'now-next' };
    const { guide, doc } = createGuide(t, { values, current: () => current });
    const short = t.mock.method(EpgService, 'getShortEpg', async () => listing());
    const rows = [channel(1)];
    guide.setVisibleChannels(rows, () => {});
    await settle();
    assert.equal(short.mock.callCount(), 0);
    values['guide.mode'] = 'channel';
    doc.hidden = true;
    guide.setVisibleChannels(rows, () => {});
    await settle();
    assert.equal(short.mock.callCount(), 0);
    doc.hidden = false;
    guide.setVisibleChannels(rows, () => {});
    await settle();
    assert.equal(short.mock.callCount(), 1);
    assert.ok(guide.getVisiblePrograms(1));
    current = false;
    assert.equal(guide.getVisiblePrograms(1), null);
    guide.recheck();
    current = true;
    assert.equal(guide.getVisiblePrograms(1), null);
    guide.setVisibleChannels(rows, () => {});
    guide.destroy();
    await settle();
    assert.equal(short.mock.callCount(), 1);
    assert.equal(guide.getVisiblePrograms(1), null);
});

test('an explicit refresh before the viewport settles consumes that row’s scheduled request', async t => {
    const { guide } = createGuide(t);
    const chosen = channel(1);
    const short = t.mock.method(EpgService, 'getShortEpg', async () => listing());
    guide.select(chosen);
    guide.setVisibleChannels([chosen, channel(2)], () => {});
    await guide.refreshSummary();
    await settle();
    assert.deepEqual(short.mock.calls.map(call => [call.arguments[0], call.arguments[2].force]),
        [[1, true], [2, false]]);
});

test('a verifier that needs catalogue checks defaults to the single selected guide', async t => {
    const verified = [];
    const { guide } = createGuide(t, {
        verifyChannel: async row => { verified.push(row.stream_id); return row; },
    });
    const short = t.mock.method(EpgService, 'getShortEpg', async () => listing());
    const selected = channel(1);
    guide.select(selected);
    assert.equal(guide.setVisibleChannels([selected, channel(2)], () => {}), false);
    await settle();
    assert.deepEqual(verified, [1]);
    assert.deepEqual(short.mock.calls.map(call => call.arguments.slice(0, 2)), [[1, null]]);
    assert.equal(guide.getVisiblePrograms(1), null);
});

test('grant expiry removes the selected name from guide controls even without a verifier', t => {
    let allowed = true;
    const { guide } = createGuide(t, {
        allowChannel: () => allowed,
        remainingChannel: () => allowed ? 120 : 0,
    });
    let expire;
    t.mock.method(globalThis, 'setTimeout', (callback, ms) => {
        if (ms === 120) expire = callback;
        return 1;
    });
    const row = channel(27);
    guide.select(row);
    guide.setVisibleChannels([row], () => {});
    assert.match(guide.open.getAttribute('aria-label'), /Channel 27/);
    allowed = false;
    expire();
    for (const action of [guide.open, guide.refresh]) {
        assert.doesNotMatch(action.getAttribute('aria-label'), /Channel 27/);
        assert.ok(action.hidden);
    }
    assert.ok(guide.summary.hidden);
});
