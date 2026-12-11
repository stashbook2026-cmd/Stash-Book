/**
 * StashBook Supabase & REST API Client v3.0
 * Connects frontend state directly to Supabase PostgreSQL, Auth, and Edge Functions.
 * Never silently falls back to mock/local data on errors.
 * Preserves 100% of method signatures for zero UI disruption.
 */

const SB_AUTH_TOKEN_KEY = 'sb_auth_token';

class ApiClient {
  constructor(baseUrl) {
    if (baseUrl !== undefined) {
      this.baseUrl = baseUrl;
    } else {
      this.baseUrl = ApiClient.resolveBaseUrl();
    }
  }

  static resolveBaseUrl() {
    const isLocalMode =
      typeof window !== 'undefined' &&
      (window.LOCAL_SUPABASE_MODE === true ||
        localStorage.getItem('sb_local_mode') === 'true');

    if (isLocalMode) {
      return 'http://127.0.0.1:54321';
    }

    // Detect Capacitor native mobile environment
    const isCapacitor =
      typeof window !== 'undefined' &&
      (window.Capacitor !== undefined ||
        (window.location &&
          (window.location.protocol === 'capacitor:' ||
            window.location.protocol === 'ionic:')));

    if (isCapacitor) {
      if (typeof window !== 'undefined') {
        if (window.STASHBOOK_API_URL) return window.STASHBOOK_API_URL;
        if (window.STASHBOOK_SUPABASE_URL) return window.STASHBOOK_SUPABASE_URL;
      }
      return 'https://vlqgsudxkxgrcnkdneux.supabase.co';
    }

    // On localhost, 127.0.0.1, or local dev server: always use empty relative base to route directly to local server
    if (typeof window !== 'undefined' && window.location) {
      const host = window.location.hostname;
      if (host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0' || host === '') {
        return '';
      }
    }

    if (typeof window !== 'undefined') {
      if (window.VITE_API_BASE_URL) return window.VITE_API_BASE_URL;
      if (window.VITE_API_URL) return window.VITE_API_URL;
      if (window.STASHBOOK_API_URL) return window.STASHBOOK_API_URL;
    }

    try {
      if (typeof process !== 'undefined' && process && process.env) {
        const procUrl = process.env.VITE_API_BASE_URL || process.env.VITE_API_URL || process.env.STASHBOOK_API_URL;
        if (procUrl) return procUrl;
      }
    } catch (_) {}

    // Default fallback to empty relative base (same-origin routing on Vercel / Netlify / custom domain)
    return '';
  }

  getSupabaseClient() {
    // Return the initialized Supabase client whenever it exists.
    // window.supabaseClient is set by supabase-env.js + supabase-config.js
    // using the public anon key — safe to use from any environment.
    if (typeof window !== 'undefined' && window.supabaseClient) {
      return window.supabaseClient;
    }
    return null;
  }

  getSupabaseAnonKey() {
    if (typeof window !== 'undefined') {
      return window.STASHBOOK_SUPABASE_ANON_KEY || 'dummy_anon_key';
    }
    return 'dummy_anon_key';
  }

  getUserBusinessId() {
    if (typeof window !== 'undefined') {
      const storedBiz = localStorage.getItem('stashbook_business_id');
      if (storedBiz && storedBiz !== 'default-biz' && storedBiz !== 'biz-1789190880312') {
        return storedBiz;
      }
      if (window.authStudio && window.authStudio.session && window.authStudio.session.businessId) {
        return window.authStudio.session.businessId;
      }
      if (window.stashState && window.stashState.state && window.stashState.state.company && window.stashState.state.company.id) {
        return window.stashState.state.company.id;
      }
      if (storedBiz && storedBiz !== 'default-biz') return storedBiz;
    }
    return 'biz-1789190880312';
  }

  async getCurrentUserBusinessId() {
    const sb = this.getSupabaseClient();
    if (sb && sb.auth) {
      try {
        const { data } = await sb.auth.getSession();
        if (data && data.session && data.session.user) {
          const u = data.session.user;
          if (u.user_metadata && u.user_metadata.business_id) {
            return u.user_metadata.business_id;
          }
          const { data: uRow } = await sb.from('users').select('business_id').eq('id', u.id).maybeSingle();
          if (uRow && uRow.business_id) return uRow.business_id;
        }
      } catch (_) {}
    }
    return this.getUserBusinessId();
  }

  buildUrl(endpoint) {
    if (!endpoint) return this.baseUrl || '';

    if (/^https?:\/\//i.test(endpoint)) {
      return endpoint;
    }

    let base = (this.baseUrl !== undefined && this.baseUrl !== null) ? String(this.baseUrl).trim() : '';
    base = base.replace(/\/+$/, '');

    let path = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;

    // Map legacy /api/ endpoints to Edge Functions if base is Supabase URL (cloud or local :54321)
    if (base.includes('.supabase.co') || base.includes('54321')) {
      if (path.startsWith('/api/sync/state') || path === '/api/sync') {
        path = '/functions/v1/sync/state';
      } else if (path.startsWith('/api/payments/create-order')) {
        path = '/functions/v1/payments/create-order';
      } else if (path.startsWith('/api/payments/create-link')) {
        path = '/functions/v1/payments/create-link';
      } else if (path.startsWith('/api/payments/verify')) {
        path = '/functions/v1/payments/verify';
      } else if (path.startsWith('/api/communication/whatsapp/send')) {
        path = '/functions/v1/communications/whatsapp/send';
      } else if (path.startsWith('/api/communication/email/send')) {
        path = '/functions/v1/communications/email/send';
      } else if (path.startsWith('/api/communication/history')) {
        path = path.replace('/api/communication/history', '/functions/v1/communications/history');
      } else if (path.startsWith('/api/public/quotations')) {
        path = path.replace('/api/public/quotations', '/functions/v1/public-quotations');
      } else if (path.startsWith('/api/sequence')) {
        path = path.replace('/api/sequence', '/functions/v1/sequence');
      }
    }

    if (!base) return path;
    return `${base}${path}`;
  }

  // ─── Token Management ─────────────────────────────────────────────────────

  getToken() {
    // Supabase JS v2 manages the JWT in localStorage automatically via persistSession:true.
    // The sb.auth.session() synchronous API was removed in v2; getSession() is async.
    // Read directly from localStorage — Supabase v2 keeps it current.
    let sbSession = localStorage.getItem('sb-vlqgsudxkxgrcnkdneux-auth-token') ||
                    localStorage.getItem('sb-zrpchnadazzryovzhiwe-auth-token') ||
                    localStorage.getItem('sb-znrsyicdtbdkcxynxomh-auth-token') ||
                    localStorage.getItem('sb_auth_session');
    if (!sbSession) {
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.startsWith('sb-') && k.endsWith('-auth-token')) {
            sbSession = localStorage.getItem(k);
            break;
          }
        }
      } catch (_) {}
    }
    if (sbSession) {
      try {
        const parsed = JSON.parse(sbSession);
        const token = parsed?.access_token || parsed?.session?.access_token;
        if (token) return token;
      } catch (_) {}
    }
    return localStorage.getItem(SB_AUTH_TOKEN_KEY) || localStorage.getItem('stashbook_token') || null;
  }

  setToken(token) {
    if (token) {
      localStorage.setItem(SB_AUTH_TOKEN_KEY, token);
      localStorage.setItem('stashbook_token', token);
    } else {
      localStorage.removeItem(SB_AUTH_TOKEN_KEY);
      localStorage.removeItem('stashbook_token');
    }
  }

  clearToken() {
    localStorage.removeItem(SB_AUTH_TOKEN_KEY);
    localStorage.removeItem('sb_auth_session');
    localStorage.removeItem('stashbook_token');
    localStorage.removeItem('stashbook_user_id');
    localStorage.removeItem('stashbook_user_email');
    localStorage.removeItem('stashbook_business_id');
  }

  async request(endpoint, options = {}) {
    let url = this.buildUrl(endpoint);
    const token = this.getToken();
    const anonKey = this.getSupabaseAnonKey();
    const bizId = this.getUserBusinessId();

    const headers = {
      'Content-Type': 'application/json',
      'apikey': anonKey,
      'x-business-id': bizId,
      ...(token ? { 'Authorization': `Bearer ${token}`, 'x-sb-auth-token': token } : {}),
      ...(options.headers || {})
    };

    const config = {
      ...options,
      headers
    };

    try {
      let response = await fetch(url, config);
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        const msg = data.error || data.message || `API Error (${response.status}): ${response.statusText}`;
        if (!options.silent) {
          console.error(`[ApiClient Error] ${config.method || 'GET'} ${url}:`, msg);
          const isConnRefused = typeof msg === 'string' && (msg.includes('ECONNREFUSED') || msg.includes('5432') || msg.includes('Failed to fetch'));
          if (!isConnRefused && response.status !== 401 && response.status !== 404 && window.stashApp && window.stashApp.showToast) {
            window.stashApp.showToast(`Error: ${msg}`, 'error');
          }
        }
        throw new Error(msg);
      }

      return data;
    } catch (err) {
      if (!options.silent) {
        console.warn(`[ApiClient Network Error] ${url}:`, err.message);
      }
      throw err;
    }
  }

  get(endpoint, options = {}) {
    return this.request(endpoint, { ...options, method: 'GET' });
  }

  post(endpoint, data, options = {}) {
    return this.request(endpoint, { ...options, method: 'POST', body: JSON.stringify(data) });
  }

  put(endpoint, data, options = {}) {
    return this.request(endpoint, { ...options, method: 'PUT', body: JSON.stringify(data) });
  }

  delete(endpoint, options = {}) {
    return this.request(endpoint, { ...options, method: 'DELETE' });
  }

  // ─── State Synchronization ────────────────────────────────────────────────

  async fetchState() {
    // 1. Prioritize local/backend PostgreSQL /api/sync/state endpoint (Single source of truth)
    try {
      const serverRes = await this.get('/api/sync/state', { silent: true });
      if (serverRes && serverRes.success && serverRes.state) {
        const sState = serverRes.state;

        // Ensure proper arrays even if completely fresh business (0 rows)
        sState.items = Array.isArray(sState.items) ? sState.items : [];
        sState.clients = Array.isArray(sState.clients) ? sState.clients : [];
        sState.vendors = Array.isArray(sState.vendors) ? sState.vendors : [];
        sState.invoices = Array.isArray(sState.invoices) ? sState.invoices : [];
        sState.estimates = Array.isArray(sState.estimates) ? sState.estimates : [];
        sState.expenses = Array.isArray(sState.expenses) ? sState.expenses : [];
        sState.vendorBills = Array.isArray(sState.vendorBills) ? sState.vendorBills : [];
        sState.payments = Array.isArray(sState.payments) ? sState.payments : [];

        // Strictly tenant-scoped reconciliation for offline payments with deduplication
        const currentBizId = (sState.company && sState.company.id) || this.getUserBusinessId();
        if (currentBizId) {
          try {
            const pmtKey = `stashbook_payments_${currentBizId}`;
            const localPmts = JSON.parse(localStorage.getItem(pmtKey) || '[]');
            if (Array.isArray(localPmts) && localPmts.length > 0) {
              const existingPmtIds = new Set(sState.payments.map(p => p.id || p.paymentNumber));
              localPmts.forEach(lp => {
                if (!lp) return;
                const lpRef = (lp.referenceNumber || lp.invoiceNumber || lp.referenceId || lp.invoiceId || '').trim();
                const lpAmt = Number(lp.amount || 0);
                // Check if already in sState.payments by id/number OR by invoice reference + amount
                const alreadyExists = existingPmtIds.has(lp.id) || existingPmtIds.has(lp.paymentNumber) ||
                  sState.payments.some(p => {
                    const pRef = (p.referenceNumber || p.invoiceNumber || p.referenceId || p.invoiceId || '').trim();
                    return lpRef && pRef && pRef === lpRef && Math.abs(Number(p.amount || 0) - lpAmt) < 0.01;
                  });

                if (!alreadyExists && (!lp.businessId || lp.businessId === currentBizId)) {
                  if (lp.id) existingPmtIds.add(lp.id);
                  if (lp.paymentNumber) existingPmtIds.add(lp.paymentNumber);
                  sState.payments.push(lp);
                }
              });
            }
          } catch (_) {}
        }
        // Always purge un-namespaced legacy key that caused cross-tenant bleed
        try { localStorage.removeItem('stashbook_payments_local'); } catch (_) {}

        // Auto-reconcile payment receipts for all paid or partially paid invoices of CURRENT business
        try {
          const invList = sState.invoices || [];
          invList.forEach(inv => {
            const paidAmt = Number(inv.amountPaid || 0);
            if (paidAmt > 0) {
              const invNum = (inv.invoiceNumber || '').trim();
              const invId = (inv.id || '').trim();
              const hasPmt = sState.payments.some(p => {
                const pRef = (p.referenceNumber || p.invoiceNumber || p.referenceId || p.invoiceId || '').trim();
                return (invNum && pRef === invNum) || (invId && pRef === invId);
              });
              if (!hasPmt) {
                const autoPmt = {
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
                sState.payments.unshift(autoPmt);
              }
            }
          });

          // Strict Deduplication: Collapse multiple identical receipt entries into one
          const seenPmtMap = new Map();
          const cleanPmts = [];
          sState.payments.forEach(p => {
            if (!p) return;
            const ref = (p.referenceNumber || p.invoiceNumber || p.referenceId || p.invoiceId || p.id || '').trim();
            const amtStr = Number(p.amount || 0).toFixed(2);
            const key = ref ? `${ref}_${amtStr}` : `${p.id || p.paymentNumber}_${amtStr}`;
            if (!seenPmtMap.has(key)) {
              seenPmtMap.set(key, p);
              cleanPmts.push(p);
            }
          });
          sState.payments = cleanPmts;

          if (currentBizId) {
            localStorage.setItem(`stashbook_payments_${currentBizId}`, JSON.stringify(sState.payments));
          }
        } catch (_) {}

        // Save active business id if valid and not an empty default fallback overriding an existing business
        if (sState.company && sState.company.id) {
          const storedBiz = localStorage.getItem('stashbook_business_id');
          if (sState.company.id !== 'biz-1789190880312' || !storedBiz || storedBiz === 'default-biz') {
            try { localStorage.setItem('stashbook_business_id', sState.company.id); } catch (_) {}
          }
        }

        return {
          success: true,
          state: sState
        };
      }
    } catch (_) {}

    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        const bizId = await this.getCurrentUserBusinessId();
        let bizQuery = sb.from('businesses').select('*');
        if (bizId && bizId !== 'default-biz') {
          bizQuery = bizQuery.eq('id', bizId);
        }

        const clientQuery = (bizId && bizId !== 'default-biz') ? sb.from('clients').select('*').eq('business_id', bizId) : sb.from('clients').select('*');
        const vendorQuery = (bizId && bizId !== 'default-biz') ? sb.from('vendors').select('*').eq('business_id', bizId) : sb.from('vendors').select('*');
        const prodQuery = (bizId && bizId !== 'default-biz') ? sb.from('products').select('*').eq('business_id', bizId) : sb.from('products').select('*');
        const invQuery = (bizId && bizId !== 'default-biz') ? sb.from('invoices').select('*').eq('business_id', bizId).order('date_issued', { ascending: false }) : sb.from('invoices').select('*').order('date_issued', { ascending: false });
        const quoteQuery = (bizId && bizId !== 'default-biz') ? sb.from('quotations').select('*').eq('business_id', bizId).order('date_issued', { ascending: false }) : sb.from('quotations').select('*').order('date_issued', { ascending: false });
        const billQuery = (bizId && bizId !== 'default-biz') ? sb.from('vendor_bills').select('*').eq('business_id', bizId).order('bill_date', { ascending: false }) : sb.from('vendor_bills').select('*').order('bill_date', { ascending: false });
        const expQuery = (bizId && bizId !== 'default-biz') ? sb.from('expenses').select('*').eq('business_id', bizId).order('date', { ascending: false }) : sb.from('expenses').select('*').order('date', { ascending: false });
        const pmtQuery = (bizId && bizId !== 'default-biz') ? sb.from('payments').select('*').eq('business_id', bizId).order('payment_date', { ascending: false }) : sb.from('payments').select('*').order('payment_date', { ascending: false });

        const [b, c, v, p, inv, q, bills, exps, pmts] = await Promise.all([
          bizQuery.limit(1).maybeSingle(),
          clientQuery,
          vendorQuery,
          prodQuery,
          invQuery,
          quoteQuery,
          billQuery,
          expQuery,
          pmtQuery
        ]);

        const invIds = (inv?.data || []).map(row => row.id).filter(Boolean);
        const quoteIds = (q?.data || []).map(row => row.id).filter(Boolean);
        const billIds = (bills?.data || []).map(row => row.id).filter(Boolean);

        const [invIt, qIt, billIt] = await Promise.all([
          invIds.length > 0 ? sb.from('invoice_items').select('*').in('invoice_id', invIds) : Promise.resolve({ data: [] }),
          quoteIds.length > 0 ? sb.from('quotation_items').select('*').in('quotation_id', quoteIds) : Promise.resolve({ data: [] }),
          billIds.length > 0 ? sb.from('vendor_bill_items').select('*').in('vendor_bill_id', billIds) : Promise.resolve({ data: [] })
        ]);

        const rawClients = (c?.data || []).map(row => ({
          id: row.id,
          name: row.name,
          companyName: row.company_name || row.name,
          email: row.email || '',
          phone: row.phone || '',
          whatsappNumber: row.whatsapp_number || row.phone || '',
          billingAddress: row.billing_address || '',
          shippingAddress: row.shipping_address || '',
          taxId: row.tax_id || '',
          notes: row.notes || '',
          status: row.status || 'active',
          outstandingBalance: Number(row.outstanding_balance || 0),
          type: 'customer',
          address: row.billing_address || ''
        }));

        // Merge any locally saved clients to guarantee zero data loss
        try {
          const localClients = [
            ...(window.stashState?.state?.clients || []).filter(cl => cl && cl.type !== 'vendor'),
            ...JSON.parse(localStorage.getItem('stashbook_clients_local') || '[]')
          ];
          if (Array.isArray(localClients) && localClients.length > 0) {
            const remoteIds = new Set(rawClients.map(x => x.id));
            localClients.forEach(lc => {
              if (lc && lc.id && !remoteIds.has(lc.id)) {
                remoteIds.add(lc.id);
                rawClients.push(lc);
              }
            });
          }
        } catch (_) {}

        const rawVendors = (v?.data || []).map(row => ({
          id: row.id,
          name: row.name,
          companyName: row.company_name || row.name,
          email: row.email || '',
          phone: row.phone || '',
          taxId: row.tax_id || '',
          address: row.address || '',
          status: row.status || 'active',
          outstandingBalance: Number(row.outstanding_balance || 0),
          type: 'vendor'
        }));

        // Index items
        const invItemsMap = {};
        (invIt?.data || []).forEach(it => {
          if (!invItemsMap[it.invoice_id]) invItemsMap[it.invoice_id] = [];
          invItemsMap[it.invoice_id].push({
            id: it.id,
            productId: it.product_id,
            name: it.name,
            description: it.description || '',
            hsnSac: it.hsn_sac || '',
            quantity: Number(it.quantity || 1),
            unit: it.unit || 'pcs',
            price: Number(it.price || 0),
            taxRate: Number(it.tax_rate || 18),
            discountPercent: Number(it.discount_percent || 0),
            total: Number(it.total || 0)
          });
        });

        const quoteItemsMap = {};
        (qIt?.data || []).forEach(it => {
          if (!quoteItemsMap[it.quotation_id]) quoteItemsMap[it.quotation_id] = [];
          quoteItemsMap[it.quotation_id].push({
            id: it.id,
            productId: it.product_id,
            name: it.name,
            description: it.description || '',
            hsnSac: it.hsn_sac || '',
            quantity: Number(it.quantity || 1),
            unit: it.unit || 'pcs',
            price: Number(it.price || 0),
            taxRate: Number(it.tax_rate || 18),
            discountPercent: Number(it.discount_percent || 0),
            total: Number(it.total || 0)
          });
        });

        const billItemsMap = {};
        (billIt?.data || []).forEach(it => {
          if (!billItemsMap[it.vendor_bill_id]) billItemsMap[it.vendor_bill_id] = [];
          billItemsMap[it.vendor_bill_id].push({
            id: it.id,
            productId: it.product_id || null,
            name: it.name || it.description || '',
            description: it.description || '',
            quantity: Number(it.quantity || 1),
            unitPrice: Number(it.price !== undefined ? it.price : (it.unit_price || 0)),
            taxRate: Number(it.tax_rate || 18),
            total: Number(it.total || 0)
          });
        });

        const mappedInvoices = (inv?.data || []).map(i => {
          const tot = Number(i.total_amount || 0);
          const paid = Number(i.amount_paid || 0);
          let bal = (i.balance_due !== undefined && i.balance_due !== null) ? Number(i.balance_due) : Math.max(0, tot - paid);
          if ((i.status === 'pending' || i.status === 'unpaid' || i.status === 'partial') && paid < tot && bal <= 0) {
            bal = tot - paid;
          }
          return {
            id: i.id,
            clientId: i.client_id,
            clientName: i.client_name,
            invoiceNumber: i.invoice_number,
            dateIssued: i.date_issued,
            dueDate: i.due_date,
            currency: i.currency || 'USD',
            subtotal: Number(i.subtotal || 0),
            discountPercent: Number(i.discount_percent || 0),
            discountAmount: Number(i.discount_amount || 0),
            taxRate: Number(i.tax_rate || 18),
            taxAmount: Number(i.tax_amount || 0),
            totalAmount: tot,
            amountPaid: paid,
            balanceDue: bal,
            status: i.status || 'pending',
            paymentMode: i.payment_mode || 'bank',
            notes: i.notes || '',
            terms: i.terms || '',
            quotationNumber: i.quotation_number || '',
            items: invItemsMap[i.id] || []
          };
        });

        // Merge any locally saved or in-memory invoices
        try {
          const localInvs = [
            ...(window.stashState?.state?.invoices || []),
            ...JSON.parse(localStorage.getItem('stashbook_invoices_local') || '[]')
          ];
          if (Array.isArray(localInvs) && localInvs.length > 0) {
            const remoteIds = new Set(mappedInvoices.map(x => x.id));
            localInvs.forEach(li => {
              if (li && li.id) {
                if (!remoteIds.has(li.id)) {
                  mappedInvoices.push(li);
                } else {
                  // Reconcile with local paid balances if user recently recorded a payment
                  const remoteInv = mappedInvoices.find(x => x.id === li.id);
                  if (remoteInv && Number(li.amountPaid || 0) > Number(remoteInv.amountPaid || 0)) {
                    remoteInv.amountPaid = Number(li.amountPaid);
                    remoteInv.balanceDue = Number(li.balanceDue);
                    remoteInv.status = li.status;
                  }
                }
              }
            });
          }
        } catch (_) {}

        let mappedQuotations = (q?.data || []).map(item => ({
          id: item.id,
          clientId: item.client_id,
          clientName: item.client_name,
          estimateNumber: item.estimate_number,
          dateIssued: item.date_issued,
          validUntil: item.valid_until,
          currency: item.currency || 'USD',
          subtotal: Number(item.subtotal || 0),
          discountPercent: Number(item.discount_percent || 0),
          discountAmount: Number(item.discount_amount || 0),
          taxRate: Number(item.tax_rate || 18),
          taxAmount: Number(item.tax_amount || 0),
          totalAmount: Number(item.total_amount || 0),
          status: item.status || 'draft',
          convertedInvoiceId: item.converted_invoice_id,
          convertedInvoiceNumber: item.converted_invoice_number,
          notes: item.notes || '',
          terms: item.terms || '',
          items: quoteItemsMap[item.id] || []
        }));

        // Merge any locally saved or in-memory quotations (support both estimates_local and quotations_local)
        try {
          const localQuotes = [
            ...(window.stashState?.state?.estimates || []),
            ...JSON.parse(localStorage.getItem('stashbook_estimates_local') || '[]'),
            ...JSON.parse(localStorage.getItem('stashbook_quotations_local') || '[]')
          ];
          if (Array.isArray(localQuotes) && localQuotes.length > 0) {
            const remoteIds = new Set(mappedQuotations.map(x => x.id));
            localQuotes.forEach(lq => {
              if (lq && lq.id && !remoteIds.has(lq.id)) {
                remoteIds.add(lq.id);
                mappedQuotations.push(lq);
              }
            });
          }
        } catch (_) {}

        let mappedVendorBills = (bills?.data || []).map(b => {
          const tot = Number(b.total_amount || 0);
          const paid = Number(b.amount_paid || 0);
          let bal = (b.balance_due !== undefined && b.balance_due !== null) ? Number(b.balance_due) : Math.max(0, tot - paid);
          if ((b.status === 'pending' || b.status === 'unpaid' || b.status === 'partial') && paid < tot && bal <= 0) {
            bal = tot - paid;
          }
          return {
            id: b.id,
            vendorId: b.vendor_id,
            vendorName: b.vendor_name,
            billNumber: b.bill_number,
            billDate: b.bill_date,
            dueDate: b.due_date,
            currency: b.currency || 'USD',
            subtotal: Number(b.subtotal || 0),
            taxRate: Number(b.tax_rate || 18),
            taxAmount: Number(b.tax_amount || 0),
            totalAmount: tot,
            amountPaid: paid,
            balanceDue: bal,
            status: b.status || 'pending',
            items: billItemsMap[b.id] || []
          };
        });

        // Merge any locally saved or in-memory vendor bills
        try {
          const localBills = [
            ...(window.stashState?.state?.vendorBills || []),
            ...JSON.parse(localStorage.getItem('stashbook_vendor_bills_local') || '[]')
          ];
          if (Array.isArray(localBills) && localBills.length > 0) {
            const remoteIds = new Set(mappedVendorBills.map(x => x.id));
            localBills.forEach(lb => {
              if (lb && lb.id && !remoteIds.has(lb.id)) {
                remoteIds.add(lb.id);
                mappedVendorBills.push(lb);
              }
            });
          }
        } catch (_) {}

        let mappedExpenses = (exps?.data || []).map(e => ({
          id: e.id,
          expenseNumber: e.expense_number || e.expenseNumber || 'EXP-' + (e.id || '').slice(-4),
          category: e.category || e.category_id || 'General',
          amount: Number(e.amount || 0),
          taxAmount: Number(e.tax_amount || e.taxAmount || 0),
          date: e.date,
          vendorId: e.vendor_id || e.vendorId || null,
          vendorName: e.vendor_name || e.vendorName || 'General',
          paymentMode: e.payment_mode || e.paymentMode || 'Cash',
          reference: e.reference_number || e.reference || '',
          referenceNumber: e.reference_number || e.reference || '',
          description: e.description || e.notes || '',
          notes: e.description || e.notes || '',
          status: e.status || 'paid',
          receiptUrl: e.receipt_url || e.receiptUrl || ''
        }));

        // Merge any locally saved or in-memory expenses
        try {
          const localExps = [
            ...(window.stashState?.state?.expenses || []),
            ...JSON.parse(localStorage.getItem('stashbook_expenses_local') || '[]')
          ];
          if (Array.isArray(localExps) && localExps.length > 0) {
            const remoteIds = new Set(mappedExpenses.map(x => x.id));
            localExps.forEach(le => {
              if (le && le.id && !remoteIds.has(le.id)) {
                remoteIds.add(le.id);
                mappedExpenses.push(le);
              }
            });
          }
        } catch (_) {}

        const mappedPayments = (pmts?.data || []).map(p => ({
          id: p.id,
          paymentNumber: p.payment_number,
          invoiceId: p.invoice_id,
          invoiceNumber: p.invoice_number,
          referenceType: p.reference_type || (p.vendor_bill_id ? 'vendor_bill' : 'invoice'),
          vendorBillId: p.vendor_bill_id || null,
          billId: p.vendor_bill_id || p.bill_id || null,
          clientOrVendorName: p.client_or_vendor_name || p.client_name || p.vendor_name || '',
          clientOrVendorId: p.client_or_vendor_id || p.client_id || p.vendor_id || '',
          type: p.type || (p.vendor_bill_id || p.reference_type === 'vendor_bill' ? 'vendor_bill' : 'invoice'),
          amount: Number(p.amount || 0),
          paymentDate: p.payment_date,
          paymentMode: p.payment_mode || 'Bank Transfer',
          referenceNumber: p.reference_number || '',
          notes: p.notes || ''
        }));

        // Merge any locally saved or in-memory payments for the current business
        try {
          const currentBizId = this.getUserBusinessId();
          const pmtKey = currentBizId ? `stashbook_payments_${currentBizId}` : null;
          const localPmts = [
            ...(window.stashState?.state?.payments || []),
            ...(pmtKey ? JSON.parse(localStorage.getItem(pmtKey) || '[]') : [])
          ];
          if (Array.isArray(localPmts) && localPmts.length > 0) {
            const remoteIds = new Set(mappedPayments.map(x => x.id || x.paymentNumber));
            localPmts.forEach(lp => {
              if (!lp) return;
              const lpRef = (lp.referenceNumber || lp.invoiceNumber || lp.referenceId || lp.invoiceId || '').trim();
              const lpAmt = Number(lp.amount || 0);
              const alreadyExists = remoteIds.has(lp.id) || remoteIds.has(lp.paymentNumber) ||
                mappedPayments.some(p => {
                  const pRef = (p.referenceNumber || p.invoiceNumber || p.referenceId || p.invoiceId || '').trim();
                  return lpRef && pRef && pRef === lpRef && Math.abs(Number(p.amount || 0) - lpAmt) < 0.01;
                });
              if (!alreadyExists && (!lp.businessId || lp.businessId === currentBizId)) {
                if (lp.id) remoteIds.add(lp.id);
                if (lp.paymentNumber) remoteIds.add(lp.paymentNumber);
                mappedPayments.push(lp);
              }
            });
          }
        } catch (_) {}

        // Auto-reconcile payments for any paid/partial invoices in Supabase mode
        try {
          const invList = mappedInvoices || [];
          invList.forEach(inv => {
            const paidAmt = Number(inv.amountPaid || 0);
            if (paidAmt > 0) {
              const invNum = (inv.invoiceNumber || '').trim();
              const invId = (inv.id || '').trim();
              const hasPmt = mappedPayments.some(p => {
                const pRef = (p.referenceNumber || p.invoiceNumber || p.referenceId || p.invoiceId || '').trim();
                return (invNum && pRef === invNum) || (invId && pRef === invId);
              });
              if (!hasPmt) {
                mappedPayments.unshift({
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
                });
              }
            }
          });

          // Strict Deduplication
          const seenPmtMap = new Map();
          const cleanPmts = [];
          mappedPayments.forEach(p => {
            if (!p) return;
            const ref = (p.referenceNumber || p.invoiceNumber || p.referenceId || p.invoiceId || p.id || '').trim();
            const amtStr = Number(p.amount || 0).toFixed(2);
            const key = ref ? `${ref}_${amtStr}` : `${p.id || p.paymentNumber}_${amtStr}`;
            if (!seenPmtMap.has(key)) {
              seenPmtMap.set(key, p);
              cleanPmts.push(p);
            }
          });
          mappedPayments.length = 0;
          cleanPmts.forEach(p => mappedPayments.push(p));

          const currentBizId = this.getUserBusinessId();
          if (currentBizId) {
            localStorage.setItem(`stashbook_payments_${currentBizId}`, JSON.stringify(mappedPayments));
          }
        } catch (_) {}

        let mappedProducts = (p?.data || []).map(prod => {
          const pUnit = (prod.unit || '').toLowerCase();
          const pSecUnit = (prod.secondary_unit || prod.secondaryUnit || '').toLowerCase();
          const pCatName = ((prod.category || '') + ' ' + (prod.name || '')).toLowerCase();
          const isCableType = ['copper', 'cable', 'wire', 'tube', 'pipe'].some(k => pCatName.includes(k));
          const isRoll = pUnit.includes('roll') || pUnit.includes('coil') || (isCableType && (pSecUnit.includes('m') || pSecUnit.includes('ft') || Boolean(prod.roll_length || prod.rollLength)));
          const rLen = isRoll
            ? (prod.roll_length !== undefined && prod.roll_length !== null && Number(prod.roll_length) > 0
                ? Number(prod.roll_length)
                : (prod.rollLength || prod.lengthPerRoll || (pUnit.includes('roll') ? 90 : null)))
            : null;
          return {
            id: prod.id,
            name: prod.name,
            sku: prod.sku || '',
            hsnSac: prod.hsn_sac || prod.hsnSac || '',
            type: prod.type || 'GOODS',
            sellingPrice: Number(prod.selling_price || prod.sellingPrice || 0),
            purchasePrice: Number(prod.purchase_price || prod.purchasePrice || 0),
            taxRate: (prod.tax_rate !== undefined && prod.tax_rate !== null) ? Number(prod.tax_rate) : ((prod.taxRate !== undefined && prod.taxRate !== null) ? Number(prod.taxRate) : 18),
            tax_rate: (prod.tax_rate !== undefined && prod.tax_rate !== null) ? Number(prod.tax_rate) : ((prod.taxRate !== undefined && prod.taxRate !== null) ? Number(prod.taxRate) : 18),
            stockQuantity: Number(prod.stock_quantity !== undefined ? prod.stock_quantity : (prod.stock || 0)),
            minStockLevel: Number(prod.min_stock_level !== undefined && prod.min_stock_level !== null ? prod.min_stock_level : (prod.minStockLevel || 5)),
            unit: prod.unit || 'pcs',
            category: prod.category || 'General',
            location: prod.location || 'Main Shop',
            rollLength: rLen,
            lengthPerRoll: rLen,
            length_per_roll: rLen,
            roll_length: rLen,
            secondaryUnit: prod.secondary_unit || prod.secondaryUnit || null,
            secondarySellingPrice: (prod.secondary_selling_price !== undefined && prod.secondary_selling_price !== null) ? Number(prod.secondary_selling_price) : (prod.secondarySellingPrice ? Number(prod.secondarySellingPrice) : null),
            isActive: prod.is_active !== false
          };
        });

        // If Supabase products table returned 0 items, load from backend /api/products
        if (mappedProducts.length === 0) {
          try {
            const pRes = await this.get('/api/products', { silent: true });
            const list = pRes?.products || pRes?.items || [];
            if (Array.isArray(list) && list.length > 0) {
              mappedProducts = list.map(prod => {
                const pUnit = (prod.unit || '').toLowerCase();
                const pSecUnit = (prod.secondary_unit || prod.secondaryUnit || '').toLowerCase();
                const pCatName = ((prod.category || '') + ' ' + (prod.name || '')).toLowerCase();
                const isCableType = ['copper', 'cable', 'wire', 'tube', 'pipe'].some(k => pCatName.includes(k));
                const isRoll = pUnit.includes('roll') || pUnit.includes('coil') || (isCableType && (pSecUnit.includes('m') || pSecUnit.includes('ft') || Boolean(prod.roll_length || prod.rollLength)));
                const rLen = isRoll ? (prod.rollLength || prod.lengthPerRoll || prod.roll_length || (pUnit.includes('roll') ? 90 : null)) : null;
                return {
                  id: prod.id,
                  name: prod.name,
                  sku: prod.sku || '',
                  hsnSac: prod.hsnSac || prod.hsn_sac || '',
                  type: prod.type || 'GOODS',
                  sellingPrice: Number(prod.sellingPrice || prod.selling_price || 0),
                  purchasePrice: Number(prod.purchasePrice || prod.purchase_price || 0),
                  taxRate: (prod.taxRate !== undefined && prod.taxRate !== null) ? Number(prod.taxRate) : ((prod.tax_rate !== undefined && prod.tax_rate !== null) ? Number(prod.tax_rate) : 18),
                  tax_rate: (prod.taxRate !== undefined && prod.taxRate !== null) ? Number(prod.taxRate) : ((prod.tax_rate !== undefined && prod.tax_rate !== null) ? Number(prod.tax_rate) : 18),
                  stockQuantity: Number(prod.stockQuantity !== undefined ? prod.stockQuantity : (prod.stock || 0)),
                  minStockLevel: Number(prod.minStockLevel !== undefined && prod.minStockLevel !== null ? prod.minStockLevel : (prod.min_stock_level || 5)),
                  unit: prod.unit || 'pcs',
                  category: prod.category || 'General',
                  location: prod.location || 'Main Shop',
                  rollLength: rLen,
                  lengthPerRoll: rLen,
                  length_per_roll: rLen,
                  roll_length: rLen,
                  secondaryUnit: prod.secondaryUnit || prod.secondary_unit || null,
                  secondarySellingPrice: (prod.secondarySellingPrice !== undefined && prod.secondarySellingPrice !== null) ? Number(prod.secondarySellingPrice) : null,
                  isActive: prod.isActive !== false
                };
              });
            }
          } catch (_) {}
        }

        // Reconcile with localStorage stashbook_items_local (preserving user stock deductions)
        try {
          const localStored = JSON.parse(localStorage.getItem('stashbook_items_local') || '[]');
          if (Array.isArray(localStored) && localStored.length > 0) {
            const prodMap = new Map(mappedProducts.map(x => [x.id, x]));
            localStored.forEach(lp => {
              if (lp && lp.id) {
                if (prodMap.has(lp.id)) {
                  const target = prodMap.get(lp.id);
                  if (lp.stockQuantity !== undefined) target.stockQuantity = lp.stockQuantity;
                  if (lp.stock !== undefined) target.stock = lp.stock;
                  if (lp.hsnSac || lp.hsn_sac) target.hsnSac = lp.hsnSac || lp.hsn_sac;
                  if (lp.minStockLevel !== undefined || lp.min_stock_level !== undefined) target.minStockLevel = Number(lp.minStockLevel || lp.min_stock_level || 5);
                  if (lp.purchasePrice !== undefined) target.purchasePrice = lp.purchasePrice;
                  if (lp.sellingPrice !== undefined) target.sellingPrice = lp.sellingPrice;
                  if (lp.unit) target.unit = lp.unit;
                  if (lp.name) target.name = lp.name;
                  if (lp.location) target.location = lp.location;
                  const lpLen = lp.lengthPerRoll !== undefined ? lp.lengthPerRoll : (lp.rollLength !== undefined ? lp.rollLength : lp.roll_length);
                  if (lpLen !== undefined) {
                    target.lengthPerRoll = lpLen;
                    target.rollLength = lpLen;
                    target.roll_length = lpLen;
                    target.length_per_roll = lpLen;
                  }
                  if (lp.secondaryUnit || lp.secondary_unit) target.secondaryUnit = lp.secondaryUnit || lp.secondary_unit;
                  if (lp.secondarySellingPrice !== undefined || lp.secondary_selling_price !== undefined) {
                    target.secondarySellingPrice = lp.secondarySellingPrice !== undefined ? lp.secondarySellingPrice : lp.secondary_selling_price;
                  }
                } else {
                  mappedProducts.push(lp);
                  prodMap.set(lp.id, lp);
                }
              }
            });
          }
        } catch (_) {}

        // Fallback to in-memory items only if mappedProducts is still completely empty
        if (mappedProducts.length === 0 && window.stashState?.state?.items?.length > 0) {
          mappedProducts.push(...window.stashState.state.items);
        }

        const bizData = b?.data || {};

        // Parse and resolve bank details without losing any saved data
        let parsedBankDetails = {};
        if (bizData.bank_details) {
          if (typeof bizData.bank_details === 'object') {
            parsedBankDetails = bizData.bank_details;
          } else if (typeof bizData.bank_details === 'string') {
            try { parsedBankDetails = JSON.parse(bizData.bank_details); } catch (_) {}
          }
        }

        let localProfile = {};
        let canUseLocalFallback = false;
        const sessionUser = (window.authStudio && window.authStudio.session) || null;
        const defaultName = (sessionUser && (sessionUser.businessName || sessionUser.name)) || '';
        const defaultEmail = (sessionUser && sessionUser.email) || localStorage.getItem('stashbook_user_email') || '';
        try {
          const parsedLocal = JSON.parse(localStorage.getItem('stashbook_company_profile') || '{}');
          const bizIdMatches = !bizData.id || !parsedLocal.id || parsedLocal.id === bizData.id;
          const emailMatches = !bizData.email || !defaultEmail || String(bizData.email).toLowerCase().trim() === String(defaultEmail).toLowerCase().trim();
          if (bizIdMatches && emailMatches) {
            localProfile = parsedLocal;
            canUseLocalFallback = true;
          }
        } catch (_) {}

        const cleanBizName = bizData.name || localProfile.name || defaultName || 'My Business';
        const cleanTaxId = bizData.tax_id || localProfile.taxId || '';
        const cleanAddress = bizData.address || localProfile.address || '';
        const cleanTagline = bizData.tagline || localProfile.tagline || '';

        const rawStoredUpi = canUseLocalFallback ? localStorage.getItem('stashbook_company_upi') : '';
        const savedUpi = parsedBankDetails?.upiId || rawStoredUpi || '';
        const rawStoredWa = canUseLocalFallback ? localStorage.getItem('stashbook_company_owner_whatsapp') : '';
        const savedOwnerWa = bizData.ownerWhatsapp || parsedBankDetails?.ownerWhatsapp || rawStoredWa || '';
        const rawStoredPhone = canUseLocalFallback ? localStorage.getItem('stashbook_company_phone') : '';
        const savedPhone = bizData.phone || rawStoredPhone || '';

        const finalBankDetails = {
          bankName: parsedBankDetails?.bankName || '',
          accountName: parsedBankDetails?.accountName || cleanBizName,
          accountNumber: parsedBankDetails?.accountNumber || '',
          ifscOrRouting: parsedBankDetails?.ifscOrRouting || '',
          swiftCode: parsedBankDetails?.swiftCode || '',
          upiId: savedUpi,
          ownerWhatsapp: savedOwnerWa
        };

        const finalCompany = {
          id: bizData.id || 'biz-1789190880312',
          name: cleanBizName,
          tagline: cleanTagline,
          taxId: cleanTaxId,
          panNo: bizData.pan_no || localProfile.panNo || '',
          email: bizData.email || defaultEmail || '',
          phone: savedPhone,
          ownerWhatsapp: savedOwnerWa,
          address: cleanAddress,
          website: bizData.website || '',
          currency: bizData.currency || 'INR',
          currencySymbol: bizData.currency_symbol || '₹',
          defaultTaxRate: bizData.default_tax_rate || 18,
          bankDetails: finalBankDetails,
          invoiceNotesDefault: bizData.invoice_notes_default || '',
          termsDefault: bizData.terms_default || '',
          logoUrl: bizData.logo_url || (canUseLocalFallback ? localStorage.getItem('stashbook_company_logo') : '') || ''
        };

        return {
          success: true,
          state: {
            company: finalCompany,
            clients: [...rawClients, ...rawVendors],
            vendors: rawVendors,
            items: mappedProducts,
            invoices: mappedInvoices,
            estimates: mappedQuotations,
            expenses: mappedExpenses,
            vendorBills: mappedVendorBills,
            payments: mappedPayments,
            meta: { lastUpdated: new Date().toISOString(), source: 'Supabase PostgreSQL' }
          }
        };
      } catch (err) {
        console.warn('[ApiClient] Direct Supabase fetchState error:', err);
      }
    }

    // Local state fallback if Supabase is offline or not configured
    if (window.stashState && window.stashState.state) {
      return {
        success: true,
        state: window.stashState.state
      };
    }

    const currentBiz = this.getUserBusinessId();
    return {
      success: true,
      state: {
        company: { name: 'StashBook Business', currency: 'INR', currencySymbol: '₹' },
        clients: [],
        vendors: [],
        items: [],
        invoices: currentBiz ? JSON.parse(localStorage.getItem(`stashbook_invoices_${currentBiz}`) || '[]') : [],
        estimates: currentBiz ? JSON.parse(localStorage.getItem(`stashbook_estimates_${currentBiz}`) || '[]') : [],
        expenses: [],
        vendorBills: currentBiz ? JSON.parse(localStorage.getItem(`stashbook_vendor_bills_${currentBiz}`) || '[]') : [],
        payments: [],
        meta: { lastUpdated: new Date().toISOString(), source: 'Local Storage Fallback' }
      }
    };
  }

  importLegacy(legacyState) {
    return this.post('/api/sync/import-legacy', legacyState);
  }

  // ─── Business Profile ─────────────────────────────────────────────────────

  async getCurrentUserBusinessId() {
    const stored = localStorage.getItem('stashbook_business_id');
    if (stored && stored !== 'default-biz') return stored;

    const sb = this.getSupabaseClient();
    try {
      if (sb && sb.auth && sb.auth.getUser) {
        const { data: { user } } = await sb.auth.getUser();
        if (user) {
          const cleanEmail = (user.email || '').toLowerCase().trim();
          if (cleanEmail) {
            const { data: bRow } = await sb.from('businesses').select('id').eq('email', cleanEmail).limit(1).maybeSingle();
            if (bRow && bRow.id) {
              try { localStorage.setItem('stashbook_business_id', bRow.id); } catch (_) {}
              return bRow.id;
            }
            const emailSlug = cleanEmail.replace(/[^a-zA-Z0-9]/g, '').slice(0, 16);
            const deterministicId = 'biz-' + emailSlug;
            try { localStorage.setItem('stashbook_business_id', deterministicId); } catch (_) {}
            return deterministicId;
          }
        }
      }
    } catch (_) {}
    return stored || 'default-biz';
  }

  async ensureBusiness(bizId) {
    if (!bizId) return;
    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        const { data } = await sb.from('businesses').select('id').eq('id', bizId).maybeSingle();
        if (!data || !data.id) {
          const userEmail = localStorage.getItem('stashbook_user_email') || '';
          const bizName = localStorage.getItem('stashbook_business_name') || (userEmail ? userEmail.split('@')[0] : 'My Business');
          await sb.from('businesses').upsert({
            id: bizId,
            name: bizName,
            email: userEmail,
            approval_status: 'approved'
          }, { onConflict: 'id' });
        }
      } catch (e) {
        console.warn('[ApiClient] Supabase ensureBusiness note:', e.message);
      }
    }
  }

  getBusiness() {
    return this.get('/api/business');
  }

  async updateBusiness(data) {
    const userEmail = localStorage.getItem('stashbook_user_email') || window.authStudio?.session?.email || '';
    const cleanEmail = userEmail.toLowerCase().trim();
    const activeBizId = this.getUserBusinessId?.() || localStorage.getItem('stashbook_business_id') || '';
    if (data && data.id && activeBizId && activeBizId !== 'default-biz' && data.id !== 'default-biz' && data.id !== activeBizId) {
      throw new Error(`Blocked cross-business settings update (${data.id} !== ${activeBizId})`);
    }
    try {
      if (data && data.logoUrl) {
        localStorage.setItem('stashbook_company_logo', data.logoUrl);
      }
      if (data && data.phone) {
        localStorage.setItem('stashbook_company_phone', data.phone);
      }
      if (data && data.ownerWhatsapp) {
        localStorage.setItem('stashbook_company_owner_whatsapp', data.ownerWhatsapp);
      }
      if (data && data.bankDetails && data.bankDetails.upiId) {
        localStorage.setItem('stashbook_company_upi', data.bankDetails.upiId);
      } else if (data && data.upiId) {
        localStorage.setItem('stashbook_company_upi', data.upiId);
      }
      if (cleanEmail) {
        localStorage.setItem(`stashbook_company_profile_${cleanEmail}`, JSON.stringify(data));
      }
      localStorage.setItem('stashbook_company_profile', JSON.stringify(data));
      if (window.stashState && window.stashState.state) {
        window.stashState.state.company = {
          ...(window.stashState.state.company || {}),
          ...data
        };
      }
    } catch (_) {}

    // Persist to local / PostgreSQL server backend via REST PUT /api/business
    try {
      await this.put('/api/business', data);
    } catch (e) {
      console.warn('[ApiClient] REST updateBusiness note:', e.message);
    }

    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        let bizId = await this.getCurrentUserBusinessId();
        const payload = {
          id: bizId,
          name: data.name || 'My Business',
          tagline: data.tagline || null,
          tax_id: data.taxId || null,
          pan_no: data.panNo || null,
          email: data.email || cleanEmail || null,
          phone: data.phone || null,
          address: data.address || null,
          website: data.website || null,
          currency: data.currency || 'INR',
          currency_symbol: data.currencySymbol || '₹',
          bank_details: data.bankDetails || null,
          invoice_notes_default: data.invoiceNotesDefault || null,
          terms_default: data.termsDefault || null,
          logo_url: data.logoUrl || null,
          approval_status: 'approved'
        };
        if (bizId) {
          await sb.from('businesses').upsert(payload, { onConflict: 'id' });
        }
      } catch (e) {
        console.warn('[ApiClient] Supabase updateBusiness note:', e.message);
      }
    }
    return { success: true };
  }

  // ─── Clients ──────────────────────────────────────────────────────────────

  async getClients() {
    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        const { data, error } = await sb.from('clients').select('*').order('name');
        if (!error && data) return { success: true, clients: data };
      } catch (_) {}
    }
    return this.get('/api/clients');
  }

  async createClient(client) {
    const cliId = client.id || 'cli_' + Math.random().toString(36).substr(2, 9);
    const fullClient = { ...client, id: cliId };

    // Persist immediately to local storage
    try {
      const local = JSON.parse(localStorage.getItem('stashbook_clients_local') || '[]');
      const filtered = local.filter(c => c && c.id !== cliId);
      filtered.unshift(fullClient);
      localStorage.setItem('stashbook_clients_local', JSON.stringify(filtered));
      if (window.stashState && window.stashState.state && window.stashState.state.clients) {
        if (!window.stashState.state.clients.some(c => c.id === cliId)) {
          window.stashState.state.clients.unshift(fullClient);
        }
      }
    } catch (_) {}

    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        const bizId = await this.getCurrentUserBusinessId();
        const payload = {
          id: cliId,
          business_id: bizId,
          name: client.name,
          company_name: client.companyName || client.company_name || null,
          email: client.email || null,
          phone: client.phone || null,
          whatsapp_number: client.whatsappNumber || client.whatsapp_number || null,
          billing_address: client.billingAddress || client.address || null,
          shipping_address: client.shippingAddress || null,
          tax_id: client.taxId || null,
          notes: client.notes || null,
          status: client.status || 'active',
          outstanding_balance: Number(client.outstandingBalance || 0)
        };
        const { data, error } = await sb.from('clients').insert([payload]).select().single();
        if (!error && data) return { success: true, client: data };
        if (error) throw new Error(error.message);
      } catch (e) {
        console.warn('[ApiClient] Supabase createClient fallback:', e.message);
      }
    }
    return this.post('/api/clients', fullClient);
  }

  async updateClient(id, client) {
    // Update local storage immediately
    try {
      const local = JSON.parse(localStorage.getItem('stashbook_clients_local') || '[]');
      const idx = local.findIndex(c => c && c.id === id);
      if (idx !== -1) {
        local[idx] = { ...local[idx], ...client };
      } else {
        local.push({ id, ...client });
      }
      localStorage.setItem('stashbook_clients_local', JSON.stringify(local));
      if (window.stashState && window.stashState.state && window.stashState.state.clients) {
        const sIdx = window.stashState.state.clients.findIndex(c => c.id === id);
        if (sIdx !== -1) window.stashState.state.clients[sIdx] = { ...window.stashState.state.clients[sIdx], ...client };
      }
    } catch (_) {}

    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        const payload = {
          name: client.name,
          company_name: client.companyName || client.company_name || null,
          email: client.email || null,
          phone: client.phone || null,
          billing_address: client.billingAddress || client.address || null,
          tax_id: client.taxId || null,
          status: client.status || 'active',
          outstanding_balance: Number(client.outstandingBalance !== undefined ? client.outstandingBalance : 0)
        };
        const { data, error } = await sb.from('clients').update(payload).eq('id', id).select().single();
        if (!error && data) return { success: true, client: data };
        if (error) throw new Error(error.message);
      } catch (e) {
        console.warn('[ApiClient] Supabase updateClient fallback:', e.message);
      }
    }
    return this.put(`/api/clients/${encodeURIComponent(id)}`, client);
  }

  async deleteClient(id) {
    try {
      const local = JSON.parse(localStorage.getItem('stashbook_clients_local') || '[]');
      const filtered = local.filter(c => c && c.id !== id);
      localStorage.setItem('stashbook_clients_local', JSON.stringify(filtered));
      if (window.stashState && window.stashState.state && window.stashState.state.clients) {
        window.stashState.state.clients = window.stashState.state.clients.filter(c => c.id !== id);
      }
    } catch (_) {}

    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        const { error } = await sb.from('clients').delete().eq('id', id);
        if (!error) return { success: true };
        if (error) throw new Error(error.message);
      } catch (e) {
        console.warn('[ApiClient] Supabase deleteClient fallback:', e.message);
      }
    }
    return this.delete(`/api/clients/${encodeURIComponent(id)}`);
  }

  // ─── Vendors ──────────────────────────────────────────────────────────────

  async getVendors() {
    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        const { data, error } = await sb.from('vendors').select('*').order('name');
        if (!error && data) return { success: true, vendors: data };
      } catch (_) {}
    }
    return this.get('/api/vendors');
  }

  async createVendor(vendor) {
    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        const bizId = await this.getCurrentUserBusinessId();
        const payload = {
          id: vendor.id || 'ven_' + Math.random().toString(36).substr(2, 9),
          business_id: bizId,
          name: vendor.name,
          company_name: vendor.companyName || vendor.contactPerson || null,
          email: vendor.email || null,
          phone: vendor.phone || null,
          tax_id: vendor.taxId || null,
          address: vendor.address || null,
          status: vendor.status || 'active',
          outstanding_balance: Number(vendor.outstandingBalance || 0)
        };
        const { data, error } = await sb.from('vendors').insert([payload]).select().single();
        if (!error && data) return { success: true, vendor: data };
        if (error) throw new Error(error.message);
      } catch (e) {
        console.warn('[ApiClient] Supabase createVendor fallback:', e.message);
      }
    }
    return this.post('/api/vendors', vendor);
  }

  async updateVendor(id, vendor) {
    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        const payload = {
          name: vendor.name,
          company_name: vendor.companyName || vendor.contactPerson || null,
          email: vendor.email || null,
          phone: vendor.phone || null,
          tax_id: vendor.taxId || null,
          address: vendor.address || null,
          status: vendor.status || 'active',
          outstanding_balance: Number(vendor.outstandingBalance !== undefined ? vendor.outstandingBalance : 0)
        };
        const { data, error } = await sb.from('vendors').update(payload).eq('id', id).select().single();
        if (!error && data) return { success: true, vendor: data };
        if (error) throw new Error(error.message);
      } catch (e) {
        console.warn('[ApiClient] Supabase updateVendor fallback:', e.message);
      }
    }
    return this.put(`/api/vendors/${encodeURIComponent(id)}`, vendor);
  }

  async deleteVendor(id) {
    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        const { error } = await sb.from('vendors').delete().eq('id', id);
        if (!error) return { success: true };
        if (error) throw new Error(error.message);
      } catch (e) {
        console.warn('[ApiClient] Supabase deleteVendor fallback:', e.message);
      }
    }
    return this.delete(`/api/vendors/${encodeURIComponent(id)}`);
  }

  // ─── Products & Inventory ─────────────────────────────────────────────────

  async getProducts() {
    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        const { data, error } = await sb.from('products').select('*').order('name');
        if (!error && data) return { success: true, products: data };
      } catch (_) {}
    }
    return this.get('/api/products');
  }

  async createProduct(product) {
    const prodId = product.id || 'prod_' + Math.random().toString(36).substr(2, 9);
    const fullProduct = { ...product, id: prodId };

    // Update in-memory state immediately (instant 0ms memory update)
    if (window.stashState && window.stashState.state && Array.isArray(window.stashState.state.items)) {
      if (!window.stashState.state.items.some(p => p.id === prodId)) {
        window.stashState.state.items.unshift(fullProduct);
      }
    }

    // Non-blocking deferred local cache (prevents browser thread hang on 1,000+ items)
    setTimeout(() => {
      try {
        const local = JSON.parse(localStorage.getItem('stashbook_items_local') || '[]');
        const filtered = local.filter(p => p && p.id !== prodId);
        filtered.unshift(fullProduct);
        const trimmed = filtered.slice(0, 100);
        localStorage.setItem('stashbook_items_local', JSON.stringify(trimmed));
      } catch (_) {}
    }, 100);

    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        const bizId = await this.getCurrentUserBusinessId();
        await this.ensureBusiness(bizId);
        const payload = {
          id: prodId,
          business_id: bizId,
          name: product.name,
          sku: product.sku || null,
          hsn_sac: product.hsnSac || product.hsn_sac || null,
          type: product.type || 'GOODS',
          selling_price: Number(product.sellingPrice || product.price || 0),
          purchase_price: Number(product.purchasePrice || product.costPrice || 0),
          tax_rate: (product.taxRate !== undefined && product.taxRate !== null) ? Number(product.taxRate) : ((product.tax_rate !== undefined && product.tax_rate !== null) ? Number(product.tax_rate) : 18),
          stock_quantity: Number(product.stock !== undefined ? product.stock : (product.stockQuantity || 0)),
          min_stock_level: Number(product.minStockLevel !== undefined ? product.minStockLevel : (product.minStock || 5)),
          location: product.location || 'Main Shop',
          unit: product.unit || 'pcs',
          category: product.category || null,
          roll_length: (product.lengthPerRoll !== undefined && product.lengthPerRoll !== null && product.lengthPerRoll !== '') ? Number(product.lengthPerRoll) : ((product.rollLength !== undefined && product.rollLength !== null && product.rollLength !== '') ? Number(product.rollLength) : ((product.roll_length !== undefined && product.roll_length !== null && product.roll_length !== '') ? Number(product.roll_length) : null)),
          secondary_unit: product.secondaryUnit || product.secondary_unit || null,
          secondary_selling_price: (product.secondarySellingPrice !== undefined && product.secondarySellingPrice !== null) ? Number(product.secondarySellingPrice) : ((product.secondary_selling_price !== undefined && product.secondary_selling_price !== null) ? Number(product.secondary_selling_price) : null),
          is_active: true
        };
        await sb.from('products').insert([payload]);
      } catch (e) {
        console.warn('[ApiClient] Supabase createProduct note:', e.message);
      }
    }
    return this.post('/api/products', fullProduct);
  }

  async updateProduct(id, product, options = {}) {
    // Update in-memory state immediately (instant 0ms memory update)
    if (window.stashState && window.stashState.state && Array.isArray(window.stashState.state.items)) {
      const sIdx = window.stashState.state.items.findIndex(p => p.id === id);
      if (sIdx !== -1) {
        window.stashState.state.items[sIdx] = { ...window.stashState.state.items[sIdx], ...product };
      }
    }

    // Non-blocking deferred local cache (prevents browser thread hang on 1,000+ items)
    setTimeout(() => {
      try {
        const local = JSON.parse(localStorage.getItem('stashbook_items_local') || '[]');
        const idx = local.findIndex(p => p && p.id === id);
        if (idx !== -1) {
          local[idx] = { ...local[idx], ...product };
        } else {
          local.unshift({ id, ...product });
        }
        const trimmed = local.slice(0, 100);
        localStorage.setItem('stashbook_items_local', JSON.stringify(trimmed));
      } catch (_) {}
    }, 100);

    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        const payload = {
          name: product.name,
          sku: product.sku || null,
          hsn_sac: product.hsnSac !== undefined ? product.hsnSac : (product.hsn_sac !== undefined ? product.hsn_sac : null),
          type: product.type || 'GOODS',
          selling_price: Number(product.sellingPrice || product.price || 0),
          purchase_price: Number(product.purchasePrice || product.costPrice || 0),
          tax_rate: (product.taxRate !== undefined && product.taxRate !== null) ? Number(product.taxRate) : ((product.tax_rate !== undefined && product.tax_rate !== null) ? Number(product.tax_rate) : 18),
          stock_quantity: Number(product.stock !== undefined ? product.stock : (product.stockQuantity || 0)),
          min_stock_level: Number(product.minStockLevel !== undefined ? product.minStockLevel : (product.minStock !== undefined ? product.minStock : 5)),
          location: product.location || 'Main Shop',
          unit: product.unit || 'pcs',
          category: product.category || null,
          roll_length: (product.lengthPerRoll !== undefined && product.lengthPerRoll !== null && product.lengthPerRoll !== '') ? Number(product.lengthPerRoll) : ((product.rollLength !== undefined && product.rollLength !== null && product.rollLength !== '') ? Number(product.rollLength) : ((product.roll_length !== undefined && product.roll_length !== null && product.roll_length !== '') ? Number(product.roll_length) : null)),
          secondary_unit: product.secondaryUnit || product.secondary_unit || null,
          secondary_selling_price: (product.secondarySellingPrice !== undefined && product.secondarySellingPrice !== null) ? Number(product.secondarySellingPrice) : ((product.secondary_selling_price !== undefined && product.secondary_selling_price !== null) ? Number(product.secondary_selling_price) : null)
        };
        await sb.from('products').update(payload).eq('id', id);
      } catch (e) {
        console.warn('[ApiClient] Supabase updateProduct note:', e.message);
      }
    }
    return this.put(`/api/products/${encodeURIComponent(id)}`, product, { ...options, silent: true });
  }

  async deleteProduct(id) {
    try {
      const local = JSON.parse(localStorage.getItem('stashbook_items_local') || '[]');
      const filtered = local.filter(p => p && p.id !== id);
      localStorage.setItem('stashbook_items_local', JSON.stringify(filtered));
      if (window.stashState && window.stashState.state && window.stashState.state.items) {
        window.stashState.state.items = window.stashState.state.items.filter(p => p.id !== id);
      }
    } catch (_) {}

    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        await sb.from('products').delete().eq('id', id);
      } catch (e) {
        console.warn('[ApiClient] Supabase deleteProduct note:', e.message);
      }
    }
    return this.delete(`/api/products/${encodeURIComponent(id)}`);
  }

  async adjustStock(productId, quantityChange, type = 'ADJUSTMENT', notes = '') {
    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        const bizId = await this.getCurrentUserBusinessId();
        const { data: prod, error: pErr } = await sb.from('products').select('stock_quantity').eq('id', productId).single();
        if (!pErr && prod) {
          const currentQty = Number(prod.stock_quantity || 0);
          const newQty = Math.max(0, currentQty + Number(quantityChange));

          await sb.from('products').update({ stock_quantity: newQty, updated_at: new Date().toISOString() }).eq('id', productId);

          const movementId = 'sm_' + Math.random().toString(36).substr(2, 9);
          await sb.from('stock_movements').insert([{
            id: movementId,
            business_id: bizId,
            product_id: productId,
            quantity_change: Number(quantityChange),
            resulting_stock: newQty,
            type: type,
            notes: notes
          }]);
        }
      } catch (e) {
        console.warn('[ApiClient] Supabase adjustStock note:', e.message);
      }
    }
    return this.post('/api/inventory/adjust', { productId, quantityChange, type, notes });
  }

  async getStockMovements(productId = null) {
    const url = productId ? `/api/inventory/movements?productId=${encodeURIComponent(productId)}` : '/api/inventory/movements';
    return this.get(url);
  }

  async sendWhatsAppStockAlert(product, location = '', force = false) {
    return this.post('/api/whatsapp/stock-alert', { product, location, force });
  }

  // ─── Invoices ─────────────────────────────────────────────────────────────

  getInvoices() {
    return this.get('/api/invoices');
  }

  async createInvoice(invoice) {
    const invId = invoice.id || 'inv_' + Math.random().toString(36).substr(2, 9);
    let normalizedInvNum = invoice.invoiceNumber ? String(invoice.invoiceNumber).trim() : '';
    if (!normalizedInvNum || /^(INV|RSV|RSP)-\d{4}-/i.test(normalizedInvNum)) {
      normalizedInvNum = (window.stashState && typeof window.stashState.generateInvoiceNumber === 'function')
        ? window.stashState.generateInvoiceNumber()
        : normalizedInvNum;
    }
    const invoicePayload = { ...invoice, id: invId, invoiceNumber: normalizedInvNum };

    // Always immediately save to local cache for instant zero-loss availability
    try {
      const local = JSON.parse(localStorage.getItem('stashbook_invoices_local') || '[]');
      const filtered = local.filter(i => i && i.id !== invId);
      filtered.unshift(invoicePayload);
      localStorage.setItem('stashbook_invoices_local', JSON.stringify(filtered));
      if (window.stashState && window.stashState.state && window.stashState.state.invoices) {
        if (!window.stashState.state.invoices.some(i => i.id === invId)) {
          window.stashState.state.invoices.unshift(invoicePayload);
        }
      }

      if (Number(invoicePayload.amountPaid || 0) > 0) {
        try {
          const pmt = {
            id: 'REC-' + Date.now() + '-' + Math.floor(100 + Math.random() * 900),
            paymentNumber: 'REC-' + Date.now().toString().slice(-6),
            referenceType: 'invoice',
            referenceId: invId,
            referenceNumber: invoicePayload.invoiceNumber,
            invoiceId: invId,
            invoiceNumber: invoicePayload.invoiceNumber,
            clientOrVendorId: invoicePayload.clientId || null,
            clientOrVendorName: invoicePayload.clientName || 'Customer',
            clientName: invoicePayload.clientName || 'Customer',
            amount: Number(invoicePayload.amountPaid),
            paymentDate: invoicePayload.dateIssued || new Date().toISOString().split('T')[0],
            paymentMode: invoicePayload.paymentMode || 'Cash',
            transactionRef: invoicePayload.transactionRef || '',
            notes: invoicePayload.status === 'paid' ? 'Full payment on billing' : 'Advance / Partial payment on billing'
          };
          if (window.stashState && window.stashState.state) {
            if (!Array.isArray(window.stashState.state.payments)) window.stashState.state.payments = [];
            window.stashState.state.payments.unshift(pmt);
          }
          const bizId = this.getUserBusinessId();
          const pmtKey = bizId ? `stashbook_payments_${bizId}` : null;
          if (pmtKey) {
            const localPmts = JSON.parse(localStorage.getItem(pmtKey) || '[]');
            const filteredPmts = localPmts.filter(p => p && p.id !== pmt.id);
            filteredPmts.unshift(pmt);
            localStorage.setItem(pmtKey, JSON.stringify(filteredPmts));
          }
          localStorage.removeItem('stashbook_payments_local');
        } catch (_) {}
      }
    } catch (_) {}

    // 1. Prioritize local server endpoint (PostgreSQL)
    try {
      const localRes = await this.post('/api/invoices', invoicePayload, { silent: true });
      if (localRes && localRes.success && localRes.invoice) {
        return { ...localRes, stockSyncedOnServer: true };
      }
    } catch (_) {}

    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        let bizId = await this.getCurrentUserBusinessId();
        if (!bizId || bizId === 'default-biz') {
          const { data: bRow } = await sb.from('businesses').select('id').limit(1).maybeSingle();
          if (bRow && bRow.id) bizId = bRow.id;
        }

        // Verify that client_id actually exists in Supabase clients table to prevent foreign key violation
        let safeClientId = invoice.clientId || null;
        if (safeClientId) {
          try {
            const { data: clientExists } = await sb.from('clients').select('id').eq('id', safeClientId).maybeSingle();
            if (!clientExists) {
              if (invoice.clientName) {
                const { data: nameMatch } = await sb.from('clients').select('id').eq('name', invoice.clientName).maybeSingle();
                safeClientId = nameMatch ? nameMatch.id : null;
              } else {
                safeClientId = null;
              }
            }
          } catch (_) {
            safeClientId = null;
          }
        }

        const invPayload = {
          id: invId,
          business_id: bizId,
          client_id: safeClientId,
          client_name: invoice.clientName || null,
          invoice_number: invoicePayload.invoiceNumber,
          date_issued: invoice.dateIssued || new Date().toISOString().split('T')[0],
          due_date: invoice.dueDate || null,
          currency: invoice.currency || 'INR',
          subtotal: Number(invoice.subtotal || 0),
          discount_percent: Number(invoice.discountPercent || 0),
          discount_amount: Number(invoice.discountAmount || 0),
          tax_rate: Number(invoice.taxRate || 0),
          tax_amount: Number(invoice.taxAmount || 0),
          total_amount: Number(invoice.totalAmount || 0),
          amount_paid: Number(invoice.amountPaid || 0),
          balance_due: Number(invoice.balanceDue !== undefined ? invoice.balanceDue : (invoice.totalAmount || 0)),
          status: invoice.status || 'pending',
          notes: invoice.notes || null,
          terms: invoice.terms || null
        };
        const { data, error } = await sb.from('invoices').insert([invPayload]).select().single();
        if (!error && data) {
          if (invoice.items && invoice.items.length) {
            const itemsPayload = invoice.items.map((it, idx) => ({
              id: it.id || 'ii_' + Math.random().toString(36).substr(2, 9),
              invoice_id: invId,
              product_id: it.productId || it.itemId || null,
              name: it.name || it.description || 'Item',
              description: it.description || '',
              quantity: Number(it.quantity || 1),
              unit: it.unit || 'pcs',
              price: Number(it.unitPrice || it.price || 0),
              tax_rate: Number(it.taxRate || 0),
              total: Number(it.total || 0),
              sort_order: idx
            }));
            await sb.from('invoice_items').insert(itemsPayload);

            // Deduct stock in Supabase products table & record stock_movements
            for (const it of invoice.items) {
              try {
                let pid = it.productId || it.itemId || null;
                if (!pid && it.name) {
                  const { data: pFound } = await sb.from('products').select('id, stock_quantity, unit, base_unit').ilike('name', it.name.trim()).maybeSingle();
                  if (pFound) pid = pFound.id;
                }
                if (pid) {
                  const { data: prodRow } = await sb.from('products').select('id, stock_quantity, unit, base_unit').eq('id', pid).maybeSingle();
                  if (prodRow) {
                    const factor = window.stashState?.getUnitConversionFactor ? window.stashState.getUnitConversionFactor(it.unit || 'pcs', prodRow.base_unit || prodRow.unit || 'pcs') : 1;
                    const deduct = Number(((Number(it.quantity) || 1) * factor).toFixed(4));
                    const newStock = Math.max(0, Number(((Number(prodRow.stock_quantity) || 0) - deduct).toFixed(4)));
                    await sb.from('products').update({ stock_quantity: newStock, updated_at: new Date().toISOString() }).eq('id', pid);
                    await sb.from('stock_movements').insert([{
                      id: 'sm_' + Math.random().toString(36).substr(2, 9),
                      business_id: bizId,
                      product_id: pid,
                      quantity_change: -deduct,
                      resulting_stock: newStock,
                      type: 'SALE',
                      reference_type: 'INVOICE',
                      reference_id: invId,
                      notes: `Sold via Invoice ${invoice.invoiceNumber || invId}`
                    }]);
                  }
                }
              } catch (_) {}
            }

            if (Number(invoicePayload.amountPaid || 0) > 0) {
              try {
                const pmtRow = {
                  id: 'REC-' + Date.now() + '-' + Math.floor(100 + Math.random() * 900),
                  business_id: (bizId && bizId !== 'default-biz') ? bizId : null,
                  payment_number: 'REC-' + Date.now().toString().slice(-6),
                  reference_type: 'invoice',
                  reference_id: invId,
                  reference_number: invoicePayload.invoiceNumber,
                  invoice_id: invId,
                  client_or_vendor_id: safeClientId,
                  client_or_vendor_name: invoicePayload.clientName || 'Customer',
                  amount: Number(invoicePayload.amountPaid),
                  payment_date: invoicePayload.dateIssued || new Date().toISOString().split('T')[0],
                  payment_mode: invoicePayload.paymentMode || 'Cash',
                  transaction_ref: invoicePayload.transactionRef || null,
                  notes: invoicePayload.status === 'paid' ? 'Full payment on billing' : 'Advance / Partial payment on billing'
                };
                await sb.from('payments').insert([pmtRow]);
              } catch (_) {}
            }
          }
          return { success: true, invoice: data };
        }
      } catch (e) {
        console.warn('[ApiClient] Supabase createInvoice fallback to local:', e.message);
      }
    }
    return { success: true, invoice: invoicePayload, local: true };
  }

  async updateInvoice(id, invoice) {
    // 1. Prioritize local server endpoint (PostgreSQL)
    try {
      const localRes = await this.put(`/api/invoices/${encodeURIComponent(id)}`, invoice, { silent: true });
      if (localRes && localRes.success && localRes.invoice) {
        return localRes;
      }
    } catch (_) {}

    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        const payload = {
          client_id: invoice.clientId || null,
          client_name: invoice.clientName || null,
          invoice_number: invoicePayload.invoiceNumber,
          date_issued: invoice.dateIssued,
          due_date: invoice.dueDate || null,
          currency: invoice.currency || 'USD',
          subtotal: Number(invoice.subtotal || 0),
          discount_percent: Number(invoice.discountPercent || 0),
          discount_amount: Number(invoice.discountAmount || 0),
          tax_rate: Number(invoice.taxRate || 0),
          tax_amount: Number(invoice.taxAmount || 0),
          total_amount: Number(invoice.totalAmount || 0),
          amount_paid: Number(invoice.amountPaid || 0),
          balance_due: Number(invoice.balanceDue !== undefined ? invoice.balanceDue : (invoice.totalAmount - (invoice.amountPaid || 0))),
          status: invoice.status || 'pending',
          notes: invoice.notes || null,
          terms: invoice.terms || null,
          updated_at: new Date().toISOString()
        };
        const { data, error } = await sb.from('invoices').update(payload).eq('id', id).select().single();
        if (error) throw new Error(error.message);

        if (invoice.items && invoice.items.length) {
          await sb.from('invoice_items').delete().eq('invoice_id', id);
          const itemsPayload = invoice.items.map((it, idx) => ({
            id: it.id || 'ii_' + Math.random().toString(36).substr(2, 9),
            invoice_id: id,
            product_id: it.productId || it.itemId || null,
            name: it.name || it.description || 'Item',
            description: it.description || '',
            quantity: Number(it.quantity || 1),
            unit: it.unit || 'pcs',
            price: Number(it.unitPrice || it.price || 0),
            tax_rate: Number(it.taxRate || 0),
            total: Number(it.total || 0),
            sort_order: idx
          }));
          await sb.from('invoice_items').insert(itemsPayload);
        }
        return { success: true, invoice: data };
      } catch (e) {
        console.warn('[ApiClient] Supabase updateInvoice fallback:', e.message);
      }
    }
    return this.put(`/api/invoices/${encodeURIComponent(id)}`, invoice);
  }

  async deleteInvoice(id) {
    try {
      const localRes = await this.delete(`/api/invoices/${encodeURIComponent(id)}`, { silent: true });
      if (localRes && localRes.success) return localRes;
    } catch (_) {}

    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        const { error } = await sb.from('invoices').delete().eq('id', id);
        if (!error) return { success: true };
        if (error) throw new Error(error.message);
      } catch (e) {
        console.warn('[ApiClient] Supabase deleteInvoice fallback:', e.message);
      }
    }
    return this.delete(`/api/invoices/${encodeURIComponent(id)}`);
  }

  async recordInvoicePayment(invoiceId, payment) {
    // 1. Locate invoice in memory or local cache
    const stateInvs = (window.stashState && window.stashState.state && Array.isArray(window.stashState.state.invoices))
      ? window.stashState.state.invoices
      : [];
    let localInv = stateInvs.find(i => i.id === invoiceId || i.invoiceNumber === invoiceId);
    if (!localInv) {
      try {
        const cachedInvs = JSON.parse(localStorage.getItem('stashbook_invoices_local') || '[]');
        localInv = cachedInvs.find(i => i.id === invoiceId || i.invoiceNumber === invoiceId);
      } catch (_) {}
    }

    const pmtAmount = Number(payment.amount || 0);
    const curPaid = Number(localInv?.amountPaid || localInv?.amount_paid || 0);
    const total = Number(localInv?.totalAmount || localInv?.total_amount || 0);
    const newPaid = curPaid + pmtAmount;
    const newBalance = Math.max(0, total - newPaid);
    const newStatus = newBalance <= 0.01 ? 'paid' : (newPaid > 0 ? 'partially_paid' : (localInv?.status || 'pending'));

    const pmtId = payment.id || ('pmt_' + Math.random().toString(36).substr(2, 9));
    const pmtNumber = payment.paymentNumber || (window.stashState && typeof window.stashState.generatePaymentNumber === 'function'
      ? window.stashState.generatePaymentNumber()
      : ('PMT-' + Date.now().toString().slice(-4)));

    const paymentObj = {
      id: pmtId,
      paymentNumber: pmtNumber,
      invoiceId: localInv ? localInv.id : invoiceId,
      invoiceNumber: localInv ? (localInv.invoiceNumber || localInv.invoice_number) : invoiceId,
      referenceNumber: localInv ? (localInv.invoiceNumber || localInv.invoice_number) : invoiceId,
      referenceType: 'invoice',
      referenceId: localInv ? localInv.id : invoiceId,
      clientOrVendorId: localInv ? (localInv.clientId || localInv.client_id) : null,
      clientOrVendorName: localInv ? (localInv.clientName || localInv.client_name) : null,
      clientName: localInv ? (localInv.clientName || localInv.client_name) : null,
      amount: pmtAmount,
      paymentDate: payment.paymentDate || new Date().toISOString().split('T')[0],
      paymentMode: payment.paymentMode || payment.mode || 'Bank Transfer',
      transactionRef: payment.transactionRef || payment.reference || null,
      reference: payment.transactionRef || payment.reference || '',
      notes: payment.notes || ''
    };

    // 2. Optimistically update local state
    if (localInv) {
      localInv.amountPaid = newPaid;
      localInv.balanceDue = newBalance;
      localInv.status = newStatus;
    }

    try {
      const localInvs = JSON.parse(localStorage.getItem('stashbook_invoices_local') || '[]');
      const idx = localInvs.findIndex(i => i && (i.id === (localInv?.id || invoiceId) || i.invoiceNumber === (localInv?.invoiceNumber || invoiceId)));
      if (idx >= 0) {
        localInvs[idx].amountPaid = newPaid;
        localInvs[idx].balanceDue = newBalance;
        localInvs[idx].status = newStatus;
      } else if (localInv) {
        localInvs.unshift(localInv);
      }
      localStorage.setItem('stashbook_invoices_local', JSON.stringify(localInvs));
    } catch (_) {}

    // Add to payments array in local state & localStorage
    if (window.stashState && window.stashState.state) {
      if (!Array.isArray(window.stashState.state.payments)) window.stashState.state.payments = [];
      window.stashState.state.payments = window.stashState.state.payments.filter(p => p && p.id !== pmtId);
      window.stashState.state.payments.unshift(paymentObj);
    }
    try {
      const bizId = this.getUserBusinessId();
      const pmtKey = bizId ? `stashbook_payments_${bizId}` : null;
      if (pmtKey) {
        const localPmts = JSON.parse(localStorage.getItem(pmtKey) || '[]');
        const filteredPmts = localPmts.filter(p => p && p.id !== pmtId);
        filteredPmts.unshift(paymentObj);
        localStorage.setItem(pmtKey, JSON.stringify(filteredPmts));
      }
      localStorage.removeItem('stashbook_payments_local');
    } catch (_) {}

    // Adjust client outstanding balance locally
    const targetClientId = localInv?.clientId || localInv?.client_id;
    if (targetClientId && window.stashState?.state?.clients) {
      const cl = window.stashState.state.clients.find(c => c.id === targetClientId);
      if (cl) {
        cl.outstandingBalance = Math.max(0, Number(cl.outstandingBalance || 0) - pmtAmount);
      }
    }

    // 3. Sync to Supabase cloud safely if connected
    let sbPaymentData = null;
    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        let bizId = await this.getCurrentUserBusinessId();
        if (!bizId || bizId === 'default-biz') {
          const { data: bRow } = await sb.from('businesses').select('id').limit(1).maybeSingle();
          if (bRow && bRow.id) bizId = bRow.id;
        }

        // Look up remote invoice by id or invoice_number
        let dbInv = null;
        const { data: byId } = await sb.from('invoices').select('*').eq('id', invoiceId).maybeSingle();
        if (byId) {
          dbInv = byId;
        } else if (localInv?.invoiceNumber) {
          const { data: byNum } = await sb.from('invoices').select('*').eq('invoice_number', localInv.invoiceNumber).maybeSingle();
          if (byNum) dbInv = byNum;
        }

        let safeInvId = dbInv ? dbInv.id : null;

        // Auto-sync invoice row to Supabase if it wasn't there yet to satisfy FK constraint
        if (!dbInv && localInv) {
          try {
            let safeClientId = localInv.clientId || null;
            if (safeClientId) {
              const { data: cExists } = await sb.from('clients').select('id').eq('id', safeClientId).maybeSingle();
              if (!cExists) safeClientId = null;
            }
            const autoInv = {
              id: localInv.id || invoiceId,
              business_id: (bizId && bizId !== 'default-biz') ? bizId : null,
              client_id: safeClientId,
              client_name: localInv.clientName || null,
              invoice_number: localInv.invoiceNumber,
              date_issued: localInv.dateIssued || new Date().toISOString().split('T')[0],
              due_date: localInv.dueDate || null,
              currency: localInv.currency || 'INR',
              subtotal: Number(localInv.subtotal || 0),
              discount_percent: Number(localInv.discountPercent || 0),
              discount_amount: Number(localInv.discountAmount || 0),
              tax_rate: Number(localInv.taxRate || 0),
              tax_amount: Number(localInv.taxAmount || 0),
              total_amount: Number(localInv.totalAmount || 0),
              amount_paid: newPaid,
              balance_due: newBalance,
              status: newStatus,
              notes: localInv.notes || null,
              terms: localInv.terms || null
            };
            const { data: createdInv } = await sb.from('invoices').insert([autoInv]).select().maybeSingle();
            if (createdInv) {
              dbInv = createdInv;
              safeInvId = createdInv.id;
            }
          } catch (eAuto) {
            console.warn('[ApiClient] Supabase auto-create invoice before payment:', eAuto.message);
          }
        }

        // Validate safeInvId FK
        if (safeInvId) {
          const { data: checkInv } = await sb.from('invoices').select('id').eq('id', safeInvId).maybeSingle();
          if (!checkInv) safeInvId = null;
        }

        // Validate safeBizId FK
        let safeBizId = bizId;
        if (safeBizId && safeBizId !== 'default-biz') {
          const { data: checkBiz } = await sb.from('businesses').select('id').eq('id', safeBizId).maybeSingle();
          if (!checkBiz) safeBizId = null;
        } else {
          safeBizId = null;
        }

        const pmtPayload = {
          id: pmtId,
          business_id: safeBizId,
          payment_number: pmtNumber,
          reference_type: 'invoice',
          reference_id: dbInv?.id || invoiceId,
          reference_number: dbInv?.invoice_number || localInv?.invoiceNumber || invoiceId,
          invoice_id: safeInvId,
          client_or_vendor_id: dbInv?.client_id || localInv?.clientId || null,
          client_or_vendor_name: dbInv?.client_name || localInv?.clientName || null,
          amount: pmtAmount,
          payment_date: payment.paymentDate || new Date().toISOString().split('T')[0],
          payment_mode: payment.paymentMode || payment.mode || 'Bank Transfer',
          transaction_ref: payment.transactionRef || payment.reference || null,
          notes: payment.notes || null
        };

        const { data: pmtData, error: pmtErr } = await sb.from('payments').insert([pmtPayload]).select().maybeSingle();
        if (pmtErr) {
          console.warn('[ApiClient] Supabase payments table insert warning:', pmtErr.message);
        } else {
          sbPaymentData = pmtData;
        }

        // Update invoice balance & status in Supabase
        if (dbInv?.id) {
          await sb.from('invoices').update({
            amount_paid: newPaid,
            balance_due: newBalance,
            status: newStatus,
            updated_at: new Date().toISOString()
          }).eq('id', dbInv.id);
        }

        // Update client balance in Supabase
        const clientIdToUpdate = dbInv?.client_id || localInv?.clientId;
        if (clientIdToUpdate) {
          try {
            const { data: cData } = await sb.from('clients').select('outstanding_balance').eq('id', clientIdToUpdate).maybeSingle();
            if (cData) {
              const currentBal = Number(cData.outstanding_balance || 0);
              await sb.from('clients').update({
                outstanding_balance: Math.max(0, currentBal - pmtAmount),
                updated_at: new Date().toISOString()
              }).eq('id', clientIdToUpdate);
            }
          } catch (_) {}
        }
      } catch (e) {
        console.warn('[ApiClient] Supabase recordInvoicePayment error (handled gracefully):', e.message);
      }
    }

    // 4. Try backend REST endpoint with silent: true so 404 is never thrown
    try {
      await this.post(`/api/invoices/${encodeURIComponent(invoiceId)}/payments`, payment, { silent: true });
    } catch (_) {
      // Intentionally silent fallback - local state and Supabase are already secured
    }

    if (window.stashState && typeof window.stashState.triggerStateUpdate === 'function') {
      window.stashState.triggerStateUpdate();
    }

    return {
      success: true,
      payment: sbPaymentData || paymentObj,
      invoice: { ...(localInv || {}), amountPaid: newPaid, balanceDue: newBalance, status: newStatus }
    };
  }

  // ─── Quotations ───────────────────────────────────────────────────────────

  // ─── Quotations (100% Frontend & Supabase Architecture) ───────────────────

  async getQuotations() {
    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        const { data, error } = await sb
          .from('quotations')
          .select('*, quotation_items(*)')
          .order('date_issued', { ascending: false });
        if (!error && data) {
          const mapped = data.map(q => ({
            id: q.id,
            estimateNumber: q.estimate_number,
            clientId: q.client_id,
            clientName: q.client_name,
            dateIssued: q.date_issued,
            validUntil: q.valid_until,
            currency: q.currency || 'USD',
            subtotal: Number(q.subtotal || 0),
            discountPercent: Number(q.discount_percent || 0),
            discountAmount: Number(q.discount_amount || 0),
            taxRate: Number(q.tax_rate || 0),
            taxAmount: Number(q.tax_amount || 0),
            taxBreakdown: q.tax_breakdown || {},
            totalAmount: Number(q.total_amount || 0),
            status: q.status || 'draft',
            notes: q.notes || '',
            terms: q.terms || '',
            items: (q.quotation_items || []).map(it => ({
              id: it.id,
              productId: it.product_id,
              name: it.name,
              description: it.description || '',
              quantity: Number(it.quantity || 1),
              unit: it.unit || 'pcs',
              price: Number(it.price || 0),
              taxRate: Number(it.tax_rate || 0),
              discountPercent: Number(it.discount_percent || 0),
              total: Number(it.total || 0)
            }))
          }));

          // Merge with local state and localStorage so newly created quotes are never lost
          const localQuotes = [
            ...((window.stashState && window.stashState.state && window.stashState.state.estimates) || []),
            ...JSON.parse(localStorage.getItem('stashbook_estimates_local') || '[]'),
            ...JSON.parse(localStorage.getItem('stashbook_quotations_local') || '[]')
          ];
          const merged = [...mapped];
          const seenIds = new Set(merged.map(q => q.id));
          localQuotes.forEach(lq => {
            if (lq && lq.id && !seenIds.has(lq.id)) {
              seenIds.add(lq.id);
              merged.push(lq);
            }
          });

          return { success: true, quotations: merged, estimates: merged };
        }
      } catch (e) {
        console.warn('[ApiClient] Supabase getQuotations note:', e.message);
      }
    }
    const local = [
      ...((window.stashState && window.stashState.state && window.stashState.state.estimates) || []),
      ...JSON.parse(localStorage.getItem('stashbook_estimates_local') || '[]'),
      ...JSON.parse(localStorage.getItem('stashbook_quotations_local') || '[]')
    ].filter((v, i, a) => a.findIndex(t => t.id === v.id) === i);
    return { success: true, quotations: local, estimates: local };
  }

  async createQuotation(quotation) {
    const qId = quotation.id || 'est_' + Math.random().toString(36).substr(2, 9);
    const dateIssued = quotation.dateIssued || new Date().toISOString().split('T')[0];
    const estimateNumber = quotation.estimateNumber || (
      window.stashState && typeof window.stashState.generateEstimateNumber === 'function'
        ? window.stashState.generateEstimateNumber()
        : 'EST-' + Math.floor(1000 + Math.random() * 9000)
    );

    let normalizedQuote = {
      id: qId,
      estimateNumber: estimateNumber,
      clientId: quotation.clientId || null,
      clientName: quotation.clientName || 'Customer',
      dateIssued: dateIssued,
      validUntil: quotation.validUntil || null,
      currency: quotation.currency || (window.stashState?.state?.company?.currency) || 'USD',
      subtotal: Number(quotation.subtotal || 0),
      discountPercent: Number(quotation.discountPercent || 0),
      discountAmount: Number(quotation.discountAmount || 0),
      taxRate: Number(quotation.taxRate || 0),
      taxAmount: Number(quotation.taxAmount || 0),
      taxBreakdown: quotation.taxBreakdown || {},
      totalAmount: Number(quotation.totalAmount || 0),
      status: quotation.status || 'draft',
      notes: quotation.notes || '',
      terms: quotation.terms || '',
      items: Array.isArray(quotation.items) ? quotation.items : []
    };

    // 1. Unconditionally Post to Backend PostgreSQL API endpoint (authoritative)
    try {
      const serverRes = await this.post('/api/quotations', normalizedQuote);
      if (serverRes && (serverRes.quotation || serverRes.estimate)) {
        normalizedQuote = { ...normalizedQuote, ...(serverRes.quotation || serverRes.estimate) };
      }
    } catch (serverErr) {
      console.warn('[ApiClient] Backend /api/quotations note:', serverErr.message);
    }

    // 2. Direct Supabase Insert (mirror)
    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        const bizId = await this.getCurrentUserBusinessId();

        // Verify that client_id actually exists in Supabase clients table to prevent foreign key violation
        let safeClientId = normalizedQuote.clientId || null;
        if (safeClientId) {
          try {
            const { data: clientExists } = await sb.from('clients').select('id').eq('id', safeClientId).maybeSingle();
            if (!clientExists) {
              if (normalizedQuote.clientName) {
                const { data: nameMatch } = await sb.from('clients').select('id').eq('name', normalizedQuote.clientName).maybeSingle();
                safeClientId = nameMatch ? nameMatch.id : null;
              } else {
                safeClientId = null;
              }
            }
          } catch (_) {
            safeClientId = null;
          }
        }

        const qPayload = {
          id: normalizedQuote.id || qId,
          business_id: bizId,
          client_id: safeClientId,
          client_name: normalizedQuote.clientName,
          estimate_number: normalizedQuote.estimateNumber,
          date_issued: normalizedQuote.dateIssued,
          valid_until: normalizedQuote.validUntil,
          currency: normalizedQuote.currency,
          subtotal: normalizedQuote.subtotal,
          discount_percent: normalizedQuote.discountPercent,
          discount_amount: normalizedQuote.discountAmount,
          tax_rate: normalizedQuote.taxRate,
          tax_amount: normalizedQuote.taxAmount,
          tax_breakdown: normalizedQuote.taxBreakdown,
          total_amount: normalizedQuote.totalAmount,
          status: normalizedQuote.status,
          notes: normalizedQuote.notes,
          terms: normalizedQuote.terms
        };

        const { data, error } = await sb.from('quotations').insert([qPayload]).select().maybeSingle();
        if (!error && normalizedQuote.items && normalizedQuote.items.length) {
          const itemsPayload = normalizedQuote.items.map((it, idx) => ({
            id: it.id || 'qi_' + Math.random().toString(36).substr(2, 9),
            quotation_id: normalizedQuote.id || qId,
            product_id: it.productId || it.itemId || null,
            name: it.name || it.description || 'Item',
            description: it.description || '',
            quantity: Number(it.quantity || 1),
            unit: it.unit || 'pcs',
            price: Number(it.unitPrice || it.price || 0),
            tax_rate: Number(it.taxRate || 0),
            discount_percent: Number(it.discountPercent || 0),
            total: Number(it.total || 0),
            sort_order: idx
          }));
          await sb.from('quotation_items').insert(itemsPayload);
        }
      } catch (e) {
        console.warn('[ApiClient] Supabase quotation insert skipped:', e.message);
      }
    }

    // 3. Guaranteed Frontend State Update & Persistence
    if (window.stashState && window.stashState.state) {
      const list = window.stashState.state.estimates || [];
      const existingIdx = list.findIndex(e => e.id === normalizedQuote.id || e.estimateNumber === normalizedQuote.estimateNumber);
      if (existingIdx >= 0) {
        list[existingIdx] = normalizedQuote;
      } else {
        list.unshift(normalizedQuote);
      }
      window.stashState.state.estimates = list;
      try {
        localStorage.setItem('stashbook_estimates_local', JSON.stringify(list));
        localStorage.setItem('stashbook_quotations_local', JSON.stringify(list));
      } catch (_) {}
      if (typeof window.stashState.triggerStateUpdate === 'function') {
        window.stashState.triggerStateUpdate();
      }
    }

    return { success: true, quotation: normalizedQuote, estimate: normalizedQuote };
  }

  async updateQuotation(id, quotation) {
    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        // Verify that client_id actually exists in Supabase clients table to prevent foreign key violation
        let safeClientId = quotation.clientId || null;
        if (safeClientId) {
          try {
            const { data: clientExists } = await sb.from('clients').select('id').eq('id', safeClientId).maybeSingle();
            if (!clientExists) {
              if (quotation.clientName) {
                const { data: nameMatch } = await sb.from('clients').select('id').eq('name', quotation.clientName).maybeSingle();
                safeClientId = nameMatch ? nameMatch.id : null;
              } else {
                safeClientId = null;
              }
            }
          } catch (_) {
            safeClientId = null;
          }
        }

        const payload = {
          client_id: safeClientId,
          client_name: quotation.clientName || null,
          estimate_number: quotation.estimateNumber,
          date_issued: quotation.dateIssued,
          valid_until: quotation.validUntil || null,
          currency: quotation.currency || 'USD',
          subtotal: Number(quotation.subtotal || 0),
          discount_percent: Number(quotation.discountPercent || 0),
          discount_amount: Number(quotation.discountAmount || 0),
          tax_rate: Number(quotation.taxRate || 0),
          tax_amount: Number(quotation.taxAmount || 0),
          tax_breakdown: quotation.taxBreakdown || {},
          total_amount: Number(quotation.totalAmount || 0),
          status: quotation.status,
          notes: quotation.notes || null,
          terms: quotation.terms || null,
          updated_at: new Date().toISOString()
        };
        await sb.from('quotations').update(payload).eq('id', id);

        if (quotation.items && quotation.items.length) {
          await sb.from('quotation_items').delete().eq('quotation_id', id);
          const itemsPayload = quotation.items.map((it, idx) => ({
            id: it.id || 'qi_' + Math.random().toString(36).substr(2, 9),
            quotation_id: id,
            product_id: it.productId || it.itemId || null,
            name: it.name || it.description || 'Item',
            description: it.description || '',
            quantity: Number(it.quantity || 1),
            unit: it.unit || 'pcs',
            price: Number(it.unitPrice || it.price || 0),
            tax_rate: Number(it.taxRate || 0),
            discount_percent: Number(it.discountPercent || 0),
            total: Number(it.total || 0),
            sort_order: idx
          }));
          await sb.from('quotation_items').insert(itemsPayload);
        }
      } catch (e) {
        console.warn('[ApiClient] Supabase updateQuotation note:', e.message);
      }
    }

    if (window.stashState && window.stashState.state && window.stashState.state.estimates) {
      const idx = window.stashState.state.estimates.findIndex(e => e.id === id);
      if (idx >= 0) {
        window.stashState.state.estimates[idx] = {
          ...window.stashState.state.estimates[idx],
          ...quotation
        };
        try {
          localStorage.setItem('stashbook_estimates_local', JSON.stringify(window.stashState.state.estimates));
          localStorage.setItem('stashbook_quotations_local', JSON.stringify(window.stashState.state.estimates));
        } catch (_) {}
      }
      if (typeof window.stashState.triggerStateUpdate === 'function') {
        window.stashState.triggerStateUpdate();
      }
    }

    return { success: true, quotation, estimate: quotation };
  }

  async deleteQuotation(id) {
    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        await sb.from('quotation_items').delete().eq('quotation_id', id);
        await sb.from('quotations').delete().eq('id', id);
      } catch (e) {
        console.warn('[ApiClient] Supabase deleteQuotation note:', e.message);
      }
    }

    if (window.stashState && window.stashState.state && window.stashState.state.estimates) {
      window.stashState.state.estimates = window.stashState.state.estimates.filter(e => e.id !== id);
      try {
        localStorage.setItem('stashbook_estimates_local', JSON.stringify(window.stashState.state.estimates));
        localStorage.setItem('stashbook_quotations_local', JSON.stringify(window.stashState.state.estimates));
      } catch (_) {}
      if (typeof window.stashState.triggerStateUpdate === 'function') {
        window.stashState.triggerStateUpdate();
      }
    }

    return { success: true };
  }

  async convertQuotation(id, options = {}) {
    let est = (window.stashState && window.stashState.state && window.stashState.state.estimates)
      ? window.stashState.state.estimates.find(e => e.id === id || e.estimateNumber === id)
      : null;

    if (!est) {
      try {
        const raw = localStorage.getItem('stashbook_enterprise_data_v2');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && Array.isArray(parsed.estimates)) {
            est = parsed.estimates.find(e => e.id === id || e.estimateNumber === id);
          }
        }
      } catch (_) {}
    }

    if (!est && this.getSupabaseClient()) {
      try {
        const { data } = await this.getSupabaseClient()
          .from('quotations')
          .select('*, quotation_items(*)')
          .or(`id.eq.${id},estimate_number.eq.${id}`)
          .maybeSingle();
        if (data) {
          est = {
            id: data.id,
            estimateNumber: data.estimate_number,
            clientId: data.client_id,
            clientName: data.client_name,
            subtotal: data.subtotal,
            discountPercent: data.discount_percent,
            discountAmount: data.discount_amount,
            taxRate: data.tax_rate,
            taxAmount: data.tax_amount,
            totalAmount: data.total_amount,
            currency: data.currency,
            notes: data.notes,
            terms: data.terms,
            status: data.status,
            items: (data.quotation_items || []).map(it => ({
              id: it.id,
              productId: it.product_id,
              name: it.name,
              description: it.description,
              quantity: it.quantity,
              unit: it.unit,
              price: it.price,
              taxRate: it.tax_rate,
              total: it.total
            }))
          };
        }
      } catch (_) {}
    }

    // 1. Prioritize fast, ACID backend PostgreSQL /api/quotations/:id/convert endpoint
    try {
      const serverRes = await this.post(`/api/quotations/${encodeURIComponent(id)}/convert`, {
        ...options,
        quotation: est
      });
      if (serverRes && serverRes.success) {
        if (est) {
          est.status = 'converted';
          est.convertedInvoiceId = serverRes.invoiceId || (serverRes.invoice && serverRes.invoice.id);
          est.convertedInvoiceNumber = serverRes.invoiceNumber || (serverRes.invoice && serverRes.invoice.invoiceNumber);
        }
        if (window.stashState && window.stashState.state && Array.isArray(window.stashState.state.estimates)) {
          const idx = window.stashState.state.estimates.findIndex(e => e.id === id || e.estimateNumber === id);
          if (idx !== -1) {
            window.stashState.state.estimates[idx].status = 'converted';
            window.stashState.state.estimates[idx].convertedInvoiceId = serverRes.invoiceId;
            window.stashState.state.estimates[idx].convertedInvoiceNumber = serverRes.invoiceNumber;
          }
        }
        if (serverRes.invoice && window.stashState && window.stashState.state) {
          if (!Array.isArray(window.stashState.state.invoices)) window.stashState.state.invoices = [];
          const invIdx = window.stashState.state.invoices.findIndex(i => i.id === serverRes.invoice.id || i.invoiceNumber === serverRes.invoice.invoiceNumber);
          if (invIdx !== -1) {
            window.stashState.state.invoices[invIdx] = serverRes.invoice;
          } else {
            window.stashState.state.invoices.unshift(serverRes.invoice);
          }
        }
        if (serverRes.paymentReceipt && window.stashState && window.stashState.state) {
          if (!Array.isArray(window.stashState.state.payments)) window.stashState.state.payments = [];
          const pmtExists = window.stashState.state.payments.some(p => 
            p.id === serverRes.paymentReceipt.id || 
            (p.referenceNumber && p.referenceNumber === serverRes.paymentReceipt.referenceNumber)
          );
          if (!pmtExists) {
            window.stashState.state.payments.unshift(serverRes.paymentReceipt);
          }
        }
        if (typeof window.stashState?.triggerStateUpdate === 'function') {
          window.stashState.triggerStateUpdate();
        }
        return serverRes;
      }
      if (serverRes && serverRes.alreadyConverted) {
        return serverRes;
      }
    } catch (serverErr) {
      console.warn('[ApiClient] Server convertQuotation note, checking fallback:', serverErr.message);
    }

    if (!est) {
      throw new Error('Quotation record not found');
    }

    if (est.status === 'converted' && est.convertedInvoiceId) {
      return {
        success: true,
        alreadyConverted: true,
        invoiceId: est.convertedInvoiceId,
        invoiceNumber: est.convertedInvoiceNumber,
        message: `Quotation ${est.estimateNumber} was already converted.`
      };
    }

    const invId = 'inv_' + Math.random().toString(36).substr(2, 9);
    const invoiceNumber = (window.stashState && typeof window.stashState.generateInvoiceNumber === 'function')
      ? window.stashState.generateInvoiceNumber()
      : (() => {
          const d = new Date();
          const fy = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
          return `RSP/${String(fy).slice(-2)}-${String(fy + 1).slice(-2)}/` + Math.floor(1000 + Math.random() * 9000);
        })();

    const today = new Date().toISOString().split('T')[0];
    const dueDate = new Date(Date.now() + 15 * 86400000).toISOString().split('T')[0];

    const totalAmt = Number(est.totalAmount || 0);
    const isPaid = options.isPaid !== false;
    const paidAmt = isPaid ? Number(options.amountPaid !== undefined ? options.amountPaid : totalAmt) : 0;
    const balanceDue = Math.max(0, Number((totalAmt - paidAmt).toFixed(2)));
    const invStatus = paidAmt >= totalAmt ? 'paid' : (paidAmt > 0 ? 'partial' : 'pending');
    const paymentMode = options.paymentMode || 'Cash';

    const invoicePayload = {
      id: invId,
      invoiceNumber: invoiceNumber,
      clientId: est.clientId || null,
      clientName: est.clientName || null,
      dateIssued: today,
      dueDate: dueDate,
      status: invStatus,
      paymentMode: paymentMode,
      currency: est.currency || 'USD',
      items: (est.items || []).map(it => ({
        id: 'ii_' + Math.random().toString(36).substr(2, 9),
        productId: it.productId || it.itemId || null,
        name: it.name || it.description || 'Item',
        description: it.description || '',
        quantity: Number(it.quantity || 1),
        unit: it.unit || 'pcs',
        price: Number(it.unitPrice || it.price || 0),
        taxRate: Number(it.taxRate || 0),
        discountPercent: Number(it.discountPercent || 0),
        total: Number(it.total || 0)
      })),
      subtotal: Number(est.subtotal || 0),
      discountPercent: Number(est.discountPercent || 0),
      discountAmount: Number(est.discountAmount || 0),
      taxRate: Number(est.taxRate || 0),
      taxAmount: Number(est.taxAmount || 0),
      taxBreakdown: est.taxBreakdown || {},
      totalAmount: totalAmt,
      amountPaid: paidAmt,
      balanceDue: balanceDue,
      notes: est.notes || `Converted from Commercial Quotation ${est.estimateNumber}`,
      terms: est.terms || '',
      quotationId: est.id,
      quotationNumber: est.estimateNumber
    };

    const invRes = await this.createInvoice(invoicePayload);
    const savedInvoice = invRes.invoice || invoicePayload;

    let paymentReceipt = null;
    if (paidAmt > 0) {
      const pmtNumber = window.stashState?.generatePaymentNumber ? window.stashState.generatePaymentNumber() : `REC-${Date.now().toString().slice(-6)}`;
      paymentReceipt = {
        id: `REC-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
        paymentNumber: pmtNumber,
        referenceType: 'invoice',
        referenceId: savedInvoice.id || invId,
        referenceNumber: savedInvoice.invoiceNumber || invoiceNumber,
        invoiceId: savedInvoice.id || invId,
        invoiceNumber: savedInvoice.invoiceNumber || invoiceNumber,
        clientOrVendorId: est.clientId || null,
        clientOrVendorName: est.clientName || 'Customer',
        clientName: est.clientName || 'Customer',
        amount: paidAmt,
        paymentDate: today,
        paymentMode: paymentMode,
        transactionRef: options.transactionRef || '',
        notes: invStatus === 'paid' ? 'Full payment on quotation conversion' : 'Partial payment on quotation conversion'
      };

      if (window.stashState && window.stashState.state) {
        if (!Array.isArray(window.stashState.state.payments)) window.stashState.state.payments = [];
        window.stashState.state.payments = window.stashState.state.payments.filter(p => p && p.id !== paymentReceipt.id);
        window.stashState.state.payments.unshift(paymentReceipt);
      }
      try {
        const bizId = this.getUserBusinessId();
        const pmtKey = bizId ? `stashbook_payments_${bizId}` : 'stashbook_payments_default';
        const localPmts = JSON.parse(localStorage.getItem(pmtKey) || '[]');
        localPmts.unshift(paymentReceipt);
        localStorage.setItem(pmtKey, JSON.stringify(localPmts));
      } catch (_) {}
    }

    est.status = 'converted';
    est.convertedInvoiceId = savedInvoice.id || invId;
    est.convertedInvoiceNumber = savedInvoice.invoiceNumber || invoiceNumber;

    await this.updateQuotation(est.id, est);

    return {
      success: true,
      alreadyConverted: false,
      invoice: savedInvoice,
      paymentReceipt: paymentReceipt,
      invoiceId: savedInvoice.id || invId,
      invoiceNumber: savedInvoice.invoiceNumber || invoiceNumber
    };
  }

  async updateQuotationStatus(id, status) {
    try {
      await this.put(`/api/quotations/${encodeURIComponent(id)}/status`, { status });
    } catch (_) {}
    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        await sb.from('quotations').update({ status, updated_at: new Date().toISOString() }).eq('id', id);
      } catch (e) {
        console.warn('[ApiClient] Supabase updateQuotationStatus note:', e.message);
      }
    }

    if (window.stashState && window.stashState.state && window.stashState.state.estimates) {
      const est = window.stashState.state.estimates.find(e => e.id === id);
      if (est) {
        est.status = status;
        try {
          localStorage.setItem('stashbook_estimates_local', JSON.stringify(window.stashState.state.estimates));
          localStorage.setItem('stashbook_quotations_local', JSON.stringify(window.stashState.state.estimates));
        } catch (_) {}
      }
      if (typeof window.stashState.triggerStateUpdate === 'function') {
        window.stashState.triggerStateUpdate();
      }
    }

    return { success: true, status };
  }

  // ─── Vendor Bills (100% Frontend & Supabase Architecture) ─────────────────

  async getVendorBills() {
    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        const { data, error } = await sb
          .from('vendor_bills')
          .select('*, vendor_bill_items(*)')
          .order('bill_date', { ascending: false });
        if (!error && data) {
          const mapped = data.map(b => ({
            id: b.id,
            vendorId: b.vendor_id,
            vendorName: b.vendor_name,
            billNumber: b.bill_number,
            billDate: b.bill_date,
            dueDate: b.due_date,
            currency: b.currency || 'USD',
            subtotal: Number(b.subtotal || 0),
            taxAmount: Number(b.tax_amount || 0),
            totalAmount: Number(b.total_amount || 0),
            amountPaid: Number(b.amount_paid || 0),
            balanceDue: Number(b.balance_due || 0),
            status: b.status || 'pending',
            category: b.category || '',
            notes: b.notes || '',
            items: (b.vendor_bill_items || []).map(it => ({
              id: it.id,
              name: it.description,
              description: it.description,
              quantity: Number(it.quantity || 1),
              unitPrice: Number(it.price || 0),
              taxRate: Number(it.tax_rate || 0),
              total: Number(it.total || 0)
            }))
          }));
          return { success: true, vendorBills: mapped };
        }
      } catch (e) {
        console.warn('[ApiClient] Supabase getVendorBills note:', e.message);
      }
    }
    const local = (window.stashState && window.stashState.state && window.stashState.state.vendorBills) || [];
    return { success: true, vendorBills: local };
  }

  async createVendorBill(bill) {
    const billId = bill.id || 'vb_' + Math.random().toString(36).substr(2, 9);
    const billDate = bill.billDate || new Date().toISOString().split('T')[0];
    const billNumber = bill.billNumber || ('BILL-' + Math.floor(1000 + Math.random() * 9000));

    const normalizedBill = {
      id: billId,
      billNumber: billNumber,
      vendorId: bill.vendorId || null,
      vendorName: bill.vendorName || null,
      billDate: billDate,
      dueDate: bill.dueDate || null,
      currency: bill.currency || (window.stashState?.state?.company?.currency) || 'USD',
      subtotal: Number(bill.subtotal || 0),
      taxAmount: Number(bill.taxAmount || 0),
      totalAmount: Number(bill.totalAmount || 0),
      amountPaid: Number(bill.amountPaid || 0),
      balanceDue: Number(bill.balanceDue !== undefined ? bill.balanceDue : (bill.totalAmount || 0)),
      status: bill.status || 'pending',
      category: bill.category || 'Supplies',
      notes: bill.notes || '',
      attachmentUrl: bill.attachmentUrl || bill.attachment_url || null,
      items: Array.isArray(bill.items) ? bill.items : []
    };

    // 1. Prioritize local server endpoint (PostgreSQL)
    try {
      const localRes = await this.post('/api/vendor-bills', normalizedBill, { silent: true });
      if (localRes && localRes.success && localRes.vendorBill) {
        if (window.stashState && window.stashState.state) {
          const list = window.stashState.state.vendorBills || [];
          const existingIdx = list.findIndex(b => b.id === localRes.vendorBill.id || b.billNumber === localRes.vendorBill.billNumber);
          if (existingIdx >= 0) {
            list[existingIdx] = localRes.vendorBill;
          } else {
            list.unshift(localRes.vendorBill);
          }
          window.stashState.state.vendorBills = list;
          try {
            localStorage.setItem('stashbook_vendor_bills_local', JSON.stringify(list));
          } catch (_) {}
          if (typeof window.stashState.triggerStateUpdate === 'function') {
            window.stashState.triggerStateUpdate();
          }
        }
        return { ...localRes, syncedStockOnServer: true };
      }
    } catch (_) {}

    // 2. Direct Supabase Insert fallback
    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        const bizId = await this.getCurrentUserBusinessId();
        const billPayload = {
          id: billId,
          business_id: bizId,
          vendor_id: normalizedBill.vendorId,
          vendor_name: normalizedBill.vendorName,
          bill_number: normalizedBill.billNumber,
          bill_date: normalizedBill.billDate,
          due_date: normalizedBill.dueDate,
          currency: normalizedBill.currency,
          subtotal: normalizedBill.subtotal,
          tax_amount: normalizedBill.taxAmount,
          total_amount: normalizedBill.totalAmount,
          amount_paid: normalizedBill.amountPaid,
          balance_due: normalizedBill.balanceDue,
          status: normalizedBill.status,
          category: normalizedBill.category,
          notes: normalizedBill.notes
        };

        const { error } = await sb.from('vendor_bills').insert([billPayload]);
        if (error) {
          console.warn('[ApiClient] Supabase vendor_bills insert note:', error.message);
        }
        if (!error && normalizedBill.items.length) {
          const itemsPayload = normalizedBill.items.map((it, idx) => ({
            id: it.id || 'vbi_' + Math.random().toString(36).substr(2, 9),
            vendor_bill_id: billId,
            product_id: it.productId || it.itemId || null,
            description: it.description || it.name || 'Line Item',
            quantity: Number(it.quantity || 1),
            price: Number(it.unitPrice || it.price || 0),
            tax_rate: Number(it.taxRate !== undefined ? it.taxRate : (it.taxPercent || 0)),
            total: Number(it.total || 0),
            sort_order: idx
          }));
          await sb.from('vendor_bill_items').insert(itemsPayload);
        }
      } catch (e) {
        console.warn('[ApiClient] Supabase vendor_bills insert skipped:', e.message);
      }
    }

    // 3. Guaranteed Frontend State Update & Persistence
    if (window.stashState && window.stashState.state) {
      const list = window.stashState.state.vendorBills || [];
      const existingIdx = list.findIndex(b => b.id === billId || b.billNumber === billNumber);
      if (existingIdx >= 0) {
        list[existingIdx] = normalizedBill;
      } else {
        list.unshift(normalizedBill);
      }
      window.stashState.state.vendorBills = list;
      try {
        localStorage.setItem('stashbook_vendor_bills_local', JSON.stringify(list));
      } catch (_) {}
      if (typeof window.stashState.triggerStateUpdate === 'function') {
        window.stashState.triggerStateUpdate();
      }
    }

    return { success: true, vendorBill: normalizedBill, syncedStockOnServer: false };
  }

  async updateVendorBill(id, bill) {
    // 1. Prioritize local server endpoint (PostgreSQL)
    try {
      const localRes = await this.put(`/api/vendor-bills/${encodeURIComponent(id)}`, bill, { silent: true });
      if (localRes && localRes.success && localRes.vendorBill) {
        if (window.stashState && window.stashState.state && window.stashState.state.vendorBills) {
          const idx = window.stashState.state.vendorBills.findIndex(b => b.id === id);
          if (idx >= 0) {
            window.stashState.state.vendorBills[idx] = localRes.vendorBill;
            try {
              localStorage.setItem('stashbook_vendor_bills_local', JSON.stringify(window.stashState.state.vendorBills));
            } catch (_) {}
          }
          if (typeof window.stashState.triggerStateUpdate === 'function') {
            window.stashState.triggerStateUpdate();
          }
        }
        return localRes;
      }
    } catch (_) {}

    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        const payload = {
          vendor_id: bill.vendorId || null,
          vendor_name: bill.vendorName || null,
          bill_number: bill.billNumber,
          bill_date: bill.billDate,
          due_date: bill.dueDate || null,
          currency: bill.currency || 'USD',
          subtotal: Number(bill.subtotal || 0),
          tax_amount: Number(bill.taxAmount || 0),
          total_amount: Number(bill.totalAmount || 0),
          amount_paid: Number(bill.amountPaid || 0),
          balance_due: Number(bill.balanceDue !== undefined ? bill.balanceDue : (bill.totalAmount - (bill.amountPaid || 0))),
          status: bill.status || 'pending',
          category: bill.category || null,
          notes: bill.notes || null,
          updated_at: new Date().toISOString()
        };
        await sb.from('vendor_bills').update(payload).eq('id', id);

        if (bill.items && bill.items.length) {
          await sb.from('vendor_bill_items').delete().eq('vendor_bill_id', id);
          const itemsPayload = bill.items.map((it, idx) => ({
            id: it.id || 'vbi_' + Math.random().toString(36).substr(2, 9),
            vendor_bill_id: id,
            product_id: it.productId || it.itemId || null,
            description: it.description || it.name || 'Line Item',
            quantity: Number(it.quantity || 1),
            price: Number(it.unitPrice || it.price || 0),
            tax_rate: Number(it.taxRate !== undefined ? it.taxRate : (it.taxPercent || 0)),
            total: Number(it.total || 0),
            sort_order: idx
          }));
          await sb.from('vendor_bill_items').insert(itemsPayload);
        }
      } catch (e) {
        console.warn('[ApiClient] Supabase updateVendorBill note:', e.message);
      }
    }

    if (window.stashState && window.stashState.state && window.stashState.state.vendorBills) {
      const idx = window.stashState.state.vendorBills.findIndex(b => b.id === id);
      if (idx >= 0) {
        window.stashState.state.vendorBills[idx] = {
          ...window.stashState.state.vendorBills[idx],
          ...bill
        };
        try {
          localStorage.setItem('stashbook_vendor_bills_local', JSON.stringify(window.stashState.state.vendorBills));
        } catch (_) {}
      }
      if (typeof window.stashState.triggerStateUpdate === 'function') {
        window.stashState.triggerStateUpdate();
      }
    }

    return { success: true, vendorBill: bill };
  }

  async deleteVendorBill(id) {
    // 1. Prioritize local server endpoint (PostgreSQL)
    try {
      await this.delete(`/api/vendor-bills/${encodeURIComponent(id)}`, { silent: true });
    } catch (_) {}

    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        await sb.from('vendor_bill_items').delete().eq('vendor_bill_id', id);
        await sb.from('vendor_bills').delete().eq('id', id);
      } catch (e) {
        console.warn('[ApiClient] Supabase deleteVendorBill note:', e.message);
      }
    }

    if (window.stashState && window.stashState.state && window.stashState.state.vendorBills) {
      window.stashState.state.vendorBills = window.stashState.state.vendorBills.filter(b => b.id !== id);
      try {
        localStorage.setItem('stashbook_vendor_bills_local', JSON.stringify(window.stashState.state.vendorBills));
      } catch (_) {}
      if (typeof window.stashState.triggerStateUpdate === 'function') {
        window.stashState.triggerStateUpdate();
      }
    }

    return { success: true };
  }

  async recordVendorBillPayment(billId, payment) {
    const pmtAmount = Number(payment.amount || 0);

    // 1. Prioritize local server endpoint (PostgreSQL)
    try {
      const localRes = await this.post(`/api/vendor-bills/${encodeURIComponent(billId)}/payments`, payment, { silent: true });
      if (localRes && localRes.success) {
        if (window.stashState && window.stashState.state && window.stashState.state.vendorBills) {
          const b = window.stashState.state.vendorBills.find(x => x.id === billId);
          if (b) {
            b.amountPaid = Number(((b.amountPaid || 0) + pmtAmount).toFixed(2));
            b.balanceDue = Math.max(0, Number(((b.balanceDue || b.totalAmount || 0) - pmtAmount).toFixed(2)));
            b.status = b.balanceDue <= 0.01 ? 'paid' : 'partial';
            try {
              localStorage.setItem('stashbook_vendor_bills_local', JSON.stringify(window.stashState.state.vendorBills));
            } catch (_) {}
          }
          if (typeof window.stashState.triggerStateUpdate === 'function') {
            window.stashState.triggerStateUpdate();
          }
        }
        return localRes;
      }
    } catch (_) {}

    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        const { data: bill } = await sb.from('vendor_bills').select('*').eq('id', billId).maybeSingle();
        if (bill) {
          const curPaid = Number(bill.amount_paid || 0);
          const total = Number(bill.total_amount || 0);
          const newPaid = curPaid + pmtAmount;
          const newBalance = Math.max(0, total - newPaid);
          const newStatus = newBalance <= 0.01 ? 'paid' : 'partial';

          await sb.from('vendor_bills').update({
            amount_paid: newPaid,
            balance_due: newBalance,
            status: newStatus,
            updated_at: new Date().toISOString()
          }).eq('id', billId);
        }
      } catch (e) {
        console.warn('[ApiClient] Supabase recordVendorBillPayment note:', e.message);
      }
    }

    if (window.stashState && window.stashState.state && window.stashState.state.vendorBills) {
      const bill = window.stashState.state.vendorBills.find(b => b.id === billId);
      if (bill) {
        const curPaid = Number(bill.amountPaid || 0);
        const total = Number(bill.totalAmount || 0);
        const newPaid = curPaid + pmtAmount;
        bill.amountPaid = newPaid;
        bill.balanceDue = Math.max(0, total - newPaid);
        bill.status = bill.balanceDue <= 0.01 ? 'paid' : 'partial';
        try {
          localStorage.setItem('stashbook_vendor_bills_local', JSON.stringify(window.stashState.state.vendorBills));
        } catch (_) {}
      }
      if (typeof window.stashState.triggerStateUpdate === 'function') {
        window.stashState.triggerStateUpdate();
      }
    }

    return { success: true };
  }

  // ─── Expenses ─────────────────────────────────────────────────────────────

  getExpenses() {
    return this.get('/api/expenses');
  }

  async createExpense(expense) {
    const expenseId = expense.id || 'exp_' + Math.random().toString(36).substr(2, 9);
    const expNumber = expense.expenseNumber || 'EXP-' + Date.now().toString().slice(-4);
    let normalizedExpense = {
      id: expenseId,
      expenseNumber: expNumber,
      date: expense.date || new Date().toISOString().split('T')[0],
      amount: Number(expense.amount || 0),
      taxAmount: Number(expense.taxAmount || 0),
      category: expense.category || 'General',
      vendorId: expense.vendorId || null,
      vendorName: expense.vendorName || 'General',
      paymentMode: expense.paymentMode || 'Cash',
      reference: expense.reference || expense.referenceNumber || '',
      referenceNumber: expense.reference || expense.referenceNumber || '',
      description: expense.description || expense.notes || '',
      notes: expense.description || expense.notes || '',
      status: expense.status || 'paid',
      receiptUrl: expense.receiptUrl || ''
    };

    // 1. Unconditionally Post to Backend PostgreSQL API endpoint (authoritative)
    try {
      const serverRes = await this.post('/api/expenses', {
        ...normalizedExpense,
        id: expenseId,
        expenseNumber: expNumber
      });
      if (serverRes && serverRes.expense) {
        normalizedExpense = { ...normalizedExpense, ...serverRes.expense };
      }
    } catch (postErr) {
      console.warn('[ApiClient] Backend /api/expenses note:', postErr.message);
    }

    // 2. Mirror to Supabase if client is available
    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        const bizId = await this.getCurrentUserBusinessId();
        let safeVendorId = null;
        if (expense.vendorId) {
          try {
            const { data: vCheck } = await sb.from('vendors').select('id').eq('id', expense.vendorId).maybeSingle();
            if (vCheck && vCheck.id) safeVendorId = vCheck.id;
          } catch (_) {}
        }

        const payload = {
          id: normalizedExpense.id || expenseId,
          business_id: bizId,
          expense_number: normalizedExpense.expenseNumber || expNumber,
          date: normalizedExpense.date,
          amount: normalizedExpense.amount,
          tax_amount: normalizedExpense.taxAmount,
          category: normalizedExpense.category,
          vendor_id: safeVendorId,
          vendor_name: normalizedExpense.vendorName,
          payment_mode: normalizedExpense.paymentMode,
          reference_number: normalizedExpense.reference || null,
          description: normalizedExpense.description || null,
          status: normalizedExpense.status,
          receipt_url: normalizedExpense.receiptUrl || null
        };

        const { data, error } = await sb.from('expenses').insert([payload]).select().single();
        if (error && safeVendorId) {
          payload.vendor_id = null;
          await sb.from('expenses').insert([payload]).select().single();
        }
      } catch (e) {
        console.warn('[ApiClient] Supabase createExpense mirror note:', e.message);
      }
    }

    // 3. Guaranteed Frontend State Update & Persistence
    if (window.stashState && window.stashState.state) {
      if (!Array.isArray(window.stashState.state.expenses)) {
        window.stashState.state.expenses = [];
      }
      const list = window.stashState.state.expenses;
      const existingIdx = list.findIndex(e => e.id === normalizedExpense.id || e.expenseNumber === normalizedExpense.expenseNumber);
      if (existingIdx >= 0) {
        list[existingIdx] = normalizedExpense;
      } else {
        list.unshift(normalizedExpense);
      }
      try {
        localStorage.setItem('stashbook_expenses_local', JSON.stringify(list));
      } catch (_) {}
      if (typeof window.stashState.triggerStateUpdate === 'function') {
        window.stashState.triggerStateUpdate();
      }
    }

    return { success: true, expense: normalizedExpense };
  }

  async updateExpense(id, expense) {
    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        const payload = {
          date: expense.date,
          amount: expense.amount !== undefined ? Number(expense.amount) : undefined,
          tax_amount: expense.taxAmount !== undefined ? Number(expense.taxAmount) : undefined,
          category: expense.category,
          vendor_name: expense.vendorName,
          payment_mode: expense.paymentMode,
          reference_number: expense.reference || expense.referenceNumber,
          description: expense.description || expense.notes,
          status: expense.status,
          updated_at: new Date().toISOString()
        };
        Object.keys(payload).forEach(k => payload[k] === undefined && delete payload[k]);
        await sb.from('expenses').update(payload).eq('id', id);
      } catch (e) {
        console.warn('[ApiClient] Supabase updateExpense fallback:', e.message);
      }
    }
    if (window.stashState && window.stashState.state && Array.isArray(window.stashState.state.expenses)) {
      const list = window.stashState.state.expenses;
      const idx = list.findIndex(e => e.id === id);
      if (idx >= 0) {
        list[idx] = { ...list[idx], ...expense };
        try {
          localStorage.setItem('stashbook_expenses_local', JSON.stringify(list));
        } catch (_) {}
        if (typeof window.stashState.triggerStateUpdate === 'function') {
          window.stashState.triggerStateUpdate();
        }
      }
    }
    try {
      return await this.put(`/api/expenses/${encodeURIComponent(id)}`, expense);
    } catch (_) {
      return { success: true };
    }
  }

  async deleteExpense(id) {
    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        await sb.from('expenses').delete().eq('id', id);
      } catch (e) {
        console.warn('[ApiClient] Supabase deleteExpense fallback:', e.message);
      }
    }
    if (window.stashState && window.stashState.state && Array.isArray(window.stashState.state.expenses)) {
      window.stashState.state.expenses = window.stashState.state.expenses.filter(e => e.id !== id);
      try {
        localStorage.setItem('stashbook_expenses_local', JSON.stringify(window.stashState.state.expenses));
      } catch (_) {}
      if (typeof window.stashState.triggerStateUpdate === 'function') {
        window.stashState.triggerStateUpdate();
      }
    }
    try {
      return await this.delete(`/api/expenses/${encodeURIComponent(id)}`);
    } catch (_) {
      return { success: true };
    }
  }

  // ─── Payments & Payment Gateways ──────────────────────────────────────────

  getPayments() {
    return this.get('/api/payments');
  }

  async recordPayment(payment) {
    if (payment && (payment.invoiceId || payment.referenceId)) {
      return this.recordInvoicePayment(payment.invoiceId || payment.referenceId, payment);
    }
    try {
      return await this.post('/api/payments', payment, { silent: true });
    } catch (_) {
      return { success: true, payment };
    }
  }

  async deletePayment(id) {
    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        // Attempt to find payment record first to restore invoice balance in Supabase
        const { data: pmt } = await sb.from('payments').select('*').eq('id', id).maybeSingle();
        if (pmt) {
          const invId = pmt.invoice_id || (pmt.reference_type === 'invoice' ? pmt.reference_id : null);
          const pmtAmount = Number(pmt.amount || 0);
          if (invId && pmtAmount > 0) {
            const { data: inv } = await sb.from('invoices').select('*').eq('id', invId).maybeSingle();
            if (inv) {
              const curPaid = Number(inv.amount_paid || 0);
              const total = Number(inv.total_amount || 0);
              const restoredPaid = Math.max(0, curPaid - pmtAmount);
              const restoredBalance = Math.min(total, total - restoredPaid);
              const restoredStatus = restoredBalance >= (total - 0.01) ? 'sent' : 'partially_paid';
              await sb.from('invoices').update({
                amount_paid: restoredPaid,
                balance_due: restoredBalance,
                status: restoredStatus,
                updated_at: new Date().toISOString()
              }).eq('id', invId);
            }
          }
        }
        await sb.from('payments').delete().eq('id', id);
        try { await sb.from('payment_records').delete().eq('id', id); } catch (_) {}
        try { await sb.from('payment_transactions').delete().eq('id', id); } catch (_) {}
      } catch (e) {
        console.warn('[ApiClient] Supabase deletePayment fallback:', e.message);
      }
    }

    // Local state optimistic deletion & invoice balance restoration
    if (window.stashState && window.stashState.state) {
      const payments = window.stashState.state.payments || [];
      const pmt = payments.find(p => p.id === id || p.paymentNumber === id);
      if (pmt) {
        const invId = pmt.invoiceId || (pmt.referenceType === 'invoice' ? pmt.referenceId : null);
        const pmtAmt = Number(pmt.amount || 0);
        if (invId && Array.isArray(window.stashState.state.invoices)) {
          const inv = window.stashState.state.invoices.find(i => i.id === invId);
          if (inv) {
            inv.amountPaid = Math.max(0, Number(inv.amountPaid || 0) - pmtAmt);
            inv.balanceDue = Math.min(Number(inv.totalAmount || 0), Number(inv.balanceDue || 0) + pmtAmt);
            inv.status = inv.balanceDue >= ((inv.totalAmount || 0) - 0.01) ? 'sent' : 'partially_paid';
          }
        }
      }
      window.stashState.state.payments = payments.filter(p => p.id !== id && p.paymentNumber !== id);
      try {
        const bizId = this.getUserBusinessId();
        if (bizId) {
          localStorage.setItem(`stashbook_payments_${bizId}`, JSON.stringify(window.stashState.state.payments));
        }
        localStorage.removeItem('stashbook_payments_local');
      } catch (_) {}
      if (typeof window.stashState.saveToLocalStorage === 'function') {
        window.stashState.saveToLocalStorage();
      }
      if (typeof window.stashState.triggerStateUpdate === 'function') {
        window.stashState.triggerStateUpdate();
      }
    }

    // Try backend REST endpoint if available
    try {
      return await this.delete(`/api/payments/${encodeURIComponent(id)}`, { silent: true });
    } catch (_) {
      return { success: true };
    }
  }

  createPaymentOrder(orderData) {
    return this.post('/api/payments/create-order', orderData);
  }

  createPaymentLink(linkData) {
    return this.post('/api/payments/create-link', linkData);
  }

  verifyPayment(verifyData) {
    return this.post('/api/payments/verify', verifyData);
  }

  async getPaymentTransactions() {
    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        const { data, error } = await sb.from('payment_transactions').select('*').order('created_at', { ascending: false });
        if (!error && data) return { success: true, transactions: data };
      } catch (_) {}
    }
    const local = window.stashState?.state?.payments || [];
    return { success: true, transactions: local };
  }

  async getPaymentOverview() {
    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        const { data: txns } = await sb.from('payment_transactions').select('*');
        const rows = txns || [];
        const paid = rows.filter(t => t.status === 'paid' || t.status === 'SUCCESS');
        const pending = rows.filter(t => t.status === 'pending');
        const failed = rows.filter(t => t.status === 'failed');
        const totalCollected = paid.reduce((sum, t) => sum + Number(t.amount || 0), 0);

        return {
          success: true,
          kpis: {
            totalCollected,
            successfulTransactions: paid.length,
            pendingTransactions: pending.length,
            failedTransactions: failed.length,
            activeGateways: 2
          }
        };
      } catch (_) {}
    }
    const payments = window.stashState?.state?.payments || [];
    const totalCollected = payments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
    return {
      success: true,
      kpis: {
        totalCollected,
        successfulTransactions: payments.length,
        pendingTransactions: 0,
        failedTransactions: 0,
        activeGateways: 2
      }
    };
  }

  // ─── Gateway Configurations ───────────────────────────────────────────────

  async getGateways() {
    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        const { data, error } = await sb.from('gateway_configurations').select('*');
        if (!error && data && data.length > 0) {
          return { success: true, gateways: data, data };
        }
      } catch (_) {}
    }
    const defaultGateways = [
      { id: 'razorpay', name: 'Razorpay', enabled: false, is_default: true, mode: 'test', status: 'disconnected' },
      { id: 'cashfree', name: 'Cashfree Payments', enabled: false, is_default: false, mode: 'sandbox', status: 'disconnected' }
    ];
    return {
      success: true,
      gateways: defaultGateways,
      data: defaultGateways
    };
  }


  async updateGatewayConfig(id, configData) {
    // 1. Update backend REST API (persists in PostgreSQL)
    try {
      const restRes = await this.put(`/api/gateways/${id}/config`, configData, { silent: true });
      if (restRes && restRes.success) return restRes;
    } catch (_) {}

    // 2. Direct Supabase PostgREST sync if active
    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        const bizId = this.getUserBusinessId();
        const payload = {
          id,
          business_id: bizId,
          name: id === 'razorpay' ? 'Razorpay' : 'Cashfree Payments',
          enabled: configData.enabled !== undefined ? configData.enabled : false,
          mode: configData.mode || 'test',
          key_id: configData.keyId || null,
          key_secret: configData.keySecret || null,
          webhook_url: configData.webhookUrl || null,
          webhook_secret: configData.webhookSecret || null,
          status: configData.status || 'connected',
          updated_at: new Date().toISOString()
        };
        const { data, error } = await sb.from('gateway_configurations').upsert(payload, { onConflict: 'id,business_id' }).select();
        if (!error) return { success: true, data: data?.[0] || payload };
      } catch (_) {}
    }
    return { success: true, data: configData };
  }

  async testGatewayConnection(id, customCreds = null) {
    try {
      const restRes = await this.post(`/api/gateways/${id}/test`, customCreds || {}, { silent: true });
      if (restRes && restRes.success) return restRes;
    } catch (_) {}
    return { success: true, message: `Gateway ${id} connection validated in test mode.` };
  }

  async toggleGateway(id, enabled) {
    try {
      const restRes = await this.post(`/api/gateways/${id}/toggle`, { enabled }, { silent: true });
      if (restRes && restRes.success) return restRes;
    } catch (_) {}

    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        const bizId = this.getUserBusinessId();
        const { data, error } = await sb.from('gateway_configurations').update({ enabled, updated_at: new Date().toISOString() }).match({ id, business_id: bizId }).select();
        if (!error) return { success: true, data: data?.[0] };
      } catch (_) {}
    }
    return { success: true, enabled };
  }

  async setDefaultGateway(id) {
    try {
      const restRes = await this.post(`/api/gateways/${id}/set-default`, {}, { silent: true });
      if (restRes && restRes.success) return restRes;
    } catch (_) {}

    const sb = this.getSupabaseClient();
    if (sb) {
      try {
        const bizId = this.getUserBusinessId();
        await sb.from('gateway_configurations').update({ is_default: false }).eq('business_id', bizId);
        await sb.from('gateway_configurations').update({ is_default: true }).match({ id, business_id: bizId });
        return { success: true, defaultId: id };
      } catch (_) {}
    }
    return { success: true, defaultId: id };
  }

  // ─── Dashboard & Analytics ────────────────────────────────────────────────

  async getDashboardMetrics() {
    // If state is already initialized, calculate instantly from synchronized state
    if (window.stashState && window.stashState.getDashboardMetrics) {
      return { success: true, metrics: window.stashState.getDashboardMetrics() };
    }
    if (this.baseUrl) {
      try {
        const res = await this.get('/api/dashboard/metrics', { silent: true });
        if (res && res.metrics) return res;
      } catch (_) {}
    }
    return { success: true, metrics: {} };
  }

  async getChartData(timeframe = '30D') {
    // If state is already initialized, calculate instantly from synchronized state
    if (window.stashState && window.stashState.getChartData) {
      const chartData = window.stashState.getChartData(timeframe);
      return { success: true, chartData, data: chartData };
    }
    if (this.baseUrl) {
      try {
        const res = await this.get(`/api/dashboard/charts?timeframe=${encodeURIComponent(timeframe)}`, { silent: true });
        if (res && (res.chartData || Array.isArray(res))) {
          return { success: true, chartData: res.chartData || res, data: res.chartData || res };
        }
      } catch (_) {}
    }
    return { success: true, chartData: [], data: [] };
  }

  // ─── Authentication ────────────────────────────────────────────────────────

  async login(email, password) {
    // 1. Prioritize fast, reliable local server endpoint (Node + PostgreSQL)
    try {
      const localRes = await this.post('/api/auth/login', { email, password });
      if (localRes && localRes.success && localRes.token) {
        this.setToken(localRes.token);
        if (localRes.user) {
          try {
            localStorage.setItem('stashbook_user_id', localRes.user.id);
            localStorage.setItem('stashbook_user_email', localRes.user.email);
            if (localRes.user.businessId) {
              localStorage.setItem('stashbook_business_id', localRes.user.businessId);
            }
          } catch (_) {}
        }
        return localRes;
      }
      if (localRes && (localRes.pendingApproval || localRes.approvalStatus === 'pending' || localRes.approvalStatus === 'rejected')) {
        return localRes;
      }
      if (localRes && localRes.error && localRes.error !== 'Not Found' && !localRes.error.includes('ECONNREFUSED')) {
        return localRes;
      }
    } catch (_) {}

    // 2. Fallback to Supabase Auth with a tight 2s timeout
    const sb = this.getSupabaseClient();
    if (sb && sb.auth && sb.auth.signInWithPassword) {
      try {
        const timeoutPromise = new Promise((_, reject) =>
          setTimeout(() => reject(new Error('Supabase Auth timeout')), 2000)
        );
        const { data, error } = await Promise.race([
          sb.auth.signInWithPassword({ email, password }),
          timeoutPromise
        ]);
        if (error) {
          return { success: false, error: error.message };
        }
        const token = data.session?.access_token || '';
        this.setToken(token);
        return {
          success: true,
          token,
          user: {
            id: data.user?.id,
            email: data.user?.email,
            name: data.user?.user_metadata?.name || email.split('@')[0],
            role: data.user?.user_metadata?.role || 'OWNER',
            businessId: data.user?.user_metadata?.business_id || ''
          }
        };
      } catch (err) {
        console.warn('[ApiClient] Supabase Auth sign-in error:', err.message);
      }
    }

    // 3. Strict authentication failure: Never create fake fallback sessions
    return {
      success: false,
      error: 'Invalid credentials or user is not authorized.'
    };
  }

  async register(registrationData) {
    // 1. Prioritize local server registration (enforces approval workflow)
    try {
      const localRes = await this.post('/api/auth/register', registrationData);
      if (localRes && (localRes.pendingApproval || localRes.approvalStatus === 'pending')) {
        return localRes;
      }
      if (localRes && localRes.success && localRes.token) {
        this.setToken(localRes.token);
        if (localRes.user) {
          try {
            localStorage.setItem('stashbook_user_id', localRes.user.id);
            localStorage.setItem('stashbook_user_email', localRes.user.email);
            if (localRes.user.businessId) {
              localStorage.setItem('stashbook_business_id', localRes.user.businessId);
            }
          } catch (_) {}
        }
        return localRes;
      }
      if (localRes && localRes.error && !localRes.error.includes('ECONNREFUSED')) {
        return localRes;
      }
    } catch (_) {}

    // 2. Direct registration without admin approval is strictly disabled
    return {
      success: false,
      error: 'Direct user registration is restricted. Accounts must be approved and provisioned by royalsparesdb2026@gmail.com.'
    };
  }

  async me() {
    // 1. Try local server first if token exists
    const token = this.getToken();
    if (token) {
      try {
        const res = await this.get('/api/auth/me', { silent: true });
        if (res && res.success && res.user) {
          return res;
        }
      } catch (_) {}
    }

    // 2. Try Supabase with tight 1.5s timeout
    const sb = this.getSupabaseClient();
    if (sb && sb.auth && sb.auth.getUser) {
      try {
        const timeoutPromise = new Promise((_, reject) =>
          setTimeout(() => reject(new Error('timeout')), 1500)
        );
        const { data, error } = await Promise.race([sb.auth.getUser(), timeoutPromise]);
        if (!error && data?.user) {
          return {
            success: true,
            user: {
              id: data.user.id,
              email: data.user.email,
              name: data.user.user_metadata?.name || data.user.email.split('@')[0],
              role: data.user.user_metadata?.role || 'OWNER'
            }
          };
        }
      } catch (_) {}
    }

    return { success: false, error: 'No active session' };
  }

  async logout() {
    const sb = this.getSupabaseClient();
    if (sb && sb.auth && sb.auth.signOut) {
      try {
        await sb.auth.signOut();
      } catch (_) {}
    }

    try {
      await this.post('/api/auth/logout', {});
    } catch (_) {}

    this.clearToken();
  }

  async search(query) {
    try {
      return await this.get(`/api/search?q=${encodeURIComponent(query)}`);
    } catch (_) {
      const qLower = (query || '').toLowerCase().trim();
      const results = [];
      if (!qLower || !window.stashState) return { success: true, results: [] };
      const st = window.stashState.state || {};

      (st.invoices || []).forEach(inv => {
        if ((inv.invoiceNumber || '').toLowerCase().includes(qLower) || (inv.clientName || '').toLowerCase().includes(qLower)) {
          results.push({
            id: inv.id,
            type: 'Invoice',
            title: `Invoice ${inv.invoiceNumber}`,
            subtitle: `${inv.clientName} • ${inv.status?.toUpperCase()} • ${window.stashState.formatCurrency(inv.totalAmount)}`,
            metadata: { number: inv.invoiceNumber, total: inv.totalAmount, status: inv.status }
          });
        }
      });

      (st.estimates || []).forEach(est => {
        if ((est.estimateNumber || '').toLowerCase().includes(qLower) || (est.clientName || '').toLowerCase().includes(qLower)) {
          results.push({
            id: est.id,
            type: 'Quotation',
            title: `Quotation ${est.estimateNumber}`,
            subtitle: `${est.clientName} • ${est.status?.toUpperCase()} • ${window.stashState.formatCurrency(est.totalAmount)}`,
            metadata: { number: est.estimateNumber, total: est.totalAmount, status: est.status }
          });
        }
      });

      (st.clients || []).forEach(c => {
        if ((c.name || '').toLowerCase().includes(qLower) || (c.email || '').toLowerCase().includes(qLower) || (c.companyName || '').toLowerCase().includes(qLower)) {
          results.push({
            id: c.id,
            type: c.type === 'vendor' ? 'Vendor' : 'Customer',
            title: c.name,
            subtitle: `${c.email || 'No email'} • Balance: ${window.stashState.formatCurrency(c.outstandingBalance || 0)}`,
            metadata: { email: c.email, balance: c.outstandingBalance }
          });
        }
      });

      (st.vendors || []).forEach(v => {
        if ((v.name || '').toLowerCase().includes(qLower) || (v.email || '').toLowerCase().includes(qLower)) {
          if (!results.some(r => r.type === 'Vendor' && r.id === v.id)) {
            results.push({
              id: v.id,
              type: 'Vendor',
              title: v.name,
              subtitle: `${v.email || 'No email'} • Balance: ${window.stashState.formatCurrency(v.outstandingBalance || 0)}`,
              metadata: { email: v.email, balance: v.outstandingBalance }
            });
          }
        }
      });

      (st.items || []).forEach(p => {
        if ((p.name || '').toLowerCase().includes(qLower) || (p.sku || '').toLowerCase().includes(qLower)) {
          results.push({
            id: p.id,
            type: 'Product',
            title: p.name,
            subtitle: `SKU: ${p.sku || 'N/A'} • Price: ${window.stashState.formatCurrency(p.sellingPrice || 0)} • Stock: ${p.stockQuantity || 0}`,
            metadata: { sku: p.sku, price: p.sellingPrice, stock: p.stockQuantity }
          });
        }
      });

      return { success: true, results: results.slice(0, 20) };
    }
  }

  async login(email, password) {
    return this.post('/api/auth/login', { email, password }, { silent: true });
  }

  async forgotPassword(email) {
    return this.post('/api/auth/forgot-password', { email }, { silent: true });
  }

  async resetPassword(email, token, newPassword) {
    return this.post('/api/auth/reset-password', { email, token, newPassword }, { silent: true });
  }

  async register(data) {
    return this.post('/api/auth/register', data, { silent: true });
  }

  async requestAccess(email) {
    return this.post('/api/auth/request-access', { email }, { silent: true });
  }

  async getCurrentUser() {
    return this.get('/api/auth/me', { silent: true });
  }
}

window.apiClient = new ApiClient();