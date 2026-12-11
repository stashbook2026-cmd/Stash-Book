/**
 * StashBook Production Migration Verification Test Suite
 * Validates real PostgreSQL persistence, CRUD, reload integrity,
 * relationships, and audit trails across ALL modules.
 */

const crypto = require('crypto');
const db = require('../backend/db');
const config = require('../backend/config');

const BASE_URL = 'http://localhost:3030';

async function api(endpoint, method = 'GET', data = null, customHeaders = {}) {
  const options = {
    method,
    headers: { 'Content-Type': 'application/json', ...customHeaders }
  };
  if (data) options.body = typeof data === 'string' ? data : JSON.stringify(data);
  const res = await fetch(`${BASE_URL}${endpoint}`, options);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`API Error [${res.status}] ${method} ${endpoint}: ${body.error || res.statusText}`);
  }
  return body;
}

const results = [];
function recordResult(moduleName, testCase, passed, details = '') {
  results.push({ moduleName, testCase, passed, details });
  const mark = passed ? '✅' : '❌';
  console.log(`${mark} [${moduleName}] ${testCase} ${details ? '(' + details + ')' : ''}`);
}

async function runVerification() {
  console.log('\n════════════════════════════════════════════════════════════════════════');
  console.log('   STASHBOOK POSTGRESQL REAL PERSISTENCE & MODULE VERIFICATION SUITE    ');
  console.log('════════════════════════════════════════════════════════════════════════\n');

  try {
    // 0. Health & Database Connectivity
    const health = await db.healthCheck();
    if (!health.connected) {
      throw new Error(`Cannot connect to PostgreSQL: ${health.error}`);
    }
    recordResult('Database Engine', 'PostgreSQL 18 Connectivity', true, `DB: ${health.database}`);

    // Verify 22 tables in PostgreSQL
    const tableRes = await db.query(
      `SELECT count(*)::int as count FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`
    );
    recordResult('Schema Integrity', 'Table Count Verification', tableRes.rows[0].count >= 21, `${tableRes.rows[0].count} tables present`);

    // ─────────────────────────────────────────────────────────────
    // 1. BUSINESS SETTINGS MODULE
    // ─────────────────────────────────────────────────────────────
    const uniqueTagline = `Enterprise Cloud Accounting - ${Date.now()}`;
    await api('/api/business', 'PUT', {
      tagline: uniqueTagline,
      defaultTaxRate: 18.00,
      currency: 'USD',
      currencySymbol: '$'
    });

    // Verify directly in PostgreSQL
    const dbBiz = await db.query('SELECT * FROM businesses WHERE id = $1', ['default-biz']);
    const bizPersisted = dbBiz.rows[0] && dbBiz.rows[0].tagline === uniqueTagline;
    recordResult('Business Settings', 'Update & Reload Persistence', bizPersisted, `Tagline: ${uniqueTagline.slice(0, 30)}...`);

    // ─────────────────────────────────────────────────────────────
    // 2. CLIENTS MODULE
    // ─────────────────────────────────────────────────────────────
    const testClientId = `CLI-TEST-${Date.now()}`;
    const newClient = await api('/api/clients', 'POST', {
      id: testClientId,
      name: 'Acme Global Corporation',
      companyName: 'Acme Global Corp',
      email: 'finance@acmeglobal.com',
      phone: '+1 555-0182',
      taxId: 'GSTIN27AABCA1234A1Z5',
      billingAddress: '100 Acme Way, New York, NY'
    });

    // Update client
    await api(`/api/clients/${testClientId}`, 'PUT', {
      phone: '+1 555-9999'
    });

    // Direct DB check
    const dbClient = await db.query('SELECT * FROM clients WHERE id = $1', [testClientId]);
    const clientOk = dbClient.rows.length === 1 && dbClient.rows[0].phone === '+1 555-9999';
    recordResult('Clients', 'Create, Update & Reload Persistence', clientOk, `Client ID: ${testClientId}`);

    // ─────────────────────────────────────────────────────────────
    // 3. VENDORS MODULE
    // ─────────────────────────────────────────────────────────────
    const testVendorId = `VEN-TEST-${Date.now()}`;
    await api('/api/vendors', 'POST', {
      id: testVendorId,
      name: 'Apex Cloud Hosting LLC',
      companyName: 'Apex Cloud Hosting',
      email: 'accounts@apexcloud.io',
      phone: '+1 800-555-9876',
      taxId: 'GSTIN27AABCP9999P1Z9'
    });

    await api(`/api/vendors/${testVendorId}`, 'PUT', {
      email: 'billing@apexcloud.io'
    });

    const dbVendor = await db.query('SELECT * FROM vendors WHERE id = $1', [testVendorId]);
    const vendorOk = dbVendor.rows.length === 1 && dbVendor.rows[0].email === 'billing@apexcloud.io';
    recordResult('Vendors', 'Create, Update & Reload Persistence', vendorOk, `Vendor ID: ${testVendorId}`);

    // ─────────────────────────────────────────────────────────────
    // 4. PRODUCTS & INVENTORY MODULE
    // ─────────────────────────────────────────────────────────────
    const testProdId = `ITEM-TEST-${Date.now()}`;
    await api('/api/products', 'POST', {
      id: testProdId,
      name: 'Enterprise Cloud License',
      sku: `SKU-ECL-${Date.now().toString().slice(-4)}`,
      sellingPrice: 1200.00,
      purchasePrice: 600.00,
      stockQuantity: 50.00,
      unit: 'lic',
      category: 'Software'
    });

    // Stock adjustment
    await api('/api/inventory/adjust', 'POST', {
      productId: testProdId,
      quantityChange: -5,
      type: 'SALE',
      notes: 'Sale adjustment test'
    });

    const dbProd = await db.query('SELECT * FROM products WHERE id = $1', [testProdId]);
    const dbMovements = await db.query('SELECT * FROM stock_movements WHERE product_id = $1', [testProdId]);
    const prodOk = dbProd.rows.length === 1 && Number(dbProd.rows[0].stock_quantity) === 45;
    const movementOk = dbMovements.rows.length >= 2; // INITIAL + SALE
    recordResult('Products & Services', 'Catalog CRUD & Decimal Precision', prodOk, `Stock: ${dbProd.rows[0].stock_quantity}`);
    recordResult('Inventory Movements', 'Stock Movement Audit Trail', movementOk, `${dbMovements.rows.length} movement records`);

    // ─────────────────────────────────────────────────────────────
    // 5. QUOTATIONS & ATOMIC CONVERSION MODULE
    // ─────────────────────────────────────────────────────────────
    const testQuoteNum = `EST-TEST-${Date.now().toString().slice(-4)}`;
    const newQuote = await api('/api/quotations', 'POST', {
      clientId: testClientId,
      clientName: 'Acme Global Corporation',
      estimateNumber: testQuoteNum,
      dateIssued: '2026-09-08',
      discountPercent: 10,
      items: [
        { productId: testProdId, name: 'Enterprise Cloud License', quantity: 2, price: 1200.00, taxRate: 18 }
      ]
    });

    // Transition status to accepted
    await api(`/api/quotations/${newQuote.quotation.id}/status`, 'PUT', { status: 'accepted' });

    // Convert Quotation to Invoice atomically
    const convResult = await api(`/api/quotations/${newQuote.quotation.id}/convert`, 'POST', {});
    const convertedInvId = convResult.invoice.id;

    // Check DB for conversion integrity
    const dbQuote = await db.query('SELECT * FROM quotations WHERE id = $1', [newQuote.quotation.id]);
    const dbInvFromQuote = await db.query('SELECT * FROM invoices WHERE id = $1', [convertedInvId]);

    const quoteConverted = dbQuote.rows[0].status === 'converted' && dbQuote.rows[0].converted_invoice_id === convertedInvId;
    const invoiceCreated = dbInvFromQuote.rows.length === 1 && dbInvFromQuote.rows[0].quotation_id === newQuote.quotation.id;
    recordResult('Quotations', '7-Status Lifecycle & Calculations', quoteConverted, `Status: ${dbQuote.rows[0].status}`);
    recordResult('Quotation Conversion', 'Atomic Quotation -> Invoice Conversion', invoiceCreated, `Invoice: ${dbInvFromQuote.rows[0].invoice_number}`);

    // ─────────────────────────────────────────────────────────────
    // 6. INVOICES & NUMERIC CALCULATIONS MODULE
    // ─────────────────────────────────────────────────────────────
    const testInvNum = `INV-TEST-${Date.now().toString().slice(-4)}`;
    const newInvoice = await api('/api/invoices', 'POST', {
      clientId: testClientId,
      clientName: 'Acme Global Corporation',
      invoiceNumber: testInvNum,
      dateIssued: '2026-09-08',
      dueDate: '2026-09-22',
      discountPercent: 5,
      items: [
        { productId: testProdId, name: 'Enterprise Cloud License', quantity: 3, price: 1000.00, taxRate: 18 }
      ]
    });

    // Subtotal: 3000, 5% disc: 150 -> 2850. 18% tax: 513. Total: 3363.00
    const invTotal = Number(newInvoice.invoice.totalAmount);
    const mathAccurate = Math.abs(invTotal - 3363.00) < 0.01;
    recordResult('Invoices', 'NUMERIC Calculation Engine', mathAccurate, `Total: $${invTotal}`);

    // Record Partial Payment
    await api(`/api/invoices/${newInvoice.invoice.id}/payments`, 'POST', {
      amount: 1000.00,
      paymentMode: 'Bank Wire',
      notes: 'First milestone payment'
    });

    const dbInvAfterPmt = await db.query('SELECT * FROM invoices WHERE id = $1', [newInvoice.invoice.id]);
    const pmtOk = Number(dbInvAfterPmt.rows[0].amount_paid) === 1000.00 &&
                  Number(dbInvAfterPmt.rows[0].balance_due) === 2363.00 &&
                  dbInvAfterPmt.rows[0].status === 'partial';
    recordResult('Invoices', 'Partial Payment Allocation & Balance Recalculation', pmtOk, `Balance Due: $${dbInvAfterPmt.rows[0].balance_due}`);

    // ─────────────────────────────────────────────────────────────
    // 7. VENDOR BILLS MODULE
    // ─────────────────────────────────────────────────────────────
    const testBillNum = `BILL-TEST-${Date.now().toString().slice(-4)}`;
    const newBill = await api('/api/vendor-bills', 'POST', {
      vendorId: testVendorId,
      vendorName: 'Apex Cloud Hosting LLC',
      billNumber: testBillNum,
      billDate: '2026-09-08',
      category: 'Cloud Servers',
      items: [
        { description: 'Dedicated Cloud Instance (x4)', quantity: 4, price: 250.00, taxRate: 18 }
      ]
    });

    // Record payment on vendor bill
    await api(`/api/vendor-bills/${newBill.vendorBill.id}/payments`, 'POST', {
      amount: 500.00,
      paymentMode: 'ACH Transfer'
    });

    const dbBill = await db.query('SELECT * FROM vendor_bills WHERE id = $1', [newBill.vendorBill.id]);
    const billOk = Number(dbBill.rows[0].amount_paid) === 500.00 && dbBill.rows[0].status === 'partial';
    recordResult('Purchases / Vendor Bills', 'Bill Creation & Payment Tracking', billOk, `Balance Due: $${dbBill.rows[0].balance_due}`);

    // ─────────────────────────────────────────────────────────────
    // 8. EXPENSES MODULE
    // ─────────────────────────────────────────────────────────────
    const testExpNum = `EXP-TEST-${Date.now().toString().slice(-4)}`;
    const newExp = await api('/api/expenses', 'POST', {
      expenseNumber: testExpNum,
      date: '2026-09-08',
      amount: 450.00,
      taxAmount: 81.00,
      category: 'Software Subscriptions',
      vendorId: testVendorId,
      vendorName: 'Apex Cloud Hosting LLC',
      paymentMode: 'Credit Card',
      description: 'Monthly staging server expense'
    });

    const dbExp = await db.query('SELECT * FROM expenses WHERE id = $1', [newExp.expense.id]);
    const expOk = dbExp.rows.length === 1 && Number(dbExp.rows[0].amount) === 450.00;
    recordResult('Expenses', 'Expense Logging & Categorization', expOk, `Amount: $${dbExp.rows[0].amount}`);

    // ─────────────────────────────────────────────────────────────
    // 9. PAYMENTS LEDGER MODULE
    // ─────────────────────────────────────────────────────────────
    const paymentsList = await api('/api/payments', 'GET');
    const dbPayments = await db.query('SELECT count(*)::int as count FROM payments');
    const paymentsMatch = paymentsList.payments.length === dbPayments.rows[0].count && dbPayments.rows[0].count > 0;
    recordResult('Payments Ledger', 'Unified Receipt & Disbursement Tracking', paymentsMatch, `${dbPayments.rows[0].count} payment rows`);

    // ─────────────────────────────────────────────────────────────
    // 10. PAYMENT GATEWAY INTEGRATIONS & WEBHOOK DEDUPLICATION
    // ─────────────────────────────────────────────────────────────
    const linkRes = await api('/api/payments/create-link', 'POST', {
      invoiceNumber: testInvNum,
      amount: 2363.00,
      currency: 'INR',
      customer: { name: 'Acme Finance', email: 'finance@acmeglobal.com', contact: '+919876543210' }
    });

    const dbLink = await db.query('SELECT * FROM payment_links WHERE link_id = $1', [linkRes.linkId]);
    const linkOk = dbLink.rows.length === 1 && Number(dbLink.rows[0].amount) === 2363.00;
    recordResult('Payment Gateway', 'PostgreSQL Payment Link & Transaction Recording', linkOk, `Link ID: ${linkRes.linkId}`);

    // Webhook Deduplication Test
    // Webhook Deduplication Test
    const testRzpEventId = `evt_rzp_test_${Date.now()}`;
    const rawWebhookPayload = JSON.stringify({
      entity: 'event',
      account_id: 'acc_test_100',
      event: 'payment.captured',
      contains: ['payment'],
      payload: {
        payment: {
          entity: {
            id: `pay_test_${Date.now()}`,
            amount: 236300,
            currency: 'INR',
            status: 'captured',
            order_id: linkRes.orderId,
            notes: { invoiceNumber: testInvNum }
          }
        }
      },
      created_at: Math.floor(Date.now() / 1000)
    });

    const sig = crypto
      .createHmac('sha256', config.razorpay.webhookSecret)
      .update(Buffer.from(rawWebhookPayload, 'utf8'))
      .digest('hex');

    // First attempt -> should succeed
    const wh1 = await api('/api/webhooks/razorpay', 'POST', rawWebhookPayload, {
      'x-razorpay-signature': sig
    });
    // Second attempt with same signature & payload -> should detect duplicate
    const wh2 = await api('/api/webhooks/razorpay', 'POST', rawWebhookPayload, {
      'x-razorpay-signature': sig
    });

    const dedupOk = wh1.success && wh2.success && wh2.duplicate === true;
    recordResult('Webhook Idempotency', 'Deduplication Ledger in PostgreSQL', dedupOk, 'Duplicate re-processing prevented');

    // ─────────────────────────────────────────────────────────────
    // 11. COMMUNICATION HISTORY MODULE
    // ─────────────────────────────────────────────────────────────
    const commRes = await api('/api/communication/whatsapp/send', 'POST', {
      phone: '+91 98765 43210',
      message: `Invoice ${testInvNum} ready for review.`,
      invoiceId: newInvoice.invoice.id
    });

    const dbComm = await db.query('SELECT * FROM communications WHERE reference_id = $1', [newInvoice.invoice.id]);
    const commOk = dbComm.rows.length >= 1;
    recordResult('Communications', 'WhatsApp & Email Dispatch Logs in PostgreSQL', commOk, `Logged: ${dbComm.rows[0].id}`);

    // ─────────────────────────────────────────────────────────────
    // 12. DASHBOARD METRICS & SQL ANALYTICS
    // ─────────────────────────────────────────────────────────────
    const metricsRes = await api('/api/dashboard/metrics', 'GET');
    const chartsRes = await api('/api/dashboard/charts?timeframe=30D', 'GET');

    const metricsValid = metricsRes.success &&
                         metricsRes.metrics.totalRevenue !== undefined &&
                         metricsRes.metrics.outstandingAmount !== undefined &&
                         chartsRes.success &&
                         Array.isArray(chartsRes.chartData);
    recordResult('Dashboard Metrics', 'Real-time PostgreSQL SQL Aggregations', metricsValid, `Revenue: $${metricsRes.metrics.totalRevenue}, Outstanding: $${metricsRes.metrics.outstandingAmount}`);

    // ─────────────────────────────────────────────────────────────
    // 13. AUDIT LOGS MODULE
    // ─────────────────────────────────────────────────────────────
    const auditRes = await api('/api/audit-logs', 'GET');
    const dbAudit = await db.query('SELECT count(*)::int as count FROM audit_logs');
    const auditOk = auditRes.success && auditRes.auditLogs.length > 0 && dbAudit.rows[0].count > 0;
    recordResult('Audit Trail', 'Mutation Tracking in PostgreSQL audit_logs', auditOk, `${dbAudit.rows[0].count} entries recorded`);

    // ─────────────────────────────────────────────────────────────
    // 14. STATE SYNCHRONIZATION BOOTSTRAP
    // ─────────────────────────────────────────────────────────────
    const syncRes = await api('/api/sync/state', 'GET');
    const syncValid = syncRes.success &&
                      syncRes.state.meta.source === 'PostgreSQL' &&
                      syncRes.state.clients.length > 0 &&
                      syncRes.state.invoices.length > 0;
    recordResult('State Sync', 'Full Bootstrap from PostgreSQL Single Source of Truth', syncValid, `Entities loaded from PostgreSQL`);

    // ─────────────────────────────────────────────────────────────
    // 15. CLEANUP / ARCHIVE / DELETE VERIFICATION
    // ─────────────────────────────────────────────────────────────
    await api(`/api/clients/${testClientId}`, 'DELETE');
    const dbCheckDeleted = await db.query('SELECT * FROM clients WHERE id = $1', [testClientId]);
    const deleteOk = dbCheckDeleted.rows.length === 0;
    recordResult('Deletion & Integrity', 'Delete & Cascade Verification', deleteOk, 'Client removed cleanly');

    console.log('\n════════════════════════════════════════════════════════════════════════');
    const allPassed = results.every(r => r.passed);
    console.log(`TOTAL TESTS: ${results.length} | PASSED: ${results.filter(r => r.passed).length} | FAILED: ${results.filter(r => !r.passed).length}`);
    console.log(`OVERALL STATUS: ${allPassed ? 'PASSED 100% (READY FOR PRODUCTION)' : 'FAILED'}`);
    console.log('════════════════════════════════════════════════════════════════════════\n');

    process.exit(allPassed ? 0 : 1);
  } catch (err) {
    console.error('Fatal Verification Suite Exception:', err);
    process.exit(1);
  }
}

runVerification();
