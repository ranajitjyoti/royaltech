import { normalizeName } from './catalog-records.mjs';
import { DEFAULT_SHELF_LIFE_DAYS } from './stock-expiry.mjs';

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
        const matchedKeys = [...new Set(stockKeys)].filter(key => stock.has(key));
        if (matchedKeys.length > 1) {
            throw new Error(`Multiple stock records match "${name}". Resolve the duplicate stock keys before updating it.`);
        }
        const matchedKey = matchedKeys[0];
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

export function attachMaterialExpiry(items, rows, shelfLives = new Map()) {
    if (!Array.isArray(rows)) throw new Error('Invalid materials expiry response.');
    const stock = new Map();
    for (const row of rows) {
        const fresh = Number(row.quantity);
        const expired = Number(row.expired_quantity);
        if (typeof row.product_key !== 'string' || row.quantity === null || row.expired_quantity === null
            || !Number.isFinite(fresh) || fresh < 0 || !Number.isFinite(expired) || expired < 0
            || stock.has(row.product_key)) {
            throw new Error('Invalid materials expiry response.');
        }
        stock.set(row.product_key, { fresh, expired });
    }
    return items.map(item => {
        const summary = stock.get(item.stockKey);
        if (item.recorded && !summary) throw new Error('Missing materials expiry data.');
        const freshQuantity = summary?.fresh ?? 0;
        const expiredQuantity = summary?.expired ?? 0;
        const unknownQuantity = Math.max(0, item.quantity - freshQuantity - expiredQuantity);
        if (freshQuantity + expiredQuantity > item.quantity + 0.000001) {
            throw new Error('Materials lots exceed the recorded stock count.');
        }
        return {
            ...item, freshQuantity, expiredQuantity, unknownQuantity,
            shelfLifeDays: shelfLives.get(item.stockKey) ?? DEFAULT_SHELF_LIFE_DAYS
        };
    });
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
