import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.118.0';
import { installCatalogAdditions, resolveProductImage } from './catalog-additions.js?v=order-fruit-20261224';
import { getProductRecords, normalizeName } from './catalog-records.mjs';
import { foodStockView } from './materials-stock.mjs?v=shelf-life-20261224';
import { attachStockShelfLives, stockShelfLifeMap } from './stock-expiry.mjs';

const SUPABASE_URL = 'https://flsfsjtyfrpdbhyauxeg.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_B65tKRHEWcEnjZkfb9wvMg_u7YSmsPy';
const TABLE = 'catalog_overrides';
const PROMOTIONS_TABLE = 'catalog_promotions';
const ORDERS_TABLE = 'cakes_orders';
const CAKES_PROMOTION_KEY = 'cakes';
const PROMOTION_TIME_ZONE = 'Asia/Kolkata';
const STORAGE_BUCKET = 'product-images';
const MAX_CATALOG_IMAGE_SIZE = 500 * 1024;
const CATALOG_IMAGE_EXTENSIONS = new Map([
    ['image/jpeg', 'jpg'],
    ['image/png', 'png'],
    ['image/webp', 'webp']
]);
const SHOP_AVAILABILITY_KEY = 'setting:shop-accepting-orders';
const DRY_CAKES_SECTION = '🍰 Dry Cakes';
const DRY_FOOD_ITEMS_SECTION = '🍱 Dry Food Items';
const MATERIALS_SECTION = '🎁 Non-Food Items and Packaging';
const SHOP_WHATSAPP_URL = 'https://wa.me/918420290133';
const CAKES_LOCAL_IMAGE_PRODUCTS = new Set([
    'fantasy coffee pastry',
    'cream roll jumbo',
    'chicken tikki burger',
    'turkish bread kebab',
    'fish cutlet',
    'chicken cutlet',
    'chicken kebab',
    'fry momo'
]);
const ADMIN_EMAILS = new Set([
    'ranojitjyoti@gmail.com',
    'connect@deeplinkdata.com'
]);
const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
let catalogDescriptionsAvailable = true;

async function fetchStockShelfLives() {
    const rows = [];
    const pageSize = 1000;
    for (let from = 0; ; from += pageSize) {
        const { data, error } = await supabase.from('cakes_stock_shelf_lives')
            .select('product_key, shelf_life_days').order('product_key')
            .range(from, from + pageSize - 1);
        if (error) {
            if (['PGRST205', '42P01'].includes(error.code)) {
                throw new Error('Stock shelf life is not configured. Apply the stock shelf-life SQL in Supabase.');
            }
            throw error;
        }
        if (!Array.isArray(data)) throw new Error('Invalid shelf-life response.');
        rows.push(...data);
        if (data.length < pageSize) return stockShelfLifeMap(rows);
    }
}

const PAGES = [
    { id: 'cakes', file: 'cakes.html', label: 'Cakes page' },
    { id: 'order-cakes', file: 'order-cakes.html', label: 'Order cakes page' }
];

// ─── Helpers ──────────────────────────────────────────────────────────────────

function sectionCatalogKey(pageId, sectionName) {
    return `section:${pageId}:${encodeURIComponent(normalizeName(sectionName))}`;
}

function getSectionOverride(catalog, pageId, sectionName) {
    const override = catalog[sectionCatalogKey(pageId, sectionName)];
    if (override || sectionName !== DRY_FOOD_ITEMS_SECTION) return override;
    return catalog[sectionCatalogKey(pageId, DRY_CAKES_SECTION)];
}

function setProductImageSource(image, pageId, name, preferredSource) {
    const fallbackSource = resolveProductImage(name);
    const normalizedName = normalizeName(name);
    const useCakesFolderImage = pageId === 'cakes'
        && (CAKES_LOCAL_IMAGE_PRODUCTS.has(normalizedName)
            || normalizedName.startsWith('strawberry bento')
            || normalizedName.startsWith('strawberry cake')
            || normalizedName.startsWith('donut strawberry cake'));
    const isUploadedCatalogImage = typeof preferredSource === 'string'
        && preferredSource.startsWith(`${SUPABASE_URL}/storage/v1/object/public/${STORAGE_BUCKET}/`);
    const source = (useCakesFolderImage && !isUploadedCatalogImage)
        || !preferredSource
        || /product-placeholder/i.test(preferredSource)
        ? fallbackSource
        : preferredSource;
    const fallbackUrl = new URL(fallbackSource, document.baseURI).href;

    image.onerror = () => {
        image.onerror = null;
        if (image.src !== fallbackUrl) image.src = fallbackSource;
    };
    image.src = source;
}

function normalizeProductCategory(category) {
    const normalized = normalizeName(category);
    if ([DRY_CAKES_SECTION, DRY_FOOD_ITEMS_SECTION, 'Dry Cakes', 'Dry Food Items']
        .some(name => normalizeName(name) === normalized)) {
        return DRY_FOOD_ITEMS_SECTION;
    }
    return category;
}

function formatPrice(price) {
    return `₹ ${Number(price).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

async function uploadCatalogImage(file, productName) {
    if (!CATALOG_IMAGE_EXTENSIONS.has(file.type)) {
        throw new Error('Choose a JPEG, PNG, or WebP image.');
    }
    if (file.size > MAX_CATALOG_IMAGE_SIZE) {
        throw new Error('Product photos must be 500 KB or smaller.');
    }

    const extension = CATALOG_IMAGE_EXTENSIONS.get(file.type);
    const productSlug = normalizeName(productName)
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'product';
    const path = `${Date.now()}-${productSlug}.${extension}`;
    const { error } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(path, file, { upsert: true });
    if (error) throw error;

    const { data } = supabase.storage.from(STORAGE_BUCKET).getPublicUrl(path);
    if (!data?.publicUrl) throw new Error('Could not get the uploaded product photo URL.');
    return data.publicUrl;
}

function getErrorMessage(error, fallback) {
    if (error instanceof Error) return error.message;
    if (error && typeof error.message === 'string') return error.message;
    return fallback;
}

function formatCountdown(milliseconds) {
    const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return `${days}d ${String(hours).padStart(2, '0')}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`;
}

function isCakesPromotionActive(promotion, now = Date.now()) {
    if (!promotion?.enabled || promotion.discount_type !== 'percentage') return false;
    const startsAt = Date.parse(promotion.starts_at);
    const endsAt = Date.parse(promotion.ends_at);
    return Number.isFinite(startsAt)
        && Number.isFinite(endsAt)
        && startsAt <= now
        && now < endsAt;
}

let cakesPromotionCountdownTimer = null;

async function fetchCakesPromotion() {
    const { data, error } = await supabase
        .from(PROMOTIONS_TABLE)
        .select('promotion_key, discount_type, discount_value, starts_at, ends_at, enabled')
        .eq('promotion_key', CAKES_PROMOTION_KEY)
        .maybeSingle();
    if (error) throw error;
    if (!data) return null;

    const discountValue = Number(data.discount_value);
    if (data.discount_type !== 'percentage'
        || !Number.isFinite(discountValue)
        || discountValue <= 0
        || discountValue > 100
        || !Number.isFinite(Date.parse(data.starts_at))
        || !Number.isFinite(Date.parse(data.ends_at))
        || Date.parse(data.ends_at) <= Date.parse(data.starts_at)) {
        throw new Error('The saved Cakes page discount settings are invalid.');
    }

    return { ...data, discount_value: discountValue };
}

function ensureCakesPromotionStyles() {
    let style = document.getElementById('cakes-promotion-styles');
    if (!style) {
        style = document.createElement('style');
        style.id = 'cakes-promotion-styles';
        document.head.append(style);
    }
    style.textContent = `
        #cakes-promotion-error {
            margin: 14px auto; padding: 12px 16px; max-width: 1120px;
            border-radius: 10px; background: #fff3cd; color: #654d0a;
            font-weight: 600; text-align: center;
        }
        .cakes-discount-banner {
            position: sticky; top: calc(env(safe-area-inset-top, 0px) + 12px);
            z-index: 1000; display: flex; align-items: center; justify-content: space-between;
            gap: 18px; width: min(760px, calc(100% - 28px)); margin: 12px auto;
            padding: 12px 18px; border: 1px solid rgba(255, 255, 255, 0.2);
            border-radius: 16px; background: linear-gradient(115deg, #153f2c, #267347);
            color: #fff; box-shadow: 0 12px 30px rgba(20, 61, 40, 0.25);
            text-align: left; animation: cakesDiscountArrive 0.45s ease-out both;
        }
        .cakes-discount-offer { display: flex; align-items: center; gap: 12px; min-width: 0; }
        .cakes-discount-badge {
            flex: 0 0 auto; padding: 7px 10px; border-radius: 10px;
            background: #ffe4a3; color: #3c2b08; font-size: 0.88rem;
            font-weight: 800; letter-spacing: 0.03em;
        }
        .cakes-discount-copy { display: grid; gap: 2px; }
        .cakes-discount-kicker {
            color: #d3ead9; font-size: 0.66rem; font-weight: 700;
            letter-spacing: 0.12em; text-transform: uppercase;
        }
        .cakes-discount-description { font-size: 0.91rem; font-weight: 600; line-height: 1.35; }
        .cakes-discount-countdown {
            display: grid; gap: 2px; flex: 0 0 auto; padding-left: 18px;
            border-left: 1px solid rgba(255, 255, 255, 0.25); color: #e4f2e8;
            font-size: 0.72rem; line-height: 1.35;
        }
        .cakes-discount-countdown-value {
            color: #fff; font-size: 0.9rem; font-weight: 700;
            font-variant-numeric: tabular-nums;
        }
        .cakes-discount-countdown-value.tick { animation: cakesCountdownTick 0.35s ease-out; }
        @keyframes cakesDiscountArrive {
            from { opacity: 0; transform: translateY(-8px); }
            to { opacity: 1; transform: translateY(0); }
        }
        @keyframes cakesCountdownTick {
            0% { opacity: 0.55; transform: translateY(2px); }
            100% { opacity: 1; transform: translateY(0); }
        }
        @media (max-width: 520px) {
            .cakes-discount-banner { gap: 10px; width: calc(100% - 20px); padding: 10px 12px; }
            .cakes-discount-offer { gap: 8px; }
            .cakes-discount-badge { padding: 7px 8px; font-size: 0.78rem; }
            .cakes-discount-kicker { font-size: 0.58rem; }
            .cakes-discount-description { font-size: 0.78rem; }
            .cakes-discount-countdown { padding-left: 10px; font-size: 0.64rem; }
            .cakes-discount-countdown-value { font-size: 0.74rem; }
        }
        @media (max-width: 360px) {
            .cakes-discount-banner { align-items: flex-start; flex-direction: column; }
            .cakes-discount-countdown { padding: 0; border: 0; }
        }
        @media (prefers-reduced-motion: reduce) {
            .cakes-discount-banner, .cakes-discount-countdown-value.tick { animation: none; }
        }
        .cake-price-original {
            display: block; margin-top: 8px; color: #718777;
            font-size: 0.78rem; text-decoration: line-through;
        }
        .cake-price.cakes-discounted-price { margin-top: 2px; color: #b42318; }
    `;
}

function clearCakesPromotionDisplay() {
    if (cakesPromotionCountdownTimer !== null) {
        clearInterval(cakesPromotionCountdownTimer);
        cakesPromotionCountdownTimer = null;
    }
    document.querySelectorAll('.cakes-discount-banner').forEach(banner => banner.remove());
    document.querySelectorAll('.cake-price.cakes-discounted-price').forEach(priceElement => {
        priceElement.textContent = priceElement.dataset.regularPriceText ?? '';
        delete priceElement.dataset.regularPriceText;
        priceElement.previousElementSibling?.remove();
        priceElement.classList.remove('cakes-discounted-price');
    });
}

function showCakesPromotionError(error) {
    console.error('Could not verify the Cakes page discount:', error);
    if (document.getElementById('cakes-promotion-error')) return;
    ensureCakesPromotionStyles();
    const banner = document.createElement('aside');
    banner.id = 'cakes-promotion-error';
    banner.setAttribute('role', 'alert');
    banner.textContent = 'We could not verify the current Cakes page discount. Displayed prices may not include an active offer.';
    const firstSection = document.querySelector('.gallery-section');
    (firstSection?.parentElement ?? document.body).insertBefore(banner, firstSection ?? null);
}

function applyCakesPromotion(promotion) {
    clearCakesPromotionDisplay();
    if (!isCakesPromotionActive(promotion)) return;
    ensureCakesPromotionStyles();

    const endsAt = Date.parse(promotion.ends_at);
    const banner = document.createElement('aside');
    banner.className = 'cakes-discount-banner';
    banner.setAttribute('role', 'region');
    banner.setAttribute('aria-label', 'Cakes page discount');
    const offer = document.createElement('div');
    offer.className = 'cakes-discount-offer';
    const badge = document.createElement('span');
    badge.className = 'cakes-discount-badge';
    badge.textContent = `${promotion.discount_value}% OFF`;
    const copy = document.createElement('span');
    copy.className = 'cakes-discount-copy';
    const kicker = document.createElement('span');
    kicker.className = 'cakes-discount-kicker';
    kicker.textContent = 'Limited-time offer';
    const description = document.createElement('span');
    description.className = 'cakes-discount-description';
    description.textContent = 'Discount on all items';
    copy.append(kicker, description);
    offer.append(badge, copy);
    const countdown = document.createElement('span');
    countdown.className = 'cakes-discount-countdown';
    countdown.setAttribute('aria-live', 'off');
    const countdownLabel = document.createElement('span');
    countdownLabel.textContent = 'Discount ends in';
    const countdownValue = document.createElement('strong');
    countdownValue.className = 'cakes-discount-countdown-value';
    countdown.append(countdownLabel, countdownValue);
    banner.append(offer, countdown);
    const firstSection = document.querySelector('.gallery-section');
    (firstSection?.parentElement ?? document.body).insertBefore(banner, firstSection ?? null);

    document.querySelectorAll('.cake-card').forEach(card => {
        const priceElement = card.querySelector('.cake-price');
        if (!priceElement || card.dataset.priceOnRequest === 'true') return;
        const regularPrice = Number(priceElement.textContent.replace(/[^\d.]/g, ''));
        if (!Number.isFinite(regularPrice) || regularPrice < 0) return;

        const originalPrice = document.createElement('del');
        originalPrice.className = 'cake-price-original';
        originalPrice.textContent = `Regular: ${formatPrice(regularPrice)}`;
        priceElement.before(originalPrice);
        priceElement.dataset.regularPriceText = priceElement.textContent;
        const discountedPrice = Math.round((regularPrice * (1 - promotion.discount_value / 100) + Number.EPSILON) * 100) / 100;
        priceElement.textContent = `Now: ${formatPrice(discountedPrice)}`;
        priceElement.classList.add('cakes-discounted-price');
    });

    const updateCountdown = () => {
        const remaining = endsAt - Date.now();
        if (remaining <= 0) {
            clearCakesPromotionDisplay();
            document.dispatchEvent(new Event('catalog:products-updated'));
            return;
        }
        countdownValue.textContent = formatCountdown(remaining);
        countdownValue.classList.remove('tick');
        // Restart the tick animation for each timer update.
        void countdownValue.offsetWidth;
        countdownValue.classList.add('tick');
    };
    cakesPromotionCountdownTimer = setInterval(updateCountdown, 1000);
    updateCountdown();
}

function sameCakesPromotion(left, right) {
    return left?.enabled === right?.enabled
        && left?.discount_type === right?.discount_type
        && left?.discount_value === right?.discount_value
        && left?.starts_at === right?.starts_at
        && left?.ends_at === right?.ends_at;
}

function monitorCakesPromotion(initialPromotion) {
    let currentPromotion = initialPromotion;
    let refreshing = false;
    setInterval(async () => {
        if (refreshing) return;
        refreshing = true;
        try {
            const latestPromotion = await fetchCakesPromotion();
            if (!sameCakesPromotion(currentPromotion, latestPromotion)) {
                currentPromotion = latestPromotion;
                applyCakesPromotion(currentPromotion);
                document.dispatchEvent(new Event('catalog:products-updated'));
            }
            document.getElementById('cakes-promotion-error')?.remove();
        } catch (error) {
            showCakesPromotionError(error);
        } finally {
            refreshing = false;
        }
    }, 30000);
}

function findOrCreateProductSection(title) {
    const existing = [...document.querySelectorAll('.gallery-section')].find(section =>
        section.querySelector('.group-header h2')?.textContent.trim() === title
    );
    if (existing) return existing.querySelector('.gallery-grid');

    const section = document.createElement('section');
    section.className = 'gallery-section';
    section.style.cssText = 'padding-top:0; background:#e8f5ee;';
    section.innerHTML = `
        <div class="container" style="padding-top:clamp(36px,6vw,70px);">
            <div class="group-header" onclick="toggleGroup(this)">
                <h2></h2>
                <span class="group-toggle">▼</span>
            </div>
            <div class="group-body"><div class="gallery-grid"></div></div>
        </div>`;
    section.querySelector('.group-header h2').textContent = title;
    (document.querySelector('.location-section') ?? document.getElementById('coOverlay'))?.before(section);
    return section.querySelector('.gallery-grid');
}

function createCustomerProductCard(product, pageId) {
    const card = document.createElement('div');
    card.className = 'cake-card';
    card.dataset.priceOnRequest = 'false';

    const image = document.createElement('img');
    setProductImageSource(image, pageId, product.name, product.imageUrl);
    image.alt = product.name;
    image.loading = 'lazy';

    const info = document.createElement('div');
    info.className = 'cake-info';
    const name = document.createElement('h3');
    name.textContent = product.name;
    const price = document.createElement('p');
    price.className = 'cake-price';
    price.textContent = formatPrice(product.price);
    info.append(name);
    if (product.description) {
        const description = document.createElement('p');
        description.textContent = product.description;
        info.append(description);
    }
    info.append(price);

    const cart = document.createElement('div');
    cart.className = 'cake-cart';
    cart.innerHTML = '<button class="btn-add-cart">Add to Cart</button><div class="qty-controls"><button class="qty-btn qty-minus">&#8722;</button><span class="qty-num">1</span><button class="qty-btn qty-plus">+</button></div>';
    card.append(image, info, cart);
    return card;
}

async function fetchCatalog() {
    const result = await supabase.from(TABLE).select('product_key, name, price, available, image_url, description, category');
    let data = result.data;
    if (result.error) {
        const missingDescriptionColumn = result.error.code === '42703'
            || result.error.code === 'PGRST204'
            || /description.*does not exist/i.test(result.error.message ?? '');
        if (!missingDescriptionColumn) throw result.error;
        const legacyResult = await supabase.from(TABLE).select('product_key, name, price, available, image_url, category');
        if (legacyResult.error) throw legacyResult.error;
        data = legacyResult.data;
        catalogDescriptionsAvailable = false;
        console.warn('Apply the updated catalog SQL to store product descriptions.');
    } else {
        catalogDescriptionsAvailable = true;
    }
    return Object.fromEntries(data.map(p => [p.product_key, {
        name: p.name,
        price: Number(p.price),
        available: p.available,
        imageUrl: p.image_url ?? '',
        description: p.description ?? '',
        category: p.category ?? ''
    }]));
}

async function fetchPublicCakeStockAvailability() {
    const { data, error } = await supabase.rpc('get_public_cakes_available_stock');
    if (error) throw error;
    if (!Array.isArray(data) || data.some(item =>
        !item
        || typeof item.product_key !== 'string'
        || typeof item.name !== 'string'
    )) {
        throw new Error('Current stock availability returned an invalid response.');
    }

    const keys = new Set();
    data.forEach(item => {
        keys.add(item.product_key);
        keys.add(getCakesPageEquivalentStockKey(item.product_key));
    });
    return {
        keys,
        names: new Set(data.map(item => normalizeName(item.name)))
    };
}

function getCakesPageEquivalentStockKey(productKey) {
    if (productKey.startsWith('order-cakes:')) return `cakes:${productKey.slice('order-cakes:'.length)}`;
    if (productKey.startsWith('new:order-cakes:')) return `new:cakes:${productKey.slice('new:order-cakes:'.length)}`;
    return productKey;
}

function hasCurrentCakeStock(availability, name, productKey) {
    if (!availability) return false;
    const normalizedName = typeof name === 'string' ? normalizeName(name) : '';
    const equivalentKey = typeof productKey === 'string'
        ? getCakesPageEquivalentStockKey(productKey)
        : '';
    return availability.names.has(normalizedName)
        || availability.keys.has(productKey)
        || availability.keys.has(equivalentKey);
}

function updateCustomerOrderAvailability(acceptingOrders, message) {
    const root = document.documentElement;
    root.dataset.orderAvailability = acceptingOrders ? 'open' : 'closed';

    let style = document.getElementById('shop-order-availability-styles');
    if (!style) {
        style = document.createElement('style');
        style.id = 'shop-order-availability-styles';
        style.textContent = `
            .shop-closed-banner {
                display:flex; justify-content:center; align-items:center; flex-wrap:wrap;
                gap:6px; padding:14px 18px; background:#b42318; color:#fff;
                font-weight:600; text-align:center;
            }
            .shop-closed-banner[hidden] { display:none !important; }
            .shop-closed-banner a { color:#fff; text-decoration:underline; font-weight:700; }
            html[data-order-availability="closed"] .btn-add-cart,
            html[data-order-availability="closed"] .qty-plus,
            html[data-order-availability="closed"] .di-qty [data-action="plus"],
            html[data-order-availability="closed"] .sr-add,
            html[data-order-availability="closed"] .btn-checkout {
                opacity:.55; cursor:not-allowed;
            }
        `;
        document.head.append(style);
    }

    let banner = document.getElementById('shop-closed-banner');
    if (!banner) {
        banner = document.createElement('aside');
        banner.id = 'shop-closed-banner';
        banner.className = 'shop-closed-banner';
        banner.setAttribute('role', 'status');
        const text = document.createElement('span');
        text.className = 'shop-closed-message';
        const link = document.createElement('a');
        link.href = SHOP_WHATSAPP_URL;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = 'WhatsApp us to order';
        banner.append(text, link);
        const firstSection = document.querySelector('.gallery-section');
        (firstSection?.parentElement ?? document.body).insertBefore(banner, firstSection ?? document.body.firstChild);
    }
    banner.querySelector('.shop-closed-message').textContent =
        message ?? 'Shop is not accepting orders now. If you need to order, ';
    banner.hidden = acceptingOrders;
}

// ─── Customer page ────────────────────────────────────────────────────────────

async function applyCustomerCatalog() {
    const isMaterialsView = location.pathname.toLocaleLowerCase().endsWith('/order-cakes.html')
        && new URLSearchParams(location.search).get('view') === 'materials';
    const pageId = location.pathname.toLocaleLowerCase().endsWith('/order-cakes.html') ? 'order-cakes' : 'cakes';
    if (!isMaterialsView) installCatalogAdditions(document, pageId);
    const controlsShopAvailability = pageId === 'cakes';
    const root = document.documentElement;
    root.dataset.orderAvailability = controlsShopAvailability ? 'checking' : 'open';
    const cakeStockStatus = document.getElementById('cakes-stock-availability-status');
    const setCakeStockStatus = (state, message) => {
        if (!cakeStockStatus) return;
        cakeStockStatus.hidden = !message;
        cakeStockStatus.textContent = message;
        cakeStockStatus.setAttribute('role', state === 'unavailable' ? 'alert' : 'status');
    };
    if (controlsShopAvailability) {
        root.dataset.stockAvailability = 'checking';
        setCakeStockStatus('checking', 'Checking current stock availability…');
    }
    const blockedControls = '.btn-add-cart, .qty-plus, .di-qty [data-action="plus"], .sr-add, .btn-checkout';
    const updateBlockedControls = () => {
        const blocked = root.dataset.orderAvailability !== 'open';
        document.querySelectorAll(blockedControls).forEach(button => {
            if (blocked) {
                if (!button.hasAttribute('data-order-state-disabled')) {
                    button.dataset.orderStateDisabled = String(button.disabled);
                }
                button.disabled = true;
            } else if (button.hasAttribute('data-order-state-disabled')) {
                button.disabled = button.dataset.orderStateDisabled === 'true';
                delete button.dataset.orderStateDisabled;
            }
        });
    };
    document.addEventListener('click', event => {
        if (root.dataset.orderAvailability === 'open' || !(event.target instanceof Element)) return;
        if (!event.target.closest(blockedControls)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
    }, true);
    updateBlockedControls();
    const controlsObserver = new MutationObserver(updateBlockedControls);
    controlsObserver.observe(document.body, { childList: true, subtree: true });

    const promotionResultPromise = controlsShopAvailability
        ? fetchCakesPromotion()
            .then(promotion => ({ promotion }))
            .catch(error => ({ error }))
        : Promise.resolve({ promotion: null });
    const stockAvailabilityPromise = controlsShopAvailability
        ? fetchPublicCakeStockAvailability()
            .then(availability => ({ availability }))
            .catch(error => ({ error }))
        : Promise.resolve({ availability: null });
    let catalog;
    let promotionResult;
    let stockResult;
    try {
        [catalog, promotionResult, stockResult] = await Promise.all([
            fetchCatalog(),
            promotionResultPromise,
            stockAvailabilityPromise
        ]);
    } catch (error) {
        if (isMaterialsView) {
            const status = document.getElementById('materialsCatalogStatus');
            status.setAttribute('role', 'alert');
            status.style.cssText = 'text-align:center;padding:1rem;color:#b42318';
            status.textContent = 'Could not load the materials catalog. Please refresh and try again.';
        }
        if (controlsShopAvailability) {
            root.dataset.stockAvailability = 'unavailable';
            setCakeStockStatus('unavailable', 'We couldn’t verify current stock availability. Please try again shortly.');
            updateCustomerOrderAvailability(false, 'We can’t confirm order availability right now. Please contact us on WhatsApp. ');
        }
        updateBlockedControls();
        throw error;
    }
    const stockAvailability = stockResult.availability;
    const stockAvailabilityError = stockResult.error;
    if (controlsShopAvailability) {
        updateCustomerOrderAvailability(catalog[SHOP_AVAILABILITY_KEY]?.available !== false);
    }
    updateBlockedControls();
    const cards = [...document.querySelectorAll('.cake-card')];
    const records = getProductRecords(document, pageId);

    records.forEach((record, i) => {
        const override = catalog[record.key];
        const card = cards[i];
        if (!card) return;
        if (pageId === 'order-cakes') card.dataset.stockProductKey = record.key;
        card.dataset.catalogProductKey = record.key;
        if (override) {
            card.querySelector('h3').textContent = override.name;
            if (record.priceOnRequest && override.price === 0) {
                card.querySelector('.cake-price').textContent = 'Price on request';
            } else {
                card.dataset.priceOnRequest = 'false';
                card.querySelector('.cake-price').textContent = formatPrice(override.price);
            }
        }
        const displayName = override?.name ?? record.name;
        const catalogAvailable = !override || Boolean(override.available);
        const stockAvailable = !controlsShopAvailability
            || hasCurrentCakeStock(stockAvailability, displayName, record.key);
        card.dataset.catalogAvailable = String(catalogAvailable);
        card.dataset.stockAvailable = String(stockAvailable);
        if (!catalogAvailable || !stockAvailable) {
            card.style.setProperty('display', 'none', 'important');
        } else {
            card.style.removeProperty('display');
        }
        const imageSrc = override?.imageUrl || record.imageUrl;
        let image = card.querySelector('img');
        if (!image) {
            const placeholder = card.querySelector('.product-placeholder');
            image = document.createElement('img');
            image.alt = displayName;
            image.loading = 'lazy';
            if (placeholder) placeholder.replaceWith(image);
            else card.prepend(image);
        }
        image.alt = displayName;
        image.hidden = false;
        setProductImageSource(image, pageId, displayName, imageSrc);
    });

    if (promotionResult.error) showCakesPromotionError(promotionResult.error);

    function applySectionVisibility() {
        for (const section of document.querySelectorAll('.gallery-section')) {
            const title = section.querySelector('.group-header h2')?.textContent.trim();
            if (!title) continue;
            const override = getSectionOverride(catalog, pageId, title);
            const hasAvailableProducts = [...section.querySelectorAll('.cake-card')].some(card =>
                card.dataset.catalogAvailable !== 'false'
                && card.dataset.stockAvailable === 'true'
            );
            if ((!isMaterialsView && override?.available === false) || (controlsShopAvailability && !hasAvailableProducts)) {
                section.style.setProperty('display', 'none', 'important');
            } else {
                section.style.removeProperty('display');
            }
        }
    }

    applySectionVisibility();

    const newEntries = Object.entries(catalog).filter(([k, v]) =>
        k.startsWith(`new:${pageId}:`)
        && v.available !== false
        && (!isMaterialsView || normalizeName(v.category) === normalizeName(MATERIALS_SECTION))
    );
    if (newEntries.length) {
        const productGrids = new Map();
        newEntries.forEach(([key, product]) => {
            const category = normalizeProductCategory(product.category || '✦ New Products');
            if (!productGrids.has(category)) {
                productGrids.set(category, findOrCreateProductSection(category));
            }
            const card = createCustomerProductCard(product, pageId);
            const stockAvailable = !controlsShopAvailability
                || hasCurrentCakeStock(stockAvailability, product.name, key);
            card.dataset.catalogProductKey = key;
            if (pageId === 'order-cakes') {
                card.dataset.stockProductKey = `order-cakes:${encodeURIComponent(normalizeName(product.name))}`;
            }
            card.dataset.catalogAvailable = 'true';
            card.dataset.stockAvailable = String(stockAvailable);
            if (!stockAvailable) card.style.setProperty('display', 'none', 'important');
            productGrids.get(category).appendChild(card);
        });
    }

    function getVisibleCakeNames() {
        return [...document.querySelectorAll('.cake-card')]
            .filter(card =>
                card.dataset.catalogAvailable !== 'false'
                && card.dataset.stockAvailable === 'true'
                && card.style.getPropertyValue('display') !== 'none'
                && card.closest('.gallery-section')?.style.getPropertyValue('display') !== 'none'
            )
            .map(card => normalizeName(card.querySelector('h3')?.textContent ?? ''))
            .filter(Boolean);
    }

    function notifyCakeStockAvailabilityChanged(names) {
        document.dispatchEvent(new CustomEvent('cakes:stock-availability-updated', {
            detail: { availableNames: names }
        }));
        document.dispatchEvent(new Event('catalog:products-updated'));
    }

    if (pageId === 'cakes') {
        if (stockAvailabilityError) {
            console.error('Could not verify Cakes page stock availability:', stockAvailabilityError);
            root.dataset.stockAvailability = 'unavailable';
            setCakeStockStatus('unavailable', 'We couldn’t verify current stock availability. Please try again shortly.');
            notifyCakeStockAvailabilityChanged([]);
        } else {
            applySectionVisibility();
            root.dataset.stockAvailability = 'available';
            const availableNames = getVisibleCakeNames();
            setCakeStockStatus(
                'available',
                availableNames.length ? '' : 'No items are currently in stock.'
            );
            notifyCakeStockAvailabilityChanged(availableNames);
        }

        let refreshingStockAvailability = false;
        const refreshCakeStockAvailability = async () => {
            if (refreshingStockAvailability) return;
            refreshingStockAvailability = true;
            try {
                const latestAvailability = await fetchPublicCakeStockAvailability();
                document.querySelectorAll('.cake-card').forEach(card => {
                    const stockAvailable = hasCurrentCakeStock(
                        latestAvailability,
                        card.querySelector('h3')?.textContent.trim(),
                        card.dataset.catalogProductKey
                    );
                    card.dataset.stockAvailable = String(stockAvailable);
                    if (!stockAvailable || card.dataset.catalogAvailable === 'false') {
                        card.style.setProperty('display', 'none', 'important');
                    } else {
                        card.style.removeProperty('display');
                    }
                });
                applySectionVisibility();
                root.dataset.stockAvailability = 'available';
                const latestAvailableNames = getVisibleCakeNames();
                setCakeStockStatus(
                    'available',
                    latestAvailableNames.length ? '' : 'No items are currently in stock.'
                );
                notifyCakeStockAvailabilityChanged(latestAvailableNames);
            } catch (error) {
                console.error('Could not refresh Cakes page stock availability:', error);
                root.dataset.stockAvailability = 'unavailable';
                setCakeStockStatus('unavailable', 'We couldn’t verify current stock availability. Please try again shortly.');
                notifyCakeStockAvailabilityChanged([]);
            } finally {
                refreshingStockAvailability = false;
            }
        };
        window.setInterval(() => {
            if (document.visibilityState === 'visible') refreshCakeStockAvailability();
        }, 30000);
        window.addEventListener('focus', refreshCakeStockAvailability);

        applyCakesPromotion(promotionResult.promotion);
        monitorCakesPromotion(promotionResult.promotion);
        updateBlockedControls();
        applySectionVisibility();
    } else if (newEntries.length || isMaterialsView) {
        if (isMaterialsView) {
            document.documentElement.dataset.materialsCatalogReady = 'true';
            document.getElementById('materialsCatalogStatus').remove();
        }
        document.dispatchEvent(new Event('catalog:products-updated'));
        updateBlockedControls();
        applySectionVisibility();
    }
}

// ─── Admin panel ──────────────────────────────────────────────────────────────

function createField(labelText, input) {
    const label = document.createElement('label');
    label.className = 'field';
    const span = document.createElement('span');
    span.textContent = labelText;
    label.append(span, input);
    return label;
}

function createProductRow(record, override, draft, canEdit, onDraftChange, onSave, onDelete, onPhotoError) {
    const row = document.createElement('article');
    row.className = 'product-row';
    row.dataset.key = record.key;
    const displayName = override?.name ?? record.name;
    const description = override?.description || record.description || 'No description available.';
    const available = draft?.available ?? override?.available ?? true;
    const imageUrl = override?.imageUrl || record.imageUrl;

    const previewImage = document.createElement('img');
    previewImage.className = 'product-preview-image';
    previewImage.alt = displayName;
    previewImage.loading = 'lazy';
    previewImage.src = imageUrl && !/product-placeholder/i.test(imageUrl)
        ? imageUrl
        : resolveProductImage(displayName);

    const previewInfo = document.createElement('div');
    previewInfo.className = 'product-preview-info';
    const productTitle = document.createElement('h3');
    productTitle.textContent = displayName;
    const descriptionText = document.createElement('p');
    descriptionText.className = 'product-preview-description';
    descriptionText.textContent = description;
    const priceText = document.createElement('p');
    priceText.className = 'product-preview-price';
    priceText.textContent = record.priceOnRequest ? 'Price on request' : formatPrice(override?.price ?? record.price);
    previewInfo.append(productTitle, descriptionText, priceText);
    if (!available) {
        const hiddenBadge = document.createElement('span');
        hiddenBadge.className = 'product-hidden-badge';
        hiddenBadge.textContent = 'Hidden from customer page';
        previewInfo.append(hiddenBadge);
    }

    const editDetails = document.createElement('details');
    editDetails.className = 'product-edit';
    const editSummary = document.createElement('summary');
    editSummary.textContent = 'Edit';
    const editPanel = document.createElement('div');
    editPanel.className = 'product-edit-panel';

    const heading = document.createElement('div');
    heading.className = 'product-heading';
    let selectedImageFile = draft?.imageFile ?? null;
    const image = document.createElement('img');
    image.className = 'product-image';
    image.alt = '';
    image.loading = 'lazy';
    image.src = imageUrl && !/product-placeholder/i.test(imageUrl)
        ? imageUrl
        : resolveProductImage(displayName);
    image.alt = displayName;
    const editProductTitle = document.createElement('div');
    const originalName = document.createElement('strong');
    originalName.textContent = displayName;
    editProductTitle.append(originalName);
    const photoInput = document.createElement('input');
    photoInput.type = 'file';
    photoInput.accept = 'image/jpeg,image/png,image/webp';
    photoInput.hidden = true;
    photoInput.disabled = !canEdit;
    const photoButton = document.createElement('button');
    photoButton.className = 'product-photo-btn';
    photoButton.type = 'button';
    photoButton.textContent = selectedImageFile
        ? 'Photo selected'
        : imageUrl && !/product-placeholder/i.test(imageUrl)
            ? 'Change photo'
            : 'Add photo';
    photoButton.setAttribute('aria-label', `Add or change photo for ${record.name}`);
    photoButton.disabled = !canEdit;
    photoButton.addEventListener('click', () => photoInput.click());
    photoInput.addEventListener('change', () => {
        const file = photoInput.files?.[0] ?? null;
        if (file && file.size > MAX_CATALOG_IMAGE_SIZE) {
            photoInput.value = '';
            onPhotoError('Product photos must be 500 KB or smaller.');
            return;
        }
        selectedImageFile = file;
        updateDraft();
    });
    const photoControl = document.createElement('div');
    photoControl.className = 'product-photo-control';
    photoControl.append(photoButton, photoInput);
    heading.append(image, editProductTitle, photoControl);

    const nameInput = document.createElement('input');
    nameInput.className = 'product-name';
    nameInput.type = 'text';
    nameInput.required = true;
    nameInput.maxLength = 120;
    nameInput.value = draft?.name ?? displayName;
    nameInput.disabled = !canEdit;

    const priceInput = document.createElement('input');
    priceInput.className = 'product-price';
    priceInput.type = 'number';
    priceInput.min = '0';
    priceInput.step = '0.01';
    priceInput.required = true;
    priceInput.value = String(draft?.price ?? override?.price ?? record.price);
    if (record.priceOnRequest) priceInput.placeholder = '0 = price on request';
    priceInput.disabled = !canEdit;

    const descriptionInput = document.createElement('textarea');
    descriptionInput.maxLength = 500;
    descriptionInput.value = draft?.description ?? (override?.description || record.description || '');
    descriptionInput.disabled = !canEdit || !catalogDescriptionsAvailable;
    if (!catalogDescriptionsAvailable) {
        descriptionInput.title = 'Apply the updated catalog SQL before editing descriptions.';
    }

    const availabilityBtn = document.createElement('button');
    availabilityBtn.className = 'product-availability toggle-btn';
    availabilityBtn.type = 'button';
    availabilityBtn.dataset.state = available ? 'on' : 'off';
    availabilityBtn.textContent = available ? '✔ Visible' : '✖ Hidden';
    availabilityBtn.disabled = !canEdit;

    const saveBtn = document.createElement('button');
    saveBtn.className = 'save-product-btn';
    saveBtn.type = 'button';
    saveBtn.textContent = 'Save';
    saveBtn.disabled = !canEdit || !draft;
    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'delete-product-btn';
    deleteBtn.type = 'button';
    deleteBtn.textContent = 'Delete';
    deleteBtn.disabled = !canEdit;

    function updateDraft() {
        const name = nameInput.value.trim();
        const price = Number(priceInput.value);
        const description = descriptionInput.value.trim();
        const nextAvailable = availabilityBtn.dataset.state === 'on';
        const originalName = override?.name ?? record.name;
        const originalPrice = override?.price ?? record.price;
        const originalDescription = override?.description || record.description || '';
        const originalAvailable = override?.available ?? true;
        const imageFile = selectedImageFile;
        const changed = name !== originalName
            || price !== originalPrice
            || description !== originalDescription
            || nextAvailable !== originalAvailable
            || Boolean(imageFile);
        const nextDraft = changed ? { name, price, description, available: nextAvailable, imageFile } : null;
        onDraftChange(record.key, nextDraft);
        saveBtn.disabled = !canEdit || !changed || !nameInput.validity.valid || !priceInput.validity.valid;
        photoButton.textContent = imageFile
            ? 'Photo selected'
            : imageUrl && !/product-placeholder/i.test(imageUrl)
                ? 'Change photo'
                : 'Add photo';
    }

    nameInput.addEventListener('input', updateDraft);
    priceInput.addEventListener('input', updateDraft);
    descriptionInput.addEventListener('input', updateDraft);
    saveBtn.addEventListener('click', () => onSave(record, {
        name: nameInput.value.trim(),
        price: Number(priceInput.value),
        description: descriptionInput.value.trim(),
        available: availabilityBtn.dataset.state === 'on',
        imageFile: selectedImageFile
    }, saveBtn));
    availabilityBtn.addEventListener('click', () => {
        const on = availabilityBtn.dataset.state !== 'on';
        availabilityBtn.dataset.state = on ? 'on' : 'off';
        availabilityBtn.textContent = on ? '✔ Visible' : '✖ Hidden';
        updateDraft();
    });
    deleteBtn.addEventListener('click', () => onDelete(record, deleteBtn));

    const editFields = document.createElement('div');
    editFields.className = 'product-edit-fields';
    const descriptionField = createField('Description', descriptionInput);
    descriptionField.classList.add('product-description-field');
    editFields.append(
        createField('Product name', nameInput),
        createField('Price (₹)', priceInput),
        descriptionField
    );
    const editActions = document.createElement('div');
    editActions.className = 'product-edit-actions';
    editActions.append(availabilityBtn, saveBtn, deleteBtn);
    editPanel.append(heading, editFields, editActions);
    editDetails.append(editSummary, editPanel);
    row.append(previewImage, previewInfo, editDetails);
    return row;
}

function createSectionControl(pageId, sectionName, catalog, draftAvailable, canEdit, onDraftChange, onSave) {
    const row = document.createElement('article');
    row.className = 'section-control';

    const title = document.createElement('strong');
    title.textContent = sectionName;

    const key = sectionCatalogKey(pageId, sectionName);
    const savedAvailable = getSectionOverride(catalog, pageId, sectionName)?.available ?? true;
    const available = draftAvailable ?? savedAvailable;
    const stateButton = document.createElement('button');
    stateButton.className = 'toggle-btn section-visibility-btn';
    stateButton.type = 'button';
    stateButton.dataset.state = available ? 'on' : 'off';
    stateButton.textContent = available ? '✔ Visible' : '✖ Hidden';
    stateButton.disabled = !canEdit;
    stateButton.addEventListener('click', () => {
        const nextAvailable = stateButton.dataset.state !== 'on';
        stateButton.dataset.state = nextAvailable ? 'on' : 'off';
        stateButton.textContent = nextAvailable ? '✔ Visible' : '✖ Hidden';
        onDraftChange(key, nextAvailable === savedAvailable ? null : nextAvailable);
        saveButton.disabled = !canEdit || nextAvailable === savedAvailable;
    });

    const saveButton = document.createElement('button');
    saveButton.className = 'save-product-btn section-save-btn';
    saveButton.type = 'button';
    saveButton.textContent = 'Save';
    saveButton.disabled = !canEdit || draftAvailable === undefined;
    saveButton.addEventListener('click', () =>
        onSave(pageId, sectionName, stateButton.dataset.state === 'on', saveButton)
    );

    row.append(title, stateButton, saveButton);
    return row;
}

async function startAdmin() {
    const pageSelect = document.getElementById('catalog-page');
    const searchInput = document.getElementById('product-search');
    const clearSearchButton = document.getElementById('clear-product-search');
    const categorySuggestions = document.getElementById('category-suggestions');
    const addCategoryForm = document.getElementById('add-category-form');
    const newCategoryNameInput = document.getElementById('new-category-name');
    const newCategoryPageSelect = document.getElementById('new-category-page');
    const addCategorySubmitButton = document.getElementById('add-category-submit');
    const productList = document.getElementById('product-list');
    const sectionList = document.getElementById('section-list');
    const toggleHiddenProducts = document.getElementById('toggle-hidden-products');
    const status = document.getElementById('catalog-status');
    const appSettingsRequested = new URLSearchParams(window.location.search).get('settings') === '1';
    const appSettingsTitle = document.getElementById('shop-availability-title');
    const shopManagementPanel = document.getElementById('shop-management');
    const shopAvailabilityPanel = document.querySelector('.shop-availability');
    const cakesOrdersSettingsPanel = document.getElementById('cakes-orders-settings');
    const discountSettingsPanel = document.querySelector('.cakes-discount-section');
    let appSettingsOpened = false;
    if (appSettingsRequested) {
        document.getElementById('catalog-manager-title').textContent = 'Darun Delights App Settings';
        document.getElementById('catalog-manager-description').textContent = 'Sign in with the authorized admin account to manage app settings.';
        document.title = 'App Settings | Darun Delights';
    }
    const count = document.getElementById('product-count');
    const shopOrderState = document.getElementById('shop-order-state');
    const shopOrderToggle = document.getElementById('shop-order-toggle');
    const discountPercentInput = document.getElementById('cakes-discount-percent');
    const discountDurationInput = document.getElementById('cakes-discount-duration');
    const discountUnitInput = document.getElementById('cakes-discount-unit');
    const startDiscountButton = document.getElementById('start-cakes-discount');
    const stopDiscountButton = document.getElementById('stop-cakes-discount');
    const discountStatus = document.getElementById('cakes-discount-status');
    const ordersToggle = document.getElementById('cakes-orders-toggle');
    const ordersUnread = document.getElementById('cakes-orders-unread');
    const ordersPanel = document.getElementById('cakes-orders-panel');
    const ordersStatus = document.getElementById('cakes-orders-status');
    const ordersList = document.getElementById('cakes-orders-list');
    const pushToggle = document.getElementById('cakes-push-toggle');
    const pushStatus = document.getElementById('cakes-push-status');
    const resetAll = document.getElementById('reset-all');
    const toggleNonfood = document.getElementById('toggle-nonfood');
    const loginForm = document.getElementById('admin-login');
    const emailInput = document.getElementById('admin-email');
    const passwordInput = document.getElementById('admin-password');
    const logoutButton = document.getElementById('admin-logout');
    const adminPanel = document.getElementById('admin-panel');
    const pageRecords = {};
    const pageSections = {};
    const drafts = new Map();
    const sectionDrafts = new Map();
    let catalog = {};
    let cakesPromotion = null;
    let canEdit = false;
    let showHiddenProducts = false;
    let pagesLoaded = false;
    let promotionLoaded = false;
    let promotionLoadStarted = false;
    let promotionSaving = false;
    let ordersChannel = null;
    let ordersLoadPromise = null;
    let ordersRefreshQueued = false;
    let markOrdersReadQueued = false;
    let pushRegistration = null;
    let pushSubscription = null;
    let pushPublicKey = null;

    function setOrdersError(message) {
        ordersStatus.textContent = message;
        ordersStatus.classList.add('error');
    }

    function formatOrderTime(value) {
        return new Intl.DateTimeFormat('en-IN', {
            dateStyle: 'medium',
            timeStyle: 'short',
            timeZone: 'Asia/Kolkata'
        }).format(new Date(value));
    }

    function renderOrders(orders) {
        if (!orders.length) {
            const emptyMessage = document.createElement('p');
            emptyMessage.className = 'cakes-orders-state';
            emptyMessage.textContent = 'No orders have been recorded yet.';
            ordersList.replaceChildren(emptyMessage);
            return;
        }

        const cards = orders.map(order => {
            const card = document.createElement('article');
            card.className = 'cakes-order-card';

            const heading = document.createElement('div');
            heading.className = 'cakes-order-heading';
            const orderId = document.createElement('strong');
            orderId.textContent = `Order ${String(order.id).slice(0, 8)}`;
            const time = document.createElement('time');
            time.dateTime = order.created_at;
            time.textContent = formatOrderTime(order.created_at);
            heading.append(orderId, time);

            const itemsList = document.createElement('ul');
            itemsList.className = 'cakes-order-items';
            for (const item of order.items) {
                const row = document.createElement('li');
                const unit = item.unit ? ` (${item.unit})` : '';
                const linePrice = item.unit_price === null
                    ? 'Price on request'
                    : formatPrice(Number(item.unit_price) * Number(item.quantity));
                row.textContent = `${item.quantity} × ${item.name}${unit} — ${linePrice}`;
                itemsList.append(row);
            }

            const total = document.createElement('p');
            total.className = 'cakes-order-total';
            total.textContent = `${order.has_unpriced_items ? 'Known total (items on request excluded)' : 'Total'}: ${formatPrice(order.total)}`;

            const pending = document.createElement('p');
            pending.className = 'cakes-order-pending';
            pending.textContent = 'Pending — WhatsApp message not confirmed';

            card.append(heading, itemsList, total, pending);
            return card;
        });
        ordersList.replaceChildren(...cards);
    }

    function loadOrders(markVisibleAsRead = false) {
        if (!canEdit) return Promise.resolve();
        if (ordersLoadPromise) {
            ordersRefreshQueued = true;
            markOrdersReadQueued ||= markVisibleAsRead;
            return ordersLoadPromise;
        }
        const shouldMarkVisibleAsRead = markVisibleAsRead || markOrdersReadQueued;
        ordersRefreshQueued = false;
        markOrdersReadQueued = false;

        ordersLoadPromise = (async () => {
            ordersStatus.classList.remove('error');
            ordersStatus.textContent = 'Loading orders…';
            const { data, error } = await supabase
                .from(ORDERS_TABLE)
                .select('id, items, subtotal, delivery_charge, total, has_unpriced_items, created_at, read_at')
                .order('created_at', { ascending: false })
                .limit(100);
            if (error) throw error;

            let orders = data ?? [];
            if (shouldMarkVisibleAsRead) {
                const unreadIds = orders.filter(order => !order.read_at).map(order => order.id);
                if (unreadIds.length) {
                    const readAt = new Date().toISOString();
                    const { error: updateError } = await supabase
                        .from(ORDERS_TABLE)
                        .update({ read_at: readAt })
                        .in('id', unreadIds)
                        .is('read_at', null);
                    if (updateError) throw updateError;
                    orders = orders.map(order => unreadIds.includes(order.id) ? { ...order, read_at: readAt } : order);
                }
            }

            renderOrders(orders);
            ordersStatus.textContent = orders.length
                ? `Showing the latest ${orders.length} order${orders.length === 1 ? '' : 's'}.`
                : 'No orders have been recorded yet.';
            const { count: unreadCount, error: countError } = await supabase
                .from(ORDERS_TABLE)
                .select('id', { count: 'exact', head: true })
                .is('read_at', null);
            if (countError) throw countError;
            ordersUnread.textContent = unreadCount > 99 ? '99+' : String(unreadCount ?? 0);
            ordersUnread.hidden = !unreadCount;
        })().catch(error => {
            setOrdersError(`Could not load Cakes orders: ${getErrorMessage(error, 'Unknown error')}`);
            throw error;
        }).finally(() => {
            ordersLoadPromise = null;
            if (ordersRefreshQueued) {
                const markVisibleAsReadAgain = markOrdersReadQueued;
                ordersRefreshQueued = false;
                markOrdersReadQueued = false;
                loadOrders(markVisibleAsReadAgain).catch(error => console.error('Could not refresh Cakes orders:', error));
            }
        });

        return ordersLoadPromise;
    }

    function registerOrdersServiceWorker() {
        const serviceWorkerUrl = new URL('./cakes-management-sw.js', document.baseURI);
        const scope = new URL('./', document.baseURI).pathname;
        return navigator.serviceWorker.register(serviceWorkerUrl.href, { scope });
    }

    async function updatePushStatus() {
        if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
            pushToggle.disabled = true;
            pushStatus.textContent = 'This browser does not support push notifications.';
            return;
        }

        try {
            pushRegistration = await registerOrdersServiceWorker();
            pushSubscription = await pushRegistration.pushManager.getSubscription();
            if (pushSubscription) {
                pushPublicKey = null;
                pushToggle.disabled = false;
                pushToggle.textContent = 'Disable notifications';
                pushStatus.textContent = 'Push notifications are enabled on this device.';
                return;
            }

            const { data, error } = await supabase.functions.invoke('cakes-orders', {
                body: { action: 'push-key' }
            });
            if (error) throw error;
            if (typeof data?.publicKey !== 'string') throw new Error('The server did not provide a VAPID public key.');
            pushPublicKey = data.publicKey;
            pushToggle.disabled = false;
            pushToggle.textContent = 'Enable notifications';
            pushStatus.textContent = Notification.permission === 'denied'
                ? 'Notifications are blocked by the browser. Allow them in browser settings to enable alerts.'
                : 'Notifications are off on this device.';
        } catch (error) {
            pushToggle.disabled = true;
            pushStatus.textContent = `Could not set up browser notifications: ${getErrorMessage(error, 'Unknown error')}`;
            pushPublicKey = null;
        }
    }

    function base64UrlToBytes(value) {
        const padded = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=');
        const raw = window.atob(padded);
        return Uint8Array.from(raw, character => character.charCodeAt(0));
    }

    async function togglePushNotifications() {
        pushToggle.disabled = true;
        pushStatus.textContent = 'Updating notification settings…';
        try {
            const existingSubscription = pushSubscription;
            if (existingSubscription) {
                const { error } = await supabase.functions.invoke('cakes-orders', {
                    body: { action: 'unsubscribe', endpoint: existingSubscription.endpoint }
                });
                if (error) throw error;
                const removed = await existingSubscription.unsubscribe();
                if (!removed) throw new Error('The browser could not disable this push subscription.');
                pushStatus.textContent = 'Push notifications are disabled on this device.';
                return;
            }

            if (!pushRegistration || !pushPublicKey) throw new Error('Push notifications are not configured on the server.');

            const permissionRequest = Notification.permission === 'granted'
                ? Promise.resolve('granted')
                : Notification.requestPermission();
            const permission = await permissionRequest;
            if (permission !== 'granted') {
                pushStatus.textContent = 'Notification permission was not granted. Change it in browser settings to enable alerts.';
                return;
            }

            const subscription = await pushRegistration.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: base64UrlToBytes(pushPublicKey)
            });
            const { error: saveError } = await supabase.functions.invoke('cakes-orders', {
                body: { action: 'subscribe', subscription: subscription.toJSON() }
            });
            if (saveError) {
                await subscription.unsubscribe();
                throw saveError;
            }
            pushStatus.textContent = 'Push notifications are enabled on this device.';
        } catch (error) {
            pushStatus.textContent = `Could not update notifications: ${getErrorMessage(error, 'Unknown error')}`;
        } finally {
            await updatePushStatus();
        }
    }

    function watchOrders() {
        if (ordersChannel) return;
        ordersChannel = supabase
            .channel('cakes-orders-inbox')
            .on('postgres_changes', {
                event: '*',
                schema: 'public',
                table: ORDERS_TABLE
            }, () => {
                loadOrders(!ordersPanel.hidden).catch(error => console.error('Could not refresh Cakes orders:', error));
            })
            .subscribe();
    }

    function updateDraft(key, draft) {
        if (draft) drafts.set(key, draft);
        else drafts.delete(key);
    }

    function setStatus(msg, isError = false) {
        status.textContent = msg;
        status.classList.toggle('error', isError);
    }

    function renderShopAvailability() {
        const acceptingOrders = catalog[SHOP_AVAILABILITY_KEY]?.available !== false;
        shopOrderState.dataset.state = acceptingOrders ? 'open' : 'closed';
        shopOrderState.textContent = acceptingOrders ? 'Shop is accepting orders.' : 'Shop is not accepting orders.';
        shopOrderToggle.dataset.state = acceptingOrders ? 'open' : 'closed';
        shopOrderToggle.textContent = acceptingOrders ? 'Close shop to new orders' : 'Accept orders again';
        shopOrderToggle.disabled = !canEdit;
    }

    function formatPromotionEnd(value) {
        return new Intl.DateTimeFormat('en-IN', {
            timeZone: PROMOTION_TIME_ZONE,
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
            timeZoneName: 'short'
        }).format(new Date(value));
    }

    function renderCakesPromotion() {
        const active = isCakesPromotionActive(cakesPromotion);
        const canManagePromotion = canEdit && !promotionSaving && promotionLoaded;
        discountPercentInput.disabled = !canEdit || promotionSaving || !promotionLoaded;
        discountDurationInput.disabled = !canEdit || promotionSaving || !promotionLoaded;
        discountUnitInput.disabled = !canEdit || promotionSaving || !promotionLoaded;
        startDiscountButton.disabled = !canManagePromotion || active;
        stopDiscountButton.disabled = !canManagePromotion || !active;

        if (!promotionLoaded) {
            discountStatus.textContent = promotionLoadStarted
                ? 'Loading discount settings…'
                : 'Discount settings are unavailable. Check the Supabase setup.';
        } else if (active) {
            discountPercentInput.value = String(cakesPromotion.discount_value);
            discountStatus.textContent = `Active: ${cakesPromotion.discount_value}% off until ${formatPromotionEnd(cakesPromotion.ends_at)}.`;
        } else if (cakesPromotion?.ends_at && Date.parse(cakesPromotion.ends_at) <= Date.now()) {
            discountStatus.textContent = `The previous discount expired at ${formatPromotionEnd(cakesPromotion.ends_at)}. No discount is active.`;
        } else {
            discountStatus.textContent = 'No Cakes page discount is active.';
        }
    }

    async function loadCakesPromotion() {
        cakesPromotion = await fetchCakesPromotion();
        promotionLoaded = true;
        renderCakesPromotion();
    }

    async function startCakesPromotion() {
        if (!canEdit || !promotionLoaded) return;
        const discountValue = Number(discountPercentInput.value);
        const duration = Number(discountDurationInput.value);
        const unit = discountUnitInput.value;
        const durationMultiplier = unit === 'days' ? 86400000 : 3600000;
        const startsAtMilliseconds = Date.now();
        const endsAtMilliseconds = startsAtMilliseconds + duration * durationMultiplier;
        if (!discountPercentInput.validity.valid
            || !Number.isFinite(discountValue)
            || discountValue <= 0
            || discountValue > 100
            || !discountDurationInput.validity.valid
            || !Number.isSafeInteger(duration)
            || duration < 1
            || !['hours', 'days'].includes(unit)
            || !Number.isFinite(endsAtMilliseconds)
            || Number.isNaN(new Date(endsAtMilliseconds).getTime())) {
            setStatus('Enter a discount from 0.01% to 100% and a positive whole-number duration.', true);
            return;
        }

        const now = new Date(startsAtMilliseconds);
        const promotion = {
            promotion_key: CAKES_PROMOTION_KEY,
            discount_type: 'percentage',
            discount_value: discountValue,
            starts_at: now.toISOString(),
            ends_at: new Date(endsAtMilliseconds).toISOString(),
            enabled: true,
            updated_at: now.toISOString()
        };
        promotionSaving = true;
        renderCakesPromotion();
        setStatus('Starting the Cakes page discount…');
        try {
            const { error } = await supabase.from(PROMOTIONS_TABLE).upsert(promotion);
            if (error) throw error;
            cakesPromotion = promotion;
            setStatus(`Started a ${discountValue}% Cakes page discount until ${formatPromotionEnd(promotion.ends_at)}.`);
        } catch (error) {
            setStatus(`Could not start the Cakes page discount: ${getErrorMessage(error, 'Unknown error')}`, true);
        } finally {
            promotionSaving = false;
            renderCakesPromotion();
        }
    }

    async function stopCakesPromotion() {
        if (!canEdit || !promotionLoaded || !isCakesPromotionActive(cakesPromotion)) return;
        promotionSaving = true;
        renderCakesPromotion();
        setStatus('Stopping the Cakes page discount…');
        const promotion = { ...cakesPromotion, enabled: false, updated_at: new Date().toISOString() };
        try {
            const { error } = await supabase.from(PROMOTIONS_TABLE).upsert(promotion);
            if (error) throw error;
            cakesPromotion = promotion;
            setStatus('Stopped the Cakes page discount.');
        } catch (error) {
            setStatus(`Could not stop the Cakes page discount: ${getErrorMessage(error, 'Unknown error')}`, true);
        } finally {
            promotionSaving = false;
            renderCakesPromotion();
        }
    }

    async function loadPages() {
        for (const page of PAGES) {
            const pageUrl = new URL(page.file, location.href);
            const res = await fetch(pageUrl);
            if (!res.ok) throw new Error(`Could not load ${page.file} (HTTP ${res.status}).`);
            const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
            installCatalogAdditions(doc, page.id);
            pageRecords[page.id] = getProductRecords(doc, page.id);
            pageSections[page.id] = [...doc.querySelectorAll('.gallery-section .group-header h2')]
                .map(heading => heading.textContent.trim());
            if (!pageRecords[page.id].length) throw new Error(`No products found in ${page.file}.`);
        }
    }

    function getPageCategoryNames(pageId) {
        const categories = new Map();
        const addCategory = category => {
            if (typeof category !== 'string' || !category.trim()) return;
            const name = normalizeProductCategory(category.trim());
            categories.set(normalizeName(name), name);
        };
        (pageSections[pageId] ?? []).forEach(addCategory);
        (pageRecords[pageId] ?? []).forEach(record => addCategory(record.category));
        Object.entries(catalog).forEach(([key, product]) => {
            if (key.startsWith(`new:${pageId}:`)) addCategory(product.category);
            if (key.startsWith(`section:${pageId}:`)) addCategory(product.name);
        });
        return categories;
    }

    function refreshCategorySuggestions() {
        const categories = new Map(
            [...categorySuggestions.options]
                .map(option => option.value.trim())
                .filter(Boolean)
                .map(name => [normalizeName(name), name])
        );
        PAGES.forEach(page => {
            getPageCategoryNames(page.id).forEach((name, key) => categories.set(key, name));
        });
        categorySuggestions.replaceChildren(...[...categories.values()]
            .sort((first, second) => first.localeCompare(second, 'en', { sensitivity: 'base' }))
            .map(name => {
                const option = document.createElement('option');
                option.value = name;
                return option;
            }));
    }

    function getPageProductRecords(pageId) {
        const records = new Map((pageRecords[pageId] ?? []).map(record => [record.key, record]));
        Object.entries(catalog)
            .filter(([key]) => key.startsWith(`new:${pageId}:`) && !records.has(key))
            .forEach(([key, product]) => records.set(key, {
                key,
                name: product.name,
                price: product.price,
                imageUrl: product.imageUrl,
                description: product.description ?? '',
                category: normalizeProductCategory(product.category || '✦ New Products')
            }));
        return [...records.values()];
    }

    function getMatchingPageProductRecords(record, sourcePageId, targetPageId) {
        const candidates = getPageProductRecords(targetPageId);
        const sourcePrefix = `${sourcePageId}:`;
        if (record.key.startsWith(sourcePrefix)) {
            const targetKey = `${targetPageId}:${record.key.slice(sourcePrefix.length)}`;
            return candidates.filter(candidate => candidate.key === targetKey);
        }

        const newSourcePrefix = `new:${sourcePageId}:`;
        if (record.key.startsWith(newSourcePrefix)) {
            const identity = record.key.slice(newSourcePrefix.length).replace(/:\d+$/, '');
            const targetPrefix = `new:${targetPageId}:${identity}:`;
            return candidates.filter(candidate => candidate.key.startsWith(targetPrefix));
        }

        return [];
    }

    function renderProducts() {
        renderShopAvailability();
        if (!pagesLoaded) return;
        refreshCategorySuggestions();
        const page = PAGES.find(p => p.id === pageSelect.value);
        const records = getPageProductRecords(page.id);
        const sectionNames = new Set([
            ...(pageSections[page.id] ?? []),
            ...records.map(record => record.category)
        ]);
        Object.entries(catalog)
            .filter(([key, section]) =>
                key.startsWith(`section:${page.id}:`)
                && typeof section.name === 'string'
                && section.name.trim()
            )
            .forEach(([, section]) => sectionNames.add(section.name));
        sectionList.replaceChildren(...[...sectionNames].map(sectionName =>
            createSectionControl(
                page.id,
                sectionName,
                catalog,
                sectionDrafts.get(sectionCatalogKey(page.id, sectionName)),
                canEdit,
                (key, available) => {
                    if (available === null) sectionDrafts.delete(key);
                    else sectionDrafts.set(key, available);
                },
                saveSectionVisibility
            )
        ));
        const query = searchInput.value.trim().toLocaleLowerCase();
        const hiddenCount = records.filter(record => catalog[record.key]?.available === false).length;
        toggleHiddenProducts.hidden = hiddenCount === 0;
        toggleHiddenProducts.textContent = showHiddenProducts
            ? `Hide hidden items (${hiddenCount})`
            : `Show hidden items (${hiddenCount})`;
        toggleHiddenProducts.setAttribute('aria-pressed', String(showHiddenProducts));
        const visibleRecords = records.filter(r => {
            const override = catalog[r.key];
            return (showHiddenProducts || override?.available !== false)
                && `${override?.name ?? r.name} ${r.category}`.toLocaleLowerCase().includes(query);
        });
        const productGroups = new Map();
        visibleRecords.forEach(record => {
            const category = record.category || 'Other items';
            let group = productGroups.get(category);
            if (!group) {
                const section = document.createElement('details');
                section.className = 'product-category-group';
                section.open = true;
                section.setAttribute('aria-label', category);
                const summary = document.createElement('summary');
                summary.className = 'product-category-summary';
                const heading = document.createElement('h2');
                heading.className = 'product-category-heading';
                heading.textContent = category;
                const items = document.createElement('div');
                items.className = 'product-category-items';
                summary.append(heading);
                section.append(summary, items);
                group = { section, items };
                productGroups.set(category, group);
            }
            group.items.append(createProductRow(
                record,
                catalog[record.key],
                drafts.get(record.key),
                canEdit,
                updateDraft,
                saveProduct,
                deleteProduct,
                message => setStatus(message, true)
            ));
        });
        productList.replaceChildren(...[...productGroups.values()].map(group => group.section));
        count.textContent = `${visibleRecords.length} products`;
        resetAll.disabled = !canEdit;
        toggleNonfood.disabled = !canEdit;
        const nonfoodRecords = (pageRecords[page.id] ?? []).filter(r => r.category.includes('Non-Food Items and Packaging'));
        const allHidden = nonfoodRecords.length > 0 && nonfoodRecords.every(r => (catalog[r.key]?.available ?? true) === false);
        toggleNonfood.textContent = allHidden ? 'Show all non-food' : 'Hide all non-food';
    }

    function updateAuthUI(session) {
        canEdit = Boolean(session?.user?.email && ADMIN_EMAILS.has(session.user.email.toLocaleLowerCase()));
        loginForm.hidden = canEdit;
        adminPanel.hidden = !canEdit;
        document.getElementById('catalog-manager').classList.toggle('admin-signed-in', canEdit);
        if (canEdit) {
            if (appSettingsRequested && !appSettingsOpened) {
                appSettingsOpened = true;
                shopManagementPanel.open = true;
                shopAvailabilityPanel.open = true;
                discountSettingsPanel.open = true;
                appSettingsTitle.focus({ preventScroll: true });
                appSettingsTitle.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
            renderProducts();
            const openOrdersFromNotification = new URLSearchParams(window.location.search).get('orders') === '1';
            if (openOrdersFromNotification) {
                shopManagementPanel.open = true;
                cakesOrdersSettingsPanel.open = true;
                ordersPanel.hidden = false;
                ordersToggle.setAttribute('aria-expanded', 'true');
            }
            watchOrders();
            loadOrders(openOrdersFromNotification).catch(error => console.error('Could not load Cakes orders:', error));
            updatePushStatus();
            if (!promotionLoadStarted) {
                promotionLoadStarted = true;
                renderCakesPromotion();
                loadCakesPromotion().catch(error => {
                    promotionLoadStarted = false;
                    renderCakesPromotion();
                    setStatus(`Could not load Cakes page discount settings: ${getErrorMessage(error, 'Unknown error')}`, true);
                });
            } else {
                renderCakesPromotion();
            }
        } else if (ordersChannel) {
            void supabase.removeChannel(ordersChannel);
            ordersChannel = null;
        }
        if (session && !canEdit) setStatus('This account is not authorized.', true);
        else if (!canEdit) setStatus('');
    }

    async function saveProduct(record, values, saveBtn) {
        if (!canEdit || !values.name || !Number.isFinite(values.price) || values.price < 0) {
            setStatus('Enter a valid product name and price before saving.', true);
            return;
        }
        saveBtn.disabled = true;
        saveBtn.textContent = 'Saving…';
        let catalogSaved = false;
        try {
            const imageUrl = values.imageFile
                ? await uploadCatalogImage(values.imageFile, values.name)
                : catalog[record.key]?.imageUrl ?? record.imageUrl;
            const sourcePageId = pageSelect.value;
            const otherPageId = PAGES.find(page => page.id !== sourcePageId)?.id;
            const targetRecords = [
                record,
                ...(values.imageFile && otherPageId
                    ? getMatchingPageProductRecords(record, sourcePageId, otherPageId)
                    : [])
            ];
            const updatedAt = new Date().toISOString();
            const savedProducts = targetRecords.map(targetRecord => {
                const isCurrentRecord = targetRecord.key === record.key;
                const existing = catalog[targetRecord.key];
                const productOverride = {
                    product_key: targetRecord.key,
                    name: isCurrentRecord ? values.name : existing?.name ?? targetRecord.name,
                    price: isCurrentRecord ? values.price : existing?.price ?? targetRecord.price,
                    available: isCurrentRecord ? values.available : existing?.available ?? true,
                    image_url: imageUrl,
                    category: existing?.category ?? targetRecord.category,
                    updated_at: updatedAt
                };
                if (catalogDescriptionsAvailable) {
                    productOverride.description = isCurrentRecord
                        ? values.description
                        : existing?.description ?? targetRecord.description ?? '';
                }
                return { record: targetRecord, productOverride };
            });
            const { error } = await supabase.from(TABLE).upsert(
                savedProducts.map(product => product.productOverride)
            );
            if (error) throw error;
            catalogSaved = true;
            savedProducts.forEach(({ record: savedRecord, productOverride }) => {
                catalog[savedRecord.key] = {
                    name: productOverride.name,
                    price: Number(productOverride.price),
                    available: productOverride.available,
                    imageUrl: productOverride.image_url,
                    description: productOverride.description
                        ?? catalog[savedRecord.key]?.description
                        ?? savedRecord.description
                        ?? '',
                    category: productOverride.category
                };
            });
            drafts.delete(record.key);
            if (values.imageFile) {
                const stockProductKeys = [...new Set(targetRecords.flatMap(targetRecord => [
                    targetRecord.key,
                    getCakesPageEquivalentStockKey(targetRecord.key)
                ]))];
                const { error: stockImageError } = await supabase
                    .from('cakes_current_stock')
                    .update({ image_url: imageUrl })
                    .in('product_key', stockProductKeys);
                if (stockImageError) throw stockImageError;
            }
            setStatus(values.imageFile
                ? `Saved "${values.name}" on ${targetRecords.length > 1 ? 'both customer pages' : 'the selected customer page'} and updated Current Stock where the item is stocked.`
                : `Saved "${values.name}".`);
            renderProducts();
        } catch (err) {
            const message = getErrorMessage(err, 'Could not save product.');
            setStatus(catalogSaved
                ? `Saved "${values.name}" on the customer page(s), but could not finish updating Current Stock: ${message}`
                : message, true);
            if (catalogSaved) renderProducts();
            saveBtn.disabled = false;
            saveBtn.textContent = 'Save';
        }
    }

    async function deleteProduct(record, deleteBtn) {
        if (!canEdit) return;
        const page = PAGES.find(candidate =>
            record.key.startsWith(`${candidate.id}:`)
            || record.key.startsWith(`new:${candidate.id}:`)
        );
        if (!page) {
            setStatus(`Could not identify which catalog contains "${record.name}".`, true);
            return;
        }

        const managerAdded = record.key.startsWith(`new:${page.id}:`);
        const productName = catalog[record.key]?.name ?? record.name;
        const confirmation = managerAdded
            ? `Permanently remove "${productName}" from the ${page.label}? Any uploaded photo file will remain in storage.`
            : `Hide "${productName}" from the ${page.label}? This built-in product can be restored later with its visibility control.`;
        if (!window.confirm(confirmation)) return;

        deleteBtn.disabled = true;
        deleteBtn.textContent = managerAdded ? 'Deleting…' : 'Hiding…';
        try {
            if (managerAdded) {
                const { error } = await supabase.from(TABLE).delete().eq('product_key', record.key);
                if (error) throw error;
                delete catalog[record.key];
                setStatus(`Deleted "${productName}" from the ${page.label}.`);
            } else {
                const product = catalog[record.key];
                const override = {
                    product_key: record.key,
                    name: product?.name ?? record.name,
                    price: product?.price ?? record.price,
                    available: false,
                    image_url: product?.imageUrl ?? record.imageUrl,
                    category: product?.category ?? record.category,
                    updated_at: new Date().toISOString()
                };
                if (catalogDescriptionsAvailable) {
                    override.description = product?.description || record.description || '';
                }
                const { error } = await supabase.from(TABLE).upsert(override);
                if (error) throw error;
                catalog[record.key] = {
                    name: override.name,
                    price: Number(override.price),
                    available: false,
                    imageUrl: override.image_url,
                    description: product?.description || record.description || '',
                    category: override.category
                };
                setStatus(`Hidden "${productName}" from the ${page.label}.`);
            }
            drafts.delete(record.key);
            renderProducts();
        } catch (error) {
            setStatus(`Could not remove "${productName}": ${getErrorMessage(error, 'Unknown error')}`, true);
            deleteBtn.disabled = false;
            deleteBtn.textContent = 'Delete';
        }
    }

    async function saveSectionVisibility(pageId, sectionName, available, button) {
        if (!canEdit) return;
        button.disabled = true;
        button.textContent = 'Saving…';
        try {
            const key = sectionCatalogKey(pageId, sectionName);
            const { error } = await supabase.from(TABLE).upsert({
                product_key: key,
                name: sectionName,
                price: 0,
                available,
                image_url: '',
                category: sectionName,
                updated_at: new Date().toISOString()
            });
            if (error) throw error;
            catalog[key] = { name: sectionName, price: 0, available, imageUrl: '', category: sectionName };
            sectionDrafts.delete(key);
            setStatus(`${sectionName} section ${available ? 'shown' : 'hidden'} on the ${PAGES.find(page => page.id === pageId)?.label ?? pageId}.`);
            renderProducts();
        } catch (err) {
            setStatus(err instanceof Error ? err.message : 'Could not update section visibility.', true);
            button.disabled = false;
            button.textContent = 'Save';
        }
    }

    addCategoryForm.addEventListener('submit', async event => {
        event.preventDefault();
        if (!canEdit) return;
        const categoryName = normalizeProductCategory(newCategoryNameInput.value.trim());
        const target = newCategoryPageSelect.value;
        if (!categoryName || categoryName.length > 120 || !['both', 'cakes', 'order-cakes'].includes(target)) {
            setStatus('Enter a valid category name and page selection.', true);
            return;
        }

        const targetPageIds = target === 'both' ? ['cakes', 'order-cakes'] : [target];
        const pagesToAdd = targetPageIds.filter(pageId =>
            !getPageCategoryNames(pageId).has(normalizeName(categoryName))
        );
        if (!pagesToAdd.length) {
            setStatus(`"${categoryName}" already exists on the selected page${targetPageIds.length === 1 ? '' : 's'}.`, true);
            return;
        }

        addCategorySubmitButton.disabled = true;
        addCategorySubmitButton.textContent = 'Adding…';
        const addedPageIds = [];
        try {
            for (const pageId of pagesToAdd) {
                const key = sectionCatalogKey(pageId, categoryName);
                const { error } = await supabase.from(TABLE).upsert({
                    product_key: key,
                    name: categoryName,
                    price: 0,
                    available: true,
                    image_url: '',
                    category: categoryName,
                    updated_at: new Date().toISOString()
                });
                if (error) throw error;
                catalog[key] = {
                    name: categoryName,
                    price: 0,
                    available: true,
                    imageUrl: '',
                    category: categoryName
                };
                addedPageIds.push(pageId);
            }

            newCategoryNameInput.value = '';
            newCategoryPageSelect.value = 'both';
            newCategoryInput.value = categoryName;
            newPageSelect.value = target;
            setStatus(`Added "${categoryName}" category. It is selected in Add New Product.`);
            renderProducts();
        } catch (error) {
            const addedPages = addedPageIds
                .map(pageId => PAGES.find(page => page.id === pageId)?.label)
                .filter(Boolean);
            const partialMessage = addedPages.length
                ? ` It was added to ${addedPages.join(' and ')}.`
                : '';
            setStatus(`Could not add "${categoryName}" category: ${getErrorMessage(error, 'Unknown error')}.${partialMessage}`, true);
            if (addedPageIds.length) renderProducts();
        } finally {
            addCategorySubmitButton.disabled = false;
            addCategorySubmitButton.textContent = 'Add Category';
        }
    });

    async function saveShopAvailability(acceptingOrders) {
        if (!canEdit) return;
        shopOrderToggle.disabled = true;
        shopOrderToggle.textContent = 'Saving…';
        try {
            const { error } = await supabase.from(TABLE).upsert({
                product_key: SHOP_AVAILABILITY_KEY,
                name: 'Shop order availability',
                price: 0,
                available: acceptingOrders,
                image_url: '',
                category: 'Settings',
                updated_at: new Date().toISOString()
            });
            if (error) throw error;
            catalog[SHOP_AVAILABILITY_KEY] = {
                name: 'Shop order availability',
                price: 0,
                available: acceptingOrders,
                imageUrl: '',
                category: 'Settings'
            };
            setStatus(acceptingOrders ? 'The shop is now accepting orders.' : 'The shop is now closed to new orders.');
            renderProducts();
        } catch (err) {
            setStatus(err instanceof Error ? err.message : 'Could not update order availability.', true);
            renderShopAvailability();
        }
    }

    loginForm.addEventListener('submit', async e => {
        e.preventDefault();
        setStatus('Signing in…');
        try {
            const { data, error } = await supabase.auth.signInWithPassword({ email: emailInput.value.trim(), password: passwordInput.value });
            if (error) throw error;
            passwordInput.value = '';
            if (!pagesLoaded) {
                setStatus('Loading catalog…');
                await loadPages();
                pagesLoaded = true;
            }
            updateAuthUI(data.session);
        } catch (err) {
            setStatus(err instanceof Error ? err.message : 'Could not sign in.', true);
        }
    });

    logoutButton.addEventListener('click', async () => {
        try {
            const { error } = await supabase.auth.signOut();
            if (error) throw error;
            updateAuthUI(null);
        } catch (err) {
            setStatus(err instanceof Error ? err.message : 'Could not sign out.', true);
        }
    });

    productList.addEventListener('click', event => {
        if (!(event.target instanceof Element)) return;
        const summary = event.target.closest('.product-edit > summary');
        const selectedEditor = summary?.parentElement;
        if (!(selectedEditor instanceof HTMLDetailsElement)) return;
        const selectedRow = selectedEditor.closest('.product-row');
        const willOpen = !selectedEditor.open;
        productList.querySelectorAll('.product-edit[open]').forEach(openEditor => {
            if (openEditor !== selectedEditor) {
                openEditor.open = false;
                openEditor.closest('.product-row')?.classList.remove('is-editing');
            }
        });
        selectedRow?.classList.toggle('is-editing', willOpen);
    });
    toggleHiddenProducts.addEventListener('click', () => {
        showHiddenProducts = !showHiddenProducts;
        renderProducts();
    });
    pageSelect.addEventListener('change', renderProducts);
    searchInput.addEventListener('input', () => {
        clearSearchButton.disabled = !searchInput.value;
        renderProducts();
    });
    clearSearchButton.addEventListener('click', () => {
        searchInput.value = '';
        clearSearchButton.disabled = true;
        renderProducts();
        searchInput.focus();
    });
    startDiscountButton.addEventListener('click', startCakesPromotion);
    stopDiscountButton.addEventListener('click', stopCakesPromotion);
    ordersToggle.addEventListener('click', () => {
        const open = ordersPanel.hidden;
        ordersPanel.hidden = !open;
        ordersToggle.setAttribute('aria-expanded', String(open));
        if (open) loadOrders(true).catch(error => console.error('Could not load Cakes orders:', error));
    });
    pushToggle.addEventListener('click', togglePushNotifications);
    shopOrderToggle.addEventListener('click', () =>
        saveShopAvailability(catalog[SHOP_AVAILABILITY_KEY]?.available === false)
    );

    // ─── Add New Product ──────────────────────────────────────────────────────
    const addForm = document.getElementById('add-product-form');
    const newNameInput = document.getElementById('new-product-name');
    const newPriceInput = document.getElementById('new-product-price');
    const newDescriptionInput = document.getElementById('new-product-desc');
    const newCategoryInput = document.getElementById('new-product-category');
    const newPageSelect = document.getElementById('new-product-page');
    const newImageInput = document.getElementById('new-product-image');
    const newImagePreview = document.getElementById('new-image-preview');
    const newImageSize = document.getElementById('new-image-size');
    const addProductStatus = document.getElementById('add-product-status');

    function setAddProductStatus(message, isError = false) {
        addProductStatus.textContent = message;
        addProductStatus.classList.toggle('error', isError);
        setStatus(message, isError);
    }

    newPageSelect.addEventListener('change', () => {
        const isMaterials = newPageSelect.value === 'shop-materials';
        newCategoryInput.readOnly = isMaterials;
        if (isMaterials) newCategoryInput.value = MATERIALS_SECTION;
        else if (newCategoryInput.value === MATERIALS_SECTION) newCategoryInput.value = '';
    });

    newImageInput.addEventListener('change', () => {
        const file = newImageInput.files[0];
        if (!file) { newImagePreview.hidden = true; newImageSize.textContent = ''; return; }
        if (file.size > MAX_CATALOG_IMAGE_SIZE) {
            newImageSize.textContent = `⚠ File too large (${(file.size / 1024).toFixed(0)} KB). Max 500 KB.`;
            newImageInput.value = '';
            newImagePreview.hidden = true;
            return;
        }
        newImageSize.textContent = `${(file.size / 1024).toFixed(0)} KB`;
        newImagePreview.src = URL.createObjectURL(file);
        newImagePreview.hidden = false;
    });

    addForm.addEventListener('submit', async e => {
        e.preventDefault();
        if (!canEdit) return;
        const name = newNameInput.value.trim();
        const price = Number(newPriceInput.value);
        const description = newDescriptionInput.value.trim();
        const category = normalizeProductCategory(newCategoryInput.value.trim());
        const targetPage = newPageSelect.value;
        if (!name || !Number.isFinite(price) || price < 0) {
            setAddProductStatus('Enter a valid name and price.', true); return;
        }
        const submitBtn = addForm.querySelector('.btn-add-product');
        submitBtn.disabled = true;
        submitBtn.textContent = 'Adding…';
        setAddProductStatus('Adding product…');
        let saved = false;
        try {
            let imageUrl = '';
            const file = newImageInput.files[0];
            if (file) {
                imageUrl = await uploadCatalogImage(file, name);
            }
            if (!imageUrl) imageUrl = resolveProductImage(name);
            const pageIds = targetPage === 'both' ? ['cakes', 'order-cakes']
                : [targetPage === 'shop-materials' ? 'order-cakes' : targetPage];
            for (const pageId of pageIds) {
                const norm = normalizeName(name);
                const key = `new:${pageId}:${encodeURIComponent(norm)}:${Date.now()}`;
                const productOverride = {
                    product_key: key, name, price, available: true,
                    image_url: imageUrl, category,
                    updated_at: new Date().toISOString()
                };
                if (catalogDescriptionsAvailable) productOverride.description = description;
                const { error } = await supabase.from(TABLE).upsert(productOverride);
                if (error) throw error;
                catalog[key] = {
                    name,
                    price,
                    available: true,
                    imageUrl,
                    description: catalogDescriptionsAvailable ? description : '',
                    category
                };
            }
            saved = true;
            addForm.reset();
            if (targetPage === 'shop-materials') {
                newPageSelect.value = targetPage;
                newCategoryInput.value = MATERIALS_SECTION;
                newCategoryInput.readOnly = true;
            } else {
                newCategoryInput.readOnly = false;
            }
            newImagePreview.hidden = true;
            newImageSize.textContent = '';
            renderProducts();
            setAddProductStatus(targetPage === 'shop-materials'
                ? `Added "${name}" to Shop Operations Materials. It will appear under Out of stock until stock is added.`
                : `Added "${name}" successfully.`);
        } catch (err) {
            setAddProductStatus(saved
                ? `Added "${name}", but the catalog could not refresh. Reload before adding it again.`
                : `Could not confirm product save: ${getErrorMessage(err, 'Unknown error')}. Check the catalog before retrying.`, true);
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = '+ Add Product';
        }
    });

    resetAll.addEventListener('click', async () => {
        if (!canEdit || !window.confirm('Reset all changes for both catalogs?')) return;
        try {
            const { error } = await supabase.from(TABLE).delete().not('product_key', 'is', null);
            if (error) throw error;
            catalog = {};
            drafts.clear();
            sectionDrafts.clear();
            setStatus('All catalog changes reset.');
            renderProducts();
        } catch (err) {
            setStatus(err instanceof Error ? err.message : 'Could not reset.', true);
        }
    });

    toggleNonfood.addEventListener('click', async () => {
        if (!canEdit) return;
        const pageId = pageSelect.value;
        const nonfoodRecords = (pageRecords[pageId] ?? []).filter(r => r.category.includes('Non-Food Items and Packaging'));
        if (!nonfoodRecords.length) { setStatus('No non-food items found.', true); return; }
        const allHidden = nonfoodRecords.every(r => (catalog[r.key]?.available ?? true) === false);
        const newAvailable = allHidden;
        try {
            for (const record of nonfoodRecords) {
                if (newAvailable) {
                    const { error } = await supabase.from(TABLE).delete().eq('product_key', record.key);
                    if (error) throw error;
                    delete catalog[record.key];
                } else {
                    const override = { name: catalog[record.key]?.name ?? record.name, price: catalog[record.key]?.price ?? record.price, available: false };
                    const { error } = await supabase.from(TABLE).upsert({ product_key: record.key, ...override, updated_at: new Date().toISOString() });
                    if (error) throw error;
                    catalog[record.key] = override;
                }
            }
            setStatus(`Non-food items ${newAvailable ? 'shown' : 'hidden'}.`);
            renderProducts();
        } catch (err) {
            setStatus(err instanceof Error ? err.message : 'Could not update non-food visibility.', true);
        }
    });

    supabase.auth.onAuthStateChange(async (_event, session) => {
        if (session?.user && !pagesLoaded) {
            try { await loadPages(); pagesLoaded = true; } catch (_) {}
        }
        updateAuthUI(session);
    });

    try {
        const [{ data: { session }, error: sessionError }, loadedCatalog] = await Promise.all([
            supabase.auth.getSession(),
            fetchCatalog()
        ]);
        if (sessionError) throw sessionError;
        catalog = loadedCatalog;
        if (session?.user) {
            try { await loadPages(); pagesLoaded = true; } catch (err) {
                setStatus(err instanceof Error ? err.message : 'Could not load catalog pages.', true);
            }
        }
        updateAuthUI(session);
        if (!catalogDescriptionsAvailable) {
            newDescriptionInput.disabled = true;
            setStatus('Product descriptions are read-only until the updated catalog SQL is applied.');
        }
    } catch (err) {
        setStatus(err instanceof Error ? err.message : 'Could not connect to Supabase.', true);
    }
}

function toStockError(error, fallback) {
    if (error && typeof error === 'object') {
        const parts = ['message', 'details', 'hint', 'code', 'cause']
            .map(key => error[key])
            .map(value => value && typeof value === 'object' && typeof value.message === 'string' ? value.message : value)
            .filter(value => typeof value === 'string' && value.trim());
        return new Error(parts.length ? parts.join(' — ') : fallback);
    }
    return new Error(typeof error === 'string' && error ? error : fallback);
}

const isOrderCakesPage = location.pathname.toLocaleLowerCase().endsWith('/order-cakes.html');
const isCurrentStockPage = location.pathname.toLocaleLowerCase().endsWith('/current-stock.html');
const isMissingItemsPage = location.pathname.toLocaleLowerCase().endsWith('/missing-items.html');
const isReturnItemsPage = location.pathname.toLocaleLowerCase().endsWith('/return-items.html');
const isAnalyticsPage = location.pathname.toLocaleLowerCase().endsWith('/analytics.html');
const isStaffPage = location.pathname.toLocaleLowerCase().endsWith('/staff.html');
const isExpensesPage = location.pathname.toLocaleLowerCase().endsWith('/expenses.html');

if (isOrderCakesPage || isCurrentStockPage || isMissingItemsPage || isReturnItemsPage || isAnalyticsPage || isStaffPage || isExpensesPage) {
    async function hasStockAdminAccess() {
        const { data, error } = await supabase.auth.getSession();
        if (error) throw error;
        const email = data.session?.user?.email?.toLocaleLowerCase();
        return Boolean(email && ADMIN_EMAILS.has(email));
    }

    const stockPageAccessError = document.getElementById('stockPageAccessError');
    if (document.getElementById('stockPageAccessGate')) {
        function setStockPageAccess(allowed, errorMessage = '') {
            document.body.classList.toggle('stock-access-pending', !allowed);
            if (stockPageAccessError) {
                stockPageAccessError.textContent = errorMessage;
                stockPageAccessError.hidden = !errorMessage;
            }
        }

        async function refreshStockPageAccess() {
            try {
                setStockPageAccess(await hasStockAdminAccess());
            } catch (error) {
                setStockPageAccess(false, toStockError(error, 'Could not verify admin sign-in.').message);
            }
        }

        supabase.auth.onAuthStateChange((_event, session) => {
            const email = session?.user?.email?.toLocaleLowerCase();
            setStockPageAccess(Boolean(email && ADMIN_EMAILS.has(email)));
        });
        window.addEventListener('focus', refreshStockPageAccess);
        refreshStockPageAccess();
    }

    document.addEventListener('cakes-stock:access', async event => {
        const { resolve, reject } = event.detail ?? {};
        if (typeof resolve !== 'function' || typeof reject !== 'function') return;
        try {
            resolve(await hasStockAdminAccess());
        } catch (error) {
            reject(toStockError(error, 'Could not verify stock-management access.'));
        }
    });

    document.addEventListener('cakes-stock:set-shelf-life', async event => {
        const { productKey, days, resolve, reject } = event.detail ?? {};
        if (typeof resolve !== 'function' || typeof reject !== 'function') return;
        try {
            if (!await hasStockAdminAccess()) throw new Error('Only an authorized admin can change shelf life.');
            if (typeof productKey !== 'string' || !productKey
                || !Number.isInteger(days) || days < 1 || days > 36500) {
                throw new Error('Enter a shelf life from 1 to 36500 days.');
            }
            const { error } = await supabase.from('cakes_stock_shelf_lives')
                .upsert({ product_key: productKey, shelf_life_days: days });
            if (error) throw error;
            resolve();
        } catch (error) {
            reject(toStockError(error, 'Could not save shelf life.'));
        }
    });

    if (isOrderCakesPage) {
        supabase.auth.onAuthStateChange(() => {
            window.setTimeout(() => {
                document.dispatchEvent(new CustomEvent('cakes-stock:auth-changed'));
            }, 0);
        });

        document.addEventListener('cakes-stock:sign-in', async event => {
            const { email, password, resolve, reject } = event.detail ?? {};
            if (typeof resolve !== 'function' || typeof reject !== 'function') return;
            try {
                if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
                    throw new Error('Enter the authorized admin email and password.');
                }
                const { data, error } = await supabase.auth.signInWithPassword({
                    email: email.trim(),
                    password
                });
                if (error) throw error;
                const signedInEmail = data.user?.email?.toLocaleLowerCase();
                if (!signedInEmail || !ADMIN_EMAILS.has(signedInEmail)) {
                    await supabase.auth.signOut();
                    throw new Error('This account is not authorized to manage stock.');
                }
                resolve();
            } catch (error) {
                reject(toStockError(error, 'Could not sign in to stock management.'));
            }
        });

        document.addEventListener('cakes-stock:sign-out', async event => {
            const { resolve, reject } = event.detail ?? {};
            if (typeof resolve !== 'function' || typeof reject !== 'function') return;
            try {
                const { error } = await supabase.auth.signOut();
                if (error) throw error;
                resolve();
            } catch (error) {
                reject(toStockError(error, 'Could not sign out.'));
            }
        });
    }

    if (isMissingItemsPage) {
        supabase.auth.onAuthStateChange(() => {
            window.setTimeout(() => {
                document.dispatchEvent(new CustomEvent('cakes-missing-items:auth-changed'));
            }, 0);
        });
    }

    if (isExpensesPage) {
        supabase.auth.onAuthStateChange(() => {
            window.setTimeout(() => {
                document.dispatchEvent(new CustomEvent('cakes-expenses:auth-changed'));
            }, 0);
        });
    }

    if (isStaffPage) {
        supabase.auth.onAuthStateChange(() => {
            window.setTimeout(() => {
                document.dispatchEvent(new CustomEvent('cakes-staff:auth-changed'));
            }, 0);
        });
    }

    if (isAnalyticsPage) {
        supabase.auth.onAuthStateChange(() => {
            window.setTimeout(() => {
                document.dispatchEvent(new CustomEvent('cakes-analytics:auth-changed'));
            }, 0);
        });

        document.addEventListener('cakes-analytics:load', async event => {
            const { from, to, resolve, reject } = event.detail ?? {};
            if (typeof resolve !== 'function' || typeof reject !== 'function') return;
            try {
                if (!await hasStockAdminAccess()) {
                    throw new Error('Sign in with an authorized admin account to view analytics.');
                }
                const dateFormat = /^\d{4}-\d{2}-\d{2}$/;
                if (!dateFormat.test(from) || !dateFormat.test(to)) {
                    throw new Error('Choose a valid date range.');
                }
                const movements = [];
                const pageSize = 1000;
                for (let start = 0; ; start += pageSize) {
                    const { data, error } = await supabase
                        .from('cakes_stock_movements')
                        .select('movement_id, business_date, product_key, name, image_url, price, quantity_delta, reason')
                        .gte('business_date', from)
                        .lte('business_date', to)
                        .order('movement_id', { ascending: true })
                        .range(start, start + pageSize - 1);
                    if (error) throw error;
                    const page = data ?? [];
                    movements.push(...page);
                    if (page.length < pageSize) break;
                }
                resolve({ movements });
            } catch (error) {
                reject(toStockError(error, 'Could not load analytics.'));
            }
        });
    }

    if (isReturnItemsPage) {
        supabase.auth.onAuthStateChange(() => {
            window.setTimeout(() => {
                document.dispatchEvent(new CustomEvent('cakes-return-items:auth-changed'));
            }, 0);
        });

        document.addEventListener('cakes-return-items:load', async event => {
            const { resolve, reject } = event.detail ?? {};
            if (typeof resolve !== 'function' || typeof reject !== 'function') return;
            try {
                if (!await hasStockAdminAccess()) {
                    throw new Error('Sign in with an authorized admin account to view return items.');
                }
                const lots = [];
                const pageSize = 1000;
                for (let from = 0; ; from += pageSize) {
                    const { data, error } = await supabase
                        .from('cakes_return_item_lots')
                        .select('lot_id, product_key, name, image_url, quantity, price, stock_added_at, refunded_at, recorded_at')
                        .order('recorded_at', { ascending: false })
                        .order('lot_id', { ascending: false })
                        .range(from, from + pageSize - 1);
                    if (error) throw error;
                    const pageLots = data ?? [];
                    lots.push(...pageLots);
                    if (pageLots.length < pageSize) break;
                }
                resolve({ lots });
            } catch (error) {
                reject(toStockError(error, 'Could not load return items.'));
            }
        });
    }

    if (isOrderCakesPage) {
        document.addEventListener('cakes-stock:record-missing-items', async event => {
            const { items, resolve, reject } = event.detail ?? {};
            if (typeof resolve !== 'function' || typeof reject !== 'function') return;
            try {
                if (!await hasStockAdminAccess()) {
                    throw new Error('Sign in with an authorized admin account to record missing items.');
                }
                if (!Array.isArray(items) || !items.length || items.some(item =>
                    !item
                    || typeof item.productKey !== 'string'
                    || !item.productKey.trim()
                    || typeof item.name !== 'string'
                    || !item.name.trim()
                    || item.name.trim().length > 120
                    || typeof item.imageUrl !== 'string'
                    || !Number.isFinite(item.quantity)
                    || item.quantity <= 0
                )) {
                    throw new Error('Add valid products and quantities to the cart before recording missing items.');
                }

                const { error } = await supabase.from('cakes_missing_item_lots').insert(
                    items.map(item => ({
                        product_key: item.productKey,
                        name: item.name.trim(),
                        image_url: item.imageUrl,
                        quantity: item.quantity,
                        price: item.price ?? 0,
                        lot_type: item.lotType ?? 'missing'
                    }))
                );
                if (error) throw error;
                resolve({ recordedCount: items.length });
            } catch (error) {
                console.error('Could not record missing items:', error);
                reject(toStockError(error, 'Could not record missing items.'));
            }
        });

        document.addEventListener('cakes-stock:record-damaged-items', async event => {
            const { items, resolve, reject } = event.detail ?? {};
            if (typeof resolve !== 'function' || typeof reject !== 'function') return;
            try {
                if (!await hasStockAdminAccess()) {
                    throw new Error('Sign in with an authorized admin account to record damaged items.');
                }
                if (!Array.isArray(items) || !items.length || items.some(item =>
                    !item
                    || typeof item.productKey !== 'string'
                    || !item.productKey.trim()
                    || typeof item.name !== 'string'
                    || !item.name.trim()
                    || item.name.trim().length > 120
                    || typeof item.imageUrl !== 'string'
                    || !Number.isFinite(item.quantity)
                    || item.quantity <= 0
                )) {
                    throw new Error('Add valid products and quantities to the cart before recording damaged items.');
                }

                const { error } = await supabase.from('cakes_missing_item_lots').insert(
                    items.map(item => ({
                        product_key: item.productKey,
                        name: item.name.trim(),
                        image_url: item.imageUrl,
                        quantity: item.quantity,
                        price: item.price ?? 0,
                        lot_type: 'damaged'
                    }))
                );
                if (error) throw error;
                resolve({ recordedCount: items.length });
            } catch (error) {
                console.error('Could not record damaged items:', error);
                reject(toStockError(error, 'Could not record damaged items.'));
            }
        });
    }

    if (isMissingItemsPage) {
        document.addEventListener('cakes-missing-items:load', async event => {
            const { resolve, reject } = event.detail ?? {};
            if (typeof resolve !== 'function' || typeof reject !== 'function') return;
            try {
                if (!await hasStockAdminAccess()) {
                    throw new Error('Sign in with an authorized admin account to view missing items.');
                }
                const lots = [];
                const pageSize = 1000;
                for (let from = 0; ; from += pageSize) {
                    const { data, error } = await supabase
                        .from('cakes_missing_item_lots')
                        .select('lot_id, product_key, name, image_url, quantity, price, lot_type, refunded_at, recorded_at')
                        .order('recorded_at', { ascending: false })
                        .order('lot_id', { ascending: false })
                        .range(from, from + pageSize - 1);
                    if (error) throw error;
                    const pageLots = data ?? [];
                    lots.push(...pageLots);
                    if (pageLots.length < pageSize) break;
                }
                resolve({ lots });
            } catch (error) {
                reject(toStockError(error, 'Could not load missing items.'));
            }
        });
    }

    document.addEventListener('cakes-stock:load', async event => {
        const { resolve, reject } = event.detail ?? {};
        if (typeof resolve !== 'function' || typeof reject !== 'function') return;
        try {
            if (!await hasStockAdminAccess()) {
                throw new Error('Sign in with an authorized admin account to view current stock.');
            }
            async function fetchMaterialKeys() {
                const rows = [];
                const pageSize = 1000;
                for (let from = 0; ; from += pageSize) {
                    const { data, error } = await supabase.rpc('get_public_materials_stock')
                        .order('product_key').range(from, from + pageSize - 1);
                    if (error) throw error;
                    if (!Array.isArray(data)) throw new Error('Could not classify materials stock.');
                    rows.push(...data);
                    if (data.length < pageSize) return rows;
                }
            }
            const [stockResult, lotsResult, materialRows, shelfLives] = await Promise.all([
                supabase
                    .from('cakes_current_stock')
                    .select('product_key, name, price, quantity, image_url, category, updated_at')
                    .order('updated_at', { ascending: false }),
                supabase
                    .from('cakes_current_stock_lots')
                    .select('lot_id, product_key, quantity, received_at')
                    .order('received_at', { ascending: true }),
                (isCurrentStockPage || isOrderCakesPage) ? fetchMaterialKeys() : Promise.resolve([]),
                fetchStockShelfLives()
            ]);
            if (stockResult.error) throw stockResult.error;
            if (lotsResult.error) throw lotsResult.error;
            const items = (stockResult.data ?? []).map(item => ({
                ...item,
                shelf_life_days: shelfLives.get(item.product_key) ?? 3
            }));
            const lots = attachStockShelfLives(lotsResult.data ?? [], shelfLives);
            resolve((isCurrentStockPage || isOrderCakesPage)
                ? foodStockView(items, lots, materialRows) : { items, lots });
        } catch (error) {
            reject(toStockError(error, 'Could not load current stock.'));
        }
    });

    if (isOrderCakesPage) {
        async function saveStockItems(items, operation) {
            if (!Array.isArray(items) || !items.length || items.some(item =>
                !item
                || typeof item.productKey !== 'string'
                || !item.productKey
                || typeof item.name !== 'string'
                || !item.name.trim()
                || item.name.trim().length > 120
                || !(item.price === null || (Number.isFinite(item.price) && item.price >= 0))
                || !Number.isFinite(item.quantity)
                || item.quantity <= 0
                || typeof item.imageUrl !== 'string'
                || (item.category !== undefined && typeof item.category !== 'string')
            )) {
                throw new Error('Select valid products and quantities before updating stock.');
            }

            if (!await hasStockAdminAccess()) {
                throw new Error('Sign in with an authorized admin account in Cakes Management before updating stock.');
            }

            if (operation === 'add') {
                const { error } = await supabase.rpc('add_cakes_current_stock', { p_items: items });
                if (error) throw error;
            } else {
                const { error } = await supabase.rpc('set_cakes_current_stock', { p_items: items });
                if (error) throw error;
            }
        }

        function handleStockMutation(operation) {
            return async event => {
                const { items, resolve, reject } = event.detail ?? {};
                if (typeof resolve !== 'function' || typeof reject !== 'function') return;
                try {
                    await saveStockItems(items, operation);
                    resolve();
                } catch (error) {
                    console.error(`Could not ${operation === 'add' ? 'add to' : 'update'} current stock:`, error);
                    reject(toStockError(error, `Could not ${operation === 'add' ? 'add to' : 'update'} current stock.`));
                }
            };
        }

        document.addEventListener('cakes-stock:publish', handleStockMutation('replace'));
        document.addEventListener('cakes-stock:add', handleStockMutation('add'));
        document.addEventListener('cakes-stock:import-challan', async event => {
            const { documentHash, orderNumber, deliveryDate, items, resolve, reject } = event.detail ?? {};
            if (typeof resolve !== 'function' || typeof reject !== 'function') return;
            try {
                if (!await hasStockAdminAccess()) {
                    throw new Error('Sign in with an authorized admin account before importing stock.');
                }
                const { error } = await supabase.rpc('import_cakes_challan', {
                    p_document_hash: documentHash,
                    p_order_number: orderNumber,
                    p_delivery_date: deliveryDate,
                    p_items: items
                });
                if (error) throw error;
                resolve();
            } catch (error) {
                console.error('Could not import challan:', error);
                reject(toStockError(error, 'Could not import this challan.'));
            }
        });
        document.dispatchEvent(new Event('cakes-stock:ready'));
    }

    if (isCurrentStockPage) {
        document.addEventListener('cakes-stock:bulk-update', async event => {
            const { items, action, resolve, reject } = event.detail ?? {};
            if (typeof resolve !== 'function' || typeof reject !== 'function') return;
            try {
                if (!await hasStockAdminAccess()) {
                    throw new Error('Only an authorized admin can update food stock.');
                }
                if (!Array.isArray(items) || !items.length || !['remove', 'missing'].includes(action)) {
                    throw new Error('Select stock items and a valid action.');
                }
                const { error } = await supabase.rpc('bulk_update_food_stock', {
                    p_items: items, p_action: action
                });
                if (error) throw error;
                resolve();
            } catch (error) {
                reject(toStockError(error, 'Could not update the selected stock.'));
            }
        });

        document.addEventListener('cakes-stock:reconcile', async event => {
            const { item, resolve, reject } = event.detail ?? {};
            if (typeof resolve !== 'function' || typeof reject !== 'function') return;
            try {
                if (!await hasStockAdminAccess()) {
                    throw new Error('Only an authorized admin can update current stock.');
                }
                const { error } = await supabase.rpc('set_cakes_current_stock', { p_items: [item] });
                if (error) throw error;
                resolve();
            } catch (error) {
                reject(toStockError(error, 'Could not update current stock.'));
            }
        });

        document.addEventListener('cakes-stock:refresh-lot-dates', async event => {
            const { productKey, resolve, reject } = event.detail ?? {};
            if (typeof resolve !== 'function' || typeof reject !== 'function') return;
            try {
                if (!await hasStockAdminAccess()) {
                    throw new Error('Only an authorized admin can refresh stock lot dates.');
                }
                if (typeof productKey !== 'string' || !productKey) {
                    throw new Error('Select a stock product to refresh its lot dates.');
                }
                const { error } = await supabase.rpc('mark_cakes_current_stock_as_new', {
                    p_product_key: productKey
                });
                if (error) throw error;
                resolve();
            } catch (error) {
                reject(toStockError(error, 'Could not refresh the stock lot dates.'));
            }
        });

        document.addEventListener('cakes-stock:add-lot', async event => {
            const { productKey, quantity, receivedAt, resolve, reject } = event.detail ?? {};
            if (typeof resolve !== 'function' || typeof reject !== 'function') return;
            try {
                if (!await hasStockAdminAccess()) {
                    throw new Error('Only an authorized admin can add a stock lot.');
                }
                if (typeof productKey !== 'string' || !productKey
                    || !Number.isFinite(quantity) || quantity <= 0
                    || typeof receivedAt !== 'string' || !Number.isFinite(Date.parse(receivedAt))) {
                    throw new Error('Select a product, a valid quantity, and a receiving date.');
                }
                const { error } = await supabase.rpc('add_cakes_current_stock_lot', {
                    p_product_key: productKey,
                    p_quantity: quantity,
                    p_received_at: receivedAt
                });
                if (error) throw error;
                resolve();
            } catch (error) {
                reject(toStockError(error, 'Could not add the stock lot.'));
            }
        });

        document.addEventListener('cakes-stock:update-lot-date', async event => {
            const { lotId, receivedAt, resolve, reject } = event.detail ?? {};
            if (typeof resolve !== 'function' || typeof reject !== 'function') return;
            try {
                if (!await hasStockAdminAccess()) {
                    throw new Error('Only an authorized admin can update stock lot dates.');
                }
                if (typeof lotId !== 'string' || !lotId || typeof receivedAt !== 'string') {
                    throw new Error('Select a stock lot and a valid receiving date.');
                }
                const { error } = await supabase.rpc('update_cakes_current_stock_lot_received_at', {
                    p_lot_id: lotId,
                    p_received_at: receivedAt
                });
                if (error) throw error;
                resolve();
            } catch (error) {
                reject(toStockError(error, 'Could not update the stock lot receiving date.'));
            }
        });

        document.addEventListener('cakes-stock:remove-lot', async event => {
            const { lotId, resolve, reject } = event.detail ?? {};
            if (typeof resolve !== 'function' || typeof reject !== 'function') return;
            try {
                if (!await hasStockAdminAccess()) {
                    throw new Error('Only an authorized admin can remove a stock lot.');
                }
                if (typeof lotId !== 'string' || !lotId) {
                    throw new Error('Select a stock lot to remove.');
                }
                const { error } = await supabase.rpc('remove_cakes_current_stock_lot', {
                    p_lot_id: lotId
                });
                if (error) throw error;
                resolve();
            } catch (error) {
                reject(toStockError(error, 'Could not remove the stock lot.'));
            }
        });

        document.addEventListener('cakes-stock:move-lot-to-returns', async event => {
            const { lotId, resolve, reject } = event.detail ?? {};
            if (typeof resolve !== 'function' || typeof reject !== 'function') return;
            try {
                if (!await hasStockAdminAccess()) {
                    throw new Error('Only an authorized admin can move a stock lot to Return Items.');
                }
                if (typeof lotId !== 'string' || !lotId) {
                    throw new Error('Select an expired stock lot to move.');
                }
                const { error } = await supabase.rpc('move_cakes_stock_lot_to_returns', {
                    p_lot_id: lotId
                });
                if (error) throw error;
                resolve();
            } catch (error) {
                reject(toStockError(error, 'Could not move the stock lot to Return Items.'));
            }
        });

        document.addEventListener('cakes-stock:move-lot-to-missing', async event => {
            const { lotId, quantity, resolve, reject } = event.detail ?? {};
            if (typeof resolve !== 'function' || typeof reject !== 'function') return;
            try {
                if (!await hasStockAdminAccess()) {
                    throw new Error('Only an authorized admin can move stock to Missing Items.');
                }
                if (typeof lotId !== 'string' || !lotId || !Number.isFinite(quantity)
                    || quantity <= 0 || quantity > 999999999.999
                    || Math.abs(quantity * 1000 - Math.round(quantity * 1000)) > 1e-5) {
                    throw new Error('Select a stock lot and a valid quantity.');
                }
                const { error } = await supabase.rpc('move_cakes_stock_lot_to_missing', {
                    p_lot_id: lotId,
                    p_quantity: quantity
                });
                if (error) throw error;
                resolve();
            } catch (error) {
                reject(toStockError(error, 'Could not move the stock lot to Missing Items.'));
            }
        });

        document.addEventListener('cakes-stock:clear', async event => {
            const { resolve, reject } = event.detail ?? {};
            if (typeof resolve !== 'function' || typeof reject !== 'function') return;
            try {
                if (!await hasStockAdminAccess()) {
                    throw new Error('Only an authorized admin can clear current stock.');
                }
                const { error } = await supabase.rpc('clear_food_current_stock');
                if (error) throw error;
                resolve();
            } catch (error) {
                reject(toStockError(error, 'Could not clear current stock.'));
            }
        });
    }
}

if (document.getElementById('catalog-manager')) {
    startAdmin();
} else if (!isCurrentStockPage && !isMissingItemsPage && !isReturnItemsPage && !isAnalyticsPage && !isStaffPage && !isExpensesPage) {
    applyCustomerCatalog().catch(err => console.error('Catalog error:', err));
}
