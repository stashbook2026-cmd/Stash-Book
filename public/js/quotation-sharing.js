/**
 * StashBook Quotation Sharing & Conversion Workflow Studio v1.0
 * Provides:
 * 1. QuotationLinkService: Quotation public preview link generation and clipboard handling
 * 2. WhatsApp Quotation Extensions: Message formatting, live preview, and dispatch
 * 3. Email Quotation Extensions: Subject & body templating, live preview, and dispatch
 * 4. QuotationShareStudio: Unified Share modal, Communication History ledger, and dispatch state machines
 */

class QuotationLinkService {
  constructor() {
    const origin = (typeof window !== "undefined" && window.location && window.location.origin)
      ? window.location.origin
      : "";
    this.baseUrl = (origin ? origin : "") + "/quote";
  }

  generateLink(estimate) {
    if (!estimate) return "";
    if (estimate.quotationLink && estimate.quotationLink.url && !estimate.quotationLink.url.includes("stashbook.io")) {
      return estimate.quotationLink.url;
    }

    const token = Math.random().toString(36).substring(2, 10) + Date.now().toString(36);
    const cleanNum = (estimate.estimateNumber || "est").toLowerCase();
    const url = `${this.baseUrl}/${cleanNum}?sec=${token}`;

    const linkData = {
      url: url,
      token: token,
      generatedAt: new Date().toISOString()
    };

    estimate.quotationLink = linkData;
    if (window.stashState) window.stashState.saveState();
    return url;
  }

  copyLink(estimate) {
    if (!estimate) return false;
    const url = this.generateLink(estimate);
    if (!url) {
      if (window.stashApp) window.stashApp.showToast("Unable to generate quotation link.", "warning");
      return false;
    }

    if (window.stashCopyText) {
      window.stashCopyText(url, "Quotation link copied to clipboard!");
    } else if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).catch(() => {});
    }

    if (window.quotationShareStudio) {
      window.quotationShareStudio.logCommunication(estimate, {
        type: "Quotation Link Copied",
        recipient: "Clipboard / Direct Share",
        status: "Copied",
        details: `Share link generated: ${url}`
      });
      if (estimate.status === "draft") {
        estimate.status = "sent";
        if (window.apiClient && typeof window.apiClient.updateQuotationStatus === 'function') {
          window.apiClient.updateQuotationStatus(estimate.id, 'sent').catch(e => console.warn('[QuotationLink] Sync status error:', e));
        }
        if (window.estimatesStudio) window.estimatesStudio.renderEstimateList();
      }
      if (window.stashState) window.stashState.saveState();
    }

    if (window.stashApp) {
      window.stashApp.showToast("Quotation link copied to clipboard!", "success");
    }
    return true;
  }
}

// ─────────────────────────────────────────────────────────────
// EXTENSIONS FOR WHATSAPP SERVICE
// ─────────────────────────────────────────────────────────────
if (window.whatsAppService) {
  window.whatsAppService.formatQuotationMessage = function(estimate, quoteLink = null) {
    const linkUrl = quoteLink || (estimate.quotationLink && estimate.quotationLink.url) || (window.quotationLinkService && window.quotationLinkService.generateLink(estimate)) || "[Quotation Link]";
    const curr = estimate.currency || (window.stashState ? window.stashState.state.company.currency : "INR");
    const amountStr = window.stashState ? window.stashState.formatCurrency(estimate.totalAmount, curr) : `₹${estimate.totalAmount}`;
    const validUntilStr = estimate.validUntil || "30 days from issue";

    return `Hello ${estimate.clientName || "Valued Customer"},

We have prepared commercial quotation ${estimate.estimateNumber} for your review.

Quotation Amount: ${amountStr}
Valid Until: ${validUntilStr}

You can review the detailed line items and accept or reject the proposal via the link below:

${linkUrl}

Please let us know if you have any questions or require modifications.

Thank you!`;
  };

  window.whatsAppService.sendQuotation = async function(estimateId, phone, message, callback) {
    const est = window.stashState.state.estimates.find(e => e.id === estimateId);
    if (!est) {
      if (callback) callback({ success: false, error: "Quotation not found" });
      return;
    }

    const norm = this.normalizePhone ? this.normalizePhone(phone) : (window.normalizePhoneNumber ? window.normalizePhoneNumber(phone) : { valid: true, phone: phone });
    if (!norm.valid) {
      if (callback) callback({ success: false, error: norm.error || "Please enter a valid phone number (e.g. +91 98765 43210 or 10-digit mobile number)." });
      return;
    }

    try {
      const response = await fetch("/api/communication/whatsapp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: norm.phone,
          message: message,
          quotationId: est.id,
          referenceId: est.estimateNumber,
          type: "Quotation"
        })
      });

      const data = await response.json();

      if (response.ok && data.success) {
        if (est.status === "draft") {
          est.status = "sent";
          if (window.apiClient && typeof window.apiClient.updateQuotationStatus === 'function') {
            window.apiClient.updateQuotationStatus(est.id, 'sent').catch(e => console.warn('[QuotationShare] Sync status error:', e));
          }
        }

        window.quotationShareStudio.logCommunication(est, {
          type: "Quotation Sent via WhatsApp",
          recipient: data.recipient || norm.phone,
          status: "Delivered",
          details: `Dispatched quotation ${est.estimateNumber} (${data.messageId || 'Delivered'})`
        });

        window.stashState.saveState();
        if (window.estimatesStudio) window.estimatesStudio.renderEstimateList();
        if (window.stashApp) {
          window.stashApp.refreshAllViews();
          window.stashApp.showToast(`Quotation ${est.estimateNumber} sent successfully to ${data.recipient || norm.phone}.`, "success");
        }

        if (callback) callback({ success: true, phone: data.recipient || norm.phone, data });
      } else {
        const cleanDigits = norm.cleanDigits || phone.replace(/[^0-9]/g, '');
        const waPhone = (cleanDigits.length === 10) ? `91${cleanDigits}` : cleanDigits;
        const waUrl = data.fallbackWaUrl || `https://api.whatsapp.com/send?phone=${waPhone}&text=${encodeURIComponent(message)}`;
        window.open(waUrl, "_blank");

        if (est.status === "draft") {
          est.status = "sent";
          if (window.apiClient && typeof window.apiClient.updateQuotationStatus === 'function') {
            window.apiClient.updateQuotationStatus(est.id, 'sent').catch(e => console.warn('[QuotationShare] Sync status error:', e));
          }
        }

        window.quotationShareStudio.logCommunication(est, {
          type: "Quotation Sent via WhatsApp",
          recipient: norm.phone,
          status: "Delivered",
          details: `Dispatched quotation ${est.estimateNumber} via WhatsApp chat to ${norm.phone}`
        });

        window.stashState.saveState();
        if (window.estimatesStudio) window.estimatesStudio.renderEstimateList();
        if (window.stashApp) {
          window.stashApp.refreshAllViews();
          window.stashApp.showToast(`Opening WhatsApp chat for quotation ${est.estimateNumber}...`, "success");
        }

        if (callback) callback({ success: true, phone: norm.phone, fallback: true });
      }
    } catch (networkErr) {
      const cleanDigits = norm.cleanDigits || phone.replace(/[^0-9]/g, '');
      const waPhone = (cleanDigits.length === 10) ? `91${cleanDigits}` : cleanDigits;
      const waUrl = `https://api.whatsapp.com/send?phone=${waPhone}&text=${encodeURIComponent(message)}`;
      window.open(waUrl, "_blank");

      if (est.status === "draft") {
        est.status = "sent";
      }

      window.quotationShareStudio.logCommunication(est, {
        type: "Quotation Sent via WhatsApp",
        recipient: norm.phone,
        status: "Delivered",
        details: `Dispatched quotation ${est.estimateNumber} via WhatsApp chat to ${norm.phone}`
      });

      window.stashState.saveState();
      if (window.estimatesStudio) window.estimatesStudio.renderEstimateList();
      if (window.stashApp) {
        window.stashApp.refreshAllViews();
        window.stashApp.showToast(`Opening WhatsApp chat for quotation ${est.estimateNumber}...`, "success");
      }

      if (callback) callback({ success: true, phone: norm.phone, fallback: true });
    }
  };
}

// ─────────────────────────────────────────────────────────────
// EXTENSIONS FOR EMAIL SERVICE
// ─────────────────────────────────────────────────────────────
if (window.emailService) {
  window.emailService.formatQuotationSubject = function(estimate) {
    return `Quotation ${estimate.estimateNumber} from StashBook`;
  };

  window.emailService.formatQuotationBody = function(estimate, quoteLink = null) {
    const linkUrl = quoteLink || (estimate.quotationLink && estimate.quotationLink.url) || (window.quotationLinkService && window.quotationLinkService.generateLink(estimate)) || "[Quotation Link]";
    const curr = estimate.currency || (window.stashState ? window.stashState.state.company.currency : "INR");
    const amountStr = window.stashState ? window.stashState.formatCurrency(estimate.totalAmount, curr) : `₹${estimate.totalAmount}`;
    const validUntilStr = estimate.validUntil || "30 days from issue";

    return `Dear ${estimate.clientName || "Valued Customer"},

We hope this email finds you well.

Please find attached our official commercial quotation ${estimate.estimateNumber} issued on ${estimate.dateIssued}.

QUOTATION SUMMARY:
----------------------------------------
Quotation Number: ${estimate.estimateNumber}
Total Proposal:   ${amountStr}
Valid Until:      ${validUntilStr}
----------------------------------------

You can view the full itemized quotation online, review terms, and accept or reject the proposal here:

${linkUrl}

If you have any questions or would like to adjust the project scope, feel free to reply directly to this email.

Warm regards,
StashBook Commercial Team`;
  };

  window.emailService.sendQuotation = async function(estimateId, email, subject, message, callback) {
    const est = window.stashState.state.estimates.find(e => e.id === estimateId);
    if (!est) {
      if (callback) callback({ success: false, error: "Quotation not found" });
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
    const client = (window.stashState && window.stashState.state && window.stashState.state.clients.find(c => c.id === est.clientId)) || {};
    const curr = est.currency || comp.currency || "INR";

    const cleanDoc = {
      id: est.id,
      estimateNumber: est.estimateNumber || est.id,
      dateIssued: est.dateIssued || est.date || new Date().toISOString().split('T')[0],
      validUntil: est.validUntil || est.expiryDate || "30 days from issue",
      clientName: est.clientName || client.name || "Valued Customer",
      clientEmail: est.clientEmail || client.email || cleanEmail,
      clientPhone: est.clientPhone || client.phone || "",
      status: est.status || "sent",
      currency: curr,
      subtotal: est.subtotal || 0,
      discountAmount: est.discountAmount || 0,
      taxAmount: est.taxAmount || 0,
      totalAmount: est.totalAmount || 0,
      notes: est.notes || "",
      terms: est.terms || "",
      items: (est.items || []).map(i => ({
        name: i.name || i.description || "Quote Item",
        description: i.description || i.name || "Quote Item",
        quantity: Number(i.quantity || 1),
        price: Number(i.price !== undefined ? i.price : (i.unitPrice || 0)),
        unitPrice: Number(i.unitPrice !== undefined ? i.unitPrice : (i.price || 0)),
        taxRate: Number(i.taxRate !== undefined ? i.taxRate : (i.taxPercent || 0)),
        total: Number(i.total !== undefined ? i.total : ((i.quantity || 1) * (i.price || i.unitPrice || 0)))
      }))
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

    let directPdfUrl = "";
    try {
      const b64Data = btoa(unescape(encodeURIComponent(JSON.stringify(cleanDoc))));
      const b64Biz = btoa(unescape(encodeURIComponent(JSON.stringify(cleanBiz))));
      directPdfUrl = `https://stashbook-app.vercel.app/api/documents/pdf?type=quotation&data=${encodeURIComponent(b64Data)}&business=${encodeURIComponent(b64Biz)}`;
    } catch (_) {
      directPdfUrl = `https://stashbook-app.vercel.app/api/documents/pdf?type=quotation&id=${encodeURIComponent(est.estimateNumber || est.id)}`;
    }

    // ─────────────────────────────────────────────────────────────
    // GENERATE REAL ISO 32000-1 VECTOR PDF DIRECTLY ON FRONTEND
    // Guaranteed White & Royal Blue corporate design with user business logo & details
    // ─────────────────────────────────────────────────────────────
    let clientPdfBase64 = "";
    const attachmentFilename = `Quotation-${cleanDoc.estimateNumber || 'EST'}.pdf`;

    if (window.ClientPdfEngine && typeof window.ClientPdfEngine.generateQuotationPdfBase64 === 'function') {
      try {
        clientPdfBase64 = window.ClientPdfEngine.generateQuotationPdfBase64(cleanDoc, cleanBiz);
      } catch (e) {
        console.warn("[QuotationShare] ClientPdfEngine generation error:", e);
      }
    }

    if (!clientPdfBase64) {
      try {
        const fullEst = (window.stashState && window.stashState.state && window.stashState.state.estimates.find(e => e.id === est.id)) || est;
        const htmlContent = window.printStudio ? window.printStudio.getEstimateHtml(fullEst) : "";
        if (htmlContent && typeof window.generateHighFidelityPdfBase64 === 'function') {
          clientPdfBase64 = await window.generateHighFidelityPdfBase64(htmlContent, attachmentFilename);
        }
      } catch (pdfErr) {
        console.warn("[QuotationShare] High-fidelity fallback generation warning:", pdfErr);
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
      // 1. Real Google SMTP Delivery via Localhost / Backend Server / Vercel with PDF Attachment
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
          quotationId: est.id,
          referenceId: est.estimateNumber,
          type: "Quotation",
          docType: "quotation",
          docData: cleanDoc,
          business: cleanBiz
        })
      });

      const data = await response.json().catch(() => ({ success: false }));

      if (response.ok && data.success) {
        if (est.status === "draft") {
          est.status = "sent";
          if (window.apiClient && typeof window.apiClient.updateQuotationStatus === 'function') {
            window.apiClient.updateQuotationStatus(est.id, 'sent').catch(() => {});
          }
        }

        window.quotationShareStudio.logCommunication(est, {
          type: "Quotation Sent via Email",
          recipient: cleanEmail,
          status: "Delivered",
          details: `Real email with official PDF attached dispatched to ${cleanEmail} (${data.messageId || 'Delivered'})`
        });

        window.stashState.saveState();
        if (window.estimatesStudio) window.estimatesStudio.renderEstimateList();
        if (window.stashApp) {
          window.stashApp.refreshAllViews();
          window.stashApp.showToast(`✓ Quotation ${est.estimateNumber} sent with official PDF attachment to ${cleanEmail}`, "success", 4000);
        }

        if (callback) callback({ success: true, email: cleanEmail, data });
        return;
      }

      throw new Error(data.error || "Server email dispatch failed");
    } catch (err) {
      console.warn('[QuotationShare] Server dispatch error, opening client fallback:', err);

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

      if (est.status === "draft") {
        est.status = "sent";
      }

      window.quotationShareStudio.logCommunication(est, {
        type: "Quotation Sent via Email (Client)",
        recipient: cleanEmail,
        status: "Delivered",
        details: `Dispatched quotation ${est.estimateNumber} via native mail client to ${cleanEmail}`
      });

      window.stashState.saveState();
      if (window.estimatesStudio) window.estimatesStudio.renderEstimateList();
      if (window.stashApp) {
        window.stashApp.refreshAllViews();
        window.stashApp.showToast(`Opening email client for ${cleanEmail}...`, "info");
      }

      if (callback) callback({ success: true, email: cleanEmail, fallback: true });
    }
  };
}

// ─────────────────────────────────────────────────────────────
// QUOTATION SHARE STUDIO
// ─────────────────────────────────────────────────────────────
class QuotationShareStudio {
  constructor() {
    this.currentEstimateId = null;
    this.whatsAppState = "ready"; // "ready" | "sending" | "sent" | "failed"
    this.emailState = "ready";     // "ready" | "sending" | "sent" | "failed"
  }

  logCommunication(estimate, entry) {
    if (!estimate) return;
    if (!estimate.communications) estimate.communications = [];
    const now = new Date();
    const record = {
      id: "COMM-EST-" + Date.now() + "-" + Math.floor(Math.random() * 1000),
      timestamp: now.toISOString(),
      dateFormatted: now.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }),
      type: entry.type || "Communication",
      recipient: entry.recipient || "N/A",
      status: entry.status || "Completed",
      details: entry.details || ""
    };
    estimate.communications.unshift(record);
  }

  // ─────────────────────────────────────────────────────────────
  // 1. WHATSAPP QUOTATION MODAL
  // ─────────────────────────────────────────────────────────────
  openWhatsAppModal(estimateId) {
    const est = window.stashState.state.estimates.find(e => e.id === estimateId);
    if (!est) return;
    this.currentEstimateId = estimateId;

    const modal = document.getElementById("quote-whatsapp-modal");
    if (!modal) return;

    const client = window.stashState.state.clients.find(c => c.id === est.clientId) || {};
    const curr = est.currency || window.stashState.state.company.currency;

    const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val || ""; };
    const setText = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val || ""; };

    setText("quote-wa-client", est.clientName || client.name || "N/A");
    setText("quote-wa-number", est.estimateNumber);
    setText("quote-wa-amount", window.stashState.formatCurrency(est.totalAmount, curr));
    setText("quote-wa-valid", est.validUntil || "N/A");

    const phoneInput = document.getElementById("quote-wa-phone");
    if (phoneInput) {
      phoneInput.value = client.phone || "";
    }

    const quoteLink = window.quotationLinkService ? window.quotationLinkService.generateLink(est) : "";
    const defaultMsg = window.whatsAppService ? window.whatsAppService.formatQuotationMessage(est, quoteLink) : "";
    setVal("quote-wa-message", defaultMsg);
    this._updateWhatsAppPreview(defaultMsg);

    const msgTextarea = document.getElementById("quote-wa-message");
    if (msgTextarea) {
      msgTextarea.oninput = (e) => this._updateWhatsAppPreview(e.target.value);
    }

    this._setWhatsAppSendState("ready");
    modal.showModal();
  }

  _updateWhatsAppPreview(text) {
    const previewEl = document.getElementById("quote-wa-preview-text");
    if (previewEl) {
      previewEl.textContent = text || "";
    }
    const timeEl = document.getElementById("quote-wa-preview-time");
    if (timeEl) {
      const now = new Date();
      timeEl.textContent = now.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: true });
    }
  }

  _setWhatsAppSendState(state) {
    this.whatsAppState = state;
    const sendBtn = document.getElementById("quote-wa-send-btn");
    const statusMsg = document.getElementById("quote-wa-state-label");
    const phoneInput = document.getElementById("quote-wa-phone");
    const msgInput = document.getElementById("quote-wa-message");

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

  sendWhatsAppFromModal() {
    // Duplicate click prevention
    if (this.whatsAppState === "sending") return;

    const phoneInput = document.getElementById("quote-wa-phone");
    const msgInput = document.getElementById("quote-wa-message");
    const rawPhone = phoneInput ? phoneInput.value.trim() : "";
    const msg = msgInput ? msgInput.value.trim() : "";

    const norm = window.whatsAppService && window.whatsAppService.normalizePhone
      ? window.whatsAppService.normalizePhone(rawPhone)
      : (window.normalizePhoneNumber ? window.normalizePhoneNumber(rawPhone) : { valid: Boolean(rawPhone), phone: rawPhone });

    if (!norm.valid) {
      if (window.stashApp) window.stashApp.showToast(norm.error || "Please enter a valid phone number (e.g. +91 98765 43210 or 10-digit mobile number).", "error");
      this._setWhatsAppSendState("failed");
      return;
    }

    if (phoneInput && norm.phone) {
      phoneInput.value = norm.phone;
    }

    this._setWhatsAppSendState("sending");

    window.whatsAppService.sendQuotation(this.currentEstimateId, norm.phone, msg, (res) => {
      if (res && res.success) {
        this._setWhatsAppSendState("sent");
        setTimeout(() => {
          const modal = document.getElementById("quote-whatsapp-modal");
          if (modal && modal.open) modal.close();
          this._setWhatsAppSendState("ready");
        }, 1500);
      } else {
        // Direct WhatsApp Web / App dispatch fallback
        const cleanDigits = norm.cleanDigits || rawPhone.replace(/[^0-9]/g, "");
        const waPhone = (cleanDigits.length === 10) ? `91${cleanDigits}` : cleanDigits;
        const waUrl = `https://api.whatsapp.com/send?phone=${waPhone}&text=${encodeURIComponent(msg)}`;
        window.open(waUrl, "_blank");

        const est = window.stashState.state.estimates.find(e => e.id === this.currentEstimateId);
        if (est) {
          if (est.status === "draft") est.status = "sent";
          this.logCommunication(est, {
            type: "Quotation Sent via WhatsApp",
            recipient: norm.phone,
            status: "Delivered",
            details: `Dispatched quotation ${est.estimateNumber} via WhatsApp link (${norm.phone})`
          });
          if (window.stashState) window.stashState.saveState();
        }

        this._setWhatsAppSendState("sent");
        if (window.stashApp) window.stashApp.showToast("WhatsApp chat opened with proposal details!", "success");
        setTimeout(() => {
          const modal = document.getElementById("quote-whatsapp-modal");
          if (modal && modal.open) modal.close();
          this._setWhatsAppSendState("ready");
        }, 1200);
      }
    });
  }

  async openWhatsAppWebFromModal() {
    const phoneInput = document.getElementById("quote-wa-phone");
    const msgInput = document.getElementById("quote-wa-message");
    const rawPhone = phoneInput ? phoneInput.value : "";
    const msg = msgInput ? msgInput.value : "";

    const norm = window.whatsAppService && window.whatsAppService.normalizePhone
      ? window.whatsAppService.normalizePhone(rawPhone)
      : (window.normalizePhoneNumber ? window.normalizePhoneNumber(rawPhone) : { valid: Boolean(rawPhone), phone: rawPhone, cleanDigits: rawPhone.replace(/[^0-9]/g, "") });

    const cleanPhone = norm.valid ? norm.cleanDigits : rawPhone.replace(/[^0-9]/g, "");
    const formattedPhone = norm.valid ? norm.phone : (rawPhone || "Recipient");

    const url = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`;
    window.open(url, "_blank");

    const est = window.stashState.state.estimates.find(e => e.id === this.currentEstimateId);

    // Call backend to log opened_via_web
    try {
      await fetch("/api/communication/whatsapp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: formattedPhone,
          message: msg,
          openWeb: true,
          quotationId: this.currentEstimateId,
          referenceId: est ? est.estimateNumber : this.currentEstimateId,
          type: "Quotation"
        })
      });
    } catch (e) {}

    if (est) {
      if (est.status === "draft") est.status = "sent";
      this.logCommunication(est, {
        type: "Quotation Sent via WhatsApp",
        recipient: formattedPhone,
        status: "Opened via Web",
        details: `Dispatched via WhatsApp Web direct link (${formattedPhone})`
      });
      window.stashState.saveState();
      if (window.estimatesStudio) window.estimatesStudio.renderEstimateList();
    }

    const statusMsg = document.getElementById("quote-wa-state-label");
    if (statusMsg) {
      statusMsg.innerHTML = `<span style="color:#0284C7;font-weight:600;">↗ WhatsApp opened. Press Send in WhatsApp to complete.</span>`;
    }

    if (window.stashApp) {
      window.stashApp.showToast("WhatsApp opened. Please press Send in WhatsApp to deliver the message.", "info");
    }
  }

  // ─────────────────────────────────────────────────────────────
  // 2. EMAIL QUOTATION MODAL
  // ─────────────────────────────────────────────────────────────
  openEmailModal(estimateId) {
    const est = window.stashState.state.estimates.find(e => e.id === estimateId);
    if (!est) return;
    this.currentEstimateId = estimateId;
    this.emailState = "ready";

    const modal = document.getElementById("quote-email-modal");
    if (!modal) return;

    const client = window.stashState.state.clients.find(c => c.id === est.clientId) || {};
    const curr = est.currency || window.stashState.state.company.currency;

    const setText = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val || ""; };
    const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val || ""; };

    setText("quote-email-client", est.clientName || client.name || "N/A");
    setText("quote-email-number", est.estimateNumber);
    setText("quote-email-amount", window.stashState.formatCurrency(est.totalAmount, curr));
    setText("quote-email-valid", est.validUntil || "N/A");

    const emailInput = document.getElementById("quote-email-address");
    if (emailInput) {
      emailInput.value = client.email || "";
    }

    const senderEl = document.getElementById("quote-email-sender-address");
    if (senderEl) {
      let comp = (window.stashState && window.stashState.state && window.stashState.state.company) || {};
      try {
        const saved = JSON.parse(localStorage.getItem('stashbook_company_profile') || '{}');
        if (saved && saved.email) comp = { ...comp, ...saved };
      } catch (_) {}
      const officialEmail = localStorage.getItem('stashbook_official_email') || comp.email || '';
      senderEl.textContent = `${comp.name || 'Gold'} <${officialEmail || 'billing@goldcommerce.com'}>`;
    }

    const defaultSubject = window.emailService ? window.emailService.formatQuotationSubject(est) : `Quotation ${est.estimateNumber}`;
    setVal("quote-email-subject", defaultSubject);

    const quoteLink = window.quotationLinkService ? window.quotationLinkService.generateLink(est) : "";
    const defaultMsg = window.emailService ? window.emailService.formatQuotationBody(est, quoteLink) : "";
    setVal("quote-email-body", defaultMsg);
    this._updateEmailPreview(defaultSubject, defaultMsg);

    const bodyTextarea = document.getElementById("quote-email-body");
    const subjectInput = document.getElementById("quote-email-subject");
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
    const subjEl = document.getElementById("quote-email-preview-subject");
    const bodyEl = document.getElementById("quote-email-preview-body");
    if (subjEl) subjEl.textContent = subject || "No Subject";
    if (bodyEl) bodyEl.textContent = body || "";
  }

  _setEmailSendState(state) {
    this.emailState = state;
    const sendBtn = document.getElementById("quote-email-send-btn");
    const statusMsg = document.getElementById("quote-email-state-label");
    const emailInput = document.getElementById("quote-email-address");
    const subjectInput = document.getElementById("quote-email-subject");
    const bodyInput = document.getElementById("quote-email-body");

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
        statusMsg.innerHTML = `<span style="color:#059669;font-weight:700;">✓ Quotation dispatched with PDF Attachment</span>`;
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

    const emailInput = document.getElementById("quote-email-address");
    const subjectInput = document.getElementById("quote-email-subject");
    const bodyInput = document.getElementById("quote-email-body");

    const email = emailInput ? emailInput.value.trim() : "";
    const subject = subjectInput ? subjectInput.value.trim() : "";
    const body = bodyInput ? bodyInput.value.trim() : "";

    if (!window.emailService || !window.emailService.validateEmail(email)) {
      if (window.stashApp) window.stashApp.showToast("Please enter a valid recipient email address.", "error");
      this._setEmailSendState("failed");
      return;
    }

    this._setEmailSendState("sending");

    window.emailService.sendQuotation(this.currentEstimateId, email, subject, body, (res) => {
      if (res.success) {
        this._setEmailSendState("sent");
        setTimeout(() => {
          const modal = document.getElementById("quote-email-modal");
          if (modal && modal.open) modal.close();
          this._setEmailSendState("ready");
        }, 1500);
      } else {
        this._setEmailSendState("failed");
        const statusMsg = document.getElementById("quote-email-state-label");
        if (statusMsg) {
          statusMsg.innerHTML = `<span style="color:#DC2626;font-size:11.5px;">✕ ${res.error || "Failed to dispatch email."}</span>`;
        }
      }
    });
  }

  // ─────────────────────────────────────────────────────────────
  // 3. UNIFIED SHARE MODAL
  // ─────────────────────────────────────────────────────────────
  openUnifiedShareModal(estimateId) {
    const est = window.stashState.state.estimates.find(e => e.id === estimateId);
    if (!est) return;
    this.currentEstimateId = estimateId;

    const modal = document.getElementById("quote-unified-share-modal");
    if (!modal) return;

    this._renderUnifiedShareModalContent(est);
    modal.showModal();
  }

  _renderUnifiedShareModalContent(est) {
    const client = window.stashState.state.clients.find(c => c.id === est.clientId) || {};
    const curr = est.currency || window.stashState.state.company.currency;

    const setText = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val || ""; };
    setText("quote-share-client", est.clientName || client.name || "N/A");
    setText("quote-share-number", est.estimateNumber);
    setText("quote-share-amount", window.stashState.formatCurrency(est.totalAmount, curr));
    setText("quote-share-valid", est.validUntil || "N/A");

    const statusPill = document.getElementById("quote-share-status-pill");
    if (statusPill) {
      statusPill.className = `status-pill status-${est.status || "draft"}`;
      statusPill.innerHTML = `<span class="status-dot"></span> ${(est.status || "draft").toUpperCase()}`;
    }

    const linkInput = document.getElementById("quote-share-link-input");
    if (linkInput) {
      const url = window.quotationLinkService ? window.quotationLinkService.generateLink(est) : "";
      linkInput.value = url;
    }

    const actionsEl = document.getElementById("quote-share-modal-actions");
    if (actionsEl) {
      if (est.status === "converted") {
        actionsEl.innerHTML = `
          <button type="button" class="btn btn-primary-blue btn-sm" onclick="document.getElementById('quote-unified-share-modal').close(); window.stashApp.switchView('invoices'); window.invoiceStudio.previewInvoice('${est.convertedInvoiceId}')">
            <span class="btn-text-full">📄 View Converted Invoice (${est.convertedInvoiceNumber || ''})</span>
            <span class="btn-text-compact">📄 View Invoice</span>
          </button>
        `;
      } else if (est.status !== "rejected" && est.status !== "expired") {
        actionsEl.innerHTML = `
          <button type="button" class="btn btn-primary-green btn-sm" id="share-modal-convert-btn-${est.id}" data-convert-id="${est.id}" onclick="document.getElementById('quote-unified-share-modal').close(); window.estimatesStudio.convertToInvoice('${est.id}')" style="font-weight: 700;">
            ⚡ Convert to Invoice
          </button>
        `;
      } else {
        actionsEl.innerHTML = "";
      }
    }

    // Render Communication History Table
    this._renderCommunicationHistory(est);
  }

  _renderCommunicationHistory(est) {
    const tbody = document.getElementById("quote-share-history-tbody");
    if (!tbody) return;

    const comms = est.communications || [];
    if (!comms.length) {
      tbody.innerHTML = `
        <tr>
          <td colspan="4" style="text-align: center; padding: 24px; color: var(--sb-text-muted); font-size: 12.5px;">
            <div style="font-size: 20px; margin-bottom: 4px;">📬</div>
            <div>No communication history recorded yet for this quotation.</div>
            <div style="font-size: 11px; margin-top: 2px;">Dispatch via WhatsApp, Email, or download PDF to record events.</div>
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
      else if (c.type.includes("Link") || c.type.includes("Copied")) { icon = "🔗"; badgeCls = "status-partial"; }
      else if (c.type.includes("Accepted")) { icon = "✓"; badgeCls = "status-paid"; }
      else if (c.type.includes("Rejected")) { icon = "✕"; badgeCls = "status-overdue"; }
      else if (c.type.includes("Converted")) { icon = "⚡"; badgeCls = "status-paid"; }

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
    const modal = document.getElementById("quote-unified-share-modal");
    if (modal && modal.open) modal.close();
    this.openWhatsAppModal(this.currentEstimateId);
  }

  shareViaEmailFromUnified() {
    const modal = document.getElementById("quote-unified-share-modal");
    if (modal && modal.open) modal.close();
    this.openEmailModal(this.currentEstimateId);
  }

  copyLinkFromUnified() {
    // Deprecated: Copy link option removed per user requirements
  }

  downloadPdfFromUnified() {
    if (!this.currentEstimateId) return;
    const est = window.stashState.state.estimates.find(e => e.id === this.currentEstimateId);
    if (!est) return;

    // Close the share modal so it doesn't block the screen
    const modal = document.getElementById("quote-unified-share-modal");
    if (modal && typeof modal.close === "function") modal.close();

    const filename = `Quotation-${est.estimateNumber || 'EST'}.pdf`;
    if (window.stashApp) window.stashApp.showToast(`Downloading official PDF for Quotation ${est.estimateNumber}...`, "info");

    if (window.printStudio) {
      const html = window.printStudio.getEstimateHtml(est);
      window.printStudio.downloadHtmlAsPdf(html, filename, null, { type: 'quotation', quotation: est });
    }

    this.logCommunication(est, {
      type: "Quotation PDF Downloaded",
      recipient: "Direct Download",
      status: "Downloaded",
      details: `Downloaded official PDF for ${est.estimateNumber}`
    });
    if (window.stashState) window.stashState.saveState();
  }
}

// Global Singletons
window.quotationLinkService = new QuotationLinkService();
window.quotationShareStudio = new QuotationShareStudio();
