import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.118.0';

const SUPABASE_URL = 'https://flsfsjtyfrpdbhyauxeg.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_B65tKRHEWcEnjZkfb9wvMg_u7YSmsPy';
const ADMIN_EMAILS = new Set(['ranojitjyoti@gmail.com', 'connect@deeplinkdata.com']);

const PAGE_LINKS = [
    { href: './cakes.html', label: 'Cakes', icon: '\u{1F382}' },
    { href: './order-cakes.html', label: 'Orders', fullLabel: 'Order Cakes', icon: '\u{1F6D2}' },
    { href: './order-cakes.html?view=materials', label: 'Packaging & disposables', icon: '\u{1F4E6}' },
    { href: './materials-stock.html', label: 'Shop Operations Materials', icon: '\u{1F4E6}' },
    { href: './current-stock.html', label: 'Current Stock', icon: '\u{1F4E6}' },
    { href: './missing-items.html', label: 'Missing Stock', icon: '\u26A0\uFE0F' },
    { href: './return-items.html', label: 'Return Items', icon: '\u21A9\uFE0F' },
    { href: './cakes-management.html?settings=1', label: 'Admin', icon: '\u{1F6E0}\uFE0F', admin: true },
    { href: './analytics.html', label: 'Analytics', icon: '\u{1F4CA}' },
    { href: './staff.html', label: 'Staff', icon: '\u{1F465}' },
    { href: './accounts.html', label: 'Accounts', icon: '\u{1F4B0}' },
    { href: './expenses.html', label: 'Expenses', icon: '\u{1F4B8}' },
    { href: './cakes-admin.html', label: 'About Shop', icon: '\u2139\uFE0F' }
];

const currentFile = (location.pathname.split('/').pop() || '').toLowerCase();
const usesCatalogAuthEvents = currentFile === 'order-cakes.html';
const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

const CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
.menu { position: fixed; top: max(14px, env(safe-area-inset-top)); right: max(14px, env(safe-area-inset-right)); z-index: 10001; font-family: 'Poppins', system-ui, -apple-system, 'Segoe UI', sans-serif; color: #1a3d2b; }
.menu[hidden] { display: none; }
.menu.is-floating { top: auto; right: 20px; bottom: 82px; }
.menu-toggle { width: 48px; height: 48px; padding: 0; display: flex; align-items: center; justify-content: center; border: 2px solid rgba(255,255,255,0.8); border-radius: 50%; background: #fff; color: #1a3d2b; box-shadow: 0 3px 14px rgba(0,0,0,0.25); cursor: pointer; font-size: 1.35rem; }
.menu-toggle:focus-visible, .link:focus-visible, .auth:focus-visible { outline: 3px solid #2e8b57; outline-offset: 3px; }
.overlay { position: fixed; inset: 0; z-index: 10002; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(15,35,25,0.55); backdrop-filter: blur(3px); animation: fade .2s ease; font-family: 'Poppins', system-ui, -apple-system, 'Segoe UI', sans-serif; color: #1a3d2b; }
.overlay[hidden] { display: none; }
.card { position: relative; width: min(360px, 100%); max-height: calc(100vh - 32px); overflow-y: auto; overflow-x: hidden; border-radius: 18px; background: #fff; box-shadow: 0 20px 60px rgba(0,0,0,0.35); animation: rise .25s ease; }
.head { display: flex; align-items: center; gap: 14px; padding: 22px 52px 18px 20px; background: linear-gradient(135deg, #1a3d2b, #2e8b57); color: #fff; }
.avatar { flex: none; width: 48px; height: 48px; border-radius: 50%; display: flex; align-items: center; justify-content: center; background: rgba(255,255,255,0.2); font-size: 1.5rem; }
.head h2 { margin: 0; font-size: 1.05rem; font-weight: 700; }
.status { margin: 3px 0 0; font-size: 0.76rem; opacity: .85; display: flex; align-items: center; gap: 6px; }
.status::before { content: ''; width: 8px; height: 8px; border-radius: 50%; background: #f4a261; }
.status.signed-in::before { background: #25d366; }
.close { position: absolute; top: 10px; right: 14px; border: none; background: none; font-size: 1.6rem; line-height: 1; color: #fff; opacity: .85; cursor: pointer; }
.close:hover { opacity: 1; }
.list { padding: 8px; max-height: 60vh; overflow-y: auto; }
.list[hidden] { display: none; }
.link { display: flex; align-items: center; gap: 12px; width: 100%; padding: 11px 12px; border: none; border-radius: 10px; background: none; color: #1a3d2b; font: inherit; font-size: 0.92rem; font-weight: 600; text-align: left; text-decoration: none; cursor: pointer; transition: background .15s; }
.link:hover { background: #f0f7f3; }
.link.active { background: #e8f5ee; }
.link .ico { flex: none; width: 34px; height: 34px; border-radius: 10px; background: #e8f5ee; display: flex; align-items: center; justify-content: center; font-size: 1.05rem; }
.foot { padding: 8px 16px 18px; border-top: 1px solid #e6efe9; }
.auth { width: 100%; margin-top: 12px; padding: 12px; border-radius: 10px; font: inherit; font-size: 0.92rem; font-weight: 700; cursor: pointer; transition: background .15s, color .15s; }
.auth[hidden] { display: none; }
.auth.login { border: none; background: #1a3d2b; color: #fff; }
.auth.login:hover { background: #2e8b57; }
.auth.logout { border: 1.5px solid #f1c0bb; background: #fff5f4; color: #b42318; }
.auth.logout:hover { background: #b42318; border-color: #b42318; color: #fff; }
.auth:disabled { opacity: .6; cursor: wait; }
.login-card { padding: 32px 28px 26px; }
.badge { width: 54px; height: 54px; margin: 0 auto 14px; border-radius: 50%; display: flex; align-items: center; justify-content: center; background: linear-gradient(135deg, #1a3d2b, #2e8b57); color: #fff; font-size: 1.5rem; }
.login-card h2 { margin: 0; text-align: center; font-size: 1.3rem; }
.sub { margin: 6px 0 22px; text-align: center; font-size: 0.82rem; color: #668271; }
.login-card .close { color: #668271; }
.login-card .close:hover { color: #1a3d2b; }
label { display: block; margin-bottom: 14px; font-size: 0.78rem; font-weight: 600; }
input { display: block; width: 100%; margin-top: 6px; padding: 11px 13px; border: 1.5px solid #c8e6d4; border-radius: 10px; background: #f8fbf9; font: inherit; font-size: 0.92rem; color: #1a3d2b; outline: none; transition: border-color .15s, box-shadow .15s; }
input:focus { border-color: #2e8b57; box-shadow: 0 0 0 3px rgba(46,139,87,0.15); background: #fff; }
.pw { position: relative; display: block; }
.pw input { padding-right: 62px; }
.pw-toggle { position: absolute; right: 8px; bottom: 7px; border: none; background: none; color: #2e8b57; font: inherit; font-size: 0.74rem; font-weight: 700; cursor: pointer; padding: 6px; }
.submit { width: 100%; margin-top: 4px; padding: 12px; border: none; border-radius: 10px; background: #1a3d2b; color: #fff; font: inherit; font-size: 0.92rem; font-weight: 700; cursor: pointer; transition: background .15s; }
.submit:hover { background: #2e8b57; }
.submit:disabled, input:disabled { opacity: .6; cursor: wait; }
.msg { min-height: 1.2em; margin: 12px 0 0; text-align: center; color: #4a7c5e; font-size: 0.78rem; }
.msg.error { color: #b42318; }
@keyframes fade { from { opacity: 0; } to { opacity: 1; } }
@keyframes rise { from { opacity: 0; transform: scale(.92); } to { opacity: 1; transform: none; } }
@keyframes sheet { from { transform: translateY(100%); } to { transform: none; } }
@media (max-width: 600px) {
    .overlay { align-items: flex-end; padding: 0; }
    .card { width: 100%; max-height: 100vh; border-radius: 20px 20px 0 0; padding-bottom: env(safe-area-inset-bottom); animation: sheet .28s ease; }
    .login-card { padding: 28px 20px calc(22px + env(safe-area-inset-bottom)); }
    input { font-size: 16px; }
}
`;

const linksHtml = PAGE_LINKS.map(item => {
    const isMaterials = new URLSearchParams(location.search).get('view') === 'materials';
    const itemIsMaterials = item.href.includes('?view=materials');
    const active = item.href.replace('./', '').split('?')[0].toLowerCase() === currentFile
        && (currentFile !== 'order-cakes.html' || isMaterials === itemIsMaterials) ? ' active' : '';
    const inner = `<span class="ico" aria-hidden="true">${item.icon}</span>${item.label}`;
    return item.admin
        ? `<button type="button" class="link${active}" id="admin-link">${inner}</button>`
        : `<a class="link${active}" href="${item.href}"${item.fullLabel ? ` aria-label="${item.fullLabel}"` : ''}>${inner}</a>`;
}).join('');

const host = document.createElement('div');
host.id = 'profile-menu-host';
const root = host.attachShadow({ mode: 'open' });
root.innerHTML = `
<style>${CSS}</style>
<div class="menu" id="menu">
    <button class="menu-toggle" id="toggle" type="button" aria-label="Profile menu" aria-controls="profile-modal" aria-expanded="false"><span aria-hidden="true">\u{1F464}</span></button>
</div>
<div class="overlay" id="profile-modal" hidden>
    <div class="card" role="dialog" aria-modal="true" aria-labelledby="profile-title">
        <button class="close" id="profile-close" type="button" aria-label="Close">&times;</button>
        <div class="head">
            <div class="avatar" aria-hidden="true">\u{1F464}</div>
            <div><h2 id="profile-title">Profile</h2><p class="status" id="status">Not signed in</p></div>
        </div>
        <nav class="list" id="profile-links" aria-label="Profile menu options" hidden>${linksHtml}</nav>
        <div class="foot">
            <button class="auth login" id="login-btn" type="button">Login</button>
            <button class="auth logout" id="logout-btn" type="button" hidden>Logout</button>
        </div>
    </div>
</div>
<div class="overlay" id="login-modal" hidden>
    <div class="card login-card" role="dialog" aria-modal="true" aria-labelledby="login-title">
        <button class="close" id="login-close" type="button" aria-label="Close">&times;</button>
        <div class="badge" aria-hidden="true">\u{1F512}</div>
        <h2 id="login-title">Admin Sign In</h2>
        <p class="sub">Sign in with your authorized account to manage stock and settings.</p>
        <form id="login-form">
            <label for="email">Email address<input id="email" type="email" autocomplete="username" placeholder="admin@example.com" required></label>
            <label for="password">Password<span class="pw"><input id="password" type="password" autocomplete="current-password" placeholder="Enter your password" required><button class="pw-toggle" id="pw-toggle" type="button">Show</button></span></label>
            <button class="submit" type="submit">Sign in</button>
            <p class="msg" id="login-msg" role="status" aria-live="polite"></p>
        </form>
    </div>
</div>`;
document.body.appendChild(host);

const $ = id => root.getElementById(id);
const menu = $('menu');
const profileModal = $('profile-modal');
const loginModal = $('login-modal');
const loginMsg = $('login-msg');
let isAdmin = false;
let authRevision = 0;

function setProfileOpen(open) {
    profileModal.hidden = !open;
    $('toggle').setAttribute('aria-expanded', String(open));
    if (open) (isAdmin ? $('profile-close') : $('login-btn')).focus();
}

function setAuthState(signedIn) {
    isAdmin = signedIn;
    $('profile-links').hidden = !signedIn;
    $('login-btn').hidden = signedIn;
    $('logout-btn').hidden = !signedIn;
    $('status').textContent = signedIn ? 'Signed in as admin' : 'Not signed in';
    $('status').classList.toggle('signed-in', signedIn);
}

async function refreshAuth() {
    const revision = ++authRevision;
    try {
        const { data, error } = await supabase.auth.getSession();
        if (error) throw error;
        if (revision !== authRevision) return;
        const email = data.session?.user?.email?.toLocaleLowerCase();
        setAuthState(Boolean(email && ADMIN_EMAILS.has(email)));
    } catch (error) {
        if (revision !== authRevision) return;
        console.error('Could not verify profile access:', error);
        setAuthState(false);
    }
}

function requestCatalogAction(name, detail = {}) {
    return new Promise((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error('The request timed out. Please try again.')), 15000);
        document.dispatchEvent(new CustomEvent(`cakes-stock:${name}`, {
            detail: {
                ...detail,
                resolve: value => { window.clearTimeout(timer); resolve(value); },
                reject: error => { window.clearTimeout(timer); reject(error); }
            }
        }));
    });
}

async function signIn(email, password) {
    if (usesCatalogAuthEvents) {
        await requestCatalogAction('sign-in', { email, password });
        return;
    }
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    const signedInEmail = data.user?.email?.toLocaleLowerCase();
    if (!signedInEmail || !ADMIN_EMAILS.has(signedInEmail)) {
        await supabase.auth.signOut();
        throw new Error('This account is not authorized to manage stock.');
    }
}

async function signOut() {
    if (usesCatalogAuthEvents) {
        await requestCatalogAction('sign-out');
        return;
    }
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
}

// Pages other than Order Cakes read the session once, so reload to apply the new state.
async function applyAuthChange(showProfile = false) {
    if (usesCatalogAuthEvents) {
        await refreshAuth();
        if (showProfile && isAdmin) setProfileOpen(true);
        return;
    }
    window.location.reload();
}

function openLogin() {
    setProfileOpen(false);
    loginMsg.textContent = '';
    loginMsg.classList.remove('error');
    loginModal.hidden = false;
    $('email').focus();
}

$('toggle').addEventListener('click', () => setProfileOpen(profileModal.hidden));
$('profile-close').addEventListener('click', () => { setProfileOpen(false); $('toggle').focus(); });
$('login-close').addEventListener('click', () => { loginModal.hidden = true; $('toggle').focus(); });
[profileModal, loginModal].forEach(overlay => overlay.addEventListener('click', event => {
    if (event.target === overlay) {
        if (overlay === profileModal) setProfileOpen(false);
        else overlay.hidden = true;
        $('toggle').focus();
    }
}));
document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const wasOpen = !profileModal.hidden || !loginModal.hidden;
    setProfileOpen(false);
    loginModal.hidden = true;
    if (wasOpen) $('toggle').focus();
});
$('admin-link').addEventListener('click', () => {
    if (isAdmin) {
        window.location.href = './cakes-management.html?settings=1';
        return;
    }
    openLogin();
});
$('login-btn').addEventListener('click', openLogin);
$('logout-btn').addEventListener('click', async () => {
    const button = $('logout-btn');
    button.disabled = true;
    try {
        await signOut();
        setProfileOpen(false);
        await applyAuthChange();
    } catch {
        button.textContent = 'Could not log out - try again';
        window.setTimeout(() => { button.textContent = 'Logout'; }, 2500);
    } finally {
        button.disabled = false;
    }
});
$('pw-toggle').addEventListener('click', event => {
    const input = $('password');
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    event.currentTarget.textContent = show ? 'Hide' : 'Show';
});
$('login-form').addEventListener('submit', async event => {
    event.preventDefault();
    const controls = [...$('login-form').querySelectorAll('input, button')];
    controls.forEach(control => { control.disabled = true; });
    loginMsg.classList.remove('error');
    loginMsg.textContent = 'Signing in\u2026';
    try {
        await signIn($('email').value.trim(), $('password').value);
        $('password').value = '';
        loginMsg.textContent = '';
        loginModal.hidden = true;
        await applyAuthChange(true);
    } catch (error) {
        loginMsg.classList.add('error');
        loginMsg.textContent = error instanceof Error ? error.message : 'Could not sign in.';
    } finally {
        controls.forEach(control => { control.disabled = false; });
    }
});

const syncFloating = () => {
    const floating = window.scrollY > 80;
    if (floating === menu.classList.contains('is-floating')) return;
    menu.classList.toggle('is-floating', floating);
};
window.addEventListener('scroll', syncFloating, { passive: true });
syncFloating();

window.addEventListener('focus', refreshAuth);
document.addEventListener('cakes-stock:auth-changed', refreshAuth);
supabase.auth.onAuthStateChange((_event, session) => {
    authRevision += 1;
    const email = session?.user?.email?.toLocaleLowerCase();
    setAuthState(Boolean(email && ADMIN_EMAILS.has(email)));
});
refreshAuth();
