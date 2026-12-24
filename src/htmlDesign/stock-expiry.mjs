export const DEFAULT_SHELF_LIFE_DAYS = 3;
export const DAY_MS = 24 * 60 * 60 * 1000;

export function stockAge(receivedAt, shelfLifeDays, now = Date.now()) {
    const received = Date.parse(receivedAt);
    if (!Number.isFinite(received)) return null;
    if (!Number.isInteger(shelfLifeDays) || shelfLifeDays < 1 || shelfLifeDays > 36500) {
        throw new Error('Invalid stock shelf life.');
    }
    const ageMs = Math.max(0, now - received);
    const shelfLifeMs = shelfLifeDays * DAY_MS;
    return {
        ageMs,
        shelfLifeMs,
        expired: ageMs >= shelfLifeMs,
        remainingMs: Math.max(0, shelfLifeMs - ageMs)
    };
}

export function stockShelfLifeMap(rows) {
    if (!Array.isArray(rows)) throw new Error('Invalid shelf-life response.');
    const result = new Map();
    for (const row of rows) {
        if (typeof row.product_key !== 'string' || !row.product_key
            || !Number.isInteger(row.shelf_life_days)
            || row.shelf_life_days < 1 || row.shelf_life_days > 36500
            || result.has(row.product_key)) {
            throw new Error('Invalid shelf-life response.');
        }
        result.set(row.product_key, row.shelf_life_days);
    }
    return result;
}

export function attachStockShelfLives(lots, shelfLives) {
    return lots.map(lot => ({
        ...lot,
        shelf_life_days: shelfLives.get(lot.product_key) ?? DEFAULT_SHELF_LIFE_DAYS
    }));
}
