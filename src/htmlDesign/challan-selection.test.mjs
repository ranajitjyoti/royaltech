import { test } from 'node:test';
import { deepStrictEqual, equal, match, throws } from 'node:assert/strict';
import { selectChallanItems } from './challan-selection.mjs';
import { findChallanHeader, findChallanRows, readScannedIdentity, validateManualIdentity } from './challan-header.mjs';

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

test('requires manual verification for a scanned order with no delivery date and conflicting OCR numbers', () => {
    const identity = readScannedIdentity('Sales Order SAL-ORD-2026-01199\nSAL-ORD-2026-01129\nOrder Date 15-12-2026');
    deepStrictEqual(identity.identityReview, {
        orders: ['SAL-ORD-2026-01199', 'SAL-ORD-2026-01129'], orderRequired: true
    });
    equal(identity.deliveryDate, null);
    throws(() => validateManualIdentity('', 'SAL-ORD-2026-01199', false, true, '2026-12-16'), /delivery date/);
    throws(() => validateManualIdentity('2026-12-16', '', true, true, '2026-12-16'), /order number/);
    deepStrictEqual(validateManualIdentity('2026-12-16', 'sal-ord-2026-01199', false, true, '2026-12-16'), {
        deliveryDate: '2026-12-16', orderNumber: 'SAL-ORD-2026-01199'
    });
});

test('validates manually supplied dates and requires an explicit no-order confirmation', () => {
    const identity = readScannedIdentity('Delivery Challan');
    equal(identity.identityReview.orderRequired, false);
    throws(() => validateManualIdentity('2026-12-17', '', true, false, '2026-12-16'), /delivery date/);
    throws(() => validateManualIdentity('2026-02-31', '', true, false, '2026-12-16'), /delivery date/);
    throws(() => validateManualIdentity('2026-12-16', '', false, false, '2026-12-16'), /order number/);
    deepStrictEqual(validateManualIdentity('2026-12-16', '', true, false, '2026-12-16'), {
        deliveryDate: '2026-12-16', orderNumber: null
    });
    deepStrictEqual(readScannedIdentity('SAL-ORD-2026-01199 Delivery Date: 16-12-2026'), {
        orderNumber: 'SAL-ORD-2026-01199', deliveryDate: '2026-12-16'
    });
});

test('imports verified food and skips non-food items', () => {
    const result = selectChallanItems([row(1, 'Cake'), row(2, 'Spoon')], catalog);
    deepStrictEqual(result.items, [{ productKey: 'food', name: 'Cake', sourceName: 'Cake', quantity: 2, quantityWarning: '' }]);
    match(result.skipped[0], /non-food\/packaging/);
});

test('uses item names rather than codes or row numbers', () => {
    const result = selectChallanItems([
        row(1, 'Cake', { code: 'Spoon', numberCheck: '' }),
        row(3, 'Unknown food', { code: '' }),
        row(4, 'Cake', { unit: { text: 'PACKET' } }),
        row(5, 'Spoon', { code: 'Cake' })
    ], catalog);
    equal(result.items[0].productKey, 'food');
    deepStrictEqual(result.items[1], { sourceName: 'Unknown food', quantity: 2, quantityWarning: '', requiresMatch: true });
    equal(result.skipped.length, 2);
});

test('offers uncertain quantities for review instead of skipping the food', () => {
    const result = selectChallanItems([
        row(1, 'Cake', { quantityCheck: '3' }),
        row(2, 'Cake', { quantityWord: null, quantityCheck: '12' }),
        row(3, 'Cake', { quantityWord: { text: '7', confidence: 40 }, quantityCheck: '7' }),
        row(4, 'Cake', { quantityWord: null, quantityCheck: '' }),
        row(5, 'Unknown food', { quantityWord: null, quantityCheck: '' }),
        row(6, 'Cake', { unit: null })
    ], catalog);
    deepStrictEqual(result.items.map(item => item.quantity), [null, 12, 7, null, null, 2]);
    result.items.slice(0, 5).forEach(item => match(item.quantityWarning, /quantity/i));
    match(result.items[5].quantityWarning, /pieces or skip/);
    equal(result.items[4].requiresMatch, true);
});

test('does not import when there are no food rows to review', () => {
    throws(() => selectChallanItems([], catalog), /challan rows/);
    throws(() => selectChallanItems([row(1, 'Spoon')], catalog), /No food items could be reviewed/);
});

test('requires ordered item and quantity headings but not code or price columns', () => {
    const word = (text, x) => ({ text, bbox: { x0: x, y0: 100 } });
    const headings = [
        word('No.', 10), word('Item', 40), word('Code', 100),
        word('Quantity', 160), word('Rate', 220), word('Amount', 280)
    ];
    deepStrictEqual(findChallanHeader(headings)?.item.text, 'Item');
    deepStrictEqual(findChallanHeader(headings.filter(w => !['Rate', 'Amount'].includes(w.text)))?.item.text, 'Item');
    equal(findChallanHeader(headings.filter(w => w.text !== 'Code'))?.item.text, 'Item');
    deepStrictEqual(findChallanHeader(headings.map(w => w.text === 'Code' ? word('Code', 300) : w)), null);
    deepStrictEqual(findChallanHeader([...headings, word('Item', 50)]), null);
});

test('finds rows with a quantity even when the unit or code heading is unreadable', () => {
    const word = (text, x, y, width = 25) => ({ text, confidence: 90, bbox: { x0: x, x1: x + width, y0: y, y1: y + 12 } });
    const headings = [word('Item', 40, 100), word('Quantity', 260, 100), word('Rate', 400, 100)];
    const words = [
        ...headings, word('Cake', 40, 200), word('PCS', 260, 200), word('2', 310, 200, 10),
        word('Cookie', 40, 250), word('3', 310, 250, 10),
        word('Spoon', 40, 300), word('PACKET', 260, 300, 45), word('4', 310, 300, 10)
    ];
    const rows = findChallanRows(words, 1, 500, 700, findChallanHeader(words));
    deepStrictEqual(rows.map(row => [row.item, row.unit?.text ?? null, row.quantityWord?.text]), [
        ['Cake', 'PCS', '2'], ['Cookie', null, '3'], ['Spoon', 'PACKET', '4']
    ]);
});
