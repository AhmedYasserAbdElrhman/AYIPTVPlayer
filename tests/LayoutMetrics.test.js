import test from 'node:test';
import assert from 'node:assert/strict';

test('large text reduces poster columns and grows poster, Home and Live rows', async () => {
    const { layoutMetrics } = await import('../src/utils/LayoutMetrics.js');
    const standard = layoutMetrics(100);
    const large = layoutMetrics(130);
    assert.deepEqual(standard, {
        scale: 1, gridColumns: 6, gridRow: 410, gridPoster: 300, liveRow: 84, homeCard: 260,
    });
    assert.equal(large.gridColumns, 4);
    assert.ok(large.gridRow > standard.gridRow);
    assert.ok(large.gridPoster >= standard.gridPoster);
    assert.equal(large.liveRow, 109);
    assert.equal(large.homeCard, 338);
    assert.deepEqual(layoutMetrics(999), standard);
});
