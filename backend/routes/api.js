/**
 * StashBook Backend API Router
 * Comprehensive REST API Routing for all PostgreSQL Business Modules,
 * Payment Gateways, Webhooks, Communications, and Full State Synchronization.
 */

const config = require('../config');
const authService = require('../services/auth/AuthService');
const businessService = require('../services/business/BusinessService');
const clientService = require('../services/crm/ClientService');
const vendorService = require('../services/crm/VendorService');
const productService = require('../services/inventory/ProductService');
const invoiceService = require('../services/billing/InvoiceService');
const quotationService = require('../services/billing/QuotationService');
const expenseService = require('../services/finance/ExpenseService');
const vendorBillService = require('../services/finance/VendorBillService');
const paymentLedgerService = require('../services/finance/PaymentLedgerService');
const paymentService = require('../services/payment/PaymentService');
const whatsAppService = require('../services/communication/WhatsAppService');
const emailService = require('../services/communication/EmailService');
const communicationService = require('../services/communication/CommunicationService');
const pdfDocumentService = require('../services/communication/PdfDocumentService');
const dashboardService = require('../services/analytics/DashboardService');
const auditService = require('../services/audit/AuditService');
const businessApprovalService = require('../services/business/BusinessApprovalService');
const db = require('../db');
const { importLegacyState } = require('../db/migrate');
const dailyBackupService = require('../services/backup/DailyBackupService');
const fs = require('fs');

// Temporary in-memory sessions for mobile-to-desktop QR pairing
const scanSessions = new Map();

/**
 * Compute a tiny deterministic sync fingerprint (~150 bytes from PostgreSQL)
 * so idle clients can check for changes without pulling the full /api/sync/state payload.
 */
async function getBusinessSyncVersion(businessId) {
  const res = await db.query(
    `SELECT
      (SELECT COALESCE(MAX(updated_at)::text, '') FROM businesses WHERE id = $1) AS biz,
      (SELECT COUNT(*)::text || ':' || COALESCE(MAX(updated_at)::text, '') FROM products WHERE business_id = $1) AS prod,
      (SELECT COUNT(*)::text || ':' || COALESCE(MAX(updated_at)::text, '') FROM product_rolls WHERE business_id = $1) AS roll,
      (SELECT COUNT(*)::text || ':' || COALESCE(MAX(updated_at)::text, '') FROM invoices WHERE business_id = $1) AS inv,
      (SELECT COUNT(*)::text || ':' || COALESCE(MAX(updated_at)::text, '') FROM quotations WHERE business_id = $1) AS quot,
      (SELECT COUNT(*)::text || ':' || COALESCE(MAX(updated_at)::text, '') FROM vendor_bills WHERE business_id = $1) AS bill,
      (SELECT COUNT(*)::text || ':' || COALESCE(MAX(updated_at)::text, '') FROM expenses WHERE business_id = $1) AS exp,
      (SELECT COUNT(*)::text || ':' || COALESCE(MAX(created_at)::text, '') FROM payments WHERE business_id = $1) AS pmt,
      (SELECT COUNT(*)::text || ':' || COALESCE(MAX(updated_at)::text, '') FROM clients WHERE business_id = $1) AS cli,
      (SELECT COUNT(*)::text || ':' || COALESCE(MAX(updated_at)::text, '') FROM vendors WHERE business_id = $1) AS ven`,
    [businessId]
  );
  const r = res.rows[0] || {};
  return [r.biz, r.prod, r.roll, r.inv, r.quot, r.bill, r.exp, r.pmt, r.cli, r.ven].join('|');
}

/**
 * Enrich stock-alert payloads with the authenticated business's own WhatsApp/phone settings
 * so unconfigured businesses never leak alerts to another tenant or fallback number.
 */
async function resolveStockAlertContext(businessId, payload) {
  const alertPayload = { ...payload };
  if (businessId && (!alertPayload.ownerPhone || !alertPayload.businessName)) {
    const biz = await businessService.getBusiness(businessId).catch(() => null);
    if (biz) {
      if (!alertPayload.businessName) alertPayload.businessName = biz.name || 'StashBook Business';
      if (!alertPayload.ownerPhone) alertPayload.ownerPhone = biz.ownerWhatsapp || biz.phone || '';
    }
  }
  return alertPayload;
}

/**
 * Helper to parse request body as JSON and preserve raw buffer
 */
function getRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const rawBuffer = Buffer.concat(chunks);
      const rawString = rawBuffer.toString('utf8');
      let jsonBody = null;
      if (rawString) {
        try {
          jsonBody = JSON.parse(rawString);
        } catch (e) {
          // Non-JSON body
        }
      }
      resolve({ rawBuffer, rawString, jsonBody });
    });
    req.on('error', reject);
  });
}

function getCorsOrigin(req) {
  if (!req || !req.headers) return '*';
  const origin = req.headers.origin;
  if (!origin) return '*';

  // Explicit allowlist: Netlify, Vercel, localhost, Render self, and custom CORS_ORIGIN
  const envOrigin = process.env.CORS_ORIGIN || '';
  const allowed =
    origin === 'https://stashbookbilling.netlify.app' ||
    origin.endsWith('.netlify.app') ||
    origin.endsWith('.vercel.app') ||
    origin.includes('localhost') ||
    origin.includes('127.0.0.1') ||
    origin === 'https://stashbook.onrender.com' ||
    (envOrigin && origin === envOrigin);

  return allowed ? origin : '*';
}

function sendJson(res, statusCode, data, req = null) {
  const origin = getCorsOrigin(req);
  const reqHeaders = (req && req.headers && (req.headers['access-control-request-headers'] || req.headers['Access-Control-Request-Headers'])) ||
    'Content-Type, Authorization, apikey, x-client-info, x-sb-auth-token, x-business-id, x-idempotency-key, x-razorpay-signature, x-webhook-signature, x-webhook-timestamp, cf-signature';
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-cache',
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': reqHeaders,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Credentials': origin !== '*' ? 'true' : 'false',
    'Vary': 'Origin, Access-Control-Request-Headers'
  });
  res.end(JSON.stringify(data));
}

/**
 * Main API Dispatcher
 * @param {import('http').IncomingMessage} req 
 * @param {import('http').ServerResponse} res 
 * @returns {Promise<boolean>} true if route was handled
 */
async function handleApiRoute(req, res) {
  const urlParts = req.url.split('?');
  const pathname = urlParts[0];
  const queryStr = urlParts[1] || '';
  const searchParams = new URLSearchParams(queryStr);
  const method = req.method.toUpperCase();

  // CORS Preflight
  if (method === 'OPTIONS') {
    const origin = getCorsOrigin(req);
    const reqHeaders = (req && req.headers && (req.headers['access-control-request-headers'] || req.headers['Access-Control-Request-Headers'])) ||
      'Content-Type, Authorization, apikey, x-client-info, x-sb-auth-token, x-business-id, x-idempotency-key, x-razorpay-signature, x-webhook-signature, x-webhook-timestamp, cf-signature';
    res.writeHead(204, {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': reqHeaders,
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Credentials': origin !== '*' ? 'true' : 'false',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin, Access-Control-Request-Headers'
    });
    res.end();
    return true;
  }

  // Route matches start with /api/
  if (!pathname.startsWith('/api/')) {
    return false;
  }

  try {
    const authUser = authService.authenticate(req);
    let businessId = (authUser && authUser.businessId) || req.headers['x-business-id'] || null;
    if (!businessId || businessId === 'default-biz') {
      businessId = 'biz-1789190880312';
    }

    // Approval status guard: isolate pending/rejected businesses from protected tenant data
    const isPublicRoute = 
      pathname === '/api/health' ||
      pathname === '/api/config' ||
      pathname.startsWith('/api/public/') ||
      pathname.startsWith('/api/auth/') ||
      pathname === '/api/business/decision-page' ||
      pathname === '/api/business/decide' ||
      pathname === '/api/business/request-approval' ||
      pathname.startsWith('/api/webhooks/');

    if (!isPublicRoute && businessId) {
      try {
        const bizCheck = await db.query('SELECT approval_status FROM businesses WHERE id = $1', [businessId]);
        if (bizCheck.rows.length > 0) {
          const status = bizCheck.rows[0].approval_status;
          if (status === 'pending') {
            sendJson(res, 403, {
              success: false,
              pendingApproval: true,
              approvalStatus: 'pending',
              error: 'Your business registration request has been submitted and is awaiting approval.'
            }, req);
            return true;
          }
          if (status === 'rejected') {
            sendJson(res, 403, {
              success: false,
              approvalStatus: 'rejected',
              error: 'Your business registration request has been rejected by the administrator.'
            }, req);
            return true;
          }
        } else {
          // Auto-ensure business exists in PostgreSQL to prevent foreign key constraint violations
          const headerEmail = (authUser && authUser.email) || req.headers['x-user-email'] || '';
          const headerBizName = req.headers['x-business-name'] || (headerEmail ? headerEmail.split('@')[0] : 'My Business');
          await db.query(`
            INSERT INTO businesses (id, name, email, approval_status, created_at, updated_at)
            VALUES ($1, $2, $3, 'approved', NOW(), NOW())
            ON CONFLICT (id) DO NOTHING
          `, [businessId, headerBizName, headerEmail]);
        }
      } catch (e) {
        // Continue if DB check fails
      }
    }

    // ─────────────────────────────────────────────────────────────
    // 0. HEALTH CHECK
    // ─────────────────────────────────────────────────────────────
    if (method === 'GET' && pathname === '/api/health') {
      const dbStatus = await db.healthCheck();
      sendJson(res, 200, {
        status: 'ok',
        uptime: process.uptime(),
        timestamp: new Date().toISOString(),
        database: dbStatus
      });
      return true;
    }

    // ─────────────────────────────────────────────────────────────
    // 1. PUBLIC CONFIGURATION
    // ─────────────────────────────────────────────────────────────
    if (method === 'GET' && pathname === '/api/config') {
      const publicCfg = config.getPublicConfig();
      if (businessId) {
        try {
          const gwConfigs = await paymentService.getGatewayConfigs(businessId);
          for (const gw of gwConfigs) {
            if (publicCfg.gateways && publicCfg.gateways[gw.id]) {
              publicCfg.gateways[gw.id].status = gw.status;
              publicCfg.gateways[gw.id].enabled = gw.enabled;
              publicCfg.gateways[gw.id].isDefault = gw.isDefault;
              publicCfg.gateways[gw.id].mode = gw.mode;
              publicCfg.gateways[gw.id].keyId = gw.apiKey;
            }
          }
        } catch (e) {
          // Fall back to config.js defaults if DB query fails
        }
      }
      sendJson(res, 200, publicCfg);
      return true;
    }

    // ─────────────────────────────────────────────────────────────
    // 1.1 PUBLIC QUOTATIONS (UNAUTHENTICATED CLIENT PROPOSAL PORTAL)
    // ─────────────────────────────────────────────────────────────
    if (method === 'GET' && pathname === '/api/public/quotations') {
      const numOrId = searchParams.get('num') || searchParams.get('id');
      if (!numOrId) {
        sendJson(res, 400, { success: false, error: 'Quotation reference number or ID is required.' });
        return true;
      }

      const quotation = await quotationService.findQuotation(numOrId);
      if (!quotation) {
        sendJson(res, 404, { success: false, error: 'Quotation not found.' });
        return true;
      }

      // If status is draft/sent and opened by customer, update to viewed
      if (quotation.status === 'sent' || quotation.status === 'draft') {
        await quotationService.updateStatus(quotation.id, 'viewed');
        quotation.status = 'viewed';
      }

      const business = await businessService.getBusiness(quotation.businessId || 'default-biz');
      sendJson(res, 200, { success: true, quotation, business });
      return true;
    }

    if (method === 'POST' && pathname === '/api/public/quotations/respond') {
      const { jsonBody } = await getRequestBody(req);
      const quoteRef = jsonBody && (jsonBody.quotationId || jsonBody.quotationNumber || jsonBody.num || jsonBody.id);
      const action = jsonBody && jsonBody.action; // 'accept' or 'reject'

      if (!quoteRef || !action) {
        sendJson(res, 400, { success: false, error: 'Quotation reference and response action (accept/reject) are required.' });
        return true;
      }

      const quotation = await quotationService.findQuotation(quoteRef);
      if (!quotation) {
        sendJson(res, 404, { success: false, error: 'Quotation not found.' });
        return true;
      }

      if (quotation.status === 'converted') {
        sendJson(res, 400, { success: false, error: 'This quotation has already been converted to an invoice.' });
        return true;
      }

      const targetStatus = action === 'accept' ? 'accepted' : 'rejected';
      await quotationService.updateStatus(quotation.id, targetStatus);
      quotation.status = targetStatus;

      await communicationService.logCommunication({
        channel: 'web_portal',
        type: 'Quotation Client Response',
        recipient: quotation.clientName || 'Customer',
        status: targetStatus,
        referenceId: quotation.estimateNumber || quotation.id,
        details: `Customer proposal response: ${targetStatus.toUpperCase()} via Public Portal`
      });

      sendJson(res, 200, {
        success: true,
        status: targetStatus,
        quotation,
        message: targetStatus === 'accepted' ? 'Proposal accepted successfully.' : 'Proposal declined.'
      });
      return true;
    }

    // ─────────────────────────────────────────────────────────────
    // 2. STATE SYNC (BOOTSTRAP & IMPORT)
    // ─────────────────────────────────────────────────────────────
    // GET /api/sync/version - Lightweight fingerprint check (~150 bytes) to skip redundant full syncs
    if (method === 'GET' && pathname === '/api/sync/version') {
      if (!businessId) {
        sendJson(res, 401, { success: false, error: 'Unauthorized: No active business session' });
        return true;
      }
      const version = await getBusinessSyncVersion(businessId);
      sendJson(res, 200, { success: true, version }, req);
      return true;
    }

    // ─────────────────────────────────────────────────────────────
    // GET /api/sync/state - Loads full current PostgreSQL state
    if (method === 'GET' && pathname === '/api/sync/state') {
      if (!businessId) {
        sendJson(res, 401, { success: false, error: 'Unauthorized: No active business session' });
        return true;
      }
      const [
        syncVersion,
        company,
        rawClients,
        rawVendors,
        items,
        invoices,
        estimates,
        expenses,
        vendorBills,
        payments
      ] = await Promise.all([
        getBusinessSyncVersion(businessId).catch(() => null),
        businessService.getBusiness(businessId),
        clientService.getAllClients(businessId),
        vendorService.getAllVendors(businessId),
        productService.getAllProducts(businessId),
        invoiceService.getAllInvoices(businessId),
        quotationService.getAllQuotations(businessId),
        expenseService.getAllExpenses(businessId),
        vendorBillService.getAllVendorBills(businessId),
        paymentLedgerService.getAllPayments(businessId)
      ]);

      // Merge clients and vendors into one array with a 'type' field
      // to match frontend state.clients structure (which holds both)
      const clients = [
        ...rawClients.map(c => ({ ...c, type: 'customer', address: c.billingAddress || '' })),
        ...rawVendors.map(v => ({ ...v, type: 'vendor', address: v.address || '' }))
      ];

      sendJson(res, 200, {
        success: true,
        state: {
          company,
          clients,
          vendors: rawVendors,
          items,
          invoices,
          estimates,
          expenses,
          vendorBills,
          payments,
          meta: {
            lastUpdated: new Date().toISOString(),
            syncVersion: syncVersion || undefined,
            version: '2.0.0',
            source: 'PostgreSQL'
          }
        }
      });
      return true;
    }

    // POST /api/sync/import-legacy - Safe, idempotent import from localStorage data
    if (method === 'POST' && pathname === '/api/sync/import-legacy') {
      const { jsonBody } = await getRequestBody(req);
      if (!jsonBody) {
        sendJson(res, 400, { success: false, error: 'Missing state payload' });
        return true;
      }
      const counts = await importLegacyState(jsonBody, businessId);
      sendJson(res, 200, { success: true, message: 'Legacy state successfully migrated to PostgreSQL', counts });
      return true;
    }

    // ─────────────────────────────────────────────────────────────
    // 3. BUSINESS APPROVAL WORKFLOW & PROFILE
    // ─────────────────────────────────────────────────────────────

    // GET /api/business/decision-page - Step 1: Administrator clicks email link and views confirmation screen
    if (method === 'GET' && pathname === '/api/business/decision-page') {
      const action = searchParams.get('action') || 'approve';
      const token = searchParams.get('token') || '';
      const bizId = searchParams.get('bizId') || '';

      const html = await businessApprovalService.renderDecisionScreen({ action, token, bizId });
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        'X-Content-Type-Options': 'nosniff'
      });
      res.end(html);
      return true;
    }

    // POST /api/business/decide - Step 2: Administrator explicitly confirms approval or rejection
    if (method === 'POST' && pathname === '/api/business/decide') {
      const { rawString, jsonBody } = await getRequestBody(req);
      let token = jsonBody && jsonBody.token;
      let action = jsonBody && jsonBody.action;

      if (!token && rawString) {
        const parsed = new URLSearchParams(rawString);
        token = parsed.get('token');
        action = parsed.get('action');
      }

      try {
        const result = await businessApprovalService.processDecision({ token, action });
        const acceptsJson = req.headers.accept && req.headers.accept.includes('application/json');

        if (acceptsJson) {
          sendJson(res, 200, result, req);
        } else {
          const isApprove = result.approvalStatus === 'approved';
          const successHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Decision Finalized - StashBook</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #0B0F19; color: #FFFFFF; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; }
    .card { background: #1E293B; border: 1px solid ${isApprove ? '#10B981' : '#EF4444'}; border-radius: 16px; max-width: 500px; width: 100%; padding: 36px; text-align: center; box-shadow: 0 20px 40px rgba(0,0,0,0.5); }
    .icon { font-size: 48px; margin-bottom: 16px; }
    h1 { font-size: 24px; color: ${isApprove ? '#10B981' : '#EF4444'}; margin: 0 0 12px; font-weight: 800; }
    p { color: #CBD5E1; font-size: 14.5px; line-height: 1.6; margin: 0 0 24px; }
    .badge { display: inline-block; padding: 6px 14px; border-radius: 20px; font-weight: 700; font-size: 12px; background: ${isApprove ? '#064E3B' : '#7F1D1D'}; color: ${isApprove ? '#6EE7B7' : '#FCA5A5'}; margin-bottom: 20px; }
    .meta { font-size: 12px; color: #64748B; border-top: 1px solid rgba(255,255,255,0.08); padding-top: 16px; }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">${isApprove ? '✅' : '🛑'}</div>
    <span class="badge">Decision Finalized</span>
    <h1>${isApprove ? 'Business Approved' : 'Business Rejected'}</h1>
    <p>${result.message}</p>
    <div class="meta">Processed securely at ${new Date().toLocaleTimeString()} • Powered by The NexusLab</div>
  </div>
</body>
</html>`;
          res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store, no-cache, must-revalidate'
          });
          res.end(successHtml);
        }
        return true;
      } catch (err) {
        const acceptsJson = req.headers.accept && req.headers.accept.includes('application/json');
        if (acceptsJson) {
          sendJson(res, 400, { success: false, error: err.message }, req);
        } else {
          res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(businessApprovalService._renderErrorHtml('Decision Failed', err.message));
        }
        return true;
      }
    }

    // POST /api/business/request-approval - Authenticated user creates a new business request
    if (method === 'POST' && pathname === '/api/business/request-approval') {
      const { jsonBody } = await getRequestBody(req);
      const { businessName, currency, taxId, phone, address, category, email, name } = jsonBody || {};
      if (!businessName) {
        sendJson(res, 400, { success: false, error: 'Business name is required' }, req);
        return true;
      }
      const newBizId = 'biz-' + Date.now();
      const userEmail = (authUser && authUser.email) || email || 'user@stashbook.io';
      const userName = (authUser && authUser.name) || name || businessName;

      await db.query(
        `INSERT INTO businesses (id, name, currency, currency_symbol, tax_id, phone, address, email, approval_status, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending', NOW(), NOW())`,
        [newBizId, businessName, currency || 'INR', (currency === 'USD' ? '$' : '₹'), taxId || null, phone || null, address || null, userEmail]
      );

      if (authUser && authUser.userId) {
        await db.query(`UPDATE users SET business_id = $1 WHERE id = $2`, [newBizId, authUser.userId]);
      }

      const proto = req.headers['x-forwarded-proto'] || 'https';
      const host = req.headers['x-forwarded-host'] || req.headers.host || '';
      const reqOrigin = req.headers.origin || (host ? `${proto}://${host}` : '');

      await businessApprovalService.createApprovalRequest({
        businessId: newBizId,
        businessName,
        ownerName: userName,
        userEmail,
        phone: phone || '',
        category: category || 'General Commercial',
        origin: reqOrigin
      });

      sendJson(res, 201, {
        success: true,
        pendingApproval: true,
        approvalStatus: 'pending',
        businessId: newBizId,
        message: 'Your business registration request has been submitted and is awaiting approval.'
      }, req);
      return true;
    }

    if (pathname === '/api/business') {
      if (!businessId) {
        sendJson(res, 401, { success: false, error: 'Unauthorized: Business ID required' });
        return true;
      }
      if (method === 'GET') {
        const biz = await businessService.getBusiness(businessId);
        sendJson(res, 200, { success: true, business: biz });
        return true;
      }
      if (method === 'PUT') {
        const { jsonBody } = await getRequestBody(req);
        const updated = await businessService.updateBusiness(businessId, jsonBody);
        sendJson(res, 200, { success: true, business: updated });
        return true;
      }
    }

    // ─────────────────────────────────────────────────────────────
    // 4. CLIENTS
    // ─────────────────────────────────────────────────────────────
    if (pathname === '/api/clients') {
      if (method === 'GET') {
        const clients = await clientService.getAllClients(businessId);
        sendJson(res, 200, { success: true, clients });
        return true;
      }
      if (method === 'POST') {
        const { jsonBody } = await getRequestBody(req);
        if (!jsonBody || !jsonBody.name) {
          sendJson(res, 400, { success: false, error: 'Client name is required' });
          return true;
        }
        const created = await clientService.createClient(jsonBody, businessId);
        sendJson(res, 201, { success: true, client: created });
        return true;
      }
    }

    if (pathname.startsWith('/api/clients/')) {
      const clientId = decodeURIComponent(pathname.replace('/api/clients/', ''));
      if (method === 'GET') {
        const client = await clientService.getClientById(clientId);
        if (!client) {
          sendJson(res, 404, { success: false, error: 'Client not found' });
          return true;
        }
        sendJson(res, 200, { success: true, client });
        return true;
      }
      if (method === 'PUT') {
        const { jsonBody } = await getRequestBody(req);
        const updated = await clientService.updateClient(clientId, jsonBody);
        sendJson(res, 200, { success: true, client: updated });
        return true;
      }
      if (method === 'DELETE') {
        const ok = await clientService.deleteClient(clientId);
        sendJson(res, 200, { success: ok });
        return true;
      }
    }

    // ─────────────────────────────────────────────────────────────
    // 5. VENDORS
    // ─────────────────────────────────────────────────────────────
    if (pathname === '/api/vendors') {
      if (method === 'GET') {
        const vendors = await vendorService.getAllVendors(businessId);
        sendJson(res, 200, { success: true, vendors });
        return true;
      }
      if (method === 'POST') {
        const { jsonBody } = await getRequestBody(req);
        if (!jsonBody || !jsonBody.name) {
          sendJson(res, 400, { success: false, error: 'Vendor name is required' });
          return true;
        }
        const created = await vendorService.createVendor(jsonBody, businessId);
        sendJson(res, 201, { success: true, vendor: created });
        return true;
      }
    }

    if (pathname.startsWith('/api/vendors/')) {
      const vendorId = decodeURIComponent(pathname.replace('/api/vendors/', ''));
      if (method === 'GET') {
        const vendor = await vendorService.getVendorById(vendorId);
        if (!vendor) {
          sendJson(res, 404, { success: false, error: 'Vendor not found' });
          return true;
        }
        sendJson(res, 200, { success: true, vendor });
        return true;
      }
      if (method === 'PUT') {
        const { jsonBody } = await getRequestBody(req);
        const updated = await vendorService.updateVendor(vendorId, jsonBody);
        sendJson(res, 200, { success: true, vendor: updated });
        return true;
      }
      if (method === 'DELETE') {
        const ok = await vendorService.deleteVendor(vendorId);
        sendJson(res, 200, { success: ok });
        return true;
      }
    }

    // ─────────────────────────────────────────────────────────────
    // 6. PRODUCTS & INVENTORY
    // ─────────────────────────────────────────────────────────────
    if (pathname === '/api/products') {
      if (method === 'GET') {
        const options = {
          search: searchParams.get('search') || searchParams.get('q') || '',
          location: searchParams.get('location') || '',
          status: searchParams.get('status') || '',
          sort: searchParams.get('sort') || 'name_asc',
          page: searchParams.get('page') || undefined,
          limit: searchParams.get('limit') || undefined
        };
        const products = await productService.getAllProducts(businessId, options);
        sendJson(res, 200, { success: true, products, items: products, count: products.length });
        return true;
      }
      if (method === 'POST') {
        const { jsonBody } = await getRequestBody(req);
        if (!jsonBody || !jsonBody.name) {
          sendJson(res, 400, { success: false, error: 'Product name is required' });
          return true;
        }
        const created = await productService.createProduct(jsonBody, businessId);
        sendJson(res, 201, { success: true, product: created });
        return true;
      }
    }

    if (pathname.startsWith('/api/products/')) {
      const rest = pathname.replace('/api/products/', '');
      if (rest.includes('/rolls')) {
        const prodId = decodeURIComponent(rest.replace('/rolls', '').trim());
        if (method === 'GET') {
          const rollsInfo = await productService.getProductRolls(prodId);
          sendJson(res, 200, { success: true, ...rollsInfo });
          return true;
        }
        if (method === 'POST') {
          const { jsonBody } = await getRequestBody(req);
          const count = (jsonBody && jsonBody.rollCount) || 1;
          const len = (jsonBody && jsonBody.lengthPerRoll) || 90;
          const result = await productService.addRolls(prodId, businessId, count, len);
          sendJson(res, 200, { success: true, ...result });
          return true;
        }
      }

      if (rest.includes('/roll-deductions')) {
        const prodId = decodeURIComponent(rest.replace('/roll-deductions', '').trim());
        if (method === 'GET') {
          const deductions = await productService.getRollDeductions(prodId);
          sendJson(res, 200, { success: true, deductions });
          return true;
        }
      }

      const prodId = decodeURIComponent(rest);
      if (method === 'GET') {
        const product = await productService.getProductById(prodId);
        if (!product) {
          sendJson(res, 404, { success: false, error: 'Product not found' });
          return true;
        }
        sendJson(res, 200, { success: true, product });
        return true;
      }
      if (method === 'PUT') {
        const { jsonBody } = await getRequestBody(req);
        try {
          const updated = await productService.updateProduct(prodId, jsonBody);
          sendJson(res, 200, { success: true, product: updated });
          return true;
        } catch (err) {
          sendJson(res, 404, { success: false, error: err.message });
          return true;
        }
      }
      if (method === 'DELETE') {
        const ok = await productService.deleteProduct(prodId);
        sendJson(res, 200, { success: ok });
        return true;
      }
    }

    // Stock Adjustments & Movements
    if (method === 'POST' && pathname === '/api/inventory/adjust') {
      const { jsonBody } = await getRequestBody(req);
      if (!jsonBody || !jsonBody.productId || jsonBody.quantityChange === undefined) {
        sendJson(res, 400, { success: false, error: 'productId and quantityChange are required' });
        return true;
      }
      const adj = await productService.adjustStock(
        jsonBody.productId,
        jsonBody.quantityChange,
        jsonBody.type || 'ADJUSTMENT',
        jsonBody.referenceType || 'MANUAL',
        jsonBody.referenceId || null,
        jsonBody.notes || ''
      );
      sendJson(res, 200, { success: true, adjustment: adj });
      return true;
    }

    if (method === 'GET' && pathname === '/api/inventory/movements') {
      const productId = searchParams.get('productId');
      const movements = await productService.getStockMovements(productId);
      sendJson(res, 200, { success: true, movements });
      return true;
    }

    // ─────────────────────────────────────────────────────────────
    // 6B. WHATSAPP & CALLMEBOT DISPATCH
    // ─────────────────────────────────────────────────────────────
    if (pathname === '/api/whatsapp/send' && method === 'POST') {
      const { jsonBody } = await getRequestBody(req);
      if (!jsonBody || !jsonBody.phone || !jsonBody.message) {
        sendJson(res, 400, { success: false, error: 'phone and message are required' });
        return true;
      }
      const result = await whatsAppService.sendMessage(jsonBody);
      sendJson(res, result.success ? 200 : 400, result);
      return true;
    }

    if (pathname === '/api/whatsapp/stock-alert' && method === 'POST') {
      const { jsonBody } = await getRequestBody(req);
      if (!jsonBody || !jsonBody.product) {
        sendJson(res, 400, { success: false, error: 'product object is required' });
        return true;
      }
      const alertPayload = await resolveStockAlertContext(businessId, jsonBody);
      if (!alertPayload.ownerPhone) {
        sendJson(res, 200, { success: false, skipped: true, notConfigured: true, error: 'Owner WhatsApp number not configured in Company Settings.' });
        return true;
      }
      const result = await whatsAppService.sendStockAlert(alertPayload);
      sendJson(res, 200, result);
      return true;
    }

    // ─────────────────────────────────────────────────────────────
    // 7. INVOICES
    // ─────────────────────────────────────────────────────────────
    if (method === 'GET' && pathname === '/api/invoices/next-number') {
      const nextNumber = await invoiceService.peekNextInvoiceNumber(businessId);
      sendJson(res, 200, { success: true, nextNumber });
      return true;
    }

    if (pathname === '/api/invoices') {
      if (method === 'GET') {
        const invoices = await invoiceService.getAllInvoices(businessId);
        sendJson(res, 200, { success: true, invoices });
        return true;
      }
      if (method === 'POST') {
        const { jsonBody } = await getRequestBody(req);
        if (!jsonBody) {
          sendJson(res, 400, { success: false, error: 'Request body is required' });
          return true;
        }
        const created = await invoiceService.createInvoice(jsonBody, businessId);
        sendJson(res, 201, { success: true, invoice: created });
        return true;
      }
    }

    // POST /api/invoices/:id/payments
    if (method === 'POST' && pathname.match(/^\/api\/invoices\/[^\/]+\/payments$/)) {
      const invId = decodeURIComponent(pathname.split('/')[3]);
      const { jsonBody } = await getRequestBody(req);
      if (!jsonBody || !jsonBody.amount) {
        sendJson(res, 400, { success: false, error: 'Payment amount is required' });
        return true;
      }
      try {
        const pmtResult = await invoiceService.recordInvoicePayment(invId, jsonBody);
        sendJson(res, 200, { success: true, ...pmtResult });
        return true;
      } catch (err) {
        sendJson(res, 400, { success: false, error: err.message || 'Unable to record payment.' });
        return true;
      }
    }

    if (pathname.startsWith('/api/invoices/')) {
      const invId = decodeURIComponent(pathname.replace('/api/invoices/', ''));
      if (method === 'GET') {
        const invoice = await invoiceService.getInvoiceById(invId);
        if (!invoice) {
          sendJson(res, 404, { success: false, error: 'Invoice not found' });
          return true;
        }
        sendJson(res, 200, { success: true, invoice });
        return true;
      }
      if (method === 'PUT') {
        const { jsonBody } = await getRequestBody(req);
        const updated = await invoiceService.updateInvoice(invId, jsonBody);
        sendJson(res, 200, { success: true, invoice: updated });
        return true;
      }
      if (method === 'DELETE') {
        const ok = await invoiceService.deleteInvoice(invId);
        sendJson(res, 200, { success: ok });
        return true;
      }
    }

    // ─────────────────────────────────────────────────────────────
    // 8. QUOTATIONS / ESTIMATES (Supports both /api/quotations and /api/estimates)
    // ─────────────────────────────────────────────────────────────
    if (pathname === '/api/quotations' || pathname === '/api/estimates') {
      if (method === 'GET') {
        const quotations = await quotationService.getAllQuotations(businessId);
        sendJson(res, 200, { success: true, quotations, estimates: quotations });
        return true;
      }
      if (method === 'POST') {
        const { jsonBody } = await getRequestBody(req);
        if (!jsonBody) {
          sendJson(res, 400, { success: false, error: 'Request body is required' });
          return true;
        }
        try {
          const created = await quotationService.createQuotation(jsonBody, businessId);
          sendJson(res, 201, { success: true, quotation: created, estimate: created });
          return true;
        } catch (err) {
          sendJson(res, 400, { success: false, error: err.message });
          return true;
        }
      }
    }

    // POST /api/quotations/:id/convert or /api/estimates/:id/convert
    if (method === 'POST' && pathname.match(/^\/api\/(quotations|estimates)\/[^\/]+\/convert$/)) {
      try {
        const quoteId = decodeURIComponent(pathname.split('/')[3]);
        let options = {};
        try {
          const reqBody = await getRequestBody(req);
          if (reqBody && reqBody.jsonBody) options = reqBody.jsonBody;
        } catch (_) {}
        const convResult = await quotationService.convertToInvoice(quoteId, businessId, options);
        if (!convResult.success) {
          sendJson(res, 400, {
            success: false,
            error: convResult.error || convResult.message || 'Unable to convert quotation.',
            message: convResult.error || convResult.message || 'Unable to convert quotation.'
          });
          return true;
        }
        sendJson(res, 200, convResult);
        return true;
      } catch (err) {
        console.error('[Quotation Conversion Error]:', err);
        sendJson(res, 400, {
          success: false,
          error: err.message,
          message: err.message || 'Unable to convert quotation to invoice.'
        });
        return true;
      }
    }

    // PUT /api/quotations/:id/status or /api/estimates/:id/status
    if (method === 'PUT' && pathname.match(/^\/api\/(quotations|estimates)\/[^\/]+\/status$/)) {
      const quoteId = decodeURIComponent(pathname.split('/')[3]);
      const { jsonBody } = await getRequestBody(req);
      if (!jsonBody || !jsonBody.status) {
        sendJson(res, 400, { success: false, error: 'status is required' });
        return true;
      }
      const updated = await quotationService.updateStatus(quoteId, jsonBody.status);
      sendJson(res, 200, { success: true, quotation: updated, estimate: updated });
      return true;
    }

    if (pathname.startsWith('/api/quotations/') || pathname.startsWith('/api/estimates/')) {
      const quoteId = decodeURIComponent(pathname.replace(/^\/api\/(quotations|estimates)\//, ''));
      if (method === 'GET') {
        const quotation = await quotationService.getQuotationById(quoteId);
        if (!quotation) {
          sendJson(res, 404, { success: false, error: 'Quotation not found' });
          return true;
        }
        sendJson(res, 200, { success: true, quotation, estimate: quotation });
        return true;
      }
      if (method === 'PUT') {
        const { jsonBody } = await getRequestBody(req);
        const updated = await quotationService.updateQuotation(quoteId, jsonBody);
        sendJson(res, 200, { success: true, quotation: updated, estimate: updated });
        return true;
      }
      if (method === 'DELETE') {
        const ok = await quotationService.deleteQuotation(quoteId);
        sendJson(res, 200, { success: ok });
        return true;
      }
    }

    // ─────────────────────────────────────────────────────────────
    // 9. VENDOR BILLS
    // ─────────────────────────────────────────────────────────────
    if (pathname === '/api/vendor-bills') {
      if (method === 'GET') {
        const bills = await vendorBillService.getAllVendorBills(businessId);
        sendJson(res, 200, { success: true, vendorBills: bills });
        return true;
      }
      if (method === 'POST') {
        const { jsonBody } = await getRequestBody(req);
        if (!jsonBody) {
          sendJson(res, 400, { success: false, error: 'Request body is required' });
          return true;
        }
        const created = await vendorBillService.createVendorBill(jsonBody, businessId);
        sendJson(res, 201, { success: true, vendorBill: created });
        return true;
      }
    }

    // POST /api/vendor-bills/:id/payments
    if (method === 'POST' && pathname.match(/^\/api\/vendor-bills\/[^\/]+\/payments$/)) {
      const billId = decodeURIComponent(pathname.split('/')[3]);
      const { jsonBody } = await getRequestBody(req);
      if (!jsonBody || !jsonBody.amount) {
        sendJson(res, 400, { success: false, error: 'Payment amount is required' });
        return true;
      }
      const pmtResult = await vendorBillService.recordVendorBillPayment(billId, jsonBody);
      sendJson(res, 200, { success: true, ...pmtResult });
      return true;
    }

    // POST /api/vendor-bills/ai-scan
    if (pathname === '/api/vendor-bills/ai-scan' && method === 'POST') {
      const { jsonBody } = await getRequestBody(req);
      const extractedData = await vendorBillService.extractBillWithAI(jsonBody || {}, businessId);
      if (!extractedData) {
        sendJson(res, 200, { success: false, error: 'NO_AI_EXTRACTION', message: 'No server-side AI Vision key configured' });
        return true;
      }
      sendJson(res, 200, { success: true, extractedData });
      return true;
    }

    // POST /api/vendor-bills/scan-session (Creates desktop-mobile pairing token)
    if (pathname === '/api/vendor-bills/scan-session' && method === 'POST') {
      const sessionId = 'vbs_' + Math.random().toString(36).substring(2, 11) + '_' + Date.now();
      scanSessions.set(sessionId, {
        id: sessionId,
        businessId,
        status: 'waiting',
        createdAt: Date.now(),
        billData: null,
        storageUrl: null
      });
      sendJson(res, 201, { success: true, sessionId });
      return true;
    }

    // POST /api/vendor-bills/scan-session/:token/complete
    if (pathname.startsWith('/api/vendor-bills/scan-session/') && pathname.endsWith('/complete') && method === 'POST') {
      const parts = pathname.split('/');
      const sessionId = decodeURIComponent(parts[4]);
      const session = scanSessions.get(sessionId);
      if (!session) {
        sendJson(res, 404, { success: false, error: 'Scan session not found or expired' });
        return true;
      }
      const { jsonBody } = await getRequestBody(req);
      session.status = 'ready';
      session.billData = jsonBody?.billData || null;
      session.storageUrl = jsonBody?.storageUrl || null;
      session.updatedAt = Date.now();
      scanSessions.set(sessionId, session);
      sendJson(res, 200, { success: true });
      return true;
    }

    // GET /api/vendor-bills/scan-session/:token
    if (pathname.startsWith('/api/vendor-bills/scan-session/') && method === 'GET') {
      const sessionId = decodeURIComponent(pathname.replace('/api/vendor-bills/scan-session/', ''));
      const session = scanSessions.get(sessionId);
      if (!session) {
        sendJson(res, 404, { success: false, error: 'Scan session not found or expired' });
        return true;
      }
      sendJson(res, 200, {
        success: true,
        status: session.status,
        billData: session.billData,
        storageUrl: session.storageUrl
      });
      return true;
    }

    if (pathname.startsWith('/api/vendor-bills/')) {
      const billId = decodeURIComponent(pathname.replace('/api/vendor-bills/', ''));
      if (method === 'GET') {
        const bill = await vendorBillService.getVendorBillById(billId);
        if (!bill) {
          sendJson(res, 404, { success: false, error: 'Vendor bill not found' });
          return true;
        }
        sendJson(res, 200, { success: true, vendorBill: bill });
        return true;
      }
      if (method === 'PUT') {
        const { jsonBody } = await getRequestBody(req);
        if (!jsonBody) {
          sendJson(res, 400, { success: false, error: 'Request body is required' });
          return true;
        }
        const updated = await vendorBillService.updateVendorBill(billId, jsonBody, businessId);
        sendJson(res, 200, { success: true, vendorBill: updated });
        return true;
      }
      if (method === 'DELETE') {
        const ok = await vendorBillService.deleteVendorBill(billId);
        sendJson(res, 200, { success: ok });
        return true;
      }
    }

    // ─────────────────────────────────────────────────────────────
    // 10. EXPENSES
    // ─────────────────────────────────────────────────────────────
    if (pathname === '/api/expenses') {
      if (method === 'GET') {
        const expenses = await expenseService.getAllExpenses(businessId);
        sendJson(res, 200, { success: true, expenses });
        return true;
      }
      if (method === 'POST') {
        const { jsonBody } = await getRequestBody(req);
        if (!jsonBody || jsonBody.amount === undefined) {
          sendJson(res, 400, { success: false, error: 'Expense amount is required' });
          return true;
        }
        const created = await expenseService.createExpense(jsonBody, businessId);
        sendJson(res, 201, { success: true, expense: created });
        return true;
      }
    }

    if (pathname.startsWith('/api/expenses/')) {
      const expId = decodeURIComponent(pathname.replace('/api/expenses/', ''));
      if (method === 'GET') {
        const exp = await expenseService.getExpenseById(expId);
        if (!exp) {
          sendJson(res, 404, { success: false, error: 'Expense not found' });
          return true;
        }
        sendJson(res, 200, { success: true, expense: exp });
        return true;
      }
      if (method === 'PUT') {
        const { jsonBody } = await getRequestBody(req);
        const updated = await expenseService.updateExpense(expId, jsonBody);
        sendJson(res, 200, { success: true, expense: updated });
        return true;
      }
      if (method === 'DELETE') {
        const ok = await expenseService.deleteExpense(expId);
        sendJson(res, 200, { success: ok });
        return true;
      }
    }

    // ─────────────────────────────────────────────────────────────
    // 11. PAYMENTS LEDGER
    // ─────────────────────────────────────────────────────────────
    if (pathname === '/api/payments') {
      if (method === 'GET') {
        const payments = await paymentLedgerService.getAllPayments(businessId);
        sendJson(res, 200, { success: true, payments });
        return true;
      }
      if (method === 'POST') {
        const { jsonBody } = await getRequestBody(req);
        const created = await paymentLedgerService.recordPayment(jsonBody, businessId);
        sendJson(res, 201, { success: true, payment: created });
        return true;
      }
    }

    const isGatewayPath = ['create-order', 'test-signature', 'create-link', 'verify', 'status', 'transactions', 'overview'].some(p => pathname.startsWith('/api/payments/' + p));
    if (!isGatewayPath && pathname.startsWith('/api/payments/')) {
      const pmtId = decodeURIComponent(pathname.replace('/api/payments/', ''));
      if (method === 'GET') {
        const pmt = await paymentLedgerService.getPaymentById(pmtId);
        if (!pmt) {
          sendJson(res, 404, { success: false, error: 'Payment not found' }, req);
          return true;
        }
        sendJson(res, 200, { success: true, payment: pmt }, req);
        return true;
      }
      if (method === 'DELETE') {
        const ok = await paymentLedgerService.deletePayment(pmtId);
        sendJson(res, 200, { success: ok }, req);
        return true;
      }
    }

    // ─────────────────────────────────────────────────────────────
    // 12. GATEWAY PAYMENTS & WEBHOOKS
    // ─────────────────────────────────────────────────────────────

    if (method === 'POST' && pathname === '/api/payments/create-order') {
      const { jsonBody } = await getRequestBody(req);
      if (!jsonBody || (!jsonBody.invoiceId && !jsonBody.invoiceNumber) || !jsonBody.amount) {
        sendJson(res, 400, { success: false, error: 'Missing required parameters: invoiceId/invoiceNumber, amount' }, req);
        return true;
      }
      const result = await paymentService.createOrder({ ...jsonBody, businessId });
      sendJson(res, 200, { success: true, ...result }, req);
      return true;
    }

    if (method === 'POST' && pathname === '/api/payments/test-signature') {
      const { jsonBody } = await getRequestBody(req);
      if (!jsonBody || !jsonBody.orderId) {
        sendJson(res, 400, { success: false, error: 'Missing required parameter: orderId' }, req);
        return true;
      }
      const testSig = await paymentService.generateTestPaymentSignature(jsonBody.orderId, jsonBody.gateway || 'razorpay', businessId);
      sendJson(res, 200, { success: true, ...testSig }, req);
      return true;
    }

    if (method === 'POST' && pathname === '/api/payments/create-link') {
      const { jsonBody } = await getRequestBody(req);
      if (!jsonBody || !jsonBody.invoiceNumber || !jsonBody.amount) {
        sendJson(res, 400, { success: false, error: 'Missing required parameters: invoiceNumber, amount' }, req);
        return true;
      }
      const result = await paymentService.createPaymentLink(jsonBody);
      sendJson(res, 200, { success: true, ...result }, req);
      return true;
    }

    if (method === 'POST' && pathname === '/api/payments/verify') {
      const { jsonBody } = await getRequestBody(req);
      if (!jsonBody) {
        sendJson(res, 400, { success: false, error: 'Missing request body' }, req);
        return true;
      }
      const result = await paymentService.verifyPayment({ ...jsonBody, businessId });
      sendJson(res, result.success ? 200 : 400, result, req);
      return true;
    }

    if (method === 'GET' && pathname.startsWith('/api/payments/status/')) {
      const ref = decodeURIComponent(pathname.replace('/api/payments/status/', ''));
      const status = await paymentService.getTransactionStatus(ref);
      sendJson(res, 200, status);
      return true;
    }

    if (method === 'GET' && pathname === '/api/payments/transactions') {
      const txns = await paymentService.getAllTransactions(businessId);
      sendJson(res, 200, { success: true, transactions: txns });
      return true;
    }

    if (method === 'GET' && pathname === '/api/payments/overview') {
      const overview = await paymentService.getPaymentOverview(businessId);
      sendJson(res, 200, overview);
      return true;
    }

    // ─────────────────────────────────────────────────────────────
    // 12.1 GATEWAY CONFIGURATION APIS
    // ─────────────────────────────────────────────────────────────
    if (method === 'GET' && pathname === '/api/gateways') {
      try {
        const gateways = await paymentService.getGatewayConfigs(businessId);
        sendJson(res, 200, { success: true, gateways });
      } catch (err) {
        sendJson(res, 500, { success: false, error: err.message, message: 'Failed to load gateway configurations' });
      }
      return true;
    }

    if (method === 'PUT' && pathname.startsWith('/api/gateways/') && pathname.endsWith('/config')) {
      const parts = pathname.split('/');
      const gwId = parts[3];
      const { jsonBody } = await getRequestBody(req);
      try {
        const updated = await paymentService.updateGatewayConfig(gwId, jsonBody, businessId);
        sendJson(res, 200, { success: true, gateway: updated, message: `${updated.name} configuration updated successfully.` });
      } catch (err) {
        sendJson(res, 400, { success: false, error: err.message, message: err.message });
      }
      return true;
    }

    if (method === 'POST' && pathname.startsWith('/api/gateways/') && pathname.endsWith('/test')) {
      const parts = pathname.split('/');
      const gwId = parts[3];
      const { jsonBody } = await getRequestBody(req);
      try {
        const result = await paymentService.testGatewayConnection(gwId, jsonBody, businessId);
        sendJson(res, result.success ? 200 : 400, result);
      } catch (err) {
        sendJson(res, 400, { success: false, error: err.message, message: err.message });
      }
      return true;
    }

    if (method === 'POST' && pathname.startsWith('/api/gateways/') && pathname.endsWith('/toggle')) {
      const parts = pathname.split('/');
      const gwId = parts[3];
      const { jsonBody } = await getRequestBody(req);
      try {
        const gateways = await paymentService.toggleGateway(gwId, jsonBody?.enabled, businessId);
        sendJson(res, 200, { success: true, gateways, message: `Gateway status updated successfully.` });
      } catch (err) {
        sendJson(res, 400, { success: false, error: err.message, message: err.message });
      }
      return true;
    }

    if (method === 'POST' && pathname.startsWith('/api/gateways/') && pathname.endsWith('/set-default')) {
      const parts = pathname.split('/');
      const gwId = parts[3];
      try {
        const gateways = await paymentService.setDefaultGateway(gwId, businessId);
        sendJson(res, 200, { success: true, gateways, message: `${gwId === 'cashfree' ? 'Cashfree' : 'Razorpay'} set as default gateway.` });
      } catch (err) {
        sendJson(res, 400, { success: false, error: err.message, message: err.message });
      }
      return true;
    }

    // Webhooks: Razorpay
    if (method === 'POST' && pathname === '/api/webhooks/razorpay') {
      const { rawBuffer, jsonBody } = await getRequestBody(req);
      const signature = req.headers['x-razorpay-signature'];
      const result = await paymentService.handleWebhook('razorpay', {
        rawBody: rawBuffer,
        signature,
        headers: req.headers,
        body: jsonBody
      });
      sendJson(res, result.statusCode || (result.success ? 200 : 400), result);
      return true;
    }

    // Webhooks: Cashfree
    if (method === 'POST' && pathname === '/api/webhooks/cashfree') {
      const { rawBuffer, jsonBody } = await getRequestBody(req);
      const signature = req.headers['x-webhook-signature'];
      const result = await paymentService.handleWebhook('cashfree', {
        rawBody: rawBuffer,
        signature,
        headers: req.headers,
        body: jsonBody
      });
      sendJson(res, result.statusCode || (result.success ? 200 : 400), result);
      return true;
    }

    // ─────────────────────────────────────────────────────────────
    // 13. COMMUNICATIONS
    // ─────────────────────────────────────────────────────────────
    if (method === 'POST' && pathname === '/api/communication/whatsapp/send') {
      const { jsonBody } = await getRequestBody(req);
      if (!jsonBody || !jsonBody.phone || (!jsonBody.message && !jsonBody.templateName && jsonBody.type !== 'Low Stock Alert')) {
        sendJson(res, 400, { success: false, error: 'Missing required parameters: phone, message or templateName' });
        return true;
      }
      let result;
      if (jsonBody.templateName) {
        result = await whatsAppService.sendTemplateMessage(jsonBody);
      } else if (jsonBody.type === 'Low Stock Alert' && jsonBody.product) {
        result = await whatsAppService.sendStockAlert({
          ...jsonBody,
          ownerPhone: jsonBody.phone
        });
      } else {
        result = await whatsAppService.sendMessage(jsonBody);
      }
      sendJson(res, result.success ? 200 : 400, result);
      return true;
    }

    if (method === 'POST' && pathname === '/api/communication/whatsapp/stock-alert') {
      const { jsonBody } = await getRequestBody(req);
      if (!jsonBody || !jsonBody.product) {
        sendJson(res, 400, { success: false, error: 'Missing required parameter: product' });
        return true;
      }
      const alertPayload = await resolveStockAlertContext(businessId, jsonBody);
      if (!alertPayload.ownerPhone) {
        sendJson(res, 200, { success: false, skipped: true, notConfigured: true, error: 'Owner WhatsApp number not configured in Company Settings.' });
        return true;
      }
      const result = await whatsAppService.sendStockAlert(alertPayload);
      sendJson(res, result.success ? 200 : 400, result);
      return true;
    }

    if (method === 'POST' && pathname === '/api/communication/email/send') {
      const { jsonBody } = await getRequestBody(req);
      if (!jsonBody || !jsonBody.to || !jsonBody.subject) {
        sendJson(res, 400, { success: false, error: 'Missing required parameters: to, subject' });
        return true;
      }
      const result = await emailService.sendEmail(jsonBody);
      sendJson(res, result.success ? 200 : 400, result);
      return true;
    }

    if (method === 'GET' && pathname.startsWith('/api/communication/history/')) {
      const ref = decodeURIComponent(pathname.replace('/api/communication/history/', ''));
      const logs = await communicationService.getCommunications(ref);
      sendJson(res, 200, { success: true, communications: logs });
      return true;
    }

    // ─────────────────────────────────────────────────────────────
    // DIRECT BINARY PDF DOWNLOADS (ISO 32000-1)
    // ─────────────────────────────────────────────────────────────
    if (method === 'POST' && pathname === '/api/documents/pdf') {
      const { jsonBody } = await getRequestBody(req);
      const { type, data: docData, business: bizPayload } = jsonBody || {};
      const biz = bizPayload || await businessService.getBusiness(businessId);
      let pdfBuf;
      let filename = 'document.pdf';
      const normType = String(type || '').toLowerCase();
      if (normType === 'quotation' || normType === 'estimate') {
        pdfBuf = pdfDocumentService.generateQuotationPdf(docData || {}, biz);
        filename = `Quotation-${(docData?.estimateNumber || 'EST').replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
      } else if (normType === 'payment' || normType === 'receipt') {
        pdfBuf = pdfDocumentService.generateReceiptPdf(docData || {}, biz);
        filename = `Receipt-${(docData?.paymentNumber || 'PAY').replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
      } else if (normType === 'vendor_bill' || normType === 'bill' || normType === 'vendor-bill') {
        pdfBuf = pdfDocumentService.generateBillPdf(docData || {}, biz);
        filename = `VendorBill-${(docData?.billNumber || 'BILL').replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
      } else {
        pdfBuf = pdfDocumentService.generateInvoicePdf(docData || {}, biz);
        filename = `Invoice-${(docData?.invoiceNumber || 'INV').replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
      }
      res.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Length': pdfBuf.length,
        'Cache-Control': 'no-cache'
      });
      res.end(pdfBuf);
      return true;
    }

    if (method === 'GET' && pathname.startsWith('/api/documents/pdf/quotation/')) {
      const quoteId = decodeURIComponent(pathname.replace('/api/documents/pdf/quotation/', '').trim());
      const quotation = await quotationService.findQuotation(quoteId);
      if (!quotation) {
        sendJson(res, 404, { success: false, error: 'Quotation not found' });
        return true;
      }
      const biz = await businessService.getBusiness(quotation.businessId || businessId);
      const pdfBuf = pdfDocumentService.generateQuotationPdf(quotation, biz);
      const safeNum = (quotation.estimateNumber || 'EST').replace(/[^a-zA-Z0-9_-]/g, '_');
      res.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="Quotation-${safeNum}.pdf"`,
        'Content-Length': pdfBuf.length,
        'Cache-Control': 'no-cache'
      });
      res.end(pdfBuf);
      return true;
    }

    if (method === 'GET' && pathname.startsWith('/api/documents/pdf/invoice/')) {
      const invId = decodeURIComponent(pathname.replace('/api/documents/pdf/invoice/', '').trim());
      let invoice = await invoiceService.getInvoiceById(invId);
      if (!invoice) {
        const byNum = await db.query('SELECT id FROM invoices WHERE invoice_number = $1', [invId]);
        if (byNum.rows.length > 0) {
          invoice = await invoiceService.getInvoiceById(byNum.rows[0].id);
        }
      }
      if (!invoice) {
        sendJson(res, 404, { success: false, error: 'Invoice not found' });
        return true;
      }
      const biz = await businessService.getBusiness(invoice.businessId || businessId);
      const pdfBuf = pdfDocumentService.generateInvoicePdf(invoice, biz);
      const safeNum = (invoice.invoiceNumber || 'INV').replace(/[^a-zA-Z0-9_-]/g, '_');
      res.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="Invoice-${safeNum}.pdf"`,
        'Content-Length': pdfBuf.length,
        'Cache-Control': 'no-cache'
      });
      res.end(pdfBuf);
      return true;
    }

    if (method === 'GET' && pathname.startsWith('/api/documents/pdf/payment/')) {
      const payId = decodeURIComponent(pathname.replace('/api/documents/pdf/payment/', '').trim());
      let payment = await paymentLedgerService.getPaymentById(payId);
      if (!payment) {
        const byNum = await db.query('SELECT id FROM payments WHERE payment_number = $1', [payId]);
        if (byNum.rows.length > 0) {
          payment = await paymentLedgerService.getPaymentById(byNum.rows[0].id);
        }
      }
      if (!payment) {
        sendJson(res, 404, { success: false, error: 'Payment record not found' });
        return true;
      }
      const biz = await businessService.getBusiness(payment.businessId || businessId);
      const pdfBuf = pdfDocumentService.generateReceiptPdf(payment, biz);
      const safeNum = (payment.paymentNumber || 'REC').replace(/[^a-zA-Z0-9_-]/g, '_');
      res.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="Receipt-${safeNum}.pdf"`,
        'Content-Length': pdfBuf.length,
        'Cache-Control': 'no-cache'
      });
      res.end(pdfBuf);
      return true;
    }

    if (method === 'GET' && (pathname.startsWith('/api/documents/pdf/vendor-bill/') || pathname.startsWith('/api/documents/pdf/vendor_bill/') || pathname.startsWith('/api/documents/pdf/bill/'))) {
      const billId = decodeURIComponent(pathname.replace('/api/documents/pdf/vendor-bill/', '').replace('/api/documents/pdf/vendor_bill/', '').replace('/api/documents/pdf/bill/', '').trim());
      let bill = await vendorBillService.getVendorBillById(billId);
      if (!bill) {
        const byNum = await db.query('SELECT id FROM vendor_bills WHERE bill_number = $1', [billId]);
        if (byNum.rows.length > 0) {
          bill = await vendorBillService.getVendorBillById(byNum.rows[0].id);
        }
      }
      if (!bill) {
        sendJson(res, 404, { success: false, error: 'Vendor bill not found' });
        return true;
      }
      const biz = await businessService.getBusiness(bill.businessId || businessId);
      const pdfBuf = pdfDocumentService.generateBillPdf(bill, biz);
      const safeNum = (bill.billNumber || 'BILL').replace(/[^a-zA-Z0-9_-]/g, '_');
      res.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="VendorBill-${safeNum}.pdf"`,
        'Content-Length': pdfBuf.length,
        'Cache-Control': 'no-cache'
      });
      res.end(pdfBuf);
      return true;
    }

    // ─────────────────────────────────────────────────────────────
    // 14. DASHBOARD & ANALYTICS
    // ─────────────────────────────────────────────────────────────
    if (method === 'GET' && pathname === '/api/dashboard/metrics') {
      const metrics = await dashboardService.getMetrics(businessId);
      sendJson(res, 200, { success: true, metrics });
      return true;
    }

    if (method === 'GET' && pathname === '/api/dashboard/charts') {
      const timeframe = searchParams.get('timeframe') || '30D';
      const chartData = await dashboardService.getChartData(timeframe, businessId);
      sendJson(res, 200, { success: true, chartData });
      return true;
    }

    // ─────────────────────────────────────────────────────────────
    // 15. AUDIT LOGS
    // ─────────────────────────────────────────────────────────────
    if (method === 'GET' && pathname === '/api/audit-logs') {
      const limit = parseInt(searchParams.get('limit') || '100', 10);
      const logs = await auditService.getAuditLogs(businessId, limit);
      sendJson(res, 200, { success: true, auditLogs: logs });
      return true;
    }

    // ─────────────────────────────────────────────────────────────
    // 16. GLOBAL SEARCH (PostgreSQL Multi-Entity Search)
    // ─────────────────────────────────────────────────────────────
    if (method === 'GET' && pathname === '/api/search') {
      const q = (searchParams.get('q') || '').trim();
      if (!q) {
        sendJson(res, 200, { success: true, results: [] });
        return true;
      }
      const pattern = `%${q}%`;
      const results = [];

      // Invoices
      const invRes = await db.query(
        `SELECT id, invoice_number, client_name, total_amount, status
         FROM invoices
         WHERE business_id = $1 AND (invoice_number ILIKE $2 OR client_name ILIKE $2)
         ORDER BY created_at DESC LIMIT 5`,
        [businessId, pattern]
      );
      invRes.rows.forEach(r => {
        results.push({
          id: r.id,
          type: 'Invoice',
          title: `Invoice ${r.invoice_number}`,
          subtitle: `${r.client_name || 'Customer'} • ₹${Number(r.total_amount || 0)} (${r.status})`
        });
      });

      // Clients
      const cliRes = await db.query(
        `SELECT id, name, company_name, email, phone
         FROM clients
         WHERE business_id = $1 AND (name ILIKE $2 OR email ILIKE $2 OR phone ILIKE $2 OR company_name ILIKE $2)
         ORDER BY name ASC LIMIT 5`,
        [businessId, pattern]
      );
      cliRes.rows.forEach(r => {
        results.push({
          id: r.id,
          type: 'Customer',
          title: r.name,
          subtitle: `${r.email || r.phone || 'Customer'}`
        });
      });

      // Vendors
      const venRes = await db.query(
        `SELECT id, name, email, phone
         FROM vendors
         WHERE business_id = $1 AND (name ILIKE $2 OR email ILIKE $2 OR phone ILIKE $2)
         ORDER BY name ASC LIMIT 5`,
        [businessId, pattern]
      );
      venRes.rows.forEach(r => {
        results.push({
          id: r.id,
          type: 'Vendor',
          title: r.name,
          subtitle: `${r.email || r.phone || 'Vendor'}`
        });
      });

      // Quotations
      const quoRes = await db.query(
        `SELECT id, estimate_number, client_name, total_amount, status
         FROM quotations
         WHERE business_id = $1 AND (estimate_number ILIKE $2 OR client_name ILIKE $2)
         ORDER BY created_at DESC LIMIT 5`,
        [businessId, pattern]
      );
      quoRes.rows.forEach(r => {
        results.push({
          id: r.id,
          type: 'Quotation',
          title: `Quotation ${r.estimate_number}`,
          subtitle: `${r.client_name || 'Customer'} • ₹${Number(r.total_amount || 0)} (${r.status})`
        });
      });

      // Products
      const prodRes = await db.query(
        `SELECT id, name, sku, selling_price, type
         FROM products
         WHERE business_id = $1 AND (name ILIKE $2 OR sku ILIKE $2 OR category ILIKE $2)
         ORDER BY name ASC LIMIT 5`,
        [businessId, pattern]
      );
      prodRes.rows.forEach(r => {
        results.push({
          id: r.id,
          type: 'Product',
          title: r.name,
          subtitle: `${r.sku || 'SKU'} • ₹${Number(r.selling_price || 0)} (${r.type})`
        });
      });

      // Expenses
      const expRes = await db.query(
        `SELECT id, expense_number, vendor_name, category, amount
         FROM expenses
         WHERE business_id = $1 AND (expense_number ILIKE $2 OR vendor_name ILIKE $2 OR category ILIKE $2 OR description ILIKE $2)
         ORDER BY date DESC LIMIT 5`,
        [businessId, pattern]
      );
      expRes.rows.forEach(r => {
        results.push({
          id: r.id,
          type: 'Expense',
          title: `Expense ${r.expense_number || r.id}`,
          subtitle: `${r.category || 'General'} • ₹${Number(r.amount || 0)} (${r.vendor_name || 'Vendor'})`
        });
      });

      sendJson(res, 200, { success: true, query: q, results });
      return true;
    }

    // ─────────────────────────────────────────────────────────────
    // 17. AUTHENTICATION
    // ─────────────────────────────────────────────────────────────

    // POST /api/auth/login
    if (method === 'POST' && pathname === '/api/auth/login') {
      const { jsonBody } = await getRequestBody(req);
      const { email, password } = jsonBody || {};
      if (!email || !password) {
        sendJson(res, 400, { success: false, error: 'Email and password are required' });
        return true;
      }
      const proto = req.headers['x-forwarded-proto'] || 'https';
      const host = req.headers['x-forwarded-host'] || req.headers.host || '';
      const reqOrigin = req.headers.origin || (host ? `${proto}://${host}` : '') || 'https://royal-spares.vercel.app';
      const result = await authService.login(email, password, reqOrigin);
      if (!result.success) {
        sendJson(res, 401, result);
        return true;
      }
      sendJson(res, 200, result);
      return true;
    }

    // POST /api/auth/register
    if (method === 'POST' && pathname === '/api/auth/register') {
      const { jsonBody } = await getRequestBody(req);
      const proto = req.headers['x-forwarded-proto'] || 'https';
      const host = req.headers['x-forwarded-host'] || req.headers.host || '';
      const reqOrigin = req.headers.origin || (host ? `${proto}://${host}` : '');
      const result = await authService.register(jsonBody || {}, reqOrigin);
      if (!result.success) {
        sendJson(res, 400, result);
        return true;
      }
      sendJson(res, 201, result);
      return true;
    }

    // GET /api/auth/me - verify current token
    if (method === 'GET' && pathname === '/api/auth/me') {
      const token = authService.extractToken(req);
      const result = await authService.me(token);
      if (!result.success) {
        sendJson(res, 401, result);
        return true;
      }
      sendJson(res, 200, result);
      return true;
    }

    // POST /api/auth/forgot-password - Step 1: User requests reset, notifications sent with Accept/Decline buttons
    if (method === 'POST' && pathname === '/api/auth/forgot-password') {
      const { jsonBody } = await getRequestBody(req);
      const { email } = jsonBody || {};
      if (!email) {
        sendJson(res, 400, { success: false, error: 'Email is required' });
        return true;
      }
      const origin = req.headers.origin || (req.headers.referer ? new URL(req.headers.referer).origin : '') || 'https://royal-spares.vercel.app';
      const result = await authService.forgotPassword(email, origin);
      sendJson(res, 200, result);
      return true;
    }

    // GET /api/auth/password-reset/decision-page - Step 2: Administrator clicks Accept/Decline in email to view confirmation screen
    if (method === 'GET' && pathname === '/api/auth/password-reset/decision-page') {
      const action = searchParams.get('action') || 'approve';
      const token = searchParams.get('token') || '';
      const email = searchParams.get('email') || '';

      const html = await authService.renderPasswordResetDecisionScreen({ action, token, email });
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        'X-Content-Type-Options': 'nosniff'
      });
      res.end(html);
      return true;
    }

    // POST /api/auth/password-reset/decide - Step 3: Administrator confirms Accept/Decline action
    if (method === 'POST' && pathname === '/api/auth/password-reset/decide') {
      const { rawString, jsonBody } = await getRequestBody(req);
      let token = jsonBody && jsonBody.token;
      let action = jsonBody && jsonBody.action;
      let email = jsonBody && jsonBody.email;

      if (!token && rawString) {
        const parsed = new URLSearchParams(rawString);
        token = parsed.get('token');
        action = parsed.get('action');
        email = parsed.get('email');
      }

      const proto = req.headers['x-forwarded-proto'] || 'https';
      const host = req.headers['x-forwarded-host'] || req.headers.host || '';
      const reqOrigin = req.headers.origin || (host ? `${proto}://${host}` : '') || 'https://royal-spares.vercel.app';

      try {
        const result = await authService.processPasswordResetDecision({ token, action, email, origin: reqOrigin });
        const acceptsJson = req.headers.accept && req.headers.accept.includes('application/json');

        if (acceptsJson) {
          sendJson(res, 200, result, req);
        } else {
          const isApprove = result.action === 'approve';
          const successHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Decision Finalized - StashBook</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #0B0F19; color: #FFFFFF; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; }
    .card { background: #1E293B; border: 1px solid ${isApprove ? '#10B981' : '#EF4444'}; border-radius: 16px; max-width: 500px; width: 100%; padding: 36px; text-align: center; box-shadow: 0 20px 40px rgba(0,0,0,0.5); }
    .icon { font-size: 48px; margin-bottom: 16px; }
    h1 { font-size: 24px; color: ${isApprove ? '#10B981' : '#EF4444'}; margin: 0 0 12px; font-weight: 800; }
    p { color: #CBD5E1; font-size: 14.5px; line-height: 1.6; margin: 0 0 24px; }
    .badge { display: inline-block; padding: 6px 14px; border-radius: 20px; font-weight: 700; font-size: 12px; background: ${isApprove ? '#064E3B' : '#7F1D1D'}; color: ${isApprove ? '#6EE7B7' : '#FCA5A5'}; margin-bottom: 20px; }
    .meta { font-size: 12px; color: #64748B; border-top: 1px solid rgba(255,255,255,0.08); padding-top: 16px; }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">${isApprove ? '✅' : '🛑'}</div>
    <span class="badge">Decision Finalized</span>
    <h1>${isApprove ? 'Password Reset Approved' : 'Password Reset Declined'}</h1>
    <p>${result.message}</p>
    <div class="meta">Processed securely at ${new Date().toLocaleTimeString()} • Powered by The NexusLab</div>
  </div>
</body>
</html>`;
          res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store, no-cache, must-revalidate'
          });
          res.end(successHtml);
        }
        return true;
      } catch (err) {
        const acceptsJson = req.headers.accept && req.headers.accept.includes('application/json');
        if (acceptsJson) {
          sendJson(res, 400, { success: false, error: err.message }, req);
        } else {
          res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(authService._renderHtmlMessage('Decision Failed', err.message, false));
        }
        return true;
      }
    }

    // POST /api/auth/reset-password - Step 4: User submits new password with approved reset token
    if (method === 'POST' && pathname === '/api/auth/reset-password') {
      const { jsonBody } = await getRequestBody(req);
      const { email, token, newPassword } = jsonBody || {};
      if (!email || !token || !newPassword) {
        sendJson(res, 400, { success: false, error: 'Email, token, and new password are required' });
        return true;
      }
      const result = await authService.resetPasswordWithToken({ email, token, newPassword });
      if (!result.success) {
        sendJson(res, 400, result);
        return true;
      }
      sendJson(res, 200, result);
      return true;
    }

    // POST /api/auth/request-access
    if (method === 'POST' && pathname === '/api/auth/request-access') {
      const { jsonBody } = await getRequestBody(req);
      const { email } = jsonBody || {};
      if (!email) {
        sendJson(res, 400, { success: false, error: 'Email is required' });
        return true;
      }
      const origin = req.headers.origin || (req.headers.referer ? new URL(req.headers.referer).origin : '') || 'https://royal-spares.vercel.app';
      const result = await authService.requestAccess(email, origin);
      sendJson(res, 200, result);
      return true;
    }

    // POST /api/auth/logout (client-side token discard, server can be stateless)
    if (method === 'POST' && pathname === '/api/auth/logout') {
      sendJson(res, 200, { success: true, message: 'Logged out' });
      return true;
    }

    // ─────────────────────────────────────────────────────────────
    // 17. GLOBAL SEARCH
    // ─────────────────────────────────────────────────────────────

    if (method === 'GET' && pathname === '/api/search') {
      const q = (searchParams.get('q') || '').trim().toLowerCase();
      if (!q || q.length < 2) {
        sendJson(res, 200, { success: true, results: [] });
        return true;
      }
      const pattern = `%${q}%`;
      const bizId = businessId;

      const [invRes, clientRes, vendorRes, estRes, prodRes, expRes] = await Promise.all([
        db.query(
          `SELECT id, invoice_number, client_name, status, total_amount FROM invoices
           WHERE business_id = $1 AND (LOWER(invoice_number) LIKE $2 OR LOWER(client_name) LIKE $2)
           LIMIT 8`,
          [bizId, pattern]
        ),
        db.query(
          `SELECT id, name, email, phone FROM clients
           WHERE business_id = $1 AND (LOWER(name) LIKE $2 OR LOWER(email) LIKE $2)
           LIMIT 5`,
          [bizId, pattern]
        ),
        db.query(
          `SELECT id, name, email, phone FROM vendors
           WHERE business_id = $1 AND (LOWER(name) LIKE $2 OR LOWER(email) LIKE $2)
           LIMIT 5`,
          [bizId, pattern]
        ),
        db.query(
          `SELECT id, estimate_number, client_name, status, total_amount FROM quotations
           WHERE business_id = $1 AND (LOWER(estimate_number) LIKE $2 OR LOWER(client_name) LIKE $2)
           LIMIT 5`,
          [bizId, pattern]
        ),
        db.query(
          `SELECT id, name, sku FROM products
           WHERE business_id = $1 AND (LOWER(name) LIKE $2 OR LOWER(sku) LIKE $2)
           LIMIT 5`,
          [bizId, pattern]
        ),
        db.query(
          `SELECT id, expense_number, description, category FROM expenses
           WHERE business_id = $1 AND (LOWER(description) LIKE $2 OR LOWER(category) LIKE $2)
           LIMIT 5`,
          [bizId, pattern]
        )
      ]);

      const results = [
        ...invRes.rows.map(r => ({ type: 'Invoice', id: r.id, title: `${r.invoice_number} - ${r.client_name}`, sub: `${r.status} | ${r.total_amount}` })),
        ...clientRes.rows.map(r => ({ type: 'Customer', id: r.id, title: r.name, sub: r.email || r.phone || '' })),
        ...vendorRes.rows.map(r => ({ type: 'Vendor', id: r.id, title: r.name, sub: r.email || r.phone || '' })),
        ...estRes.rows.map(r => ({ type: 'Quotation', id: r.id, title: `${r.estimate_number} - ${r.client_name}`, sub: r.status })),
        ...prodRes.rows.map(r => ({ type: 'Product', id: r.id, title: r.name, sub: r.sku || '' })),
        ...expRes.rows.map(r => ({ type: 'Expense', id: r.id, title: r.description || r.expense_number, sub: r.category }))
      ];

      sendJson(res, 200, { success: true, results });
      return true;
    }

    // ─────────────────────────────────────────────────────────────
    // 18. UPDATE BUSINESS SETTINGS
    // ─────────────────────────────────────────────────────────────

    if (method === 'PUT' && pathname === '/api/business') {
      const { jsonBody } = await getRequestBody(req);
      const data = jsonBody || {};
      const targetBizId = data.id || businessId || 'default-biz';
      const updated = await businessService.updateBusiness(targetBizId, data);
      sendJson(res, 200, { success: true, company: updated }, req);
      return true;
    }

    // ─────────────────────────────────────────────────────────────
    // 19. AUTOMATED DAILY CLOUD & LOCAL DISK DATABASE BACKUP
    // ─────────────────────────────────────────────────────────────

    if ((method === 'POST' || method === 'GET') && (pathname === '/api/backup/email' || pathname === '/api/backup/now' || pathname === '/api/backup/trigger')) {
      const { jsonBody } = (method === 'POST') ? await getRequestBody(req) : { jsonBody: {} };
      const targetBiz = (jsonBody && jsonBody.business_id) || businessId || null;
      const targetRecipient = (jsonBody && jsonBody.email) || process.env.BACKUP_EMAIL || 'royalsparesdb2026@gmail.com';
      const force = searchParams.get('force') === 'true' || Boolean(jsonBody && jsonBody.force);
      const backupResult = await dailyBackupService.triggerBackupNow({
        businessId: targetBiz,
        to: targetRecipient,
        onlyIfNotRunToday: !force
      });
      sendJson(res, 200, backupResult, req);
      return true;
    }

    if (method === 'GET' && pathname === '/api/backup/status') {
      const status = dailyBackupService.getLastStatus();
      sendJson(res, 200, { success: true, status }, req);
      return true;
    }

    if (method === 'GET' && (pathname === '/api/backup/download' || pathname === '/api/backup/export')) {
      let latestFile = dailyBackupService.getLatestBackupFile();
      if (!latestFile || !fs.existsSync(latestFile.filePath)) {
        const fresh = await dailyBackupService.triggerBackupNow();
        latestFile = { filePath: fresh.filePath, fileName: fresh.backupFileName };
      }
      const isSql = (latestFile.fileName || '').endsWith('.sql');
      res.writeHead(200, {
        'Content-Type': isSql ? 'application/sql' : 'application/json',
        'Content-Disposition': `attachment; filename="${latestFile.fileName}"`,
        'Access-Control-Allow-Origin': '*'
      });
      fs.createReadStream(latestFile.filePath).pipe(res);
      return true;
    }

    if (method === 'GET' && pathname === '/api/backup/list') {
      const backups = dailyBackupService.listBackups();
      sendJson(res, 200, { success: true, backups }, req);
      return true;
    }


    // If route was an /api/ route that was not matched
    sendJson(res, 404, { success: false, error: `API route not found: ${method} ${pathname}` });
    return true;

  } catch (err) {
    console.error(`API Error on ${method} ${pathname}:`, err);
    sendJson(res, 500, { success: false, error: err.message });
    return true;
  }
}

module.exports = {
  handleApiRoute
};
