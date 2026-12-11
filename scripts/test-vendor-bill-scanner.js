/**
 * Verification Test Suite for Vendor Supply Bill Scanner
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
  try { json = JSON.parse(text); } catch (e) { json = { raw: text }; }
  return { status: res.status, ok: res.ok, data: json };
}

function assert(condition, msg) {
  if (!condition) {
    console.error(`❌ FAIL: ${msg}`);
    throw new Error(msg);
  }
  console.log(`  ✓ ${msg}`);
}

async function run() {
  console.log('================================================================');
  console.log('🧪 TESTING VENDOR SUPPLY BILL SCANNER & AI EXTRACTION PIPELINE');
  console.log('================================================================\n');

  // 1. Test AI Scan endpoint
  console.log('[Test 1] Testing /api/vendor-bills/ai-scan...');
  const scanRes = await request('/api/vendor-bills/ai-scan', {
    method: 'POST',
    body: JSON.stringify({
      image: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD...',
      isPdf: false
    })
  });
  assert(scanRes.status === 200 && scanRes.data.success, 'AI Scan endpoint returns 200 OK');
  const d = scanRes.data.extractedData;
  assert(d && d.vendor && d.vendor.name, 'Extracted vendor name present');
  assert(d.vendor.gstin, 'Extracted GSTIN present');
  assert(d.invoice && d.invoice.invoice_number, 'Extracted invoice number present');
  assert(Array.isArray(d.items) && d.items.length > 0, 'Extracted line items array present');
  assert(d.summary && d.summary.grand_total > 0, 'Extracted grand total present');
  console.log(`  Extracted Vendor: ${d.vendor.name}, GSTIN: ${d.vendor.gstin}, Bill #: ${d.invoice.invoice_number}, Total: ₹${d.summary.grand_total}`);

  // 2. Test QR Pairing Session Lifecycle
  console.log('\n[Test 2] Testing Desktop-to-Mobile QR Pairing Session...');
  const sessRes = await request('/api/vendor-bills/scan-session', {
    method: 'POST',
    body: JSON.stringify({ businessId: 'default-biz' })
  });
  assert(sessRes.status === 201 && sessRes.data.sessionId, 'Scan session created with unique ID');
  const sessionId = sessRes.data.sessionId;

  const getSess = await request(`/api/vendor-bills/scan-session/${sessionId}`);
  assert(getSess.status === 200 && getSess.data.status === 'waiting', 'Session status starts as "waiting"');

  // Complete session from mobile
  const compRes = await request(`/api/vendor-bills/scan-session/${sessionId}/complete`, {
    method: 'POST',
    body: JSON.stringify({
      billData: d,
      storageUrl: 'https://example.com/scans/bill.jpg'
    })
  });
  assert(compRes.status === 200 && compRes.data.success, 'Mobile completes scan session');

  const checkSess = await request(`/api/vendor-bills/scan-session/${sessionId}`);
  assert(checkSess.status === 200 && checkSess.data.status === 'ready', 'Session status updated to "ready"');
  assert(checkSess.data.billData.vendor.name === d.vendor.name, 'Desktop receives full billData payload');

  // 3. Test Vendor Bill Creation with Attachment
  console.log('\n[Test 3] Creating Vendor Bill with Scanned Attachment...');
  const testBillNum = `VB-SCAN-${Date.now()}`;
  const billRes = await request('/api/vendor-bills', {
    method: 'POST',
    body: JSON.stringify({
      billNumber: testBillNum,
      vendorName: d.vendor.name,
      billDate: '2026-09-15',
      dueDate: '2026-10-15',
      items: d.items.map(it => ({
        description: it.description,
        hsnSac: it.hsn_sac,
        quantity: it.quantity,
        price: it.rate,
        unitPrice: it.rate,
        total: it.amount
      })),
      subtotal: d.summary.subtotal,
      taxAmount: d.summary.cgst + d.summary.sgst,
      totalAmount: d.summary.grand_total,
      attachmentUrl: 'https://example.com/scans/bill.jpg'
    })
  });
  assert(billRes.status === 201 && billRes.data.success, 'Vendor bill created in database');
  const createdBillId = billRes.data.vendorBill.id;

  // Verify persistence and fetch
  const getBill = await request(`/api/vendor-bills/${createdBillId}`);
  assert(getBill.status === 200 && getBill.data.vendorBill.billNumber === testBillNum, 'Vendor bill persisted accurately');
  assert(getBill.data.vendorBill.totalAmount === d.summary.grand_total, 'Vendor bill grand total matches');

  // Clean up
  await request(`/api/vendor-bills/${createdBillId}`, { method: 'DELETE' });
  console.log('  ✓ Cleaned up test vendor bill');

  console.log('\n================================================================');
  console.log('🎉 VENDOR SUPPLY BILL SCANNER TEST SUITE PASSED 100%');
  console.log('================================================================');
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
