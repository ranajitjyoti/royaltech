import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { adjustMaterialQuantity, buildMaterialsStock, buildStockPayload, foodStockView, materialsWhatsAppUrl, MATERIALS_SECTION } from './materials-stock.mjs';

test('joins material catalog and stock while excluding food and hidden products', () => {
    const records = [
        { key: 'order-cakes:spoon:0', name: 'Spoon', price: 2, imageUrl: 'spoon.png', category: MATERIALS_SECTION },
        { key: 'order-cakes:napkin:0', name: 'Napkin', price: 0, imageUrl: 'napkin.png', category: MATERIALS_SECTION },
        { key: 'order-cakes:ketchup:0', name: 'Ketchup', price: 1, imageUrl: '', category: MATERIALS_SECTION },
        { key: 'order-cakes:cake:0', name: 'Cake', category: 'Cakes' }
    ];
    const overrides = {
        'order-cakes:spoon:0': { name: 'Spoon edited', image_url: 'updated.png', available: true },
        'new:order-cakes:cup:123': { name: 'Cup', price: 3, image_url: 'cup.png', category: MATERIALS_SECTION, available: true },
        'new:order-cakes:hidden:456': { name: 'Hidden', category: MATERIALS_SECTION, available: false }
    };
    const result = buildMaterialsStock(records, overrides, [
        { product_key: 'order-cakes:spoon:0', quantity: '2.5' },
        { product_key: 'order-cakes:cup', quantity: 3 }
    ]);
    assert.deepEqual(result.map(({ name, quantity, recorded }) => ({ name, quantity, recorded })), [
        { name: 'Cup', quantity: 3, recorded: true },
        { name: 'Napkin', quantity: 0, recorded: false },
        { name: 'Spoon edited', quantity: 2.5, recorded: true }
    ]);
    assert.equal(result[2].imageUrl, 'updated.png');
});

test('distinguishes recorded zero from missing records and matches original name after rename', () => {
    const overrides = {
        'new:order-cakes:old%20cup:123': { name: 'New cup', price: 1, category: MATERIALS_SECTION, available: true }
    };
    assert.deepEqual(buildMaterialsStock([], overrides, [
        { product_key: 'order-cakes:old%20cup', quantity: 0 }
    ]).map(({ quantity, recorded }) => ({ quantity, recorded })), [{ quantity: 0, recorded: true }]);
});

test('rejects renamed materials with two existing stock records rather than selecting one', () => {
    const overrides = {
        'new:order-cakes:old%20cup:123': { name: 'New cup', price: 1, category: MATERIALS_SECTION, available: true }
    };
    assert.throws(() => buildMaterialsStock([], overrides, [
        { product_key: 'order-cakes:old%20cup', quantity: 1 },
        { product_key: 'order-cakes:new%20cup', quantity: 1 }
    ]), /Multiple stock records/);
});

test('builds safe stock actions with the existing key and validates quantities', () => {
    const [item] = buildMaterialsStock([], {
        'new:order-cakes:old%20cup:123': { name: 'New cup', price: 10, category: MATERIALS_SECTION, available: true }
    }, [{ product_key: 'order-cakes:old%20cup', quantity: 2 }]);
    const [payload] = buildStockPayload([{ item, quantity: '1.250' }], 'add');
    assert.equal(payload.productKey, 'order-cakes:old%20cup');
    assert.equal(payload.quantity, 1.25);
    assert.equal(payload.category, MATERIALS_SECTION);
    assert.equal(buildStockPayload([{ item, quantity: '0' }], 'set')[0].quantity, 0);
    for (const quantity of ['0', '-1', '1.0001', '']) {
        assert.throws(() => buildStockPayload([{ item, quantity }], 'add'));
    }
    assert.throws(() => buildStockPayload([{ item, quantity: 1 }, { item, quantity: 1 }], 'set'), /share a stock key/);
});

test('rejects invalid stock responses instead of labeling them out of stock', () => {
    assert.throws(() => buildMaterialsStock([], {}, [{ product_key: 'x', quantity: null }]), /invalid data/);
    assert.throws(() => buildMaterialsStock([], {}, [{ product_key: 'x', quantity: -1 }]), /invalid data/);
    assert.throws(() => buildMaterialsStock([], {}, [{ product_key: 'x', quantity: 1 }, { product_key: 'x', quantity: 2 }]), /invalid data/);
});

test('builds a WhatsApp draft with all selected materials and quantities', () => {
    const url = new URL(materialsWhatsAppUrl([
        { item: { name: 'Spoons & forks', unit: 'Pcs' }, quantity: '2' },
        { item: { name: 'Cake box' }, quantity: '1.5' }
    ]));
    assert.equal(url.origin + url.pathname, 'https://wa.me/918420290133');
    assert.equal(url.searchParams.get('text'), 'Shop Operations Materials\n\n1. Spoons & forks - 2 Pcs\n2. Cake box - 1.5');
    assert.throws(() => materialsWhatsAppUrl([]), /Select at least one/);
    for (const quantity of ['', '0', '-1', '1.0001']) {
        assert.throws(() => materialsWhatsAppUrl([{ item: { name: 'Spoon' }, quantity }]), /quantity/i);
    }
    assert.throws(() => materialsWhatsAppUrl([{ item: null, quantity: '1' }]), /no longer available/);
});

test('adjusts selected quantities and removes an item when decremented to zero', () => {
    assert.equal(adjustMaterialQuantity('1', 1), 2);
    assert.equal(adjustMaterialQuantity('1.125', -1), 0.125);
    assert.equal(adjustMaterialQuantity('1', -1), null);
    assert.throws(() => adjustMaterialQuantity('', 1), /valid quantity/);
    assert.throws(() => adjustMaterialQuantity('999999999.999', 1), /cannot exceed/);
});

test('food stock view excludes materials and their lots but retains food', () => {
    const items = [{ product_key: 'spoon' }, { product_key: 'cake' }, { product_key: 'ketchup' }];
    const lots = [{ product_key: 'spoon' }, { product_key: 'cake' }, { product_key: 'ketchup' }];
    const result = foodStockView(items, lots, [{ product_key: 'spoon' }]);
    assert.deepEqual(result.items.map(item => item.product_key), ['cake', 'ketchup']);
    assert.deepEqual(result.lots.map(lot => lot.product_key), ['cake', 'ketchup']);
    assert.throws(() => foodStockView(items, lots, [{ product_key: null }]), /invalid data/);
});

test('public stock function covers legacy keys for all static materials', async () => {
    const html = await readFile(new URL('./order-cakes.html', import.meta.url), 'utf8');
    const sql = await readFile(new URL('./supabase-materials-stock.sql', import.meta.url), 'utf8');
    const section = html.split('<!-- Non-Food Items and Packaging -->')[1].split('<!-- Checkout Modal -->')[0];
    const names = [...section.matchAll(/<h3>([^<]+)<\/h3>/g)].map(match => match[1]);
    assert.ok(names.length > 0);
    for (const name of names.filter(name => name !== 'Ketchup')) {
        const key = `order-cakes:${encodeURIComponent(name.trim().replace(/\s+/g, ' ').toLocaleLowerCase())}:0`;
        assert.ok(sql.includes(`'${key}'`), `Missing legacy stock key: ${key}`);
    }
});
