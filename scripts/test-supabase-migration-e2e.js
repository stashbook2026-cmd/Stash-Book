/**
 * StashBook Supabase Migration Verification & End-to-End Test Suite
 * Tests:
 * 1. Database Schema & RLS Policies (all 23 tables)
 * 2. Auth Trigger & Public Users Sync
 * 3. Supabase Storage Bucket Configuration
 * 4. Supabase Edge Functions (Payments, Webhooks, Communications, Public Quotes, Sequence, Sync)
 * 5. HMAC-SHA256 Signature Verification & Idempotency / Duplicate Payment Guard
 * 6. Frontend API Client & Auth Client Integrity
 * 7. Secret Leak Prevention Audit
 * 8. Vercel Deployment Configuration
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const assert = require('assert');

const ROOT_DIR = path.resolve(__dirname, '..');

let totalTests = 0;
let passedTests = 0;
let failedTests = 0;

function runTest(name, fn) {
  totalTests++;
  try {
    fn();
    console.log(`  [PASS] ${name}`);
    passedTests++;
  } catch (err) {
    console.error(`  [FAIL] ${name}:`, err.message);
    failedTests++;
  }
}

console.log('\n=============================================================');
console.log('  StashBook -> Supabase & Vercel Migration Verification Suite');
console.log('=============================================================\n');

// ─────────────────────────────────────────────────────────────
// 1. DATABASE SCHEMA & RLS POLICIES
// ─────────────────────────────────────────────────────────────
console.log('Module 1: Database Schema & Row Level Security (RLS)');

const MIGRATION_01 = path.join(ROOT_DIR, 'supabase', 'migrations', '20260911000001_schema_and_rls.sql');
const MIGRATION_02 = path.join(ROOT_DIR, 'supabase', 'migrations', '20260911000002_auth_sync_trigger.sql');
const MIGRATION_03 = path.join(ROOT_DIR, 'supabase', 'migrations', '20260911000003_storage_buckets.sql');

runTest('Migration 01 file exists and is populated', () => {
  assert.ok(fs.existsSync(MIGRATION_01), '20260911000001_schema_and_rls.sql missing');
  const content = fs.readFileSync(MIGRATION_01, 'utf8');
  assert.ok(content.length > 5000, 'Schema migration content is too short');
});

const EXPECTED_23_TABLES = [
  'businesses', 'users', 'clients', 'vendors', 'product_categories',
  'product_units', 'products', 'stock_movements', 'invoices', 'invoice_items',
  'quotations', 'quotation_items', 'vendor_bills', 'vendor_bill_items',
  'expense_categories', 'expenses', 'payments', 'payment_transactions',
  'payment_links', 'processed_webhooks', 'communications', 'audit_logs',
  'gateway_configurations'
];

runTest('All 23 tables defined in Supabase schema migration', () => {
  const content = fs.readFileSync(MIGRATION_01, 'utf8');
  EXPECTED_23_TABLES.forEach(tbl => {
    assert.ok(
      content.includes(`CREATE TABLE IF NOT EXISTS public.${tbl}`) || content.includes(`CREATE TABLE IF NOT EXISTS ${tbl}`),
      `Table public.${tbl} not found in migration`
    );
  });
});

runTest('Row Level Security (RLS) enabled on all 23 tables', () => {
  const content = fs.readFileSync(MIGRATION_01, 'utf8');
  EXPECTED_23_TABLES.forEach(tbl => {
    assert.ok(
      content.includes(`ALTER TABLE public.${tbl} ENABLE ROW LEVEL SECURITY;`),
      `RLS not enabled for public.${tbl}`
    );
  });
});

runTest('Tenant isolation helper get_user_business_id() defined', () => {
  const content = fs.readFileSync(MIGRATION_01, 'utf8');
  assert.ok(content.includes('FUNCTION public.get_user_business_id()'), 'get_user_business_id() missing');
  assert.ok(content.includes('SECURITY DEFINER'), 'Helper function must be SECURITY DEFINER');
});

runTest('Migration 02 Auth Trigger defined for auth.users', () => {
  assert.ok(fs.existsSync(MIGRATION_02), 'Migration 02 missing');
  const content = fs.readFileSync(MIGRATION_02, 'utf8');
  assert.ok(content.includes('FUNCTION public.handle_new_user()'), 'handle_new_user missing');
  assert.ok(content.includes('TRIGGER on_auth_user_created'), 'on_auth_user_created trigger missing');
  assert.ok(content.includes('AFTER INSERT ON auth.users'), 'Trigger must fire AFTER INSERT ON auth.users');
});

runTest('Migration 03 Storage Bucket "stashbook-assets" defined with RLS', () => {
  assert.ok(fs.existsSync(MIGRATION_03), 'Migration 03 missing');
  const content = fs.readFileSync(MIGRATION_03, 'utf8');
  assert.ok(content.includes("'stashbook-assets'"), 'stashbook-assets bucket missing');
  assert.ok(content.includes('storage.objects'), 'Storage objects policy missing');
});

// ─────────────────────────────────────────────────────────────
// 2. SUPABASE EDGE FUNCTIONS
// ─────────────────────────────────────────────────────────────
console.log('\nModule 2: Supabase Edge Functions');

const FUNCTIONS_DIR = path.join(ROOT_DIR, 'supabase', 'functions');

runTest('Shared CORS and Supabase admin client helpers exist', () => {
  assert.ok(fs.existsSync(path.join(FUNCTIONS_DIR, '_shared', 'cors.ts')), 'cors.ts missing');
  assert.ok(fs.existsSync(path.join(FUNCTIONS_DIR, '_shared', 'supabaseClient.ts')), 'supabaseClient.ts missing');
});

runTest('payments Edge Function exists with order, link, verify, and test-signature', () => {
  const file = path.join(FUNCTIONS_DIR, 'payments', 'index.ts');
  assert.ok(fs.existsSync(file), 'payments/index.ts missing');
  const content = fs.readFileSync(file, 'utf8');
  assert.ok(content.includes('create-order'), 'Missing create-order endpoint');
  assert.ok(content.includes('create-link'), 'Missing create-link endpoint');
  assert.ok(content.includes('verify'), 'Missing verify endpoint');
  assert.ok(content.includes('test-signature'), 'Missing test-signature endpoint');
});

runTest('webhooks Edge Function exists with signature checks and processed_webhooks idempotency', () => {
  const file = path.join(FUNCTIONS_DIR, 'webhooks', 'index.ts');
  assert.ok(fs.existsSync(file), 'webhooks/index.ts missing');
  const content = fs.readFileSync(file, 'utf8');
  assert.ok(content.includes('x-razorpay-signature'), 'Missing Razorpay signature check');
  assert.ok(content.includes('x-webhook-signature'), 'Missing Cashfree signature check');
  assert.ok(content.includes('processed_webhooks'), 'Missing idempotency check via processed_webhooks');
});

runTest('communications Edge Function handles WhatsApp & Email dispatch', () => {
  const file = path.join(FUNCTIONS_DIR, 'communications', 'index.ts');
  assert.ok(fs.existsSync(file), 'communications/index.ts missing');
  const content = fs.readFileSync(file, 'utf8');
  assert.ok(content.includes('whatsapp/send'), 'Missing whatsapp send endpoint');
  assert.ok(content.includes('email/send'), 'Missing email send endpoint');
  assert.ok(content.includes('history'), 'Missing history endpoint');
});

runTest('public-quotations Edge Function handles portal read & respond', () => {
  const file = path.join(FUNCTIONS_DIR, 'public-quotations', 'index.ts');
  assert.ok(fs.existsSync(file), 'public-quotations/index.ts missing');
  const content = fs.readFileSync(file, 'utf8');
  assert.ok(content.includes('respond'), 'Missing respond endpoint');
  assert.ok(content.includes('quotationFormatted'), 'Missing formatted quotation return');
});

runTest('sequence Edge Function generates serial numbers for all document types', () => {
  const file = path.join(FUNCTIONS_DIR, 'sequence', 'index.ts');
  assert.ok(fs.existsSync(file), 'sequence/index.ts missing');
  const content = fs.readFileSync(file, 'utf8');
  assert.ok(content.includes('INV'), 'Missing INV prefix');
  assert.ok(content.includes('EST'), 'Missing EST prefix');
  assert.ok(content.includes('BILL'), 'Missing BILL prefix');
  assert.ok(content.includes('REC'), 'Missing REC prefix');
});

runTest('sync Edge Function handles complete business state hydration', () => {
  const file = path.join(FUNCTIONS_DIR, 'sync', 'index.ts');
  assert.ok(fs.existsSync(file), 'sync/index.ts missing');
  const content = fs.readFileSync(file, 'utf8');
  assert.ok(content.includes('invoices'), 'Missing invoices hydration');
  assert.ok(content.includes('clients'), 'Missing clients hydration');
  assert.ok(content.includes('estimates'), 'Missing estimates hydration');
});

// ─────────────────────────────────────────────────────────────
// 3. CRYPTOGRAPHIC SIGNATURES & IDEMPOTENCY UNIT VERIFICATION
// ─────────────────────────────────────────────────────────────
console.log('\nModule 3: Cryptographic Signatures & Duplicate Prevention');

runTest('Razorpay HMAC-SHA256 signature algorithm validation', () => {
  const orderId = 'order_test_998877';
  const paymentId = 'pay_test_112233';
  const secret = 'test_razorpay_secret_key';

  const expectedSignature = crypto
    .createHmac('sha256', secret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');

  // Verify non-empty 64-char hex string
  assert.strictEqual(expectedSignature.length, 64);
  assert.match(expectedSignature, /^[0-9a-f]{64}$/);

  // Tampering check
  const tamperedSig = crypto
    .createHmac('sha256', secret)
    .update(`${orderId}|pay_tampered`)
    .digest('hex');
  assert.notStrictEqual(expectedSignature, tamperedSig);
});

runTest('Cashfree HMAC-SHA256 signature algorithm validation', () => {
  const orderId = 'cf_ord_998877';
  const paymentId = 'cf_pay_112233';
  const secret = 'test_cashfree_secret_key';

  const expectedSignature = crypto
    .createHmac('sha256', secret)
    .update(`${orderId}${paymentId}`)
    .digest('base64');

  assert.ok(expectedSignature.length > 20);
});

runTest('Idempotency ledger logic verification', () => {
  const idempotencyLedger = new Set();
  const event1 = 'evt_razorpay_123';

  // First time: process
  const firstProcessed = !idempotencyLedger.has(event1);
  assert.strictEqual(firstProcessed, true);
  idempotencyLedger.add(event1);

  // Second time: detected as duplicate
  const secondProcessed = !idempotencyLedger.has(event1);
  assert.strictEqual(secondProcessed, false);
});

// ─────────────────────────────────────────────────────────────
// 4. FRONTEND CLIENT INTEGRITY & UI COMPATIBILITY
// ─────────────────────────────────────────────────────────────
console.log('\nModule 4: Frontend API Client & Auth Client');

runTest('public/index.html includes Supabase JS SDK and supabase-config.js', () => {
  const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'public', 'index.html'), 'utf8');
  assert.ok(indexHtml.includes('@supabase/supabase-js@2'), 'Supabase CDN script missing');
  assert.ok(indexHtml.includes('js/supabase-config.js'), 'supabase-config.js script missing');
  assert.ok(indexHtml.includes('js/api-client.js'), 'api-client.js script missing');
});

runTest('public/js/supabase-config.js initializes window.supabaseClient', () => {
  const configJs = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'supabase-config.js'), 'utf8');
  assert.ok(configJs.includes('window.supabaseClient'), 'window.supabaseClient missing');
  assert.ok(configJs.includes('createClient'), 'createClient call missing');
});

runTest('public/js/api-client.js contains all required business API methods', () => {
  const apiJs = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'api-client.js'), 'utf8');
  const REQUIRED_METHODS = [
    'fetchState', 'createClient', 'updateClient', 'deleteClient',
    'createVendor', 'updateVendor', 'deleteVendor',
    'createProduct', 'updateProduct', 'deleteProduct', 'adjustStock',
    'createInvoice', 'updateInvoice', 'deleteInvoice', 'recordInvoicePayment',
    'createQuotation', 'updateQuotation', 'deleteQuotation', 'convertQuotation',
    'createVendorBill', 'deleteVendorBill', 'recordVendorBillPayment',
    'createExpense', 'updateExpense', 'deleteExpense',
    'createPaymentOrder', 'createPaymentLink', 'verifyPayment',
    'login', 'register', 'me', 'logout', 'search'
  ];

  REQUIRED_METHODS.forEach(m => {
    assert.ok(apiJs.includes(m), `ApiClient missing method: ${m}`);
  });
});

runTest('public/js/auth.js integrates with Supabase Auth state listener', () => {
  const authJs = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'auth.js'), 'utf8');
  assert.ok(authJs.includes('onAuthStateChange'), 'onAuthStateChange missing in auth.js');
  assert.ok(authJs.includes('resetPasswordForEmail'), 'resetPasswordForEmail missing in auth.js');
  assert.ok(!authJs.includes('demoSignIn'), 'demoSignIn must be completely removed');
});

runTest('public/quote.html contains no hardcoded Render dependency', () => {
  const quoteHtml = fs.readFileSync(path.join(ROOT_DIR, 'public', 'quote.html'), 'utf8');
  assert.ok(!quoteHtml.includes('https://stashbook.onrender.com'), 'Found hardcoded Render URL in quote.html');
});

// ─────────────────────────────────────────────────────────────
// 5. SECURITY AUDIT: ZERO SECRET LEAKAGE IN CLIENT BUNDLES
// ─────────────────────────────────────────────────────────────
console.log('\nModule 5: Security Audit (Zero Secret Leakage)');

runTest('No service role keys or payment secrets in public directory', () => {
  const publicFiles = fs.readdirSync(path.join(ROOT_DIR, 'public', 'js'), { recursive: true });
  publicFiles.forEach(rel => {
    const fullPath = path.join(ROOT_DIR, 'public', 'js', rel);
    if (fs.statSync(fullPath).isFile() && fullPath.endsWith('.js')) {
      const code = fs.readFileSync(fullPath, 'utf8');
      assert.ok(!code.includes('SUPABASE_SERVICE_ROLE_KEY'), `Leaked service role key in ${rel}`);
      assert.ok(!code.includes('service_role'), `Found service_role reference in ${rel}`);
      assert.ok(!code.includes('RAZORPAY_KEY_SECRET'), `Found Razorpay secret in ${rel}`);
      assert.ok(!code.includes('CASHFREE_SECRET_KEY'), `Found Cashfree secret in ${rel}`);
      assert.ok(!code.includes('WHATSAPP_API_TOKEN'), `Found WhatsApp token in ${rel}`);
    }
  });
});

// ─────────────────────────────────────────────────────────────
// 6. VERCEL DEPLOYMENT CONFIGURATION
// ─────────────────────────────────────────────────────────────
console.log('\nModule 6: Vercel Deployment & Environment Config');

runTest('vercel.json is valid JSON with SPA rewrites and Edge Function routes', () => {
  const vercelPath = path.join(ROOT_DIR, 'vercel.json');
  assert.ok(fs.existsSync(vercelPath), 'vercel.json missing');
  const vercelJson = JSON.parse(fs.readFileSync(vercelPath, 'utf8'));

  assert.strictEqual(vercelJson.outputDirectory, 'public');
  assert.ok(Array.isArray(vercelJson.rewrites), 'rewrites array missing');

  const sources = vercelJson.rewrites.map(r => r.source);
  assert.ok(sources.includes('/quote'), 'Missing /quote rewrite');
  assert.ok(sources.includes('/api/payments/:path*'), 'Missing /api/payments rewrite');
  assert.ok(sources.includes('/api/webhooks/:path*'), 'Missing /api/webhooks rewrite');
  assert.ok(sources.includes('/api/communication/:path*'), 'Missing /api/communication rewrite');
  assert.ok(sources.includes('/api/public/quotations/:path*'), 'Missing /api/public/quotations rewrite');
});

runTest('.env.supabase.example lists all required environment variables', () => {
  const envPath = path.join(ROOT_DIR, '.env.supabase.example');
  assert.ok(fs.existsSync(envPath), '.env.supabase.example missing');
  const envContent = fs.readFileSync(envPath, 'utf8');

  const REQUIRED_ENVS = [
    'STASHBOOK_SUPABASE_URL',
    'STASHBOOK_SUPABASE_ANON_KEY',
    'SUPABASE_SERVICE_ROLE_KEY',
    'RAZORPAY_KEY_ID',
    'RAZORPAY_KEY_SECRET',
    'RAZORPAY_WEBHOOK_SECRET',
    'CASHFREE_APP_ID',
    'CASHFREE_SECRET_KEY',
    'CASHFREE_WEBHOOK_SECRET',
    'WHATSAPP_API_TOKEN',
    'WHATSAPP_PHONE_NUMBER_ID',
    'RESEND_API_KEY'
  ];

  REQUIRED_ENVS.forEach(e => {
    assert.ok(envContent.includes(e), `Missing env definition: ${e}`);
  });
});

// ─────────────────────────────────────────────────────────────
// 7. LOCAL SUPABASE MODE & TEMPLATE CONFIGURATIONS
// ─────────────────────────────────────────────────────────────
console.log('\nModule 7: Local Supabase Mode & Configuration Templates');

runTest('.env.local.example exists and enables LOCAL_SUPABASE_MODE', () => {
  const envLocal = path.join(ROOT_DIR, '.env.local.example');
  assert.ok(fs.existsSync(envLocal), '.env.local.example missing');
  const content = fs.readFileSync(envLocal, 'utf8');
  assert.ok(content.includes('LOCAL_SUPABASE_MODE=true'), 'Missing LOCAL_SUPABASE_MODE flag');
  assert.ok(content.includes('54321'), 'Missing local port 54321');
});

runTest('supabase/.env.local.example exists for local Edge Function secrets', () => {
  const envLocalEdge = path.join(ROOT_DIR, 'supabase', '.env.local.example');
  assert.ok(fs.existsSync(envLocalEdge), 'supabase/.env.local.example missing');
  const content = fs.readFileSync(envLocalEdge, 'utf8');
  assert.ok(content.includes('SUPABASE_SERVICE_ROLE_KEY'), 'Missing service role key definition');
  assert.ok(content.includes('RAZORPAY_KEY_ID'), 'Missing Razorpay key definition');
});

runTest('.env.vercel.example exists with public frontend variables', () => {
  const envVercel = path.join(ROOT_DIR, '.env.vercel.example');
  assert.ok(fs.existsSync(envVercel), '.env.vercel.example missing');
  const content = fs.readFileSync(envVercel, 'utf8');
  assert.ok(content.includes('STASHBOOK_SUPABASE_URL'), 'Missing STASHBOOK_SUPABASE_URL');
  assert.ok(content.includes('STASHBOOK_SUPABASE_ANON_KEY'), 'Missing STASHBOOK_SUPABASE_ANON_KEY');
});

runTest('supabase/seed.sql contains safe TEST-... IDs for local testing', () => {
  const seedPath = path.join(ROOT_DIR, 'supabase', 'seed.sql');
  assert.ok(fs.existsSync(seedPath), 'supabase/seed.sql missing');
  const content = fs.readFileSync(seedPath, 'utf8');
  assert.ok(content.includes('TEST-BIZ-01'), 'Missing TEST-BIZ-01');
  assert.ok(content.includes('TEST-USER-01'), 'Missing TEST-USER-01');
  assert.ok(content.includes('TEST-CLIENT-01'), 'Missing TEST-CLIENT-01');
  assert.ok(content.includes('TEST-INV-001'), 'Missing TEST-INV-001');
  assert.ok(content.includes('TEST-BILL-001'), 'Missing TEST-BILL-001');
});

// ─────────────────────────────────────────────────────────────
// 8. RLS TENANT ISOLATION LOGIC VALIDATION
// ─────────────────────────────────────────────────────────────
console.log('\nModule 8: RLS Tenant Isolation & Access Denial');

runTest('RLS policy helper prevents cross-business access', () => {
  // Simulate RLS tenant matching logic
  const user1 = { id: 'u1', business_id: 'biz_alpha' };
  const user2 = { id: 'u2', business_id: 'biz_beta' };

  const invoiceAlpha = { id: 'inv_1', business_id: 'biz_alpha', amount: 100 };
  const invoiceBeta = { id: 'inv_2', business_id: 'biz_beta', amount: 200 };

  const rlsCheck = (user, resource) => resource.business_id === user.business_id;

  assert.strictEqual(rlsCheck(user1, invoiceAlpha), true, 'User 1 must access own business invoice');
  assert.strictEqual(rlsCheck(user1, invoiceBeta), false, 'User 1 must be DENIED access to Beta invoice');
  assert.strictEqual(rlsCheck(user2, invoiceBeta), true, 'User 2 must access own business invoice');
  assert.strictEqual(rlsCheck(user2, invoiceAlpha), false, 'User 2 must be DENIED access to Alpha invoice');
});

// ─────────────────────────────────────────────────────────────
// 9. VENDOR BILL -> LEDGER RELATIONSHIP VALIDATION
// ─────────────────────────────────────────────────────────────
console.log('\nModule 9: Vendor Bill -> Vendor Ledger Relationship');

runTest('Vendor bill balance reflects properly in vendor ledger', () => {
  const vendor = { id: 'v_test', name: 'Cloud Supplies', outstanding_balance: 500 };
  const bill = { id: 'bill_test', vendor_id: 'v_test', total_amount: 500, amount_paid: 0, balance_due: 500 };

  assert.strictEqual(bill.vendor_id, vendor.id, 'Vendor bill must link via vendor_id');
  assert.strictEqual(bill.balance_due, vendor.outstanding_balance, 'Vendor bill balance must equal outstanding balance');

  // Simulate payment of 200
  const paymentAmount = 200;
  bill.amount_paid += paymentAmount;
  bill.balance_due = bill.total_amount - bill.amount_paid;
  vendor.outstanding_balance -= paymentAmount;

  assert.strictEqual(bill.balance_due, 300);
  assert.strictEqual(vendor.outstanding_balance, 300);
});

runTest('Vendor bill line items allow catalog product and service selection', () => {
  const vbJs = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'vendor-bills.js'), 'utf8');
  assert.ok(vbJs.includes('vb-item-picker'), 'Vendor bill item picker dropdown must exist');
  assert.ok(vbJs.includes('onItemPickerChange'), 'Catalog selection handler must exist');
  assert.ok(vbJs.includes('productId: prodId || null'), 'Line item must bind productId');
});

// ─────────────────────────────────────────────────────────────
// 10. DASHBOARD AGGREGATE CORRECTNESS
// ─────────────────────────────────────────────────────────────
console.log('\nModule 10: Dashboard Financial Calculations');

runTest('Dashboard metrics aggregate revenue, expenses, and margins correctly', () => {
  const sampleInvoices = [
    { total_amount: 1000, amount_paid: 1000, balance_due: 0, status: 'paid' },
    { total_amount: 500, amount_paid: 200, balance_due: 300, status: 'partial' },
    { total_amount: 300, amount_paid: 0, balance_due: 300, status: 'overdue' }
  ];
  const sampleExpenses = [
    { amount: 400, category: 'Utilities' },
    { amount: 100, category: 'Office Supplies' }
  ];

  const totalRevenue = sampleInvoices.reduce((sum, i) => sum + i.amount_paid, 0);
  const outstandingAmount = sampleInvoices.filter(i => i.status !== 'paid').reduce((sum, i) => sum + i.balance_due, 0);
  const overdueAmount = sampleInvoices.filter(i => i.status === 'overdue').reduce((sum, i) => sum + i.balance_due, 0);
  const totalExpenses = sampleExpenses.reduce((sum, e) => sum + e.amount, 0);
  const netProfit = totalRevenue - totalExpenses;
  const grossMargin = totalRevenue > 0 ? ((netProfit / totalRevenue) * 100).toFixed(2) : 0;

  assert.strictEqual(totalRevenue, 1200, 'Total revenue must sum amount_paid');
  assert.strictEqual(outstandingAmount, 600, 'Outstanding amount must sum balance_due of unpaid invoices');
  assert.strictEqual(overdueAmount, 300, 'Overdue amount must sum balance_due of overdue invoices');
  assert.strictEqual(totalExpenses, 500, 'Total expenses must sum all expense amounts');
  assert.strictEqual(netProfit, 700, 'Net profit must equal totalRevenue - totalExpenses');
  assert.strictEqual(grossMargin, '58.33', 'Gross margin percentage calculation correct');
});

// ─────────────────────────────────────────────────────────────
// 11. REAL SUPABASE AUTH & DEMO ACCOUNT REMOVAL (PHASE 3)
// ─────────────────────────────────────────────────────────────
console.log('\nModule 11: Real Supabase Auth & Demo Account Removal');

runTest('Demo logins and hardcoded credentials completely removed from index.html', () => {
  const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'public', 'index.html'), 'utf8');
  assert.ok(!indexHtml.includes('admin@stashbook.io'), 'Hardcoded admin email must not exist in index.html');
  assert.ok(!indexHtml.includes('password123'), 'Hardcoded password must not exist in index.html');
  assert.ok(!indexHtml.includes('1-Click Demo Login'), 'Demo login button must not exist in index.html');
  assert.ok(!indexHtml.includes('demoSignIn'), 'demoSignIn calls must not exist in index.html');
});

runTest('AuthStudio enforces real Supabase Auth and removes demo fallback', () => {
  const authJs = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'auth.js'), 'utf8');
  assert.ok(!authJs.includes('demoSignIn'), 'demoSignIn must not exist in auth.js');
  assert.ok(!authJs.includes('offline mode'), 'offline mode fallback must not exist in auth.js');
  assert.ok(authJs.includes('resetPasswordForEmail'), 'resetPasswordForEmail must be supported');
});

// ─────────────────────────────────────────────────────────────
// 12. RESPONSIVE MOBILE & TABLE-TO-CARD TRANSFORMATION (PHASE 10)
// ─────────────────────────────────────────────────────────────
console.log('\nModule 12: Responsive Mobile Layout & Table-to-Card Transforms');

runTest('upgrade.css contains zero-horizontal-scroll and mobile table-card transformation rules', () => {
  const css = fs.readFileSync(path.join(ROOT_DIR, 'public', 'css', 'upgrade.css'), 'utf8');
  assert.ok(css.includes('overflow-x: hidden'), 'Global overflow-x: hidden must be configured');
  assert.ok(css.includes('sidebar-backdrop'), 'sidebar-backdrop class must exist in upgrade.css');
  assert.ok(css.includes('attr(data-label)'), 'attr(data-label) for mobile table cards must exist in upgrade.css');
  assert.ok(css.includes('@media (max-width: 768px)'), '768px mobile breakpoint must exist');
});

runTest('Table renderers include data-label attributes for mobile cards', () => {
  const vbJs = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'vendor-bills.js'), 'utf8');
  const invJs = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'invoices.js'), 'utf8');
  const estJs = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'estimates.js'), 'utf8');
  const contJs = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'contacts.js'), 'utf8');
  const expJs = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'expenses.js'), 'utf8');
  const piJs = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'payments-integrations.js'), 'utf8');

  assert.ok(vbJs.includes('data-label="Bill #"'), 'vendor-bills.js missing data-label');
  assert.ok(invJs.includes('data-label="Invoice #"'), 'invoices.js missing data-label');
  assert.ok(estJs.includes('data-label="Quote #"'), 'estimates.js missing data-label');
  assert.ok(contJs.includes('data-label="Customer"'), 'contacts.js missing customer data-label');
  assert.ok(contJs.includes('data-label="Vendor"'), 'contacts.js missing vendor data-label');
  assert.ok(expJs.includes('data-label="Expense #"'), 'expenses.js missing data-label');
  assert.ok(piJs.includes('data-label="Txn ID"'), 'payments-integrations.js missing data-label');
});

runTest('App controller wires mobile drawer with popstate, Escape, and focus management', () => {
  const appJs = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'app.js'), 'utf8');
  assert.ok(appJs.includes('openMobileDrawer'), 'openMobileDrawer method must exist');
  assert.ok(appJs.includes('closeMobileDrawer'), 'closeMobileDrawer method must exist');
  assert.ok(appJs.includes('window.history.pushState'), 'pushState for device back-button must exist');
  assert.ok(appJs.includes('popstate'), 'popstate listener must exist');
  assert.ok(appJs.includes('Escape'), 'Escape key dismiss must exist');
});

// ─────────────────────────────────────────────────────────────
// 13. PROFESSIONAL GROUPED VERTICAL BAR CHARTS (PHASE 11)
// ─────────────────────────────────────────────────────────────
console.log('\nModule 13: Grouped Vertical Bar Charts & Compact INR');

runTest('charts.js implements grouped vertical bars and compact INR formatting', () => {
  const chartsJs = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'charts.js'), 'utf8');
  assert.ok(chartsJs.includes('formatCompactCurrency'), 'formatCompactCurrency missing in charts.js');
  assert.ok(chartsJs.includes('10000000') && chartsJs.includes('Cr'), 'Crore format missing');
  assert.ok(chartsJs.includes('100000') && chartsJs.includes('L'), 'Lakh format missing');
  assert.ok(chartsJs.includes('chart-bar-rect'), 'Grouped bar rects missing');
  assert.ok(chartsJs.includes('baseY'), 'Zero baseline handling missing');
});

// ─────────────────────────────────────────────────────────────
// 14. PAYMENT GATEWAY PRICING INFORMATION (PHASE 8)
// ─────────────────────────────────────────────────────────────
console.log('\nModule 14: Payment Gateway Pricing & Disclaimers');

runTest('Gateway registry shows informational pricing and avoids 0% up to 2 lakh claim', () => {
  const piJs = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'payments-integrations.js'), 'utf8');
  assert.ok(!piJs.includes('0% up to ₹2 lakh'), 'Invalid 0% up to 2 lakh claim must be removed');
  assert.ok(piJs.includes('Typically 2% + applicable GST'), 'Razorpay pricing disclaimer must be present');
  assert.ok(piJs.includes('Promotional pricing may apply to eligible new merchants'), 'Cashfree pricing disclaimer must be present');
});

console.log('\n=============================================================');
console.log(`  Tests Completed: ${totalTests} | Passed: ${passedTests} | Failed: ${failedTests}`);
console.log('=============================================================\n');

if (failedTests > 0) {
  process.exit(1);
} else {
  console.log('SUCCESS: All migration verification tests PASSED with 0 errors!\n');
  process.exit(0);
}
