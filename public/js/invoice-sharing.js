/**
 * StashBook Invoice Payment & Sharing Workflow Studio v1.0
 * Provides:
 * 1. PaymentLinkService: Multi-gateway mock payment link generator (Razorpay / Cashfree)
 * 2. WhatsAppInvoiceService: WhatsApp dispatch, live chat preview, phone validation
 * 3. EmailInvoiceService: Email dispatch, live email card preview, email validation
 * 4. InvoiceShareStudio: Unified Share modal, Communication History ledger, and Webhook simulation
 */

class PaymentLinkService {
  constructor() {
    this.baseUrl = "https://pay.stashbook.io/p";
  }

  getDefaultGateway() {
    const available = this.getAvailableGateways();
    const def = available.find(g => g.isDefault);
    if (def) return def.id;
    if (available.length > 0) return available[0].id;
    return "razorpay";
  }

  getAvailableGateways() {
    let gws = [];
    if (window._cachedGateways && Array.isArray(window._cachedGateways)) {
      gws = window._cachedGateways;
    } else if (window.paymentsIntegrationsStudio && window.paymentsIntegrationsStudio.gateways) {
      gws = Array.isArray(window.paymentsIntegrationsStudio.gateways)
        ? window.paymentsIntegrationsStudio.gateways
        : Object.values(window.paymentsIntegrationsStudio.gateways);
    }
    if (gws.length > 0) {
      return gws
        .filter(g => g.enabled)
        .map(g => ({
          id: g.id,
          name: g.name,
          status: g.status,
          isDefault: !!g.isDefault
        }));
    }
    return [
      { id: "razorpay", name: "Razorpay", status: "connected", isDefault: true },
      { id: "cashfree", name: "Cashfree", status: "connected", isDefault: false }
    ];
  }

  generateLink(invoice, gateway = null) {
    if (!invoice) return null;
    const gw = gateway || (invoice.paymentLink && invoice.paymentLink.gateway) || this.getDefaultGateway();
    const token = Math.random().toString(36).substring(2, 10) + Date.now().toString(36);
    const linkId = "plink_" + gw.substring(0, 3) + "_" + Math.floor(100000 + Math.random() * 900000);
    const cleanNum = (invoice.invoiceNumber || "inv").toLowerCase().replace(/[^a-z0-9_-]/g, "");
    const url = `${this.baseUrl}/${gw}/${cleanNum}?sec=${token}`;

    const now = new Date();
    const expiresAt = new Date(now.getTime() + 15 * 24 * 60 * 60 * 1000).toISOString();

    const paymentLink = {
      linkId: linkId,
      gateway: gw,
      url: url,
      status: invoice.status === "paid" ? "successful" : "generated",
      generatedAt: now.toISOString(),
      expiresAt: expiresAt,
      token: token,
      amount: invoice.balanceDue !== undefined ? invoice.balanceDue : invoice.totalAmount,
      currency: invoice.currency || (window.stashState && window.stashState.state.company.currency) || "INR"
    };

    invoice.paymentLink = paymentLink;

    // Connect to Backend API Service
    if (typeof fetch === "function") {
      fetch("/api/payments/create-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceId: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
          amount: paymentLink.amount,
          currency: paymentLink.currency,
          gateway: gw,
          customer: {
            name: invoice.clientName
          }
        })
      }).then(r => r.ok ? r.json() : null).then(data => {
        if (data && data.url) {
          invoice.paymentLink.url = data.url;
          invoice.paymentLink.linkId = data.linkId || invoice.paymentLink.linkId;
          invoice.paymentLink.orderId = data.orderId;
          if (window.stashState) window.stashState.saveState();
        }
      }).catch(() => {});
    }

    // Log communication history
    window.invoiceShareStudio.logCommunication(invoice, {
      type: "Payment Link Generated",
      recipient: `${gw === "cashfree" ? "Cashfree" : "Razorpay"} Gateway`,
      status: "Active",
      details: `Link ${linkId} generated for amount ${paymentLink.amount}`
    });

    if (window.stashState) window.stashState.saveState();
    return paymentLink;
  }

  regenerateLink(invoice, gateway = null) {
    if (!invoice) return null;
    const oldLink = invoice.paymentLink ? invoice.paymentLink.linkId : "N/A";
    const newLink = this.generateLink(invoice, gateway);

    window.invoiceShareStudio.logCommunication(invoice, {
      type: "Payment Link Regenerated",
      recipient: `${newLink.gateway === "cashfree" ? "Cashfree" : "Razorpay"} Gateway`,
      status: "Active",
      details: `New link generated (replaced ${oldLink})`
    });

    if (window.stashState) window.stashState.saveState();
    return newLink;
  }

  copyLink(invoice) {
    if (!invoice || !invoice.paymentLink || !invoice.paymentLink.url) {
      if (window.stashApp) window.stashApp.showToast("No payment link generated yet.", "warning");
      return false;
    }
    const url = invoice.paymentLink.url;
    if (window.stashCopyText) {
      window.stashCopyText(url, "Payment link copied to clipboard!");
    } else if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).catch(() => {});
    }
    return true;
  }

  simulateWebhook(invoiceId, status = "paid") {
    const inv = window.stashState.state.invoices.find(i => i.id === invoiceId);
    if (!inv) return;

    if (!inv.paymentLink) {
      this.generateLink(inv);
    }

    if (status === "paid") {
      inv.paymentLink.status = "successful";
      const paidAmount = inv.balanceDue > 0 ? inv.balanceDue : inv.totalAmount;
      inv.amountPaid = (inv.amountPaid || 0) + paidAmount;
      inv.balanceDue = 0;
      inv.status = "paid";

      // Record in StashBook payments ledger
      const paymentRecord = {
        id: "PAY-" + Date.now(),
        paymentNumber: window.stashState.generatePaymentNumber(),
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        clientId: inv.clientId,
        clientName: inv.clientName,
        date: new Date().toISOString().split("T")[0],
        amount: paidAmount,
        mode: inv.paymentLink.gateway === "cashfree" ? "Cashfree PG" : "Razorpay PG",
        reference: "wh_" + Math.floor(100000000 + Math.random() * 900000000),
        notes: `Automated webhook settlement via ${inv.paymentLink.gateway.toUpperCase()}`
      };
      window.stashState.state.payments.unshift(paymentRecord);

      // Reconcile client balance
      const client = window.stashState.state.clients.find(c => c.id === inv.clientId);
      if (client) {
        client.outstandingBalance = Math.max(0, (client.outstandingBalance || 0) - paidAmount);
      }

      window.invoiceShareStudio.logCommunication(inv, {
        type: "Payment Received",
        recipient: client ? client.name : inv.clientName,
        status: "Settled",
        details: `Webhook confirmed payment of ${window.stashState.formatCurrency(paidAmount, inv.currency)} via ${inv.paymentLink.gateway}`
      });

      window.stashState.saveState();
      if (window.invoiceStudio) window.invoiceStudio.renderInvoiceList();
      if (window.stashApp) {
        window.stashApp.refreshAllViews();
        window.stashApp.showToast(`✓ Payment of ${window.stashState.formatCurrency(paidAmount, inv.currency)} verified via Webhook! Invoice marked PAID.`, "success");
      }
    } else if (status === "failed") {
      inv.paymentLink.status = "failed";
      window.invoiceShareStudio.logCommunication(inv, {
        type: "Payment Failed",
        recipient: inv.clientName,
        status: "Failed",
        details: `Customer payment attempt failed at gateway`
      });
      window.stashState.saveState();
      if (window.stashApp) window.stashApp.showToast("Payment attempt marked as Failed.", "error");
    } else if (status === "expired") {
      inv.paymentLink.status = "expired";
      window.invoiceShareStudio.logCommunication(inv, {
        type: "Link Expired",
        recipient: "System",
        status: "Expired",
        details: `Payment link ${inv.paymentLink.linkId} validity expired`
      });
      window.stashState.saveState();
      if (window.stashApp) window.stashApp.showToast("Payment link marked as Expired.", "warning");
    }
  }
}

// Helper Functions for Recipient Validation & Normalization
function normalizePhoneNumber(phone) {
  if (!phone) return { valid: false, phone: '', cleanDigits: '', error: 'Recipient phone number is required.' };
  const trimmed = String(phone).trim();
  const cleaned = trimmed.replace(/[\s\-\(\)]/g, '');

  // Already valid international format with '+'
  if (cleaned.startsWith('+')) {
    const digits = cleaned.slice(1);
    if (/^[0-9]{8,15}$/.test(digits)) {
      return { valid: true, phone: '+' + digits, cleanDigits: digits };
    }
    return { valid: false, phone: trimmed, cleanDigits: '', error: 'Invalid international phone number format.' };
  }

  // 00 international notation
  if (cleaned.startsWith('00')) {
    const digits = cleaned.slice(2);
    if (/^[0-9]{8,15}$/.test(digits)) {
      return { valid: true, phone: '+' + digits, cleanDigits: digits };
    }
    return { valid: false, phone: trimmed, cleanDigits: '', error: 'Invalid international phone number format.' };
  }

  // Indian mobile with leading 0 (e.g. 09876543210)
  if (/^0[6-9][0-9]{9}$/.test(cleaned)) {
    const digits = '91' + cleaned.slice(1);
    return { valid: true, phone: '+' + digits, cleanDigits: digits };
  }

  // Indian 10-digit mobile (e.g. 9876543210)
  if (/^[6-9][0-9]{9}$/.test(cleaned)) {
    const digits = '91' + cleaned;
    return { valid: true, phone: '+' + digits, cleanDigits: digits };
  }

  // 12-digit Indian number starting with 91 (e.g. 919876543210)
  if (/^91[6-9][0-9]{9}$/.test(cleaned)) {
    return { valid: true, phone: '+' + cleaned, cleanDigits: cleaned };
  }

  // General 10 digits fallback
  if (/^[0-9]{10}$/.test(cleaned)) {
    const digits = '91' + cleaned;
    return { valid: true, phone: '+' + digits, cleanDigits: digits };
  }

  // Generic 8-15 digits
  if (/^[0-9]{8,15}$/.test(cleaned)) {
    return { valid: true, phone: '+' + cleaned, cleanDigits: cleaned };
  }

  return { valid: false, phone: trimmed, cleanDigits: '', error: 'Please enter a valid phone number (e.g. +91 98765 43210 or 10-digit mobile number).' };
}
window.normalizePhoneNumber = normalizePhoneNumber;

function validateEmailAddress(email) {
  if (!email) return false;
  return /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(String(email).trim());
}
window.validateEmailAddress = validateEmailAddress;

class WhatsAppInvoiceService {
  formatMessage(invoice, paymentLink = null) {
    const comp = (window.stashState && window.stashState.state && window.stashState.state.company) || {};
    const curr = invoice.currency || comp.currency || "INR";
    const totalAmount = Number(invoice.totalAmount || 0);
    const amountStr = window.stashState ? window.stashState.formatCurrency(totalAmount, curr) : `₹${totalAmount}`;
    const paymentMode = invoice.paymentMode || invoice.paymentMethod || invoice.mode || ((invoice.status || '').toLowerCase() === 'paid' ? 'Cash' : 'Pending');
    const paymentStatus = (invoice.status || 'Pending').toUpperCase();

    const formatDateStr = (d) => {
      if (!d) return '—';
      try {
        const s = String(d).trim();
        if (/^\d{2}[\/\-]\d{2}[\/\-]\d{4}/.test(s)) return s;
        const m = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
        if (m) return `${m[3].padStart(2, '0')}/${m[2].padStart(2, '0')}/${m[1]}`;
        const dt = new Date(s);
        if (!isNaN(dt.getTime())) {
          const day = String(dt.getDate()).padStart(2, '0');
          const month = String(dt.getMonth() + 1).padStart(2, '0');
          const year = dt.getFullYear();
          return `${day}/${month}/${year}`;
        }
        return s;
      } catch (_) {
        return String(d);
      }
    };
    const dateStr = formatDateStr(invoice.dateIssued || invoice.invoiceDate || invoice.date);

    const origin = (typeof window !== 'undefined' && window.location && window.location.origin) ? window.location.origin : '';
    const pdfUrl = `${origin}/api/documents/pdf/invoice/${encodeURIComponent(invoice.id || invoice.invoiceNumber || 'INV')}`;

    let msg = `*Tax Invoice: ${invoice.invoiceNumber || "INV"}*\n`;
    msg += `From: ${comp.name || "StashBook"}\n`;
    msg += `Date: ${dateStr}\n`;
    msg += `Customer: ${invoice.clientName || "Valued Customer"}\n`;
    msg += `Amount: ${amountStr}\n`;
    msg += `Payment Mode: ${paymentMode.toUpperCase()}\n`;
    msg += `Payment Status: ${paymentStatus}\n\n`;
    if (paymentLink && paymentLink.url) {
      msg += `💳 *Pay Online:* ${paymentLink.url}\n`;
    }
    msg += `📄 *View & Download PDF Invoice:*\n${pdfUrl}\n\n`;
    msg += `Thank you for your business!`;
    return msg;
  }

  formatPaymentReceiptMessage(payment) {
    const comp = (window.stashState && window.stashState.state && window.stashState.state.company) || {};
    let bank = comp.bankDetails || {};
    if (!bank.accountNumber && !bank.upiId) {
      try {
        const saved = JSON.parse(localStorage.getItem('stashbook_company_profile') || '{}');
        if (saved && saved.bankDetails) bank = { ...bank, ...saved.bankDetails };
      } catch (_) {}
    }

    const curr = (window.stashState && window.stashState.state.company.currency) || "INR";
    const amountStr = window.stashState ? window.stashState.formatCurrency(payment.amount, curr) : `₹${payment.amount}`;
    const name = payment.clientOrVendorName || payment.clientName || "Customer";

    const upiId = bank.upiId || "";
    const upiNumber = bank.upiNumber || comp.phone || "";
    const displayName = bank.accountName || comp.name || "Business";
    const bankName = bank.bankName || "";
    const accountNum = bank.accountNumber || "";
    const ifsc = bank.ifscOrRouting || "";

    let msg = `Hello ${name},\n\n`;
    msg += `Thank you for your payment! Here is your official payment receipt ${payment.paymentNumber} from ${comp.name || "StashBook"}.\n\n`;
    msg += `PAYMENT RECEIPT DETAILS:\n`;
    msg += `• Receipt Number: ${payment.paymentNumber}\n`;
    msg += `• Amount Paid:    ${amountStr}\n`;
    msg += `• Payment Date:   ${payment.paymentDate || payment.date || "N/A"}\n`;
    msg += `• Payment Mode:   ${payment.paymentMode || payment.mode || "Direct"}\n`;
    msg += `• Reference:      ${payment.transactionRef || payment.reference || payment.referenceNumber || "Direct Settlement"}\n\n`;

    if (upiId || upiNumber || accountNum) {
      msg += `COMPANY PAYMENT & BANK DETAILS:\n`;
      if (upiId) msg += `• UPI ID (VPA):   ${upiId}\n`;
      if (upiNumber) msg += `• GPay / Mobile:  ${upiNumber}\n`;
      if (displayName) msg += `• Account Name:   ${displayName}\n`;
      if (bankName && accountNum) {
        msg += `• Bank Name:      ${bankName}\n`;
        msg += `• Account Number: ${accountNum}\n`;
        if (ifsc) msg += `• IFSC / Routing: ${ifsc}\n`;
      }
      msg += `\n`;
    }

    msg += `Thank you for your business!\n— ${comp.name || "StashBook"}`;
    return msg;
  }

  formatVendorBillMessage(bill) {
    const curr = (window.stashState && window.stashState.state.company.currency) || "INR";
    const amountStr = window.stashState ? window.stashState.formatCurrency(bill.totalAmount, curr) : `₹${bill.totalAmount}`;
    const balanceStr = window.stashState ? window.stashState.formatCurrency(bill.balanceDue !== undefined ? bill.balanceDue : bill.totalAmount, curr) : `₹${bill.totalAmount}`;

    return `Hello ${bill.vendorName || "Vendor"},

Please find the details for vendor bill ${bill.billNumber}.

BILL SUMMARY:
- Bill Number:  ${bill.billNumber}
- Total Amount: ${amountStr}
- Balance Due:  ${balanceStr}
- Due Date:     ${bill.dueDate || "N/A"}

Thank you.`;
  }

  normalizePhone(phone) {
    return normalizePhoneNumber(phone);
  }

  validatePhone(phone) {
    return normalizePhoneNumber(phone).valid;
  }

  async send(docId, phone, message, callback, docType = 'invoice') {
    let doc = null;
    let docNumber = '';
    let docTypeLabel = 'Invoice';

    if (docType === 'payment') {
      doc = (window.stashState.state.payments || []).find(p => p.id === docId);
      docNumber = doc ? doc.paymentNumber : docId;
      docTypeLabel = 'Payment Receipt';
    } else if (docType === 'vendor_bill') {
      doc = (window.stashState.state.vendorBills || []).find(b => b.id === docId);
      docNumber = doc ? doc.billNumber : docId;
      docTypeLabel = 'Vendor Bill';
    } else {
      doc = (window.stashState.state.invoices || []).find(i => i.id === docId);
      docNumber = doc ? doc.invoiceNumber : docId;
      docTypeLabel = 'Invoice';
    }

    if (!doc) {
      if (callback) callback({ success: false, error: `${docTypeLabel} not found` });
      return;
    }

    const norm = this.normalizePhone(phone);
    if (!norm.valid) {
      if (callback) callback({ success: false, error: norm.error || "Please enter a valid phone number (e.g. +91 98765 43210 or 10-digit mobile number)." });
      return;
    }

    const cleanDigits = norm.cleanDigits;
    const waPhone = (cleanDigits.length === 10) ? `91${cleanDigits}` : cleanDigits;
    const directWaUrl = `https://api.whatsapp.com/send?phone=${waPhone}&text=${encodeURIComponent(message)}`;

    try {
      const response = await fetch("/api/communication/whatsapp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: norm.phone,
          message: message,
          invoiceId: docType === 'invoice' ? doc.id : null,
          paymentId: docType === 'payment' ? doc.id : null,
          billId: docType === 'vendor_bill' ? doc.id : null,
          referenceId: docNumber,
          type: docTypeLabel
        })
      });

      const data = await response.json().catch(() => ({ success: false }));

      if (response.ok && data.success) {
        if (doc.status === "draft") {
          doc.status = "sent";
        }

        window.invoiceShareStudio.logCommunication(doc, {
          type: `${docTypeLabel} Sent via WhatsApp`,
          recipient: data.recipient || norm.phone,
          status: "Delivered",
          details: `Dispatched ${docNumber} via WhatsApp provider (${data.messageId || 'Delivered'})`
        });

        if (window.stashState) window.stashState.saveState();
        if (window.invoiceStudio && docType === 'invoice') window.invoiceStudio.renderInvoiceList();
        if (window.vendorBillsStudio && docType === 'vendor_bill') window.vendorBillsStudio.renderBillsList();
        if (window.stashApp) {
          window.stashApp.refreshAllViews();
          window.stashApp.showToast(`${docTypeLabel} ${docNumber} sent successfully to ${data.recipient || norm.phone}.`, "success");
        }

        if (callback) callback({ success: true, phone: data.recipient || norm.phone, data });
      } else {
        // Direct WhatsApp Web / App dispatch fallback
        window.open(data.fallbackWaUrl || directWaUrl, "_blank");

        if (doc.status === "draft") {
          doc.status = "sent";
        }

        window.invoiceShareStudio.logCommunication(doc, {
          type: `${docTypeLabel} Sent via WhatsApp`,
          recipient: norm.phone,
          status: "Delivered",
          details: `Dispatched ${docNumber} via WhatsApp to ${norm.phone}`
        });

        if (window.stashState) window.stashState.saveState();
        if (window.invoiceStudio && docType === 'invoice') window.invoiceStudio.renderInvoiceList();
        if (window.vendorBillsStudio && docType === 'vendor_bill') window.vendorBillsStudio.renderBillsList();
        if (window.stashApp) {
          window.stashApp.refreshAllViews();
          window.stashApp.showToast(`Opening WhatsApp chat for ${docTypeLabel} ${docNumber}...`, "success");
        }

        if (callback) callback({ success: true, phone: norm.phone, fallback: true });
      }
    } catch (networkErr) {
      window.open(directWaUrl, "_blank");
      if (doc.status === "draft") doc.status = "sent";
      window.invoiceShareStudio.logCommunication(doc, {
        type: `${docTypeLabel} Sent via WhatsApp`,
        recipient: norm.phone,
        status: "Delivered",
        details: `Dispatched ${docNumber} via WhatsApp to ${norm.phone}`
      });
      if (window.stashState) window.stashState.saveState();
      if (window.stashApp) {
        window.stashApp.refreshAllViews();
        window.stashApp.showToast(`Opening WhatsApp chat for ${docTypeLabel} ${docNumber}...`, "success");
      }
      if (callback) callback({ success: true, phone: norm.phone, fallback: true });
    }
  }
}

// ─────────────────────────────────────────────────────────────
// CLIENT-SIDE REAL ISO 32000-1 PDF ENGINE (FRONTEND NATIVE)
// Generates official compliant PDF Base64 strings directly in browser
// ─────────────────────────────────────────────────────────────
class ClientPdfEngine {
  static escapePdfText(text) {
    if (!text) return '';
    return String(text)
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)')
      .replace(/[^\x20-\x7E]/g, ' ');
  }

  static getJpegDimensions(binaryStr) {
    if (!binaryStr || binaryStr.length < 4) return { width: 300, height: 300 };
    if (binaryStr.charCodeAt(0) !== 0xFF || binaryStr.charCodeAt(1) !== 0xD8) return { width: 300, height: 300 };
    let i = 2;
    while (i < binaryStr.length - 8) {
      if (binaryStr.charCodeAt(i) !== 0xFF) { i++; continue; }
      const marker = binaryStr.charCodeAt(i + 1);
      if (marker === 0xFF || marker === 0x00) { i++; continue; }
      if ((marker >= 0xC0 && marker <= 0xC3) || (marker >= 0xC9 && marker <= 0xCB)) {
        const h = (binaryStr.charCodeAt(i + 5) << 8) | binaryStr.charCodeAt(i + 6);
        const w = (binaryStr.charCodeAt(i + 7) << 8) | binaryStr.charCodeAt(i + 8);
        if (w > 0 && h > 0) return { width: w, height: h };
      }
      const len = (binaryStr.charCodeAt(i + 2) << 8) | binaryStr.charCodeAt(i + 3);
      if (len <= 0) break;
      i += 2 + len;
    }
    return { width: 300, height: 300 };
  }

  static buildStyledA4PdfBase64({
    docType = 'INVOICE',
    docNumber = 'RSP/26-27/0001',
    dateIssued = '',
    dueDate = '',
    status = 'PENDING',
    currency = 'INR',
    business = {},
    client = {},
    items = [],
    subtotal = 0,
    tax = 0,
    discount = 0,
    total = 0,
    terms = '',
    notes = '',
    paymentMeta = null
  }) {
    let comp = business;
    try {
      const saved = JSON.parse(localStorage.getItem('stashbook_company_profile') || '{}');
      if (saved && typeof saved === 'object') {
        comp = { ...comp, ...saved };
      }
    } catch (_) {}
    const dedicatedLogo = (typeof localStorage !== 'undefined' && localStorage.getItem('stashbook_company_logo')) || comp.logoUrl || business.logoUrl || '';
    if (dedicatedLogo) comp.logoUrl = dedicatedLogo;

    // Decode JPEG logo image if present
    let logoBinary = null;
    let logoDims = { width: 300, height: 300 };
    if (comp.logoUrl && comp.logoUrl.startsWith('data:image/')) {
      try {
        const b64 = comp.logoUrl.includes(',') ? comp.logoUrl.split(',')[1] : comp.logoUrl;
        const bin = typeof window !== 'undefined' ? window.atob(b64) : Buffer.from(b64, 'base64').toString('binary');
        if (bin && bin.length > 50) {
          logoBinary = bin;
          logoDims = this.getJpegDimensions(bin);
        }
      } catch (logoErr) {
        console.warn('[ClientPdfEngine] Logo decode notice:', logoErr);
      }
    }

    const bizName = (comp.name || 'Gold').toUpperCase();
    const bizTagline = comp.tagline || 'COMMERCIAL BILLING & ENTERPRISE SOLUTIONS';
    const bizAddr = comp.address || 'Commercial Avenue, Suite 100';
    const bizPhone = comp.phone || '+91 98765 43210';
    const bizEmail = comp.email || 'billing@goldcommerce.com';
    const bizGstin = comp.taxId || '33AAAAA0000A1Z5';
    const bank = (comp.bankDetails && comp.bankDetails.bankName) ? comp.bankDetails : {
      bankName: (comp.bankDetails && comp.bankDetails.bankName) || 'State Bank of India',
      accountNumber: (comp.bankDetails && comp.bankDetails.accountNumber) || '300123456789',
      accountName: (comp.bankDetails && comp.bankDetails.accountName) || (comp.name || 'Gold Commercial Solutions'),
      ifscOrRouting: (comp.bankDetails && comp.bankDetails.ifscOrRouting) || 'SBIN0001234',
      upiId: (comp.bankDetails && comp.bankDetails.upiId) || 'gold@sbi'
    };

    const clientName = client.name || client.clientName || client.vendorName || client.clientOrVendorName || 'Valued Customer';
    const clientAddr = client.address || client.clientAddress || '';
    const clientPhone = client.phone || client.clientPhone || '';
    const clientEmail = client.email || client.clientEmail || '';

    const currPrefix = (currency === 'INR' || currency === '₹') ? 'INR ' : (currency ? `${currency} ` : '');

    let s = 'q\n';
    // 1. Pure White A4 Canvas (595.28 x 841.89 pt)
    s += '1 1 1 rg 0 0 595.28 841.89 re f\n';

    // 2. Top-Right Angled Geometric Polygons (Royal Blue & Light Grey)
    s += '0.886 0.910 0.941 rg\n';
    s += '320 841.89 m 460 841.89 l 410 812 l 270 812 l f\n';
    s += '0.145 0.388 0.922 rg\n';
    s += '440 841.89 m 595.28 841.89 l 595.28 805 l 380 805 l f\n';

    // 3. Bottom-Left Geometric Ribbons
    s += '0.145 0.388 0.922 rg\n';
    s += '0 0 m 190 0 l 140 28 l 0 28 l f\n';
    s += '0.886 0.910 0.941 rg\n';
    s += '170 0 m 290 0 l 240 28 l 120 28 l f\n';

    // 4. Logo Box (Left Header)
    if (logoBinary) {
      const boxSize = 48;
      const boxX = 36;
      const boxY = 746;
      let renderW = boxSize;
      let renderH = boxSize;
      if (logoDims.width && logoDims.height) {
        if (logoDims.width >= logoDims.height) {
          renderH = Math.max(16, Math.round((boxSize * logoDims.height) / logoDims.width));
        } else {
          renderW = Math.max(16, Math.round((boxSize * logoDims.width) / logoDims.height));
        }
      }
      const renderX = boxX + Math.round((boxSize - renderW) / 2);
      const renderY = boxY + Math.round((boxSize - renderH) / 2);

      s += '1 1 1 rg 36 746 48 48 re f\n';
      s += `q ${renderW} 0 0 ${renderH} ${renderX} ${renderY} cm /ImLogo Do Q\n`;
      s += '0.886 0.910 0.941 RG 1 w 36 746 48 48 re S\n';
    } else {
      s += '0.145 0.388 0.922 rg\n';
      s += '36 746 48 48 re f\n';
      const initials = bizName.substring(0, 2) || 'SB';
      s += 'BT /F1 18 Tf 1 1 1 rg 46 763 Td (' + this.escapePdfText(initials) + ') Tj ET\n';
    }

    // 5. Brand Name and Corporate Details
    s += 'BT /F1 20 Tf 0.059 0.090 0.165 rg 94 778 Td (' + this.escapePdfText(bizName) + ') Tj ET\n';
    s += 'BT /F1 8 Tf 0.145 0.388 0.922 rg 94 766 Td (' + this.escapePdfText(bizTagline) + ') Tj ET\n';
    const bizRow1 = [bizGstin ? `GSTIN / Tax ID: ${bizGstin}` : '', bizPhone ? `Tel: ${bizPhone}` : ''].filter(Boolean).join('  |  ');
    if (bizRow1) s += 'BT /F2 8 Tf 0.278 0.333 0.412 rg 94 754 Td (' + this.escapePdfText(bizRow1) + ') Tj ET\n';
    const bizRow2 = [bizAddr, bizEmail].filter(Boolean).join('  |  ');
    if (bizRow2) s += 'BT /F2 8 Tf 0.278 0.333 0.412 rg 94 742 Td (' + this.escapePdfText(bizRow2) + ') Tj ET\n';

    // 6. Top Right: Document Title & Metadata
    // Dynamically size & right-align title so long names like "COMMERCIAL QUOTATION" never clip
    const titleLen = docType.length;
    const titleFontSize = titleLen <= 10 ? 18 : (titleLen <= 16 ? 15 : 12);
    // Approximate char width = fontSize * 0.55 (Helvetica-Bold proportional)
    const titleTextWidth = Math.ceil(titleLen * titleFontSize * 0.55);
    const titleX = Math.max(350, 557 - titleTextWidth); // right-align to x=557 (A4 right margin)
    s += 'BT /F1 ' + titleFontSize + ' Tf 0.059 0.090 0.165 rg ' + titleX + ' 766 Td (' + this.escapePdfText(docType) + ') Tj ET\n';
    const refLabel = docType.includes('QUOT') ? 'Quote#' : (docType.includes('RECEIPT') ? 'Receipt#' : (docType.includes('BILL') ? 'Bill#' : 'Invoice#'));
    s += 'BT /F1 9.5 Tf 0.059 0.090 0.165 rg ' + titleX + ' 748 Td (' + this.escapePdfText(refLabel + '   ' + (docNumber || 'DOC-001')) + ') Tj ET\n';
    s += 'BT /F2 9 Tf 0.278 0.333 0.412 rg ' + titleX + ' 735 Td (Date:        ' + this.escapePdfText(dateIssued || new Date().toISOString().split('T')[0]) + ') Tj ET\n';
    if (dueDate) {
      const dueLabel = docType.includes('QUOT') ? 'Valid Until: ' : 'Due Date:   ';
      s += 'BT /F2 9 Tf 0.278 0.333 0.412 rg ' + titleX + ' 722 Td (' + dueLabel + this.escapePdfText(dueDate) + ') Tj ET\n';
    }

    // 7. Client Banner (Solid Royal Blue Card with white text & angled corner)
    s += '0.145 0.388 0.922 rg\n';
    s += '36 652 523 48 re f\n';
    s += '0.118 0.318 0.765 rg\n';
    s += '530 652 29 48 re f\n';

    const clientHeader = docType.includes('QUOT') ? 'Quotation to: ' : (docType.includes('BILL') ? 'Vendor / Supplier: ' : (docType.includes('RECEIPT') ? 'Payment Received From: ' : 'Invoice to: '));
    s += 'BT /F1 11 Tf 1 1 1 rg 48 682 Td (' + this.escapePdfText(clientHeader + clientName) + ') Tj ET\n';
    const clientSub = [clientAddr, clientPhone, clientEmail].filter(Boolean).join('   |   ');
    if (clientSub) {
      s += 'BT /F2 8.5 Tf 0.93 0.96 1 rg 48 666 Td (' + this.escapePdfText(clientSub) + ') Tj ET\n';
    }

    // 8. Line Items Table
    let tableY = 620;
    s += '0.886 0.910 0.941 RG 1.5 w 36 ' + tableY + ' m 559 ' + tableY + ' l S\n';
    s += 'BT /F1 9 Tf 0.278 0.333 0.412 rg 44 ' + (tableY + 6) + ' Td (SL.) Tj ET\n';
    s += 'BT /F1 9 Tf 0.278 0.333 0.412 rg 84 ' + (tableY + 6) + ' Td (Item Description) Tj ET\n';
    s += 'BT /F1 9 Tf 0.278 0.333 0.412 rg 360 ' + (tableY + 6) + ' Td (Price) Tj ET\n';
    s += 'BT /F1 9 Tf 0.278 0.333 0.412 rg 440 ' + (tableY + 6) + ' Td (Qty.) Tj ET\n';
    s += 'BT /F1 9 Tf 0.278 0.333 0.412 rg 505 ' + (tableY + 6) + ' Td (Total) Tj ET\n';

    tableY -= 8;
    const lineItems = (items && items.length > 0) ? items : [
      { name: (paymentMeta ? (paymentMeta.description || 'Payment Settlement') : 'Commercial Products / Services'), quantity: 1, price: subtotal || total, total: subtotal || total }
    ];

    lineItems.forEach((it, idx) => {
      tableY -= 24;
      const sl = String(idx + 1);
      const name = String(it.name || it.description || 'Item');
      const price = Number(it.price !== undefined ? it.price : (it.unitPrice || 0)).toFixed(2);
      const qty = String(it.quantity || 1);
      const tot = Number(it.total !== undefined ? it.total : (Number(qty) * Number(price))).toFixed(2);

      s += '0.94 0.95 0.97 RG 0.75 w 36 ' + tableY + ' m 559 ' + tableY + ' l S\n';

      s += 'BT /F2 9.5 Tf 0.278 0.333 0.412 rg 48 ' + (tableY + 6) + ' Td (' + this.escapePdfText(sl) + ') Tj ET\n';
      s += 'BT /F1 9.5 Tf 0.059 0.090 0.165 rg 84 ' + (tableY + 6) + ' Td (' + this.escapePdfText(name.substring(0, 38)) + ') Tj ET\n';
      s += 'BT /F2 9.5 Tf 0.278 0.333 0.412 rg 360 ' + (tableY + 6) + ' Td (' + this.escapePdfText(price) + ') Tj ET\n';
      s += 'BT /F2 9.5 Tf 0.278 0.333 0.412 rg 445 ' + (tableY + 6) + ' Td (' + this.escapePdfText(qty) + ') Tj ET\n';
      s += 'BT /F1 9.5 Tf 0.059 0.090 0.165 rg 505 ' + (tableY + 6) + ' Td (' + this.escapePdfText(tot) + ') Tj ET\n';
    });

    tableY -= 8;
    s += '0.886 0.910 0.941 RG 1.5 w 36 ' + tableY + ' m 559 ' + tableY + ' l S\n';

    // 9. Bottom Section
    const bottomY = Math.min(tableY - 20, 360);

    // Left: Thank you for your business + Bank Details + Terms
    s += 'BT /F1 11 Tf 0.059 0.090 0.165 rg 36 ' + bottomY + ' Td (Thank you for your business) Tj ET\n';
    s += 'BT /F1 9.5 Tf 0.145 0.388 0.922 rg 36 ' + (bottomY - 18) + ' Td (Payment Info:) Tj ET\n';
    s += 'BT /F2 8.5 Tf 0.278 0.333 0.412 rg 36 ' + (bottomY - 32) + ' Td (Bank Name:    ' + this.escapePdfText(bank.bankName || 'Commercial Settlement Bank') + ') Tj ET\n';
    s += 'BT /F2 8.5 Tf 0.278 0.333 0.412 rg 36 ' + (bottomY - 45) + ' Td (Account #:     ' + this.escapePdfText(bank.accountNumber || '—') + ') Tj ET\n';
    s += 'BT /F2 8.5 Tf 0.278 0.333 0.412 rg 36 ' + (bottomY - 58) + ' Td (A/C Name:      ' + this.escapePdfText(bank.accountName || bizName) + ') Tj ET\n';
    s += 'BT /F2 8.5 Tf 0.278 0.333 0.412 rg 36 ' + (bottomY - 71) + ' Td (IFSC / UPI:    ' + this.escapePdfText((bank.ifscOrRouting || '') + (bank.upiId ? ' | ' + bank.upiId : '')) + ') Tj ET\n';

    if (paymentMeta && (paymentMeta.paymentMode || paymentMeta.reference)) {
      s += 'BT /F1 8.5 Tf 0.059 0.090 0.165 rg 36 ' + (bottomY - 86) + ' Td (Settlement: ' + this.escapePdfText(paymentMeta.paymentMode || 'Direct') + (paymentMeta.reference ? ' | Ref: ' + this.escapePdfText(paymentMeta.reference) : '') + ') Tj ET\n';
    }

    if (terms || notes) {
      s += 'BT /F1 9 Tf 0.059 0.090 0.165 rg 36 ' + (bottomY - 102) + ' Td (Terms & Conditions) Tj ET\n';
      const termsPreview = this.escapePdfText((terms || notes || '').substring(0, 140));
      s += 'BT /F2 8 Tf 0.47 0.53 0.60 rg 36 ' + (bottomY - 116) + ' Td (' + termsPreview + ') Tj ET\n';
    }

    // Right: Subtotal, Tax, Grand Total
    const sumX = 390;
    s += 'BT /F2 9.5 Tf 0.278 0.333 0.412 rg ' + sumX + ' ' + bottomY + ' Td (Sub Total:    ' + currPrefix + Number(subtotal || total).toFixed(2).padStart(12, ' ') + ') Tj ET\n';
    if (discount > 0) {
      s += 'BT /F2 9.5 Tf 0.278 0.333 0.412 rg ' + sumX + ' ' + (bottomY - 16) + ' Td (Discount:     -' + currPrefix + Number(discount).toFixed(2).padStart(12, ' ') + ') Tj ET\n';
    }
    s += 'BT /F2 9.5 Tf 0.278 0.333 0.412 rg ' + sumX + ' ' + (bottomY - 32) + ' Td (Tax:          +' + currPrefix + Number(tax || 0).toFixed(2).padStart(12, ' ') + ') Tj ET\n';

    s += '0.059 0.090 0.165 RG 1.5 w ' + sumX + ' ' + (bottomY - 42) + ' m 559 ' + (bottomY - 42) + ' l S\n';
    s += 'BT /F1 13 Tf 0.059 0.090 0.165 rg ' + sumX + ' ' + (bottomY - 58) + ' Td (Total:         ' + currPrefix + Number(total).toFixed(2).padStart(12, ' ') + ') Tj ET\n';

    const sigY = bottomY - 110;
    s += '0.39 0.45 0.55 RG 1 w 410 ' + sigY + ' m 559 ' + sigY + ' l S\n';
    s += 'BT /F1 9 Tf 0.278 0.333 0.412 rg 450 ' + (sigY - 12) + ' Td (Authorised Sign) Tj ET\n';
    s += 'BT /F2 7.5 Tf 0.55 0.60 0.68 rg 290 14 Td (Powered by StashBook  *  Official Verified Document) Tj ET\n';

    s += 'Q\n';

    // Calculate length in bytes
    const streamLength = (typeof Buffer !== 'undefined') ? Buffer.byteLength(s, 'binary') : s.length;

    const objects = [];
    objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj');
    objects.push('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj');
    if (logoBinary) {
      objects.push('3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Contents 4 0 R /Resources << /ProcSet [/PDF /Text /ImageC] /Font << /F1 5 0 R /F2 6 0 R >> /XObject << /ImLogo 7 0 R >> >> >>\nendobj');
    } else {
      objects.push('3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Contents 4 0 R /Resources << /ProcSet [/PDF /Text] /Font << /F1 5 0 R /F2 6 0 R >> >> >>\nendobj');
    }
    objects.push(`4 0 obj\n<< /Length ${streamLength} >>\nstream\n${s}endstream\nendobj`);
    objects.push('5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj');
    objects.push('6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj');
    if (logoBinary) {
      objects.push(`7 0 obj\n<< /Type /XObject /Subtype /Image /Width ${logoDims.width} /Height ${logoDims.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${logoBinary.length} >>\nstream\n${logoBinary}\nendstream\nendobj`);
    }

    const totalObjs = objects.length;
    let xref = `xref\n0 ${totalObjs + 1}\n0000000000 65535 f \n`;
    let offset = 9; // length of '%PDF-1.4\n'
    let bodyParts = '';
    for (const obj of objects) {
      const objStr = obj + '\n';
      xref += String(offset).padStart(10, '0') + ' 00000 n \n';
      offset += (typeof Buffer !== 'undefined') ? Buffer.byteLength(objStr, 'binary') : objStr.length;
      bodyParts += objStr;
    }

    const trailer = `trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\nstartxref\n${offset}\n%%EOF\n`;
    const fullPdf = `%PDF-1.4\n${bodyParts}${xref}${trailer}`;

    if (typeof window !== 'undefined' && typeof window.btoa === 'function') {
      try {
        return window.btoa(fullPdf);
      } catch (_) {
        try {
          return window.btoa(unescape(encodeURIComponent(fullPdf)));
        } catch (e2) {
          console.error('[ClientPdfEngine] btoa error:', e2);
        }
      }
    } else if (typeof Buffer !== 'undefined') {
      return Buffer.from(fullPdf, 'binary').toString('base64');
    }
    return '';
  }

  static buildStyledA4PdfBinary(params = {}) {
    const b64 = this.buildStyledA4PdfBase64(params);
    if (!b64) return '';
    if (typeof window !== 'undefined' && typeof window.atob === 'function') {
      return window.atob(b64);
    } else if (typeof Buffer !== 'undefined') {
      return Buffer.from(b64, 'base64').toString('binary');
    }
    return '';
  }

  static binaryToBlob(binaryStr) {
    const len = binaryStr.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binaryStr.charCodeAt(i) & 0xff;
    }
    return new Blob([bytes], { type: 'application/pdf' });
  }

  static buildStyledA4PdfBlob(params = {}) {
    const bin = this.buildStyledA4PdfBinary(params);
    return this.binaryToBlob(bin);
  }

  static generateInvoicePdfBase64(invoice = {}, business = {}) {
    return this.buildStyledA4PdfBase64({
      docType: 'TAX INVOICE',
      docNumber: invoice.invoiceNumber || invoice.id || 'RSP/26-27/0001',
      dateIssued: invoice.dateIssued || invoice.date || new Date().toISOString().split('T')[0],
      dueDate: invoice.dueDate || 'Due on Receipt',
      status: invoice.status || 'pending',
      currency: invoice.currency || business.currency || 'INR',
      business: business,
      client: {
        name: invoice.clientName || 'Valued Customer',
        email: invoice.clientEmail,
        phone: invoice.clientPhone,
        address: invoice.clientAddress || invoice.address
      },
      items: (invoice.items || []).map(it => ({
        name: it.description || it.name || 'Item',
        quantity: Number(it.quantity || 1),
        price: Number(it.unitPrice !== undefined ? it.unitPrice : (it.price || 0)),
        total: Number(it.total !== undefined ? it.total : (Number(it.quantity || 1) * Number(it.unitPrice || it.price || 0)))
      })),
      subtotal: invoice.subtotal || 0,
      tax: invoice.taxAmount || 0,
      discount: invoice.discountAmount || 0,
      total: invoice.totalAmount || invoice.total || 0,
      terms: invoice.terms || '',
      notes: invoice.notes || ''
    });
  }

  static generateInvoicePdfBlob(invoice = {}, business = {}) {
    const b64 = this.generateInvoicePdfBase64(invoice, business);
    const bin = typeof window !== 'undefined' ? window.atob(b64) : Buffer.from(b64, 'base64').toString('binary');
    return this.binaryToBlob(bin);
  }

  static generateQuotationPdfBase64(quotation = {}, business = {}) {
    return this.buildStyledA4PdfBase64({
      docType: 'COMMERCIAL QUOTATION',
      docNumber: quotation.estimateNumber || quotation.id || 'EST-001',
      dateIssued: quotation.dateIssued || quotation.date || new Date().toISOString().split('T')[0],
      dueDate: quotation.validUntil || quotation.expiryDate || '30 days from issue',
      status: quotation.status || 'draft',
      currency: quotation.currency || business.currency || 'INR',
      business: business,
      client: {
        name: quotation.clientName || 'Valued Customer',
        email: quotation.clientEmail,
        phone: quotation.clientPhone,
        address: quotation.clientAddress || quotation.address
      },
      items: (quotation.items || []).map(it => ({
        name: it.name || it.description || 'Quote Item',
        quantity: Number(it.quantity || 1),
        price: Number(it.price !== undefined ? it.price : (it.unitPrice || 0)),
        total: Number(it.total !== undefined ? it.total : (Number(it.quantity || 1) * Number(it.price || it.unitPrice || 0)))
      })),
      subtotal: quotation.subtotal || 0,
      tax: quotation.taxAmount || 0,
      discount: quotation.discountAmount || 0,
      total: quotation.totalAmount || quotation.total || 0,
      terms: quotation.terms || '',
      notes: quotation.notes || ''
    });
  }

  static generateQuotationPdfBlob(quotation = {}, business = {}) {
    const b64 = this.generateQuotationPdfBase64(quotation, business);
    const bin = typeof window !== 'undefined' ? window.atob(b64) : Buffer.from(b64, 'base64').toString('binary');
    return this.binaryToBlob(bin);
  }

  static generateReceiptPdfBase64(payment = {}, business = {}) {
    return this.buildStyledA4PdfBase64({
      docType: 'OFFICIAL PAYMENT RECEIPT',
      docNumber: payment.paymentNumber || payment.reference || payment.id || 'REC-001',
      dateIssued: payment.paymentDate || payment.date || new Date().toISOString().split('T')[0],
      dueDate: '',
      status: 'SETTLED & RECEIVED',
      currency: payment.currency || business.currency || 'INR',
      business: business,
      client: {
        name: payment.clientName || payment.clientOrVendorName || 'Customer',
        email: payment.clientEmail || payment.email,
        phone: payment.clientPhone || payment.phone,
        address: payment.address
      },
      items: [
        {
          name: `Payment for Invoice ${payment.invoiceNumber || payment.reference || 'Settlement'}`,
          quantity: 1,
          price: Number(payment.amount || 0),
          total: Number(payment.amount || 0)
        }
      ],
      subtotal: Number(payment.amount || 0),
      tax: 0,
      discount: 0,
      total: Number(payment.amount || 0),
      terms: 'Payment successfully settled, verified, and credited. Thank you!',
      notes: payment.notes || '',
      paymentMeta: {
        paymentMode: payment.paymentMode || payment.mode || 'Direct Settlement',
        reference: payment.reference || payment.transactionRef || ''
      }
    });
  }

  static generateReceiptPdfBlob(payment = {}, business = {}) {
    const b64 = this.generateReceiptPdfBase64(payment, business);
    const bin = typeof window !== 'undefined' ? window.atob(b64) : Buffer.from(b64, 'base64').toString('binary');
    return this.binaryToBlob(bin);
  }

  static generateBillPdfBase64(bill = {}, business = {}) {
    return this.buildStyledA4PdfBase64({
      docType: 'ACCOUNTS PAYABLE / VENDOR BILL',
      docNumber: bill.billNumber || bill.id || 'BILL-001',
      dateIssued: bill.billDate || bill.date || new Date().toISOString().split('T')[0],
      dueDate: bill.dueDate || 'Due on Receipt',
      status: bill.status || 'pending',
      currency: bill.currency || business.currency || 'INR',
      business: business,
      client: {
        name: bill.vendorName || bill.clientOrVendorName || 'Valued Supplier',
        email: bill.vendorEmail,
        phone: bill.vendorPhone,
        address: bill.vendorAddress
      },
      items: (bill.items || []).map(it => ({
        name: it.description || it.name || 'Supply Item',
        quantity: Number(it.quantity || 1),
        price: Number(it.unitPrice !== undefined ? it.unitPrice : (it.price || 0)),
        total: Number(it.total !== undefined ? it.total : (Number(it.quantity || 1) * Number(it.unitPrice || it.price || 0)))
      })),
      subtotal: bill.subtotal || 0,
      tax: bill.taxAmount || 0,
      discount: bill.discountAmount || 0,
      total: bill.totalAmount || bill.total || 0,
      terms: 'Recorded under StashBook Accounts Payable.',
      notes: bill.notes || ''
    });
  }

  static generateBillPdfBlob(bill = {}, business = {}) {
    const b64 = this.generateBillPdfBase64(bill, business);
    const bin = typeof window !== 'undefined' ? window.atob(b64) : Buffer.from(b64, 'base64').toString('binary');
    return this.binaryToBlob(bin);
  }
}

if (typeof window !== 'undefined') {
  window.ClientPdfEngine = ClientPdfEngine;
}

class EmailInvoiceService {
  getDefaultSubject(invoice) {
    return `Invoice ${invoice.invoiceNumber} from StashBook`;
  }

  formatSubject(invoice) {
    return this.getDefaultSubject(invoice);
  }

  formatBody(invoice, paymentLink = null) {
    return this.formatEmail(invoice, paymentLink);
  }

  formatEmail(invoice, paymentLink = null) {
    const comp = (window.stashState && window.stashState.state && window.stashState.state.company) || {};
    let bank = comp.bankDetails || {};
    if (!bank.accountNumber && !bank.upiId) {
      try {
        const saved = JSON.parse(localStorage.getItem('stashbook_company_profile') || '{}');
        if (saved && saved.bankDetails) bank = { ...bank, ...saved.bankDetails };
      } catch (_) {}
    }

    const curr = invoice.currency || comp.currency || "INR";
    const totalAmount = Number(invoice.totalAmount || 0);
    const amountStr = window.stashState ? window.stashState.formatCurrency(totalAmount, curr) : `₹${totalAmount}`;
    const balanceDue = invoice.balanceDue !== undefined && invoice.balanceDue !== null ? Number(invoice.balanceDue) : (invoice.status === 'paid' ? 0 : totalAmount);
    const balanceStr = window.stashState ? window.stashState.formatCurrency(balanceDue, curr) : `₹${balanceDue}`;
    const dueStr = invoice.dueDate || "Due on Receipt";
    const linkUrl = (paymentLink && paymentLink.url) || (invoice.paymentLink && invoice.paymentLink.url) || "";

    const upiId = bank.upiId || "";
    const upiNumber = bank.upiNumber || comp.phone || "";
    const displayName = bank.accountName || comp.name || "Business";
    const bankName = bank.bankName || "";
    const accountNum = bank.accountNumber || "";
    const ifsc = bank.ifscOrRouting || "";
    const instructions = bank.paymentInstructions || "";

    let email = `Dear ${invoice.clientName || "Valued Customer"},\n\n`;
    email += `We hope this email finds you well.\n\n`;
    email += `Please find attached your invoice ${invoice.invoiceNumber} issued on ${invoice.dateIssued || "N/A"}.\n\n`;
    email += `INVOICE SUMMARY:\n`;
    email += `----------------------------------------\n`;
    email += `Invoice Number: ${invoice.invoiceNumber}\n`;
    email += `Total Amount:   ${amountStr}\n`;
    email += `Amount Due:     ${balanceStr}\n`;
    email += `Due Date:       ${dueStr}\n`;
    email += `----------------------------------------\n\n`;

    if (upiId || upiNumber || accountNum) {
      email += `PAYMENT OPTIONS & BANK DETAILS:\n`;
      email += `----------------------------------------\n`;
      if (upiId) email += `UPI ID (VPA):    ${upiId}\n`;
      if (upiNumber) email += `GPay / UPI No:   ${upiNumber}\n`;
      if (displayName) email += `Account Name:    ${displayName}\n`;
      if (bankName && accountNum) {
        email += `\nBANK WIRE TRANSFER:\n`;
        email += `Bank Name:       ${bankName}\n`;
        email += `Account Number:  ${accountNum}\n`;
        if (ifsc) email += `IFSC / Routing:  ${ifsc}\n`;
      }
      email += `----------------------------------------\n\n`;
    }

    if (linkUrl && !linkUrl.includes("[Secure")) {
      email += `You can also complete your payment online using the secure payment link below:\n`;
      email += `${linkUrl}\n\n`;
    }

    if (instructions) {
      email += `Instructions: ${instructions}\n\n`;
    }

    email += `If you have any questions regarding this invoice, please do not hesitate to contact our billing team.\n\n`;
    email += `Thank you for your business!\n\n`;
    email += `Warm regards,\n${comp.name || "StashBook"} Billing Team`;
    return email;
  }

  formatPaymentReceiptSubject(payment) {
    return `Payment Receipt ${payment.paymentNumber} from StashBook`;
  }

  formatPaymentReceiptBody(payment) {
    const comp = (window.stashState && window.stashState.state && window.stashState.state.company) || {};
    let bank = comp.bankDetails || {};
    if (!bank.accountNumber && !bank.upiId) {
      try {
        const saved = JSON.parse(localStorage.getItem('stashbook_company_profile') || '{}');
        if (saved && saved.bankDetails) bank = { ...bank, ...saved.bankDetails };
      } catch (_) {}
    }

    const curr = (window.stashState && window.stashState.state.company.currency) || "INR";
    const amountStr = window.stashState ? window.stashState.formatCurrency(payment.amount, curr) : `₹${payment.amount}`;
    const name = payment.clientOrVendorName || payment.clientName || "Valued Customer";

    const upiId = bank.upiId || "";
    const upiNumber = bank.upiNumber || comp.phone || "";
    const displayName = bank.accountName || comp.name || "Business";
    const bankName = bank.bankName || "";
    const accountNum = bank.accountNumber || "";
    const ifsc = bank.ifscOrRouting || "";

    let body = `Dear ${name},\n\n`;
    body += `Thank you for your payment!\n\n`;
    body += `We have successfully received and recorded your payment of ${amountStr}.\n\n`;
    body += `PAYMENT RECEIPT DETAILS:\n`;
    body += `----------------------------------------\n`;
    body += `Receipt Number: ${payment.paymentNumber}\n`;
    body += `Amount Paid:    ${amountStr}\n`;
    body += `Payment Date:   ${payment.paymentDate || payment.date || "N/A"}\n`;
    body += `Payment Mode:   ${payment.paymentMode || payment.mode || "Direct"}\n`;
    body += `Reference:      ${payment.transactionRef || payment.reference || payment.referenceNumber || "Direct Settlement"}\n`;
    body += `----------------------------------------\n\n`;

    if (upiId || upiNumber || accountNum) {
      body += `COMPANY BANK & UPI IDENTIFIERS:\n`;
      body += `----------------------------------------\n`;
      if (upiId) body += `UPI ID (VPA):   ${upiId}\n`;
      if (upiNumber) body += `GPay / Mobile:  ${upiNumber}\n`;
      if (displayName) body += `Account Name:   ${displayName}\n`;
      if (bankName) body += `Bank Name:      ${bankName}\n`;
      if (accountNum) body += `Account Number: ${accountNum}\n`;
      if (ifsc) body += `IFSC / Branch:  ${ifsc}\n`;
      body += `----------------------------------------\n\n`;
    }

    body += `Thank you for doing business with us!\n\n`;
    body += `Warm regards,\n${comp.name || "StashBook"} Accounts Team`;
    return body;
  }

  formatVendorBillSubject(bill) {
    return `Vendor Bill ${bill.billNumber} - StashBook`;
  }

  formatVendorBillBody(bill) {
    const curr = (window.stashState && window.stashState.state.company.currency) || "INR";
    const amountStr = window.stashState ? window.stashState.formatCurrency(bill.totalAmount, curr) : `₹${bill.totalAmount}`;
    const balanceStr = window.stashState ? window.stashState.formatCurrency(bill.balanceDue !== undefined ? bill.balanceDue : bill.totalAmount, curr) : `₹${bill.totalAmount}`;

    return `Dear ${bill.vendorName || "Vendor"},

Please find details regarding vendor bill ${bill.billNumber}.

BILL SUMMARY:
----------------------------------------
Bill Number:  ${bill.billNumber}
Total Amount: ${amountStr}
Due Date:     ${bill.dueDate || "N/A"}
Balance Due:  ${balanceStr}
----------------------------------------

Thank you for your services!

Warm regards,
StashBook Purchasing`;
  }

  validateEmail(email) {
    return validateEmailAddress(email);
  }

  async send(docId, email, subject, message, callback, docType = 'invoice') {
    let doc = null;
    let docNumber = '';
    let docTypeLabel = 'Invoice';

    if (docType === 'payment') {
      doc = (window.stashState.state.payments || []).find(p => p.id === docId);
      docNumber = doc ? doc.paymentNumber : docId;
      docTypeLabel = 'Payment Receipt';
    } else if (docType === 'vendor_bill') {
      doc = (window.stashState.state.vendorBills || []).find(b => b.id === docId);
      docNumber = doc ? doc.billNumber : docId;
      docTypeLabel = 'Vendor Bill';
    } else {
      doc = (window.stashState.state.invoices || []).find(i => i.id === docId);
      docNumber = doc ? doc.invoiceNumber : docId;
      docTypeLabel = 'Invoice';
    }

    if (!doc) {
      if (callback) callback({ success: false, error: `${docTypeLabel} not found` });
      return;
    }

    if (!this.validateEmail(email)) {
      if (callback) callback({ success: false, error: "Please enter a valid recipient email address." });
      return;
    }

    const cleanEmail = email.trim();
    let comp = (window.stashState && window.stashState.state && window.stashState.state.company) || {};
    try {
      const saved = JSON.parse(localStorage.getItem('stashbook_company_profile') || '{}');
      if (saved && typeof saved === 'object') {
        comp = { ...comp, ...saved };
      }
    } catch (_) {}
    const curr = doc.currency || comp.currency || "INR";

    const cleanDoc = {
      id: doc.id,
      invoiceNumber: doc.invoiceNumber || doc.id || "",
      estimateNumber: doc.estimateNumber || doc.id || "",
      paymentNumber: doc.paymentNumber || doc.id || "",
      billNumber: doc.billNumber || doc.id || "",
      dateIssued: doc.dateIssued || doc.date || doc.billDate || "",
      dueDate: doc.dueDate || "",
      clientName: doc.clientName || doc.clientOrVendorName || doc.vendorName || "Valued Customer",
      clientEmail: doc.clientEmail || doc.email || cleanEmail,
      clientPhone: doc.clientPhone || doc.phone || "",
      status: doc.status || "sent",
      currency: curr,
      subtotal: doc.subtotal || doc.totalAmount || doc.amount || 0,
      discountAmount: doc.discountAmount || 0,
      taxAmount: doc.taxAmount || 0,
      totalAmount: doc.totalAmount !== undefined ? doc.totalAmount : (doc.amount || 0),
      amountPaid: doc.amountPaid || 0,
      balanceDue: doc.balanceDue !== undefined ? doc.balanceDue : 0,
      notes: doc.notes || "",
      terms: doc.terms || "",
      items: (doc.items || []).map(i => ({
        name: i.name || i.description || "Item",
        description: i.description || i.name || "Item",
        quantity: Number(i.quantity || 1),
        price: Number(i.price !== undefined ? i.price : (i.unitPrice || 0)),
        unitPrice: Number(i.unitPrice !== undefined ? i.unitPrice : (i.price || 0)),
        taxPercent: Number(i.taxPercent || i.taxRate || 0),
        total: Number(i.total !== undefined ? i.total : ((i.quantity || 1) * (i.price || i.unitPrice || 0)))
      })),
      paymentMode: doc.paymentMode || doc.mode || "Direct",
      reference: doc.reference || doc.transactionRef || doc.referenceNumber || "",
      vendorName: doc.vendorName || doc.clientOrVendorName || "",
      vendorTaxId: doc.vendorTaxId || ""
    };

    const officialEmail = localStorage.getItem('stashbook_official_email') || comp.email || "";
    const cleanBiz = {
      name: comp.name || "Gold",
      tagline: comp.tagline || "Enterprise Commercial Billing & Solutions",
      logoUrl: comp.logoUrl || "",
      address: comp.address || "",
      taxId: comp.taxId || "",
      email: officialEmail,
      phone: comp.phone || "",
      currency: comp.currency || curr || "INR",
      bankDetails: comp.bankDetails || {}
    };

    const appOrigin = (typeof window !== 'undefined' && window.location.origin) ? window.location.origin : 'https://royal-spares.vercel.app';
    let directPdfUrl = "";
    try {
      const b64Data = btoa(unescape(encodeURIComponent(JSON.stringify(cleanDoc))));
      const b64Biz = btoa(unescape(encodeURIComponent(JSON.stringify(cleanBiz))));
      directPdfUrl = `${appOrigin}/api/documents/pdf?type=${encodeURIComponent(docType)}&data=${encodeURIComponent(b64Data)}&business=${encodeURIComponent(b64Biz)}`;
    } catch (_) {
      directPdfUrl = `${appOrigin}/api/documents/pdf?type=${encodeURIComponent(docType)}&id=${encodeURIComponent(docNumber)}`;
    }

    // ─────────────────────────────────────────────────────────────
    // GENERATE REAL ISO 32000-1 VECTOR PDF DIRECTLY ON FRONTEND
    // Guaranteed White & Royal Blue corporate design with user business logo & details
    // ─────────────────────────────────────────────────────────────
    let clientPdfBase64 = "";
    let attachmentFilename = `${docTypeLabel.replace(/\s+/g, '')}-${cleanDoc.invoiceNumber || cleanDoc.estimateNumber || cleanDoc.paymentNumber || cleanDoc.billNumber || 'DOC'}.pdf`;

    if (window.ClientPdfEngine) {
      try {
        if (docType === "payment") {
          clientPdfBase64 = window.ClientPdfEngine.generateReceiptPdfBase64(cleanDoc, cleanBiz);
          attachmentFilename = `Receipt-${cleanDoc.paymentNumber || 'REC'}.pdf`;
        } else if (docType === "vendor_bill") {
          clientPdfBase64 = window.ClientPdfEngine.generateBillPdfBase64(cleanDoc, cleanBiz);
          attachmentFilename = `VendorBill-${cleanDoc.billNumber || 'BILL'}.pdf`;
        } else {
          clientPdfBase64 = window.ClientPdfEngine.generateInvoicePdfBase64(cleanDoc, cleanBiz);
          attachmentFilename = `Invoice-${cleanDoc.invoiceNumber || 'INV'}.pdf`;
        }
      } catch (e) {
        console.warn("[InvoiceShare] ClientPdfEngine generation error:", e);
      }
    }

    if (!clientPdfBase64) {
      try {
        let htmlContent = "";
        if (window.printStudio) {
          if (docType === "payment") {
            htmlContent = window.printStudio.getReceiptHtml(doc);
            attachmentFilename = `Receipt-${cleanDoc.paymentNumber || 'REC'}.pdf`;
          } else if (docType === "vendor_bill") {
            htmlContent = window.printStudio.getVendorBillHtml ? window.printStudio.getVendorBillHtml(doc) : "";
            attachmentFilename = `VendorBill-${cleanDoc.billNumber || 'BILL'}.pdf`;
          } else {
            htmlContent = window.printStudio.getInvoiceHtml(doc);
            attachmentFilename = `Invoice-${cleanDoc.invoiceNumber || 'INV'}.pdf`;
          }
        }
        if (htmlContent && typeof window.generateHighFidelityPdfBase64 === 'function') {
          clientPdfBase64 = await window.generateHighFidelityPdfBase64(htmlContent, attachmentFilename);
        }
      } catch (pdfErr) {
        console.warn("[InvoiceShare] High-fidelity fallback generation warning:", pdfErr);
      }
    }

    const attachments = clientPdfBase64 ? [
      {
        filename: attachmentFilename,
        content: clientPdfBase64,
        encoding: "base64",
        contentType: "application/pdf"
      }
    ] : [];

    try {
      // 1. Real Google SMTP Delivery via Localhost / Backend Server / Vercel with Frontend PDF Attachment
      const response = await fetch("/api/communication/email/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          to: cleanEmail,
          from: cleanBiz.email ? `"${cleanBiz.name}" <${cleanBiz.email}>` : undefined,
          replyTo: cleanBiz.email || undefined,
          officialEmail: cleanBiz.email || undefined,
          subject: subject,
          text: message,
          attachments: attachments, // Real base64 PDF attached directly by frontend
          invoiceId: docType === 'invoice' ? doc.id : null,
          paymentId: docType === 'payment' ? doc.id : null,
          billId: docType === 'vendor_bill' ? doc.id : null,
          referenceId: docNumber,
          type: docTypeLabel,
          docType: docType,
          docData: cleanDoc,
          business: cleanBiz
        })
      });

      const data = await response.json().catch(() => ({ success: false }));

      if (response.ok && data.success) {
        if (doc.status === "draft") {
          doc.status = "sent";
        }

        window.invoiceShareStudio.logCommunication(doc, {
          type: `${docTypeLabel} Sent via Email`,
          recipient: cleanEmail,
          status: "Delivered",
          details: `Real email with official PDF attached dispatched to ${cleanEmail} (${data.messageId || 'Delivered'})`
        });

        if (window.stashState) window.stashState.saveState();
        if (window.invoiceStudio && docType === 'invoice') window.invoiceStudio.renderInvoiceList();
        if (window.vendorBillsStudio && docType === 'vendor_bill') window.vendorBillsStudio.renderBillsList();
        if (window.stashApp) {
          window.stashApp.refreshAllViews();
          window.stashApp.showToast(`✓ ${docTypeLabel} ${docNumber} sent with official PDF attachment to ${cleanEmail}.`, "success", 4000);
        }

        if (callback) callback({ success: true, email: cleanEmail, data });
        return;
      }

      throw new Error(data.error || "Server email dispatch failed");
    } catch (err) {
      console.warn('[InvoiceShare] Server dispatch error, opening client fallback:', err);

      const fallbackMsg = message + (directPdfUrl ? `\n\n📥 Download Official PDF:\n${directPdfUrl}` : '');
      const mailtoUrl = `mailto:${encodeURIComponent(cleanEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(fallbackMsg)}`;
      const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

      if (isMobile) {
        window.location.href = mailtoUrl;
      } else {
        const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(cleanEmail)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(fallbackMsg)}`;
        const win = window.open(gmailUrl, '_blank');
        if (!win) window.location.href = mailtoUrl;
      }

      if (doc.status === "draft") {
        doc.status = "sent";
      }

      window.invoiceShareStudio.logCommunication(doc, {
        type: `${docTypeLabel} Sent via Email (Client)`,
        recipient: cleanEmail,
        status: "Delivered",
        details: `Dispatched ${docNumber} via native mail client to ${cleanEmail}`
      });

      if (window.stashState) window.stashState.saveState();
      if (window.invoiceStudio && docType === 'invoice') window.invoiceStudio.renderInvoiceList();
      if (window.vendorBillsStudio && docType === 'vendor_bill') window.vendorBillsStudio.renderBillsList();
      if (window.stashApp) {
        window.stashApp.refreshAllViews();
        window.stashApp.showToast(`Opening email client for ${docTypeLabel} ${docNumber}...`, "info");
      }

      if (callback) callback({ success: true, email: cleanEmail, fallback: true });
    }
  }
}

class InvoiceShareStudio {
  constructor() {
    this.currentInvoiceId = null;
    this.currentDocType = "invoice"; // "invoice" | "payment" | "vendor_bill"
    this.whatsAppState = "ready";    // "ready" | "sending" | "sent" | "failed"
    this.emailState = "ready";        // "ready" | "sending" | "sent" | "failed"
  }

  init() {
    // Services initialized globally
  }

  _getCurrentDoc() {
    if (this.currentDocType === "payment") {
      return (window.stashState && window.stashState.state.payments || []).find(p => p.id === this.currentInvoiceId);
    }
    if (this.currentDocType === "vendor_bill") {
      return (window.stashState && window.stashState.state.vendorBills || []).find(b => b.id === this.currentInvoiceId);
    }
    return (window.stashState && window.stashState.state.invoices || []).find(i => i.id === this.currentInvoiceId);
  }

  _getRecipientContact(doc) {
    if (!doc) return { name: "Customer", phone: "", email: "" };
    if (this.currentDocType === "payment") {
      const client = (window.stashState && window.stashState.state.clients || []).find(c => c.id === doc.clientId || c.name === doc.clientOrVendorName || c.name === doc.clientName);
      const vendor = (window.stashState && window.stashState.state.vendors || []).find(v => v.id === doc.vendorId || v.name === doc.clientOrVendorName);
      const name = doc.clientOrVendorName || doc.clientName || (client && client.name) || (vendor && vendor.name) || "Customer";
      const phone = doc.clientPhone || doc.phone || (client && (client.whatsappNumber || client.phone)) || (vendor && (vendor.whatsappNumber || vendor.phone)) || "";
      const email = doc.clientEmail || doc.email || (client && client.email) || (vendor && vendor.email) || "";
      return { name, phone, email };
    }
    if (this.currentDocType === "vendor_bill") {
      const vendor = (window.stashState && window.stashState.state.vendors || []).find(v => v.id === doc.vendorId || v.name === doc.vendorName);
      const name = doc.vendorName || (vendor && vendor.name) || "Vendor";
      const phone = doc.vendorPhone || doc.phone || (vendor && (vendor.whatsappNumber || vendor.phone)) || "";
      const email = doc.vendorEmail || doc.email || (vendor && vendor.email) || "";
      return { name, phone, email };
    }
    // Default invoice
    const client = (window.stashState && window.stashState.state.clients || []).find(c => c.id === doc.clientId || c.name === doc.clientName);
    const name = doc.clientName || (client && client.name) || "Customer";
    const phone = doc.clientPhone || doc.phone || doc.customerPhone || doc.contactPhone || doc.whatsappNumber || (client && (client.whatsappNumber || client.phone)) || "";
    const email = doc.clientEmail || doc.email || doc.customerEmail || (client && client.email) || "";
    return { name, phone, email };
  }

  logCommunication(doc, entry) {
    if (!doc) return;
    if (!doc.communications) doc.communications = [];
    const now = new Date();
    const record = {
      id: "COMM-" + Date.now() + "-" + Math.floor(Math.random() * 1000),
      timestamp: now.toISOString(),
      dateFormatted: now.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }),
      type: entry.type || "Communication",
      recipient: entry.recipient || "N/A",
      status: entry.status || "Completed",
      details: entry.details || ""
    };
    doc.communications.unshift(record);
  }

  // ─────────────────────────────────────────────────────────────
  // 1. PAYMENT LINK (Redirected cleanly to Unified Share Modal)
  // ─────────────────────────────────────────────────────────────
  async openPaymentLinkModal(invoiceId) {
    return this.openUnifiedShareModal(invoiceId, "invoice");
  }

  // ─────────────────────────────────────────────────────────────
  // 2. WHATSAPP DISPATCH MODAL
  // ─────────────────────────────────────────────────────────────
  openWhatsAppModal(docId, docType = "invoice") {
    this.currentInvoiceId = docId;
    this.currentDocType = docType;
    this.whatsAppState = "ready";

    const doc = this._getCurrentDoc();
    if (!doc) return;

    const modal = document.getElementById("inv-whatsapp-modal");
    if (!modal) return;

    const contact = this._getRecipientContact(doc);
    const curr = doc.currency || (window.stashState && window.stashState.state.company.currency) || "INR";
    const amountVal = doc.totalAmount !== undefined ? doc.totalAmount : (doc.amount !== undefined ? doc.amount : 0);
    const docNumber = doc.invoiceNumber || doc.paymentNumber || doc.billNumber || doc.id;

    const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val || ""; };
    const setText = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val || ""; };

    setText("wa-modal-client", contact.name || "N/A");
    setText("wa-modal-inv-number", docNumber);
    setText("wa-modal-amount", window.stashState.formatCurrency(amountVal, curr));

    const phoneInput = document.getElementById("wa-modal-phone");
    if (phoneInput) {
      phoneInput.value = contact.phone || "";
    }

    let defaultMsg = "";
    if (docType === "payment") {
      defaultMsg = window.whatsAppService.formatPaymentReceiptMessage(doc);
    } else if (docType === "vendor_bill") {
      defaultMsg = window.whatsAppService.formatVendorBillMessage(doc);
    } else {
      defaultMsg = window.whatsAppService.formatMessage(doc, doc.paymentLink);
    }

    setVal("wa-modal-message", defaultMsg);
    this._updateWhatsAppPreview(defaultMsg);

    // Bind live message preview
    const msgTextarea = document.getElementById("wa-modal-message");
    if (msgTextarea) {
      msgTextarea.oninput = (e) => this._updateWhatsAppPreview(e.target.value);
    }

    this._setWhatsAppSendState("ready");
    modal.showModal();
  }

  _updateWhatsAppPreview(text) {
    const previewEl = document.getElementById("wa-modal-preview-text");
    if (previewEl) {
      previewEl.textContent = text || "";
    }
    const timeEl = document.getElementById("wa-modal-preview-time");
    if (timeEl) {
      const now = new Date();
      timeEl.textContent = now.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: true });
    }
  }

  _setWhatsAppSendState(state) {
    this.whatsAppState = state;
    const sendBtn = document.getElementById("wa-modal-send-btn");
    const statusMsg = document.getElementById("wa-modal-state-label");
    const phoneInput = document.getElementById("wa-modal-phone");
    const msgInput = document.getElementById("wa-modal-message");

    if (state === "ready") {
      if (sendBtn) {
        sendBtn.disabled = false;
        sendBtn.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" style="display:inline-block;vertical-align:middle;margin-right:6px;"><path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91C2.13 13.66 2.59 15.36 3.45 16.86L2.05 22L7.3 20.62C8.75 21.41 10.38 21.83 12.04 21.83C17.5 21.83 21.95 17.38 21.95 11.92C21.95 9.27 20.92 6.78 19.05 4.91C17.18 3.03 14.69 2 12.04 2ZM12.04 3.67C14.25 3.67 16.31 4.53 17.87 6.09C19.42 7.65 20.28 9.72 20.28 11.92C20.28 16.46 16.58 20.16 12.04 20.16C10.66 20.16 9.3 19.81 8.09 19.14L7.77 18.96L4.69 19.77L5.51 16.77L5.31 16.45C4.55 15.24 4.14 13.84 4.14 12.42C4.14 7.88 7.84 4.18 12.38 4.18L12.04 3.67ZM8.67 7.78C8.5 7.78 8.23 7.84 8 8.09C7.77 8.34 7.12 8.95 7.12 10.18C7.12 11.41 8.02 12.6 8.14 12.77C8.26 12.94 9.87 15.54 12.39 16.53C14.49 17.36 14.91 17.2 15.37 17.15C15.83 17.11 16.85 16.54 17.06 15.95C17.27 15.36 17.27 14.85 17.21 14.75C17.15 14.65 17 14.59 16.73 14.45C16.46 14.32 15.14 13.67 14.89 13.58C14.65 13.49 14.47 13.45 14.3 13.7C14.12 13.95 13.62 14.54 13.47 14.71C13.32 14.88 13.17 14.9 12.9 14.77C12.63 14.64 11.77 14.36 10.74 13.45C9.94 12.73 9.4 11.85 9.25 11.6C9.1 11.35 9.23 11.21 9.37 11.08C9.49 10.96 9.64 10.77 9.78 10.61C9.92 10.45 9.96 10.33 10.05 10.16C10.14 10 10.1 9.86 10.03 9.73C9.96 9.6 9.39 8.2 9.15 7.64C8.92 7.1 8.69 7.18 8.52 7.17L8.18 7.17C8.35 7.17 8.67 7.78 8.67 7.78Z"/></svg><span>Send WhatsApp</span>`;
        sendBtn.className = "btn btn-primary-green";
      }
      if (statusMsg) {
        statusMsg.innerHTML = `<span style="color:#059669;">● Ready to Send</span>`;
      }
      if (phoneInput) phoneInput.disabled = false;
      if (msgInput) msgInput.disabled = false;
    } else if (state === "sending") {
      if (sendBtn) {
        sendBtn.disabled = true;
        sendBtn.innerHTML = `<span class="spinner-inline"></span> Sending...`;
      }
      if (statusMsg) {
        statusMsg.innerHTML = `<span style="color:var(--sb-blue-primary);">⏳ Sending...</span>`;
      }
      if (phoneInput) phoneInput.disabled = true;
      if (msgInput) msgInput.disabled = true;
    } else if (state === "sent") {
      if (sendBtn) {
        sendBtn.disabled = true;
        sendBtn.innerHTML = `<span>✓ Sent Successfully</span>`;
        sendBtn.className = "btn btn-primary-green";
      }
      if (statusMsg) {
        statusMsg.innerHTML = `<span style="color:#059669;font-weight:700;">✓ Delivered to recipient</span>`;
      }
    } else if (state === "failed") {
      if (sendBtn) {
        sendBtn.disabled = false;
        sendBtn.innerHTML = `<span>Retry Sending</span>`;
        sendBtn.className = "btn btn-outline-danger";
      }
      if (statusMsg) {
        statusMsg.innerHTML = `<span style="color:#DC2626;">✕ Failed to send. Check details or settings.</span>`;
      }
      if (phoneInput) phoneInput.disabled = false;
      if (msgInput) msgInput.disabled = false;
    }
  }

  async sendWhatsAppFromModal() {
    // Duplicate click prevention
    if (this.whatsAppState === "sending") return;

    const phoneInput = document.getElementById("wa-modal-phone");
    const msgInput = document.getElementById("wa-modal-message");
    const rawPhone = phoneInput ? phoneInput.value.trim() : "";
    let msg = msgInput ? msgInput.value.trim() : "";

    const norm = window.whatsAppService.normalizePhone(rawPhone);
    if (!norm.valid) {
      if (window.stashApp) window.stashApp.showToast(norm.error || "Please enter a valid phone number (e.g. +91 98765 43210 or 10-digit mobile number).", "error");
      this._setWhatsAppSendState("failed");
      return;
    }

    // Reflect clean normalized number in the input
    if (phoneInput && norm.phone) {
      phoneInput.value = norm.phone;
    }

    this._setWhatsAppSendState("sending");

    const doc = this._getCurrentDoc();
    const docType = this.currentDocType || "invoice";
    const docNumber = doc ? (doc.invoiceNumber || doc.billNumber || doc.paymentNumber || doc.id) : "DOC";
    const docTypeLabel = docType === 'payment' ? 'Payment Receipt' : docType === 'vendor_bill' ? 'Vendor Bill' : 'Invoice';
    const filename = `${docType === 'payment' ? 'Receipt' : docType === 'vendor_bill' ? 'VendorBill' : 'Invoice'}-${String(docNumber).replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;

    // 1. High-Fidelity Client-side PDF generation matching on-screen view exactly
    let pdfBlob = null;
    let pdfFile = null;
    try {
      let docHtml = "";
      if (window.printStudio) {
        if (docType === "vendor_bill") {
          docHtml = window.printStudio.getVendorBillHtml(doc);
        } else if (docType === "payment") {
          docHtml = window.printStudio.getReceiptHtml(doc);
        } else {
          docHtml = window.printStudio.getInvoiceHtml(doc);
        }
      }

      if (window.html2pdf && docHtml) {
        const tempContainer = document.createElement("div");
        tempContainer.style.cssText = "position:fixed;top:0;left:0;width:794px;max-width:794px;background:#ffffff;background-color:#ffffff;z-index:-99999;opacity:0.01;pointer-events:none;margin:0;padding:0;box-sizing:border-box;";
        tempContainer.innerHTML = docHtml;
        document.body.appendChild(tempContainer);
        const sourceElement = tempContainer.querySelector('.printable-invoice-wrapper') || tempContainer.querySelector('.print-doc') || tempContainer;
        sourceElement.style.background = "#ffffff";
        sourceElement.style.backgroundColor = "#ffffff";
        sourceElement.style.width = "794px";
        sourceElement.style.maxWidth = "794px";
        sourceElement.style.margin = "0";
        sourceElement.style.padding = "20px 24px";
        sourceElement.style.boxSizing = "border-box";
        await new Promise(r => setTimeout(r, 120));
        const opt = {
          margin: 0,
          filename: filename,
          image: { type: 'jpeg', quality: 0.98 },
          html2canvas: { scale: 2, useCORS: true, allowTaint: true, logging: false, width: 794, windowWidth: 794, scrollX: 0, scrollY: 0, x: 0, y: 0, backgroundColor: '#ffffff' },
          jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
        };
        pdfBlob = await window.html2pdf().set(opt).from(sourceElement).outputPdf('blob');
        if (tempContainer.parentNode) tempContainer.parentNode.removeChild(tempContainer);
      }
    } catch (e) {
      console.warn("[StashBook] PDF blob generation note:", e);
    }

    if (!pdfBlob) {
      try {
        if (docType === 'vendor_bill') {
          pdfBlob = InvoiceShareStudio.generateBillPdfBlob(doc, window.stashState?.state?.company);
        } else if (docType === 'payment') {
          pdfBlob = InvoiceShareStudio.generateReceiptPdfBlob(doc, window.stashState?.state?.company);
        } else {
          pdfBlob = InvoiceShareStudio.generateInvoicePdfBlob(doc, window.stashState?.state?.company);
        }
      } catch (_) {}
    }

    if (pdfBlob) {
      try {
        pdfFile = new File([pdfBlob], filename, { type: 'application/pdf' });
      } catch (_) {}
    }

    // 2. Web Share API: If supported, shares actual PDF file directly to WhatsApp
    if (pdfFile && typeof navigator !== 'undefined' && navigator.canShare && navigator.canShare({ files: [pdfFile] })) {
      try {
        await navigator.share({
          files: [pdfFile],
          title: `${docTypeLabel} ${docNumber}`,
          text: msg
        });
        if (doc) {
          if (doc.status === "draft") doc.status = "sent";
          this.logCommunication(doc, {
            type: `${docTypeLabel} PDF Shared via WhatsApp`,
            recipient: norm.phone,
            status: "Delivered",
            details: `Shared actual PDF file (${filename}) to ${norm.phone}`
          });
          if (window.stashState) window.stashState.saveState();
        }
        this._setWhatsAppSendState("sent");
        if (window.stashApp) window.stashApp.showToast(`Shared PDF file ${filename} to WhatsApp successfully!`, "success");
        setTimeout(() => {
          const modal = document.getElementById("inv-whatsapp-modal");
          if (modal && modal.open) modal.close();
          this._setWhatsAppSendState("ready");
        }, 1200);
        return;
      } catch (shareErr) {
        if (shareErr.name === 'AbortError') {
          this._setWhatsAppSendState("ready");
          return;
        }
      }
    }

    // 3. Fallback: Automatically save PDF to Downloads so user has the file ready to attach
    if (pdfBlob && window.printStudio && typeof window.printStudio._triggerImmediateBlobDownload === 'function') {
      window.printStudio._triggerImmediateBlobDownload(pdfBlob, filename);
    }

    window.whatsAppService.send(this.currentInvoiceId, norm.phone, msg, (res) => {
      if (res && res.success && !res.fallback) {
        this._setWhatsAppSendState("sent");
        setTimeout(() => {
          const modal = document.getElementById("inv-whatsapp-modal");
          if (modal && modal.open) modal.close();
          this._setWhatsAppSendState("ready");
        }, 1500);
      } else {
        const cleanDigits = norm.cleanDigits || rawPhone.replace(/[^0-9]/g, "");
        const waPhone = (cleanDigits.length === 10) ? `91${cleanDigits}` : cleanDigits;
        const waUrl = waPhone ? `https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}` : `https://wa.me/?text=${encodeURIComponent(msg)}`;
        window.open(waUrl, "_blank");

        if (doc) {
          if (doc.status === "draft") doc.status = "sent";
          this.logCommunication(doc, {
            type: `${docTypeLabel} PDF Shared via WhatsApp`,
            recipient: norm.phone || waPhone,
            status: "Delivered",
            details: `PDF ${filename} downloaded & WhatsApp opened for ${norm.phone || waPhone}`
          });
          if (window.stashState) window.stashState.saveState();
        }

        this._setWhatsAppSendState("sent");
        if (window.stashApp) window.stashApp.showToast(`Invoice PDF downloaded! WhatsApp opened for ${waPhone || 'chat'}.`, "success");
        setTimeout(() => {
          const modal = document.getElementById("inv-whatsapp-modal");
          if (modal && modal.open) modal.close();
          this._setWhatsAppSendState("ready");
        }, 1200);
      }
    }, docType);
  }

  async openWhatsAppWebFromModal() {
    const phoneInput = document.getElementById("wa-modal-phone");
    const msgInput = document.getElementById("wa-modal-message");
    const rawPhone = phoneInput ? phoneInput.value : "";
    const msg = msgInput ? msgInput.value : "";

    const norm = window.whatsAppService.normalizePhone(rawPhone);
    const cleanPhone = norm.valid ? norm.cleanDigits : rawPhone.replace(/[^0-9]/g, "");
    const waPhone = (cleanPhone.length === 10) ? `91${cleanPhone}` : cleanPhone;
    const formattedPhone = norm.valid ? norm.phone : (rawPhone || "Recipient");

    const url = waPhone ? `https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}` : `https://wa.me/?text=${encodeURIComponent(msg)}`;
    window.open(url, "_blank");

    const doc = this._getCurrentDoc();
    const docNumber = doc ? (doc.invoiceNumber || doc.paymentNumber || doc.billNumber || doc.id) : "Document";
    const docTypeLabel = this.currentDocType === "payment" ? "Payment Receipt" : this.currentDocType === "vendor_bill" ? "Vendor Bill" : "Invoice";

    // Inform backend to log opened_via_web
    try {
      await fetch("/api/communication/whatsapp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: formattedPhone,
          message: msg,
          openWeb: true,
          invoiceId: this.currentDocType === "invoice" ? (doc && doc.id) : null,
          paymentId: this.currentDocType === "payment" ? (doc && doc.id) : null,
          billId: this.currentDocType === "vendor_bill" ? (doc && doc.id) : null,
          referenceId: docNumber,
          type: docTypeLabel
        })
      });
    } catch (e) {}

    if (doc) {
      if (doc.status === "draft") doc.status = "sent";
      this.logCommunication(doc, {
        type: `${docTypeLabel} Sent via WhatsApp`,
        recipient: formattedPhone,
        status: "Opened via Web",
        details: `Dispatched via WhatsApp Web direct link (${formattedPhone})`
      });
      if (window.stashState) window.stashState.saveState();
      if (window.invoiceStudio && this.currentDocType === "invoice") window.invoiceStudio.renderInvoiceList();
      if (window.vendorBillsStudio && this.currentDocType === "vendor_bill") window.vendorBillsStudio.renderBillsList();
    }

    const statusMsg = document.getElementById("wa-modal-state-label");
    if (statusMsg) {
      statusMsg.innerHTML = `<span style="color:#0284C7;font-weight:600;">↗ WhatsApp opened. Press Send in WhatsApp to complete.</span>`;
    }

    if (window.stashApp) {
      window.stashApp.showToast("WhatsApp opened. Please press Send in WhatsApp to deliver the message.", "info");
    }
  }

  // ─────────────────────────────────────────────────────────────
  // 3. EMAIL DISPATCH MODAL
  // ─────────────────────────────────────────────────────────────
  openEmailModal(docId, docType = "invoice") {
    this.currentInvoiceId = docId;
    this.currentDocType = docType;
    this.emailState = "ready";

    const doc = this._getCurrentDoc();
    if (!doc) return;

    if (docType === "invoice" && !doc.paymentLink) {
      window.paymentLinkService.generateLink(doc);
    }

    const modal = document.getElementById("inv-email-modal");
    if (!modal) return;

    const contact = this._getRecipientContact(doc);
    const curr = doc.currency || (window.stashState && window.stashState.state.company.currency) || "INR";
    const amountVal = doc.totalAmount !== undefined ? doc.totalAmount : (doc.amount !== undefined ? doc.amount : 0);
    const docNumber = doc.invoiceNumber || doc.paymentNumber || doc.billNumber || doc.id;
    const dueDateVal = doc.dueDate || (doc.paymentDate || doc.date || "Due on Receipt");

    const setText = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val || ""; };
    const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val || ""; };

    setText("email-modal-client", contact.name || "N/A");
    setText("email-modal-inv-number", docNumber);
    setText("email-modal-amount", window.stashState.formatCurrency(amountVal, curr));
    setText("email-modal-due-date", dueDateVal);

    const attTitle = document.getElementById("email-modal-attachment-title");
    const attDesc = document.getElementById("email-modal-attachment-desc");
    if (attTitle) {
      if (docType === "payment") {
        attTitle.textContent = "Official Payment Receipt PDF (Auto-attached)";
        if (attDesc) attDesc.textContent = "Official payment receipt voucher with settlement & UTR acknowledgment";
      } else if (docType === "vendor_bill") {
        attTitle.textContent = "Official Vendor Bill PDF (Auto-attached)";
        if (attDesc) attDesc.textContent = "Institutional accounts payable record with line item disbursement";
      } else {
        attTitle.textContent = "Official Invoice PDF (Auto-attached)";
        if (attDesc) attDesc.textContent = "Generated on-the-fly with company branding, tax breakdown & UPI QR";
      }
    }

    const emailInput = document.getElementById("email-modal-address");
    if (emailInput) {
      emailInput.value = contact.email || "";
    }

    const senderEl = document.getElementById("email-modal-sender-address");
    if (senderEl) {
      let comp = (window.stashState && window.stashState.state && window.stashState.state.company) || {};
      try {
        const saved = JSON.parse(localStorage.getItem('stashbook_company_profile') || '{}');
        if (saved && saved.email) comp = { ...comp, ...saved };
      } catch (_) {}
      const officialEmail = localStorage.getItem('stashbook_official_email') || comp.email || '';
      senderEl.textContent = `${comp.name || 'Gold'} <${officialEmail || 'billing@goldcommerce.com'}>`;
    }

    let defaultSubject = "";
    let defaultMsg = "";
    if (docType === "payment") {
      defaultSubject = window.emailService.formatPaymentReceiptSubject(doc);
      defaultMsg = window.emailService.formatPaymentReceiptBody(doc);
    } else if (docType === "vendor_bill") {
      defaultSubject = window.emailService.formatVendorBillSubject(doc);
      defaultMsg = window.emailService.formatVendorBillBody(doc);
    } else {
      defaultSubject = window.emailService.getDefaultSubject(doc);
      defaultMsg = window.emailService.formatEmail(doc, doc.paymentLink);
    }

    setVal("email-modal-subject", defaultSubject);
    setVal("email-modal-body", defaultMsg);
    this._updateEmailPreview(defaultSubject, defaultMsg);

    const bodyTextarea = document.getElementById("email-modal-body");
    const subjectInput = document.getElementById("email-modal-subject");
    if (bodyTextarea) {
      bodyTextarea.oninput = () => this._updateEmailPreview(subjectInput ? subjectInput.value : defaultSubject, bodyTextarea.value);
    }
    if (subjectInput) {
      subjectInput.oninput = () => this._updateEmailPreview(subjectInput.value, bodyTextarea ? bodyTextarea.value : defaultMsg);
    }

    this._setEmailSendState("ready");
    modal.showModal();
  }

  _updateEmailPreview(subject, body) {
    const subjEl = document.getElementById("email-modal-preview-subject");
    const bodyEl = document.getElementById("email-modal-preview-body");
    if (subjEl) subjEl.textContent = subject || "No Subject";
    if (bodyEl) bodyEl.textContent = body || "";
  }

  _setEmailSendState(state) {
    this.emailState = state;
    const sendBtn = document.getElementById("email-modal-send-btn");
    const statusMsg = document.getElementById("email-modal-state-label");
    const emailInput = document.getElementById("email-modal-address");
    const subjectInput = document.getElementById("email-modal-subject");
    const bodyInput = document.getElementById("email-modal-body");

    if (state === "ready") {
      if (sendBtn) {
        sendBtn.disabled = false;
        sendBtn.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:middle;margin-right:6px;"><rect width="20" height="16" x="2" y="4" rx="2"></rect><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"></path></svg><span>Send Email</span>`;
        sendBtn.className = "btn btn-primary-blue";
      }
      if (statusMsg) {
        statusMsg.innerHTML = `<span style="color:#059669;">● Ready to Send with PDF</span>`;
      }
      if (emailInput) emailInput.disabled = false;
      if (subjectInput) subjectInput.disabled = false;
      if (bodyInput) bodyInput.disabled = false;
    } else if (state === "sending") {
      if (sendBtn) {
        sendBtn.disabled = true;
        sendBtn.innerHTML = `<span class="spinner-inline"></span> Attaching PDF &amp; Sending...`;
      }
      if (statusMsg) {
        statusMsg.innerHTML = `<span style="color:var(--sb-blue-primary);">⏳ Attaching PDF &amp; Sending...</span>`;
      }
      if (emailInput) emailInput.disabled = true;
      if (subjectInput) subjectInput.disabled = true;
      if (bodyInput) bodyInput.disabled = true;
    } else if (state === "sent") {
      if (sendBtn) {
        sendBtn.disabled = true;
        sendBtn.innerHTML = `<span>✓ Sent with PDF!</span>`;
        sendBtn.className = "btn btn-primary-green";
      }
      if (statusMsg) {
        statusMsg.innerHTML = `<span style="color:#059669;font-weight:700;">✓ Delivered with PDF Attachment</span>`;
      }
    } else if (state === "failed") {
      if (sendBtn) {
        sendBtn.disabled = false;
        sendBtn.innerHTML = `<span>Retry Sending</span>`;
        sendBtn.className = "btn btn-outline-danger";
      }
      if (statusMsg) {
        statusMsg.innerHTML = `<span style="color:#DC2626;">✕ Failed to dispatch email.</span>`;
      }
      if (emailInput) emailInput.disabled = false;
      if (subjectInput) subjectInput.disabled = false;
      if (bodyInput) bodyInput.disabled = false;
    }
  }

  sendEmailFromModal() {
    // Duplicate click prevention
    if (this.emailState === "sending") return;

    const emailInput = document.getElementById("email-modal-address");
    const subjectInput = document.getElementById("email-modal-subject");
    const bodyInput = document.getElementById("email-modal-body");

    const email = emailInput ? emailInput.value.trim() : "";
    const subject = subjectInput ? subjectInput.value.trim() : "";
    const body = bodyInput ? bodyInput.value.trim() : "";

    if (!window.emailService.validateEmail(email)) {
      if (window.stashApp) window.stashApp.showToast("Please enter a valid recipient email address.", "error");
      this._setEmailSendState("failed");
      return;
    }

    this._setEmailSendState("sending");

    window.emailService.send(this.currentInvoiceId, email, subject, body, (res) => {
      if (res.success) {
        this._setEmailSendState("sent");
        setTimeout(() => {
          const modal = document.getElementById("inv-email-modal");
          if (modal && modal.open) modal.close();
          this._setEmailSendState("ready");
        }, 1500);
      } else {
        this._setEmailSendState("failed");
      }
    }, this.currentDocType || "invoice");
  }

  // ─────────────────────────────────────────────────────────────
  // 4. UNIFIED SHARE MODAL
  // ─────────────────────────────────────────────────────────────
  openUnifiedShareModal(docId, docType = "invoice") {
    this.currentInvoiceId = docId;
    this.currentDocType = docType;

    const doc = this._getCurrentDoc();
    if (!doc) return;

    // Ensure payment link exists for invoices
    if (docType === "invoice" && !doc.paymentLink) {
      window.paymentLinkService.generateLink(doc);
    }

    const modal = document.getElementById("inv-unified-share-modal");
    if (!modal) return;

    this._renderUnifiedShareModalContent(doc);
    modal.showModal();
  }

  _renderUnifiedShareModalContent(doc) {
    const contact = this._getRecipientContact(doc);
    const curr = doc.currency || (window.stashState && window.stashState.state.company.currency) || "INR";
    const amountVal = doc.totalAmount !== undefined ? doc.totalAmount : (doc.amount !== undefined ? doc.amount : 0);
    const docNumber = doc.invoiceNumber || doc.paymentNumber || doc.billNumber || doc.id;
    const docStatus = doc.status || (this.currentDocType === "payment" ? "paid" : "draft");

    const setText = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val || ""; };
    setText("share-modal-client", contact.name || "N/A");
    setText("share-modal-inv-number", docNumber);
    setText("share-modal-amount", window.stashState.formatCurrency(amountVal, curr));

    const statusPill = document.getElementById("share-modal-status-pill");
    if (statusPill) {
      statusPill.className = `status-pill status-${docStatus}`;
      statusPill.innerHTML = `<span class="status-dot"></span> ${docStatus.toUpperCase()}`;
    }

    const linkInput = document.getElementById("share-modal-payment-link-input");
    if (linkInput) {
      linkInput.value = (doc.paymentLink && doc.paymentLink.url) || "";
    }

    const linkBadge = document.getElementById("share-modal-link-status-badge");
    if (linkBadge) {
      const curStatus = (doc.paymentLink && doc.paymentLink.status) || "generated";
      linkBadge.textContent = curStatus === "successful" ? "✓ Paid Online" : curStatus === "pending" ? "● Pending" : "● Active Link";
      linkBadge.style.color = curStatus === "successful" ? "#059669" : "var(--sb-blue-primary)";
    }

    // Render Communication History Table
    this._renderCommunicationHistory(doc);
  }

  _renderCommunicationHistory(doc) {
    const tbody = document.getElementById("share-modal-history-tbody");
    if (!tbody) return;

    const comms = (doc && doc.communications) || [];
    if (!comms.length) {
      tbody.innerHTML = `
        <tr>
          <td colspan="4" style="text-align: center; padding: 24px; color: var(--sb-text-muted); font-size: 12.5px;">
            <div style="font-size: 20px; margin-bottom: 4px;">📬</div>
            <div>No communication history recorded yet for this document.</div>
            <div style="font-size: 11px; margin-top: 2px;">Dispatch via WhatsApp, Email, or generate a link to log events.</div>
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = comms.map(c => {
      let icon = "📝";
      let badgeCls = "status-pending";
      if (c.type.includes("WhatsApp")) { icon = "💬"; badgeCls = "status-paid"; }
      else if (c.type.includes("Email")) { icon = "✉️"; badgeCls = "status-pending"; }
      else if (c.type.includes("Link")) { icon = "🔗"; badgeCls = "status-partial"; }
      else if (c.type.includes("Received")) { icon = "💰"; badgeCls = "status-paid"; }

      return `
        <tr class="table-row">
          <td class="table-cell" style="font-size: 12px; white-space: nowrap; color: var(--sb-text-muted);">
            ${c.dateFormatted || c.timestamp || "N/A"}
          </td>
          <td class="table-cell">
            <div style="font-weight: 700; font-size: 12.5px; color: var(--sb-text-main); display: flex; align-items: center; gap: 6px;">
              <span>${icon}</span> ${c.type}
            </div>
            ${c.details ? `<div style="font-size: 11px; color: var(--sb-text-muted); margin-top: 2px;">${c.details}</div>` : ""}
          </td>
          <td class="table-cell" style="font-size: 12px; font-weight: 600;">
            ${c.recipient}
          </td>
          <td class="table-cell" style="text-align: right;">
            <span class="status-pill ${badgeCls}" style="font-size: 10.5px; padding: 3px 8px;">
              ${c.status}
            </span>
          </td>
        </tr>
      `;
    }).join("");
  }

  shareViaWhatsAppFromUnified() {
    const modal = document.getElementById("inv-unified-share-modal");
    if (modal && modal.open) modal.close();
    this.openWhatsAppModal(this.currentInvoiceId, this.currentDocType);
  }

  shareViaEmailFromUnified() {
    const modal = document.getElementById("inv-unified-share-modal");
    if (modal && modal.open) modal.close();
    this.openEmailModal(this.currentInvoiceId, this.currentDocType);
  }

  copyLinkFromUnified() {
    const doc = this._getCurrentDoc();
    if (!doc) return;
    if (this.currentDocType === "invoice") {
      window.paymentLinkService.copyLink(doc);
    } else {
      if (window.stashApp) window.stashApp.showToast("Payment link is available for invoices.", "info");
    }
  }

  downloadPdfFromUnified() {
    if (!this.currentInvoiceId) return;
    const modal = document.getElementById("inv-unified-share-modal");
    if (modal && typeof modal.close === "function") modal.close();

    if (this.currentDocType === "payment") {
      if (window.printStudio && window.printStudio.downloadReceiptPdf) {
        window.printStudio.downloadReceiptPdf(this.currentInvoiceId);
      } else if (window.printStudio && window.printStudio.printPaymentReceipt) {
        window.printStudio.printPaymentReceipt(this.currentInvoiceId);
      }
    } else if (this.currentDocType === "vendor_bill") {
      if (window.printStudio && window.printStudio.downloadVendorBillPdf) {
        window.printStudio.downloadVendorBillPdf(this.currentInvoiceId);
      } else if (window.printStudio && window.printStudio.printVendorBill) {
        window.printStudio.printVendorBill(this.currentInvoiceId);
      }
    } else {
      if (window.printStudio && window.printStudio.downloadInvoicePdf) {
        window.printStudio.downloadInvoicePdf(this.currentInvoiceId);
      } else if (window.printStudio && window.printStudio.printInvoice) {
        window.printStudio.printInvoice(this.currentInvoiceId);
      }
    }
  }
}

// Global Singletons
window.paymentLinkService = new PaymentLinkService();
window.whatsAppService = new WhatsAppInvoiceService();
window.whatsAppInvoiceService = window.whatsAppService;
window.emailService = new EmailInvoiceService();
window.emailInvoiceService = window.emailService;
window.invoiceShareStudio = new InvoiceShareStudio();
