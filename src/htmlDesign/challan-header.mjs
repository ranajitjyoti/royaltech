function headingText(word) {
    return word.text.toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, '');
}

export function findChallanHeader(words) {
    const matches = [];
    for (const quantity of words.filter(word => headingText(word) === 'quantity')) {
        const nearby = value => words.filter(word => headingText(word) === value
            && Math.abs(word.bbox.y0 - quantity.bbox.y0) < 25);
        const items = nearby('item');
        const codes = nearby('code');
        const rates = nearby('rate');
        const amounts = nearby('amount');
        if (items.length !== 1 || codes.length > 1 || rates.length > 1 || amounts.length > 1) continue;
        const [item] = items;
        const [code] = codes;
        const [rate] = rates;
        const [amount] = amounts;
        if (!(item.bbox.x0 < quantity.bbox.x0
            && (!code || (item.bbox.x0 < code.bbox.x0 && code.bbox.x0 < quantity.bbox.x0))
            && (!rate || quantity.bbox.x0 < rate.bbox.x0)
            && (!amount || quantity.bbox.x0 < amount.bbox.x0)
            && (!rate || !amount || rate.bbox.x0 < amount.bbox.x0))) continue;
        const numbers = nearby('no');
        matches.push({ quantity, item, code, rate, amount, no: numbers.length === 1 ? numbers[0] : null });
    }
    return matches.length === 1 ? matches[0] : null;
}

function inBand(word, top, bottom, left, right) {
    const x = (word.bbox.x0 + word.bbox.x1) / 2;
    const y = (word.bbox.y0 + word.bbox.y1) / 2;
    return x >= left && x < right && y >= top && y < bottom;
}

function sortedText(words) {
    const lines = [];
    for (const word of [...words].sort((a, b) => a.bbox.y0 - b.bbox.y0)) {
        let line = lines.find(candidate => Math.abs(candidate.y - word.bbox.y0) < 10);
        if (!line) {
            line = { y: word.bbox.y0, words: [] };
            lines.push(line);
        }
        line.words.push(word);
    }
    return lines.flatMap(line => line.words.sort((a, b) => a.bbox.x0 - b.bbox.x0))
        .map(word => word.text).join(' ');
}

export function findChallanRows(words, pageNumber, pageWidth, pageHeight, headings) {
    const { quantity: header, item, code, rate, amount } = headings;
    const headerY = header.bbox.y0;
    const subtotal = words.find(word => word.bbox.y0 > headerY && /^sub$/i.test(word.text));
    const bottom = subtotal ? subtotal.bbox.y0 - 4 : pageHeight - 55;
    const nextColumn = rate ?? amount;
    const quantityEnd = nextColumn ? nextColumn.bbox.x0 - 30 : pageWidth;
    const inQuantityColumn = word => word.bbox.y0 > headerY + 25 && word.bbox.y0 < bottom
        && word.bbox.x0 >= header.bbox.x0 - 12 && word.bbox.x1 < quantityEnd;
    const units = words.filter(word => inQuantityColumn(word) && /^(pcs|packet)$/i.test(word.text));
    const numbers = words.filter(word => inQuantityColumn(word) && /^[1-9]\d*$/.test(word.text)
        && !units.some(unit => Math.abs(unit.bbox.y0 - word.bbox.y0) < 18));
    const anchors = [
        ...units.map(unit => ({ bbox: unit.bbox, unit })),
        ...numbers.map(number => ({ bbox: number.bbox, unit: null, number }))
    ].sort((a, b) => a.bbox.y0 - b.bbox.y0);
    if (!anchors.length) throw new Error(`Could not identify table rows on page ${pageNumber}. No stock was changed.`);
    return anchors.map((anchor, index) => {
        const top = anchor.bbox.y0 - 10;
        const end = index + 1 < anchors.length ? anchors[index + 1].bbox.y0 - 10 : bottom;
        const row = words.filter(word => inBand(word, top, end, item.bbox.x0 - 4, pageWidth));
        const unit = anchor.unit;
        const quantities = unit ? row.filter(word => word.bbox.x0 >= unit.bbox.x1
            && word.bbox.x1 < quantityEnd && Math.abs(word.bbox.y0 - unit.bbox.y0) < 18) : [];
        return {
            pageNumber, anchor, quantityEnd, top, bottom: end, unit,
            item: sortedText(row.filter(word => word.bbox.x0 < (code?.bbox.x0 ?? header.bbox.x0) - 4)),
            quantityWord: unit ? (quantities.length === 1 ? quantities[0] : null) : anchor.number
        };
    });
}
