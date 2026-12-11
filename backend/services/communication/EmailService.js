
/**
 * StashBook Email Service
 * Production Email provider supporting real SMTP dispatch via nodemailer,
 * HTML & plain-text templates, attachments, and PostgreSQL communication logging.
 */

const nodemailer = require('nodemailer');
const config = require('../../config');
const communicationService = require('./CommunicationService');
const pdfDocumentService = require('./PdfDocumentService');
const quotationService = require('../billing/QuotationService');
const invoiceService = require('../billing/InvoiceService');
const paymentLedgerService = require('../finance/PaymentLedgerService');
const vendorBillService = require('../finance/VendorBillService');
const businessService = require('../business/BusinessService');

class EmailService {
  constructor() {
    // Dynamically accesses config.email getter
  }

  /**
   * Get fresh email configuration
   */
  getConfig() {
    return config.email;
  }

  /**
   * Validate email address format
   */
  validateEmail(email) {
    if (!email) return false;
    const re = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return re.test(String(email).trim());
  }

  /**
   * Check if real SMTP or Resend integration is configured
   */
  isConfigured() {
    if (config.resendApiKey || process.env.RESEND_API_KEY) return true;
    const cfg = this.getConfig();
    return Boolean(
      cfg.host &&
      cfg.host !== 'localhost' &&
      cfg.user &&
      !cfg.user.includes('mock_') &&
      cfg.pass &&
      !cfg.pass.includes('mock_')
    );
  }

  /**
   * Send Email (Invoice, Quotation, Payment Receipt, or Vendor Bill)
   */
  async sendEmail({ to, subject, text, html = null, attachments = [], from = null, invoiceId = null, quotationId = null, paymentId = null, billId = null, referenceId = null, type = 'Invoice', docData = null, business = null, businessId = null }) {
    const cfg = this.getConfig();
    const refId = referenceId || invoiceId || quotationId || paymentId || billId || '';
    const cleanTo = (to || '').trim();

    // Auto-load business profile so we always use the official business email as sender
    let resolvedBusiness = business || {};
    try {
      if (!resolvedBusiness.name && businessService) {
        const bRes = await businessService.getBusiness(businessId || null).catch(() => null);
        if (bRes && bRes.name) resolvedBusiness = bRes;
      }
    } catch (e) { /* ignore */ }

    let resolvedAttachments = [];
    if (Array.isArray(attachments) && attachments.length > 0) {
      resolvedAttachments = attachments.map(att => {
        if (att && att.content && typeof att.content === 'string' && !Buffer.isBuffer(att.content)) {
          return {
            filename: att.filename || 'Document.pdf',
            content: Buffer.from(att.content, (att.encoding === 'base64' || !att.encoding) ? 'base64' : 'utf8'),
            contentType: att.contentType || 'application/pdf'
          };
        }
        return att;
      }).filter(att => {
        if (!att || !att.content) return false;
        const len = Buffer.isBuffer(att.content) ? att.content.length : (typeof att.content === 'string' ? att.content.length : 0);
        const isDataBackup = (att.contentType && (att.contentType.includes('json') || att.contentType.includes('sql') || att.contentType.includes('text'))) || (att.filename && (att.filename.endsWith('.json') || att.filename.endsWith('.sql')));
        if (isDataBackup) return len > 0;
        return len > 1500; // Guarantee no blank or 0-pixel canvas PDFs are forwarded
      });
    }

    // Auto-attach official White & Royal Blue PDF if attachments not provided, empty, or blank (unless it is a Backup email)
    const isBackupType = String(type || '').toLowerCase().includes('backup');
    if (resolvedAttachments.length === 0 && !isBackupType) {
      try {
        const normType = String(type || '').toLowerCase();
        let biz = { ...resolvedBusiness };
        if (!biz.name || biz.name === 'StashBook Technologies Inc.') {
          biz.name = 'Gold';
        }
        if (!biz.address) biz.address = 'Commercial Avenue, Suite 100';
        if (!biz.phone) biz.phone = '+91 98765 43210';
        if (!biz.email) biz.email = cfg.user || 'billing@goldcommerce.com';
        if (!biz.taxId) biz.taxId = '33AAAAA0000A1Z5';
        if (!biz.bankDetails || !biz.bankDetails.bankName) {
          biz.bankDetails = {
            bankName: (biz.bankDetails && biz.bankDetails.bankName) || 'State Bank of India',
            accountNumber: (biz.bankDetails && biz.bankDetails.accountNumber) || '300123456789',
            accountName: (biz.bankDetails && biz.bankDetails.accountName) || (biz.name || 'Gold Commercial Solutions'),
            ifscOrRouting: (biz.bankDetails && biz.bankDetails.ifscOrRouting) || 'SBIN0001234',
            upiId: (biz.bankDetails && biz.bankDetails.upiId) || 'gold@sbi'
          };
        }
        // Store resolved biz for use as sender
        resolvedBusiness = biz;

        if (normType.includes('quot') || normType.includes('estimate') || quotationId) {
          let quotation = docData;
          if (!quotation && (quotationId || referenceId)) {
            quotation = await quotationService.findQuotation(quotationId || referenceId).catch(() => null);
          }
          if (quotation) {
            const pdfBuf = pdfDocumentService.generateQuotationPdf(quotation, biz);
            const safeNum = (quotation.estimateNumber || referenceId || 'EST').replace(/[^a-zA-Z0-9_-]/g, '_');
            resolvedAttachments.push({
              filename: `Quotation-${safeNum}.pdf`,
              content: pdfBuf,
              contentType: 'application/pdf'
            });
          }
        } else if (normType.includes('receipt') || normType.includes('payment') || paymentId) {
          let payment = docData;
          if (!payment && (paymentId || referenceId)) {
            payment = await paymentLedgerService.getPaymentById(paymentId || referenceId).catch(() => null);
          }
          if (payment) {
            const pdfBuf = pdfDocumentService.generateReceiptPdf(payment, biz);
            const safeNum = (payment.paymentNumber || referenceId || 'REC').replace(/[^a-zA-Z0-9_-]/g, '_');
            resolvedAttachments.push({
              filename: `Receipt-${safeNum}.pdf`,
              content: pdfBuf,
              contentType: 'application/pdf'
            });
          }
        } else if (normType.includes('bill') || billId) {
          let bill = docData;
          if (!bill && (billId || referenceId)) {
            bill = await vendorBillService.getVendorBillById(billId || referenceId).catch(() => null);
          }
          if (bill) {
            const pdfBuf = pdfDocumentService.generateBillPdf(bill, biz);
            const safeNum = (bill.billNumber || referenceId || 'BILL').replace(/[^a-zA-Z0-9_-]/g, '_');
            resolvedAttachments.push({
              filename: `VendorBill-${safeNum}.pdf`,
              content: pdfBuf,
              contentType: 'application/pdf'
            });
          }
        } else {
          // Default: Invoice
          let invoice = docData;
          if (!invoice && (invoiceId || referenceId)) {
            invoice = await invoiceService.getInvoiceById(invoiceId || referenceId).catch(() => null);
          }
          if (invoice) {
            const pdfBuf = pdfDocumentService.generateInvoicePdf(invoice, biz);
            const safeNum = (invoice.invoiceNumber || referenceId || 'INV').replace(/[^a-zA-Z0-9_-]/g, '_');
            resolvedAttachments.push({
              filename: `Invoice-${safeNum}.pdf`,
              content: pdfBuf,
              contentType: 'application/pdf'
            });
          }
        }
      } catch (pdfErr) {
        console.warn('Could not auto-generate PDF attachment in EmailService:', pdfErr.message);
      }
    }

    if (!this.validateEmail(cleanTo)) {
      const err = 'Please enter a valid recipient email address.';
      await communicationService.logCommunication({
        channel: 'email',
        type: `${type} Email Dispatch`,
        recipient: cleanTo || 'Unknown',
        status: 'failed',
        referenceId: refId,
        details: err
      });
      return { success: false, error: err };
    }

    if (!this.isConfigured()) {
      await communicationService.logCommunication({
        channel: 'email',
        type: `${type} Email Dispatch`,
        recipient: cleanTo,
        status: 'not_configured',
        referenceId: refId,
        details: 'Email integration is not configured. Missing SMTP host or credentials.'
      });
      return {
        success: false,
        notConfigured: true,
        error: 'Email integration is not configured. Please configure it in Payments & Integrations.'
      };
    }

    // 1. Try Resend API if configured
    const resendApiKey = config.resendApiKey || process.env.RESEND_API_KEY;
    if (resendApiKey) {
      try {
        const resendPayload = {
          from: from || process.env.EMAIL_FROM || 'StashBook <onboarding@resend.dev>',
          to: [cleanTo],
          subject: subject,
          text: text,
          html: html || this._buildDefaultHtml(subject, text, resolvedAttachments)
        };
        if (resolvedAttachments.length > 0) {
          resendPayload.attachments = resolvedAttachments.map(att => ({
            filename: att.filename,
            content: Buffer.isBuffer(att.content) ? att.content.toString('base64') : (att.content || '')
          }));
        }

        const resendRes = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${resendApiKey}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(resendPayload)
        });

        const resendData = await resendRes.json();
        if (resendRes.ok && resendData.id) {
          const msgId = resendData.id;
          await communicationService.logCommunication({
            channel: 'email',
            type: `${type} Email Dispatch`,
            recipient: cleanTo,
            status: 'delivered',
            referenceId: refId,
            details: `Dispatched via Resend API: "${subject}" (${msgId})`,
            providerResponse: resendData
          });

          return {
            success: true,
            messageId: msgId,
            status: 'delivered',
            recipient: cleanTo,
            response: resendData,
            provider: 'resend'
          };
        } else {
          console.warn('[EmailService] Resend dispatch returned non-OK, falling back to SMTP:', resendData);
        }
      } catch (resendErr) {
        console.warn('[EmailService] Resend dispatch attempt warning:', resendErr.message);
      }
    }

    try {
      const transportOpts = {
        host: cfg.host,
        port: cfg.port || 587,
        secure: cfg.secure || (cfg.port === 465),
        auth: {
          user: cfg.user,
          pass: cfg.pass
        }
      };

      if (cfg.host.includes('gmail.com') || (cfg.user && cfg.user.includes('@gmail.com'))) {
        transportOpts.service = 'gmail';
      }

      const transporter = nodemailer.createTransport(transportOpts);

      // Build sender From: use business official email if available, else SMTP configured email
      const bizName = (resolvedBusiness && resolvedBusiness.name && resolvedBusiness.name !== 'StashBook Technologies Inc.') ? resolvedBusiness.name : 'StashBook';
      const bizEmail = (resolvedBusiness && resolvedBusiness.email && this.validateEmail(resolvedBusiness.email)) ? resolvedBusiness.email : null;
      let senderFrom;
      if (from) {
        senderFrom = from;
      } else if (bizEmail) {
        senderFrom = `"${bizName}" <${bizEmail}>`;
      } else if (cfg.from) {
        senderFrom = cfg.from;
      } else {
        senderFrom = cfg.user ? `"${bizName}" <${cfg.user}>` : 'StashBook Proposals <proposals@stashbook.io>';
      }

      const mailOptions = {
        from: senderFrom,
        replyTo: bizEmail || cfg.user || undefined,
        to: cleanTo,
        subject: subject,
        text: text,
        html: html || this._buildDefaultHtml(subject, text, resolvedAttachments),
        attachments: resolvedAttachments
      };

      const info = await transporter.sendMail(mailOptions);
      const msgId = info.messageId || `email_${Date.now()}`;

      await communicationService.logCommunication({
        channel: 'email',
        type: `${type} Email Dispatch`,
        recipient: cleanTo,
        status: 'delivered',
        referenceId: refId,
        details: `Dispatched: "${subject}" (${msgId})`,
        providerResponse: { messageId: msgId, response: info.response }
      });

      const isEthereal = Boolean(cfg.host && (cfg.host.includes('ethereal') || cfg.host.includes('mailtrap')));
      return {
        success: true,
        messageId: msgId,
        status: 'delivered',
        recipient: cleanTo,
        response: info.response,
        isSandbox: isEthereal,
        isEthereal: isEthereal,
        previewUrl: nodemailer.getTestMessageUrl(info) || null
      };
    } catch (err) {
      const rawMsg = err.message || '';
      let errMsg = rawMsg;
      if (/invalid login|auth|535/i.test(rawMsg)) {
        errMsg = `Email provider authentication failed. (${rawMsg})`;
      } else if (/econnrefused|etimedout|enotfound/i.test(rawMsg)) {
        errMsg = `Unable to connect to email provider. (${rawMsg})`;
      } else if (/recipient|rcpt|550/i.test(rawMsg)) {
        errMsg = `Invalid recipient email address. (${rawMsg})`;
      } else if (/sender|from|553/i.test(rawMsg)) {
        errMsg = `Email provider rejected the sender. (${rawMsg})`;
      } else if (!errMsg) {
        errMsg = 'Failed to dispatch email through configured provider.';
      }

      await communicationService.logCommunication({
        channel: 'email',
        type: `${type} Email Dispatch`,
        recipient: cleanTo,
        status: 'failed',
        referenceId: refId,
        details: `SMTP error: ${errMsg}`
      });

      return {
        success: false,
        error: errMsg
      };
    }
  }

  _buildDefaultHtml(subject, text, attachments = []) {
    const formatted = (text || '').replace(/\n/g, '<br>');
    const pdfAttachment = (attachments || []).find(a => (a.filename && a.filename.endsWith('.pdf')) || a.contentType === 'application/pdf');
    const attachmentBadge = pdfAttachment ? `
      <div style="margin-top: 22px; padding: 12px 16px; background: #F8FAFC; border: 1.5px solid #E2E8F0; border-radius: 10px; display: table; width: 100%; box-sizing: border-box;">
        <div style="display: table-cell; vertical-align: middle; width: 36px; font-size: 24px;">📄</div>
        <div style="display: table-cell; vertical-align: middle;">
          <div style="font-weight: 700; font-size: 13.5px; color: #0F172A;">${pdfAttachment.filename || 'Official Document.pdf'}</div>
          <div style="font-size: 11.5px; color: #64748B;">Official PDF document attached to this email</div>
        </div>
        <div style="display: table-cell; vertical-align: middle; text-align: right;">
          <span style="background: #ECFDF5; color: #059669; font-weight: 700; font-size: 11px; padding: 4px 10px; border-radius: 9999px; border: 1px solid #A7F3D0; display: inline-block;">PDF Attached</span>
        </div>
      </div>
    ` : '';

    return `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #E2E8F0; border-radius: 12px; background: #FFFFFF;">
        <div style="border-bottom: 2px solid #10B981; padding-bottom: 12px; margin-bottom: 18px;">
          <h2 style="color: #0F172A; margin: 0; font-size: 20px;">${subject}</h2>
        </div>
        <div style="font-size: 14px; line-height: 1.6; color: #334155;">
          ${formatted}
        </div>
        ${attachmentBadge}
        <div style="margin-top: 24px; padding-top: 14px; border-top: 1px solid #E2E8F0; font-size: 12px; color: #64748B;">
          Sent via StashBook Billing & Accounting Platform
        </div>
      </div>
    `;
  }
}

module.exports = new EmailService();
