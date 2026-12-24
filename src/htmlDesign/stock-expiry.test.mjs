import test from 'node:test';
import assert from 'node:assert/strict';
import { attachStockShelfLives, DAY_MS, stockAge, stockShelfLifeMap } from './stock-expiry.mjs';
import { attachMaterialExpiry } from './materials-stock.mjs';

test('expires lots exactly at each product shelf-life boundary', () => {
    const received = '2026-01-01T00:00:00Z';
    const start = Date.parse(received);
    for (const days of [3, 6, 60]) {
        assert.equal(stockAge(received, days, start + days * DAY_MS - 1).expired, false);
        assert.equal(stockAge(received, days, start + days * DAY_MS).expired, true);
    }
    assert.equal(stockAge(received, 60, start + 50 * DAY_MS).expired, false);
    assert.equal(stockAge(received, 3, start + 2 * DAY_MS).expired, false);
    assert.equal(stockAge('invalid', 3, start), null);
    assert.throws(() => stockAge(received, 0, start), /shelf life/);
});

test('applies product settings to each lot and defaults existing products to three days', () => {
    const policies = stockShelfLifeMap([{ product_key: 'cake', shelf_life_days: 6 }]);
    const lots = attachStockShelfLives([
        { product_key: 'cake', received_at: '2026-01-01T00:00:00Z' },
        { product_key: 'cake', received_at: '2026-01-05T00:00:00Z' },
        { product_key: 'other', received_at: '2026-01-05T00:00:00Z' }
    ], policies);
    const now = Date.parse('2026-01-07T00:00:00Z');
    assert.deepEqual(lots.map(lot => stockAge(lot.received_at, lot.shelf_life_days, now).expired), [true, false, false]);
    assert.equal(lots[2].shelf_life_days, 3);
    assert.throws(() => stockShelfLifeMap([{ product_key: 'cake', shelf_life_days: 0 }]), /Invalid/);
});

test('material summaries retain fresh, expired and untracked quantities', () => {
    const [item] = attachMaterialExpiry(
        [{ stockKey: 'box', quantity: 8, recorded: true }],
        [{ product_key: 'box', quantity: '3', expired_quantity: '4' }],
        new Map([['box', 60]])
    );
    assert.deepEqual([item.freshQuantity, item.expiredQuantity, item.unknownQuantity, item.shelfLifeDays], [3, 4, 1, 60]);
    assert.throws(() => attachMaterialExpiry([{ stockKey: 'box', quantity: 2, recorded: true }], []), /Missing/);
    assert.throws(() => attachMaterialExpiry(
        [{ stockKey: 'box', quantity: 2, recorded: true }],
        [{ product_key: 'box', quantity: 3, expired_quantity: 0 }]
    ), /exceed/);
});
