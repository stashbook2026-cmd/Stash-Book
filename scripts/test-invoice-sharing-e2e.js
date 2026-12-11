// scripts/test-invoice-sharing-e2e.js
// Automated verification of Invoice Payment & Sharing Workflow

const fs = require('fs');

// 1. Verify HTML template contains all modal IDs and bindings
console.log('[Test 1] Verifying all modal IDs and buttons in public/index.html...');
const html = fs.readFileSync('public/index.html', 'utf8');

const requiredIdsInHtml = [
  'inv-payment-link-modal',
  'pl-modal-client',
  'pl-modal-inv-number',
  'pl-modal-amount',
  'pl-modal-due-date',
  'pl-modal-gateway-select',
  'pl-modal-status-badge',
  'pl-modal-url-input',
  'pl-modal-link-meta',
  'inv-whatsapp-modal',
  'wa-modal-client',
  'wa-modal-inv-number',
  'wa-modal-amount',
  'wa-modal-phone',
  'wa-modal-message',
  'wa-modal-preview-text',
  'wa-modal-preview-time',
  'wa-modal-send-btn',
  'wa-modal-state-label',
  'inv-email-modal',
  'email-modal-client',
  'email-modal-inv-number',
  'email-modal-due-date',
  'email-modal-amount',
  'email-modal-address',
  'email-modal-subject',
  'email-modal-body',
  'email-modal-preview-subject',
  'email-modal-preview-body',
  'email-modal-send-btn',
  'email-modal-state-label',
  'inv-unified-share-modal',
  'share-modal-client',
  'share-modal-inv-number',
  'share-modal-amount',
  'share-modal-status-pill',
  'share-modal-payment-link-input',
  'share-modal-link-status-badge',
  'share-modal-history-tbody'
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
console.log(`PASS: All ${requiredIdsInHtml.length} required modal elements confirmed in public/index.html`);

// 2. Setup mock browser environment
console.log('\n[Test 2] Setting up mock browser runtime & services...');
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
        showModal: () => {},
        close: () => {},
        addEventListener: () => {}
      };
    }
    return elements[id];
  },
  createElement: (tag) => ({
    tagName: tag,
    className: '',
    innerHTML: '',
    style: {},
    appendChild: () => {}
  })
};

global.window = {
  document: global.document,
  stashState: {
    state: {
      company: { name: 'Acme Corp', currency: 'INR' },
      clients: [
        { id: 'CLI-001', name: 'Alpha Tech', email: 'billing@alphatech.com', phone: '+91 98765 43210', outstandingBalance: 15000 }
      ],
      invoices: [
        {
          id: 'INV-101',
          invoiceNumber: 'INV-2026-001',
          clientId: 'CLI-001',
          clientName: 'Alpha Tech',
          issueDate: '2026-09-08',
          dueDate: '2026-09-22',
          currency: 'INR',
          totalAmount: 15000,
          balanceDue: 15000,
          status: 'draft',
          communications: []
        }
      ],
      payments: []
    },
    formatCurrency: (amount, curr) => `${curr || 'INR'} ${Number(amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`,
    generatePaymentNumber: () => 'PAY-' + Math.floor(1000 + Math.random() * 9000),
    generatePaymentId: () => 'PMT-' + Date.now(),
    saveState: () => {}
  },
  paymentsIntegrationsStudio: {
    gateways: {
      razorpay: { id: 'razorpay', name: 'Razorpay', status: 'connected', isDefault: true },
      cashfree: { id: 'cashfree', name: 'Cashfree', status: 'test', isDefault: false }
    }
  },
  stashApp: {
    showToast: (msg, type) => console.log(`  [Toast ${type || 'info'}]: ${msg}`),
    refreshAllViews: () => {},
    downloadInvoicePDF: (id) => console.log(`  [Mock Download PDF]: ${id}`)
  },
  invoiceStudio: {
    renderInvoiceList: () => {}
  },
  navigator: {
    clipboard: {
      writeText: (txt) => Promise.resolve()
    }
  }
};

// 3. Load invoice-sharing.js
const code = fs.readFileSync('public/js/invoice-sharing.js', 'utf8');
eval(code);

console.log('PASS: invoice-sharing.js loaded successfully');

// 4. Test PaymentLinkService
console.log('\n[Test 3] Testing PaymentLinkService...');
const inv = window.stashState.state.invoices[0];
const pl = window.paymentLinkService.generateLink(inv, 'razorpay');
console.log('  Generated link:', pl.url);
if (!pl.url.startsWith('https://pay.stashbook.io/p/') || pl.status !== 'generated') {
  console.error('FAIL: Invalid payment link generation');
  process.exit(1);
}
console.log('PASS: Payment link generated successfully');

// Regenerate link
const pl2 = window.paymentLinkService.regenerateLink(inv, 'cashfree');
console.log('  Regenerated link gateway:', pl2.gateway);
if (pl2.gateway !== 'cashfree' || pl2.token === pl.token) {
  console.error('FAIL: Regeneration failed');
  process.exit(1);
}
console.log('PASS: Payment link regenerated with cashfree gateway');

// 5. Test Webhook Simulation & Payment Auto-Reconciliation
console.log('\n[Test 4] Testing Webhook Auto-Reconciliation...');
window.paymentLinkService.simulateWebhook(inv.id, 'paid');
if (inv.status !== 'paid' || inv.balanceDue !== 0) {
  console.error('FAIL: Invoice was not marked paid or balance not cleared');
  process.exit(1);
}
if (window.stashState.state.payments.length === 0) {
  console.error('FAIL: Payment record was not created in stashState.payments');
  process.exit(1);
}
console.log('PASS: Webhook automatically reconciled invoice and recorded payment:', window.stashState.state.payments[0].id);

// 6. Test WhatsAppInvoiceService
console.log('\n[Test 5] Testing WhatsAppInvoiceService...');
const waMsg = window.whatsAppInvoiceService.formatMessage(inv);
console.log('  Sample formatted message:\n' + waMsg.split('\n').map(l => '    ' + l).join('\n'));
if (!waMsg.includes(inv.invoiceNumber) || !waMsg.includes('https://pay.stashbook.io/p/')) {
  console.error('FAIL: Formatted WhatsApp message missing required info');
  process.exit(1);
}
if (!window.whatsAppInvoiceService.validatePhone('+91 98765 43210') || window.whatsAppInvoiceService.validatePhone('invalid')) {
  console.error('FAIL: Phone validation logic error');
  process.exit(1);
}
console.log('PASS: WhatsApp message formatting and phone validation verified');

// 7. Test EmailInvoiceService
console.log('\n[Test 6] Testing EmailInvoiceService...');
const emSubject = window.emailInvoiceService.formatSubject(inv);
const emBody = window.emailInvoiceService.formatBody(inv);
console.log('  Subject:', emSubject);
if (!emSubject.includes(inv.invoiceNumber) || !emBody.includes('https://pay.stashbook.io/p/')) {
  console.error('FAIL: Formatted Email subject/body missing required info');
  process.exit(1);
}
if (!window.emailInvoiceService.validateEmail('user@test.com') || window.emailInvoiceService.validateEmail('bad-email')) {
  console.error('FAIL: Email validation logic error');
  process.exit(1);
}
console.log('PASS: Email subject, body formatting, and email validation verified');

// 8. Test Communication History Logging
console.log('\n[Test 7] Testing Communication History Tracking...');
if (!inv.communications || inv.communications.length === 0) {
  console.error('FAIL: Communication history was not recorded');
  process.exit(1);
}
console.log(`PASS: Communication history has ${inv.communications.length} logged entries:`);
inv.communications.forEach(c => console.log(`  - [${c.type}] To: ${c.recipient} | Status: ${c.status} | Details: ${c.details}`));

// 9. Test InvoiceShareStudio Modal UI bindings
console.log('\n[Test 8] Testing InvoiceShareStudio Modals...');
window.invoiceShareStudio.openPaymentLinkModal(inv.id);
window.invoiceShareStudio.openWhatsAppModal(inv.id);
window.invoiceShareStudio.openEmailModal(inv.id);
window.invoiceShareStudio.openUnifiedShareModal(inv.id);
console.log('PASS: All modals opened and bound successfully without errors');

console.log('\n========================================');
console.log('ALL TESTS PASSED WITH 100% SUCCESS!');
console.log('========================================\n');
