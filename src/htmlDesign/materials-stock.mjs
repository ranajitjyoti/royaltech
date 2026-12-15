import { normalizeName } from './catalog-records.mjs';

export const MATERIALS_SECTION = '🎁 Non-Food Items and Packaging';

function validQuantity(quantity, allowZero) {
    const text = String(quantity).trim();
    const value = Number(text);
    if (!/^\d+(?:\.\d{1,3})?$/.test(text) || !Number.isFinite(value) || value > 999999999.999) {
        throw new Error('Enter a valid quantity with up to three decimal places.');
    }
    if (!allowZero && value === 0) throw new Error('Quantity must be greater than zero.');
    return value;
}

export function adjustMaterialQuantity(quantity, step) {
    const value = validQuantity(quantity, true);
    const next = Math.round((value + step) * 1000) / 1000;
    if (next > 999999999.999) throw new Error('Quantity cannot exceed 999999999.999.');
    return next <= 0 ? null : next;
}

export function materialsWhatsAppUrl(selections) {
    if (!selections.length) throw new Error('Select at least one material.');
    const lines = selections.map(({ item, quantity }, index) => {
        if (!item || typeof item.name !== 'string' || !item.name.trim()) {
            throw new Error('A selected item is no longer available. Remove it before sending.');
        }
        const value = validQuantity(quantity, false);
        return `${index + 1}. ${item.name} - ${value}${item.unit ? ` ${item.unit}` : ''}`;
    });
    const url = new URL('https://wa.me/918420290133');
    url.searchParams.set('text', `Shop Operations Materials\n\n${lines.join('\n')}`);
    return url.toString();
}

export function foodStockView(items, lots, materialRows) {
    if (!Array.isArray(materialRows) || materialRows.some(row => typeof row?.product_key !== 'string')) {
        throw new Error('Materials stock classification returned invalid data.');
    }
    const materialKeys = new Set(materialRows.map(row => row.product_key));
    const foodItems = items.filter(item => !materialKeys.has(item.product_key));
    const foodKeys = new Set(foodItems.map(item => item.product_key));
    return { items: foodItems, lots: lots.filter(lot => foodKeys.has(lot.product_key)) };
}

export function buildMaterialsStock(records, overrides, stockRows) {
    const stock = new Map();
    for (const row of stockRows) {
        const quantity = Number(row.quantity);
        if (typeof row.product_key !== 'string' || row.quantity === null || row.quantity === ''
            || !Number.isFinite(quantity) || quantity < 0 || stock.has(row.product_key)) {
            throw new Error('Stock service returned invalid data.');
        }
        stock.set(row.product_key, quantity);
    }

    const materials = records.filter(record =>
        record.category === MATERIALS_SECTION && record.key !== 'order-cakes:ketchup:0'
    );
    for (const [key, product] of Object.entries(overrides)) {
        if (key.startsWith('new:order-cakes:') && product.category === MATERIALS_SECTION) {
            materials.push({ key, name: product.name, price: product.price, imageUrl: product.image_url || '' });
        }
    }

    return materials.flatMap(record => {
        const override = overrides[record.key];
        if (override?.available === false) return [];
        const name = override?.name ?? record.name;
        const stockKeys = [record.key];
        if (record.key.startsWith('new:order-cakes:')) {
            const originalName = record.key.slice('new:order-cakes:'.length).replace(/:\d+$/, '');
            stockKeys.push(`order-cakes:${originalName}`, `order-cakes:${encodeURIComponent(normalizeName(name))}`);
        }
        const matchedKey = stockKeys.find(key => stock.has(key));
        const price = override?.price ?? record.price;
        const priceOnRequest = record.priceOnRequest && Number(price) === 0;
        if (!priceOnRequest && (price === null || price === '' || !Number.isFinite(Number(price)) || Number(price) < 0)) {
            throw new Error('Catalog returned an invalid price.');
        }
        return [{
            key: record.key,
            name,
            imageUrl: override?.image_url || record.imageUrl,
            unit: record.unit || '',
            price: priceOnRequest ? null : Number(price),
            stockKey: matchedKey ?? (record.key.startsWith('new:order-cakes:')
                ? `order-cakes:${encodeURIComponent(normalizeName(name))}` : record.key),
            quantity: matchedKey === undefined ? 0 : stock.get(matchedKey),
            recorded: matchedKey !== undefined
        }];
    }).sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
}

export function buildStockPayload(selections, operation) {
    if (!['add', 'set'].includes(operation) || !selections.length) {
        throw new Error('Select at least one material.');
    }
    const keys = new Set();
    return selections.map(({ item, quantity }) => {
        const value = validQuantity(quantity, operation === 'set');
        if (keys.has(item.stockKey)) throw new Error('Two selected materials share a stock key. Update them separately after resolving the catalog conflict.');
        keys.add(item.stockKey);
        return {
            productKey: item.stockKey,
            name: item.name,
            price: item.price,
            imageUrl: item.imageUrl || '',
            quantity: value,
            category: MATERIALS_SECTION
        };
    });
}
