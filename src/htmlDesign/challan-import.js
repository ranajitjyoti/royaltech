import { MATCH_ALIASES } from './catalog-additions.js?v=challan-import-20261211';
import { normalize, selectChallanItems } from './challan-selection.mjs';
import { findChallanHeader } from './challan-header.mjs';
import { parseDigitalChallan } from './challan-digital.mjs';

const launch = document.getElementById('challanLaunch');
const panel = document.getElementById('challanPanel');
const close = document.getElementById('challanClose');
const input = document.getElementById('challanFile');
const button = document.getElementById('challanImport');
const status = document.getElementById('challanStatus');
const details = document.getElementById('challanDetails');
const review = document.getElementById('challanReview');
const reviewInfo = document.getElementById('challanReviewInfo');
const reviewItems = document.getElementById('challanReviewItems');
const skippedSection = document.getElementById('challanSkippedSection');
const reviewSkipped = document.getElementById('challanReviewSkipped');
const reviewStatus = document.getElementById('challanReviewStatus');
const cancelReview = document.getElementById('challanCancel');
const confirmReview = document.getElementById('challanConfirm');
const PDF_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
const PDF_WORKER_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
const OCR_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
const MAX_FILE_SIZE = 15 * 1024 * 1024;
let busy = false;
let accessRequest = 0;
let pendingImport = null;

function requestStock(action, data = {}, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(
            action === 'import-challan'
                ? 'The stock service did not respond. Check Current Stock before retrying; the import may have completed.'
                : 'The stock service did not respond. Refresh the page.'
        )), timeoutMs);
        document.dispatchEvent(new CustomEvent(`cakes-stock:${action}`, {
            detail: {
                ...data,
                resolve: value => { clearTimeout(timer); resolve(value); },
                reject: error => { clearTimeout(timer); reject(error); }
            }
        }));
    });
}

async function updateAccess() {
    const request = ++accessRequest;
    try {
        const allowed = await requestStock('access');
        if (request !== accessRequest) return;
        launch.hidden = !allowed;
        if (!allowed) {
            panel.hidden = true;
            if (review.open && !busy) {
                review.close();
                pendingImport = null;
                input.value = '';
            }
        }
    } catch (error) {
        if (request !== accessRequest) return;
        launch.hidden = true;
        console.error('Could not verify challan import access:', error);
    }
}

launch.addEventListener('click', () => { panel.hidden = false; input.focus(); });
close.addEventListener('click', () => { panel.hidden = true; });
document.addEventListener('cakes-stock:auth-changed', updateAccess);
document.addEventListener('cakes-stock:ready', updateAccess);
window.addEventListener('focus', updateAccess);
updateAccess();

function setStatus(message, isError = false) {
    status.textContent = message;
    status.classList.toggle('error', isError);
}

function showDetails(lines) {
    details.replaceChildren(...lines.map(line => {
        const li = document.createElement('li');
        li.textContent = line;
        return li;
    }));
}

function showReview(result, documentHash, catalog) {
    const products = new Map();
    for (const matches of catalog.values()) {
        for (const product of matches.values()) {
            if (!product.nonFood) products.set(product.productKey, product);
        }
    }
    pendingImport = { ...result, documentHash, products };
    reviewInfo.textContent = result.orderNumber
        ? `${result.orderNumber} · Delivery date: ${result.deliveryDate}`
        : `Delivery date: ${result.deliveryDate}. No order number: only this exact PDF is checked for duplicates.`;
    reviewStatus.textContent = '';
    reviewStatus.classList.remove('error');
    reviewItems.replaceChildren(...result.items.map((item, index) => {
        const row = document.createElement('li');
        row.className = 'challan-review-row';
        const label = item.name ?? item.sourceName;
        const name = document.createElement('span');
        name.textContent = item.sourceName
            ? `${item.sourceName} · Challan rate: ₹${(item.challanRate / 100).toFixed(2)}`
            : item.name;
        if (item.requiresMatch) {
            const select = document.createElement('select');
            select.className = 'challan-product-match';
            select.dataset.index = String(index);
            select.setAttribute('aria-label', `Choose catalog item for ${item.sourceName}`);
            select.add(new Option('Choose food item or skip', ''));
            select.add(new Option('Skip this item', '__skip__'));
            for (const product of [...products.values()].sort((a, b) => a.name.localeCompare(b.name))) {
                select.add(new Option(`${product.name} — ${product.category}`, product.productKey));
            }
            name.append(document.createElement('br'), select);
        }
        const controls = document.createElement('div');
        controls.className = 'challan-quantity';
        const decrease = document.createElement('button');
        decrease.type = 'button';
        decrease.textContent = '−';
        decrease.setAttribute('aria-label', `Decrease quantity for ${label}`);
        const quantity = document.createElement('input');
        quantity.type = 'number';
        quantity.inputMode = 'numeric';
        quantity.min = '1';
        quantity.max = '100000';
        quantity.step = '1';
        quantity.value = String(item.quantity);
        quantity.dataset.index = String(index);
        quantity.setAttribute('aria-label', `Quantity for ${label}`);
        const increase = document.createElement('button');
        increase.type = 'button';
        increase.textContent = '+';
        increase.setAttribute('aria-label', `Increase quantity for ${label}`);
        decrease.addEventListener('click', () => {
            if (quantity.checkValidity() && Number(quantity.value) > 1) quantity.stepDown();
        });
        increase.addEventListener('click', () => {
            if (quantity.checkValidity() && Number(quantity.value) < 100000) quantity.stepUp();
        });
        controls.append(decrease, quantity, increase);
        row.append(name, controls);
        return row;
    }));
    reviewSkipped.replaceChildren(...result.skipped.map(line => {
        const li = document.createElement('li');
        li.textContent = line;
        return li;
    }));
    skippedSection.hidden = result.skipped.length === 0;
    skippedSection.open = false;
    review.showModal();
}

function cancelPendingImport() {
    if (busy) return;
    const saveAttempted = pendingImport?.saveAttempted;
    pendingImport = null;
    input.value = '';
    review.close();
    setStatus(saveAttempted
        ? 'Review closed. Check Current Stock before retrying the import.'
        : 'Import cancelled. No stock was added.');
}

cancelReview.addEventListener('click', cancelPendingImport);
review.addEventListener('cancel', event => {
    event.preventDefault();
    cancelPendingImport();
});

confirmReview.addEventListener('click', async () => {
    if (busy || !pendingImport) return;
    const currentImport = pendingImport;
    const matches = [...reviewItems.querySelectorAll('select')];
    const unresolved = matches.find(select => !select.value);
    if (unresolved) {
        reviewStatus.textContent = 'Choose a catalog food item or skip each unmatched item.';
        reviewStatus.classList.add('error');
        unresolved.focus();
        return;
    }
    const quantities = [...reviewItems.querySelectorAll('input')];
    const invalid = quantities.find(quantity => {
        const selected = reviewItems.querySelector(`select[data-index="${quantity.dataset.index}"]`);
        return selected?.value !== '__skip__' && (!quantity.checkValidity() || !/^[1-9]\d*$/.test(quantity.value));
    });
    if (invalid) {
        reviewStatus.textContent = 'Enter a whole quantity from 1 to 100,000 for each item.';
        reviewStatus.classList.add('error');
        invalid.focus();
        return;
    }
    const items = [];
    const skipped = [...currentImport.skipped];
    for (let index = 0; index < currentImport.items.length; index++) {
        const item = currentImport.items[index];
        const selected = reviewItems.querySelector(`select[data-index="${index}"]`);
        if (selected?.value === '__skip__') {
            skipped.push(`${item.sourceName}: skipped during review.`);
            continue;
        }
        const product = selected ? currentImport.products.get(selected.value) : item;
        if (!product || product.nonFood) {
            reviewStatus.textContent = 'Choose a valid food item for each unmatched row.';
            reviewStatus.classList.add('error');
            return;
        }
        const { nonFood, sourceName, challanRate, requiresMatch, ...stockItem } = product;
        items.push({ ...stockItem, quantity: Number(quantities[index].value) });
    }
    if (!items.length) {
        reviewStatus.textContent = 'Choose at least one food item to add.';
        reviewStatus.classList.add('error');
        return;
    }
    busy = true;
    review.querySelectorAll('button, input, select').forEach(control => { control.disabled = true; });
    reviewStatus.textContent = 'Adding food stock…';
    reviewStatus.classList.remove('error');
    try {
        if (!await requestStock('access')) throw new Error('Sign in as an authorized stock admin first.');
        currentImport.saveAttempted = true;
        await requestStock('import-challan', {
            documentHash: currentImport.documentHash,
            orderNumber: currentImport.orderNumber,
            deliveryDate: currentImport.deliveryDate,
            items
        }, 60000);
        pendingImport = null;
        input.value = '';
        review.close();
        showDetails(skipped);
        setStatus(`Added ${items.length} food lines dated ${currentImport.deliveryDate}. ${skipped.length} lines were skipped; add missing food manually. This exact PDF cannot be imported again.`);
        document.dispatchEvent(new CustomEvent('cakes-stock:auth-changed'));
    } catch (error) {
        console.error('Challan import failed:', error);
        reviewStatus.textContent = error instanceof Error ? error.message : 'Could not import this PDF. No confirmed changes.';
        reviewStatus.classList.add('error');
    } finally {
        busy = false;
        review.querySelectorAll('button, input, select').forEach(control => { control.disabled = false; });
    }
});

function loadScript(url) {
    return new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = url;
        script.onload = resolve;
        script.onerror = () => reject(new Error('Could not download the on-device PDF/OCR tools. Check your internet connection and retry.'));
        document.head.append(script);
    });
}

let toolsPromise;
function loadTools() {
    if (!toolsPromise) {
        toolsPromise = Promise.all([loadScript(PDF_URL), loadScript(OCR_URL)])
            .then(() => {
                if (!window.pdfjsLib || !window.Tesseract) throw new Error('The PDF/OCR tools could not start.');
                window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_WORKER_URL;
            })
            .catch(error => { toolsPromise = undefined; throw error; });
    }
    return toolsPromise;
}

function catalogIndex() {
    const cards = [...document.querySelectorAll('.gallery-section .cake-card')];
    if (!cards.length || cards.some(card => !card.dataset.stockProductKey)) {
        throw new Error('The product catalog has not finished loading. Refresh and retry.');
    }
    const byName = new Map();
    for (const card of cards) {
        const name = card.querySelector('h3')?.textContent.trim();
        const section = card.closest('.gallery-section');
        const category = section?.querySelector('.group-header h2')?.textContent.trim();
        if (!name || !category) continue;
        const priceText = card.querySelector('.cake-price')?.textContent ?? '';
        const price = card.dataset.priceOnRequest === 'true'
            ? null : Number(priceText.replace(/[^\d.]/g, ''));
        if (price !== null && (!Number.isFinite(price) || !/\d/.test(priceText))) continue;
        const product = {
            productKey: card.dataset.stockProductKey, name, price,
            imageUrl: card.querySelector('img')?.src ?? '', category,
            nonFood: /non.food items and packaging/i.test(category)
        };
        const names = new Set([name]);
        for (const [canonical, aliases] of MATCH_ALIASES) {
            if ([canonical, ...aliases].some(alias => normalize(alias) === normalize(name))) {
                names.add(canonical);
                aliases.forEach(alias => names.add(alias));
            }
        }
        if (section.dataset.catalogAdditions === 'nonveg-cakes') {
            const sized = name.match(/^(.*?)\s*\(([^)]+)\)$/);
            if (sized) names.add(`${sized[1]} non veg ${sized[2]}`);
        }
        for (const candidate of names) {
            const key = normalize(candidate);
            if (!byName.has(key)) byName.set(key, new Map());
            byName.get(key).set(product.productKey, product);
        }
    }
    return byName;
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

function parseMoney(words) {
    const text = sortedText(words).replace(/\s/g, '');
    const match = text.match(/^[₹¥%?®]?(0|[1-9]\d*)\.(\d{2})$/);
    return match ? Number(match[1]) * 100 + Number(match[2]) : null;
}

function parseDocumentIdentity(text) {
    const orders = [...new Set(text.match(/\bSAL-ORD-\d{4}-\d+\b/g) ?? [])];
    const dates = [...text.matchAll(/Delivery\s+Date\s+(\d{2})-(\d{2})-(\d{4})/gi)]
        .map(match => `${match[3]}-${match[2]}-${match[1]}`);
    const uniqueDates = [...new Set(dates)];
    if (orders.length !== 1 || uniqueDates.length !== 1) {
        throw new Error('Could not confidently read one order number and delivery date. No stock was changed.');
    }
    const date = uniqueDates[0];
    const parsed = new Date(`${date}T00:00:00Z`);
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
        throw new Error('The delivery date could not be verified. No stock was changed.');
    }
    return { orderNumber: orders[0], deliveryDate: date };
}

function tableRows(words, pageNumber, pageHeight, headings) {
    const { quantity: header, item, code, rate, amount, no } = headings;
    const headerY = header.bbox.y0;
    const subtotal = words.find(word => word.bbox.y0 > headerY && /^sub$/i.test(word.text));
    const bottom = subtotal ? subtotal.bbox.y0 - 4 : pageHeight - 55;
    const numberLeft = Math.max(0, no ? no.bbox.x0 - 18 : item.bbox.x0 - 75);
    const anchors = words.filter(word => word.bbox.y0 > headerY + 25 && word.bbox.y0 < bottom
        && /^(pcs|packet)$/i.test(word.text)
        && word.bbox.x0 >= header.bbox.x0 - 12 && word.bbox.x0 < rate.bbox.x0 - 50)
        .sort((a, b) => a.bbox.y0 - b.bbox.y0);
    if (!anchors.length) throw new Error(`Could not identify table rows on page ${pageNumber}. No stock was changed.`);
    return anchors.map((anchor, index) => {
        const top = anchor.bbox.y0 - 10;
        const end = index + 1 < anchors.length ? anchors[index + 1].bbox.y0 - 10 : bottom;
        const row = words.filter(word => inBand(word, top, end, item.bbox.x0 - 4, pageHeight));
        const unit = anchor;
        const quantities = unit ? row.filter(word => word.bbox.x0 >= unit.bbox.x1
            && word.bbox.x1 < rate.bbox.x0 - 30 && Math.abs(word.bbox.y0 - unit.bbox.y0) < 18) : [];
        return {
            pageNumber, anchor, numberLeft, top, bottom: end, unit,
            rateLeft: rate.bbox.x0 - 20, amountLeft: amount.bbox.x0 - 10,
            item: sortedText(row.filter(word => word.bbox.x0 < code.bbox.x0 - 4)),
            code: sortedText(row.filter(word => word.bbox.x0 >= code.bbox.x0 - 4 && word.bbox.x1 < header.bbox.x0 - 5)),
            quantityWord: quantities.length === 1 ? quantities[0] : null,
            rate: parseMoney(row.filter(word => word.bbox.x0 >= rate.bbox.x0 - 40 && word.bbox.x1 < amount.bbox.x0 - 20)),
            amount: parseMoney(row.filter(word => word.bbox.x0 >= amount.bbox.x0 - 30))
        };
    });
}

async function readDigits(worker, canvas, x, y, width, height) {
    const crop = document.createElement('canvas');
    crop.width = Math.ceil(width * 2);
    crop.height = Math.ceil(height * 2);
    const context = crop.getContext('2d');
    context.fillStyle = 'white';
    context.fillRect(0, 0, crop.width, crop.height);
    context.drawImage(canvas, x, y, width, height, 0, 0, crop.width, crop.height);
    const result = await worker.recognize(crop);
    crop.width = 0;
    crop.height = 0;
    return result.data.text.trim();
}

async function readChallan(buffer, catalog) {
    await loadTools();
    const pdf = await window.pdfjsLib.getDocument({ data: buffer, isEvalSupported: false }).promise;
    if (pdf.numPages < 1 || pdf.numPages > 12) {
        await pdf.destroy();
        throw new Error('Choose a PDF with 1 to 12 pages.');
    }
    let worker;
    const pages = [];
    let text = '';
    try {
        const textPages = [];
        for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
            const page = await pdf.getPage(pageNumber);
            textPages.push((await page.getTextContent()).items);
        }
        const digitalResult = parseDigitalChallan(textPages, catalog);
        if (digitalResult) return digitalResult;
        worker = await window.Tesseract.createWorker('eng');
        for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
            setStatus(`Reading page ${pageNumber} of ${pdf.numPages} on this device…`);
            const page = await pdf.getPage(pageNumber);
            const viewport = page.getViewport({ scale: 2 });
            if (viewport.width > 3500 || viewport.height > 3500) throw new Error('A PDF page is too large to read safely.');
            const canvas = document.createElement('canvas');
            canvas.width = Math.ceil(viewport.width);
            canvas.height = Math.ceil(viewport.height);
            await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
            const result = await worker.recognize(canvas);
            text += `\n${result.data.text}`;
            const words = result.data.words;
            let headings = findChallanHeader(words);
            if (!headings) {
                setStatus(`Rechecking the table headings on page ${pageNumber}…`);
                await worker.setParameters({ tessedit_pageseg_mode: '6' });
                const retry = await worker.recognize(canvas);
                await worker.setParameters({ tessedit_pageseg_mode: '3' });
                headings = findChallanHeader(retry.data.words);
            }
            if (!headings && (pageNumber === 1 || words.some(word =>
                /^(pcs|packet|quantity|rate|amount)$/i.test(word.text)))) {
                throw new Error(`Could not verify the table columns on page ${pageNumber}. Use a clearer PDF in the supported Sales Order layout. No stock was changed.`);
            }
            const rows = headings ? tableRows(words, pageNumber, canvas.height, headings) : [];
            await worker.setParameters({ tessedit_char_whitelist: '0123456789', tessedit_pageseg_mode: '7' });
            for (const row of rows) {
                row.numberCheck = await readDigits(worker, canvas, row.numberLeft,
                    Math.max(0, row.anchor.bbox.y0 - 8), 54, 30);
                if (row.quantityWord) {
                    row.quantityCheck = await readDigits(worker, canvas, Math.max(0, row.quantityWord.bbox.x0 - 5),
                        Math.max(0, row.quantityWord.bbox.y0 - 8), row.quantityWord.bbox.x1 - row.quantityWord.bbox.x0 + 10, 30);
                }
            }
            await worker.setParameters({ tessedit_char_whitelist: '0123456789.', tessedit_pageseg_mode: '7' });
            for (const row of rows) {
                if (!row.quantityWord || row.rate * Number(row.quantityWord.text) === row.amount) continue;
                const y = Math.max(0, row.anchor.bbox.y0 - 8);
                for (const offset of [0, 4]) {
                    const rateText = await readDigits(worker, canvas, row.rateLeft + offset, y, 85 - offset, 30);
                    const amountText = await readDigits(worker, canvas, row.amountLeft + offset, y, 95 - offset, 30);
                    if (!/^\d+\.\d{2}$/.test(rateText) || !/^\d+\.\d{2}$/.test(amountText)) continue;
                    const rate = Math.round(Number(rateText) * 100);
                    const amount = Math.round(Number(amountText) * 100);
                    if (rate * Number(row.quantityWord.text) !== amount) continue;
                    row.rate = rate;
                    row.amount = amount;
                    break;
                }
            }
            await worker.setParameters({ tessedit_char_whitelist: '', tessedit_pageseg_mode: '3' });
            pages.push(...rows);
            canvas.width = 0;
            canvas.height = 0;
            page.cleanup();
        }
    } finally {
        if (worker) await worker.terminate();
        await pdf.destroy();
    }
    const identity = parseDocumentIdentity(text);
    return { ...identity, ...selectChallanItems(pages, catalog) };
}

button.addEventListener('click', async () => {
    if (busy) return;
    const file = input.files?.[0];
    if (!file || !/\.pdf$/i.test(file.name)) {
        setStatus('Choose a delivery challan PDF first.', true);
        return;
    }
    if (file.size === 0 || file.size > MAX_FILE_SIZE) {
        setStatus('Choose a PDF smaller than 15 MB.', true);
        return;
    }
    busy = true;
    button.disabled = true;
    input.disabled = true;
    showDetails([]);
    try {
        if (!await requestStock('access')) throw new Error('Sign in as an authorized stock admin first.');
        if (!window.crypto?.subtle) throw new Error('A secure connection (HTTPS or localhost) is required for safe duplicate checking.');
        const buffer = await file.arrayBuffer();
        const digest = await crypto.subtle.digest('SHA-256', buffer);
        const documentHash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
        const catalog = catalogIndex();
        const result = await readChallan(buffer, catalog);
        showDetails(result.skipped);
        setStatus('Review the detected food items before adding stock.');
        showReview(result, documentHash, catalog);
    } catch (error) {
        console.error('Challan import failed:', error);
        setStatus(error instanceof Error ? error.message : 'Could not import this PDF. No confirmed changes.', true);
    } finally {
        busy = false;
        button.disabled = false;
        input.disabled = false;
    }
});
