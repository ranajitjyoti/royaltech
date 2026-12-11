import { normalize } from './challan-selection.mjs';

function groupLines(items) {
    const lines = [];
    for (const item of items.filter(item => item.str.trim())) {
        const x = item.transform[4];
        const y = item.transform[5];
        let line = lines.find(candidate => Math.abs(candidate.y - y) < 2);
        if (!line) {
            line = { y, items: [] };
            lines.push(line);
        }
        line.items.push({ text: item.str.trim(), x });
    }
    return lines.sort((a, b) => b.y - a.y).map(line => ({
        ...line, items: line.items.sort((a, b) => a.x - b.x)
    }));
}

function lineText(line) {
    return line.items.map(item => item.text).join(' ');
}

function money(text) {
    if (!/^\d+(?:,\d{3})*\.\d{2}$/.test(text)) return null;
    const value = Math.round(Number(text.replace(/,/g, '')) * 100);
    return Number.isSafeInteger(value) ? value : null;
}

function getHeader(line) {
    const find = pattern => line.items.filter(item => pattern.test(item.text));
    const number = find(/^no\.?$/i);
    const item = find(/^item\s+description$/i);
    const quantity = find(/^quantity$/i);
    const rate = find(/^rate(?:\s*\(.*)?$/i);
    const amount = find(/^amount(?:\s*\(.*)?$/i);
    if ([number, item, quantity, rate, amount].some(matches => matches.length !== 1)) return null;
    const [n, i, q, r, a] = [number[0].x, item[0].x, quantity[0].x, rate[0].x, amount[0].x];
    return n < i && i < q && q < r && r < a ? { n, i, q, r, a } : null;
}

export function parseDigitalChallan(pages, catalog) {
    const pageLines = pages.map(groupLines);
    if (!pageLines[0]?.some(line => getHeader(line))) return null;
    const text = pageLines.flat().map(lineText).join('\n');
    const dates = [...new Set([...text.matchAll(/\bDelivery\s+Date\s*:?\s*(\d{2})-(\d{2})-(\d{4})\b/gi)]
        .map(match => `${match[3]}-${match[2]}-${match[1]}`))];
    const orders = [...new Set(text.match(/\bSAL-ORD-\d{4}-\d+\b/g) ?? [])];
    if (dates.length !== 1 || orders.length > 1 || (/\bSales\s+Order\b/i.test(text) && !orders.length)) {
        throw new Error('Could not verify the delivery date or order number. No stock was changed.');
    }
    const date = new Date(`${dates[0]}T00:00:00Z`);
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== dates[0]) {
        throw new Error('The delivery date could not be verified. No stock was changed.');
    }
    const rows = [];
    let totalQuantity = null;
    let totalAmount = null;
    for (const lines of pageLines) {
        if (totalQuantity !== null) throw new Error('Unexpected page after challan totals. No stock was changed.');
        const headers = lines.map((line, index) => ({ index, header: getHeader(line) }))
            .filter(entry => entry.header);
        if (headers.length !== 1) throw new Error('Could not verify the table on every PDF page. No stock was changed.');
        const { index, header } = headers[0];
        for (const line of lines.slice(index + 1)) {
            const textLine = lineText(line);
            if (/^total\s+quantity\b/i.test(textLine)) {
                const match = textLine.match(/^total\s+quantity\s+(\d+)\s+pcs$/i);
                if (!match || totalQuantity !== null) throw new Error('Could not verify total quantity. No stock was changed.');
                totalQuantity = Number(match[1]);
                continue;
            }
            if (/^grand\s+total\b/i.test(textLine)) {
                const match = textLine.match(/([\d,]+\.\d{2})\s*$/);
                if (!match || totalAmount !== null) throw new Error('Could not verify the grand total. No stock was changed.');
                totalAmount = money(match[1]);
                continue;
            }
            if (totalQuantity !== null) continue;
            const inColumn = (left, right) => line.items.filter(part => part.x >= left && part.x < right)
                .map(part => part.text).join(' ').trim();
            const number = inColumn(header.n - 10, header.i - 1);
            const name = inColumn(header.i - 1, header.q - 1);
            const quantityText = inColumn(header.q - 1, header.r - 1);
            const rateText = inColumn(header.r - 1, header.a - 1);
            const amountText = inColumn(header.a - 1, Infinity);
            const quantity = quantityText.match(/^([1-9]\d*)\s+(PCS|PACKET)$/i);
            const rate = money(rateText);
            const amount = money(amountText);
            if (number !== String(rows.length + 1) || !name || !quantity
                || !Number.isSafeInteger(Number(quantity[1])) || Number(quantity[1]) > 100000
                || rate === null || amount === null || rate <= 0
                || !Number.isSafeInteger(rate * Number(quantity[1])) || rate * Number(quantity[1]) !== amount) {
                throw new Error('Could not verify a challan row, quantity or amount. No stock was changed.');
            }
            rows.push({ name, quantity: Number(quantity[1]), unit: quantity[2].toUpperCase(), rate, amount });
        }
    }
    if (!rows.length || rows.length > 200 || totalQuantity === null || totalAmount === null
        || rows.reduce((sum, row) => sum + row.quantity, 0) !== totalQuantity
        || rows.reduce((sum, row) => sum + row.amount, 0) !== totalAmount) {
        throw new Error('The challan totals could not be verified. No stock was changed.');
    }
    const items = [];
    const skipped = [];
    for (const row of rows) {
        const matches = catalog.get(normalize(row.name));
        const candidates = matches ? [...matches.values()] : [];
        if (candidates.length === 1 && candidates[0].nonFood) {
            skipped.push(`${row.name}: non-food/packaging, skipped.`);
        } else if (row.unit !== 'PCS') {
            skipped.push(`${row.name}: unsupported unit ${row.unit}, not imported.`);
        } else if (candidates.length === 1 && !candidates[0].nonFood) {
            const { nonFood, ...product } = candidates[0];
            items.push({ ...product, quantity: row.quantity, sourceName: row.name, challanRate: row.rate });
        } else {
            items.push({ sourceName: row.name, quantity: row.quantity, challanRate: row.rate, requiresMatch: true });
        }
    }
    if (!items.length) throw new Error(`No food items could be reviewed. ${skipped.join(' ')}`);
    return { deliveryDate: dates[0], orderNumber: orders[0] ?? null, items, skipped };
}
