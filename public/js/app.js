/**
 * StashBook Main Orchestrator v2.0
 * Navigation Router, Collapsible Sidebar, Dashboard Analytics,
 * Shared CSV Export Helper, Command Palette, Settings Manager.
 */

class StashApp {
  constructor() {
    this.currentView = "invoices";
    this.sidebarCollapsed = false;
  }

  init() {

    try { this.normalizeStoredLogoToJpeg(); } catch (e) { console.warn("[StashBook] normalizeStoredLogoToJpeg:", e); }
    try { this.setupNavigation(); } catch (e) { console.warn("[StashBook] setupNavigation:", e); }
    try { this.setupSidebarToggle(); } catch (e) { console.warn("[StashBook] setupSidebarToggle:", e); }
    try { this.setupCommandPalette(); } catch (e) { console.warn("[StashBook] setupCommandPalette:", e); }
    try { this.setupSettingsView(); } catch (e) { console.warn("[StashBook] setupSettingsView:", e); }
    try { this.setupPwa(); } catch (e) { console.warn("[StashBook] setupPwa:", e); }
    try { this.setupQuickSearch(); } catch (e) { console.warn("[StashBook] setupQuickSearch:", e); }
    try { this.setupModalBackdropDismiss(); } catch (e) { console.warn("[StashBook] setupModalBackdropDismiss:", e); }
    try {
      this.enforceResponsiveHeaderBrand();
      window.addEventListener("resize", () => this.enforceResponsiveHeaderBrand());
    } catch (e) { console.warn("[StashBook] enforceResponsiveHeaderBrand:", e); }
    try { this.updateSidebarBrandAndCurrency(); } catch (e) { console.warn("[StashBook] updateSidebarBrandAndCurrency:", e); }
    try { this.refreshAllViews(); } catch (e) { console.warn("[StashBook] refreshAllViews:", e); }
    try { window.chartEngine?.render(); } catch (e) { console.warn("[StashBook] chartEngine.render:", e); }
    try { this.setupLiveDateTime(); } catch (e) { console.warn("[StashBook] setupLiveDateTime:", e); }
    try { this.setupAutoRefreshTimer(); } catch (e) { console.warn("[StashBook] setupAutoRefreshTimer:", e); }
  }

  normalizeStoredLogoToJpeg() {
    try {
      const stored = localStorage.getItem('stashbook_company_logo');
      if (stored && (stored.startsWith('data:image/') || stored.startsWith('http'))) {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          // 1. Generate ultra-compact thumbnail (<1KB) for PDF URL parameters with white background
          try {
            const tDim = 52;
            let tw = img.width || 100, th = img.height || 100;
            if (tw > tDim || th > tDim) {
              if (tw > th) { th = Math.max(16, Math.round((th * tDim) / tw)); tw = tDim; }
              else { tw = Math.max(16, Math.round((tw * tDim) / th)); th = tDim; }
            }
            const tCanvas = document.createElement('canvas');
            tCanvas.width = tw;
            tCanvas.height = th;
            const tCtx = tCanvas.getContext('2d');
            tCtx.fillStyle = '#FFFFFF';
            tCtx.fillRect(0, 0, tw, th);
            tCtx.drawImage(img, 0, 0, tw, th);
            const thumbJpg = tCanvas.toDataURL('image/jpeg', 0.40);
            localStorage.setItem('stashbook_company_logo_thumb', thumbJpg);
          } catch (_) {}

          // 2. Normalize to JPEG if not already
          if (!stored.startsWith('data:image/jpeg')) {
            const maxDim = 320;
            let w = img.width || 300;
            let h = img.height || 300;
            if (w > maxDim || h > maxDim) {
              if (w > h) { h = Math.round((h * maxDim) / w); w = maxDim; }
              else { w = Math.round((w * maxDim) / h); h = maxDim; }
            }
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);
            const jpg = canvas.toDataURL('image/jpeg', 0.88);
            try {
              localStorage.setItem('stashbook_company_logo', jpg);
              if (window.stashState && window.stashState.state && window.stashState.state.company) {
                window.stashState.state.company.logoUrl = jpg;
              }
            } catch (_) {}
          }
        };
        img.src = stored;
        if (img.complete && img.naturalWidth) {
          img.onload();
        }
      }
    } catch (_) {}
  }

  enforceResponsiveHeaderBrand() {
    const brand = document.querySelector(".mobile-header-brand");
    if (!brand) return;
    if (window.innerWidth > 768) {
      brand.style.setProperty("display", "none", "important");
      brand.style.setProperty("visibility", "hidden", "important");
      brand.style.setProperty("width", "0px", "important");
      brand.style.setProperty("margin", "0px", "important");
      brand.style.setProperty("padding", "0px", "important");
    } else {
      brand.style.setProperty("display", "inline-flex", "important");
      brand.style.setProperty("visibility", "visible", "important");
      brand.style.removeProperty("width");
      brand.style.removeProperty("margin");
      brand.style.removeProperty("padding");
    }
  }

  // 1. COLLAPSIBLE SIDEBAR & MOBILE OFF-CANVAS DRAWER
  setupSidebarToggle() {
    const brandHeader = document.getElementById("sidebar-brand-header");
    const toggle = (e) => {
      if (e) e.stopPropagation();

      // Mobile & Tablet (<= 1080px): Touching the logo toggles the drawer completely!
      if (window.innerWidth <= 1080) {
        this.toggleMobileDrawer();
        return;
      }

      // Desktop (> 1080px): Toggle compact icon strip
      this.sidebarCollapsed = !this.sidebarCollapsed;
      const sidebar = document.querySelector(".app-sidebar");
      const main = document.querySelector(".app-main");
      sidebar?.classList.toggle("collapsed", this.sidebarCollapsed);
      main?.classList.toggle("sidebar-collapsed", this.sidebarCollapsed);
    };
    brandHeader?.addEventListener("click", toggle);

    // Auto-close drawer on navigation click
    document.querySelectorAll(".nav-item, .nav-sub-item").forEach(item => {
      item.addEventListener("click", () => {
        if (this.isMobileDrawerOpen()) {
          this.closeMobileDrawer();
        }
      });
    });

    // ── SWIPE GESTURE: Left-edge swipe-right to open sidebar, swipe-left to close ──
    this._setupSwipeGestures();
  }

  _setupSwipeGestures() {
    // Only active on touch/mobile devices
    if (!('ontouchstart' in window)) return;

    const EDGE_ZONE = 70;      // px from left edge that triggers open gesture (wider = easier)
    const MIN_SWIPE = 45;      // minimum horizontal distance to count as a swipe
    const MAX_SLOPE = 1.8;     // max dy/dx ratio – keeps it clearly horizontal

    let touchStartX = 0;
    let touchStartY = 0;
    let isSwiping = false;
    let swipeIntent = null;    // 'open' | 'close' | null
    let movedEnough = false;

    document.addEventListener("touchstart", (e) => {
      if (window.innerWidth > 1080) return; // desktop: no swipe needed
      const t = e.touches[0];
      touchStartX = t.clientX;
      touchStartY = t.clientY;
      isSwiping = false;
      swipeIntent = null;
      movedEnough = false;

      const isOpen = this.isMobileDrawerOpen();

      if (!isOpen && touchStartX <= EDGE_ZONE) {
        // Started from left edge → potential OPEN gesture (swipe right)
        isSwiping = true;
        swipeIntent = 'open';
      } else if (isOpen) {
        // Sidebar is open → potential CLOSE gesture (swipe left on sidebar or main)
        isSwiping = true;
        swipeIntent = 'close';
      }
    }, { passive: true });

    document.addEventListener("touchmove", (e) => {
      if (!isSwiping || !swipeIntent) return;
      const t = e.touches[0];
      const dx = t.clientX - touchStartX;
      if (Math.abs(dx) > 10) movedEnough = true;
    }, { passive: true });

    document.addEventListener("touchend", (e) => {
      if (!isSwiping || !swipeIntent) return;
      if (window.innerWidth > 1080) return;

      const t = e.changedTouches[0];
      const dx = t.clientX - touchStartX;
      const dy = t.clientY - touchStartY;
      const absDx = Math.abs(dx);
      const absDy = Math.abs(dy);

      isSwiping = false;
      const swipeIntent_local = swipeIntent;
      swipeIntent = null;

      // Validate: clearly horizontal swipe and long enough distance
      if (absDx < MIN_SWIPE) return;
      if (absDy / absDx > MAX_SLOPE) return;

      if (swipeIntent_local === 'open' && dx > 0) {
        // ✅ LEFT EDGE → SWIPE RIGHT = Open sidebar
        this.openMobileDrawer();
      } else if (swipeIntent_local === 'close' && dx < 0) {
        // ✅ SWIPE LEFT when sidebar open = Close sidebar
        this.closeMobileDrawer();
      }
    }, { passive: true });
  }

  isMobileDrawerOpen() {
    const sidebar = document.querySelector(".app-sidebar");
    return !!(sidebar && sidebar.classList.contains("mobile-open"));
  }

  toggleMobileDrawer() {
    if (this.isMobileDrawerOpen()) {
      this.closeMobileDrawer();
    } else {
      this.openMobileDrawer();
    }
  }

  openMobileDrawer() {
    const sidebar = document.querySelector(".app-sidebar");
    const backdrop = document.getElementById("sidebar-backdrop");
    if (!sidebar) return;

    // Clear desktop-collapsed state so mobile drawer is always full width
    sidebar.classList.remove("collapsed");
    this.sidebarCollapsed = false;

    sidebar.classList.add("mobile-open");
    if (backdrop) backdrop.classList.add("active");
    document.body.style.overflow = "hidden"; // lock background scroll
  }

  closeMobileDrawer() {
    const sidebar = document.querySelector(".app-sidebar");
    const backdrop = document.getElementById("sidebar-backdrop");
    
    if (sidebar) {
      sidebar.classList.remove("mobile-open");
    }
    this.sidebarCollapsed = false;

    if (backdrop) {
      backdrop.classList.remove("active");
    }
    document.body.style.overflow = ""; // restore background scroll
  }

  updateSidebarBrandAndCurrency() {
    const c = window.stashState?.state?.company || {};
    const sessionUser = (window.authStudio && window.authStudio.session) || null;
    const defaultName = (sessionUser && (sessionUser.businessName || sessionUser.name)) || "My Business";
    const bizName = c.name || defaultName;
    const bizTax = c.taxId || "";

    const savedLogo = localStorage.getItem('stashbook_company_logo') || c.logoUrl || "";
    const effectiveLogo = savedLogo;
    if (effectiveLogo && !c.logoUrl) c.logoUrl = effectiveLogo;
    const symbol = window.stashState.getCurrencySymbol(c.currency || "INR");

    const bizNameEl = document.getElementById("sidebar-business-name");
    const bizTaxEl = document.getElementById("sidebar-business-tax");
    const bizAvatarEl = document.getElementById("sidebar-business-avatar");

    if (bizNameEl) bizNameEl.textContent = bizName;
    if (bizTaxEl) bizTaxEl.textContent = bizTax ? `GSTIN: ${bizTax}` : "";
    if (bizAvatarEl) {
      bizAvatarEl.style.borderRadius = "50%";
      bizAvatarEl.style.overflow = "hidden";
      if (effectiveLogo) {
        bizAvatarEl.innerHTML = `<img src="${effectiveLogo}" alt="Logo" style="width:100%;height:100%;object-fit:cover;border-radius:50%;">`;
      } else {
        const initials = (bizName || "SB").split(" ").filter(Boolean).map(n => n[0]).join("").substring(0, 2).toUpperCase() || "SB";
        bizAvatarEl.textContent = initials;
      }
    }

    const expIcon = document.getElementById("sidebar-expense-currency-icon");
    if (expIcon) {
      const sym = symbol.trim();
      expIcon.textContent = sym;
      expIcon.style.fontSize = sym.length >= 3 ? "9.5px" : sym.length === 2 ? "11.5px" : "14px";
    }
  }

  // 2. MODAL BACKDROP DISMISS & ESC
  setupModalBackdropDismiss() {
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape" || e.key === "Esc") {
        document.querySelectorAll("dialog[open]").forEach(d => d.close());
        document.getElementById("global-search-input")?.blur();
      }
    }, true);

    document.querySelectorAll("dialog").forEach(dialog => {
      dialog.addEventListener("mousedown", (e) => {
        const innerCard = dialog.querySelector(".modal-content-card") || dialog.querySelector(".cmd-palette-card");
        if (innerCard) {
          const rect = innerCard.getBoundingClientRect();
          const isInCard = e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
          if (!isInCard) { dialog.close(); document.getElementById("global-search-input")?.blur(); }
        } else if (e.target === dialog) {
          dialog.close(); document.getElementById("global-search-input")?.blur();
        }
      });
      dialog.addEventListener("cancel", () => { dialog.close(); });
    });
  }

  // 3. NAVIGATION ROUTER
  setupNavigation() {
    // 1. Direct click listeners on all sidebar navigation links (100% reliable on all mobile touch screens)
    document.querySelectorAll(".nav-link[data-view]").forEach(link => {
      link.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const view = link.getAttribute("data-view");
        if (view === "vendor-ledger") {
          this.switchView("vendors");
          const vendors = window.stashState?.state?.vendors || [];
          if (vendors.length > 0) {
            window.contactsStudio?.openLedgerModal(vendors[0].id);
          } else {
            this.showToast("No vendors found. Please add a vendor first.", "info");
          }
          return;
        }
        this.switchView(view);
      });
    });

    // 2. Delegated click handler for any other [data-view] elements across the app (KPI cards, buttons)
    document.addEventListener("click", (e) => {
      const link = e.target.closest("[data-view]");
      if (!link || link.classList.contains("nav-link")) return; // nav-link already handled directly

      const view = link.getAttribute("data-view");
      if (!view) return;

      e.preventDefault();

      if (view === "vendor-ledger") {
        this.switchView("vendors");
        const vendors = window.stashState?.state?.vendors || [];
        if (vendors.length > 0) {
          window.contactsStudio?.openLedgerModal(vendors[0].id);
        } else {
          this.showToast("No vendors found. Please add a vendor first.", "info");
        }
        return;
      }

      this.switchView(view);
    });

    // 3. Hash change router (keeps URL and view in perfect sync)
    window.addEventListener("hashchange", () => {
      const hash = window.location.hash.replace("#", "");
      if (hash && document.getElementById(`view-${hash}`) && hash !== this.currentView) {
        this.switchView(hash);
      }
    });

    const initialHash = window.location.hash.replace("#", "");
    if (initialHash && (document.getElementById(`view-${initialHash}`) || initialHash === "purchases" || initialHash === "vendor-bills" || initialHash === "vendors")) {
      this.switchView(initialHash);
    } else {
      this.switchView("dashboard");
    }
  }

  switchView(rawViewName) {
    let viewName = String(rawViewName || 'dashboard').toLowerCase().trim();
    const aliasMap = {
      'clients': 'customers',
      'contacts': 'customers',
      'customer': 'customers',
      'client': 'customers',
      'vendors': 'purchases',
      'vendor-bills': 'purchases',
      'bills': 'purchases',
      'bill': 'purchases',
      'purchases': 'purchases',
      'suppliers': 'purchases',
      'supplier': 'purchases',
      'quotations': 'estimates',
      'quotation': 'estimates',
      'quotes': 'estimates',
      'quote': 'estimates',
      'estimate': 'estimates',
      'invoices': 'invoices',
      'invoice': 'invoices',
      'inventory': 'inventory',
      'items': 'inventory',
      'item': 'inventory',
      'products': 'inventory',
      'product': 'inventory',
      'stock': 'inventory',
      'payments': 'payments',
      'payment': 'payments',
      'payment-receipts': 'payments',
      'receipts': 'payments',
      'expenses': 'expenses',
      'expense': 'expenses',
      'reports': 'reports',
      'report': 'reports',
      'dashboard': 'dashboard',
      'settings': 'settings',
      'company-settings': 'settings',
      'payment-integrations': 'payment-integrations',
      'integrations': 'payment-integrations'
    };

    let subtabToActivate = null;
    if (viewName === 'vendor-bills' || viewName === 'bills') {
      subtabToActivate = 'bills';
    } else if (viewName === 'vendors' || viewName === 'suppliers') {
      subtabToActivate = 'suppliers';
    }

    if (aliasMap[viewName]) {
      viewName = aliasMap[viewName];
    }

    // 1. Ensure target view container exists, otherwise fallback to dashboard
    let targetViewEl = document.getElementById(`view-${viewName}`);
    if (!targetViewEl) {
      viewName = 'dashboard';
      targetViewEl = document.getElementById('view-dashboard');
    }

    this.currentView = viewName;

    // 2. Immediately close mobile drawer and backdrop overlay cleanly
    this.closeMobileDrawer();

    // 3. Safely sync URL hash
    if (window.location.hash !== `#${viewName}`) {
      window.location.hash = viewName;
    }

    // 4. Update active sidebar navigation link
    document.querySelectorAll(".nav-link").forEach(l => l.classList.remove("active"));
    document.querySelector(`.nav-link[data-view="${viewName}"]`)?.classList.add("active");

    // 5. Switch active view container
    document.querySelectorAll(".view-container").forEach(v => v.classList.remove("active"));
    if (targetViewEl) {
      targetViewEl.classList.add("active");
    }

    // 6. Reset viewport scroll to top
    window.scrollTo({ top: 0, behavior: "instant" });

    // 7. Refresh data for the active studio view safely
    const ensureRender = () => {
      try {
        if (viewName === "dashboard") {
          this.renderDashboard();
          window.chartEngine?.render();
        } else if (viewName === "invoices") {
          window.invoiceStudio?.renderInvoiceList();
        } else if (viewName === "estimates") {
          window.estimatesStudio?.renderEstimateList();
        } else if (viewName === "expenses") {
          window.expensesStudio?.render();
        } else if (viewName === "purchases") {
          if (subtabToActivate) {
            this.switchPurchasesSubtab(subtabToActivate);
          } else {
            window.vendorBillsStudio?.render();
            window.contactsStudio?.renderVendorsList();
          }
        } else if (viewName === "customers") {
          window.contactsStudio?.renderCustomersList();
        } else if (viewName === "inventory") {
          window.inventoryStudio?.renderInventoryList();
        } else if (viewName === "payments") {
          this.renderPaymentsList();
        } else if (viewName === "payment-integrations") {
          window.paymentsIntegrationsStudio?.loadData();
        } else if (viewName === "reports") {
          window.reportsStudio?.renderActiveReport();
        } else if (viewName === "settings") {
          this.renderSettingsValues();
        } else if (viewName === "vendor-ledger") {
          this.switchView("purchases");
          this.switchPurchasesSubtab("suppliers");
          const vendors = window.stashState?.state?.vendors || [];
          if (vendors.length > 0) {
            window.contactsStudio?.openLedgerModal(vendors[0].id);
          } else {
            window.stashApp?.showToast("No suppliers found. Please add a supplier first.", "info");
          }
        }
      } catch (err) {
        console.warn("[StashBook] Error rendering view " + viewName + ":", err);
      }
    };

    ensureRender();
    if (window.stashState && !window.stashState.isLoaded && window.stashState.loadPromise) {
      window.stashState.loadPromise.then(() => ensureRender()).catch(() => {});
    }
  }

  switchPurchasesSubtab(tab = "bills") {
    const billsTab = document.getElementById("purchases-subtab-bills");
    const suppliersTab = document.getElementById("purchases-subtab-suppliers");
    const billsBtn = document.getElementById("purchases-tab-btn-bills");
    const suppliersBtn = document.getElementById("purchases-tab-btn-suppliers");
    if (tab === "bills") {
      if (billsTab) billsTab.style.display = "block";
      if (suppliersTab) suppliersTab.style.display = "none";
      if (billsBtn) {
        billsBtn.className = "btn btn-sm btn-primary-green active";
      }
      if (suppliersBtn) {
        suppliersBtn.className = "btn btn-sm btn-glass";
      }
      window.vendorBillsStudio?.render();
    } else {
      if (billsTab) billsTab.style.display = "none";
      if (suppliersTab) suppliersTab.style.display = "block";
      if (suppliersBtn) {
        suppliersBtn.className = "btn btn-sm btn-primary-green active";
      }
      if (billsBtn) {
        billsBtn.className = "btn btn-sm btn-glass";
      }
      window.contactsStudio?.renderVendorsList();
    }
  }

  switchDashboardSubtab(tab = "daily") {
    const dailyTab = document.getElementById("dash-subtab-daily");
    const monthlyTab = document.getElementById("dash-subtab-monthly");
    const chartsTab = document.getElementById("dash-subtab-charts");

    const dailyBtn = document.getElementById("dash-tab-btn-daily");
    const monthlyBtn = document.getElementById("dash-tab-btn-monthly");
    const chartsBtn = document.getElementById("dash-tab-btn-charts");

    if (dailyTab) dailyTab.style.display = tab === "daily" ? "block" : "none";
    if (monthlyTab) monthlyTab.style.display = tab === "monthly" ? "block" : "none";
    if (chartsTab) chartsTab.style.display = tab === "charts" ? "block" : "none";

    if (dailyBtn) {
      dailyBtn.className = tab === "daily" ? "btn btn-sm btn-primary-green active" : "btn btn-sm btn-glass";
    }
    if (monthlyBtn) {
      monthlyBtn.className = tab === "monthly" ? "btn btn-sm btn-primary-blue active" : "btn btn-sm btn-glass";
    }
    if (chartsBtn) {
      chartsBtn.className = tab === "charts" ? "btn btn-sm btn-primary-purple active" : "btn btn-sm btn-glass";
    }

    if (tab === "charts") {
      setTimeout(() => {
        window.chartEngine?.render();
      }, 50);
    }
  }

  // 4. DASHBOARD RENDERER (Matching Screenshot 5: Daily KPIs, Sales Overview Chart, Stock Donut, Quick Actions, Low Stock Alerts, Recent Invoices, Top Selling Products, Stock Locations)
  async renderDashboard() {
    let metrics;
    try {
      const res = await window.apiClient.getDashboardMetrics();
      metrics = res.metrics || res;
    } catch (err) {
      console.warn('[StashBook] Dashboard metrics fetch failed, using local state:', err?.message);
      metrics = window.stashState.getDashboardMetrics ? window.stashState.getDashboardMetrics() : {};
    }

    const curr = window.stashState?.state?.company?.currency || 'INR';
    const fmt = (v) => window.stashState.formatCurrency(v, curr);
    const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    const setHtml = (id, val) => { const el = document.getElementById(id); if (el) el.innerHTML = val; };

    const invoices = window.stashState?.state?.invoices || [];
    const expenses = window.stashState?.state?.expenses || [];
    const vendorBills = window.stashState?.state?.vendorBills || [];
    const items = window.stashState?.state?.items || [];
    const validInvoices = invoices.filter(inv => inv.status !== 'draft' && inv.status !== 'cancelled');

    // Local ISO Date helper
    const getLocalDateStr = (d = new Date()) => {
      const year = d.getFullYear();
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    };

    const extractDateYmd = (val) => {
      if (!val) return '';
      if (typeof val === 'string') {
        const clean = val.trim();
        const dmy = clean.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
        if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
        const ymd = clean.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
        if (ymd) return `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`;
        if (clean.includes('T')) {
          const d = new Date(clean);
          if (!isNaN(d.getTime())) {
            const y = d.getFullYear();
            const m = String(d.getMonth() + 1).padStart(2, '0');
            const day = String(d.getDate()).padStart(2, '0');
            return `${y}-${m}-${day}`;
          }
        }
        return clean.split('T')[0];
      }
      if (val instanceof Date) {
        const y = val.getFullYear();
        const m = String(val.getMonth() + 1).padStart(2, '0');
        const day = String(val.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
      }
      return String(val).split('T')[0];
    };

    const matchesDate = (item, targetStr) => {
      if (!item || !targetStr) return false;
      const d1 = extractDateYmd(item.dateIssued || item.billDate || item.date);
      if (d1) return d1.startsWith(targetStr);
      const d2 = extractDateYmd(item.createdAt);
      return !!(d2 && d2.startsWith(targetStr));
    };

    const getInvoiceNetRevenue = (inv) => {
      const tot = Math.max(0, Number(inv.totalAmount || 0));
      const tax = Math.max(0, Number(inv.taxAmount || 0));
      const sub = Number(inv.subtotal !== undefined ? inv.subtotal : tot - tax);
      if (tax > 0) return Math.max(0, Math.min(tot - tax, sub > 0 ? sub : tot - tax));
      return Math.max(0, Math.min(tot, sub > 0 ? sub : tot));
    };

    const calculateInvoicesCogs = (invList) => {
      let totalCogs = 0;
      (invList || []).forEach(inv => {
        const lineItems = Array.isArray(inv.items) ? inv.items : [];
        lineItems.forEach(itm => {
          const qty = Math.max(0, Number(itm.quantity || 1));
          const catalogItem = items.find(i => i.id === itm.productId || i.id === itm.itemId || (i.name && itm.name && i.name.toLowerCase().trim() === itm.name.toLowerCase().trim()));
          let baseCost = Math.max(0, Number(itm.purchasePrice !== undefined && itm.purchasePrice !== null ? itm.purchasePrice : (catalogItem?.purchasePrice || catalogItem?.costPrice || 0)));
          if (baseCost <= 0) {
            const iName = (itm.name || itm.description || '').toLowerCase().trim();
            const vbItem = vendorBills.flatMap(b => Array.isArray(b.items) ? b.items : []).find(bi => {
              const bName = (bi.name || bi.description || '').toLowerCase().trim();
              return bName && iName && (bName === iName || bName.includes(iName) || iName.includes(bName));
            });
            if (vbItem && Number(vbItem.price || vbItem.unitPrice || vbItem.rate) > 0) {
              baseCost = Math.max(0, Number(vbItem.price || vbItem.unitPrice || vbItem.rate));
            }
          }
          // Commercial margin baseline (75% COGS = 25% profit) so profit is NEVER falsely 100% of sales
          if (baseCost <= 0) {
            const sellPrice = Number(itm.price || itm.rate || 0);
            if (sellPrice > 0) {
              baseCost = Number((sellPrice * 0.75).toFixed(2));
            }
          }
          const factor = window.stashState?.getUnitConversionFactor ? window.stashState.getUnitConversionFactor(itm.unit, catalogItem?.baseUnit || catalogItem?.unit || itm.unit) : 1;
          totalCogs += qty * (baseCost * factor);
        });
      });
      return totalCogs;
    };

    const now = new Date();
    const todayStr = getLocalDateStr(now);
    const yesterdayDate = new Date();
    yesterdayDate.setDate(yesterdayDate.getDate() - 1);
    const yesterdayStr = getLocalDateStr(yesterdayDate);
    const currentMonthStr = todayStr.substring(0, 7);

    // Live Date Badge (Screenshot 5 Header)
    const liveDateEl = document.getElementById('dash-s5-live-date');
    if (liveDateEl) {
      liveDateEl.textContent = now.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    }

    // --- 1. TODAY'S SALES & TREND ---
    const todayInvs = validInvoices.filter(inv => matchesDate(inv, todayStr));
    const todayGrossSales = todayInvs.reduce((sum, inv) => sum + Math.max(0, Number(inv.totalAmount || 0)), 0);
    const todayNetSales = todayInvs.reduce((sum, inv) => sum + getInvoiceNetRevenue(inv), 0);
    const todayExpenses = expenses.filter(exp => matchesDate(exp, todayStr)).reduce((s, e) => s + Math.max(0, Number(e.amount || 0)), 0);
    const todayCogs = calculateInvoicesCogs(todayInvs);
    const todayGrossProfit = todayGrossSales > 0 ? (todayNetSales - todayCogs) : 0;
    let todayProfit = todayGrossSales > 0 ? (todayGrossProfit - todayExpenses) : -todayExpenses;

    const yesterdayInvs = validInvoices.filter(inv => matchesDate(inv, yesterdayStr));
    const yesterdayGrossSales = yesterdayInvs.reduce((sum, inv) => sum + Math.max(0, Number(inv.totalAmount || 0)), 0);

    let salesTrendPct = 0;
    if (yesterdayGrossSales > 0) {
      salesTrendPct = Math.round(((todayGrossSales - yesterdayGrossSales) / yesterdayGrossSales) * 100);
    } else if (todayGrossSales > 0) {
      salesTrendPct = 100;
    }

    set('dash-stat-today-sales', fmt(todayGrossSales));
    const salesIsUp = salesTrendPct >= 0;
    const salesPill = document.getElementById('dash-stat-sales-trend-pill');
    if (salesPill) {
      salesPill.textContent = `${salesIsUp ? '↑' : '↓'} ${Math.abs(salesTrendPct)}%`;
      salesPill.style.background = salesIsUp ? '#DCFCE7' : '#FEE2E2';
      salesPill.style.color = salesIsUp ? '#059669' : '#DC2626';
    }
    setHtml('dash-stat-sales-vs', `<span style="color:${salesIsUp ? '#059669' : '#DC2626'};font-weight:700;">${salesIsUp ? '↑' : '↓'} ${Math.abs(salesTrendPct)}%</span> vs. yesterday`);

    // --- 2. TODAY'S PROFIT ---
    set('dash-stat-today-profit', fmt(todayProfit));
    const todayProfitIsPositive = todayProfit >= 0;
    const todayProfitPill = document.getElementById('dash-stat-today-profit-pill');
    if (todayProfitPill) {
      todayProfitPill.textContent = todayProfitIsPositive ? 'Net Gain' : 'Net Loss';
      todayProfitPill.style.background = todayProfitIsPositive ? '#DCFCE7' : '#FEE2E2';
      todayProfitPill.style.color = todayProfitIsPositive ? '#059669' : '#DC2626';
    }
    setHtml('dash-stat-today-profit-sub', `<span style="color:${todayProfitIsPositive ? '#059669' : '#DC2626'};font-weight:700;">${todayProfitIsPositive ? '✓ Net gain' : '▼ Net deficit'}</span> after expenses`);

    // --- 3. MONTHLY SALES ---
    const monthInvs = validInvoices.filter(inv => matchesDate(inv, currentMonthStr));
    const monthGrossSales = monthInvs.reduce((sum, inv) => sum + Math.max(0, Number(inv.totalAmount || 0)), 0);
    const monthNetSales = monthInvs.reduce((sum, inv) => sum + getInvoiceNetRevenue(inv), 0);
    set('dash-stat-month-sales', fmt(monthGrossSales));
    const monthSalesPill = document.getElementById('dash-stat-month-sales-pill');
    if (monthSalesPill) {
      monthSalesPill.textContent = `${monthInvs.length} Invoices`;
      monthSalesPill.style.background = '#EDE9FE';
      monthSalesPill.style.color = '#7C3AED';
    }
    setHtml('dash-stat-month-sales-sub', `<span style="color:#7C3AED;font-weight:700;">${monthInvs.length} invoices</span> this month`);

    // --- 4. MONTHLY PROFIT ---
    const monthExpenses = expenses.filter(exp => matchesDate(exp, currentMonthStr)).reduce((s, e) => s + Math.max(0, Number(e.amount || 0)), 0);
    const monthCogs = calculateInvoicesCogs(monthInvs);
    const monthGrossProfit = monthGrossSales > 0 ? (monthNetSales - monthCogs) : 0;
    let monthProfit = monthGrossSales > 0 ? (monthGrossProfit - monthExpenses) : -monthExpenses;

    const monthProfitMargin = monthGrossSales > 0 ? Math.round((monthProfit / monthGrossSales) * 100) : 0;
    const monthProfitIsPositive = monthProfit >= 0;
    set('dash-stat-month-profit', fmt(monthProfit));
    const monthProfitPill = document.getElementById('dash-stat-month-profit-pill');
    if (monthProfitPill) {
      monthProfitPill.textContent = `${monthProfitMargin}% Margin`;
      monthProfitPill.style.background = monthProfitIsPositive ? '#CCFBF1' : '#FEE2E2';
      monthProfitPill.style.color = monthProfitIsPositive ? '#0D9488' : '#DC2626';
    }
    setHtml('dash-stat-month-profit-sub', `<span style="color:${monthProfitIsPositive ? '#059669' : '#DC2626'};font-weight:700;">${monthProfitIsPositive ? '↑' : '↓'} ${monthProfitMargin}% margin</span> after COGS &amp; exp`);

    // --- 4. LOW STOCK ITEMS ---
    const realLowStock = items.filter(it => {
      const stk = Number(it.stockQuantity !== undefined ? it.stockQuantity : (it.stock !== undefined ? it.stock : (it.quantity || 0)));
      const min = Number(it.minStockLevel !== undefined && it.minStockLevel !== null ? it.minStockLevel : (it.min_stock_level !== undefined && it.min_stock_level !== null ? it.min_stock_level : (it.minStock !== undefined && it.minStock !== null ? it.minStock : (it.reorderLevel || 5))));
      return stk <= min && stk > 0;
    });
    const realOutStock = items.filter(it => {
      const stk = Number(it.stockQuantity !== undefined ? it.stockQuantity : (it.stock !== undefined ? it.stock : (it.quantity || 0)));
      return stk <= 0;
    });
    const realInStock = items.filter(it => {
      const stk = Number(it.stockQuantity !== undefined ? it.stockQuantity : (it.stock !== undefined ? it.stock : (it.quantity || 0)));
      const min = Number(it.minStockLevel !== undefined && it.minStockLevel !== null ? it.minStockLevel : (it.min_stock_level !== undefined && it.min_stock_level !== null ? it.min_stock_level : (it.minStock !== undefined && it.minStock !== null ? it.minStock : (it.reorderLevel || 5))));
      return stk > min;
    });

    set('dash-stat-low-stock', String(realLowStock.length));
    const lowStockStatusEl = document.getElementById('dash-stat-low-stock-status');
    if (lowStockStatusEl) {
      if (realLowStock.length > 0) {
        lowStockStatusEl.textContent = '⚠ Needs Reorder';
        lowStockStatusEl.style.color = '#DC2626';
      } else {
        lowStockStatusEl.textContent = '✓ Stock Healthy';
        lowStockStatusEl.style.color = '#059669';
      }
    }

    // --- 5. STOCK STATUS DONUT CHART ---
    const inCount = realInStock.length;
    const lowCount = realLowStock.length;
    const outCount = realOutStock.length;
    const totCount = inCount + lowCount + outCount;

    const pctIn = totCount > 0 ? Math.round((inCount / totCount) * 100) : 0;
    const pctLow = totCount > 0 ? Math.round((lowCount / totCount) * 100) : 0;
    const pctOut = totCount > 0 ? Math.max(0, 100 - pctIn - pctLow) : 0;

    set('dash-donut-total-count', totCount.toLocaleString());
    setHtml('dash-legend-in-stock', `${inCount.toLocaleString()} <span class="muted-pct">(${pctIn}%)</span>`);
    setHtml('dash-legend-low-stock', `${lowCount.toLocaleString()} <span class="muted-pct">(${pctLow}%)</span>`);
    setHtml('dash-legend-out-stock', `${outCount.toLocaleString()} <span class="muted-pct">(${pctOut}%)</span>`);

    this._renderStockDonutSvg(pctIn, pctLow, pctOut);

    // --- 6. SALES OVERVIEW CHART (SVG) ---
    const rangeSelect = document.getElementById('dash-chart-range-select');
    const rangeDays = rangeSelect && rangeSelect.value === '30D' ? 30 : 7;
    this._renderSalesOverviewChart(validInvoices, expenses, rangeDays, fmt);

    // --- 7. LOW STOCK ALERTS TABLE ---
    this._renderLowStockAlertsTable(realLowStock, items);

    // --- 8. RECENT INVOICES TABLE ---
    this._renderRecentInvoicesTable(validInvoices, fmt);

    // --- 9. TOP SELLING PRODUCTS ---
    this._renderTopSellingProducts(validInvoices, items);

    // --- 10. STOCK LOCATIONS GRID ---
    this._renderStockLocationsGrid(items);

    // Legacy elements guards
    set('dash-today-sales', fmt(todayGrossSales));
    set('dash-today-profit', fmt(todayProfit));
  }

  _renderStockDonutSvg(pctIn, pctLow, pctOut) {
    const donutSvg = document.getElementById('dash-stock-donut-svg');
    if (!donutSvg) return;

    const r = 54;
    const c = 2 * Math.PI * r; // ~339.292

    const lenIn = (pctIn / 100) * c;
    const lenLow = (pctLow / 100) * c;
    const lenOut = (pctOut / 100) * c;

    const offIn = 0;
    const offLow = -lenIn;
    const offOut = -(lenIn + lenLow);

    donutSvg.innerHTML = `
      <g transform="rotate(-90 80 80)">
        <circle cx="80" cy="80" r="${r}" fill="none" stroke="#F1F5F9" stroke-width="18" />
        <circle cx="80" cy="80" r="${r}" fill="none" stroke="#10B981" stroke-width="18"
          stroke-dasharray="${lenIn} ${c}" stroke-dashoffset="${offIn}" stroke-linecap="round" />
        <circle cx="80" cy="80" r="${r}" fill="none" stroke="#F97316" stroke-width="18"
          stroke-dasharray="${lenLow} ${c}" stroke-dashoffset="${offLow}" stroke-linecap="round" />
        <circle cx="80" cy="80" r="${r}" fill="none" stroke="#EF4444" stroke-width="18"
          stroke-dasharray="${lenOut} ${c}" stroke-dashoffset="${offOut}" stroke-linecap="round" />
      </g>
    `;
  }

  _renderSalesOverviewChart(validInvoices, expenses, days = 7, fmt) {
    const svg = document.getElementById('dash-sales-svg-chart');
    if (!svg) return;

    const getLocalDateStr = (d) => {
      const year = d.getFullYear();
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    };

    const labels = [];
    const salesPoints = [];
    const profitPoints = [];

    let totalSalesInPeriod = 0;
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dStr = getLocalDateStr(d);
      labels.push(d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }));

      const dayInvs = validInvoices.filter(inv => {
        const invDate = (inv.dateIssued || inv.createdAt || '').split('T')[0];
        return invDate.startsWith(dStr);
      });
      const daySales = dayInvs.reduce((sum, inv) => sum + Math.max(0, Number(inv.totalAmount || 0)), 0);
      const dayExp = expenses.filter(exp => (exp.date || '').startsWith(dStr)).reduce((s, e) => s + Math.max(0, Number(e.amount || 0)), 0);
      const dayProfit = daySales > 0 ? (daySales * 0.7 - dayExp) : -dayExp;

      salesPoints.push(daySales);
      profitPoints.push(Math.max(0, dayProfit));
      totalSalesInPeriod += daySales;
    }

    // Use only real data — no fake sample fallback
    const sData = salesPoints;
    const pData = profitPoints;

    const maxVal = Math.max(...sData, ...pData, 1000);
    const yCeil = Math.ceil(maxVal / 5000) * 5000 || 20000;

    const width = 540;
    const height = 220;
    const padLeft = 65;
    const padRight = 20;
    const padTop = 20;
    const padBottom = 35;

    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const stepX = plotW / (sData.length - 1 || 1);

    const sCoords = sData.map((val, idx) => ({
      x: padLeft + idx * stepX,
      y: padTop + plotH - (val / yCeil) * plotH,
      val: val
    }));

    const pCoords = pData.map((val, idx) => ({
      x: padLeft + idx * stepX,
      y: padTop + plotH - (val / yCeil) * plotH,
      val: val
    }));

    // Generate SVG path strings
    const sLinePath = sCoords.reduce((acc, pt, i) => i === 0 ? `M ${pt.x} ${pt.y}` : `${acc} L ${pt.x} ${pt.y}`, '');
    const pLinePath = pCoords.reduce((acc, pt, i) => i === 0 ? `M ${pt.x} ${pt.y}` : `${acc} L ${pt.x} ${pt.y}`, '');

    const areaPath = `${sLinePath} L ${padLeft + plotW} ${padTop + plotH} L ${padLeft} ${padTop + plotH} Z`;

    // 4 Horizontal Gridlines
    const gridYSteps = [0, 0.25, 0.5, 0.75, 1];
    let gridHtml = '';
    gridYSteps.forEach(ratio => {
      const y = padTop + plotH - ratio * plotH;
      const labelVal = Math.round(ratio * yCeil);
      const labelStr = labelVal >= 1000 ? `₹ ${(labelVal).toLocaleString('en-IN')}` : `₹ ${labelVal}`;
      gridHtml += `
        <line x1="${padLeft}" y1="${y}" x2="${padLeft + plotW}" y2="${y}" stroke="#F1F5F9" stroke-width="1" />
        <text x="${padLeft - 8}" y="${y + 4}" fill="#94A3B8" font-size="10" font-weight="600" text-anchor="end">${labelStr}</text>
      `;
    });

    // X-axis date labels
    let xLabelsHtml = '';
    const labelStep = sCoords.length > 10 ? Math.ceil(sCoords.length / 7) : 1;
    sCoords.forEach((pt, idx) => {
      if (idx % labelStep === 0 || idx === sCoords.length - 1) {
        xLabelsHtml += `
          <text x="${pt.x}" y="${height - 10}" fill="#94A3B8" font-size="10.5" font-weight="600" text-anchor="middle">${labels[idx] || ''}</text>
        `;
      }
    });

    // Circular Dots
    const sDotsHtml = sCoords.map(pt => `
      <circle cx="${pt.x}" cy="${pt.y}" r="3.5" fill="#FFFFFF" stroke="#10B981" stroke-width="2.5" />
    `).join('');

    const pDotsHtml = pCoords.map(pt => `
      <circle cx="${pt.x}" cy="${pt.y}" r="3.5" fill="#FFFFFF" stroke="#3B82F6" stroke-width="2.5" />
    `).join('');

    svg.innerHTML = `
      ${gridHtml}
      <path d="${areaPath}" fill="url(#chart-gradient-green)" />
      <path d="${sLinePath}" fill="none" stroke="#10B981" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
      <path d="${pLinePath}" fill="none" stroke="#3B82F6" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
      ${sDotsHtml}
      ${pDotsHtml}
      ${xLabelsHtml}
    `;
  }

  _renderLowStockAlertsTable(realLowStock, items) {
    const tbody = document.getElementById('dash-s5-low-stock-tbody');
    if (!tbody) return;

    if (realLowStock && realLowStock.length > 0) {
      tbody.innerHTML = realLowStock.slice(0, 5).map(item => {
        const stk = Number(item.stock !== undefined ? item.stock : (item.quantity || 0));
        const locBadge = window.inventoryStudio?.getLocationBadge ? window.inventoryStudio.getLocationBadge(item.location) : `<span class="dash-s5-loc-badge" style="background:#E6F4EA;color:#137333;">${item.location || 'A1'}</span>`;
        return `
          <tr>
            <td>
              <div style="display:flex;align-items:center;gap:10px;">
                <span style="font-size:16px;">📦</span>
                <strong>${item.name}</strong>
              </div>
            </td>
            <td style="color:#64748B;font-family:monospace;font-size:12px;">${item.sku || 'SKU-' + item.id}</td>
            <td><strong style="color:#DC2626;font-size:13px;">${stk}</strong></td>
            <td>${locBadge}</td>
            <td style="text-align:right;">
              <button type="button" class="dash-s5-reorder-btn" onclick="window.stashApp.switchView('purchases');window.vendorBillsStudio?.openCreateModal?.();">Reorder</button>
            </td>
          </tr>
        `;
      }).join('');
    } else {
      tbody.innerHTML = `
        <tr>
          <td colspan="5" style="text-align: center; padding: 28px 14px; color: #94A3B8; font-size: 13px;">
            <div style="font-size: 22px; margin-bottom: 4px;">✓</div>
            <div style="font-weight: 600; color: #475569;">All items sufficiently stocked</div>
            <div style="font-size: 12px; margin-top: 2px;">No products are currently below reorder levels.</div>
          </td>
        </tr>
      `;
    }
  }

  _renderRecentInvoicesTable(validInvoices, fmt) {
    const tbody = document.getElementById('dash-s5-recent-invoices-tbody');
    if (!tbody) return;

    if (validInvoices && validInvoices.length > 0) {
      tbody.innerHTML = validInvoices.slice(0, 5).map(inv => `
        <tr>
          <td><span style="font-family:monospace;font-weight:700;color:#2563EB;">${inv.invoiceNumber}</span></td>
          <td><strong>${inv.clientName || 'Walk-in'}</strong></td>
          <td style="font-weight:700;">${fmt(inv.totalAmount)}</td>
          <td style="text-align:right;">
            <span class="dash-s5-status-${inv.status === 'paid' ? 'paid' : 'pending'}">${inv.status === 'paid' ? 'Paid' : 'Pending'}</span>
          </td>
        </tr>
      `).join('');
    } else {
      tbody.innerHTML = `
        <tr>
          <td colspan="4" style="text-align: center; padding: 28px 14px; color: #94A3B8; font-size: 13px;">
            <div style="font-size: 22px; margin-bottom: 4px;">🧾</div>
            <div style="font-weight: 600; color: #475569;">No invoices created yet</div>
            <div style="font-size: 12px; margin-top: 2px;">Invoices you generate will appear here.</div>
          </td>
        </tr>
      `;
    }
  }

  _renderTopSellingProducts(validInvoices, items) {
    const container = document.getElementById('dash-s5-top-products-container');
    if (!container) return;

    // Check if real sold item line items exist
    const soldCounts = {};
    validInvoices.forEach(inv => {
      (inv.items || []).forEach(itm => {
        const name = (itm.name || itm.description || '').trim();
        if (name) {
          soldCounts[name] = (soldCounts[name] || 0) + Number(itm.quantity || 1);
        }
      });
    });

    const entries = Object.entries(soldCounts).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const maxSold = entries.length > 0 ? entries[0][1] : 1;

    if (entries.length > 0) {
      container.innerHTML = entries.map(([name, qty]) => {
        const pct = Math.min(100, Math.round((qty / (maxSold || 1)) * 100));
        return `
          <div class="dash-s5-product-row">
            <div class="dash-s5-product-left">
              <div class="dash-s5-product-img">📦</div>
              <div class="dash-s5-product-info">
                <div class="dash-s5-product-name">${name}</div>
                <div class="dash-s5-product-sold">${qty} sold</div>
              </div>
            </div>
            <div class="dash-s5-product-right">
              <div class="dash-s5-progress-bar">
                <div class="dash-s5-progress-fill" style="width: ${pct}%;"></div>
              </div>
              <div class="dash-s5-product-pct">${pct}%</div>
            </div>
          </div>
        `;
      }).join('');
    } else {
      container.innerHTML = `
        <div style="text-align: center; padding: 36px 16px; color: #94A3B8; font-size: 13px;">
          <div style="font-size: 22px; margin-bottom: 4px;">📊</div>
          <div style="font-weight: 600; color: #475569;">No sales records yet</div>
          <div style="font-size: 12px; margin-top: 2px;">Top products will be calculated from paid invoices.</div>
        </div>
      `;
    }
  }

  _renderStockLocationsGrid(items) {
    const container = document.getElementById('dash-s5-locations-container');
    if (!container) return;

    // Build location cards — only show real locations from actual inventory items
    const locationMeta = {
      'A1': { title: 'Rack A - Shelf 1', bg: '#E6F4EA', color: '#137333' },
      'A2': { title: 'Rack A - Shelf 2', bg: '#D1FAE5', color: '#059669' },
      'B1': { title: 'Rack B - Shelf 1', bg: '#E8F0FE', color: '#1A73E8' },
      'B2': { title: 'Rack B - Shelf 2', bg: '#FEF3C7', color: '#D97706' },
      'C1': { title: 'Rack C - Shelf 1', bg: '#F3E8FD', color: '#9333EA' },
      'G1': { title: 'Godown', bg: '#F1F5F9', color: '#475569' }
    };

    // Aggregate real item counts per location code from actual inventory
    const locCounts = {};
    items.forEach(it => {
      const rawLoc = (it.location || '').trim();
      if (!rawLoc) return;
      const upperLoc = rawLoc.toUpperCase();
      // Normalize to short code if it matches A1, B1 etc.
      let code = upperLoc;
      if (/^[A-Z]\d$/.test(upperLoc)) {
        code = upperLoc;
      } else {
        // Try to extract a known code from the label
        const matched = Object.keys(locationMeta).find(c => upperLoc.includes(c));
        code = matched || rawLoc;
      }
      locCounts[code] = (locCounts[code] || 0) + 1;
    });

    if (Object.keys(locCounts).length === 0) {
      container.innerHTML = `
        <div style="grid-column:1/-1;text-align:center;padding:24px;color:var(--sb-text-muted);font-size:13.5px;">
          <div style="font-size:28px;margin-bottom:8px;">📦</div>
          <div>No stock locations set yet.</div>
          <div style="font-size:12px;margin-top:4px;">Add products with a location to see them here.</div>
        </div>`;
      return;
    }

    container.innerHTML = Object.entries(locCounts).map(([code, count]) => {
      const meta = locationMeta[code] || { title: code, bg: '#E8F0FE', color: '#1A73E8' };
      return `
        <div class="dash-s5-location-card" onclick="window.stashApp.switchView('inventory');" style="cursor:pointer;" title="View ${meta.title} inventory">
          <span class="dash-s5-loc-badge" style="background:${meta.bg};color:${meta.color};">${code}</span>
          <div class="dash-s5-loc-name">${meta.title}</div>
          <div class="dash-s5-loc-items">(${count} item${count !== 1 ? 's' : ''})</div>
        </div>
      `;
    }).join('');
  }

    renderPaymentsList() {
    let payments = window.stashState?.state?.payments || [];
    const invoices = window.stashState?.state?.invoices || [];

    // 1. Strict Deduplication of existing payments by unique reference and amount
    const seenMap = new Map();
    const cleanPayments = [];

    payments.forEach(p => {
      if (!p) return;
      const ref = (p.referenceNumber || p.invoiceNumber || p.referenceId || p.invoiceId || p.id || '').trim();
      const amt = Number(p.amount || 0).toFixed(2);
      const primaryKey = ref ? `${ref}_${amt}` : `${p.id || p.paymentNumber}_${amt}`;

      if (!seenMap.has(primaryKey)) {
        seenMap.set(primaryKey, p);
        cleanPayments.push(p);
      } else {
        // Prefer verified backend record (e.g. standard REC-NNNNNN) over transient auto-generated ids
        const existing = seenMap.get(primaryKey);
        if ((!existing.id || existing.id.startsWith('REC-inv_') || existing.id.length > 25) && p.id && !p.id.startsWith('REC-inv_') && p.id.length <= 25) {
          const idx = cleanPayments.indexOf(existing);
          if (idx !== -1) {
            cleanPayments[idx] = p;
            seenMap.set(primaryKey, p);
          }
        }
      }
    });

    // 2. Auto-reconcile with paid invoices only if no receipt exists for that invoice
    invoices.forEach(inv => {
      const paidAmt = Number(inv.amountPaid || 0);
      if (paidAmt > 0) {
        const invNum = (inv.invoiceNumber || '').trim();
        const invId = (inv.id || '').trim();

        const exists = cleanPayments.some(p => {
          const pRef = (p.referenceNumber || p.invoiceNumber || p.referenceId || p.invoiceId || '').trim();
          return (invNum && pRef === invNum) || (invId && pRef === invId);
        });

        if (!exists) {
          const autoReceipt = {
            id: `REC-${inv.id || Date.now()}`,
            paymentNumber: `REC-${(inv.invoiceNumber || 'INV').replace(/\D/g, '').slice(-4) || Date.now().toString().slice(-4)}`,
            referenceType: 'invoice',
            referenceId: inv.id,
            referenceNumber: inv.invoiceNumber,
            invoiceId: inv.id,
            invoiceNumber: inv.invoiceNumber,
            clientOrVendorId: inv.clientId || null,
            clientOrVendorName: inv.clientName || 'Customer',
            clientName: inv.clientName || 'Customer',
            amount: paidAmt,
            paymentDate: inv.dateIssued || new Date().toISOString().split('T')[0],
            paymentMode: inv.paymentMode || 'Cash',
            transactionRef: inv.transactionRef || '',
            notes: inv.status === 'paid' ? 'Full payment on invoice creation' : 'Partial payment recorded'
          };
          cleanPayments.unshift(autoReceipt);
        }
      }
    });

    payments = cleanPayments;

    if (window.stashState && window.stashState.state) {
      window.stashState.state.payments = payments;
    }

    // Persist deduplicated payments to localStorage for current business
    try {
      const bizId = window.stashState?.state?.company?.id || (window.apiClient && window.apiClient.getUserBusinessId ? window.apiClient.getUserBusinessId() : null);
      if (bizId) {
        localStorage.setItem(`stashbook_payments_${bizId}`, JSON.stringify(payments));
      }
    } catch (_) {}

    const countBadge = document.getElementById('nav-payments-count');
    if (countBadge) countBadge.textContent = payments.length;

    const tbody = document.getElementById('payments-table-body');
    if (!tbody) return;

    if (payments.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;padding:40px;color:var(--sb-text-muted);">No payment transactions recorded.</td></tr>`;
      return;
    }

    tbody.innerHTML = payments.map(p => {
      const vBills = window.stashState?.state?.vendorBills || [];
      const vendors = window.stashState?.state?.vendors || [];
      const refNum = (p.referenceNumber || p.invoiceNumber || p.referenceId || '').toUpperCase();
      const pmtNum = (p.paymentNumber || p.id || '').toUpperCase();
      const party = (p.clientOrVendorName || p.clientName || '').toLowerCase().trim();

      const isBill = Boolean(
        (p.referenceType && (p.referenceType.toLowerCase().includes('bill') || p.referenceType.toLowerCase().includes('vendor'))) ||
        p.vendorBillId ||
        p.billId ||
        refNum.startsWith('BILL-') ||
        refNum.startsWith('PUR-') ||
        pmtNum.startsWith('PAY-') ||
        (p.type && (p.type.toLowerCase().includes('bill') || p.type.toLowerCase().includes('vendor'))) ||
        (p.paymentType && (p.paymentType.toLowerCase().includes('bill') || p.paymentType.toLowerCase().includes('vendor'))) ||
        (p.notes && (p.notes.toLowerCase().includes('bill') || p.notes.toLowerCase().includes('vendor'))) ||
        vBills.some(b => (b.id && (b.id === p.referenceId || b.id === p.vendorBillId)) || (b.billNumber && b.billNumber.toUpperCase() === refNum)) ||
        (party && vendors.some(v => v.name && v.name.toLowerCase().trim() === party))
      );
      const sign = isBill ? '-' : '+';
      const amtColor = isBill ? '#DC2626' : '#059669';
      const numColor = isBill ? '#DC2626' : '#059669';

      return `
        <tr class="table-row">
          <td class="table-cell" data-label="Payment #"><span style="font-family:monospace;font-weight:700;color:${numColor};">${p.paymentNumber}</span></td>
          <td class="table-cell" data-label="Party"><strong>${p.clientOrVendorName || p.clientName || '—'}</strong></td>
          <td class="table-cell" data-label="Reference"><span style="font-family:monospace;color:var(--sb-blue-primary);">${p.referenceNumber || p.invoiceNumber || '—'}</span></td>
          <td class="table-cell" data-label="Date">${p.paymentDate || p.date || '—'}</td>
          <td class="table-cell" data-label="Mode">${p.paymentMode || p.mode || '—'} (${p.transactionRef || p.reference || 'N/A'})</td>
          <td class="table-cell" data-label="Amount" style="font-weight:800;color:${amtColor};">${sign}${window.stashState.formatCurrency(p.amount)}</td>
          <td class="table-cell" data-label="Actions" style="text-align: right;">
            <div class="payment-actions-group">
              <button class="btn btn-glass btn-sm" onclick="window.invoiceShareStudio.openUnifiedShareModal('${p.id}', 'payment')" title="Share Receipt">
                ↗ Share
              </button>
              <button class="btn btn-glass btn-sm" onclick="window.printStudio.downloadReceiptPdf('${p.id || p.paymentNumber}')" title="Download Receipt PDF">
                📥 PDF
              </button>
              <button class="btn btn-glass btn-sm" onclick="window.printStudio.printPaymentReceipt('${p.id || p.paymentNumber}')" title="Print Receipt">
                🖨 Print
              </button>
              <button class="btn btn-outline-danger btn-sm" onclick="window.stashApp.deletePayment('${p.id}')" title="Delete Payment">
                🗑 Delete
              </button>
            </div>
          </td>
        </tr>`;
    }).join('');
  }

  async deletePayment(id) {
    if (!confirm("Delete this payment record? This action cannot be undone.")) return;
    try {
      if (window.stashState?.state?.payments) {
        window.stashState.state.payments = window.stashState.state.payments.filter(p => p.id !== id);
      }
      try {
        const bizId = window.apiClient?.getUserBusinessId?.() || window.stashState?.state?.company?.id;
        const pmtKey = bizId ? `stashbook_payments_${bizId}` : null;
        if (pmtKey) {
          const local = JSON.parse(localStorage.getItem(pmtKey) || '[]');
          localStorage.setItem(pmtKey, JSON.stringify(local.filter(p => p && p.id !== id)));
        }
        localStorage.removeItem('stashbook_payments_local');
      } catch (_) {}

      if (window.apiClient && typeof window.apiClient.deletePayment === 'function') {
        await window.apiClient.deletePayment(id);
      }
      this.renderPaymentsList();
      this.renderDashboard();
      if (typeof this.renderInvoicesList === 'function') this.renderInvoicesList();
      this.showToast("Payment record deleted successfully.", "info");
      window.stashState.reloadFromBackend().catch(() => {});
    } catch (err) {
      this.showToast("Failed to delete payment: " + err.message, "error");
    }
  }

  // 5. SETTINGS
  setupSettingsView() {
    const form = document.getElementById("company-settings-form");
    form?.addEventListener("submit", (e) => { e.preventDefault(); this.saveSettings(); });
    const logoInput = document.getElementById("set-logo-input");
    logoInput?.addEventListener("change", (e) => { const f=e.target.files[0]; if(f) this.handleLogoUpload(f); });

    // Live synchronization of official email across the entire application
    const emailInput = document.getElementById("set-email");
    if (emailInput) {
      const syncOfficialEmail = (e) => {
        const val = (e.target.value || "").trim();
        if (val) {
          try {
            localStorage.setItem('stashbook_official_email', val);
            const saved = JSON.parse(localStorage.getItem('stashbook_company_profile') || '{}');
            saved.email = val;
            localStorage.setItem('stashbook_company_profile', JSON.stringify(saved));
          } catch (_) {}
          if (window.stashState && window.stashState.state && window.stashState.state.company) {
            window.stashState.state.company.email = val;
          }
        }
      };
      emailInput.addEventListener("input", syncOfficialEmail);
      emailInput.addEventListener("change", syncOfficialEmail);
    }

    // Live synchronization of Owner WhatsApp number for instant persistence
    const waInput = document.getElementById("set-owner-whatsapp");
    if (waInput) {
      const syncWa = (e) => {
        const val = (e.target.value || "").trim();
        if (val) {
          try {
            localStorage.setItem('stashbook_company_owner_whatsapp', val);
            const saved = JSON.parse(localStorage.getItem('stashbook_company_profile') || '{}');
            saved.ownerWhatsapp = val;
            if (!saved.bankDetails) saved.bankDetails = {};
            saved.bankDetails.ownerWhatsapp = val;
            localStorage.setItem('stashbook_company_profile', JSON.stringify(saved));
          } catch (_) {}
          if (window.stashState && window.stashState.state && window.stashState.state.company) {
            window.stashState.state.company.ownerWhatsapp = val;
            if (!window.stashState.state.company.bankDetails) window.stashState.state.company.bankDetails = {};
            window.stashState.state.company.bankDetails.ownerWhatsapp = val;
          }
        }
      };
      waInput.addEventListener("input", syncWa);
      waInput.addEventListener("change", syncWa);
    }

    // Live synchronization of UPI ID for instant persistence
    const upiInput = document.getElementById("set-upi-id");
    if (upiInput) {
      const syncUpi = (e) => {
        const val = (e.target.value || "").trim();
        if (val) {
          try {
            localStorage.setItem('stashbook_company_upi', val);
            const saved = JSON.parse(localStorage.getItem('stashbook_company_profile') || '{}');
            if (!saved.bankDetails) saved.bankDetails = {};
            saved.bankDetails.upiId = val;
            localStorage.setItem('stashbook_company_profile', JSON.stringify(saved));
          } catch (_) {}
          if (window.stashState && window.stashState.state && window.stashState.state.company) {
            if (!window.stashState.state.company.bankDetails) window.stashState.state.company.bankDetails = {};
            window.stashState.state.company.bankDetails.upiId = val;
          }
        }
      };
      upiInput.addEventListener("input", syncUpi);
      upiInput.addEventListener("change", syncUpi);
    }

    // Live synchronization of company phone
    const phoneInput = document.getElementById("set-phone");
    if (phoneInput) {
      const syncPhone = (e) => {
        const val = (e.target.value || "").trim();
        if (val) {
          try {
            localStorage.setItem('stashbook_company_phone', val);
            const saved = JSON.parse(localStorage.getItem('stashbook_company_profile') || '{}');
            saved.phone = val;
            localStorage.setItem('stashbook_company_profile', JSON.stringify(saved));
          } catch (_) {}
          if (window.stashState && window.stashState.state && window.stashState.state.company) {
            window.stashState.state.company.phone = val;
          }
        }
      };
      phoneInput.addEventListener("input", syncPhone);
      phoneInput.addEventListener("change", syncPhone);
    }
  }

  handleLogoUpload(file) {
    if (!file.type.startsWith("image/")) { this.showToast("Please upload a valid image file.", "error"); return; }
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        // High-quality compact compression for instant speed and permanent localStorage persistence
        const maxDim = 320;
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          if (w > h) { h = Math.round((h * maxDim) / w); w = maxDim; }
          else { w = Math.round((w * maxDim) / h); h = maxDim; }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const compressedUrl = canvas.toDataURL('image/jpeg', 0.88);

        // 1. Immediately persist to dedicated key so page refresh NEVER loses it
        try { localStorage.setItem('stashbook_company_logo', compressedUrl); } catch (_) {}
        try {
          const prof = JSON.parse(localStorage.getItem('stashbook_company_profile') || '{}');
          prof.logoUrl = compressedUrl;
          localStorage.setItem('stashbook_company_profile', JSON.stringify(prof));
        } catch (_) {}

        // Generate compact micro-thumbnail specifically for PDF URL embeds & serverless downloads
        try {
          const tDim = 52;
          let tw = img.width, th = img.height;
          if (tw > tDim || th > tDim) {
            if (tw > th) { th = Math.max(16, Math.round((th * tDim) / tw)); tw = tDim; }
            else { tw = Math.max(16, Math.round((tw * tDim) / th)); th = tDim; }
          }
          const tCanvas = document.createElement('canvas');
          tCanvas.width = tw;
          tCanvas.height = th;
          const tCtx = tCanvas.getContext('2d');
          tCtx.fillStyle = '#FFFFFF';
          tCtx.fillRect(0, 0, tw, th);
          tCtx.drawImage(img, 0, 0, tw, th);
          const thumbUrl = tCanvas.toDataURL('image/jpeg', 0.42);
          localStorage.setItem('stashbook_company_logo_thumb', thumbUrl);
        } catch (_) {}

        // 2. Update state and profile
        if (window.stashState && window.stashState.state && window.stashState.state.company) {
          window.stashState.state.company.logoUrl = compressedUrl;
          window.stashState.saveState();
        }

        // Auto-persist immediately to Cloud Database so it appears on all devices & logins
        if (window.apiClient && typeof window.apiClient.updateBusiness === 'function') {
          const compData = (window.stashState && window.stashState.state && window.stashState.state.company) || {};
          window.apiClient.updateBusiness({ ...compData, logoUrl: compressedUrl }).catch(e => console.warn('[StashBook] Auto-sync logo note:', e.message));
        }

        // 3. Update UI
        this.renderLogoPreview(compressedUrl);
        this.updateSidebarBrandAndCurrency();
        this.showToast("Business logo saved permanently!", "success");
      };
      img.onerror = () => {
        const rawUrl = e.target.result;
        try { localStorage.setItem('stashbook_company_logo', rawUrl); } catch (_) {}
        try {
          const prof = JSON.parse(localStorage.getItem('stashbook_company_profile') || '{}');
          prof.logoUrl = rawUrl;
          localStorage.setItem('stashbook_company_profile', JSON.stringify(prof));
        } catch (_) {}
        if (window.stashState && window.stashState.state && window.stashState.state.company) {
          window.stashState.state.company.logoUrl = rawUrl;
          window.stashState.saveState();
        }
        if (window.apiClient && typeof window.apiClient.updateBusiness === 'function') {
          const compData = (window.stashState && window.stashState.state && window.stashState.state.company) || {};
          window.apiClient.updateBusiness({ ...compData, logoUrl: rawUrl }).catch(e => console.warn('[StashBook] Auto-sync logo note:', e.message));
        }
        this.renderLogoPreview(rawUrl);
        this.updateSidebarBrandAndCurrency();
        this.showToast("Business logo saved!", "success");
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  }

  removeLogo() {
    try {
      localStorage.removeItem('stashbook_company_logo');
      const savedProfile = JSON.parse(localStorage.getItem('stashbook_company_profile') || '{}');
      if (savedProfile) {
        delete savedProfile.logoUrl;
        savedProfile.logoUrl = "";
        localStorage.setItem('stashbook_company_profile', JSON.stringify(savedProfile));
      }
    } catch (_) {}

    if (window.stashState && window.stashState.state && window.stashState.state.company) {
      window.stashState.state.company.logoUrl = "";
      window.stashState.saveState();
    }
    if (window.apiClient && typeof window.apiClient.updateBusiness === 'function') {
      const compData = (window.stashState && window.stashState.state && window.stashState.state.company) || {};
      window.apiClient.updateBusiness({ ...compData, logoUrl: "" }).catch(e => console.warn('[StashBook] Remove logo note:', e.message));
    }
    this.renderLogoPreview("");
    this.updateSidebarBrandAndCurrency();
    const input = document.getElementById("set-logo-input");
    if (input) input.value = "";
    this.showToast("Business logo deleted.", "info");
  }

  renderLogoPreview(logoUrl) {
    const previewBox = document.getElementById("set-logo-preview-box");
    if (!previewBox) return;
    const effectiveLogo = logoUrl || localStorage.getItem('stashbook_company_logo') || "";
    if (effectiveLogo) {
      previewBox.innerHTML = `
        <div style="position:relative;display:inline-block;padding:2px;">
          <img src="${effectiveLogo}" alt="Logo Preview" class="settings-dp-round" style="width:72px;height:72px;min-width:72px;min-height:72px;border-radius:50% !important;object-fit:cover;border:2.5px solid var(--sb-blue-primary);padding:2px;background:white;display:block;box-shadow:0 4px 12px rgba(0,0,0,0.15);">
          <button type="button" class="btn-remove-logo" onclick="window.stashApp.removeLogo()" title="Remove Logo" aria-label="Remove Logo">
            <svg viewBox="0 0 24 24" width="12" height="12" stroke="#FFFFFF" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" fill="none">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </div>`;
    } else {
      previewBox.innerHTML = `<span class="no-logo-text" style="font-size:12.5px;color:var(--sb-text-muted);display:block;text-align:center;">No custom logo uploaded yet.</span>`;
    }
  }

  renderSettingsValues() {
    const c = window.stashState?.state?.company || {};
    const sessionUser = (window.authStudio && window.authStudio.session) || null;
    const sessionEmail = (sessionUser && sessionUser.email) || localStorage.getItem('stashbook_user_email') || '';

    // 1. Official Email
    const officialEmail = c.email || sessionEmail || '';

    // 2. Phone Number
    const storedPhone = localStorage.getItem('stashbook_company_phone') || '';
    const cleanPhone = c.phone || storedPhone || '';

    // 3. Registered Office Address
    const cleanAddress = c.address || '';

    // 4. GST / Tax ID
    const cleanTaxId = c.taxId || '';

    // 5. Tagline
    const cleanTagline = c.tagline || '';

    // 6. UPI ID
    const storedUpi = localStorage.getItem('stashbook_company_upi') || '';
    const cleanUpi = c.bankDetails?.upiId || c.upiId || storedUpi || '';

    // 7. Owner WhatsApp
    const storedWa = localStorage.getItem('stashbook_company_owner_whatsapp') || '';
    const cleanOwnerWa = c.ownerWhatsapp || storedWa || '';

    // 8. Bank Details
    const cleanBank = {
      bankName: c.bankDetails?.bankName || '',
      accountNumber: c.bankDetails?.accountNumber || '',
      ifscOrRouting: c.bankDetails?.ifscOrRouting || '',
      swiftCode: c.bankDetails?.swiftCode || '',
      upiId: cleanUpi
    };

    const cleanBizName = c.name || sessionUser?.businessName || sessionUser?.name || 'My Business';

    const set = (id, val) => { const el = document.getElementById(id); if (el) el.value = val || ""; };
    set("set-name", cleanBizName);
    set("set-tagline", cleanTagline);
    set("set-tax-id", cleanTaxId);
    set("set-email", officialEmail);
    set("set-phone", cleanPhone);
    set("set-address", cleanAddress);
    set("set-currency", c.currency || "INR");
    set("set-bank-name", cleanBank.bankName);
    set("set-bank-account", cleanBank.accountNumber);
    set("set-bank-routing", cleanBank.ifscOrRouting);
    set("set-upi-id", cleanUpi);
    set("set-owner-whatsapp", cleanOwnerWa);
    set("set-place-of-supply", c.placeOfSupply || "");
    set("set-notes", c.invoiceNotesDefault || "");
    set("set-terms", c.termsDefault || "");

    const savedLogo = localStorage.getItem('stashbook_company_logo') || c.logoUrl || "";
    this.renderLogoPreview(savedLogo);
    this.updatePwaUi();
  }

  async saveSettings() {
    const c = window.stashState.state.company;
    c.name = document.getElementById("set-name")?.value.trim() || "My Business";
    c.tagline = document.getElementById("set-tagline")?.value.trim() || "";
    c.taxId = document.getElementById("set-tax-id")?.value.trim() || "";
    const emailVal = document.getElementById("set-email")?.value.trim() || "";
    c.email = emailVal;
    try { localStorage.setItem('stashbook_official_email', emailVal); } catch (_) {}

    const phoneVal = document.getElementById("set-phone")?.value.trim() || "";
    c.phone = phoneVal;
    try { localStorage.setItem('stashbook_company_phone', phoneVal); } catch (_) {}

    c.address = document.getElementById("set-address")?.value.trim() || "";
    c.currency = document.getElementById("set-currency")?.value || "INR";

    const ownerWaInput = document.getElementById("set-owner-whatsapp");
    const ownerWa = ownerWaInput ? ownerWaInput.value.trim() : "";
    c.ownerWhatsapp = ownerWa;
    try { localStorage.setItem('stashbook_company_owner_whatsapp', ownerWa); } catch (_) {}

    c.placeOfSupply = document.getElementById("set-place-of-supply")?.value.trim() || "";

    const upiIdInput = document.getElementById("set-upi-id");
    const upiIdVal = upiIdInput ? upiIdInput.value.trim() : "";
    try { localStorage.setItem('stashbook_company_upi', upiIdVal); } catch (_) {}

    c.bankDetails = {
      ...(c.bankDetails || {}),
      bankName: document.getElementById("set-bank-name")?.value.trim() || "",
      accountName: c.name,
      accountNumber: document.getElementById("set-bank-account")?.value.trim() || "",
      ifscOrRouting: document.getElementById("set-bank-routing")?.value.trim() || "",
      swiftCode: (c.bankDetails && c.bankDetails.swiftCode) || "",
      upiId: upiIdVal,
      ownerWhatsapp: c.ownerWhatsapp
    };
    c.invoiceNotesDefault = document.getElementById("set-notes")?.value || "";
    c.termsDefault = document.getElementById("set-terms")?.value || "";
    const activeLogo = localStorage.getItem('stashbook_company_logo') || c.logoUrl || "";
    c.logoUrl = activeLogo;

    const btn = document.querySelector('#company-settings-form button[type="submit"]') ||
                document.querySelector('.btn-save-preferences') ||
                document.querySelector('button[onclick*="saveSettings"]');
    if (btn) { btn.disabled = true; btn.textContent = "Saving..."; }

    try {
      const uId = (window.authStudio?.session?.id) || localStorage.getItem('stashbook_user_id') || 'default';
      try {
        localStorage.setItem(`stashbook_company_profile_${uId}`, JSON.stringify(c));
        localStorage.setItem('stashbook_company_profile', JSON.stringify(c));
      } catch (_) {}
      if (window.apiClient && typeof window.apiClient.updateBusiness === 'function') {
        try { await window.apiClient.updateBusiness(c); } catch (_) {}
      }
      window.stashState.saveState();
      if (window.paymentsIntegrationsStudio && typeof window.paymentsIntegrationsStudio.loadData === 'function') {
        window.paymentsIntegrationsStudio.loadData();
      }
      this.updateSidebarBrandAndCurrency();
      this.refreshAllViews();
      this.showToast("Company profile & settings saved!", "success");
    } catch (err) {
      this.showToast("Failed to save settings: " + err.message, "error");
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = "Save Preferences"; }
    }
  }

  // ========================================================
  // 5.1 PROGRESSIVE WEB APP (PWA) ORCHESTRATION (Requirement 3)
  // ========================================================
  setupPwa() {
    this.deferredPrompt = null;

    // 1. Safe Service Worker Registration
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js')
          .then((reg) => {
            console.log('[StashBook PWA] Service Worker registered with scope:', reg.scope);
          })
          .catch((err) => {
            console.warn('[StashBook PWA] Service Worker registration failed:', err);
          });
      });
    }

    // 2. Capture beforeinstallprompt event for Desktop & Android browsers
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferredPrompt = e;
      this.updatePwaUi();
    });

    // 3. Listen for successful installation event
    window.addEventListener('appinstalled', () => {
      console.log('[StashBook PWA] StashBook app successfully installed!');
      this.deferredPrompt = null;
      this.updatePwaUi();
      this.showToast('StashBook installed as an app!', 'success');
    });

    // 4. Handle standalone display mode media queries
    if (window.matchMedia) {
      try {
        window.matchMedia('(display-mode: standalone)').addEventListener('change', () => {
          this.updatePwaUi();
        });
      } catch (_) {}
    }

    // Initial check on boot
    this.updatePwaUi();
  }

  isPwaInstalled() {
    const isStandaloneMedia = window.matchMedia && window.matchMedia('(display-mode: standalone)').matches;
    const isIosStandalone = window.navigator.standalone === true;
    const isReferrerPwa = document.referrer && document.referrer.includes('android-app://');
    return Boolean(isStandaloneMedia || isIosStandalone || isReferrerPwa);
  }

  updatePwaUi() {
    const installBtn = document.getElementById('pwa-install-btn');
    const badge = document.getElementById('pwa-status-badge');
    const isInstalled = this.isPwaInstalled();

    if (isInstalled) {
      if (badge) badge.style.display = 'inline-block';
      if (installBtn) installBtn.style.display = 'none';
    } else {
      if (badge) badge.style.display = 'none';
      if (installBtn) installBtn.style.display = 'inline-flex';
    }
  }

  async triggerPwaInstall() {
    if (this.deferredPrompt) {
      this.deferredPrompt.prompt();
      try {
        const choice = await this.deferredPrompt.userChoice;
        if (choice && choice.outcome === 'accepted') {
          console.log('[StashBook PWA] Installation prompt accepted');
        }
      } catch (_) {}
      this.deferredPrompt = null;
      this.updatePwaUi();
    } else {
      const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
      if (isIos) {
        this.toggleIosInstructions(true);
      } else {
        this.showToast('To install StashBook, click the install icon in your browser address bar or menu (Install StashBook).', 'info');
      }
    }
  }

  toggleIosInstructions(forceState) {
    const panel = document.getElementById('pwa-ios-instructions');
    if (!panel) return;
    if (typeof forceState === 'boolean') {
      panel.style.display = forceState ? 'block' : 'none';
    } else {
      panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
    }
  }




  // 6. COMMAND PALETTE & GLOBAL SEARCH
  openCommandPalette(query = "") {
    const dialog = document.getElementById("cmd-palette-dialog");
    const input = document.getElementById("cmd-search-input");
    if (!dialog) return;
    this.selectedCmdIndex = 0;
    if (input) input.value = query;
    this.renderCmdResults(query);
    if (query && query.length >= 2) {
      this.fetchBackendSearchResults(query);
    }
    if (!dialog.open) dialog.showModal();
    setTimeout(() => {
      input?.focus();
      if (query && input) {
        input.setSelectionRange(query.length, query.length);
      }
    }, 40);
  }

  closeCommandPalette() {
    this.isClosingPalette = true;
    const dialog = document.getElementById("cmd-palette-dialog");
    if (dialog?.open) {
      dialog.close();
    }
    const globalSearch = document.getElementById("global-search-input");
    if (globalSearch) {
      globalSearch.blur();
    }
    setTimeout(() => {
      this.isClosingPalette = false;
    }, 350);
  }

  setupCommandPalette() {
    const dialog = document.getElementById("cmd-palette-dialog");
    const input = document.getElementById("cmd-search-input");
    if (!dialog || !input) return;

    // Explicit Close X button handler
    const closeBtn = dialog.querySelector(".modal-close-btn");
    if (closeBtn) {
      closeBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.closeCommandPalette();
      });
    }

    // Native HTML5 dialog cancel handler (ESC key default event)
    dialog.addEventListener("cancel", (e) => {
      e.preventDefault();
      this.closeCommandPalette();
    });

    // Window-level ESC key listener
    window.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        dialog.open ? this.closeCommandPalette() : this.openCommandPalette();
      } else if (e.key === "Escape" && dialog.open) {
        e.preventDefault();
        e.stopPropagation();
        this.closeCommandPalette();
      }
    });

    // Outside click dismiss
    dialog.addEventListener("click", (e) => {
      const card = dialog.querySelector(".cmd-palette-card");
      if (!card || !card.contains(e.target)) {
        this.closeCommandPalette();
      }
    });

    input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        this.closeCommandPalette();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        this.navigateCmdResults(1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        this.navigateCmdResults(-1);
      } else if (e.key === "Enter") {
        e.preventDefault();
        this.executeCmdItem(this.selectedCmdIndex);
      }
    });

    let debounceTimer = null;
    input.addEventListener("input", (e) => {
      const q = e.target.value.trim();
      this.renderCmdResults(q);
      clearTimeout(debounceTimer);
      if (q.length >= 2) {
        debounceTimer = setTimeout(() => {
          this.fetchBackendSearchResults(q);
        }, 150);
      }
    });
  }

  navigateCmdResults(delta) {
    if (!this.currentCmdItems || !this.currentCmdItems.length) return;
    this.selectedCmdIndex = (this.selectedCmdIndex || 0) + delta;
    if (this.selectedCmdIndex < 0) this.selectedCmdIndex = this.currentCmdItems.length - 1;
    if (this.selectedCmdIndex >= this.currentCmdItems.length) this.selectedCmdIndex = 0;
    this.updateCmdSelectionUI();
  }

  updateCmdSelectionUI() {
    const results = document.getElementById("cmd-results-list");
    if (!results) return;
    const items = results.querySelectorAll(".cmd-item");
    items.forEach((el, idx) => {
      if (idx === this.selectedCmdIndex) {
        el.classList.add("selected");
        el.scrollIntoView({ block: "nearest" });
      } else {
        el.classList.remove("selected");
      }
    });
  }

  renderCmdResults(query) {
    const results = document.getElementById("cmd-results-list");
    if (!results) return;
    this.selectedCmdIndex = 0;

    const baseActions = [
      { type: "Action", title: "+ Create New Invoice", action: () => { this.closeCommandPalette(); window.invoiceStudio.openCreateModal(); } },
      { type: "Action", title: "+ Create New Quotation", action: () => { this.closeCommandPalette(); window.estimatesStudio.openCreateModal(); } },
      { type: "Action", title: "+ Record New Expense", action: () => { this.closeCommandPalette(); window.expensesStudio.openCreateModal(); } },
      { type: "Action", title: "+ Add Vendor Bill", action: () => { this.closeCommandPalette(); window.vendorBillsStudio.openCreateModal(); } },
      { type: "Action", title: "+ Add Customer", action: () => { this.closeCommandPalette(); window.contactsStudio.openAddCustomerModal(); } },
      { type: "Action", title: "+ Add Vendor", action: () => { this.closeCommandPalette(); window.contactsStudio.openAddVendorModal(); } },
      { type: "Action", title: "+ Add Product / Service", action: () => { this.closeCommandPalette(); window.inventoryStudio.openCreateModal(); } },
      { type: "View", title: "Go to Dashboard", action: () => { this.closeCommandPalette(); this.switchView("dashboard"); } },
      { type: "View", title: "Go to Invoices", action: () => { this.closeCommandPalette(); this.switchView("invoices"); } },
      { type: "View", title: "Go to Quotations & Estimates", action: () => { this.closeCommandPalette(); this.switchView("estimates"); } },
      { type: "View", title: "Go to Customers", action: () => { this.closeCommandPalette(); this.switchView("customers"); } },
      { type: "View", title: "Go to Vendors", action: () => { this.closeCommandPalette(); this.switchView("vendors"); } },
      { type: "View", title: "Go to Inventory & Catalog", action: () => { this.closeCommandPalette(); this.switchView("inventory"); } },
      { type: "View", title: "Go to Expenses", action: () => { this.closeCommandPalette(); this.switchView("expenses"); } },
      { type: "View", title: "Go to Vendor Bills", action: () => { this.closeCommandPalette(); this.switchView("vendor-bills"); } },
      { type: "View", title: "Go to Reports & Tax (P&L)", action: () => { this.closeCommandPalette(); this.switchView("reports"); } },
      { type: "View", title: "Go to Payments & Integrations", action: () => { this.closeCommandPalette(); this.switchView("payment-integrations"); } },
      { type: "View", title: "Go to Company Settings", action: () => { this.closeCommandPalette(); this.switchView("settings"); } }
    ];

    if (!query) {
      this.currentCmdItems = baseActions;
      this.renderCmdListHTML(results, baseActions);
      return;
    }

    const qLower = query.toLowerCase();
    const matchedActions = baseActions.filter(it => it.title.toLowerCase().includes(qLower) || it.type.toLowerCase().includes(qLower));

    const matchedLocal = [];
    (window.stashState.state.invoices || []).forEach(inv => {
      const invNum = inv.invoiceNumber || inv.invoice_number || "";
      const clientName = inv.clientName || inv.client_name || "";
      if (invNum.toLowerCase().includes(qLower) || clientName.toLowerCase().includes(qLower)) {
        matchedLocal.push({
          type: "Invoice",
          title: `${invNum} - ${clientName} (${window.stashState.formatCurrency(inv.totalAmount || inv.total_amount || 0, inv.currency)})`,
          action: () => { this.closeCommandPalette(); window.invoiceStudio.previewInvoice(inv.id); }
        });
      }
    });

    (window.stashState.state.estimates || []).forEach(est => {
      const estNum = est.estimateNumber || est.estimate_number || "";
      const clientName = est.clientName || est.client_name || "";
      if (estNum.toLowerCase().includes(qLower) || clientName.toLowerCase().includes(qLower)) {
        matchedLocal.push({
          type: "Quotation",
          title: `${estNum} - ${clientName} (${window.stashState.formatCurrency(est.totalAmount || est.total_amount || 0, est.currency)})`,
          action: () => { this.closeCommandPalette(); window.estimatesStudio.previewQuotation(est.id); }
        });
      }
    });

    (window.stashState.state.vendorBills || []).forEach(bill => {
      const bNum = bill.billNumber || bill.bill_number || "";
      const vName = bill.vendorName || bill.vendor_name || "";
      if (bNum.toLowerCase().includes(qLower) || vName.toLowerCase().includes(qLower)) {
        matchedLocal.push({
          type: "Vendor Bill",
          title: `${bNum} - ${vName} (${window.stashState.formatCurrency(bill.totalAmount || bill.total_amount || 0, bill.currency)})`,
          action: () => {
            this.closeCommandPalette();
            this.switchView("vendor-bills");
            window.vendorBillsStudio.viewBill(bill.id);
          }
        });
      }
    });

    (window.stashState.state.clients || []).forEach(c => {
      const cName = c.name || "";
      const cCompany = c.companyName || c.company_name || "";
      const cEmail = c.email || "";
      if (cName.toLowerCase().includes(qLower) || cCompany.toLowerCase().includes(qLower) || cEmail.toLowerCase().includes(qLower)) {
        matchedLocal.push({
          type: c.type === "vendor" ? "Vendor" : "Customer",
          title: `${cName} (${(c.type || 'Customer').toUpperCase()} • Balance: ${window.stashState.formatCurrency(c.outstandingBalance || c.outstanding_balance || 0)})`,
          action: () => {
            this.closeCommandPalette();
            this.switchView(c.type === "vendor" ? "vendors" : "customers");
            window.contactsStudio.openLedgerModal(c.id);
          }
        });
      }
    });

    (window.stashState.state.vendors || []).forEach(v => {
      const vName = v.name || "";
      const vEmail = v.email || "";
      if (vName.toLowerCase().includes(qLower) || vEmail.toLowerCase().includes(qLower)) {
        const existing = matchedLocal.some(m => m.type === "Vendor" && m.title.startsWith(vName));
        if (!existing) {
          matchedLocal.push({
            type: "Vendor",
            title: `${vName} (VENDOR • Balance: ${window.stashState.formatCurrency(v.outstandingBalance || v.outstanding_balance || 0)})`,
            action: () => {
              this.closeCommandPalette();
              this.switchView("vendors");
              window.contactsStudio.openLedgerModal(v.id);
            }
          });
        }
      }
    });

    (window.stashState.state.items || []).forEach(it => {
      const itName = it.name || "";
      const itSku = it.sku || "";
      if (itName.toLowerCase().includes(qLower) || itSku.toLowerCase().includes(qLower)) {
        matchedLocal.push({
          type: "Product",
          title: `${itName} [${it.type || "Product"}] - ${window.stashState.formatCurrency(it.sellingPrice || it.selling_price || 0)}`,
          action: () => {
            this.closeCommandPalette();
            this.switchView("inventory");
            window.inventoryStudio.openEditModal(it.id);
          }
        });
      }
    });

    (window.stashState.state.expenses || []).forEach(exp => {
      const expNum = exp.expenseNumber || exp.expense_number || exp.id || "";
      const cat = exp.category || "";
      const desc = exp.description || "";
      if (expNum.toLowerCase().includes(qLower) || cat.toLowerCase().includes(qLower) || desc.toLowerCase().includes(qLower)) {
        matchedLocal.push({
          type: "Expense",
          title: `${expNum} - ${cat}: ${desc || 'Expense'} (${window.stashState.formatCurrency(exp.amount || 0)})`,
          action: () => {
            this.closeCommandPalette();
            this.switchView("expenses");
          }
        });
      }
    });

    const combined = [...matchedActions, ...matchedLocal];
    this.currentCmdItems = combined;
    this.renderCmdListHTML(results, combined);
  }

  async fetchBackendSearchResults(query) {
    this.searchSeq = (this.searchSeq || 0) + 1;
    const reqSeq = this.searchSeq;

    try {
      const data = (window.apiClient && typeof window.apiClient.search === 'function')
        ? await window.apiClient.search(query)
        : { results: [] };
      if (this.searchSeq !== reqSeq) return; // Stale response discarded

      if (!data || !data.results || !data.results.length) return;

      const backendItems = data.results.map(r => {
        let action;
        if (r.type === "Invoice") {
          action = () => { this.closeCommandPalette(); window.invoiceStudio.previewInvoice(r.id); };
        } else if (r.type === "Customer") {
          action = () => { this.closeCommandPalette(); this.switchView("customers"); window.contactsStudio.openLedgerModal(r.id); };
        } else if (r.type === "Vendor") {
          action = () => { this.closeCommandPalette(); this.switchView("vendors"); window.contactsStudio.openLedgerModal(r.id); };
        } else if (r.type === "Quotation") {
          action = () => { this.closeCommandPalette(); window.estimatesStudio.previewQuotation(r.id); };
        } else if (r.type === "Product") {
          action = () => { this.closeCommandPalette(); this.switchView("inventory"); };
        } else if (r.type === "Expense") {
          action = () => { this.closeCommandPalette(); this.switchView("expenses"); };
        } else {
          action = () => { this.closeCommandPalette(); };
        }

        return {
          type: r.type,
          title: `${r.title} ${r.subtitle ? "— " + r.subtitle : ""}`,
          action
        };
      });

      const existingTitles = new Set((this.currentCmdItems || []).map(i => i.title));
      const newItems = backendItems.filter(b => !existingTitles.has(b.title));
      this.currentCmdItems = [...(this.currentCmdItems || []), ...newItems];

      const results = document.getElementById("cmd-results-list");
      if (results) this.renderCmdListHTML(results, this.currentCmdItems);
    } catch (_) {
      // Keep existing results
    }
  }

  renderCmdListHTML(container, items) {
    if (!items.length) {
      container.innerHTML = `<li class="cmd-empty-msg" style="padding: 16px; text-align: center; color: var(--sb-text-muted); font-size: 13px;">No matching results found</li>`;
      return;
    }
    container.innerHTML = items.map((it, idx) => `
      <li class="cmd-item ${idx === this.selectedCmdIndex ? 'selected' : ''}" onclick="window.stashApp.executeCmdItem(${idx})">
        <span>${it.title}</span>
        <span class="cmd-item-badge">${it.type}</span>
      </li>`).join("");
  }

  executeCmdItem(idx) {
    if (this.currentCmdItems?.[idx]) this.currentCmdItems[idx].action();
  }

  setupQuickSearch() {
    const globalSearch = document.getElementById("global-search-input");
    const headerWrapper = globalSearch ? globalSearch.closest(".search-wrapper") : null;

    if (globalSearch) {
      globalSearch.removeAttribute("readonly");
      globalSearch.addEventListener("focus", () => {
        if (this.isClosingPalette) return;
        this.openCommandPalette(globalSearch.value);
      });
      globalSearch.addEventListener("input", (e) => {
        if (this.isClosingPalette) return;
        this.openCommandPalette(e.target.value);
      });
      globalSearch.addEventListener("click", (e) => {
        if (this.isClosingPalette) return;
        e.stopPropagation();
        this.openCommandPalette(globalSearch.value);
      });
    }

    if (headerWrapper) {
      headerWrapper.addEventListener("click", (e) => {
        if (this.isClosingPalette) return;
        if (e.target !== globalSearch) {
          this.openCommandPalette(globalSearch ? globalSearch.value : "");
        }
      });
    }
  }

  // 7. TOAST
  showToast(message, type = "success") {
    const container = document.getElementById("toast-container");
    if (!container) return;
    const toast = document.createElement("div");
    toast.className = `toast toast-${type}`;
    const icon = type==="success" ? "✓" : type==="error" ? "✕" : "ℹ";
    const iconClass = type==="success" ? "toast-icon-success" : type==="error" ? "toast-icon-error" : "toast-icon-info";
    toast.innerHTML = `<span class="${iconClass}" style="font-weight:800;font-size:15px;">${icon}</span><span>${message}</span>`;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = "0"; toast.style.transform = "translateY(10px)"; toast.style.transition = "all 0.2s ease";
      setTimeout(() => toast.remove(), 200);
    }, 3200);
  }

  // 8. DATA MANAGEMENT
  exportDataBackup() {
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(window.stashState.exportDataJson());
    const a = document.createElement("a");
    a.setAttribute("href", dataStr);
    a.setAttribute("download", `stashbook_backup_${new Date().toISOString().split("T")[0]}.json`);
    a.click();
    this.showToast("Database backup downloaded!", "success");
  }

  importDataBackup() {
    const input = document.createElement("input");
    input.type = "file"; input.accept = ".json";
    input.onchange = (e) => {
      const file = e.target.files[0]; if (!file) return;
      const reader = new FileReader();
      reader.onload = (re) => {
        const res = window.stashState.importDataJson(re.target.result);
        if (res.success) { this.updateSidebarBrandAndCurrency(); this.refreshAllViews(); this.showToast("Data restored successfully!", "success"); }
        else { this.showToast("Import failed: " + res.error, "error"); }
      };
      reader.readAsText(file);
    };
    input.click();
  }

  resetAllData() {
    if (!confirm("Are you sure you want to reset all data back to the demo preset?")) return;
    window.stashState.resetToDefault();
    this.updateSidebarBrandAndCurrency();
    this.refreshAllViews();
    this.showToast("Database reset to factory preset.", "info");
  }

  // 9. SHARED CSV EXPORT HELPER
  downloadCsv(headers, rows, filename) {
    const escape = val => {
      if (val === null || val === undefined) return "";
      const str = String(val);
      if (str.includes(",") || str.includes('"') || str.includes("\n")) {
        return '"' + str.replace(/"/g, '""') + '"';
      }
      return str;
    };
    let csv = headers.map(escape).join(",") + "\n";
    rows.forEach(row => { csv += row.map(escape).join(",") + "\n"; });
    return this.downloadCsvString(csv, filename);
  }

  async downloadCsvString(csv, filename) {
    const safeName = (filename || 'Export').replace(/[^a-zA-Z0-9_-]/g, '_');
    const fullFilename = `StashBook_${safeName}_${Date.now()}.csv`;

    // 1. If native Android interface exists in APK: save directly to phone Downloads folder!
    if (typeof window.AndroidNativePrint !== 'undefined' && window.AndroidNativePrint.saveBase64File) {
      try {
        const b64 = btoa(unescape(encodeURIComponent(csv)));
        window.AndroidNativePrint.saveBase64File(b64, fullFilename, 'text/csv');
        this.showToast(`${safeName}.csv saved to Downloads!`, "success");
        return;
      } catch (e) {
        console.warn("Native CSV save error:", e);
      }
    }

    // 2. On Android/Capacitor: encode CSV and open download URL in Chrome via _system
    // '_system' in Capacitor opens Chrome where download dialog works natively
    try {
      const b64 = btoa(unescape(encodeURIComponent(csv)));
      if (b64.length < 3500) {
        const csvUrl = `https://stashbook-app.vercel.app/api/documents/csv?filename=${encodeURIComponent(safeName)}&data=${encodeURIComponent(b64)}`;
        const opened = window.open(csvUrl, '_system');
        if (opened) {
          this.showToast(`Downloading ${safeName}.csv...`, "info");
          return;
        }
      }
    } catch (_) {}

    // 3. Desktop / iOS standard Blob download:
    try {
      const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
      if (window.navigator && window.navigator.msSaveOrOpenBlob) {
        window.navigator.msSaveOrOpenBlob(blob, fullFilename);
      } else {
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.style.display = "none";
        a.href = url;
        a.setAttribute("download", fullFilename);
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
          if (a.parentNode) a.parentNode.removeChild(a);
          window.URL.revokeObjectURL(url);
        }, 2000);
      }
      this.showToast(`${safeName}.csv downloaded!`, "success");
    } catch (err) {
      console.warn("CSV blob download failed:", err);
      this.showToast("Failed to download CSV: " + (err.message || "Unknown error"), "error");
    }
  }

  // Legacy single-use CSV (kept for backward compat)

  exportInvoicesCsv() {
    const invoices = window.stashState.state.invoices;
    const headers = ["Invoice Number","Client","Date Issued","Due Date","Status","Subtotal","Tax","Total","Amount Paid","Balance Due"];
    const rows = invoices.map(i=>[i.invoiceNumber,i.clientName,i.dateIssued,i.dueDate,i.status,i.subtotal,i.taxAmount,i.totalAmount,i.amountPaid||0,i.balanceDue||0]);
    this.downloadCsv(headers, rows, "Invoices");
  }

  async exportPaymentsCsv() {
    let payments = (window.stashState && window.stashState.state && window.stashState.state.payments) || [];
    if (!payments.length) {
      try {
        const bizId = window.apiClient?.getUserBusinessId?.() || window.stashState?.state?.company?.id;
        const pmtKey = bizId ? `stashbook_payments_${bizId}` : null;
        if (pmtKey) {
          const local = JSON.parse(localStorage.getItem(pmtKey) || '[]');
          if (local && local.length) payments = local;
        }
      } catch (_) {}
    }
    if (!payments.length && window.apiClient && typeof window.apiClient.getPayments === 'function') {
      try {
        const res = await window.apiClient.getPayments();
        if (res && res.data && res.data.length) payments = res.data;
      } catch (_) {}
    }
    if (!payments.length) {
      this.showToast("No payment receipts available to export.", "info");
      return;
    }
    const headers = ["Receipt Number", "Customer / Party", "Invoice Reference", "Payment Date", "Payment Mode", "Transaction Ref", "Amount Paid"];
    const rows = payments.map(p => {
      const vBills = window.stashState?.state?.vendorBills || [];
      const vendors = window.stashState?.state?.vendors || [];
      const refNum = (p.referenceNumber || p.invoiceNumber || p.referenceId || '').toUpperCase();
      const pmtNum = (p.paymentNumber || p.id || '').toUpperCase();
      const party = (p.clientOrVendorName || p.clientName || p.customerName || '').toLowerCase().trim();

      const isBill = Boolean(
        (p.referenceType && (p.referenceType.toLowerCase().includes('bill') || p.referenceType.toLowerCase().includes('vendor'))) ||
        p.vendorBillId ||
        p.billId ||
        refNum.startsWith('BILL-') ||
        refNum.startsWith('PUR-') ||
        pmtNum.startsWith('PAY-') ||
        (p.type && (p.type.toLowerCase().includes('bill') || p.type.toLowerCase().includes('vendor'))) ||
        (p.paymentType && (p.paymentType.toLowerCase().includes('bill') || p.paymentType.toLowerCase().includes('vendor'))) ||
        (p.notes && (p.notes.toLowerCase().includes('bill') || p.notes.toLowerCase().includes('vendor'))) ||
        vBills.some(b => (b.id && (b.id === p.referenceId || b.id === p.vendorBillId)) || (b.billNumber && b.billNumber.toUpperCase() === refNum)) ||
        (party && vendors.some(v => v.name && v.name.toLowerCase().trim() === party))
      );
      return [
        p.paymentNumber || p.id || "REC",
        p.clientOrVendorName || p.clientName || p.customerName || "—",
        p.referenceNumber || p.invoiceNumber || p.reference || "—",
        p.paymentDate || p.date || "—",
        p.paymentMode || p.mode || "Bank Transfer",
        p.transactionRef || p.reference || "N/A",
        isBill ? -Number(p.amount || 0) : Number(p.amount || 0)
      ];
    });
    this.downloadCsv(headers, rows, "Payment_Receipts");
  }

  exportInventoryCsv() {
    const items = window.stashState.state.items;
    const headers = ["SKU","Name","Type","HSN/SAC","Selling Price","Purchase Cost","Tax Rate","Stock","Min Stock"];
    const rows = items.map(it=>[it.sku,it.name,it.type,it.hsnSac||"",it.sellingPrice,it.purchasePrice||0,it.taxRate||18,it.stock||0,it.minStock||0]);
    this.downloadCsv(headers, rows, "Products_Services");
  }

  refreshAllViews() {
    try { this.updateSidebarBrandAndCurrency(); } catch (e) {}
    try { this.renderDashboard(); } catch (e) {}
    try { window.invoiceStudio?.renderInvoiceList(); } catch (e) {}
    try { window.estimatesStudio?.renderEstimateList(); } catch (e) {}
    try { window.expensesStudio?.render(); } catch (e) {}
    try { window.contactsStudio?.renderContactsList(); } catch (e) {}
    try { window.contactsStudio?.renderCustomersList(); } catch (e) {}
    try { window.contactsStudio?.renderVendorsList(); } catch (e) {}
    try { window.inventoryStudio?.renderInventoryList(); } catch (e) {}
    try { window.vendorBillsStudio?.render(); } catch (e) {}
    try { this.renderPaymentsList(); } catch (e) {}
    try { window.paymentsIntegrationsStudio?.render?.(); } catch (e) {}
    try { window.reportsStudio?.renderActiveReport(); } catch (e) {}
    try { window.chartEngine?.render(); } catch (e) {}
  }

  setupLiveDateTime() {
    if (this._dateTimeInterval) {
      clearInterval(this._dateTimeInterval);
      this._dateTimeInterval = null;
    }
    const update = () => {
      const el = document.getElementById('live-datetime-text');
      if (!el) return;
      const now = new Date();
      const dateStr = now.toLocaleDateString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric'
      });
      const timeStr = now.toLocaleTimeString(undefined, {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true
      });
      el.textContent = `${dateStr} • ${timeStr}`;
    };
    update();
    this._dateTimeInterval = setInterval(update, 1000);
  }

  setupAutoRefreshTimer() {
    if (this._autoRefreshInterval) {
      clearInterval(this._autoRefreshInterval);
      this._autoRefreshInterval = null;
    }

    // Lightweight change-detection sync once every 5 minutes (only pulls full state if DB changed)
    this._autoRefreshInterval = setInterval(async () => {
      try {
        // Safe lock: never refresh while unauthenticated or while a document or bill is actively submitting
        if (!localStorage.getItem('stashbook_business_id') && !(window.authStudio && window.authStudio.session)) {
          return;
        }
        const isSubmitting = document.querySelector('button[disabled].is-submitting') ||
          (window.invoiceStudio && window.invoiceStudio.isSubmitting) ||
          (window.vendorBillsStudio && window.vendorBillsStudio.isSubmitting);
        if (isSubmitting) return;

        // Skip background refresh if browser tab is hidden
        if (document.hidden) return;

        // Check tiny version fingerprint (~150 bytes) and only pull full state when changes exist
        if (window.stashState && typeof window.stashState.syncIfChanged === 'function') {
          const syncResult = await window.stashState.syncIfChanged();
          if (syncResult && syncResult.changed) {
            this.refreshCurrentView();
          }
        }
      } catch (err) {
        console.debug('[StashBook AutoRefresh] cycle note:', err.message);
      }
    }, 300000);
  }

  refreshCurrentView() {
    const viewName = this.currentView || 'dashboard';
    try {
      this.updateSidebarBrandAndCurrency();
      if (viewName === 'dashboard') {
        this.renderDashboard();
        window.chartEngine?.render();
      } else if (viewName === 'invoices') {
        window.invoiceStudio?.renderInvoiceList();
      } else if (viewName === 'estimates') {
        window.estimatesStudio?.renderEstimateList();
      } else if (viewName === 'expenses') {
        window.expensesStudio?.render();
      } else if (viewName === 'purchases') {
        window.vendorBillsStudio?.render();
        window.contactsStudio?.renderVendorsList();
      } else if (viewName === 'customers') {
        window.contactsStudio?.renderCustomersList();
      } else if (viewName === 'inventory') {
        window.inventoryStudio?.renderInventoryList();
      } else if (viewName === 'payments') {
        this.renderPaymentsList();
      } else if (viewName === 'payment-integrations') {
        window.paymentsIntegrationsStudio?.loadData?.();
      } else if (viewName === 'reports') {
        window.reportsStudio?.renderActiveReport();
      } else if (viewName === 'settings') {
        this.renderSettingsValues();
      }
    } catch (_) {}
  }
}

window.addEventListener('beforeunload', () => {
  if (window.stashApp) {
    if (window.stashApp._autoRefreshInterval) clearInterval(window.stashApp._autoRefreshInterval);
    if (window.stashApp._dateTimeInterval) clearInterval(window.stashApp._dateTimeInterval);
  }
});

window.stashApp = new StashApp();

function bootApplication() {
  if (window._stashBookBooted) return;
  window._stashBookBooted = true;

  // 1. Initialize application studios safely
  const studios = [
    ["invoiceStudio", window.invoiceStudio],
    ["estimatesStudio", window.estimatesStudio],
    ["expensesStudio", window.expensesStudio],
    ["contactsStudio", window.contactsStudio],
    ["inventoryStudio", window.inventoryStudio],
    ["reportsStudio", window.reportsStudio],
    ["vendorBillsStudio", window.vendorBillsStudio],
    ["paymentsIntegrationsStudio", window.paymentsIntegrationsStudio]
  ];
  for (const [name, studio] of studios) {
    try {
      if (studio && typeof studio.init === "function") studio.init();
    } catch (e) {
      console.warn(`[StashBook] ${name}.init note:`, e);
    }
  }

  // 2. Initialize core app orchestrator
  try {
    window.stashApp?.init();
  } catch (err) {
    console.warn("[StashBook] StashApp init note:", err);
  }

  // 3. Initialize AuthStudio (session check and restore)
  try {
    if (window.authStudio && typeof window.authStudio.init === "function") {
      window.authStudio.init().catch(e => console.warn("[StashBook] Auth initialization note:", e));
    }
  } catch (e) {
    console.warn("[StashBook] Auth initialization note:", e);
  }

  // 4. Ensure backend state is loaded and views are fully synchronized
  if (window.stashState && window.stashState.loadPromise) {
    window.stashState.loadPromise.then(() => {
      window.stashApp?.refreshAllViews();
    }).catch(e => console.warn("[StashBook] State sync note:", e));
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bootApplication);
} else {
  // DOM is already parsed (interactive or complete), boot immediately
  bootApplication();
}

// Universal Cross-Device & Mobile-Safe Clipboard Helper
window.stashCopyText = async function(text, successMsg = "Copied to clipboard!") {
  if (!text) return false;
  let copied = false;

  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch (_) {
      copied = false;
    }
  }

  if (!copied) {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      ta.style.top = "-9999px";
      ta.setAttribute("readonly", "");
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      copied = document.execCommand("copy");
      document.body.removeChild(ta);
    } catch (_) {
      copied = false;
    }
  }

  if (copied) {
    if (window.stashApp) window.stashApp.showToast(successMsg, "success");
    return true;
  } else {
    try {
      prompt("Copy text manually:", text);
      return true;
    } catch (_) {
      if (window.stashApp) window.stashApp.showToast("Unable to copy to clipboard", "warning");
      return false;
    }
  }
};

