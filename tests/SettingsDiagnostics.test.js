import test from 'node:test';
import assert from 'node:assert/strict';
import { subscriptionSummary } from '../src/integrations/settings/Diagnostics.js';

test('the subscription projection contains only known values and a local observation timestamp', () => {
    const observedAt = Date.UTC(2025, 0, 3, 19, 20);
    const data = subscriptionSummary({
        auth: 1,
        username: 'fixture-owner',
        password: 'fixture-secret',
        message: 'fixture-message',
        status: ' Active ',
        exp_date: '1767488400',
        active_cons: '0',
        max_connections: 2,
        allowed_output_formats: ['m3u8', '.TS', 'HLS', 'rtmp'],
        server_info: { url: 'https://synthetic.invalid' },
    }, observedAt);
    assert.deepEqual(data, {
        status: 'active', expiresAt: 1767488400000, activeConnections: 0,
        maxConnections: 2, formats: ['hls', 'ts', 'rtmp'], observedAt,
    });
    assert.equal(Object.isFrozen(data), true);
    assert.equal(Object.isFrozen(data.formats), true);
});

test('unknown values stay distinct from zero and an explicitly empty format declaration', () => {
    assert.deepEqual(subscriptionSummary({}, undefined), {
        status: null, expiresAt: null, activeConnections: null, maxConnections: null,
        formats: null, observedAt: null,
    });
    for (const invalid of [null, '', ' ', true, [], {}, -1, '0.5', '1e2', '0x1',
        '1\n', 3.4, Infinity, NaN, 2 ** 53, 'https://synthetic.invalid/private']) {
        const data = subscriptionSummary({
            status: invalid, exp_date: invalid, active_cons: invalid,
            max_connections: invalid, allowed_output_formats: [invalid],
        }, invalid);
        assert.deepEqual(data, subscriptionSummary({}, undefined));
    }
    assert.equal(subscriptionSummary({ exp_date: 8640000000001 }, 8640000000000001).expiresAt, null);
    assert.equal(subscriptionSummary({ exp_date: 8640000000001 }, 8640000000000001).observedAt, null);
    assert.equal(subscriptionSummary({ exp_date: '0' }, 0).expiresAt, 0);
    assert.deepEqual(subscriptionSummary({ max_connections: 0, allowed_output_formats: [] }, 0), {
        ...subscriptionSummary({}, 0), maxConnections: 0, formats: [],
    });
    assert.equal(subscriptionSummary({ status: 'constructor' }, 0).status, null);
    assert.equal(subscriptionSummary({ allowed_output_formats: 'ts' }, 0).formats, null);
    assert.equal(subscriptionSummary({ allowed_output_formats: ['ts', 'https://synthetic.invalid/private'] }, 0).formats, null);
});
