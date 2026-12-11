import { test } from 'node:test';
import { deepStrictEqual, equal, throws } from 'node:assert/strict';
import { parseDigitalChallan } from './challan-digital.mjs';

const part = (str, x, y) => ({ str, transform: [1, 0, 0, 1, x, y] });
const catalog = new Map([
    ['cake', new Map([['cake-key', { productKey: 'cake-key', name: 'Cake', nonFood: false }]])],
    ['spoon', new Map([['spoon-key', { productKey: 'spoon-key', name: 'Spoon', nonFood: true }]])]
]);
function pdfRows(name = 'PINEAPPLE', quantity = '11 PCS', total = '275.00') {
    return [[
        part('Delivery Date: 11-12-2026', 20, 800),
        part('No.', 40, 600), part('Item Description', 80, 600), part('Quantity', 290, 600),
        part('Rate (', 375, 600), part('Amount (', 466, 600),
        part('1', 45, 560), part(name, 80, 560), part(quantity, 330, 560),
        part('25.00', 429, 560), part('275.00', 532, 560),
        part('Total Quantity', 34, 520), part('11 PCS', 526, 520),
        part('Grand Total', 34, 500), part(total, 530, 500)
    ]];
}

test('reads text-based challan and leaves unmatched food for explicit selection', () => {
    const result = parseDigitalChallan(pdfRows(), catalog);
    equal(result.deliveryDate, '2026-12-11');
    equal(result.orderNumber, null);
    deepStrictEqual(result.items, [{ sourceName: 'PINEAPPLE', quantity: 11, requiresMatch: true }]);
});

test('matches food and skips non-food using the catalog', () => {
    equal(parseDigitalChallan(pdfRows('Cake'), catalog).items[0].productKey, 'cake-key');
    throws(() => parseDigitalChallan(pdfRows('Spoon'), catalog), /No food items could be reviewed/);
});

test('reads item and quantity without price columns or totals', () => {
    const pages = pdfRows('Cake');
    pages[0] = pages[0].filter(item => item.transform[4] < 375
        && !/^(?:Total Quantity|Grand Total)$/.test(item.str));
    equal(parseDigitalChallan(pages, catalog).items[0].quantity, 11);
    equal(parseDigitalChallan(pdfRows('Cake', '11 PCS', '276.00'), catalog).items[0].quantity, 11);
});

test('rejects inconsistent quantities and dates', () => {
    throws(() => parseDigitalChallan(pdfRows('Cake', '10 PCS'), catalog), /quantity total could not be verified/);
    const pages = pdfRows();
    pages[0][0].str = 'Delivery Date: 31-02-2026';
    throws(() => parseDigitalChallan(pages, catalog), /date could not be verified/);
});

test('does not interpret other layouts as a text-based delivery challan', () => {
    equal(parseDigitalChallan([[part('Sales Order', 20, 800)]], catalog), null);
});
