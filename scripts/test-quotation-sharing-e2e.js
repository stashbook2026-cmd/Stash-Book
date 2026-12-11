// scripts/test-quotation-sharing-e2e.js
// Automated End-to-End Verification of Quotation Sharing and Conversion Workflow

const fs = require('fs');

console.log('================================================================');
console.log('🧪 RUNNING QUOTATION SHARING & CONVERSION TEST SUITE');
console.log('================================================================\n');

// 1. Verify HTML template contains all modal IDs and bindings
console.log('[Test 1] Verifying all Quotation modal IDs and bindings in public/index.html...');
const html = fs.readFileSync('public/index.html', 'utf8');

const requiredIdsInHtml = [
  'quote-whatsapp-modal',
  'quote-wa-client',
  'quote-wa-number',
  'quote-wa-amount',
  'quote-wa-valid',
  'quote-wa-phone',
  'quote-wa-message',
  'quote-wa-preview-text',
  'quote-wa-preview-time',
  'quote-wa-send-btn',
  'quote-wa-state-label',
  'quote-email-modal',
  'quote-email-client',
  'quote-email-number',
  'quote-email-valid',
  'quote-email-amount',
  'quote-email-address',
  'quote-email-subject',
  'quote-email-body',
  'quote-email-preview-subject',
  'quote-email-preview-body',
  'quote-email-send-btn',
  'quote-email-state-label',
  'quote-unified-share-modal',
  'quote-share-client',
  'quote-share-number',
  'quote-share-amount',
  'quote-share-valid',
  'quote-share-status-pill',
  'quote-share-history-tbody',
  'quote-preview-modal',
  'quote-preview-modal-body',
  'quote-preview-action-buttons'
];

let missing = [];
for (const id of requiredIdsInHtml) {
  if (!html.includes(`id="${id}"`)) {
    missing.push(id);
  }
}

if (missing.length > 0) {
  console.error('FAIL: Missing HTML IDs:', missing);
  process.exit(1);
}
console.log(`PASS: All ${requiredIdsInHtml.length} required quotation modal elements confirmed in public/index.html`);

if (!html.includes('src="js/quotation-sharing.js')) {
  console.error('FAIL: Missing script tag for quotation-sharing.js in public/index.html');
  process.exit(1);
}
console.log('PASS: script tag for quotation-sharing.js confirmed in public/index.html');

// 2. Setup mock browser environment
console.log('\n[Test 2] Setting up mock runtime environment...');
const elements = {};
global.document = {
  getElementById: (id) => {
    if (!elements[id]) {
      elements[id] = {
        id,
        value: '',
        textContent: '',
        innerHTML: '',
        className: '',
        style: {},
        disabled: false,
        open: false,
        showModal: function() { this.open = true; },
        close: function() { this.open = false; },
        addEventListener: () => {}
      };
    }
    return elements[id];
  },
  querySelectorAll: (selector) => {
    return [];
  },
  createElement: (tag) => ({
    tagName: tag,
    className: '',
    innerHTML: '',
    style: {},
    appendChild: () => {},
    select: () => {}
  }),
  body: {
    appendChild: () => {},
    removeChild: () => {}
  },
  execCommand: () => true
};

global.confirm = () => true;

global.window = {
  document: global.document,
  confirm: global.confirm,
  navigator: {
    clipboard: {
      writeText: async (text) => true
    }
  },
  stashState: {
    state: {
      company: {
        name: 'StashBook Technologies Inc.',
        currency: 'INR',
        termsDefault: 'Standard commercial quotation terms apply.'
      },
      clients: [
        { id: 'CLI-001', name: 'Acme Global Corp', email: 'billing@acme.com', phone: '+91 98765 43210', outstandingBalance: 0 }
      ],
      items: [
        { id: 'ITM-001', name: 'Enterprise Cloud Suite', sku: 'ECS-01', sellingPrice: 50000, hsnSac: '998313' }
      ],
      invoices: [],
      estimates: [
        {
          id: 'EST-TEST-01',
          estimateNumber: 'EST-2026-001',
          clientId: 'CLI-001',
          clientName: 'Acme Global Corp',
          dateIssued: '2026-09-01',
          validUntil: '2026-09-30',
          status: 'draft',
          currency: 'INR',
          items: [
            { itemId: 'ITM-001', name: 'Enterprise Cloud Suite', hsnSac: '998313', quantity: 2, unit: 'unit', price: 50000, discountPercent: 0, taxRate: 18, total: 100000 }
          ],
          subtotal: 100000,
          discountAmount: 0,
          taxAmount: 18000,
          totalAmount: 118000,
          notes: 'Commercial quotation valid for 30 calendar days.',
          communications: []
        },
        {
          id: 'EST-TEST-EXPIRED',
          estimateNumber: 'EST-2026-002',
          clientId: 'CLI-001',
          clientName: 'Acme Global Corp',
          dateIssued: '2026-08-01',
          validUntil: '2026-08-15', // Past date
          status: 'sent',
          currency: 'INR',
          items: [],
          subtotal: 10000,
          discountAmount: 0,
          taxAmount: 1800,
          totalAmount: 11800,
          notes: '',
          communications: []
        }
      ]
    },
    saveState: () => {},
    formatCurrency: (val, curr = 'INR') => `₹${Number(val).toLocaleString('en-IN')}`,
    generateEstimateNumber: () => `EST-2026-00${window.stashState.state.estimates.length + 1}`,
    generateInvoiceNumber: () => `INV-2026-00${window.stashState.state.invoices.length + 1}`
  },
  stashApp: {
    showToast: (msg, type) => {
      // console.log(`[Toast] (${type}) ${msg}`);
    },
    refreshAllViews: () => {},
    switchView: (viewName) => {
      window.currentView = viewName;
    }
  },
  printStudio: {
    printEstimate: (id) => {
      // console.log(`[Print] Printing Estimate ${id}`);
    }
  },
  apiClient: {
    updateQuotationStatus: async (id, status) => ({ success: true }),
    convertQuotation: async (estId) => {
      const est = window.stashState.state.estimates.find(e => e.id === estId);
      if (!est) return { success: false, error: 'Quotation not found' };
      const invNum = `INV-2026-00${window.stashState.state.invoices.length + 1}`;
      const inv = {
        id: `INV-${Date.now()}`,
        invoiceNumber: invNum,
        quotationId: est.id,
        quotationNumber: est.estimateNumber,
        clientId: est.clientId,
        clientName: est.clientName,
        dateIssued: '2026-09-19',
        dueDate: '2026-10-04',
        status: 'pending',
        currency: est.currency || 'INR',
        items: JSON.parse(JSON.stringify(est.items || [])),
        subtotal: est.subtotal,
        discountAmount: est.discountAmount || 0,
        taxAmount: est.taxAmount,
        totalAmount: est.totalAmount,
        notes: est.notes || '',
        terms: 'Payment due within 15 days.'
      };
      window.stashState.state.invoices.unshift(inv);
      return {
        success: true,
        invoice: inv,
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber
      };
    }
  }
};

// 3. Load invoice-sharing.js first (since quotation-sharing extends whatsAppService and emailService)
console.log('\n[Test 3] Loading invoice-sharing.js & quotation-sharing.js...');
const invoiceSharingCode = fs.readFileSync('public/js/invoice-sharing.js', 'utf8');
eval(invoiceSharingCode);

const quotationSharingCode = fs.readFileSync('public/js/quotation-sharing.js', 'utf8');
eval(quotationSharingCode);

if (!window.quotationLinkService) {
  console.error('FAIL: window.quotationLinkService is undefined');
  process.exit(1);
}
if (!window.quotationShareStudio) {
  console.error('FAIL: window.quotationShareStudio is undefined');
  process.exit(1);
}
console.log('PASS: quotationLinkService and quotationShareStudio initialized successfully');

// 4. Test WhatsApp Quotation formatting and extensions
console.log('\n[Test 4] Testing WhatsApp Quotation Service extensions...');
const testEst = window.stashState.state.estimates[0];
const waMessage = window.whatsAppService.formatQuotationMessage(testEst);

if (!waMessage.includes('EST-2026-001') || !waMessage.includes('Acme Global Corp') || !waMessage.includes('1,18,000')) {
  console.error('FAIL: WhatsApp formatted message missing key quotation details:', waMessage);
  process.exit(1);
}
console.log('PASS: WhatsApp quotation message formatting correctly renders quote number, client and amount');

// 5. Test Email Quotation formatting
console.log('\n[Test 5] Testing Email Quotation Service extensions...');
const emailSubject = window.emailService.formatQuotationSubject(testEst);
const emailBody = window.emailService.formatQuotationBody(testEst);

if (!emailSubject.includes('EST-2026-001') || !emailBody.includes('1,18,000') || !emailBody.includes('2026-09-30')) {
  console.error('FAIL: Email subject or body missing quotation details:', { emailSubject, emailBody });
  process.exit(1);
}
console.log('PASS: Email subject and body template correctly format quotation details');

// 6. Test Quotation Link Generation & Clipboard Copy
console.log('\n[Test 6] Testing QuotationLinkService...');
const quoteUrl = window.quotationLinkService.generateLink(testEst);
if (!quoteUrl.includes('est-2026-001') || !quoteUrl.includes('sec=')) {
  console.error('FAIL: Generated quote link does not match format:', quoteUrl);
  process.exit(1);
}
const copyResult = window.quotationLinkService.copyLink(testEst);
if (!copyResult) {
  console.error('FAIL: copyLink returned false');
  process.exit(1);
}
console.log(`PASS: Quotation link generated (${quoteUrl}) and copied with communication log`);

// 7. Load estimates.js and test full quotation lifecycle
console.log('\n[Test 7] Loading estimates.js and testing Quotation Lifecycle...');
const estimatesCode = fs.readFileSync('public/js/estimates.js', 'utf8');
eval(estimatesCode);

if (!window.estimatesStudio) {
  console.error('FAIL: window.estimatesStudio is undefined');
  process.exit(1);
}

// 7.1 Auto-expiry detection test
console.log('  Testing Auto-expiry detection on renderEstimateList()...');
window.estimatesStudio.renderEstimateList();
const expiredEst = window.stashState.state.estimates.find(e => e.id === 'EST-TEST-EXPIRED');
if (expiredEst.status !== 'expired') {
  console.error('FAIL: Overdue quotation was not marked as expired. Status is:', expiredEst.status);
  process.exit(1);
}
console.log('  PASS: Auto-expiry detection verified (status = expired for past validUntil)');

// 7.2 Quotation Preview & Sent -> Viewed transition test
console.log('  Testing Quotation Preview & Status Transition...');
testEst.status = 'sent';
testEst.validUntil = '2099-12-31';
window.estimatesStudio.previewQuotation(testEst.id);
if (testEst.status !== 'viewed') {
  console.error('FAIL: Preview did not transition status from sent to viewed. Status is:', testEst.status);
  process.exit(1);
}
const previewBody = document.getElementById('quote-preview-modal-body').innerHTML;
if (!previewBody.includes('EST-2026-001') || !previewBody.includes('Enterprise Cloud Suite')) {
  console.error('FAIL: Preview body does not include items or quote number');
  process.exit(1);
}
console.log('  PASS: Quotation Preview renders line items and transitioned status to "viewed"');

// 7.3 Customer Accept Proposal test
(async () => {
  console.log('  Testing Customer Accept Proposal Action...');
  await window.estimatesStudio.acceptQuotation(testEst.id);
  if (testEst.status !== 'accepted' || !testEst.acceptedAt) {
    console.error('FAIL: acceptQuotation did not mark status as accepted or set acceptedAt');
    process.exit(1);
  }
  const hasAcceptLog = testEst.communications.some(c => c.type === 'Quotation Accepted');
  if (!hasAcceptLog) {
    console.error('FAIL: Communication log missing for Quotation Accepted');
    process.exit(1);
  }
  console.log('  PASS: Quotation marked as accepted with timestamp and communication ledger entry');

  // 7.4 Customer Reject Proposal test
  console.log('  Testing Customer Reject Proposal Action...');
  const rejectTestEst = {
    id: 'EST-TEST-REJECT',
    estimateNumber: 'EST-2026-003',
    clientId: 'CLI-001',
    clientName: 'Acme Global Corp',
    validUntil: '2026-09-30',
    status: 'sent',
    totalAmount: 5000,
    communications: []
  };
  window.stashState.state.estimates.push(rejectTestEst);
  await window.estimatesStudio.rejectQuotation(rejectTestEst.id);
  if (rejectTestEst.status !== 'rejected' || !rejectTestEst.rejectedAt) {
    console.error('FAIL: rejectQuotation did not mark status as rejected');
    process.exit(1);
  }
  console.log('  PASS: Quotation marked as rejected with timestamp');

  // 7.5 Quotation Cloning test
  console.log('  Testing Quotation Cloning...');
  const countBeforeClone = window.stashState.state.estimates.length;
  await window.estimatesStudio.cloneQuotation(rejectTestEst.id);
  if (window.stashState.state.estimates.length !== countBeforeClone + 1) {
    console.error('FAIL: cloneQuotation did not add a new quotation');
    process.exit(1);
  }
  const clonedQuote = window.stashState.state.estimates[0];
  if (clonedQuote.status !== 'draft' || clonedQuote.id === rejectTestEst.id) {
    console.error('FAIL: Cloned quote properties invalid:', clonedQuote);
    process.exit(1);
  }
  console.log(`  PASS: Quotation successfully cloned into fresh proposal ${clonedQuote.estimateNumber}`);

  // 8. Test Conversion to Live Invoice
  console.log('\n[Test 8] Testing Convert to Invoice with Bidirectional Linking & Duplicate Guard...');
  window.invoiceStudio = {
    renderInvoiceList: () => {},
    previewInvoice: (invId) => {
      window.lastPreviewedInvoiceId = invId;
    }
  };

  const invoicesCountBefore = window.stashState.state.invoices.length;
  await window.estimatesStudio.convertToInvoice(testEst.id);

  if (window.stashState.state.invoices.length !== invoicesCountBefore + 1) {
    console.error('FAIL: convertToInvoice did not create a new invoice in state.invoices');
    process.exit(1);
  }

  const createdInvoice = window.stashState.state.invoices[0];
  console.log(`  Created invoice: ${createdInvoice.invoiceNumber}`);

  // Verify field carryover
  if (createdInvoice.totalAmount !== testEst.totalAmount ||
      createdInvoice.subtotal !== testEst.subtotal ||
      createdInvoice.taxAmount !== testEst.taxAmount ||
      createdInvoice.clientId !== testEst.clientId ||
      createdInvoice.items.length !== testEst.items.length) {
    console.error('FAIL: Financial or item carryover mismatch in created invoice:', createdInvoice);
    process.exit(1);
  }
  console.log('  PASS: Financial totals, line items, and customer info accurately carried over to Invoice');

  // Verify bidirectional links
  if (createdInvoice.quotationId !== testEst.id || createdInvoice.quotationNumber !== testEst.estimateNumber) {
    console.error('FAIL: Bidirectional reference missing on Invoice:', createdInvoice);
    process.exit(1);
  }
  if (testEst.status !== 'converted' || testEst.convertedInvoiceId !== createdInvoice.id || testEst.convertedInvoiceNumber !== createdInvoice.invoiceNumber) {
    console.error('FAIL: Bidirectional reference or converted status missing on Estimate:', testEst);
    process.exit(1);
  }
  console.log(`  PASS: Bidirectional link confirmed (${testEst.estimateNumber} <-> ${createdInvoice.invoiceNumber})`);

  // Verify navigation and preview trigger
  if (window.currentView !== 'invoices' || window.lastPreviewedInvoiceId !== createdInvoice.id) {
    console.error('FAIL: convertToInvoice did not switch view to invoices or trigger invoice preview');
    process.exit(1);
  }
  console.log('  PASS: Automatically switched to Invoices view and triggered preview for created invoice');

  // Verify Duplicate Guard
  console.log('  Testing Duplicate Conversion Guard...');
  await window.estimatesStudio.convertToInvoice(testEst.id);
  if (window.stashState.state.invoices.length !== invoicesCountBefore + 1) {
    console.error('FAIL: Duplicate invoice was created on second conversion call!');
    process.exit(1);
  }
  console.log('  PASS: Duplicate conversion guard prevented duplicate invoice creation');

  // 9. Test Unified Quotation Share Modal content and communication history
  console.log('\n[Test 9] Testing Unified Quotation Share Modal & Communication Timeline...');
  window.quotationShareStudio.openUnifiedShareModal(testEst.id);

  if (document.getElementById('quote-share-client').textContent !== testEst.clientName) {
    console.error('FAIL: Unified share modal client name not populated');
    process.exit(1);
  }
  if (document.getElementById('quote-share-number').textContent !== testEst.estimateNumber) {
    console.error('FAIL: Unified share modal estimate number not populated');
    process.exit(1);
  }

  const historyHtml = document.getElementById('quote-share-history-tbody').innerHTML;
  if (!historyHtml.includes('Converted to Invoice') || !historyHtml.includes('Quotation Accepted')) {
    console.error('FAIL: Unified share modal history table missing logged events:', historyHtml);
    process.exit(1);
  }
  console.log('  PASS: Unified Share Modal displays quotation overview and tracked communication history timeline');

  console.log('\n================================================================');
  console.log('🎉 ALL QUOTATION SHARING & CONVERSION TESTS PASSED SUCCESSFULLY!');
  console.log('================================================================');
})();
