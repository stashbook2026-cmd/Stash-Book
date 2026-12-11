// scripts/test-payment-flow-comprehensive.js
// Automated verification for StashBook payment fixes

const crypto = require('crypto');
const config = require('../backend/config');
const db = require('../backend/db');
const paymentService = require('../backend/services/payment/PaymentService');

async function runTests() {
  console.log('================================================================');
  console.log('🧪 STASHBOOK PAYMENT PROCESSING VERIFICATION SUITE');
  console.log('================================================================\n');

  let passed = 0;
  let failed = 0;

  function assert(condition, message) {
    if (condition) {
      console.log(`✅ PASS: ${message}`);
      passed++;
    } else {
      console.error(`❌ FAIL: ${message}`);
      failed++;
      throw new Error(`Assertion failed: ${message}`);
    }
  }

  try {
    // -------------------------------------------------------------
    // Test 1: Environment Variables Validation
    // -------------------------------------------------------------
    console.log('[Test 1] Validating required environment variables on startup...');
    const validation = config.validateEnv();
    assert(validation.isValid === true, 'validateEnv() returns isValid=true');
    assert(validation.statusReport.length === 9, 'All 9 required environment variables checked');
    
    // Ensure no secrets leaked in validateEnv or getPublicConfig
    const publicConf = JSON.stringify(config.getPublicConfig());
    assert(!publicConf.includes(config.razorpay.keySecret), 'Razorpay keySecret not in public config');
    assert(!publicConf.includes(config.cashfree.secretKey), 'Cashfree secretKey not in public config');
    assert(!publicConf.includes(config.razorpay.webhookSecret), 'Razorpay webhookSecret not in public config');

    // -------------------------------------------------------------
    // Test 2: Database Connectivity
    // -------------------------------------------------------------
    console.log('\n[Test 2] Verifying PostgreSQL database connection & tables...');
    const dbTest = await db.query('SELECT current_database(), now()');
    assert(dbTest.rows.length > 0, `Connected to PostgreSQL database: ${dbTest.rows[0].current_database}`);

    // Fetch default business id if available
    const bizRow = await db.query('SELECT id FROM businesses LIMIT 1');
    const bizId = bizRow.rows[0] ? bizRow.rows[0].id : null;

    // Clean up or ensure test invoice exists
    const testInvId = 'INV-TEST-VERIFY-001';
    await db.query('DELETE FROM payments WHERE invoice_id = $1', [testInvId]);
    await db.query('DELETE FROM payment_transactions WHERE invoice_id = $1', [testInvId]);
    await db.query('DELETE FROM invoices WHERE id = $1', [testInvId]);

    // Insert test invoice with total 10,000 INR
    await db.query(`
      INSERT INTO invoices (id, invoice_number, business_id, client_id, total_amount, amount_paid, balance_due, status, date_issued, due_date)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CURRENT_DATE, CURRENT_DATE + 30)
    `, [testInvId, 'INV-2026-V001', bizId, null, 10000.00, 0.00, 10000.00, 'unpaid']);
    console.log('✅ Created fresh test invoice: total 10,000 INR, unpaid');

    // -------------------------------------------------------------
    // Test 3: Razorpay HMAC Signature Verification (Valid vs Invalid)
    // -------------------------------------------------------------
    console.log('\n[Test 3] Testing Razorpay HMAC-SHA256 signature verification & timingSafeEqual...');
    const orderId = 'order_test_' + Date.now();
    const paymentId = 'pay_test_' + Date.now();
    const validSignature = crypto
      .createHmac('sha256', config.razorpay.keySecret)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');

    // Register test order in payment_transactions table
    const txnId1 = 'TXN-TEST-' + Date.now();
    await db.query(`
      INSERT INTO payment_transactions (id, business_id, order_id, invoice_id, amount, currency, gateway, status)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
    `, [txnId1, bizId, orderId, testInvId, 4000.00, 'INR', 'razorpay', 'pending']);

    // 3.1: Test Tampered Signature Rejection
    console.log('Testing tampered signature rejection...');
    const tamperedRes = await paymentService.verifyPayment({
      gateway: 'razorpay',
      razorpay_order_id: orderId,
      razorpay_payment_id: paymentId,
      razorpay_signature: 'tampered_invalid_signature_hash_xyz'
    });
    assert(tamperedRes.success === false, 'Tampered signature rejected');
    assert(tamperedRes.error.toLowerCase().includes('signature'), 'Error states invalid payment signature');

    // Verify invoice NOT marked paid
    const invCheck1 = await db.query('SELECT status, amount_paid, balance_due FROM invoices WHERE id = $1', [testInvId]);
    assert(invCheck1.rows[0].status === 'unpaid', 'Invoice remains unpaid after signature failure');
    assert(Number(invCheck1.rows[0].amount_paid) === 0, 'Invoice amount_paid remains 0 after signature failure');

    // 3.2: Test Valid Signature & Partial Payment Settlement inside atomic transaction
    console.log('\n[Test 4] Testing Valid Signature & Atomic Partial Payment (4,000 of 10,000)...');
    const validRes = await paymentService.verifyPayment({
      gateway: 'razorpay',
      razorpay_order_id: orderId,
      razorpay_payment_id: paymentId,
      razorpay_signature: validSignature
    });
    assert(validRes.success === true, 'Valid signature accepted');
    assert(validRes.isPartial === true, 'Partial payment correctly flagged');
    assert(validRes.invoiceStatus === 'partially_paid', 'Invoice status updated to partially_paid');
    assert(validRes.remainingBalance === 6000, 'Remaining balance is 6,000 INR');

    // Verify in PostgreSQL directly
    const invCheck2 = await db.query('SELECT status, amount_paid, balance_due FROM invoices WHERE id = $1', [testInvId]);
    assert(invCheck2.rows[0].status === 'partially_paid', 'DB: Invoice status is partially_paid');
    assert(Number(invCheck2.rows[0].amount_paid) === 4000, 'DB: Invoice amount_paid is 4,000');
    assert(Number(invCheck2.rows[0].balance_due) === 6000, 'DB: Invoice balance_due is 6,000');

    // Check payment_transactions table
    const txCheck = await db.query('SELECT status, payment_id FROM payment_transactions WHERE order_id = $1', [orderId]);
    assert(txCheck.rows[0].status === 'paid', 'DB: payment_transactions status is paid');
    assert(txCheck.rows[0].payment_id === paymentId, 'DB: payment_id correctly saved');

    // Check payments table
    const pmtCheck = await db.query('SELECT amount FROM payments WHERE invoice_id = $1 AND transaction_ref = $2', [testInvId, paymentId]);
    assert(pmtCheck.rows.length === 1 && Number(pmtCheck.rows[0].amount) === 4000, 'DB: payments table has entry of 4,000');

    // -------------------------------------------------------------
    // Test 5: Idempotency & Duplicate Callback Handling
    // -------------------------------------------------------------
    console.log('\n[Test 5] Testing Idempotency Guard (Duplicate payment callback)...');
    const dupRes = await paymentService.verifyPayment({
      gateway: 'razorpay',
      razorpay_order_id: orderId,
      razorpay_payment_id: paymentId,
      razorpay_signature: validSignature
    });
    assert(dupRes.success === true && dupRes.duplicate === true, 'Duplicate payment callback recognized and prevented');

    // Verify invoice amount_paid was NOT double-counted
    const invCheck3 = await db.query('SELECT amount_paid, balance_due FROM invoices WHERE id = $1', [testInvId]);
    assert(Number(invCheck3.rows[0].amount_paid) === 4000, 'DB: amount_paid not duplicated (still 4,000)');

    // -------------------------------------------------------------
    // Test 6: Full Settlement Payment (Remaining 6,000)
    // -------------------------------------------------------------
    console.log('\n[Test 6] Testing Second Transaction Completing Full Payment (6,000 INR)...');
    const orderId2 = 'order_test2_' + Date.now();
    const paymentId2 = 'pay_test2_' + Date.now();
    const validSignature2 = crypto
      .createHmac('sha256', config.razorpay.keySecret)
      .update(`${orderId2}|${paymentId2}`)
      .digest('hex');

    const txnId2 = 'TXN-TEST-' + Date.now();
    await db.query(`
      INSERT INTO payment_transactions (id, business_id, order_id, invoice_id, amount, currency, gateway, status)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
    `, [txnId2, bizId, orderId2, testInvId, 6000.00, 'INR', 'razorpay', 'pending']);

    const fullRes = await paymentService.verifyPayment({
      gateway: 'razorpay',
      razorpay_order_id: orderId2,
      razorpay_payment_id: paymentId2,
      razorpay_signature: validSignature2
    });
    assert(fullRes.success === true, 'Full payment verified');
    assert(fullRes.isPartial === false, 'Marked as not partial (fully paid)');
    assert(fullRes.invoiceStatus === 'paid', 'Status returned is paid');
    assert(fullRes.remainingBalance === 0, 'Remaining balance is 0');

    // Direct DB confirmation
    const invCheck4 = await db.query('SELECT status, amount_paid, balance_due FROM invoices WHERE id = $1', [testInvId]);
    assert(invCheck4.rows[0].status === 'paid', 'DB: Invoice status is now fully paid');
    assert(Number(invCheck4.rows[0].amount_paid) === 10000, 'DB: Invoice total amount_paid is 10,000');
    assert(Number(invCheck4.rows[0].balance_due) === 0, 'DB: Invoice balance_due is 0');

    // -------------------------------------------------------------
    // Test 7: Cashfree Webhook Signature Verification
    // -------------------------------------------------------------
    console.log('\n[Test 7] Testing Cashfree Webhook Signature & Raw Body Verification...');
    const cashfreeProvider = paymentService.getProvider('cashfree');
    const ts = Math.floor(Date.now() / 1000).toString();
    const rawBody = JSON.stringify({
      data: {
        order: { order_id: 'cf_order_test_999', order_amount: 5000 },
        payment: { cf_payment_id: 'cf_pay_999', payment_status: 'SUCCESS', payment_amount: 5000 }
      },
      type: 'PAYMENT_SUCCESS_WEBHOOK'
    });

    const cfSignedPayload = Buffer.concat([Buffer.from(ts, 'utf8'), Buffer.from(rawBody, 'utf8')]);
    const validCfSig = crypto
      .createHmac('sha256', config.cashfree.webhookSecret)
      .update(cfSignedPayload)
      .digest('base64');

    const cfVerifyPass = cashfreeProvider.verifyWebhookSignature({
      signature: validCfSig,
      rawBody: rawBody,
      timestamp: ts
    });
    assert(cfVerifyPass === true, 'Cashfree valid webhook signature verified');

    const cfVerifyFail = cashfreeProvider.verifyWebhookSignature({
      signature: 'invalid_cashfree_signature_base64',
      rawBody: rawBody,
      timestamp: ts
    });
    assert(cfVerifyFail === false, 'Cashfree tampered webhook signature rejected');

    // -------------------------------------------------------------
    // Test 8: Failed / Cancelled Payment Handling
    // -------------------------------------------------------------
    console.log('\n[Test 8] Testing Failed / Cancelled Payment Handling...');
    const testInvFail = 'INV-TEST-FAIL-001';
    await db.query('DELETE FROM payments WHERE invoice_id = $1', [testInvFail]);
    await db.query('DELETE FROM payment_transactions WHERE invoice_id = $1', [testInvFail]);
    await db.query('DELETE FROM invoices WHERE id = $1', [testInvFail]);

    await db.query(`
      INSERT INTO invoices (id, invoice_number, business_id, client_id, total_amount, amount_paid, balance_due, status, date_issued, due_date)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CURRENT_DATE, CURRENT_DATE + 30)
    `, [testInvFail, 'INV-2026-F001', bizId, null, 5000.00, 0.00, 5000.00, 'unpaid']);

    // Simulate signed failed payment webhook
    const failPayload = JSON.stringify({
      id: 'evt_rzp_fail_' + Date.now(),
      event: 'payment.failed',
      payload: {
        payment: {
          entity: {
            id: 'pay_failed_123',
            order_id: 'order_failed_123',
            amount: 500000,
            status: 'failed',
            notes: { invoiceId: testInvFail }
          }
        }
      }
    });
    const failSig = crypto.createHmac('sha256', config.razorpay.webhookSecret).update(failPayload).digest('hex');

    const failWebhookRes = await paymentService.handleWebhook('razorpay', {
      rawBody: failPayload,
      signature: failSig,
      headers: { 'x-razorpay-signature': failSig },
      body: JSON.parse(failPayload)
    });
    assert(failWebhookRes.success === true, 'Failed payment webhook processed successfully');

    const invCheckFail = await db.query('SELECT status, amount_paid, balance_due FROM invoices WHERE id = $1', [testInvFail]);
    assert(invCheckFail.rows[0].status === 'unpaid', 'Failed payment does NOT mark invoice as paid');
    assert(Number(invCheckFail.rows[0].amount_paid) === 0, 'Failed payment does NOT increment amount_paid');

    // -------------------------------------------------------------
    // Test 9: Provider API Credentials & Live/Sandbox Connectivity
    // -------------------------------------------------------------
    console.log('\n[Test 9] Testing Provider Gateway Credentials & Connection API...');
    const rzpConn = await paymentService.getProvider('razorpay').testConnection();
    console.log('Razorpay Connection Status:', rzpConn.message, `(Mode: ${rzpConn.mode || config.razorpay.mode})`);
    
    const cfConn = await paymentService.getProvider('cashfree').testConnection();
    console.log('Cashfree Connection Status:', cfConn.message, `(Env: ${cfConn.env || config.cashfree.env})`);

    // Clean up test data
    await db.query('DELETE FROM payments WHERE invoice_id IN ($1, $2)', [testInvId, testInvFail]);
    await db.query('DELETE FROM payment_transactions WHERE invoice_id IN ($1, $2)', [testInvId, testInvFail]);
    await db.query('DELETE FROM invoices WHERE id IN ($1, $2)', [testInvId, testInvFail]);

    console.log('\n================================================================');
    console.log(`🎉 ALL ${passed} VERIFICATION CHECKS PASSED SUCCESSFULLY! (0 Failures)`);
    console.log('================================================================');

    await db.pool.end();
    return;
  } catch (err) {
    console.error('\n❌ TEST SUITE RUNNER FAILED:', err.message);
    try { await db.pool.end(); } catch (e) {}
    process.exit(1);
  }
}

runTests();
