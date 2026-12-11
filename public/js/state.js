/**
 * StashBook Central State Store & Multi-Currency Calculation Engine
 * Comprehensive world currency directory with official symbols and localized formats.
 */

const STORAGE_KEY = "stashbook_enterprise_data_v2";

const CURRENCIES_DB = {
  // Global & Major
  USD: { code: "USD", symbol: "$", name: "US Dollar", display: "USD ($) - US Dollar" },
  EUR: { code: "EUR", symbol: "€", name: "Euro", display: "EUR (€) - Euro (Eurozone)" },
  GBP: { code: "GBP", symbol: "£", name: "British Pound", display: "GBP (£) - British Pound" },
  INR: { code: "INR", symbol: "₹", name: "Indian Rupee", display: "INR (₹) - Indian Rupee" },
  
  // Middle East
  AED: { code: "AED", symbol: "AED ", name: "UAE Dirham", display: "AED (AED) - United Arab Emirates Dirham" },
  SAR: { code: "SAR", symbol: "SAR ", name: "Saudi Riyal", display: "SAR (SAR) - Saudi Riyal" },
  QAR: { code: "QAR", symbol: "QAR ", name: "Qatari Riyal", display: "QAR (QAR) - Qatari Riyal" },
  KWD: { code: "KWD", symbol: "KWD ", name: "Kuwaiti Dinar", display: "KWD (KWD) - Kuwaiti Dinar" },
  BHD: { code: "BHD", symbol: "BHD ", name: "Bahraini Dinar", display: "BHD (BHD) - Bahraini Dinar" },
  OMR: { code: "OMR", symbol: "OMR ", name: "Omani Rial", display: "OMR (OMR) - Omani Rial" },
  ILS: { code: "ILS", symbol: "₪", name: "Israeli New Shekel", display: "ILS (₪) - Israeli Shekel" },

  // Asia Pacific
  SGD: { code: "SGD", symbol: "S$", name: "Singapore Dollar", display: "SGD (S$) - Singapore Dollar" },
  AUD: { code: "AUD", symbol: "AU$", name: "Australian Dollar", display: "AUD (AU$) - Australian Dollar" },
  NZD: { code: "NZD", symbol: "NZ$", name: "New Zealand Dollar", display: "NZD (NZ$) - New Zealand Dollar" },
  HKD: { code: "HKD", symbol: "HK$", name: "Hong Kong Dollar", display: "HKD (HK$) - Hong Kong Dollar" },
  JPY: { code: "JPY", symbol: "¥", name: "Japanese Yen", display: "JPY (¥) - Japanese Yen" },
  CNY: { code: "CNY", symbol: "¥", name: "Chinese Yuan", display: "CNY (¥) - Chinese Yuan Renminbi" },
  KRW: { code: "KRW", symbol: "₩", name: "South Korean Won", display: "KRW (₩) - South Korean Won" },
  MYR: { code: "MYR", symbol: "RM ", name: "Malaysian Ringgit", display: "MYR (RM) - Malaysian Ringgit" },
  IDR: { code: "IDR", symbol: "Rp ", name: "Indonesian Rupiah", display: "IDR (Rp) - Indonesian Rupiah" },
  PHP: { code: "PHP", symbol: "₱", name: "Philippine Peso", display: "PHP (₱) - Philippine Peso" },
  THB: { code: "THB", symbol: "฿", name: "Thai Baht", display: "THB (฿) - Thai Baht" },
  VND: { code: "VND", symbol: "₫", name: "Vietnamese Dong", display: "VND (₫) - Vietnamese Dong" },
  BDT: { code: "BDT", symbol: "৳", name: "Bangladeshi Taka", display: "BDT (৳) - Bangladeshi Taka" },
  PKR: { code: "PKR", symbol: "Rs ", name: "Pakistani Rupee", display: "PKR (Rs) - Pakistani Rupee" },
  LKR: { code: "LKR", symbol: "Rs ", name: "Sri Lankan Rupee", display: "LKR (Rs) - Sri Lankan Rupee" },
  NPR: { code: "NPR", symbol: "रू ", name: "Nepalese Rupee", display: "NPR (रू) - Nepalese Rupee" },

  // Americas
  CAD: { code: "CAD", symbol: "CA$", name: "Canadian Dollar", display: "CAD (CA$) - Canadian Dollar" },
  BRL: { code: "BRL", symbol: "R$ ", name: "Brazilian Real", display: "BRL (R$) - Brazilian Real" },
  MXN: { code: "MXN", symbol: "Mex$ ", name: "Mexican Peso", display: "MXN (Mex$) - Mexican Peso" },
  CLP: { code: "CLP", symbol: "CLP$ ", name: "Chilean Peso", display: "CLP (CLP$) - Chilean Peso" },
  COP: { code: "COP", symbol: "COL$ ", name: "Colombian Peso", display: "COP (COL$) - Colombian Peso" },
  PEN: { code: "PEN", symbol: "S/ ", name: "Peruvian Sol", display: "PEN (S/) - Peruvian Sol" },
  ARS: { code: "ARS", symbol: "AR$ ", name: "Argentine Peso", display: "ARS (AR$) - Argentine Peso" },

  // Europe (Non-Euro)
  CHF: { code: "CHF", symbol: "CHF ", name: "Swiss Franc", display: "CHF (CHF) - Swiss Franc (Switzerland)" },
  SEK: { code: "SEK", symbol: "kr ", name: "Swedish Krona", display: "SEK (kr) - Swedish Krona" },
  NOK: { code: "NOK", symbol: "kr ", name: "Norwegian Krone", display: "NOK (kr) - Norwegian Krone" },
  DKK: { code: "DKK", symbol: "kr ", name: "Danish Krone", display: "DKK (kr) - Danish Krone" },
  PLN: { code: "PLN", symbol: "zł ", name: "Polish Złoty", display: "PLN (zł) - Polish Złoty" },
  CZK: { code: "CZK", symbol: "Kč ", name: "Czech Koruna", display: "CZK (Kč) - Czech Koruna" },
  HUF: { code: "HUF", symbol: "Ft ", name: "Hungarian Forint", display: "HUF (Ft) - Hungarian Forint" },
  RON: { code: "RON", symbol: "lei ", name: "Romanian Leu", display: "RON (lei) - Romanian Leu" },
  TRY: { code: "TRY", symbol: "₺", name: "Turkish Lira", display: "TRY (₺) - Turkish Lira" },
  RUB: { code: "RUB", symbol: "₽", name: "Russian Ruble", display: "RUB (₽) - Russian Ruble" },

  // Africa
  ZAR: { code: "ZAR", symbol: "R ", name: "South African Rand", display: "ZAR (R) - South African Rand" },
  NGN: { code: "NGN", symbol: "₦", name: "Nigerian Naira", display: "NGN (₦) - Nigerian Naira" },
  KES: { code: "KES", symbol: "KSh ", name: "Kenyan Shilling", display: "KES (KSh) - Kenyan Shilling" },
  GHS: { code: "GHS", symbol: "GH₵ ", name: "Ghanaian Cedi", display: "GHS (GH₵) - Ghanaian Cedi" },
  EGP: { code: "EGP", symbol: "E£ ", name: "Egyptian Pound", display: "EGP (E£) - Egyptian Pound" }
};

const DEFAULT_COMPANY = {
  name: "My Business",
  tagline: "",
  description: "",
  logoUrl: "",
  taxId: "",
  panNo: "",
  email: "",
  phone: "",
  address: "",
  website: "",
  currency: "INR",
  currencySymbol: "₹",
  placeOfSupply: "Tamil Nadu (33)",
  reverseCharge: "No",
  defaultTaxRate: 18,
  bankDetails: {
    bankName: "",
    accountName: "",
    accountNumber: "",
    ifscOrRouting: "",
    swiftCode: "",
    upiId: ""
  },
  ownerWhatsapp: "",
  enableWhatsappAlerts: false,
  invoiceNotesDefault: "1. Goods once sold will not be taken back except for manufacturing defects.\n2. Warranty, if any, is as per manufacturer's terms.\n3. This is a computer generated invoice.",
  termsDefault: "1. Goods once sold will not be taken back except for manufacturing defects.\n2. Warranty, if any, is as per manufacturer's terms.\n3. This is a computer generated invoice."
};

const DEFAULT_CLIENTS = [];
const DEFAULT_ITEMS = [];
const DEFAULT_INVOICES = [];
const DEFAULT_ESTIMATES = [];
const DEFAULT_EXPENSES = [];
const DEFAULT_PAYMENTS = [];
const DEFAULT_VENDOR_BILLS = [];

class StateManager {
  constructor() {
    this.currencies = CURRENCIES_DB;
    this.state = this.getInitialState();
    this.isLoaded = false;
    this._syncVersion = null;
    this._inFlightInitPromise = null;
    this.loadPromise = this.initFromBackend();
  }

  getInitialState() {
    let companyProfile = { ...DEFAULT_COMPANY };
    let savedOwnerWa = null;
    try {
      const activeBiz = typeof localStorage !== 'undefined' ? localStorage.getItem('stashbook_business_id') : null;
      const activeEmail = typeof localStorage !== 'undefined' ? (localStorage.getItem('stashbook_user_email') || '').toLowerCase().trim() : '';
      const savedProfile = typeof localStorage !== 'undefined' ? localStorage.getItem('stashbook_company_profile') : null;
      const parsedP = savedProfile ? JSON.parse(savedProfile) : null;
      const profileMatchesBiz = !parsedP || !activeBiz || activeBiz === 'default-biz' || !parsedP.id || parsedP.id === activeBiz;
      const profileMatchesEmail = !parsedP || !activeEmail || !parsedP.email || String(parsedP.email).toLowerCase().trim() === activeEmail;

      if (profileMatchesBiz && profileMatchesEmail) {
        if (parsedP && typeof parsedP === 'object') {
          companyProfile = { ...companyProfile, ...parsedP };
        }
        const savedOfficialEmail = typeof localStorage !== 'undefined' ? localStorage.getItem('stashbook_official_email') : null;
        if (savedOfficialEmail) companyProfile.email = savedOfficialEmail;
        const savedPhone = typeof localStorage !== 'undefined' ? localStorage.getItem('stashbook_company_phone') : null;
        if (savedPhone) companyProfile.phone = savedPhone;
        savedOwnerWa = typeof localStorage !== 'undefined' ? localStorage.getItem('stashbook_company_owner_whatsapp') : null;
        if (savedOwnerWa) companyProfile.ownerWhatsapp = savedOwnerWa;
        const savedLogo = typeof localStorage !== 'undefined' ? localStorage.getItem('stashbook_company_logo') : null;
        if (savedLogo) companyProfile.logoUrl = savedLogo;
        const savedBizName = typeof localStorage !== 'undefined' ? localStorage.getItem('stashbook_business_name') : null;
        if (savedBizName && savedBizName !== 'StashBook') companyProfile.name = savedBizName;
      }
    } catch (_) {}

    // 1. Instantly rehydrate from last verified synced state
    try {
      const activeBiz = typeof localStorage !== 'undefined' ? localStorage.getItem('stashbook_business_id') : null;
      const cached = typeof localStorage !== 'undefined' ? localStorage.getItem('stashbook_last_synced_state') : null;
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed && typeof parsed === 'object') {
          const matchesBiz = !activeBiz || !parsed.company?.id || activeBiz === 'default-biz' || parsed.company?.id === activeBiz;
          if (matchesBiz) {
            if (parsed.company?.id && (!activeBiz || activeBiz === 'default-biz')) {
              try { localStorage.setItem('stashbook_business_id', parsed.company.id); } catch (_) {}
            }
            const mergedCompany = { ...companyProfile, ...(parsed.company || {}) };
            if (!mergedCompany.ownerWhatsapp && savedOwnerWa) {
              mergedCompany.ownerWhatsapp = savedOwnerWa;
            }
            return {
              company: mergedCompany,
              clients: Array.isArray(parsed.clients) ? parsed.clients : [],
              vendors: Array.isArray(parsed.vendors) ? parsed.vendors : [],
              items: Array.isArray(parsed.items) ? parsed.items : [],
              invoices: Array.isArray(parsed.invoices) ? parsed.invoices : [],
              estimates: Array.isArray(parsed.estimates) ? parsed.estimates : [],
              expenses: Array.isArray(parsed.expenses) ? parsed.expenses : [],
              payments: Array.isArray(parsed.payments) ? parsed.payments : [],
              vendorBills: Array.isArray(parsed.vendorBills) ? parsed.vendorBills : [],
              meta: parsed.meta || {
                lastUpdated: new Date().toISOString(),
                version: "2.0.0",
                source: "PostgreSQL"
              }
            };
          }
        }
      }
    } catch (_) {}

    return {
      company: companyProfile,
      clients: [],
      vendors: [],
      items: [],
      invoices: [],
      estimates: [],
      expenses: [],
      payments: [],
      vendorBills: [],
      meta: {
        lastUpdated: new Date().toISOString(),
        version: "2.0.0",
        source: "PostgreSQL"
      }
    };
  }

  resetToCleanState() {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem('stashbook_last_synced_state');
        localStorage.removeItem('stashbook_payments_local');
      }
    } catch (_) {}
    this.state = {
      company: { ...DEFAULT_COMPANY },
      clients: [],
      vendors: [],
      items: [],
      invoices: [],
      estimates: [],
      expenses: [],
      payments: [],
      vendorBills: [],
      meta: {
        lastUpdated: new Date().toISOString(),
        version: "2.0.0",
        source: "PostgreSQL"
      }
    };
    this.isLoaded = false;
    this.triggerStateUpdate();
  }

  async initFromBackend() {
    if (this._inFlightInitPromise) {
      return this._inFlightInitPromise;
    }

    this._inFlightInitPromise = (async () => {
      this.isLoading = true;
      try {
        try { localStorage.removeItem(STORAGE_KEY); } catch (_) {}

        // Pure GET: Fetch fresh state from PostgreSQL backend (Read-Only)
        if (window.apiClient) {
          const res = await window.apiClient.fetchState();
          if (res && res.success && res.state) {
            const currentBiz = typeof localStorage !== 'undefined' ? localStorage.getItem('stashbook_business_id') : null;
            // Guard against replacing a populated active business with an empty fallback state
            const isFallbackEmpty = res.state.company?.id === 'biz-1789190880312' && currentBiz && currentBiz !== 'biz-1789190880312';
            if (!isFallbackEmpty) {
              this.state = res.state;
              if (res.state.meta && res.state.meta.syncVersion) {
                this._syncVersion = res.state.meta.syncVersion;
              }

              // Merge local products cache so newly added items and roll details are never lost on refresh
              try {
                const localItems = JSON.parse(localStorage.getItem('stashbook_items_local') || '[]');
                if (Array.isArray(localItems) && localItems.length > 0) {
                  if (!Array.isArray(this.state.items)) this.state.items = [];
                  const itemMap = new Map(this.state.items.map(it => [it && it.id, it]));
                  for (const lIt of localItems) {
                    if (lIt && lIt.id) {
                      if (!itemMap.has(lIt.id)) {
                        this.state.items.push(lIt);
                        itemMap.set(lIt.id, lIt);
                      } else {
                        const existing = itemMap.get(lIt.id);
                        const rLen = lIt.lengthPerRoll !== undefined ? lIt.lengthPerRoll : (lIt.rollLength !== undefined ? lIt.rollLength : lIt.roll_length);
                        if (rLen !== undefined) {
                          existing.lengthPerRoll = rLen;
                          existing.rollLength = rLen;
                          existing.roll_length = rLen;
                          existing.length_per_roll = rLen;
                        }
                        if (lIt.location) existing.location = lIt.location;
                        if (lIt.secondaryUnit) existing.secondaryUnit = lIt.secondaryUnit;
                        if (lIt.secondarySellingPrice !== undefined) existing.secondarySellingPrice = lIt.secondarySellingPrice;
                      }
                    }
                  }
                }
              } catch (_) {}

              this._syncLocalCompanyCache(this.state.company);
              this.isLoaded = true;
              this.isLoading = false;
              this.triggerStateUpdate();
              return this.state;
            }
          }
        }
      } catch (err) {
        console.error("[StashBook] Failed to synchronize state with PostgreSQL backend:", err);
        if (window.stashApp && window.stashApp.showToast) {
          window.stashApp.showToast("Backend connection error: " + err.message, "error");
        }
      } finally {
        this.isLoading = false;
        this._inFlightInitPromise = null;
      }
      return this.state;
    })();

    return this._inFlightInitPromise;
  }

  _syncLocalCompanyCache(comp) {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem('stashbook_last_synced_state', JSON.stringify(this.state));
      if (!comp || typeof comp !== 'object') return;
      localStorage.setItem('stashbook_company_profile', JSON.stringify(comp));
      if (comp.id) localStorage.setItem('stashbook_business_id', comp.id);
      if (comp.name) localStorage.setItem('stashbook_business_name', comp.name);
      if (comp.email) localStorage.setItem('stashbook_official_email', comp.email);
      if (comp.phone) localStorage.setItem('stashbook_company_phone', comp.phone);
      else localStorage.removeItem('stashbook_company_phone');
      if (comp.ownerWhatsapp) localStorage.setItem('stashbook_company_owner_whatsapp', comp.ownerWhatsapp);
      else localStorage.removeItem('stashbook_company_owner_whatsapp');
      if (comp.bankDetails && comp.bankDetails.upiId) localStorage.setItem('stashbook_company_upi', comp.bankDetails.upiId);
      else localStorage.removeItem('stashbook_company_upi');
      if (comp.logoUrl) {
        localStorage.setItem('stashbook_company_logo', comp.logoUrl);
      } else {
        localStorage.removeItem('stashbook_company_logo');
        localStorage.removeItem('stashbook_company_logo_thumb');
      }
    } catch (_) {}
  }

  async syncIfChanged() {
    if (!window.apiClient || this._inFlightInitPromise) {
      return { changed: false };
    }
    const base = String(window.apiClient.baseUrl || '');
    if (base.includes('.supabase.co') || base.includes('54321')) {
      return { changed: false };
    }
    try {
      const res = await window.apiClient.get('/api/sync/version', { silent: true });
      if (res && res.success && res.version) {
        if (this._syncVersion && res.version === this._syncVersion) {
          return { changed: false };
        }
        await this.initFromBackend();
        this._syncVersion = res.version;
        return { changed: true };
      }
    } catch (_) {}
    return { changed: false };
  }

  async reloadFromBackend() {
    if (window.apiClient) {
      const res = await window.apiClient.fetchState();
      if (res && res.success && res.state) {
        this.state = res.state;
        if (res.state.meta && res.state.meta.syncVersion) {
          this._syncVersion = res.state.meta.syncVersion;
        }
        this._syncLocalCompanyCache(res.state.company);
        this.triggerStateUpdate();
        return this.state;
      }
    }
    return this.state;
  }

  triggerStateUpdate() {
    try { if (window.stashApp && window.stashApp.updateSidebarBrandAndCurrency) window.stashApp.updateSidebarBrandAndCurrency(); } catch (e) {}
    try { if (window.invoiceStudio && window.invoiceStudio.renderInvoiceList) window.invoiceStudio.renderInvoiceList(); } catch (e) {}
    try { if (window.estimatesStudio && window.estimatesStudio.renderEstimateList) window.estimatesStudio.renderEstimateList(); } catch (e) {}
    try { if (window.contactsStudio && window.contactsStudio.renderAll) window.contactsStudio.renderAll(); } catch (e) {}
    try { if (window.inventoryStudio && window.inventoryStudio.renderInventoryList) window.inventoryStudio.renderInventoryList(); } catch (e) {}
    try { if (window.expensesStudio && window.expensesStudio.render) window.expensesStudio.render(); } catch (e) {}
    try { if (window.vendorBillsStudio && window.vendorBillsStudio.render) window.vendorBillsStudio.render(); } catch (e) {}
    try { if (window.stashApp && window.stashApp.renderDashboard) window.stashApp.renderDashboard(); } catch (e) {}
    try { if (window.stashApp && window.stashApp.renderPaymentsList) window.stashApp.renderPaymentsList(); } catch (e) {}
    try { if (window.chartEngine && window.chartEngine.render) window.chartEngine.render(); } catch (e) {}
    try { if (window.reportsStudio && window.reportsStudio.renderActiveReport) window.reportsStudio.renderActiveReport(); } catch (e) {}
    try { if (window.paymentsIntegrationsStudio && window.paymentsIntegrationsStudio.loadData) window.paymentsIntegrationsStudio.loadData(); } catch (e) {}
    try {
      const pCount = (this.state && Array.isArray(this.state.vendorBills)) ? this.state.vendorBills.length : 0;
      const countEl = document.getElementById("nav-purchases-count") || document.getElementById("nav-vendor-bills-count");
      if (countEl) countEl.textContent = pCount;
    } catch (e) {}
  }

  /**
   * saveState is kept ONLY for one-time legacy import and non-CRUD state mutations
   * (e.g. settings, logo, overdue status updates).
   * Normal CRUD operations (create/update/delete invoice, client, etc.) use granular
   * apiClient methods directly and then call reloadFromBackend() to reconcile.
   */
  saveState(stateObj = this.state) {
    if (stateObj && stateObj.meta) {
      stateObj.meta.lastUpdated = new Date().toISOString();
      stateObj.meta.source = "PostgreSQL";
    }
    this.state = stateObj || this.state;
    // Keep local snapshot in sync without implicitly writing Company Settings to DB
    // (explicit Company Settings / logo updates call apiClient.updateBusiness directly)
    if (stateObj && stateObj.company) {
      try {
        if (stateObj.company.logoUrl) {
          localStorage.setItem('stashbook_company_logo', stateObj.company.logoUrl);
        }
        localStorage.setItem('stashbook_company_profile', JSON.stringify(stateObj.company));
      } catch (_) {}
    }
    setTimeout(() => {
      try {
        localStorage.setItem('stashbook_last_synced_state', JSON.stringify(this.state));
      } catch (_) {}
    }, 150);
  }

  resetToDefault() {
    localStorage.removeItem(STORAGE_KEY);
    this.state = this.getInitialState();
    return this.state;
  }

  exportDataJson() {
    return JSON.stringify(this.state, null, 2);
  }

  importDataJson(jsonStr) {
    try {
      const parsed = JSON.parse(jsonStr);
      if (!parsed.invoices || !parsed.company) {
        throw new Error("Invalid StashBook database format.");
      }
      if (!parsed.company.logoUrl) parsed.company.logoUrl = "";
      if (!parsed.vendorBills) parsed.vendorBills = [];
      this.saveState(parsed);
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  getCurrencySymbol(currency = this.state.company.currency) {
    const curObj = this.currencies[currency];
    if (curObj && curObj.symbol) {
      return curObj.symbol;
    }
    return (currency ? currency + " " : "$");
  }

  formatCurrency(amount, currency = this.state.company.currency) {
    const symbol = this.getCurrencySymbol(currency);
    const num = Number(amount) || 0;
    const isNegative = num < 0;
    const absVal = Math.abs(num).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return (isNegative ? "-" : "") + symbol + absVal;
  }

  getDashboardMetrics() {
    let totalRevenue = 0;
    let clearedCount = 0;
    let outstandingAmount = 0;
    let overdueAmount = 0;
    let totalExpenses = 0;

    this.state.invoices.forEach(inv => {
      if (inv.status === "cancelled" || inv.status === "draft") return;
      const tot = Number(inv.totalAmount || 0);
      const paid = Number(inv.amountPaid || 0);
      let bal = Number(inv.balanceDue);
      if (isNaN(bal) || (bal <= 0 && inv.status !== "paid")) {
        bal = Math.max(0, tot - paid);
      }
      const isSettled = inv.status === "paid" && bal <= 0.005;

      if (isSettled) {
        totalRevenue += tot;
        clearedCount++;
      } else {
        totalRevenue += paid;
        if (bal > 0.005) {
          outstandingAmount += bal;
          if (inv.status === "overdue") {
            overdueAmount += bal;
          }
        }
      }
    });

    this.state.expenses.forEach(exp => {
      totalExpenses += Number(exp.amount || 0);
    });

    // Include vendor bills in payables
    let totalPayables = 0;
    let pendingBills = 0;
    let overdueBills = 0;
    const today = new Date();
    today.setHours(0,0,0,0);

    (this.state.vendorBills || []).forEach(bill => {
      const tot = Number(bill.totalAmount || 0);
      const paid = Number(bill.amountPaid !== undefined ? bill.amountPaid : (bill.paidAmount || 0));
      let balanceDue = Number(bill.balanceDue);
      if (isNaN(balanceDue) || balanceDue <= 0) balanceDue = Math.max(0, tot - paid);
      if (bill.status !== "paid" && bill.status !== "cancelled") {
        totalPayables += balanceDue;
        if (bill.status === "overdue") {
          overdueBills++;
        } else {
          pendingBills++;
        }
      }
    });

    let totalCogs = 0;
    const items = this.state.items || [];
    this.state.invoices.forEach(inv => {
      if (inv.status !== 'cancelled' && Array.isArray(inv.items)) {
        inv.items.forEach(itm => {
          const qty = Number(itm.quantity || 1);
          const catalogItem = items.find(i => i.id === itm.productId || i.id === itm.itemId || (i.name && itm.name && i.name.toLowerCase().trim() === itm.name.toLowerCase().trim()));
          const baseCost = Number(itm.purchasePrice !== undefined ? itm.purchasePrice : (catalogItem?.purchasePrice || catalogItem?.costPrice || 0));
          const factor = this.getUnitConversionFactor ? this.getUnitConversionFactor(itm.unit, catalogItem?.baseUnit || catalogItem?.unit || itm.unit) : 1;
          totalCogs += qty * (baseCost * factor);
        });
      }
    });

    const totalOutlays = totalCogs > 0 ? (totalCogs + totalExpenses) : (totalExpenses + totalPayables);
    const netProfit = totalRevenue - totalOutlays;
    const grossMargin = totalRevenue > 0 ? ((netProfit / totalRevenue) * 100).toFixed(1) : 0;

    // Invoice status counts
    const invoiceStatusCounts = { paid: 0, pending: 0, overdue: 0, draft: 0, partial: 0 };
    this.state.invoices.forEach(inv => {
      invoiceStatusCounts[inv.status] = (invoiceStatusCounts[inv.status] || 0) + 1;
    });

    // Expense categories
    const expenseByCategory = {};
    this.state.expenses.forEach(exp => {
      expenseByCategory[exp.category] = (expenseByCategory[exp.category] || 0) + Number(exp.amount || 0);
    });

    return {
      totalRevenue,
      clearedCount,
      totalInvoices: this.state.invoices.length,
      outstandingAmount,
      overdueAmount,
      totalExpenses,
      netProfit,
      grossMargin,
      totalPayables,
      pendingBills,
      overdueBills,
      invoiceStatusCounts,
      expenseByCategory
    };
  }

  // Get revenue/sales, purchases, expense data grouped by period for charts
  getChartData(timeframe) {
    const invoices = this.state.invoices || [];
    const expenses = this.state.expenses || [];
    const vendorBills = this.state.vendorBills || [];
    const now = new Date();

    const buckets = [];

    if (timeframe === "7D") {
      for (let i = 6; i >= 0; i--) {
        const d = new Date(now);
        d.setDate(d.getDate() - i);
        buckets.push({
          label: d.toLocaleDateString("en-US", { weekday: "short" }),
          dateStr: d.toISOString().split("T")[0],
          revenue: 0,
          purchases: 0,
          expenses: 0,
          profit: 0
        });
      }
      buckets.forEach(b => {
        invoices.forEach(inv => {
          if (inv.dateIssued === b.dateStr && inv.status !== 'draft' && inv.status !== 'cancelled') {
            b.revenue += Number(inv.totalAmount || 0);
          }
        });
        vendorBills.forEach(vb => {
          if (vb.billDate === b.dateStr) {
            b.purchases += Number(vb.totalAmount || 0);
          }
        });
        expenses.forEach(exp => {
          if (exp.date === b.dateStr) {
            b.expenses += Number(exp.amount || 0);
          }
        });
        b.profit = b.revenue - b.purchases - b.expenses;
      });
    } else if (timeframe === "30D") {
      // 4 weeks
      for (let w = 3; w >= 0; w--) {
        const weekStart = new Date(now);
        weekStart.setDate(now.getDate() - (w * 7) - 6);
        const weekEnd = new Date(now);
        weekEnd.setDate(now.getDate() - (w * 7));
        buckets.push({
          label: `Wk ${4 - w}`,
          weekStart: weekStart.toISOString().split("T")[0],
          weekEnd: weekEnd.toISOString().split("T")[0],
          revenue: 0,
          purchases: 0,
          expenses: 0,
          profit: 0
        });
      }
      buckets.forEach(b => {
        invoices.forEach(inv => {
          if (inv.dateIssued >= b.weekStart && inv.dateIssued <= b.weekEnd && inv.status !== 'draft' && inv.status !== 'cancelled') {
            b.revenue += Number(inv.totalAmount || 0);
          }
        });
        vendorBills.forEach(vb => {
          if (vb.billDate >= b.weekStart && vb.billDate <= b.weekEnd) {
            b.purchases += Number(vb.totalAmount || 0);
          }
        });
        expenses.forEach(exp => {
          if (exp.date >= b.weekStart && exp.date <= b.weekEnd) {
            b.expenses += Number(exp.amount || 0);
          }
        });
        b.profit = b.revenue - b.purchases - b.expenses;
      });
    } else if (timeframe === "90D") {
      // Last 3 months
      for (let m = 2; m >= 0; m--) {
        const d = new Date(now.getFullYear(), now.getMonth() - m, 1);
        buckets.push({
          label: d.toLocaleDateString("en-US", { month: "short" }),
          month: d.getMonth(),
          year: d.getFullYear(),
          revenue: 0,
          purchases: 0,
          expenses: 0,
          profit: 0
        });
      }
      buckets.forEach(b => {
        invoices.forEach(inv => {
          if (inv.dateIssued && inv.status !== 'draft' && inv.status !== 'cancelled') {
            const invDate = new Date(inv.dateIssued);
            if (invDate.getMonth() === b.month && invDate.getFullYear() === b.year) {
              b.revenue += Number(inv.totalAmount || 0);
            }
          }
        });
        vendorBills.forEach(vb => {
          if (vb.billDate) {
            const vbDate = new Date(vb.billDate);
            if (vbDate.getMonth() === b.month && vbDate.getFullYear() === b.year) {
              b.purchases += Number(vb.totalAmount || 0);
            }
          }
        });
        expenses.forEach(exp => {
          if (exp.date) {
            const expDate = new Date(exp.date);
            if (expDate.getMonth() === b.month && expDate.getFullYear() === b.year) {
              b.expenses += Number(exp.amount || 0);
            }
          }
        });
        b.profit = b.revenue - b.purchases - b.expenses;
      });
    } else if (timeframe === "1Y") {
      // 4 quarters
      const currentQuarter = Math.floor(now.getMonth() / 3);
      const currentYear = now.getFullYear();
      for (let q = 3; q >= 0; q--) {
        let quarter = currentQuarter - q;
        let year = currentYear;
        while (quarter < 0) { quarter += 4; year--; }
        const qStart = new Date(year, quarter * 3, 1);
        const qEnd = new Date(year, quarter * 3 + 3, 0);
        buckets.push({
          label: `Q${quarter + 1} ${year}`,
          qStart: qStart.toISOString().split("T")[0],
          qEnd: qEnd.toISOString().split("T")[0],
          revenue: 0,
          purchases: 0,
          expenses: 0,
          profit: 0
        });
      }
      buckets.forEach(b => {
        invoices.forEach(inv => {
          if (inv.dateIssued >= b.qStart && inv.dateIssued <= b.qEnd && inv.status !== 'draft' && inv.status !== 'cancelled') {
            b.revenue += Number(inv.totalAmount || 0);
          }
        });
        vendorBills.forEach(vb => {
          if (vb.billDate >= b.qStart && vb.billDate <= b.qEnd) {
            b.purchases += Number(vb.totalAmount || 0);
          }
        });
        expenses.forEach(exp => {
          if (exp.date >= b.qStart && exp.date <= b.qEnd) {
            b.expenses += Number(exp.amount || 0);
          }
        });
        b.profit = b.revenue - b.purchases - b.expenses;
      });
    }

    return buckets;
  }

  calculateInvoiceTotals(items, discountPercent = 0, defaultTaxRate = 18, isInterState = false, applyGst = true) {
    let subtotal = 0;
    let totalDiscount = 0;
    let totalTax = 0;

    const processedItems = items.map(item => {
      const qty = Number(item.quantity) || 1;
      const price = Number(item.price) || 0;
      const disc = Number(item.discountPercent) || 0;
      const taxRate = applyGst ? ((item.taxRate !== undefined && item.taxRate !== null) ? Number(item.taxRate) : ((item.tax_rate !== undefined && item.tax_rate !== null) ? Number(item.tax_rate) : defaultTaxRate)) : 0;

      const rawItemTotal = qty * price;
      const itemDiscAmount = rawItemTotal * (disc / 100);
      const discountedItemTotal = rawItemTotal - itemDiscAmount;
      const itemTaxAmount = applyGst ? (discountedItemTotal * (taxRate / 100)) : 0;

      subtotal += rawItemTotal;
      totalDiscount += itemDiscAmount;
      totalTax += itemTaxAmount;

      return {
        ...item,
        quantity: qty,
        price: price,
        discountPercent: disc,
        taxRate: taxRate,
        total: Number(discountedItemTotal.toFixed(2))
      };
    });

    const discountedSubtotal = subtotal - totalDiscount;
    const grandTotal = Number((discountedSubtotal + totalTax).toFixed(2));

    const taxBreakdown = applyGst
      ? (isInterState
          ? { cgst: 0, sgst: 0, igst: Number(totalTax.toFixed(2)) }
          : { cgst: Number((totalTax / 2).toFixed(2)), sgst: Number((totalTax / 2).toFixed(2)), igst: 0 })
      : { cgst: 0, sgst: 0, igst: 0 };

    return {
      items: processedItems,
      subtotal: Number(subtotal.toFixed(2)),
      discountAmount: Number(totalDiscount.toFixed(2)),
      taxAmount: Number(totalTax.toFixed(2)),
      taxBreakdown: taxBreakdown,
      totalAmount: grandTotal,
      amountInWords: this.numberToIndianWords(grandTotal)
    };
  }

  generateInvoiceNumber() {
    const now = new Date();
    const year = now.getFullYear();
    const fyStartYear = now.getMonth() >= 3 ? year : year - 1;
    const prefix = `RSP/${String(fyStartYear).slice(-2)}-${String(fyStartYear + 1).slice(-2)}/`;
    const existingSet = new Set(
      (this.state.invoices || [])
        .map(inv => (inv && inv.invoiceNumber ? String(inv.invoiceNumber).trim() : ""))
        .filter(Boolean)
    );
    let maxSeq = 0;
    existingSet.forEach(numStr => {
      if (numStr.startsWith(prefix)) {
        const num = parseInt(numStr.replace(prefix, ""), 10);
        if (!isNaN(num) && num > maxSeq) maxSeq = num;
      }
    });
    let nextSeq = maxSeq + 1;
    let candidate = `${prefix}${String(nextSeq).padStart(4, "0")}`;
    while (existingSet.has(candidate)) {
      nextSeq++;
      candidate = `${prefix}${String(nextSeq).padStart(4, "0")}`;
    }
    return candidate;
  }

  generateEstimateNumber() {
    const year = new Date().getFullYear();
    const prefix = `EST-${year}-`;
    let maxSeq = 0;
    (this.state.estimates || []).forEach(est => {
      if (est.estimateNumber && est.estimateNumber.startsWith(prefix)) {
        const num = parseInt(est.estimateNumber.replace(prefix, ""), 10);
        if (!isNaN(num) && num > maxSeq) maxSeq = num;
      }
    });
    const nextSeq = Math.max(maxSeq + 1, (this.state.estimates || []).length + 1);
    return `EST-${year}-${String(nextSeq).padStart(4, "0")}`;
  }

  generateExpenseNumber() {
    const year = new Date().getFullYear();
    const prefix = `EXP-${year}-`;
    let maxSeq = 0;
    (this.state.expenses || []).forEach(exp => {
      if (exp.expenseNumber && exp.expenseNumber.startsWith(prefix)) {
        const num = parseInt(exp.expenseNumber.replace(prefix, ""), 10);
        if (!isNaN(num) && num > maxSeq) maxSeq = num;
      }
    });
    const nextSeq = Math.max(maxSeq + 1, (this.state.expenses || []).length + 1);
    return `EXP-${year}-${String(nextSeq).padStart(4, "0")}`;
  }

  generatePaymentNumber() {
    const year = new Date().getFullYear();
    const prefix = `REC-${year}-`;
    let maxSeq = 0;
    (this.state.payments || []).forEach(pmt => {
      if (pmt.paymentNumber && pmt.paymentNumber.startsWith(prefix)) {
        const num = parseInt(pmt.paymentNumber.replace(prefix, ""), 10);
        if (!isNaN(num) && num > maxSeq) maxSeq = num;
      }
    });
    const nextSeq = Math.max(maxSeq + 1, (this.state.payments || []).length + 1);
    return `REC-${year}-${String(nextSeq).padStart(4, "0")}`;
  }

  generateVendorBillNumber() {
    const year = new Date().getFullYear();
    const prefix = `BILL-${year}-`;
    let maxSeq = 0;
    (this.state.vendorBills || []).forEach(b => {
      if (b.billNumber && b.billNumber.startsWith(prefix)) {
        const num = parseInt(b.billNumber.replace(prefix, ""), 10);
        if (!isNaN(num) && num > maxSeq) maxSeq = num;
      }
    });
    const nextSeq = Math.max(maxSeq + 1, (this.state.vendorBills || []).length + 1);
    return `BILL-${year}-${String(nextSeq).padStart(4, "0")}`;
  }

  // Auto-update overdue status for vendor bills
  updateOverdueStatuses() {
    const today = new Date().toISOString().split("T")[0];
    let changed = false;
    (this.state.vendorBills || []).forEach(bill => {
      if (bill.status !== "paid" && bill.dueDate && bill.dueDate < today && bill.balanceDue > 0) {
        if (bill.status !== "overdue") {
          bill.status = "overdue";
          changed = true;
        }
      }
    });
    if (changed) this.saveState();
  }

  // Universal Unit Normalizer & Factor Calculation (Length: metre/feet/inch, Weight: kg/g, Count: pcs/nos)
  getUnitConversionFactor(unit, baseUnit = "") {
    if (!unit) return 1;
    const u = String(unit).toLowerCase().trim();
    const b = String(baseUnit || "").toLowerCase().trim();

    // Helper matchers for flexible text formats (e.g., "Feet (ft)", "Metre (m)", "1/2 kg", "mtr", "feet", etc.)
    const isFt = (s) => s.includes("feet") || s.includes("foot") || s === "ft" || s.startsWith("ft ") || s.includes("(ft)") || s.includes("ft.");
    const isMtr = (s) => s.includes("metre") || s.includes("meter") || s === "m" || s.startsWith("m ") || s.includes("(m)") || s === "mtr" || s === "mtrs";
    const isInch = (s) => s.includes("inch") || s === "in" || s.includes("(in)") || s.includes("in.");

    const isKg = (s) => (s === "kg" || s.includes("kilogram") || s === "kgs" || s.includes("(kg)")) && !s.includes("½") && !s.includes("¼") && !s.includes("¾");
    const isGram = (s) => (s === "g" || s === "gm" || s.includes("gram")) && !s.includes("kg") && !s.includes("kilo");

    // ── LENGTH CONVERSIONS (Metre <-> Feet <-> Inch) ──
    if (isMtr(b) || (!b && (isFt(u) || isMtr(u) || isInch(u)))) {
      // Base Unit is METRE
      if (isFt(u)) return 0.3048; // 1 foot = 0.3048 metres (1 / 3.28084)
      if (isInch(u)) return 0.0254; // 1 inch = 0.0254 metres
      if (isMtr(u)) return 1;
    } else if (isFt(b)) {
      // Base Unit is FEET
      if (isMtr(u)) return 3.28084; // 1 metre = 3.28084 feet
      if (isInch(u)) return 1 / 12; // 1 inch = 0.08333 feet
      if (isFt(u)) return 1;
    } else if (isInch(b)) {
      // Base Unit is INCH
      if (isMtr(u)) return 39.3701;
      if (isFt(u)) return 12;
      if (isInch(u)) return 1;
    }

    // ── WEIGHT CONVERSIONS (Kilogram <-> Grams & Fractions) ──
    if (isKg(b) || (!b && (isKg(u) || isGram(u) || u.includes("½") || u.includes("¼") || u.includes("¾")))) {
      // Base Unit is KG
      if (u.includes("500") || u.includes("½") || u.includes("1/2")) return 0.5;
      if (u.includes("250") || u.includes("¼") || u.includes("1/4")) return 0.25;
      if (u.includes("750") || u.includes("¾") || u.includes("3/4")) return 0.75;
      if (isGram(u)) return 0.001;
      if (isKg(u)) return 1;
    } else if (isGram(b)) {
      // Base Unit is GRAMS
      if (isKg(u)) return 1000;
      if (u.includes("500") || u.includes("½") || u.includes("1/2")) return 500;
      if (u.includes("250") || u.includes("¼") || u.includes("1/4")) return 250;
      if (u.includes("750") || u.includes("¾") || u.includes("3/4")) return 750;
      if (isGram(u)) return 1;
    }

    // Discrete items (pcs, nos, set, box, roll) default to 1:1
    return 1;
  }

  // Convert number to Indian English Currency Words (Lakhs, Crores, Thousands)
  // Format strictly: "Rupees [Words] Only" with Rupees at the very beginning
  numberToIndianWords(num) {
    const rawVal = Number(num) || 0;
    if (rawVal === 0) return "Zero Rupees Only";
    if (rawVal < 0) return "Negative " + this.numberToIndianWords(Math.abs(rawVal));

    const rupeesPart = Math.floor(rawVal);
    const paisePart = Math.round((rawVal - rupeesPart) * 100);

    const a = ['', 'One ', 'Two ', 'Three ', 'Four ', 'Five ', 'Six ', 'Seven ', 'Eight ', 'Nine ', 'Ten ', 'Eleven ', 'Twelve ', 'Thirteen ', 'Fourteen ', 'Fifteen ', 'Sixteen ', 'Seventeen ', 'Eighteen ', 'Nineteen '];
    const b = ['', '', 'Twenty ', 'Thirty ', 'Forty ', 'Fifty ', 'Sixty ', 'Seventy ', 'Eighty ', 'Ninety '];

    function inWords(n) {
      if (n < 20) return a[n];
      const digit = n % 10;
      return b[Math.floor(n / 10)] + (digit ? a[digit] : '');
    }

    function convertGroup(n) {
      let res = '';
      if (n >= 100) {
        res += a[Math.floor(n / 100)] + 'Hundred ';
        n %= 100;
      }
      if (n > 0) {
        res += inWords(n);
      }
      return res;
    }

    function convertAmount(val) {
      if (val === 0) return '';
      let str = '';
      const crore = Math.floor(val / 10000000);
      val %= 10000000;
      const lakh = Math.floor(val / 100000);
      val %= 100000;
      const thousand = Math.floor(val / 1000);
      val %= 1000;
      const hundred = val;

      if (crore) str += convertGroup(crore) + 'Crore ';
      if (lakh) str += convertGroup(lakh) + 'Lakh ';
      if (thousand) str += convertGroup(thousand) + 'Thousand ';
      if (hundred) str += convertGroup(hundred);
      return str.trim();
    }

    const rupeesWords = convertAmount(rupeesPart);
    const paiseWords = paisePart > 0 ? convertAmount(paisePart) : '';

    if (rupeesWords && paiseWords) {
      return `${rupeesWords} Rupees and ${paiseWords} Paise Only`;
    } else if (rupeesWords) {
      return `${rupeesWords} Rupees Only`;
    } else if (paiseWords) {
      return `${paiseWords} Paise Only`;
    }
    return "Zero Rupees Only";
  }
}

window.stashState = new StateManager();
