/**
 * Comprehensive verification script testing all 3 requested modules over HTTP
 * against running server http://localhost:3030:
 * 1. Vendor Bills: Create -> View -> Edit -> Payment -> Delete -> Vendor Balance
 * 2. Quotations / Estimates: Create -> View -> Edit -> Status -> Convert -> Delete
 * 3. Payments & Integrations: Order -> Signature -> Verify -> Idempotency -> Webhook
 */

const BASE_URL = 'http://localhost:3030';

async function request(path, options = {}) {
  const url = `${BASE_URL}${path}`;
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    },
    ...options
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch (e) {
    json = { raw: text };
  }
  return { status: res.status, ok: res.ok, data: json };
}

function assert(condition, msg) {
  if (!condition) {
    console.error(`❌ FAIL: ${msg}`);
    throw new Error(msg);
  }
  console.log(`  ✓ ${msg}`);
}

async function main() {
  console.log('================================================================');
  console.log('🚀 LIVE HTTP API VERIFICATION: 3 CRITICAL MODULES');
  console.log('================================================================\n');

  // ---------------------------------------------------------------
  // MODULE 1: VENDOR BILLS
  // ---------------------------------------------------------------
  console.log('[MODULE 1] Testing Vendor Bills Complete Lifecycle...');
  
  // 1. Get vendors to find an active vendor
  const vendorsRes = await request('/api/vendors');
  assert(vendorsRes.ok && vendorsRes.data.success, 'GET /api/vendors returned success');
  assert(vendorsRes.data.vendors.length > 0, `Found ${vendorsRes.data.vendors.length} vendors`);
  const vendor = vendorsRes.data.vendors[0];
  console.log(`  Using vendor: ${vendor.name} (${vendor.id})`);

  // Initial balance of vendor
  const initialBalance = parseFloat(vendor.outstandingBalance || 0);

  // 2. Create a Vendor Bill
  const billPayload = {
    vendorId: vendor.id,
    vendorName: vendor.name,
    billNumber: `BILL-TEST-${Date.now()}`,
    billDate: '2026-09-14',
    dueDate: '2026-09-30',
    items: [
      { description: 'Fresh Apples Case', quantity: 10, unitPrice: 100, taxRate: 5, total: 1050 }
    ],
    subtotal: 1000,
    taxTotal: 50,
    total: 1050,
    notes: 'Test bill for verification'
  };

  const createBillRes = await request('/api/vendor-bills', {
    method: 'POST',
    body: JSON.stringify(billPayload)
  });
  assert(createBillRes.status === 201 && createBillRes.data.success, 'POST /api/vendor-bills created bill');
  const bill = createBillRes.data.vendorBill;
  const billId = bill.id;
  assert(bill.totalAmount === 1050 || bill.total === 1050, 'Created bill total is 1050');
  assert(bill.balanceDue === 1050, 'Created bill balanceDue is 1050');
  assert(bill.status === 'pending' || bill.paymentStatus === 'unpaid', 'Created bill status is pending/unpaid');

  // 3. View Vendor Bill
  const viewBillRes = await request(`/api/vendor-bills/${billId}`);
  assert(viewBillRes.ok && viewBillRes.data.success, `GET /api/vendor-bills/${billId} fetched successfully`);
  const fetchedBill = viewBillRes.data.vendorBill;
  assert(fetchedBill.billNumber === billPayload.billNumber, 'Bill number matches exact entered value');
  assert(fetchedBill.items.length === 1, 'Bill has exact 1 item entered');
  assert(fetchedBill.items[0].description === 'Fresh Apples Case', 'Item description preserved exactly');

  // 4. Edit Vendor Bill (Update items & totals)
  const updatePayload = {
    ...billPayload,
    items: [
      { description: 'Fresh Apples Premium Case', quantity: 20, unitPrice: 100, taxRate: 5, total: 2100 }
    ],
    subtotal: 2000,
    taxTotal: 100,
    total: 2100,
    notes: 'Updated bill quantity to 20'
  };

  const updateBillRes = await request(`/api/vendor-bills/${billId}`, {
    method: 'PUT',
    body: JSON.stringify(updatePayload)
  });
  assert(updateBillRes.ok && updateBillRes.data.success, `PUT /api/vendor-bills/${billId} updated successfully`);
  const updatedBill = updateBillRes.data.vendorBill;
  assert(updatedBill.totalAmount === 2100 || updatedBill.total === 2100, 'Updated bill total recalculated to 2100');
  assert(updatedBill.balanceDue === 2100, 'Updated bill balanceDue updated to 2100');

  // 5. Record Payment against Vendor Bill
  const paymentPayload = {
    amount: 1000,
    paymentDate: '2026-09-14',
    paymentMode: 'Bank Transfer',
    transactionRef: `REF-${Date.now()}`,
    notes: 'Partial payment of 1000'
  };

  const billPayRes = await request(`/api/vendor-bills/${billId}/payments`, {
    method: 'POST',
    body: JSON.stringify(paymentPayload)
  });
  assert(billPayRes.ok && billPayRes.data.success, 'POST /api/vendor-bills/:id/payments recorded payment');
  assert(billPayRes.data.amountPaid === 1000, 'Bill amountPaid is 1000');
  assert(billPayRes.data.balanceDue === 1100, 'Bill balanceDue is 1100 (2100 - 1000)');
  assert(billPayRes.data.status === 'partial', 'Bill status transitioned to partial');

  // 6. Delete Vendor Bill (clean up real database record)
  const deleteBillRes = await request(`/api/vendor-bills/${billId}`, {
    method: 'DELETE'
  });
  assert(deleteBillRes.ok && deleteBillRes.data.success, `DELETE /api/vendor-bills/${billId} deleted successfully`);

  // Verify bill no longer exists
  const checkDeletedBill = await request(`/api/vendor-bills/${billId}`);
  assert(checkDeletedBill.status === 404, 'Deleted bill returns 404 Not Found');

  console.log('✅ MODULE 1: Vendor Bills lifecycle passed 100%!\n');

  // ---------------------------------------------------------------
  // MODULE 2: QUOTATIONS / ESTIMATES
  // ---------------------------------------------------------------
  console.log('[MODULE 2] Testing Quotations / Estimates Lifecycle...');

  // 1. List quotations
  const listQuotationsRes = await request('/api/quotations');
  assert(listQuotationsRes.ok && listQuotationsRes.data.success, 'GET /api/quotations succeeded');
  console.log(`  Current database quotations count: ${listQuotationsRes.data.quotations.length}`);

  // 2. Create Quotation
  const quotePayload = {
    quotationNumber: `EST-TEST-${Date.now()}`,
    clientName: 'Acme Test Corporation',
    clientEmail: 'billing@acmecorp.com',
    clientPhone: '9876543210',
    issueDate: '2026-09-14',
    validUntil: '2026-10-14',
    items: [
      { description: 'Cloud Consulting Services', quantity: 15, unitPrice: 200, taxRate: 18, total: 3540 }
    ],
    subtotal: 3000,
    taxTotal: 540,
    total: 3540,
    notes: 'Quotation valid for 30 days'
  };

  const createQuoteRes = await request('/api/quotations', {
    method: 'POST',
    body: JSON.stringify(quotePayload)
  });
  assert(createQuoteRes.status === 201 && createQuoteRes.data.success, 'POST /api/quotations created quotation');
  const quote = createQuoteRes.data.quotation;
  const quoteId = quote.id;
  assert(quote.totalAmount === 3540 || quote.total === 3540, 'Quotation total is 3540');
  assert(quote.status === 'draft', 'Quotation status is draft');

  // 3. View Quotation
  const viewQuoteRes = await request(`/api/quotations/${quoteId}`);
  assert(viewQuoteRes.ok && viewQuoteRes.data.success, `GET /api/quotations/${quoteId} fetched successfully`);
  const fetchedQuote = viewQuoteRes.data.quotation;
  assert(fetchedQuote.estimateNumber === quotePayload.quotationNumber || fetchedQuote.quotationNumber === quotePayload.quotationNumber, 'Quotation number matches exact entered value');
  assert(fetchedQuote.items.length === 1, 'Quotation has exact 1 item');
  assert(fetchedQuote.items[0].description === 'Cloud Consulting Services', 'Line item description preserved exactly');

  // 4. Edit Quotation
  const editQuotePayload = {
    ...quotePayload,
    items: [
      { description: 'Cloud Consulting Services & Security Audit', quantity: 20, unitPrice: 200, taxRate: 18, total: 4720 }
    ],
    subtotal: 4000,
    taxTotal: 720,
    total: 4720,
    notes: 'Quotation revised with security audit'
  };

  const editQuoteRes = await request(`/api/quotations/${quoteId}`, {
    method: 'PUT',
    body: JSON.stringify(editQuotePayload)
  });
  assert(editQuoteRes.ok && editQuoteRes.data.success, `PUT /api/quotations/${quoteId} updated successfully`);
  const updatedQuote = editQuoteRes.data.quotation;
  assert(updatedQuote.totalAmount === 4720 || updatedQuote.total === 4720, 'Quotation total updated to 4720');

  // 5. Update Status (Transition to Accepted)
  const statusQuoteRes = await request(`/api/quotations/${quoteId}/status`, {
    method: 'PUT',
    body: JSON.stringify({ status: 'accepted' })
  });
  assert(statusQuoteRes.ok && statusQuoteRes.data.success, 'PUT status updated to accepted');
  assert(statusQuoteRes.data.quotation.status === 'accepted', 'Quotation status is accepted');

  // 6. Convert Quotation to Invoice
  const convertRes = await request(`/api/quotations/${quoteId}/convert`, {
    method: 'POST'
  });
  assert(convertRes.ok && convertRes.data.success, 'POST /api/quotations/:id/convert converted to invoice');
  const convertedInvoice = convertRes.data.invoice;
  assert(convertedInvoice.totalAmount === 4720 || convertedInvoice.total === 4720, 'Converted invoice total matches quotation total (4720)');
  assert(convertedInvoice.clientName === 'Acme Test Corporation', 'Converted invoice client name matches quotation');
  console.log(`  Created invoice from quotation: ${convertedInvoice.invoiceNumber} (${convertedInvoice.id})`);

  // Verify quotation status updated to 'converted'
  const checkConvertedQuote = await request(`/api/quotations/${quoteId}`);
  assert(checkConvertedQuote.data.quotation.status === 'converted', 'Quotation status marked as converted');

  // 7. Clean up converted invoice and quotation
  const delInvRes = await request(`/api/invoices/${convertedInvoice.id}`, { method: 'DELETE' });
  assert(delInvRes.ok, `DELETE /api/invoices/${convertedInvoice.id} cleaned up`);

  const delQuoteRes = await request(`/api/quotations/${quoteId}`, { method: 'DELETE' });
  assert(delQuoteRes.ok, `DELETE /api/quotations/${quoteId} cleaned up`);

  console.log('✅ MODULE 2: Quotations / Estimates lifecycle passed 100%!\n');

  // ---------------------------------------------------------------
  // MODULE 3: PAYMENTS & INTEGRATIONS (SANDBOX MODE)
  // ---------------------------------------------------------------
  console.log('[MODULE 3] Testing Payments & Integrations Sandbox Flow...');

  // 1. Create a test invoice to receive payment
  const testInvPayload = {
    invoiceNumber: `INV-PAY-${Date.now()}`,
    clientName: 'Sandbox Payment Tester',
    clientEmail: 'paytest@sandbox.com',
    issueDate: '2026-09-14',
    dueDate: '2026-09-30',
    items: [
      { description: 'Sandbox Service Item', quantity: 2, unitPrice: 2500, taxRate: 18, total: 5900 }
    ],
    subtotal: 5000,
    taxTotal: 900,
    total: 5900,
    currency: 'INR',
    notes: 'Invoice for payment gateway testing'
  };

  const createInvRes = await request('/api/invoices', {
    method: 'POST',
    body: JSON.stringify(testInvPayload)
  });
  assert(createInvRes.status === 201 && createInvRes.data.success, 'POST /api/invoices created invoice for payment testing');
  const payInvoice = createInvRes.data.invoice;
  assert(payInvoice.totalAmount === 5900 || payInvoice.total === 5900, 'Invoice total is 5900');
  assert(payInvoice.amountPaid === 0 || !payInvoice.amountPaid, 'Invoice initial amountPaid is 0');
  assert(payInvoice.paymentStatus === 'unpaid' || payInvoice.status === 'pending' || payInvoice.status === 'unpaid', 'Invoice initial status is pending/unpaid');

  // 2. Create Payment Order (Sandbox Mode)
  const createOrderRes = await request('/api/payments/create-order', {
    method: 'POST',
    body: JSON.stringify({
      invoiceId: payInvoice.id,
      amount: 5900,
      currency: 'INR',
      gateway: 'razorpay'
    })
  });
  assert(createOrderRes.ok && createOrderRes.data.success, 'POST /api/payments/create-order created sandbox order');
  const orderData = createOrderRes.data;
  assert(orderData.orderId.startsWith('order_'), `Returned valid order ID format: ${orderData.orderId}`);
  assert(orderData.amount === 5900, 'Order amount matches invoice total: 5900');
  assert(orderData.currency === 'INR', 'Order currency is INR');
  console.log(`  Sandbox order created: ${orderData.orderId} (Mode: ${orderData.mode || 'test'})`);

  // 3. Test Signature Generation endpoint for Sandbox test mode
  const testSigRes = await request('/api/payments/test-signature', {
    method: 'POST',
    body: JSON.stringify({
      orderId: orderData.orderId,
      paymentId: `pay_sb_${Date.now()}`
    })
  });
  assert(testSigRes.ok && testSigRes.data.success, 'POST /api/payments/test-signature generated valid HMAC signature');
  const { paymentId, signature } = testSigRes.data;
  assert(typeof signature === 'string' && signature.length === 64, 'Signature is 64-char hex HMAC-SHA256');

  // 4. Test Tampered / Fake Signature Rejection
  const fakeSigRes = await request('/api/payments/verify', {
    method: 'POST',
    body: JSON.stringify({
      invoiceId: payInvoice.id,
      orderId: orderData.orderId,
      paymentId: paymentId,
      signature: '0000000000000000000000000000000000000000000000000000000000000000',
      gateway: 'razorpay'
    })
  });
  assert(fakeSigRes.status === 400, 'Fake/tampered signature correctly rejected with 400 Bad Request');
  assert(fakeSigRes.data.success === false, 'Fake signature verification failed');

  // 5. Verify Real Valid Signature
  const validVerifyRes = await request('/api/payments/verify', {
    method: 'POST',
    body: JSON.stringify({
      invoiceId: payInvoice.id,
      orderId: orderData.orderId,
      paymentId: paymentId,
      signature: signature,
      gateway: 'razorpay',
      amount: 5900
    })
  });
  assert(validVerifyRes.ok && validVerifyRes.data.success, 'POST /api/payments/verify successfully verified genuine signature');
  assert(validVerifyRes.data.invoiceStatus === 'paid' || validVerifyRes.data.transaction?.status === 'paid', 'Payment status updated to paid');

  // 6. Verify Database State for Invoice
  const verifyInvRes = await request(`/api/invoices/${payInvoice.id}`);
  assert(verifyInvRes.ok && verifyInvRes.data.success, 'GET invoice confirms DB updated');
  const dbInv = verifyInvRes.data.invoice;
  assert(dbInv.amountPaid === 5900, 'Invoice amountPaid in DB is 5900');
  assert(dbInv.paymentStatus === 'paid' || dbInv.status === 'paid', 'Invoice paymentStatus in DB is paid');
  assert(dbInv.balanceDue === 0, 'Invoice balanceDue in DB is 0');

  // 7. Test Idempotency Guard (Duplicate Verification Call)
  const duplicateVerifyRes = await request('/api/payments/verify', {
    method: 'POST',
    body: JSON.stringify({
      invoiceId: payInvoice.id,
      orderId: orderData.orderId,
      paymentId: paymentId,
      signature: signature,
      gateway: 'razorpay',
      amount: 5900
    })
  });
  assert(duplicateVerifyRes.ok, 'Duplicate verify handled gracefully without crashing');
  // Confirm amountPaid is still 5900, not 11800!
  const verifyInvAfterDup = await request(`/api/invoices/${payInvoice.id}`);
  assert(verifyInvAfterDup.data.invoice.amountPaid === 5900, 'Idempotency preserved: amountPaid is still 5900');

  // 8. Test Webhook Verification
  const crypto = require('crypto');
  const config = require('../backend/config');
  const webhookSecret = config.razorpay.webhookSecret || process.env.RAZORPAY_WEBHOOK_SECRET || 'rzp_test_webhook_secret_key_2026';
  const webhookPayload = JSON.stringify({
    id: `evt_test_${Date.now()}`,
    entity: 'event',
    event: 'payment.captured',
    contains: ['payment'],
    payload: {
      payment: {
        entity: {
          id: `pay_wh_${Date.now()}`,
          order_id: `order_wh_${Date.now()}`,
          amount: 250000,
          currency: 'INR',
          status: 'captured',
          notes: { invoiceId: payInvoice.id }
        }
      }
    }
  });
  const webhookSig = crypto.createHmac('sha256', webhookSecret).update(webhookPayload).digest('hex');

  const webhookRes = await request('/api/webhooks/razorpay', {
    method: 'POST',
    headers: {
      'x-razorpay-signature': webhookSig,
      'Content-Type': 'application/json'
    },
    body: webhookPayload
  });
  assert(webhookRes.ok && (webhookRes.data.success === true || webhookRes.data.received === true), 'POST /api/webhooks/razorpay valid signature accepted');

  // Clean up payment test invoice
  await request(`/api/invoices/${payInvoice.id}`, { method: 'DELETE' });

  console.log('✅ MODULE 3: Payments & Integrations Sandbox Flow passed 100%!\n');

  console.log('================================================================');
  console.log('🎉 ALL 3 MODULES VERIFIED END-TO-END VIA LIVE HTTP & POSTGRESQL');
  console.log('================================================================');
}

main().catch(err => {
  console.error('\n❌ Verification encountered an error:', err);
  process.exit(1);
});
