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
        if (items.length !== 1 || codes.length !== 1 || rates.length > 1 || amounts.length > 1) continue;
        const [item] = items;
        const [code] = codes;
        const [rate] = rates;
        const [amount] = amounts;
        if (!(item.bbox.x0 < code.bbox.x0 && code.bbox.x0 < quantity.bbox.x0
            && (!rate || quantity.bbox.x0 < rate.bbox.x0)
            && (!amount || quantity.bbox.x0 < amount.bbox.x0)
            && (!rate || !amount || rate.bbox.x0 < amount.bbox.x0))) continue;
        const numbers = nearby('no');
        matches.push({ quantity, item, code, rate, amount, no: numbers.length === 1 ? numbers[0] : null });
    }
    return matches.length === 1 ? matches[0] : null;
}
