/**
 * profile-nav.js
 * Injects a fixed top-right profile icon + dropdown on every admin page.
 * Listens to cakes-stock:auth-changed to show/hide sign-in state.
 */
(function () {
  const PAGES = [
    { label: '🎂 View Cakes',      href: './cakes.html' },
    { label: '🛒 Order Cakes',     href: './order-cakes.html' },
    { label: '📦 Current Stock',   href: './current-stock.html' },
    { label: '⚠️ Missing Items',   href: './missing-items.html' },
    { label: '🛠 Cakes Management', href: './cakes-management.html' },
    { label: 'ℹ️ About Shop',      href: './cakes-admin.html' },
  ];

  const CSS = `
    #pnav-wrap {
      position: fixed;
      top: max(14px, env(safe-area-inset-top));
      right: max(14px, env(safe-area-inset-right));
      z-index: 9500;
    }
    #pnav-btn {
      width: 46px; height: 46px;
      border-radius: 50%;
      border: 2.5px solid rgba(255,255,255,0.85);
      background: #1a3d2b;
      color: #fff;
      font-size: 1.3rem;
      cursor: pointer;
      display: flex; align-items: center; justify-content: center;
      box-shadow: 0 4px 16px rgba(0,0,0,0.22);
      transition: background .15s;
      position: relative;
    }
    #pnav-btn:hover { background: #2e8b57; }
    #pnav-dot {
      position: absolute; top: 2px; right: 2px;
      width: 10px; height: 10px;
      border-radius: 50%; background: #25d366;
      border: 2px solid #fff;
      display: none;
    }
    #pnav-btn.signed-in #pnav-dot { display: block; }
    #pnav-dropdown {
      display: none;
      position: absolute;
      top: calc(100% + 10px);
      right: 0;
      min-width: 200px;
      background: #fff;
      border-radius: 14px;
      box-shadow: 0 8px 32px rgba(0,0,0,0.18);
      padding: 8px;
      animation: pnavIn .18s ease;
    }
    @keyframes pnavIn { from { opacity:0; transform:translateY(8px) scale(.97); } to { opacity:1; transform:none; } }
    #pnav-wrap.open #pnav-dropdown { display: block; }
    .pnav-label {
      padding: 8px 10px 4px;
      font-size: 0.68rem;
      font-weight: 700;
      color: #668271;
      text-transform: uppercase;
      letter-spacing: .06em;
    }
    .pnav-item {
      display: block;
      width: 100%;
      padding: 9px 12px;
      border-radius: 8px;
      border: none;
      background: none;
      color: #1a3d2b;
      font-family: inherit;
      font-size: 0.85rem;
      font-weight: 500;
      text-align: left;
      text-decoration: none;
      cursor: pointer;
      transition: background .12s;
    }
    .pnav-item:hover { background: #f0f7f3; }
    .pnav-item.active { background: #e8f5ee; font-weight: 700; }
    .pnav-divider { height: 1px; background: #e6efe9; margin: 6px 0; }
    .pnav-signout {
      color: #b42318;
    }
    .pnav-signout:hover { background: #fff5f4; }
    .pnav-signin {
      color: #1a6b3a; font-weight: 700;
    }
    #pnav-signin-section { display: block; }
    #pnav-signout-section { display: none; }
    #pnav-wrap.signed-in #pnav-signin-section { display: none; }
    #pnav-wrap.signed-in #pnav-signout-section { display: block; }
    @media (max-width: 480px) {
      #pnav-btn { width: 40px; height: 40px; font-size: 1.1rem; }
      #pnav-dropdown { min-width: 180px; }
    }
  `;

  // Inject styles
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  // Build HTML
  const wrap = document.createElement('div');
  wrap.id = 'pnav-wrap';

  const btn = document.createElement('button');
  btn.id = 'pnav-btn';
  btn.type = 'button';
  btn.setAttribute('aria-label', 'Profile menu');
  btn.setAttribute('aria-expanded', 'false');
  btn.innerHTML = '👤<span id="pnav-dot"></span>';

  const dropdown = document.createElement('div');
  dropdown.id = 'pnav-dropdown';
  dropdown.setAttribute('role', 'menu');

  const currentHref = location.pathname.split('/').pop() || 'index.html';

  // Pages section
  const pagesLabel = document.createElement('div');
  pagesLabel.className = 'pnav-label';
  pagesLabel.textContent = 'Pages';
  dropdown.appendChild(pagesLabel);

  PAGES.forEach(({ label, href }) => {
    const a = document.createElement('a');
    a.className = 'pnav-item';
    a.href = href;
    a.textContent = label;
    a.setAttribute('role', 'menuitem');
    const pageName = href.replace('./', '');
    if (currentHref === pageName) a.classList.add('active');
    dropdown.appendChild(a);
  });

  dropdown.insertAdjacentHTML('beforeend', '<div class="pnav-divider"></div>');

  // Sign-in section (shown when NOT signed in)
  const signinSection = document.createElement('div');
  signinSection.id = 'pnav-signin-section';
  signinSection.innerHTML = `<button class="pnav-item pnav-signin" id="pnav-signin-btn" role="menuitem">🔑 Admin Sign In</button>`;
  dropdown.appendChild(signinSection);

  // Sign-out section (shown when signed in)
  const signoutSection = document.createElement('div');
  signoutSection.id = 'pnav-signout-section';
  signoutSection.innerHTML = `
    <div class="pnav-label" id="pnav-user-label">Signed in</div>
    <button class="pnav-item pnav-signout" id="pnav-signout-btn" role="menuitem">🚪 Sign Out</button>
  `;
  dropdown.appendChild(signoutSection);

  wrap.appendChild(btn);
  wrap.appendChild(dropdown);
  document.body.appendChild(wrap);

  // Toggle open/close
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpen = wrap.classList.toggle('open');
    btn.setAttribute('aria-expanded', String(isOpen));
  });
  document.addEventListener('click', (e) => {
    if (!wrap.contains(e.target)) {
      wrap.classList.remove('open');
      btn.setAttribute('aria-expanded', 'false');
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      wrap.classList.remove('open');
      btn.setAttribute('aria-expanded', 'false');
    }
  });

  // Auth state
  function setSignedIn(email) {
    wrap.classList.add('signed-in');
    btn.classList.add('signed-in');
    const lbl = document.getElementById('pnav-user-label');
    if (lbl && email) lbl.textContent = email;
  }
  function setSignedOut() {
    wrap.classList.remove('signed-in');
    btn.classList.remove('signed-in');
  }

  // Sign-in button — dispatch to catalog-manager or open order-cakes login modal if present
  document.getElementById('pnav-signin-btn').addEventListener('click', () => {
    wrap.classList.remove('open');
    // If order-cakes modal exists use it
    const modal = document.getElementById('adminLoginModal');
    if (modal) { modal.classList.add('open'); return; }
    // Otherwise open the inline form if present
    const toggle = document.getElementById('stockAdminLoginToggle');
    if (toggle) { toggle.click(); return; }
    // Fallback: go to order-cakes
    location.href = './order-cakes.html';
  });

  // Sign-out button
  document.getElementById('pnav-signout-btn').addEventListener('click', async () => {
    wrap.classList.remove('open');
    const btn = document.getElementById('pnav-signout-btn');
    btn.textContent = 'Signing out…';
    btn.disabled = true;
    try {
      await new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('timeout')), 10000);
        document.dispatchEvent(new CustomEvent('cakes-stock:sign-out', {
          detail: {
            resolve(v) { clearTimeout(t); resolve(v); },
            reject(e) { clearTimeout(t); reject(e); }
          }
        }));
      });
    } catch (_) {}
    // Also try catalog-manager sign-out event
    document.dispatchEvent(new CustomEvent('cakes-stock:auth-changed'));
    setSignedOut();
    btn.textContent = '🚪 Sign Out';
    btn.disabled = false;
  });

  // Listen for auth changes from catalog-manager
  document.addEventListener('cakes-stock:auth-changed', () => {
    // Ask for access state
    const t = setTimeout(() => setSignedOut(), 3000);
    document.dispatchEvent(new CustomEvent('cakes-stock:access', {
      detail: {
        resolve(isAdmin) {
          clearTimeout(t);
          if (isAdmin) setSignedIn();
          else setSignedOut();
        },
        reject() { clearTimeout(t); setSignedOut(); }
      }
    }));
  });

  // Initial check after catalog-manager loads
  window.addEventListener('load', () => {
    setTimeout(() => {
      document.dispatchEvent(new CustomEvent('cakes-stock:access', {
        detail: {
          resolve(isAdmin) { if (isAdmin) setSignedIn(); else setSignedOut(); },
          reject() { setSignedOut(); }
        }
      }));
    }, 800);
  });
})();
