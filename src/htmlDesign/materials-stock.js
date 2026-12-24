import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.118.0';
import { getProductRecords } from './catalog-records.mjs';
import { adjustMaterialQuantity, attachMaterialExpiry, buildMaterialsStock, buildStockPayload, materialsWhatsAppUrl, MATERIALS_SECTION } from './materials-stock.mjs?v=shelf-life-20261224';
import { stockShelfLifeMap } from './stock-expiry.mjs';

const supabase = createClient(
    'https://flsfsjtyfrpdbhyauxeg.supabase.co',
    'sb_publishable_B65tKRHEWcEnjZkfb9wvMg_u7YSmsPy'
);
const search = document.getElementById('search');
const refresh = document.getElementById('refresh');
const status = document.getElementById('status');
const results = document.getElementById('results');
const filters = [...document.querySelectorAll('[data-filter]')];
const adminHint = document.getElementById('adminHint');
const operationStatus = document.getElementById('operationStatus');
const cartButton = document.getElementById('openCart');
const cartDialog = document.getElementById('cartDialog');
const cartItems = document.getElementById('cartItems');
const cartStatus = document.getElementById('cartStatus');
const addStock = document.getElementById('addStock');
const setStock = document.getElementById('setStock');
const sendWhatsApp = document.getElementById('sendWhatsApp');
const adminEmails = new Set(['ranojitjyoti@gmail.com', 'connect@deeplinkdata.com']);
const cart = new Map();
let items = [];
let filter = 'all';
let isAdmin = false;
let busy = false;
let loaded = false;

function isAdminSession(session) {
    return adminEmails.has(session?.user?.email?.toLocaleLowerCase());
}

function setAdmin(session) {
    const wasAdmin = isAdmin;
    isAdmin = isAdminSession(session);
    adminHint.hidden = isAdmin;
    addStock.hidden = !isAdmin;
    setStock.hidden = !isAdmin;
    if (loaded && wasAdmin !== isAdmin) void load();
    else renderCart();
}

async function fetchAll(makeQuery) {
    const rows = [];
    const pageSize = 1000;
    for (let from = 0; ; from += pageSize) {
        const { data, error } = await makeQuery().order('product_key').range(from, from + pageSize - 1);
        if (error) throw error;
        if (!Array.isArray(data)) throw new Error('The server returned an invalid response.');
        rows.push(...data);
        if (data.length < pageSize) return rows;
    }
}

function createCard(item) {
    const card = document.createElement('article');
    card.className = 'card';
    card.dataset.cartKey = item.key;
    const placeholder = document.createElement('div');
    placeholder.className = 'placeholder';
    placeholder.setAttribute('aria-hidden', 'true');
    placeholder.textContent = '📦';
    if (item.imageUrl) {
        const image = document.createElement('img');
        image.src = item.imageUrl;
        image.alt = item.name;
        image.loading = 'lazy';
        image.addEventListener('error', () => image.replaceWith(placeholder), { once: true });
        card.append(image);
    } else {
        card.append(placeholder);
    }
    const info = document.createElement('div');
    info.className = 'info';
    const name = document.createElement('h3');
    name.textContent = item.name;
    const badge = document.createElement('span');
    badge.className = item.freshQuantity > 0 ? 'badge' : 'badge out';
    badge.textContent = item.freshQuantity > 0
        ? `Usable stock: ${item.freshQuantity.toLocaleString('en-IN', { maximumFractionDigits: 3 })}${item.unit ? ` ${item.unit}` : ''}`
        : `Out of stock: 0${item.unit ? ` ${item.unit}` : ''}`;
    info.append(name, badge);
    if (item.expiredQuantity || item.unknownQuantity) {
        const detail = document.createElement('p');
        detail.className = 'detail';
        detail.textContent = [
            item.expiredQuantity ? `Expired: ${item.expiredQuantity}` : '',
            item.unknownQuantity ? `Age unavailable: ${item.unknownQuantity}` : ''
        ].filter(Boolean).join(' · ');
        info.append(detail);
    }
    if (!item.recorded) {
        const detail = document.createElement('p');
        detail.className = 'detail';
        detail.textContent = 'No stock recorded yet';
        info.append(detail);
    }
    const cardCart = document.createElement('div');
    cardCart.className = 'card-cart';
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'add-cart';
    add.textContent = '+ Add to Cart';
    add.setAttribute('aria-label', `Add ${item.name} to cart`);
    add.disabled = busy;
    const controls = document.createElement('div');
    controls.className = 'quantity-controls';
    const minus = document.createElement('button');
    minus.type = 'button';
    minus.textContent = '−';
    minus.setAttribute('aria-label', `Decrease ${item.name} quantity`);
    minus.disabled = busy;
    const cartQuantity = document.createElement('input');
    cartQuantity.type = 'number';
    cartQuantity.min = '0';
    cartQuantity.max = '999999999.999';
    cartQuantity.step = '0.001';
    cartQuantity.inputMode = 'decimal';
    cartQuantity.dataset.cartQuantity = item.key;
    cartQuantity.setAttribute('aria-label', `Quantity for ${item.name}`);
    cartQuantity.disabled = busy;
    const plus = document.createElement('button');
    plus.type = 'button';
    plus.textContent = '+';
    plus.setAttribute('aria-label', `Increase ${item.name} quantity`);
    plus.disabled = busy;
    add.addEventListener('click', () => {
        cart.set(item.key, '1');
        clearCartStatus();
        renderCart();
        cartQuantity.focus();
    });
    cartQuantity.addEventListener('input', () => {
        cartQuantity.setCustomValidity('');
        updateCartQuantity(item.key, cartQuantity.value, cartQuantity);
    });
    minus.addEventListener('click', () => adjustCartQuantity(item.key, -1, cartQuantity, add));
    plus.addEventListener('click', () => adjustCartQuantity(item.key, 1, cartQuantity));
    controls.append(minus, cartQuantity, plus);
    cardCart.append(add, controls);
    info.append(cardCart);
    if (isAdmin) {
        const more = document.createElement('details');
        more.className = 'more-options';
        const summary = document.createElement('summary');
        summary.textContent = 'More';
        const editor = document.createElement('form');
        editor.className = 'stock-editor';
        const label = document.createElement('label');
        label.textContent = 'Total count (including expired)';
        const quantity = document.createElement('input');
        quantity.type = 'number';
        quantity.min = '0';
        quantity.max = '999999999.999';
        quantity.step = '0.001';
        quantity.required = true;
        quantity.value = String(item.quantity);
        quantity.setAttribute('aria-label', `Current count for ${item.name}`);
        const save = document.createElement('button');
        save.type = 'submit';
        save.textContent = 'Confirm count';
        save.disabled = busy;
        label.append(quantity);
        editor.append(label, save);
        editor.addEventListener('submit', event => {
            event.preventDefault();
            void saveStock([{ item, quantity: quantity.value }], 'set', false);
        });
        const shelfEditor = document.createElement('form');
        shelfEditor.className = 'stock-editor';
        const shelfLabel = document.createElement('label');
        shelfLabel.textContent = 'Shelf life (days)';
        const shelfInput = document.createElement('input');
        shelfInput.type = 'number';
        shelfInput.min = '1';
        shelfInput.max = '36500';
        shelfInput.step = '1';
        shelfInput.required = true;
        shelfInput.value = String(item.shelfLifeDays);
        shelfInput.setAttribute('aria-label', `Shelf life in days for ${item.name}`);
        const shelfSave = document.createElement('button');
        shelfSave.type = 'submit';
        shelfSave.textContent = 'Save shelf life';
        shelfLabel.append(shelfInput);
        shelfEditor.append(shelfLabel, shelfSave);
        shelfEditor.addEventListener('submit', event => {
            event.preventDefault();
            if (shelfInput.reportValidity()) void saveShelfLife(item, Number(shelfInput.value), shelfSave);
        });
        more.append(summary, editor, shelfEditor);
        info.append(more);
    }
    card.append(info);
    return card;
}

function render() {
    const query = search.value.trim().toLocaleLowerCase();
    const matches = items.filter(item => item.name.toLocaleLowerCase().includes(query));
    const groups = [
        { id: 'in', title: 'In stock', items: matches.filter(item => item.freshQuantity > 0) },
        { id: 'out', title: 'Out of stock', items: matches.filter(item => item.freshQuantity === 0) },
        { id: 'expired', title: 'Expired', items: matches.filter(item => item.expiredQuantity > 0) }
    ];
    results.replaceChildren();
    const visibleGroups = groups.filter(group => (filter === group.id || (filter === 'all' && group.id !== 'expired')) && group.items.length);
    for (const group of visibleGroups) {
        const section = document.createElement('section');
        const heading = document.createElement('h2');
        heading.textContent = `${group.title} (${group.items.length})`;
        const grid = document.createElement('div');
        grid.className = 'grid';
        grid.append(...group.items.map(createCard));
        section.append(heading, grid);
        results.append(section);
    }
    status.classList.remove('error');
    status.textContent = visibleGroups.length ? '' : 'No materials match this filter.';
    renderCart();
}

async function load() {
    loaded = false;
    refresh.disabled = true;
    results.replaceChildren();
    status.classList.remove('error');
    status.textContent = 'Loading materials stock...';
    try {
        const { data: { session }, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;
        setAdmin(session);
        const [response, catalogRows, stockRows, expiryRows, shelfRows] = await Promise.all([
            fetch('./order-cakes.html'),
            fetchAll(() => supabase.from('catalog_overrides')
                .select('product_key, name, price, available, image_url, category')),
            fetchAll(() => supabase.rpc('get_public_materials_stock')),
            fetchAll(() => supabase.rpc('get_public_fresh_materials_stock')),
            isAdmin ? fetchAll(() => supabase.from('cakes_stock_shelf_lives').select('product_key, shelf_life_days')) : Promise.resolve([])
        ]);
        if (!response.ok) throw new Error(`Could not load the materials catalog (HTTP ${response.status}).`);
        const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
        const records = getProductRecords(doc, 'order-cakes');
        if (!records.some(record => record.category === MATERIALS_SECTION)) {
            throw new Error('The materials catalog could not be found.');
        }
        if (catalogRows.some(row => typeof row.product_key !== 'string'
            || typeof row.name !== 'string' || typeof row.available !== 'boolean'
            || typeof row.image_url !== 'string' || typeof row.category !== 'string')) {
            throw new Error('The catalog service returned invalid data.');
        }
        const overrides = Object.fromEntries(catalogRows.map(row => [row.product_key, row]));
        items = attachMaterialExpiry(buildMaterialsStock(records, overrides, stockRows), expiryRows, stockShelfLifeMap(shelfRows));
        loaded = true;
        render();
        return true;
    } catch (error) {
        items = [];
        status.classList.add('error');
        status.textContent = ['PGRST202', 'PGRST205', '42P01'].includes(error?.code)
            ? 'Stock expiry is not configured. Ask an admin to run the stock shelf-life SQL after the other stock scripts.'
            : 'Could not load materials stock. Please refresh and try again.';
        console.error('Could not load materials stock:', error);
        return false;
    } finally {
        refresh.disabled = false;
    }
}

async function saveShelfLife(item, days, button) {
    if (!isAdmin || !Number.isInteger(days) || days < 1 || days > 36500) {
        operationStatus.classList.add('error');
        operationStatus.textContent = 'Enter a shelf life from 1 to 36500 days and sign in as an admin.';
        return;
    }
    if (items.filter(candidate => candidate.stockKey === item.stockKey).length !== 1) {
        operationStatus.classList.add('error');
        operationStatus.textContent = 'Multiple materials share this stock key. Resolve the duplicate before changing shelf life.';
        return;
    }
    if (!item.recorded && item.key.startsWith('new:order-cakes:')) {
        operationStatus.classList.add('error');
        operationStatus.textContent = 'Add stock for this material before setting its shelf life.';
        return;
    }
    button.disabled = true;
    operationStatus.classList.remove('error');
    operationStatus.textContent = 'Saving shelf life...';
    try {
        const { data: { session }, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;
        if (!isAdminSession(session)) throw new Error('Your admin session has expired. Sign in again.');
        const { error } = await supabase.from('cakes_stock_shelf_lives')
            .upsert({ product_key: item.stockKey, shelf_life_days: days });
        if (error) throw error;
        const refreshed = await load();
        operationStatus.classList.toggle('error', !refreshed);
        operationStatus.textContent = refreshed ? `${item.name} shelf life saved.` : 'Shelf life was saved, but stock could not be refreshed.';
    } catch (error) {
        operationStatus.classList.add('error');
        operationStatus.textContent = `Could not save shelf life: ${error.message}`;
    } finally {
        button.disabled = false;
    }
}

function clearCartStatus() {
    cartStatus.textContent = '';
    cartStatus.classList.remove('error');
}

function updateCartQuantity(key, value, source) {
    cart.set(key, value);
    document.querySelectorAll('input[data-cart-quantity]').forEach(input => {
        if (input !== source && input.dataset.cartQuantity === key) input.value = value;
    });
    clearCartStatus();
}

function adjustCartQuantity(key, amount, input, addButton) {
    let quantity;
    try {
        quantity = adjustMaterialQuantity(cart.get(key), amount);
    } catch (error) {
        input.setCustomValidity(error.message);
        input.reportValidity();
        return;
    }
    input.setCustomValidity('');
    if (quantity === null) {
        cart.delete(key);
        clearCartStatus();
        renderCart();
        addButton?.focus();
    } else {
        updateCartQuantity(key, String(quantity));
    }
}

function renderCart() {
    cartButton.textContent = `🛒 Cart (${cart.size})`;
    results.querySelectorAll('.card[data-cart-key]').forEach(card => {
        const key = card.dataset.cartKey;
        const selected = cart.has(key);
        card.querySelector('.add-cart').hidden = selected;
        card.querySelector('.quantity-controls').hidden = !selected;
        if (selected) card.querySelector('input[data-cart-quantity]').value = cart.get(key);
    });
    cartItems.replaceChildren();
    if (!cart.size) {
        const empty = document.createElement('p');
        empty.className = 'cart-help';
        empty.textContent = 'No materials selected.';
        cartItems.append(empty);
    }
    for (const [key, quantityValue] of cart) {
        const item = items.find(candidate => candidate.key === key);
        const row = document.createElement('div');
        row.className = 'cart-row';
        const name = document.createElement('strong');
        name.textContent = item?.name ?? 'Item no longer available';
        const label = document.createElement('label');
        label.textContent = 'Quantity';
        const input = document.createElement('input');
        input.type = 'number';
        input.min = '0';
        input.max = '999999999.999';
        input.step = '0.001';
        input.value = quantityValue;
        input.dataset.cartQuantity = key;
        input.setAttribute('aria-label', `Cart quantity for ${item?.name ?? key}`);
        input.disabled = busy;
        input.addEventListener('input', () => updateCartQuantity(key, input.value, input));
        label.append(input);
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = 'Remove';
        remove.setAttribute('aria-label', `Remove ${item?.name ?? key} from stock cart`);
        remove.disabled = busy;
        remove.addEventListener('click', () => { cart.delete(key); clearCartStatus(); renderCart(); });
        row.append(name, label, remove);
        cartItems.append(row);
    }
    addStock.disabled = busy || !cart.size || !isAdmin;
    setStock.disabled = busy || !cart.size || !isAdmin;
    sendWhatsApp.disabled = busy || !cart.size;
}

function updateBusyControls() {
    refresh.disabled = busy;
    search.disabled = busy;
    filters.forEach(button => { button.disabled = busy; });
    document.getElementById('closeCart').disabled = busy;
    results.querySelectorAll('button, input').forEach(control => { control.disabled = busy; });
    renderCart();
}

async function saveStock(selections, operation, fromCart) {
    const message = fromCart ? cartStatus : operationStatus;
    if (busy) return;
    message.classList.remove('error');
    let payload;
    try {
        if (!isAdmin) throw new Error('Sign in as an authorized admin to update stock.');
        payload = buildStockPayload(selections, operation);
    } catch (error) {
        message.classList.add('error');
        message.textContent = error.message;
        return;
    }
    busy = true;
    message.textContent = operation === 'add' ? 'Adding stock...' : 'Updating counts...';
    updateBusyControls();
    try {
        const { data: { session }, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;
        if (!isAdminSession(session)) throw new Error('Your admin session has expired. Sign in again.');
        const { error } = await supabase.rpc('save_materials_stock', {
            p_items: payload,
            p_operation: operation
        });
        if (error) throw error;
        if (fromCart) cart.clear();
        const refreshed = await load();
        message.classList.toggle('error', !refreshed);
        message.textContent = refreshed
            ? 'Stock saved successfully.'
            : 'Stock was saved, but the page could not refresh. Refresh before making another change.';
    } catch (error) {
        console.error('Could not update materials stock:', error);
        message.classList.add('error');
        message.textContent = error?.code === 'PGRST202'
            ? 'Stock updates are not configured. Ask an admin to run the updated materials stock SQL.'
            : `Could not update stock: ${error?.message || 'Unknown error'}. Check current stock before retrying; the request may have completed.`;
    } finally {
        busy = false;
        updateBusyControls();
    }
}

function cartSelections() {
    const selections = [];
    for (const [key, quantity] of cart) {
        const item = items.find(candidate => candidate.key === key);
        if (!item) {
            cartStatus.classList.add('error');
            cartStatus.textContent = 'A selected item is no longer available. Remove it before saving.';
            return null;
        }
        selections.push({ item, quantity });
    }
    return selections;
}

function saveCart(operation) {
    const selections = cartSelections();
    if (selections) void saveStock(selections, operation, true);
}

cartButton.addEventListener('click', () => { renderCart(); cartDialog.showModal(); });
document.getElementById('closeCart').addEventListener('click', () => { if (!busy) cartDialog.close(); });
cartDialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
addStock.addEventListener('click', () => saveCart('add'));
setStock.addEventListener('click', () => saveCart('set'));
sendWhatsApp.addEventListener('click', () => {
    const selections = cartSelections();
    if (!selections) return;
    try {
        const url = materialsWhatsAppUrl(selections);
        const opened = window.open(url, '_blank');
        cartStatus.classList.toggle('error', !opened);
        if (opened) {
            opened.opener = null;
            cartStatus.textContent = 'WhatsApp opened with your list. Review it and tap Send.';
        } else {
            cartStatus.textContent = 'WhatsApp was blocked. Allow pop-ups and try again.';
        }
    } catch (error) {
        cartStatus.classList.add('error');
        cartStatus.textContent = error.message;
    }
});
supabase.auth.onAuthStateChange((_event, session) => setAdmin(session));
supabase.auth.getSession().then(({ data, error }) => {
    if (error) throw error;
    setAdmin(data.session);
}).catch(error => {
    console.error('Could not verify stock access:', error);
    adminHint.textContent = 'Could not verify admin access. Refresh and try again.';
});

search.addEventListener('input', () => {
    if (!status.classList.contains('error') && !refresh.disabled) render();
});
filters.forEach(button => button.addEventListener('click', () => {
    filter = button.dataset.filter;
    filters.forEach(option => option.setAttribute('aria-pressed', String(option === button)));
    if (!status.classList.contains('error') && !refresh.disabled) render();
}));
refresh.addEventListener('click', load);
window.setInterval(() => {
    if (loaded && !busy && !cartDialog.open && !results.querySelector('.more-options[open]')
        && !document.activeElement?.matches('input')) void load();
}, 30000);
load();
