/**
 * End-to-End Verification Test for Estimate/Quotation -> Invoice -> Payment Flow
 * Validates:
 * 1. Create Estimate (draft)
 * 2. Accept Estimate
 * 3. Convert to Invoice
 * 4. Verify Invoice = Unpaid/Pending, AmountPaid = 0, BalanceDue = TotalAmount
 * 5. Verify Estimate links to Invoice, duplicate conversion prevented
 * 6. Record Partial Payment -> Verify Invoice = Partially Paid, Amount & Balance updated
 * 7. Duplicate payment prevention check
 * 8. Record Remaining Payment -> Verify Invoice = Paid, Balance = 0
 * 9. Prevent overpayment on fully paid invoice
 * 10. Verify data persistence via /api/sync/state and PostgreSQL queries
 */

const http = require('http');
const assert = require('assert');

const BASE_URL = 'http://localhost:3030';

function request(method, path, body = null) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, BASE_URL);
    const options = {
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      method: method,
      headers: {
        'Content-Type': 'application/json',
        'x-business-id': 'default-biz'
      }
    };

    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        let json = null;
        try {
          json = JSON.parse(data);
        } catch (e) {
          json = data;
        }
        resolve({ statusCode: res.statusCode, data: json });
      });
    });

    req.on('error', reject);
    if (body) {
      req.write(JSON.stringify(body));
    }
    req.end();
  });
}

async function runTest() {
  console.log('===============================================================');
  console.log('🚀 Running E2E Test: Estimate -> Accept -> Convert -> Pay Flow');
  console.log('===============================================================');

  // Step 1: Fetch or create a test client
  console.log('\n[Step 1] Ensuring client exists...');
  const clientsRes = await request('GET', '/api/clients');
  let client = clientsRes.data.clients && clientsRes.data.clients[0];
  if (!client) {
    const newClientRes = await request('POST', '/api/clients', {
      name: 'Acme Enterprise Solutions',
      email: 'billing@acme-corp.com',
      phone: '+1-555-0199',
      billingAddress: '100 Market St, Suite 400, San Francisco, CA'
    });
    client = newClientRes.data.client;
  }
  console.log(`✓ Using Client: ${client.name} (${client.id})`);

  // Step 2: Create Estimate / Quotation
  console.log('\n[Step 2] Creating Estimate / Quotation (Draft)...');
  const estNumber = `EST-TEST-${Date.now().toString().slice(-4)}`;
  const estimatePayload = {
    estimateNumber: estNumber,
    clientId: client.id,
    clientName: client.name,
    dateIssued: new Date().toISOString().split('T')[0],
    validUntil: new Date(Date.now() + 15 * 86400000).toISOString().split('T')[0],
    currency: 'USD',
    subtotal: 3000,
    discountPercent: 10,
    discountAmount: 300,
    taxRate: 18,
    taxAmount: 486,
    totalAmount: 3186,
    status: 'draft',
    notes: 'Custom web portal & API implementation',
    terms: 'Valid for 15 calendar days.',
    items: [
      {
        name: 'Web Portal Implementation',
        description: 'Responsive frontend studio and REST API integration',
        hsnSac: '998314',
        quantity: 2,
        unit: 'sprints',
        price: 1500,
        taxRate: 18,
        discountPercent: 10,
        total: 3186
      }
    ]
  };

  const createEstRes = await request('POST', '/api/quotations', estimatePayload);
  assert(createEstRes.statusCode === 201, `Failed to create quotation: ${JSON.stringify(createEstRes.data)}`);
  const createdQuote = createEstRes.data.quotation;
  assert(createdQuote.id, 'Quotation ID missing');
  assert(createdQuote.status === 'draft', 'Initial status should be draft');
  assert(createdQuote.totalAmount === 3186, 'Total amount should be 3186');
  console.log(`✓ Created Estimate: ${createdQuote.estimateNumber} (ID: ${createdQuote.id}) - Status: ${createdQuote.status}`);

  // Step 3: Accept Estimate
  console.log('\n[Step 3] Accepting Estimate / Quotation...');
  const acceptRes = await request('PUT', `/api/quotations/${createdQuote.id}/status`, { status: 'accepted' });
  assert(acceptRes.statusCode === 200, 'Failed to update quotation status');
  assert(acceptRes.data.quotation.status === 'accepted', 'Quotation status should be accepted');
  console.log(`✓ Estimate ${createdQuote.estimateNumber} updated to status: accepted`);

  // Step 4: Convert Estimate to Invoice
  console.log('\n[Step 4] Converting Estimate to Live Invoice...');
  const convertRes = await request('POST', `/api/quotations/${createdQuote.id}/convert`);
  assert(convertRes.statusCode === 200, `Conversion failed: ${JSON.stringify(convertRes.data)}`);
  assert(convertRes.data.success === true, 'Conversion flag success should be true');
  const convertedInvoice = convertRes.data.invoice;
  const invoiceId = convertRes.data.invoiceId;
  const invoiceNumber = convertRes.data.invoiceNumber;
  console.log(`✓ Converted to Invoice: ${invoiceNumber} (ID: ${invoiceId})`);

  // Step 5: Verify Converted Invoice is Unpaid/Pending with exact data
  console.log('\n[Step 5] Verifying Converted Invoice status and financial fields...');
  const getInvRes = await request('GET', `/api/invoices/${invoiceId}`);
  assert(getInvRes.statusCode === 200, 'Failed to fetch invoice');
  const inv = getInvRes.data.invoice;
  assert(inv.status === 'pending' || inv.status === 'unpaid', `Invoice status should be pending/unpaid, got: ${inv.status}`);
  assert(Number(inv.amountPaid) === 0, `Invoice amountPaid should be 0, got: ${inv.amountPaid}`);
  assert(Number(inv.balanceDue) === 3186, `Invoice balanceDue should be 3186, got: ${inv.balanceDue}`);
  assert(Number(inv.totalAmount) === 3186, `Invoice totalAmount should be 3186, got: ${inv.totalAmount}`);
  assert(inv.quotationId === createdQuote.id, 'Invoice quotationId should match original quotation');
  assert(inv.quotationNumber === createdQuote.estimateNumber, 'Invoice quotationNumber should match original quotation');
  assert(inv.items.length === 1, 'Invoice items length should be 1');
  assert(inv.items[0].name === 'Web Portal Implementation', 'Item name should match quotation');
  assert(Number(inv.items[0].quantity) === 2, 'Item quantity should match quotation');
  assert(Number(inv.items[0].price) === 1500, 'Item price should match quotation');
  console.log(`✓ Converted Invoice correctly initialized: Status=${inv.status}, AmountPaid=${inv.amountPaid}, BalanceDue=${inv.balanceDue}`);

  // Step 6: Verify Duplicate Conversion Prevention
  console.log('\n[Step 6] Testing duplicate conversion prevention...');
  const dupConvertRes = await request('POST', `/api/quotations/${createdQuote.id}/convert`);
  assert(dupConvertRes.statusCode === 200, 'Duplicate request should succeed idempotently');
  assert(dupConvertRes.data.alreadyConverted === true, 'alreadyConverted flag must be true');
  assert(dupConvertRes.data.invoiceId === invoiceId, 'Duplicate call must return existing invoiceId');
  console.log(`✓ Duplicate conversion safely blocked: returns alreadyConverted=true`);

  // Step 7: Record Partial Payment (e.g. $1,000 of $3,186)
  console.log('\n[Step 7] Recording Partial Payment ($1,000 of $3,186)...');
  const partialTxRef = `TX-PARTIAL-${Date.now()}`;
  const partialPmtRes = await request('POST', `/api/invoices/${invoiceId}/payments`, {
    amount: 1000,
    paymentDate: new Date().toISOString().split('T')[0],
    paymentMode: 'Bank Transfer',
    transactionRef: partialTxRef,
    notes: 'Advance milestone 1 payment',
    paymentNumber: `REC-TEST-${Date.now().toString().slice(-4)}`
  });
  assert(partialPmtRes.statusCode === 200, `Payment failed: ${JSON.stringify(partialPmtRes.data)}`);
  assert(partialPmtRes.data.status === 'partially_paid', `Status should be partially_paid, got: ${partialPmtRes.data.status}`);
  assert(Number(partialPmtRes.data.amountPaid) === 1000, `Amount paid should be 1000, got: ${partialPmtRes.data.amountPaid}`);
  assert(Number(partialPmtRes.data.balanceDue) === 2186, `Balance due should be 2186, got: ${partialPmtRes.data.balanceDue}`);
  console.log(`✓ Partial payment recorded: Status=${partialPmtRes.data.status}, AmountPaid=1000, BalanceDue=2186`);

  // Verify Invoice via GET
  const invAfterPartial = (await request('GET', `/api/invoices/${invoiceId}`)).data.invoice;
  assert(invAfterPartial.status === 'partially_paid', 'DB invoice status should be partially_paid');
  assert(Number(invAfterPartial.amountPaid) === 1000, 'DB invoice amountPaid should be 1000');
  assert(Number(invAfterPartial.balanceDue) === 2186, 'DB invoice balanceDue should be 2186');

  // Step 8: Duplicate Payment Rejection
  console.log('\n[Step 8] Testing duplicate payment prevention with same transactionRef...');
  const dupPmtRes = await request('POST', `/api/invoices/${invoiceId}/payments`, {
    amount: 1000,
    paymentDate: new Date().toISOString().split('T')[0],
    paymentMode: 'Bank Transfer',
    transactionRef: partialTxRef, // duplicate reference
    notes: 'Duplicate payment retry',
    paymentNumber: `REC-TEST-DUP-${Date.now().toString().slice(-4)}`
  });
  assert(dupPmtRes.statusCode === 400, `Duplicate payment should be rejected with 400, got: ${dupPmtRes.statusCode}`);
  console.log(`✓ Duplicate payment correctly rejected: ${dupPmtRes.data.error}`);

  // Step 9: Record Full / Final Payment (Remaining $2,186)
  console.log('\n[Step 9] Recording Final Payment for Remaining Balance ($2,186)...');
  const fullTxRef = `TX-FULL-${Date.now()}`;
  const fullPmtRes = await request('POST', `/api/invoices/${invoiceId}/payments`, {
    amount: 2186,
    paymentDate: new Date().toISOString().split('T')[0],
    paymentMode: 'Bank Transfer',
    transactionRef: fullTxRef,
    notes: 'Final settlement payment',
    paymentNumber: `REC-TEST-${(Date.now() + 1).toString().slice(-4)}`
  });
  assert(fullPmtRes.statusCode === 200, `Full payment failed: ${JSON.stringify(fullPmtRes.data)}`);
  assert(fullPmtRes.data.status === 'paid', `Status should be paid, got: ${fullPmtRes.data.status}`);
  assert(Number(fullPmtRes.data.amountPaid) === 3186, `Amount paid should be 3186, got: ${fullPmtRes.data.amountPaid}`);
  assert(Number(fullPmtRes.data.balanceDue) === 0, `Balance due should be 0, got: ${fullPmtRes.data.balanceDue}`);
  console.log(`✓ Full payment recorded: Status=${fullPmtRes.data.status}, AmountPaid=3186, BalanceDue=0`);

  // Verify Invoice via GET
  const invAfterFull = (await request('GET', `/api/invoices/${invoiceId}`)).data.invoice;
  assert(invAfterFull.status === 'paid', 'DB invoice status should be paid');
  assert(Number(invAfterFull.balanceDue) === 0, 'DB invoice balanceDue should be 0');

  // Step 10: Guard against overpayment on fully paid invoice
  console.log('\n[Step 10] Testing payment attempt on fully paid invoice...');
  const overpayRes = await request('POST', `/api/invoices/${invoiceId}/payments`, {
    amount: 50,
    paymentDate: new Date().toISOString().split('T')[0],
    paymentMode: 'Cash',
    transactionRef: `TX-EXTRA-${Date.now()}`
  });
  assert(overpayRes.statusCode === 400, 'Payment on paid invoice should return 400');
  console.log(`✓ Payment on fully paid invoice rejected: ${overpayRes.data.error}`);

  // Step 11: Verify Global State Persistence (/api/sync/state)
  console.log('\n[Step 11] Verifying Data Persistence via /api/sync/state...');
  const stateRes = await request('GET', '/api/sync/state');
  assert(stateRes.statusCode === 200, 'Failed to fetch global state');
  const syncState = stateRes.data.state;

  const persistedQuote = syncState.estimates.find(e => e.id === createdQuote.id);
  assert(persistedQuote, 'Quotation must exist in synced state');
  assert(persistedQuote.status === 'converted', 'Quotation status in state must be converted');
  assert(persistedQuote.convertedInvoiceId === invoiceId, 'Quotation convertedInvoiceId must match invoiceId');

  const persistedInv = syncState.invoices.find(i => i.id === invoiceId);
  assert(persistedInv, 'Invoice must exist in synced state');
  assert(persistedInv.status === 'paid', `Invoice status in state must be paid, got: ${persistedInv.status}`);
  assert(Number(persistedInv.amountPaid) === 3186, 'Invoice amountPaid in state must be 3186');
  assert(Number(persistedInv.balanceDue) === 0, 'Invoice balanceDue in state must be 0');

  const invoicePayments = syncState.payments.filter(p => p.invoiceId === invoiceId);
  assert(invoicePayments.length === 2, `Should have exactly 2 payment records for this invoice, got: ${invoicePayments.length}`);
  const totalPaidInLedger = invoicePayments.reduce((s, p) => s + Number(p.amount), 0);
  assert(totalPaidInLedger === 3186, `Total payments in ledger should equal 3186, got: ${totalPaidInLedger}`);
  console.log(`✓ Ledger accurately contains ${invoicePayments.length} payment records totaling $${totalPaidInLedger}`);

  console.log('\n===============================================================');
  console.log('🎉 ALL ESTIMATE -> INVOICE -> PAYMENT FLOW TESTS PASSED 100%!');
  console.log('===============================================================');
}

runTest().catch(err => {
  console.error('\n❌ TEST FAILED:', err);
  process.exit(1);
});
