/**
 * End-to-end Verification for StashBook Send & Share Functionality
 */

const http = require('http');
const WhatsAppService = require('./services/communication/WhatsAppService');
const EmailService = require('./services/communication/EmailService');
const db = require('./db');

function makeRequest(path, method = 'GET', body = null) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const req = http.request({
      hostname: 'localhost',
      port: 3030,
      path: path,
      method: method,
      headers: {
        'Content-Type': 'application/json',
        ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {})
      }
    }, (res) => {
      let responseBody = '';
      res.on('data', chunk => responseBody += chunk);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, data: JSON.parse(responseBody) });
        } catch (e) {
          resolve({ status: res.statusCode, raw: responseBody });
        }
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

async function runTests() {
  console.log('========================================================');
  console.log('🧪 TESTING STASHBOOK SEND & SHARE WORKFLOWS');
  console.log('========================================================\n');

  let passed = 0;
  let failed = 0;

  function assert(cond, desc) {
    if (cond) {
      console.log(`✅ ${desc}`);
      passed++;
    } else {
      console.error(`❌ FAILED: ${desc}`);
      failed++;
    }
  }

  // ─── 1. RECIPIENT VALIDATION TESTS ─────────────────────────────────────────
  console.log('--- 1. Recipient Phone & Email Validation ---');
  
  const norm1 = WhatsAppService.normalizePhone('9876543210');
  assert(norm1.valid && norm1.phone === '+919876543210' && norm1.cleanDigits === '919876543210', 'Normalizes Indian 10-digit 9876543210 to +919876543210');

  const norm2 = WhatsAppService.normalizePhone('09876543210');
  assert(norm2.valid && norm2.phone === '+919876543210', 'Normalizes 0-prefixed Indian number 09876543210 to +919876543210');

  const norm3 = WhatsAppService.normalizePhone('919876543210');
  assert(norm3.valid && norm3.phone === '+919876543210', 'Normalizes 91-prefixed Indian number 919876543210 to +919876543210');

  const norm4 = WhatsAppService.normalizePhone('+14155552671');
  assert(norm4.valid && norm4.phone === '+14155552671', 'Preserves international number +14155552671 intact');

  const norm5 = WhatsAppService.normalizePhone('+44 7911 123456');
  assert(norm5.valid && norm5.phone === '+447911123456', 'Preserves UK number +44 7911 123456 with spaces normalized');

  const norm6 = WhatsAppService.normalizePhone('1234');
  assert(!norm6.valid, 'Correctly rejects invalid short phone number');

  const email1 = EmailService.validateEmail('customer@example.com');
  assert(email1 === true, 'Validates standard email customer@example.com');

  const email2 = EmailService.validateEmail('invalid-email-string');
  assert(email2 === false, 'Rejects invalid email format');

  // ─── 2. INVOICE SENDING (WHATSAPP & EMAIL) ──────────────────────────────────
  console.log('\n--- 2. Existing Invoice Send Workflows ---');
  
  // Fetch a real invoice from DB
  const invRes = await db.query('SELECT * FROM invoices LIMIT 1');
  const invoice = invRes.rows[0] || { id: 'INV-TEST-1', invoice_number: 'INV-2026-001' };
  const invNum = invoice.invoice_number || invoice.invoiceNumber || 'INV-2026-001';

  // 2a. Invoice WhatsApp Web dispatch
  const waWebRes = await makeRequest('/api/communication/whatsapp/send', 'POST', {
    phone: '9876543210',
    message: `Here is your invoice ${invNum}`,
    invoiceId: invoice.id,
    type: 'Invoice',
    openWeb: true
  });
  assert(waWebRes.status === 200 && waWebRes.data.success && waWebRes.data.openedViaWeb, 'Invoice WhatsApp Web returns openedViaWeb flag');
  assert(waWebRes.data.message === 'WhatsApp opened. Please press Send in WhatsApp to deliver the message.', 'Invoice WhatsApp Web has accurate non-fake instruction message');
  assert(waWebRes.data.waUrl.includes('919876543210'), 'Invoice WhatsApp Web URL contains normalized phone number');

  // 2b. Invoice WhatsApp unconfigured/sandbox direct send check
  const waDirectRes = await makeRequest('/api/communication/whatsapp/send', 'POST', {
    phone: '9876543210',
    message: `Here is your invoice ${invNum}`,
    invoiceId: invoice.id,
    type: 'Invoice'
  });
  assert(waDirectRes.data.notConfigured === true || waDirectRes.data.success === true, 'Invoice WhatsApp handles unconfigured vs configured cleanly without fake success');
  if (waDirectRes.data.notConfigured) {
    assert(waDirectRes.data.error.includes('WhatsApp integration is not configured'), 'Returns exact unconfigured message');
  }

  // 2c. Invoice Email direct send check
  const emailRes = await makeRequest('/api/communication/email/send', 'POST', {
    to: 'client@example.com',
    subject: `Invoice ${invNum} from StashBook`,
    text: `Invoice details for ${invNum}`,
    invoiceId: invoice.id,
    type: 'Invoice'
  });
  assert(emailRes.data.notConfigured === true || emailRes.data.success === true, 'Invoice Email handles unconfigured vs configured cleanly without fake success');
  if (emailRes.data.notConfigured) {
    assert(emailRes.data.error.includes('Email integration is not configured'), 'Returns exact email unconfigured message');
  }

  // ─── 3. QUOTATION SENDING (WHATSAPP & EMAIL) ────────────────────────────────
  console.log('\n--- 3. Existing Quotation Send Workflows ---');

  const quoteRes = await db.query('SELECT * FROM quotations LIMIT 1');
  const quote = quoteRes.rows[0] || { id: 'EST-TEST-1', estimate_number: 'EST-2026-001' };
  const quoteNum = quote.estimate_number || quote.estimateNumber || 'EST-2026-001';

  const quoteWaWeb = await makeRequest('/api/communication/whatsapp/send', 'POST', {
    phone: '+91 98765 43210',
    message: `Here is quotation ${quoteNum}`,
    quotationId: quote.id,
    type: 'Quotation',
    openWeb: true
  });
  assert(quoteWaWeb.status === 200 && quoteWaWeb.data.openedViaWeb, 'Quotation WhatsApp Web returns openedViaWeb flag');

  const quoteEmail = await makeRequest('/api/communication/email/send', 'POST', {
    to: 'prospect@example.com',
    subject: `Quotation ${quoteNum} from StashBook`,
    text: `Quotation proposal for ${quoteNum}`,
    quotationId: quote.id,
    type: 'Quotation'
  });
  assert(quoteEmail.data.notConfigured === true || quoteEmail.data.success === true, 'Quotation Email handles integration cleanly');

  // ─── 4. PAYMENT RECEIPT SENDING (WHATSAPP & EMAIL) ─────────────────────────
  console.log('\n--- 4. Existing Payment Receipt Send Workflows ---');

  const payRes = await db.query('SELECT * FROM payments LIMIT 1');
  const payment = payRes.rows[0] || { id: 'PAY-TEST-1', payment_number: 'PAY-2026-001' };
  const payNum = payment.payment_number || payment.paymentNumber || 'PAY-2026-001';

  const payWaWeb = await makeRequest('/api/communication/whatsapp/send', 'POST', {
    phone: '9876543210',
    message: `Payment receipt for ${payNum}`,
    paymentId: payment.id,
    type: 'Payment Receipt',
    openWeb: true
  });
  assert(payWaWeb.status === 200 && payWaWeb.data.openedViaWeb, 'Payment Receipt WhatsApp Web returns openedViaWeb flag');

  const payEmail = await makeRequest('/api/communication/email/send', 'POST', {
    to: 'customer@fruitshop.com',
    subject: `Payment Receipt ${payNum}`,
    text: `Your payment receipt ${payNum}`,
    paymentId: payment.id,
    type: 'Payment Receipt'
  });
  assert(payEmail.data.notConfigured === true || payEmail.data.success === true, 'Payment Receipt Email handles integration cleanly');

  // ─── 5. VENDOR BILL SENDING (WHATSAPP & EMAIL) ──────────────────────────────
  console.log('\n--- 5. Existing Vendor Bill Send Workflows ---');

  const billRes = await db.query('SELECT * FROM vendor_bills LIMIT 1');
  const bill = billRes.rows[0] || { id: 'BILL-TEST-1', bill_number: 'BILL-2026-001' };
  const billNum = bill.bill_number || bill.billNumber || 'BILL-2026-001';

  const billWaWeb = await makeRequest('/api/communication/whatsapp/send', 'POST', {
    phone: '9876543210',
    message: `Vendor bill details for ${billNum}`,
    billId: bill.id,
    type: 'Vendor Bill',
    openWeb: true
  });
  assert(billWaWeb.status === 200 && billWaWeb.data.openedViaWeb, 'Vendor Bill WhatsApp Web returns openedViaWeb flag');

  const billEmail = await makeRequest('/api/communication/email/send', 'POST', {
    to: 'supplier@fruits.com',
    subject: `Vendor Bill ${billNum}`,
    text: `Vendor bill confirmation ${billNum}`,
    billId: bill.id,
    type: 'Vendor Bill'
  });
  assert(billEmail.data.notConfigured === true || billEmail.data.success === true, 'Vendor Bill Email handles integration cleanly');

  // ─── 6. DATABASE COMMUNICATIONS LOG VERIFICATION ──────────────────────────
  console.log('\n--- 6. PostgreSQL Communications Table Logs ---');

  const logsRes = await db.query('SELECT * FROM communications ORDER BY timestamp DESC LIMIT 10');
  assert(logsRes.rows.length > 0, `Found ${logsRes.rows.length} records in PostgreSQL communications table`);

  const hasWaWebLog = logsRes.rows.some(r => r.channel === 'whatsapp' && r.status === 'opened_via_web');
  assert(hasWaWebLog, 'Verified WhatsApp opened_via_web status is logged in PostgreSQL');

  const hasEmailLog = logsRes.rows.some(r => r.channel === 'email');
  assert(hasEmailLog, 'Verified Email communication is logged in PostgreSQL');

  console.log(`\n========================================================`);
  console.log(`SUMMARY: ${passed} PASSED, ${failed} FAILED`);
  console.log(`========================================================`);

  await db.pool.end();
  process.exit(failed > 0 ? 1 : 0);
}

runTests().catch(err => {
  console.error('Test execution error:', err);
  process.exit(1);
});
