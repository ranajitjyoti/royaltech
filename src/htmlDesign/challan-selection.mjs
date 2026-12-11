export function normalize(value) {
    return value.toLocaleLowerCase().replace(/[^a-z0-9]/g, '');
}

export function selectChallanItems(pages, catalog) {
    if (!pages.length || pages.length > 200) throw new Error('Could not verify the challan rows. No stock was changed.');
    const accepted = [];
    const skipped = [];
    for (let i = 0; i < pages.length; i++) {
        const row = pages[i];
        const label = row.item || `Row ${i + 1}`;
        const names = catalog.get(normalize(row.item));
        const candidates = names ? [...names.values()] : [];
        if (candidates.length === 1 && candidates[0].nonFood) {
            skipped.push(`${label}: non-food/packaging, skipped.`);
            continue;
        }
        if (row.unit && !/^pcs$/i.test(row.unit.text)) {
            skipped.push(`${label}: not listed in pieces; not imported.`);
            continue;
        }
        const validQuantity = value => /^[1-9]\d*$/.test(value ?? '')
            && Number.isSafeInteger(Number(value)) && Number(value) <= 100000;
        const first = row.quantityWord?.text;
        const second = row.quantityCheck;
        const firstValid = validQuantity(first);
        const secondValid = validQuantity(second);
        const conflict = firstValid && secondValid && first !== second;
        const quantity = conflict ? null : firstValid ? Number(first) : secondValid ? Number(second) : null;
        const quantityWarning = quantity === null ? 'Quantity could not be read reliably. Enter it or skip this item.'
            : !firstValid || !secondValid || row.quantityWord.confidence < 70
                ? 'Check this quantity against the PDF.' : '';
        const warning = [quantityWarning, !row.unit ? 'Unit unclear: check it is pieces or skip this item.' : '']
            .filter(Boolean).join(' ');
        if (candidates.length === 1 && !candidates[0].nonFood) {
            const { nonFood, ...product } = candidates[0];
            accepted.push({ ...product, sourceName: label, quantity, quantityWarning: warning });
        } else {
            accepted.push({ sourceName: label, quantity, quantityWarning: warning, requiresMatch: true });
        }
    }
    if (!accepted.length) throw new Error(`No food items could be reviewed. ${skipped.join(' ')}`);
    return { items: accepted, skipped };
}
