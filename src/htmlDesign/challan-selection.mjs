export function normalize(value) {
    return value.toLocaleLowerCase().replace(/[^a-z0-9]/g, '');
}

export function selectChallanItems(pages, catalog) {
    if (!pages.length || pages.length > 200) throw new Error('Could not verify the challan rows. No stock was changed.');
    const lastNumber = Number(pages[pages.length - 1].numberCheck);
    if (!lastNumber || lastNumber !== pages.length) {
        throw new Error('The document has missing or unreadable table rows. No stock was changed.');
    }
    const accepted = [];
    const skipped = [];
    for (let i = 0; i < pages.length; i++) {
        const row = pages[i];
        const label = row.item || `Row ${i + 1}`;
        if (row.numberCheck !== String(i + 1)) {
            skipped.push(`Row ${i + 1}: number could not be verified; not imported.`);
            continue;
        }
        const names = catalog.get(normalize(row.item));
        const candidates = names ? [...names.values()] : [];
        if (candidates.length === 1 && candidates[0].nonFood) {
            skipped.push(`${label}: non-food/packaging, skipped.`);
            continue;
        }
        if (candidates.length !== 1 || candidates[0].nonFood) {
            skipped.push(`${label}: no unique catalog match; not imported.`);
            continue;
        }
        const codeNames = catalog.get(normalize(row.code));
        if (!codeNames?.has(candidates[0].productKey) || codeNames.size !== 1) {
            skipped.push(`${label}: item and item code could not both be verified; not imported.`);
            continue;
        }
        const quantity = Number(row.quantityWord?.text);
        if (!row.unit || !/^pcs$/i.test(row.unit.text) || !row.quantityWord
            || !/^[1-9]\d*$/.test(row.quantityWord.text) || row.quantityWord.confidence < 70
            || row.quantityCheck !== row.quantityWord.text || !Number.isSafeInteger(quantity)
            || quantity > 100000 || row.rate === null || row.amount === null || row.rate <= 0 || row.amount <= 0
            || row.rate * quantity !== row.amount) {
            skipped.push(`${label}: unit, quantity, or value could not be verified; not imported.`);
            continue;
        }
        const { nonFood, ...product } = candidates[0];
        accepted.push({ ...product, quantity });
    }
    if (!accepted.length) throw new Error(`No food items could be verified. ${skipped.join(' ')}`);
    return { items: accepted, skipped };
}
