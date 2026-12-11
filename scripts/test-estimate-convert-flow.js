/**
 * Automated end-to-end verification for Estimate -> Send -> Convert to Invoice
 * Requirements:
 * - Use only actual entered data
 * - Save in PostgreSQL
 * - Keep original Estimate
 * - Link Invoice to Estimate
 * - Prevent duplicate conversion
 * - Do not automatically convert on send
 * - Verify persistence after refresh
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
  console.log('🧪 VERIFYING ESTIMATE -> SEND -> CONVERT TO INVOICE LIFECYCLE');
  console.log('================================================================\n');

  // Step 1: Create Estimate
  console.log('[Step 1] Creating a real Estimate with line items...');
  const estimatePayload = {
    estimateNumber: `EST-CONV-${Date.now()}`,
    clientName: 'Alpha Tech Solutions',
    clientEmail: 'billing@alphatech.io',
    clientPhone: '9876543210',
    dateIssued: '2026-09-14',
    validUntil: '2026-10-14',
    items: [
      { name: 'Full-Stack Architecture Consulting', description: 'System Design & Code Review', quantity: 10, unitPrice: 350, taxRate: 18, total: 4130 },
      { name: 'Database Optimization', description: 'PostgreSQL Indexing & Partitioning', quantity: 5, unitPrice: 200, taxRate: 18, total: 1180 }
    ],
    notes: 'Quotation valid for 30 calendar days.',
    terms: 'Payment due within 14 days of invoice.'
  };

  const createRes = await request('/api/quotations', {
    method: 'POST',
    body: JSON.stringify(estimatePayload)
  });
  assert(createRes.status === 201 && createRes.data.success, 'Quotation created successfully');
  const createdQuote = createRes.data.quotation;
  const quoteId = createdQuote.id;
  assert(createdQuote.status === 'draft', 'Initial quotation status is "draft"');
  assert(createdQuote.totalAmount === 5310, `Total amount calculated accurately: ${createdQuote.totalAmount} (expected 5310)`);
  assert(createdQuote.items.length === 2, '2 line items preserved exactly');

  // Step 2: Send Estimate
  console.log('\n[Step 2] Sending the Estimate (transition to "sent")...');
  // Send should NOT automatically convert to invoice
  const sendRes = await request(`/api/quotations/${quoteId}/status`, {
    method: 'PUT',
    body: JSON.stringify({ status: 'sent' })
  });
  assert(sendRes.ok && sendRes.data.success, 'Quotation status updated to "sent"');
  assert(sendRes.data.quotation.status === 'sent', 'Quotation status confirmed as "sent"');
  assert(!sendRes.data.quotation.convertedInvoiceId, 'Quotation was NOT automatically converted to invoice on send');

  // Verify in PostgreSQL that quotation is still an estimate and NOT converted
  const checkSentQuote = await request(`/api/quotations/${quoteId}`);
  assert(checkSentQuote.data.quotation.status === 'sent', 'Status in database is "sent"');
  assert(!checkSentQuote.data.quotation.convertedInvoiceId, 'No invoice link exists yet');

  // Customer accepts the estimate
  console.log('\n[Step 2b] Customer accepts the Estimate (transition to "accepted")...');
  const acceptRes = await request(`/api/quotations/${quoteId}/status`, {
    method: 'PUT',
    body: JSON.stringify({ status: 'accepted' })
  });
  assert(acceptRes.status === 200 && acceptRes.data.success, 'Quotation status updated to "accepted"');

  // Step 3: Convert to Invoice
  console.log('\n[Step 3] Converting the accepted Estimate to Invoice...');
  const convertRes = await request(`/api/quotations/${quoteId}/convert`, {
    method: 'POST'
  });
  assert(convertRes.status === 200 && convertRes.data.success, 'POST /api/quotations/:id/convert succeeded');
  const convInvoice = convertRes.data.invoice;
  const convInvoiceId = convertRes.data.invoiceId || convInvoice.id;
  const convInvoiceNum = convertRes.data.invoiceNumber || convInvoice.invoiceNumber;
  console.log(`  Created Invoice: ${convInvoiceNum} (${convInvoiceId})`);

  // Verify Invoice details match Estimate exactly
  assert(convInvoice.clientName === estimatePayload.clientName, 'Client name matches Estimate');
  assert(convInvoice.totalAmount === 5310, 'Invoice total matches Estimate total (5310)');
  assert(convInvoice.items.length === 2, 'Line items count matches Estimate (2)');
  assert(convInvoice.items[0].name === 'Full-Stack Architecture Consulting', 'Line item 1 name preserved');
  assert(convInvoice.items[1].name === 'Database Optimization', 'Line item 2 name preserved');
  assert(convInvoice.quotationId === quoteId, 'Invoice links back to original Estimate ID');
  assert(convInvoice.quotationNumber === estimatePayload.estimateNumber, 'Invoice links back to original Estimate Number');

  // Step 4: Verify original Estimate is kept and updated
  console.log('\n[Step 4] Verifying original Estimate is kept and bidirectionally linked...');
  const checkConvQuote = await request(`/api/quotations/${quoteId}`);
  assert(checkConvQuote.ok && checkConvQuote.data.success, 'Original estimate still exists in database');
  const quoteAfterConv = checkConvQuote.data.quotation;
  assert(quoteAfterConv.status === 'converted', 'Original estimate status is "converted"');
  assert(quoteAfterConv.convertedInvoiceId === convInvoiceId, `Estimate links to converted Invoice ID (${convInvoiceId})`);
  assert(quoteAfterConv.convertedInvoiceNumber === convInvoiceNum, `Estimate links to converted Invoice Number (${convInvoiceNum})`);
  assert(quoteAfterConv.items.length === 2, 'Original estimate items still intact');

  // Step 5: Test Duplicate Conversion Prevention
  console.log('\n[Step 5] Testing Duplicate Conversion Guard...');
  const dupConvertRes = await request(`/api/quotations/${quoteId}/convert`, {
    method: 'POST'
  });
  assert(dupConvertRes.data.alreadyConverted === true || dupConvertRes.status === 400 || dupConvertRes.data.duplicate === true, 'Duplicate conversion prevented');
  assert(dupConvertRes.data.invoiceId === convInvoiceId, 'Duplicate call returned existing converted invoice ID');

  // Step 6: Verify Persistence After "Refresh" (Simulating re-fetching all data from DB)
  console.log('\n[Step 6] Verifying persistence after refresh from database...');
  const allInvoicesRes = await request('/api/invoices');
  assert(allInvoicesRes.ok && allInvoicesRes.data.success, 'GET /api/invoices succeeded');
  const persistedInvoice = allInvoicesRes.data.invoices.find(i => i.id === convInvoiceId);
  assert(Boolean(persistedInvoice), `Invoice ${convInvoiceNum} persists in database invoices list`);
  assert(persistedInvoice.totalAmount === 5310, 'Persisted invoice total amount is 5310');
  assert(persistedInvoice.quotationId === quoteId, 'Persisted invoice quotationId link is preserved');

  const allQuotesRes = await request('/api/quotations');
  const persistedQuote = allQuotesRes.data.quotations.find(q => q.id === quoteId);
  assert(Boolean(persistedQuote), `Quotation ${estimatePayload.estimateNumber} persists in database quotations list`);
  assert(persistedQuote.status === 'converted', 'Persisted quotation status is "converted"');
  assert(persistedQuote.convertedInvoiceId === convInvoiceId, 'Persisted quotation convertedInvoiceId is preserved');

  // Step 7: Clean up test records
  console.log('\n[Step 7] Cleaning up test records...');
  await request(`/api/invoices/${convInvoiceId}`, { method: 'DELETE' });
  await request(`/api/quotations/${quoteId}`, { method: 'DELETE' });
  console.log('  ✓ Cleaned up test invoice and quotation');

  console.log('\n================================================================');
  console.log('🎉 ESTIMATE -> SEND -> CONVERT TO INVOICE PASSED 100%');
  console.log('================================================================');
}

main().catch(err => {
  console.error('\n❌ Test failed:', err);
  process.exit(1);
});
