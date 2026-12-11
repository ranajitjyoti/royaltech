import { test } from 'node:test';
import { deepStrictEqual, match, throws } from 'node:assert/strict';
import { selectChallanItems } from './challan-selection.mjs';
import { findChallanHeader } from './challan-header.mjs';

const food = { productKey: 'food', name: 'Cake', nonFood: false };
const packaging = { productKey: 'packaging', name: 'Spoon', nonFood: true };
const catalog = new Map([
    ['cake', new Map([[food.productKey, food]])],
    ['spoon', new Map([[packaging.productKey, packaging]])]
]);
const row = (number, name, changes = {}) => ({
    numberCheck: String(number), item: name, code: name,
    unit: { text: 'PCS' }, quantityWord: { text: '2', confidence: 95 },
    quantityCheck: '2', ...changes
});

test('imports verified food and skips non-food items', () => {
    const result = selectChallanItems([row(1, 'Cake'), row(2, 'Spoon')], catalog);
    deepStrictEqual(result.items, [{ productKey: 'food', name: 'Cake', quantity: 2 }]);
    match(result.skipped[0], /non-food\/packaging/);
});

test('rejects uncertain quantities, conflicting codes and packet units', () => {
    const result = selectChallanItems([
        row(1, 'Cake'),
        row(2, 'Cake', { quantityCheck: '3' }),
        row(3, 'Cake', { code: 'Spoon' }),
        row(4, 'Cake', { unit: { text: 'PACKET' } })
    ], catalog);
    deepStrictEqual(result.items.map(item => item.quantity), [2]);
    deepStrictEqual(result.skipped.length, 3);
});

test('does not import when a table has missing rows or no verified food', () => {
    throws(() => selectChallanItems([row(2, 'Cake')], catalog), /missing or unreadable/);
    throws(() => selectChallanItems([row(1, 'Spoon')], catalog), /No food items could be verified/);
});

test('requires ordered item, code and quantity headings but not price columns', () => {
    const word = (text, x) => ({ text, bbox: { x0: x, y0: 100 } });
    const headings = [
        word('No.', 10), word('Item', 40), word('Code', 100),
        word('Quantity', 160), word('Rate', 220), word('Amount', 280)
    ];
    deepStrictEqual(findChallanHeader(headings)?.item.text, 'Item');
    deepStrictEqual(findChallanHeader(headings.filter(w => !['Rate', 'Amount'].includes(w.text)))?.item.text, 'Item');
    deepStrictEqual(findChallanHeader(headings.filter(w => w.text !== 'Code')), null);
    deepStrictEqual(findChallanHeader(headings.map(w => w.text === 'Code' ? word('Code', 300) : w)), null);
    deepStrictEqual(findChallanHeader([...headings, word('Item', 50)]), null);
});
