/**
 * StashBook Professional Institutional Print Engine
 * Handles A4 high-fidelity print generation for:
 * 1. Invoices
 * 2. Quotations & Estimates
 * 3. Payment Receipts
 * 4. Expense Vouchers
 * 5. Vendor Bills
 * 6. Customer Statements / Ledgers
 * 7. Vendor Statements / Ledgers
 * 8. Financial Reports (P&L, Balance Sheet, Tax Summary, etc.)
 */

class PrintStudio {
  constructor() {
    this.mountId = "print-mount";
  }

  getMount() {
    let mount = document.getElementById(this.mountId);
    if (!mount) {
      mount = document.createElement("div");
      mount.id = this.mountId;
      mount.className = "print-mount";
      mount.setAttribute("aria-hidden", "true");
      document.body.appendChild(mount);
    }
    return mount;
  }

  isMobile() {
    return (
      /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) ||
      window.innerWidth <= 768 ||
      ('ontouchstart' in window && window.innerWidth <= 1024) ||
      (typeof window.Capacitor !== 'undefined' && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform())
    );
  }

  _getHydratedCompany() {
    let comp = { ...((window.stashState && window.stashState.state && window.stashState.state.company) || {}) };
    try {
      const saved = JSON.parse(localStorage.getItem('stashbook_company_profile') || '{}');
      if (saved && typeof saved === 'object') {
        comp = { ...comp, ...saved };
      }
    } catch (_) {}
    const dedicatedLogo = (typeof localStorage !== 'undefined' && localStorage.getItem('stashbook_company_logo')) || comp.logoUrl || '';
    if (dedicatedLogo) {
      comp.logoUrl = dedicatedLogo;
    }
    const dedicatedEmail = (typeof localStorage !== 'undefined' && localStorage.getItem('stashbook_official_email')) || comp.email || '';
    if (dedicatedEmail) {
      comp.email = dedicatedEmail;
    }
    return comp;
  }

  async resolveCompactLogo(comp) {
    if (!comp) comp = this._getHydratedCompany();
    let logoUrl = comp.logoUrl || (typeof localStorage !== "undefined" && localStorage.getItem("stashbook_company_logo")) || "";
    if (!logoUrl) return "";

    // Web URLs are already compact
    if (logoUrl.startsWith("http://") || logoUrl.startsWith("https://")) {
      return logoUrl;
    }

    // Check cached thumbnail (< 3500 chars)
    try {
      const cached = localStorage.getItem("stashbook_company_logo_thumb");
      if (cached && cached.length > 40 && cached.length < 3500 && cached.startsWith("data:image/jpeg")) {
        return cached;
      }
    } catch (_) {}

    // Generate ultra-compact thumbnail on-the-fly with white background
    return new Promise((resolve) => {
      try {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
          try {
            const maxDim = 52;
            let w = img.width || 100;
            let h = img.height || 100;
            if (w > maxDim || h > maxDim) {
              if (w > h) { h = Math.max(16, Math.round((h * maxDim) / w)); w = maxDim; }
              else { w = Math.max(16, Math.round((w * maxDim) / h)); h = maxDim; }
            }
            const canvas = document.createElement("canvas");
            canvas.width = Math.max(1, w);
            canvas.height = Math.max(1, h);
            const ctx = canvas.getContext("2d");
            // Fill solid white background so transparent PNG logos never turn black
            ctx.fillStyle = "#FFFFFF";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            const thumbJpg = canvas.toDataURL("image/jpeg", 0.42);
            try {
              localStorage.setItem("stashbook_company_logo_thumb", thumbJpg);
            } catch (_) {}
            resolve(thumbJpg);
          } catch (_) {
            resolve("");
          }
        };
        img.onerror = () => resolve("");
        img.src = logoUrl;
        if (img.complete && img.naturalWidth) {
          img.onload();
        }
        setTimeout(() => resolve(""), 350);
      } catch (_) {
        resolve("");
      }
    });
  }

  async _buildDirectDownloadUrlAsync(type = 'invoice', docData = {}) {
    const comp = this._getHydratedCompany();
    const compactLogo = await this.resolveCompactLogo(comp);
    return this._buildDirectDownloadUrl(type, docData, compactLogo);
  }

  _buildDirectDownloadUrl(type = 'invoice', docData = {}, explicitLogo = null) {
    const comp = this._getHydratedCompany();
    const docId = docData.invoiceNumber || docData.estimateNumber || docData.paymentNumber || docData.billNumber || docData.expenseNumber || docData.id || 'DOC-001';
    try {
      const cleanDoc = {
        invoiceNumber: docData.invoiceNumber || docData.id || "",
        estimateNumber: docData.estimateNumber || docData.id || "",
        paymentNumber: docData.paymentNumber || docData.id || "",
        billNumber: docData.billNumber || docData.id || "",
        expenseNumber: docData.expenseNumber || docData.id || "",
        dateIssued: docData.dateIssued || docData.invoiceDate || docData.date || docData.billDate || "",
        dueDate: docData.dueDate || "",
        validUntil: docData.validUntil || docData.expiryDate || "",
        clientName: docData.clientName || docData.clientOrVendorName || docData.vendorName || "",
        clientEmail: docData.clientEmail || "",
        clientPhone: docData.clientPhone || "",
        status: docData.status || "active",
        currency: docData.currency || comp.currency || "INR",
        subtotal: docData.subtotal || docData.totalAmount || docData.amount || 0,
        discountAmount: docData.discountAmount || 0,
        taxAmount: docData.taxAmount || 0,
        totalAmount: docData.totalAmount !== undefined ? docData.totalAmount : (docData.amount || 0),
        amountPaid: docData.amountPaid || 0,
        balanceDue: docData.balanceDue !== undefined ? docData.balanceDue : 0,
        notes: docData.notes || "",
        items: (docData.items || []).map(i => ({
          name: i.name || i.description || "",
          quantity: i.quantity || 1,
          price: i.price !== undefined ? i.price : (i.unitPrice || 0),
          total: i.total !== undefined ? i.total : 0
        }))
      };

      let compactLogo = explicitLogo !== null ? explicitLogo : "";
      if (!compactLogo) {
        if (comp.logoUrl && (comp.logoUrl.startsWith("http://") || comp.logoUrl.startsWith("https://"))) {
          compactLogo = comp.logoUrl;
        } else {
          const thumb = (typeof localStorage !== "undefined" && localStorage.getItem("stashbook_company_logo_thumb")) || "";
          if (thumb && thumb.length > 40 && thumb.length < 4000) {
            compactLogo = thumb;
          } else if (comp.logoUrl && comp.logoUrl.length < 4000) {
            compactLogo = comp.logoUrl;
          }
        }
      }

      const cleanBiz = {
        name: comp.name || "StashBook Business",
        address: comp.address || "",
        taxId: comp.taxId || "",
        email: comp.email || "",
        phone: comp.phone || "",
        currency: comp.currency || "INR",
        logoUrl: compactLogo
      };

      const appOrigin = (typeof window !== 'undefined' && window.location.origin) ? window.location.origin : 'https://royal-spares.vercel.app';
      const b64Data = btoa(unescape(encodeURIComponent(JSON.stringify(cleanDoc))));
      const b64Biz = btoa(unescape(encodeURIComponent(JSON.stringify(cleanBiz))));
      return `${appOrigin}/api/documents/pdf?type=${encodeURIComponent(type)}&data=${encodeURIComponent(b64Data)}&business=${encodeURIComponent(b64Biz)}`;
    } catch (_) {
      const appOrigin = (typeof window !== 'undefined' && window.location.origin) ? window.location.origin : 'https://royal-spares.vercel.app';
      return `${appOrigin}/api/documents/pdf?type=${encodeURIComponent(type)}&id=${encodeURIComponent(docId)}`;
    }
  }

  directPrint(htmlContent) {
    if (!htmlContent) return;

    // 1. Android Native Print in APK
    if (typeof window.AndroidNativePrint !== 'undefined' && window.AndroidNativePrint.print) {
      try {
        const mount = this.getMount();
        mount.innerHTML = `<div class="paper">${htmlContent}</div>`;
        window.AndroidNativePrint.print("Tax-Invoice.pdf");
        setTimeout(() => {
          mount.innerHTML = "";
          mount.style.display = "none";
        }, 2000);
        return;
      } catch (e) {
        console.warn("AndroidNativePrint error:", e);
      }
    }

    // 2. High-reliability standard print via #print-mount & window.print()
    this._fallbackWindowPrint(htmlContent);
  }

  _fallbackWindowPrint(htmlContent) {
    const mount = this.getMount();
    mount.innerHTML = htmlContent;
    mount.style.display = "block";
    mount.style.visibility = "visible";
    mount.removeAttribute("aria-hidden");

    setTimeout(() => {
      try {
        window.focus();
        window.print();
      } catch (err) {
        console.warn("window.print error:", err);
      }
      const cleanup = () => {
        mount.innerHTML = "";
        mount.style.display = "none";
        mount.setAttribute("aria-hidden", "true");
        window.removeEventListener("afterprint", cleanup);
      };
      window.addEventListener("afterprint", cleanup);
      setTimeout(cleanup, 15000);
    }, 200);
  }


  openMobilePrintStudio(htmlContent, filename, type = "invoice", docData = {}, autoDownload = false) {
    const existing = document.getElementById("mobile-print-studio-modal");
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing);

    const comp = this._getHydratedCompany();
    this.resolveCompactLogo(comp);

    // Use authentic invoice/document HTML if provided
    const paperHtml = (htmlContent && (htmlContent.includes("print-doc") || htmlContent.includes("printable-invoice-wrapper") || htmlContent.length > 80))
      ? htmlContent
      : this._buildScreenshot2PaperHtml(type, docData, comp, htmlContent);

    const modal = document.createElement("div");
    modal.id = "mobile-print-studio-modal";
    modal.className = "mobile-print-studio-modal";
    modal.innerHTML = `
      <div class="mps-action-bar-wrap">
        <div class="action-bar-duo">
          <button type="button" class="btn btn-print" id="mps-print-btn">🖨 Print</button>
          <button type="button" class="btn btn-download" id="mps-download-btn">📥 Download PDF</button>
        </div>
        <button type="button" class="mps-close-round-btn" id="mps-close-btn" title="Close document preview">✕</button>
      </div>

      <div class="mobile-print-document-scroll">
        <div class="paper" id="mps-printable-paper">
          ${paperHtml}
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    const closeBtn = document.getElementById("mps-close-btn");
    if (closeBtn) {
      closeBtn.onclick = () => {
        if (modal.parentNode) modal.parentNode.removeChild(modal);
        const mount = document.getElementById(this.mountId);
        if (mount) {
          mount.innerHTML = "";
          mount.style.display = "none";
        }
      };
    }

    const printBtn = document.getElementById("mps-print-btn");
    if (printBtn) {
      printBtn.onclick = () => {
        this.directPrint(paperHtml);
      };
    }

    const downloadBtn = document.getElementById("mps-download-btn");
    if (downloadBtn) {
      downloadBtn.onclick = () => {
        if (window.html2pdf) {
          this.downloadHtmlAsPdf(paperHtml, filename);
        } else {
          this._executeRealMobileDownload(filename, this._buildDirectDownloadUrl(type, docData), type, docData);
        }
      };
    }

    if (autoDownload) {
      setTimeout(() => {
        if (window.html2pdf) {
          this.downloadHtmlAsPdf(paperHtml, filename);
        } else {
          this._executeRealMobileDownload(filename, this._buildDirectDownloadUrl(type, docData), type, docData);
        }
      }, 150);
    }
  }

  _buildScreenshot2PaperHtml(type, docData, business, fallbackHtml) {
    const hasDoc = docData && (docData.invoiceNumber || docData.id || docData.estimateNumber || docData.paymentNumber || docData.billNumber || docData.expenseNumber || (docData.items && docData.items.length > 0));
    if (!hasDoc && fallbackHtml) {
      return fallbackHtml;
    }

    const biz = (business && (business.logoUrl || business.name)) ? { ...business } : this._getHydratedCompany();
    const effectiveLogo = (typeof localStorage !== 'undefined' && localStorage.getItem('stashbook_company_logo')) || biz.logoUrl || '';
    if (effectiveLogo) biz.logoUrl = effectiveLogo;
    business = biz;

    const normType = String(type || '').toLowerCase();
    let title = 'TAX INVOICE';
    let entityTitle = 'Customer / Debtor Party';
    if (normType === 'quotation' || normType === 'estimate') {
      title = 'QUOTATION';
      entityTitle = 'Customer / Prospect';
    } else if (normType === 'payment' || normType === 'receipt') {
      title = 'PAYMENT RECEIPT';
      entityTitle = 'Received From / Customer';
    } else if (normType === 'vendor_bill' || normType === 'bill' || normType === 'vendorbill') {
      title = 'VENDOR BILL';
      entityTitle = 'Vendor / Creditor Party';
    } else if (normType === 'expense') {
      title = 'EXPENSE DISBURSEMENT VOUCHER';
      entityTitle = 'Payee / Expense Details';
    }

    const safeNum = (docData.invoiceNumber || docData.estimateNumber || docData.paymentNumber || docData.billNumber || docData.expenseNumber || docData.id || 'DOC-001');
    const dateStr = docData.dateIssued || docData.invoiceDate || docData.date || docData.paymentDate || docData.billDate || new Date().toISOString().split('T')[0];
    const clientName = docData.clientName || docData.clientOrVendorName || docData.vendorName || 'Valued Customer';
    const clientSub = `${docData.clientEmail || ''} ${docData.clientPhone ? '• ' + docData.clientPhone : ''}`.trim();
    const statusVal = (docData.status || 'ACTIVE').toUpperCase();

    // Status badge style
    let badgeBg = '#DCFCE7';
    let badgeColor = '#15803D';
    if (statusVal === 'PENDING' || statusVal === 'OVERDUE' || statusVal === 'UNPAID') {
      badgeBg = '#FFEDD5';
      badgeColor = '#C2410C';
    } else if (statusVal === 'DRAFT') {
      badgeBg = '#F1F5F9';
      badgeColor = '#475569';
    }

    const items = docData.items || [];
    const itemsRows = items.length > 0 ? items.map((it, idx) => `
      <tr style="background-color: ${idx % 2 === 0 ? '#FFFFFF' : '#F0F9FF'};">
        <td style="width: 40px; text-align: center; padding: 10px 12px; border-bottom: 1px solid #E2E8F0; font-size: 12px;">${idx + 1}</td>
        <td style="padding: 10px 12px; border-bottom: 1px solid #E2E8F0; font-size: 12px; color: #0F172A;"><strong>${it.name || it.description || 'Item'}</strong></td>
        <td class="num" style="width: 70px; text-align: right; padding: 10px 12px; border-bottom: 1px solid #E2E8F0; font-size: 12px;">${it.quantity || 1}</td>
        <td class="num" style="width: 100px; text-align: right; padding: 10px 12px; border-bottom: 1px solid #E2E8F0; font-size: 12px;">${Number(it.price !== undefined ? it.price : (it.unitPrice || 0)).toFixed(2)}</td>
        <td class="num" style="width: 110px; text-align: right; font-weight: 700; padding: 10px 12px; border-bottom: 1px solid #E2E8F0; font-size: 12px; color: #0F172A;">${Number(it.total !== undefined ? it.total : ((it.quantity || 1) * (it.price || 0))).toFixed(2)}</td>
      </tr>
    `).join('') : `
      <tr style="background-color: #FFFFFF;">
        <td style="width: 40px; text-align: center; padding: 10px 12px; border-bottom: 1px solid #E2E8F0; font-size: 12px;">1</td>
        <td style="padding: 10px 12px; border-bottom: 1px solid #E2E8F0; font-size: 12px; color: #0F172A;"><strong>${title} Item</strong></td>
        <td class="num" style="width: 70px; text-align: right; padding: 10px 12px; border-bottom: 1px solid #E2E8F0; font-size: 12px;">1</td>
        <td class="num" style="width: 100px; text-align: right; padding: 10px 12px; border-bottom: 1px solid #E2E8F0; font-size: 12px;">${Number(docData.totalAmount || docData.amount || 0).toFixed(2)}</td>
        <td class="num" style="width: 110px; text-align: right; font-weight: 700; padding: 10px 12px; border-bottom: 1px solid #E2E8F0; font-size: 12px; color: #0F172A;">${Number(docData.totalAmount || docData.amount || 0).toFixed(2)}</td>
      </tr>
    `;

    const subtotal = Number(docData.subtotal || docData.totalAmount || docData.amount || 0).toFixed(2);
    const discount = Number(docData.discountAmount || 0);
    const tax = Number(docData.taxAmount || 0);
    const grandTotal = Number(docData.totalAmount !== undefined ? docData.totalAmount : (docData.amount || 0)).toFixed(2);
    const curr = docData.currency || business.currency || 'INR';

    const logoHtml = business.logoUrl ? `
      <img src="${business.logoUrl}" alt="Logo" style="width: 58px; height: 58px; min-width: 58px; min-height: 58px; border-radius: 50% !important; object-fit: cover !important; aspect-ratio: 1 / 1 !important; background: #ffffff; padding: 2px; border: 2px solid #2563EB; box-shadow: 0 2px 8px rgba(37,99,235,0.25); display: block; overflow: hidden !important;">
    ` : `
      <div style="width: 54px; height: 54px; min-width: 54px; min-height: 54px; border-radius: 50% !important; aspect-ratio: 1 / 1 !important; background: linear-gradient(135deg, #1E40AF 0%, #2563EB 100%); color: #FFFFFF; font-weight: 900; font-size: 22px; display: flex; align-items: center; justify-content: center; box-shadow: 0 2px 8px rgba(37,99,235,0.25);">
        ${(business.name || 'SB').substring(0, 2).toUpperCase()}
      </div>
    `;

    return `
      <style>
        .paper { background: #ffffff !important; color: #1e293b !important; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        .top-ribbon { height: 6px !important; background: linear-gradient(90deg, #1E40AF 0%, #2563EB 50%, #38BDF8 100%) !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        .meta-bar { background: linear-gradient(135deg, #F0F7FF 0%, #E0F2FE 100%) !important; border: 1px solid #BFDBFE !important; border-left: 5px solid #1D4ED8 !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        .doc-table thead tr, .doc-table th { background: #1D4ED8 !important; color: #FFFFFF !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        .doc-table { border-collapse: collapse !important; width: 100% !important; }
        .total-table { border-collapse: collapse !important; background: #F8FAFC !important; border: 1px solid #E2E8F0 !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        .grand-total td { border-top: 2px solid #1D4ED8 !important; color: #1D4ED8 !important; font-weight: 900 !important; }
      </style>
      <div class="top-ribbon" style="height: 6px; background: linear-gradient(90deg, #1E40AF 0%, #2563EB 50%, #38BDF8 100%); border-radius: 3px; margin-bottom: 20px;"></div>
      <div class="header" style="border-bottom: 1.5px solid #E2E8F0; padding-bottom: 16px; margin-bottom: 20px; display: flex; justify-content: space-between; align-items: flex-start;">
        <div class="brand-box" style="display: flex; align-items: center; gap: 14px;">
          ${logoHtml}
          <div>
            <div class="company-name" style="font-size: 20px; font-weight: 900; color: #0F172A; line-height: 1.2;">${business.name || 'StashBook Commerce'}</div>
            <div style="font-size: 12px; color: #64748b; margin-top: 3px;">${business.address || ''}</div>
            <div style="font-size: 12px; color: #64748b;">GSTIN / Tax ID: ${business.taxId || '—'}</div>
          </div>
        </div>
        <div class="doc-title-box" style="text-align: right;">
          <div class="doc-title-main" style="font-size: 18px; font-weight: 900; color: #1D4ED8; letter-spacing: 0.5px; text-transform: uppercase;">${title}</div>
          <div style="font-size: 13px; font-weight: 800; color: #0F172A; margin-top: 4px;">#${safeNum}</div>
          <div style="font-size: 11px; color: #64748B;">Date: ${dateStr}</div>
        </div>
      </div>
      <div class="meta-bar" style="background: linear-gradient(135deg, #F0F7FF 0%, #E0F2FE 100%); border: 1px solid #BFDBFE; border-left: 5px solid #1D4ED8; border-radius: 8px; padding: 14px 18px; margin-bottom: 20px; display: flex; justify-content: space-between; align-items: center;">
        <div>
          <div style="font-size: 10px; font-weight: 800; color: #1D4ED8; text-transform: uppercase; letter-spacing: 0.4px;">${entityTitle}</div>
          <div style="font-size: 14px; font-weight: 800; color: #0F172A; margin-top: 2px;">${clientName}</div>
          ${clientSub ? `<div style="font-size: 11px; color: #64748B; margin-top: 2px;">${clientSub}</div>` : ''}
        </div>
        <div style="text-align: right;">
          <div style="font-size: 10px; font-weight: 800; color: #1D4ED8; text-transform: uppercase; letter-spacing: 0.4px;">Document Status</div>
          <div style="font-size: 12px; font-weight: 800; color: ${badgeColor}; background: ${badgeBg}; padding: 3px 10px; border-radius: 9999px; margin-top: 2px; display: inline-block;">${statusVal}</div>
        </div>
      </div>
      <div class="table-wrap" style="width: 100%; overflow-x: auto; margin-bottom: 20px; border-radius: 6px; overflow: hidden; border: 1px solid #E2E8F0;">
        <table class="doc-table" style="width: 100%; border-collapse: collapse; min-width: 480px;">
          <thead style="background: #1D4ED8 !important; color: #FFFFFF !important;">
            <tr style="background: #1D4ED8 !important; color: #FFFFFF !important;">
              <th style="width: 40px; text-align: center; background: #1D4ED8 !important; color: #FFFFFF !important; padding: 11px 12px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.6px; border: none;">#</th>
              <th style="background: #1D4ED8 !important; color: #FFFFFF !important; padding: 11px 12px; text-align: left; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.6px; border: none;">Description</th>
              <th class="num" style="width: 70px; text-align: right; background: #1D4ED8 !important; color: #FFFFFF !important; padding: 11px 12px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.6px; border: none;">Qty</th>
              <th class="num" style="width: 100px; text-align: right; background: #1D4ED8 !important; color: #FFFFFF !important; padding: 11px 12px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.6px; border: none;">Unit Price</th>
              <th class="num" style="width: 110px; text-align: right; background: #1D4ED8 !important; color: #FFFFFF !important; padding: 11px 12px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.6px; border: none;">Total</th>
            </tr>
          </thead>
          <tbody>
            ${itemsRows}
          </tbody>
        </table>
      </div>
      <div class="total-box" style="display: flex; justify-content: flex-end; margin-top: 14px; margin-bottom: 18px;">
        <table class="total-table" style="width: 300px; min-width: 280px; border-collapse: collapse; background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; padding: 10px;">
          <tr><td style="padding: 6px 12px; border: none; font-size: 12px; color: #475569;">Subtotal:</td><td class="num" style="padding: 6px 12px; border: none; text-align: right; font-size: 12px; font-weight: 600; color: #0F172A;">${subtotal}</td></tr>
          ${discount > 0 ? `<tr><td style="padding: 6px 12px; border: none; font-size: 12px; color: #059669;">Discount:</td><td class="num" style="padding: 6px 12px; border: none; text-align: right; font-size: 12px; font-weight: 600; color: #059669;">-${discount.toFixed(2)}</td></tr>` : ''}
          ${tax > 0 ? `<tr><td style="padding: 6px 12px; border: none; font-size: 12px; color: #2563eb;">Tax:</td><td class="num" style="padding: 6px 12px; border: none; text-align: right; font-size: 12px; font-weight: 600; color: #2563eb;">+${tax.toFixed(2)}</td></tr>` : ''}
          <tr class="grand-total"><td style="padding: 8px 12px; border-top: 2px solid #1D4ED8; font-weight: 900; font-size: 14.5px; color: #1D4ED8;">Grand Total (${curr}):</td><td class="num" style="padding: 8px 12px; border-top: 2px solid #1D4ED8; text-align: right; font-weight: 900; font-size: 14.5px; color: #1D4ED8;">${grandTotal}</td></tr>
        </table>
      </div>
      ${docData.notes ? `<div style="margin-top: 20px; font-size: 11px; color: #64748b;">Note: ${docData.notes}</div>` : ''}
      <div style="margin-top: 30px; padding-top: 14px; border-top: 1.5px solid #E2E8F0; font-size: 11px; color: #64748B; text-align: center; display: flex; justify-content: space-between; align-items: center;">
        <span>StashBook Accounting Suite • Official A4 Document</span>
        <span>Generated: ${new Date().toLocaleDateString()}</span>
      </div>
    `;
  }

  async _executeRealMobileDownload(filename, directDownloadUrl, docType = "document", docData = null) {
    if (window.stashApp) window.stashApp.showToast(`Downloading ${filename}...`, "info", 2000);

    // Resolve URL with guaranteed logo asynchronously
    if (docData) {
      try {
        directDownloadUrl = await this._buildDirectDownloadUrlAsync(docType, docData);
      } catch (_) {}
    }
    if (!directDownloadUrl) {
      directDownloadUrl = this._buildDirectDownloadUrl(docType, docData);
    }
    if (!directDownloadUrl) {
      const appOrigin = (typeof window !== 'undefined' && window.location.origin) ? window.location.origin : 'https://royal-spares.vercel.app';
      directDownloadUrl = `${appOrigin}/api/documents/pdf?type=${encodeURIComponent(docType)}`;
    }

    // 1. If native Android interface exists in APK: save file directly to Downloads
    if (typeof window.AndroidNativePrint !== 'undefined' && window.AndroidNativePrint.saveBase64File) {
      try {
        if (window.html2pdf) {
          const paper = document.getElementById("mps-printable-paper") || document.querySelector(".paper");
          if (paper) {
            const opt = {
              margin: [6, 8, 8, 8],
              filename: filename,
              image: { type: 'jpeg', quality: 0.95 },
              html2canvas: { scale: 2, useCORS: true, logging: false },
              jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
            };
            const b64 = await window.html2pdf().set(opt).from(paper).outputPdf('datauristring');
            if (b64 && b64.includes('base64,')) {
              window.AndroidNativePrint.saveBase64File(b64.split('base64,')[1], filename, 'application/pdf');
              if (window.stashApp) window.stashApp.showToast(`Saved ${filename} to Downloads!`, "success");
              return;
            }
          }
        }
      } catch (e) {
        console.warn("Native base64 save error:", e);
      }
    }

    // 2. Open PDF URL in Chrome/system browser — works in Capacitor WebView
    // '_system' opens in Android system browser (Chrome), where PDF download/view works natively
    try {
      const opened = window.open(directDownloadUrl, '_system');
      if (opened) {
        if (window.stashApp) window.stashApp.showToast(`Opening PDF in Chrome...`, "success");
        return;
      }
    } catch (_) {}

    // 3. Fallback: _blank open
    try {
      window.open(directDownloadUrl, '_blank');
      if (window.stashApp) window.stashApp.showToast(`Opening PDF...`, "success");
      return;
    } catch (_) {}

    // 4. Last resort: navigate directly
    window.location.href = directDownloadUrl;
  }

  async printMobileDocument(type, docData, filename, paperHtml) {
    if (window.stashApp) window.stashApp.showToast("Opening Print...", "info", 1500);

    // 1. If native Android interface exists in APK: invoke native Android PrintManager directly
    if (typeof window.AndroidNativePrint !== 'undefined' && window.AndroidNativePrint.print) {
      try {
        const mount = this.getMount();
        mount.innerHTML = `<div class="paper">${paperHtml}</div>`;
        window.AndroidNativePrint.print(filename);
        setTimeout(() => {
          mount.innerHTML = "";
          mount.style.display = "none";
        }, 2000);
        return;
      } catch (e) {
        console.warn("AndroidNativePrint error:", e);
      }
    }

    // 2. Open PDF page with autoprint=1 in Chrome via _system (Capacitor WebView fix)
    // window.print() doesn't work inside Capacitor WebView — must open in Chrome
    let directUrl = "";
    try {
      directUrl = await this._buildDirectDownloadUrlAsync(type, docData);
    } catch (_) {
      directUrl = this._buildDirectDownloadUrl(type, docData);
    }
    const htmlViewUrl = directUrl + (directUrl.includes('?') ? '&' : '?') + 'view=html&autoprint=1';

    try {
      const opened = window.open(htmlViewUrl, '_system');
      if (opened) {
        if (window.stashApp) window.stashApp.showToast("Print dialog opening in Chrome...", "success");
        return;
      }
    } catch (_) {}

    // 3. Fallback _blank
    try {
      window.open(htmlViewUrl, '_blank');
      if (window.stashApp) window.stashApp.showToast("Opening Print...", "success");
      return;
    } catch (_) {}

    // 4. Desktop fallback: window.print()
    const mount = this.getMount();
    mount.innerHTML = `<div class="paper">${paperHtml}</div>`;
    setTimeout(() => {
      try { window.print(); } catch (_) {}
      setTimeout(() => {
        mount.innerHTML = "";
        mount.style.display = "none";
      }, 2000);
    }, 150);
  }

  triggerPrint(htmlContent, filename = "document.pdf", type = "document", docData = null) {
    if (this.isMobile()) {
      this.openMobilePrintStudio(htmlContent, filename, type, docData || {}, false);
      return;
    }

    const mount = this.getMount();
    mount.innerHTML = htmlContent;

    // Small delay to allow any custom styling or images to compute before dialog
    setTimeout(() => {
      window.print();
      setTimeout(() => {
        mount.innerHTML = "";
        mount.style.display = "none";
      }, 2000);
    }, 50);
  }

  _triggerImmediateBlobDownload(pdfBlob, filename = "document.pdf") {
    if (!pdfBlob) return;
    try {
      const blobUrl = window.URL.createObjectURL(pdfBlob);
      const a = document.createElement("a");
      a.style.display = "none";
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        if (a.parentNode) a.parentNode.removeChild(a);
        window.URL.revokeObjectURL(blobUrl);
      }, 10000);
      if (window.stashApp) window.stashApp.showToast(`Downloaded ${filename} successfully!`, "success", 2000);
    } catch (err) {
      console.warn("Direct blob download failed:", err);
    }
  }

  async downloadHtmlAsPdf(htmlContent, filename = "document.pdf", backendDownloadUrl = null, documentPayload = null) {
    if (!htmlContent && !documentPayload) return;

    // 1. High-Fidelity Client-side generator so downloaded PDF matches on-screen view 1:1
    if (window.html2pdf && htmlContent) {
      let tempContainer = null;
      try {
        tempContainer = document.createElement("div");
        tempContainer.id = "print-pdf-sandbox-" + Date.now();
        // Position at top-left with minimal opacity so html2canvas renders exact coordinates without offset cropping
        tempContainer.style.cssText = [
          "position: fixed",
          "top: 0px",
          "left: 0px",
          "width: 794px",
          "max-width: 794px",
          "min-height: 1123px",
          "background: #ffffff",
          "background-color: #ffffff",
          "z-index: -99999",
          "pointer-events: none",
          "visibility: visible",
          "opacity: 0.01",
          "margin: 0",
          "padding: 0",
          "box-sizing: border-box",
          "font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Inter', Helvetica, Arial, sans-serif"
        ].join("; ");
        tempContainer.innerHTML = htmlContent;
        document.body.appendChild(tempContainer);

        const sourceElement = tempContainer.querySelector('.printable-invoice-wrapper') || tempContainer.querySelector('.print-doc') || tempContainer;
        sourceElement.style.margin = "0";
        sourceElement.style.width = "794px";
        sourceElement.style.maxWidth = "794px";
        sourceElement.style.boxShadow = "none";
        sourceElement.style.border = "none";
        sourceElement.style.borderRadius = "0";
        sourceElement.style.boxSizing = "border-box";
        sourceElement.style.padding = "20px 24px";
        sourceElement.style.background = "#ffffff";
        sourceElement.style.backgroundColor = "#ffffff";
        sourceElement.style.visibility = "visible";
        sourceElement.style.opacity = "1";

        // Wait briefly for CSS and any logo images to settle
        await new Promise(r => setTimeout(r, 120));

        const opt = {
          margin: 0,
          filename: filename,
          image: { type: 'jpeg', quality: 0.98 },
          html2canvas: {
            scale: 2,
            useCORS: true,
            allowTaint: true,
            logging: false,
            letterRendering: true,
            width: 794,
            windowWidth: 794,
            scrollX: 0,
            scrollY: 0,
            x: 0,
            y: 0,
            backgroundColor: '#ffffff'
          },
          jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
          pagebreak: { mode: ['css', 'legacy'] }
        };

        await window.html2pdf().set(opt).from(sourceElement).save();
        if (window.stashApp) {
          window.stashApp.showToast(`Downloaded ${filename} successfully!`, "success", 2500);
        }
        return;
      } catch (e) {
        console.warn("[StashBook] Client html2pdf generation note:", e.message);
      } finally {
        if (tempContainer && tempContainer.parentNode) {
          tempContainer.parentNode.removeChild(tempContainer);
        }
      }
    }

    // 2. Direct Backend Download fallback
    if (backendDownloadUrl) {
      try {
        const token = localStorage.getItem("stashbook_token") || "";
        const headers = {};
        if (token) headers["Authorization"] = `Bearer ${token}`;
        const res = await fetch(backendDownloadUrl, { headers });
        if (res.ok) {
          const ct = res.headers.get("content-type") || "";
          if (ct.includes("pdf")) {
            const blob = await res.blob();
            if (blob && blob.size > 200) {
              this._triggerImmediateBlobDownload(blob, filename);
              return;
            }
          }
        }
      } catch (e) {
        console.warn("[StashBook] Direct backend PDF fetch note:", e.message);
      }
    }

    // 3. Fallback: Direct POST to /api/documents/pdf
    if (documentPayload) {
      try {
        const docType = documentPayload.type || 'invoice';
        const docData = documentPayload.invoice || documentPayload.quotation || documentPayload.payment || documentPayload.vendorBill || documentPayload;
        const bizData = (typeof this._getHydratedCompany === 'function') ? this._getHydratedCompany() : (window.stashState?.state?.company || {});
        const token = localStorage.getItem("stashbook_token") || "";
        const headers = { "Content-Type": "application/json" };
        if (token) headers["Authorization"] = `Bearer ${token}`;
        const res = await fetch("/api/documents/pdf", {
          method: "POST",
          headers,
          body: JSON.stringify({ type: docType, data: docData, business: bizData })
        });
        if (res.ok) {
          const ct = res.headers.get("content-type") || "";
          if (ct.includes("pdf")) {
            const blob = await res.blob();
            if (blob && blob.size > 200) {
              this._triggerImmediateBlobDownload(blob, filename);
              return;
            }
          }
        }
      } catch (e) {
        console.warn("[StashBook] Direct POST PDF fetch note:", e.message);
      }
    }

    // 4. Final fallback: Browser Print
    if (htmlContent) {
      this.triggerPrint(htmlContent, filename);
    }
  }

  async _saveBlob(pdfBlob, filename = "document.pdf") {
    this._triggerImmediateBlobDownload(pdfBlob, filename);
  }

  async generateHighFidelityPdfBase64(htmlContent, filename = "document.pdf") {
    if (!htmlContent) return "";
    if (window.html2pdf) {
      const tempContainer = document.createElement("div");
      const currentScrollY = window.pageYOffset || document.documentElement.scrollTop || 0;
      tempContainer.style.position = "absolute";
      tempContainer.style.top = currentScrollY + "px";
      tempContainer.style.left = "0px";
      tempContainer.style.zIndex = "999999";
      tempContainer.style.opacity = "1";
      tempContainer.style.pointerEvents = "none";
      tempContainer.style.width = "794px";
      tempContainer.style.maxWidth = "794px";
      tempContainer.style.background = "#ffffff";
      tempContainer.innerHTML = htmlContent;
      document.body.appendChild(tempContainer);

      try {
        await new Promise(r => setTimeout(r, 200));
        const opt = {
          margin: [6, 8, 8, 8],
          filename: filename,
          image: { type: 'jpeg', quality: 0.98 },
          html2canvas: { scale: 2, useCORS: true, allowTaint: false, logging: false, windowWidth: 1024, scrollX: 0, scrollY: currentScrollY },
          jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
        };
        const worker = window.html2pdf().set(opt).from(tempContainer);
        const pdfBlob = await worker.output('blob');
        return new Promise((resolve) => {
          const reader = new FileReader();
          reader.onloadend = () => {
            const res = reader.result || '';
            const b64 = res.includes(',') ? res.split(',')[1] : res;
            resolve(b64);
          };
          reader.onerror = () => resolve('');
          reader.readAsDataURL(pdfBlob);
        });
      } catch (err) {
        console.warn("generateHighFidelityPdfBase64 error:", err);
      } finally {
        if (tempContainer.parentNode) tempContainer.parentNode.removeChild(tempContainer);
      }
    }
    return "";
  }

  // ──────────────────────────────────────────────────────────────────────────
  // SHARED PRINT STYLES & COMPONENTS (ROYAL BLUE & ICE BLUE A4 SYSTEM)
  // ──────────────────────────────────────────────────────────────────────────
  _getSharedPrintStyles() {
    return `
      <style>
        @page { size: A4 portrait; margin: 6mm 8mm; }
        * { box-sizing: border-box; }
        .print-doc {
          width: 100%;
          max-width: 794px;
          height: auto;
          background: #FFFFFF;
          color: #0F172A;
          font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
          font-size: 12px;
          line-height: 1.45;
          box-sizing: border-box;
          padding: 12px 16px;
          margin: 0 auto;
          position: relative;
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
          page-break-after: avoid !important;
          page-break-inside: avoid !important;
          break-inside: avoid !important;
        }
        .print-top-accent {
          height: 5px;
          background: linear-gradient(90deg, #1E40AF 0%, #2563EB 50%, #38BDF8 100%);
          border-radius: 3px;
          margin-bottom: 12px;
        }
        .print-header {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          padding-bottom: 10px;
          margin-bottom: 12px;
          border-bottom: 1.5px solid #E2E8F0;
          page-break-inside: avoid !important;
          break-inside: avoid !important;
        }
        .print-brand {
          display: flex;
          align-items: center;
          gap: 14px;
        }
        .print-dp-round,
        .print-logo-img {
          width: 68px !important;
          height: 68px !important;
          min-width: 68px !important;
          min-height: 68px !important;
          max-width: 68px !important;
          max-height: 68px !important;
          border-radius: 50% !important;
          object-fit: cover !important;
          border: 2.5px solid #2563EB !important;
          box-shadow: 0 4px 12px rgba(37, 99, 235, 0.25) !important;
          background: #FFFFFF !important;
          display: block !important;
        }
        .print-logo-box {
          width: 64px !important;
          height: 64px !important;
          min-width: 64px !important;
          min-height: 64px !important;
          border-radius: 50% !important;
          background: linear-gradient(135deg, #1E40AF 0%, #2563EB 100%) !important;
          color: #FFFFFF !important;
          font-weight: 900 !important;
          font-size: 24px !important;
          display: flex !important;
          align-items: center !important;
          justify-content: center !important;
          box-shadow: 0 4px 12px rgba(37, 99, 235, 0.25) !important;
        }
        .print-company-name {
          font-size: 24px !important;
          font-weight: 900 !important;
          color: #0F172A !important;
          letter-spacing: -0.5px !important;
          line-height: 1.2 !important;
        }
        .print-company-tagline {
          font-size: 12px !important;
          font-weight: 700 !important;
          color: #2563EB !important;
          margin-top: 3px !important;
        }
        .print-company-info {
          text-align: right;
          font-size: 11.5px;
          color: #334155;
          line-height: 1.5;
        }
        .print-doc-banner {
          background: linear-gradient(135deg, #F0F7FF 0%, #E0F2FE 100%);
          border: 1.5px solid #BFDBFE;
          border-left: 5px solid #1D4ED8;
          border-radius: 10px;
          padding: 14px 18px;
          margin-bottom: 20px;
          display: flex;
          justify-content: space-between;
          align-items: center;
        }
        .print-doc-title {
          font-size: 22px !important;
          font-weight: 900 !important;
          color: #1D4ED8 !important;
          letter-spacing: 0.5px !important;
          text-transform: uppercase !important;
        }
        .print-meta-grid {
          display: flex;
          gap: 20px;
        }
        .print-meta-item {
          display: flex;
          flex-direction: column;
        }
        .print-meta-label {
          font-size: 10px;
          font-weight: 800;
          color: #64748B;
          text-transform: uppercase;
          letter-spacing: 0.4px;
        }
        .print-meta-value {
          font-size: 14px;
          font-weight: 800;
          color: #0F172A;
        }
        .print-entity-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 16px;
          margin-bottom: 20px;
        }
        .print-entity-card {
          background: #F8FAFC;
          border: 1.5px solid #E2E8F0;
          border-radius: 10px;
          padding: 16px;
          font-size: 12.5px;
        }
        .print-entity-card.client-card {
          background: #F0F7FF;
          border: 1.5px solid #BFDBFE;
          border-left: 5px solid #2563EB;
        }
        .print-client-banner-blue {
          background: linear-gradient(135deg, #1E40AF 0%, #2563EB 100%) !important;
          color: #FFFFFF !important;
          padding: 12px 18px !important;
          border-radius: 8px !important;
          margin-bottom: 16px !important;
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
          box-shadow: none !important;
        }
        .print-client-banner-blue .print-banner-label {
          font-size: 11px !important;
          font-weight: 800 !important;
          color: #BFDBFE !important;
          text-transform: uppercase !important;
          letter-spacing: 0.5px !important;
          margin-bottom: 4px !important;
        }
        .print-client-banner-blue .print-banner-title {
          font-size: 16px !important;
          font-weight: 800 !important;
          color: #FFFFFF !important;
          margin-bottom: 3px !important;
        }
        .print-client-banner-blue .print-banner-sub {
          font-size: 11.5px !important;
          color: #E0E7FF !important;
          display: flex !important;
          gap: 16px !important;
          flex-wrap: wrap !important;
        }
        .print-tax-pill {
          display: inline-block !important;
          background: #EFF6FF !important;
          border: 1px solid #BFDBFE !important;
          color: #1D4ED8 !important;
          padding: 3px 10px !important;
          border-radius: 6px !important;
          font-weight: 700 !important;
          font-size: 11px !important;
          letter-spacing: 0.2px !important;
        }
        .print-entity-header {
          font-size: 11px;
          font-weight: 800;
          color: #1D4ED8;
          text-transform: uppercase;
          letter-spacing: 0.5px;
          margin-bottom: 6px;
        }
        .print-entity-name {
          font-size: 17px;
          font-weight: 900;
          color: #0F172A;
          margin-bottom: 4px;
        }
        .print-entity-body {
          color: #334155;
          line-height: 1.55;
          font-size: 12.5px;
        }
        .print-table-wrap {
          width: 100% !important;
          max-width: 100% !important;
          overflow-x: auto !important;
          overflow-y: hidden !important;
          -webkit-overflow-scrolling: touch !important;
          margin-bottom: 20px !important;
          border-radius: 8px !important;
          border: 1.5px solid #E2E8F0 !important;
          display: block !important;
        }
        .print-table-wrap::-webkit-scrollbar {
          height: 6px !important;
        }
        .print-table-wrap::-webkit-scrollbar-thumb {
          background: #3B82F6 !important;
          border-radius: 3px !important;
        }
        .print-statement-kpi-grid {
          display: grid !important;
          grid-template-columns: repeat(4, 1fr) !important;
          gap: 10px !important;
          margin-bottom: 18px !important;
          width: 100% !important;
          box-sizing: border-box !important;
        }
        @media screen and (max-width: 640px) {
          .print-statement-kpi-grid {
            grid-template-columns: repeat(2, 1fr) !important;
            gap: 8px !important;
          }
        }
        .print-table {
          width: 100%;
          border-collapse: collapse;
          margin-bottom: 0;
        }
        .print-table thead tr {
          background: #1D4ED8 !important;
          color: #FFFFFF !important;
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }
        .print-table th {
          background: #1D4ED8 !important;
          color: #FFFFFF !important;
          font-size: 11px;
          font-weight: 800;
          text-transform: uppercase;
          letter-spacing: 0.5px;
          padding: 6px 10px;
          border: none;
          text-align: left;
        }
        .print-table tbody tr:nth-child(even) {
          background: #F0F9FF !important;
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }
        .print-table tbody tr:nth-child(odd) {
          background: #FFFFFF !important;
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }
        .print-table tr {
          page-break-inside: avoid !important;
          break-inside: avoid !important;
        }
        .print-table td {
          padding: 6px 10px;
          font-size: 11px;
          font-weight: 600;
          color: #1E293B;
          border-bottom: 1px solid #E2E8F0;
        }
        .print-table .text-center { text-align: center; }
        .print-table .text-right, .print-table .num { text-align: right; }
        .print-summary-container {
          display: flex;
          justify-content: flex-end;
          margin-bottom: 12px;
          page-break-inside: avoid !important;
          break-inside: avoid !important;
        }
        .print-summary-box {
          width: 320px;
          background: #F8FAFC;
          border: 1.5px solid #E2E8F0;
          border-radius: 8px;
          padding: 10px 14px;
        }
        .print-summary-row {
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding: 6px 0;
          font-size: 12.5px;
          color: #475569;
        }
        .print-summary-row.total {
          border-top: 2.5px solid #1D4ED8;
          padding-top: 10px;
          margin-top: 6px;
          font-size: 18px;
          font-weight: 900;
          color: #1D4ED8;
        }
        .print-summary-row.paid {
          color: #059669;
          font-weight: 700;
        }
        .print-summary-row.due {
          color: #DC2626;
          font-weight: 800;
        }
        .print-badge {
          display: inline-block;
          padding: 4px 12px;
          border-radius: 9999px;
          font-size: 10.5px;
          font-weight: 800;
          text-transform: uppercase;
        }
        .print-badge-paid { background: #DCFCE7; color: #166534; }
        .print-badge-pending { background: #FEF3C7; color: #92400E; }
        .print-badge-draft { background: #F1F5F9; color: #475569; }
        .print-badge-overdue { background: #FEE2E2; color: #991B1B; }
        .print-footer-grid {
          display: grid;
          grid-template-columns: 1.3fr 0.9fr;
          gap: 16px;
          margin-bottom: 20px;
        }
        .print-terms-card {
          background: #F8FAFC;
          border: 1.5px solid #E2E8F0;
          border-radius: 10px;
          padding: 14px 16px;
          font-size: 11px;
          color: #334155;
        }
        .print-terms-title {
          font-size: 11px;
          font-weight: 800;
          color: #1D4ED8;
          text-transform: uppercase;
          margin-bottom: 6px;
          letter-spacing: 0.4px;
        }
        .print-signatory-box {
          background: #F8FAFC;
          border: 1.5px solid #E2E8F0;
          border-radius: 10px;
          padding: 16px;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          text-align: center;
        }
        .print-sign-line {
          width: 75%;
          margin: 28px auto 6px;
          border-bottom: 1.5px dashed #94A3B8;
        }
        .print-bottom-accent {
          background: linear-gradient(135deg, #F0F7FF 0%, #E0F2FE 100%) !important;
          border: 1.5px solid #BFDBFE !important;
          border-radius: 10px !important;
          padding: 14px 18px !important;
          margin-top: 18px !important;
        }
        .print-contact-strip {
          display: flex !important;
          flex-wrap: wrap !important;
          gap: 10px 22px !important;
          align-items: center !important;
          margin-bottom: 8px !important;
          font-size: 11.5px !important;
          color: #1E293B !important;
        }
        .print-contact-item {
          display: inline-flex !important;
          align-items: center !important;
          gap: 5px !important;
          white-space: normal !important;
          word-break: break-word !important;
        }
        .print-stashbook-badge {
          font-size: 11px !important;
          font-weight: 800 !important;
          color: #1D4ED8 !important;
          letter-spacing: 0.5px !important;
          text-transform: uppercase !important;
          padding-top: 8px !important;
          border-top: 1px solid #BFDBFE !important;
          display: flex !important;
          justify-content: space-between !important;
          align-items: center !important;
          flex-wrap: wrap !important;
          gap: 6px !important;
        }
      </style>
    `;
  }

  _renderHeader(docTitle, docNumber, dateIssued, dueDate, statusKey, statusLabel) {
    let comp = this._getHydratedCompany();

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
    const formattedDateIssued = formatDateStr(dateIssued);
    const formattedDueDate = dueDate === 'Due on Receipt' ? 'Due on Receipt' : formatDateStr(dueDate);

    const badgeClass = statusKey ? `print-badge print-badge-${statusKey}` : "";
    const logoHtml = comp.logoUrl
      ? `<img src="${comp.logoUrl}" alt="${comp.name || 'Company Logo'}" class="print-logo-img print-dp-round" style="width: 58px !important; height: 58px !important; min-width: 58px !important; min-height: 58px !important; border-radius: 50% !important; object-fit: cover !important; aspect-ratio: 1 / 1 !important; border: 2px solid #2563EB !important; display: block !important; overflow: hidden !important; background: #ffffff !important;">`
      : `<div class="print-logo-box" style="width: 54px !important; height: 54px !important; min-width: 54px !important; min-height: 54px !important; border-radius: 50% !important; aspect-ratio: 1 / 1 !important;">${(comp.name || "SB").substring(0, 2).toUpperCase()}</div>`;

    return `
      <div class="print-top-accent" style="height: 4px; background: linear-gradient(90deg, #1E40AF 0%, #2563EB 50%, #38BDF8 100%); border-radius: 2px; margin-bottom: 14px;"></div>
      <div class="print-header" style="display: flex; justify-content: space-between; align-items: flex-start; padding-bottom: 12px; margin-bottom: 14px; border-bottom: 1.5px solid #E2E8F0;">
        <div class="print-brand" style="display: flex; align-items: center; gap: 14px;">
          ${logoHtml}
          <div>
            <div class="print-company-name" style="font-size: 22px; font-weight: 900; color: #0F172A; letter-spacing: -0.5px;">${comp.name || "My Business"}</div>
            ${comp.tagline ? `<div class="print-company-tagline" style="font-size: 11.5px; font-weight: 600; color: #2563EB; margin-top: 2px;">${comp.tagline}</div>` : ""}
          </div>
        </div>
        <div class="print-company-info" style="text-align: right; font-size: 11px; line-height: 1.5; color: #475569;">
          <div style="margin-bottom: 4px;">
            <span class="print-tax-pill">Tax ID / GSTIN: <strong>${comp.taxId || "—"}</strong></span>
          </div>
          ${comp.address ? `<div style="font-size: 11px; color: #334155; max-width: 290px; margin-left: auto;">${comp.address}</div>` : ""}
          <div style="font-size: 11px; color: #475569; margin-top: 2px;">
            ${comp.email ? `Email: <strong style="color: #0F172A;">${comp.email}</strong>` : ""} ${comp.phone ? `• Tel: <strong style="color: #0F172A;">${comp.phone}</strong>` : ""}
          </div>
          ${comp.website ? `<div style="font-size: 11px; color: #2563EB;">${comp.website}</div>` : ""}
        </div>
      </div>

      <div class="print-doc-banner">
        <div class="print-doc-title">${docTitle}</div>
        <div class="print-meta-grid">
          <div class="print-meta-item">
            <span class="print-meta-label">Reference #</span>
            <span class="print-meta-value">${docNumber || "—"}</span>
          </div>
          <div class="print-meta-item">
            <span class="print-meta-label">Date Issued</span>
            <span class="print-meta-value">${formattedDateIssued}</span>
          </div>
          ${dueDate ? `
          <div class="print-meta-item">
            <span class="print-meta-label">Due / Valid Date</span>
            <span class="print-meta-value">${formattedDueDate}</span>
          </div>` : ""}
          ${statusLabel ? `
          <div class="print-meta-item">
            <span class="print-meta-label">Status</span>
            <span class="${badgeClass}">${statusLabel}</span>
          </div>` : ""}
        </div>
      </div>
    `;
  }

  _renderBankAndSignatory(notes, terms) {
    let comp = (window.stashState && window.stashState.state && window.stashState.state.company) || {};
    try {
      const saved = JSON.parse(localStorage.getItem('stashbook_company_profile') || '{}');
      if (saved && (saved.name || saved.bankDetails)) {
        comp = { ...comp, ...saved };
      }
    } catch (_) {}

    const bank = comp.bankDetails || {};

    return `
      <div class="print-footer-grid">
        <div class="print-terms-card">
          <div class="print-terms-title">Bank Remittance & Wire Settlement</div>
          <div style="font-size: 11px; margin-bottom: 6px; line-height: 1.5; color: #1E293B;">
            <div>Bank: <strong>${bank.bankName || "State Bank of India"}</strong></div>
            <div>A/C Name: <strong>${bank.accountName || comp.name || "ROYAL SPARES"}</strong></div>
            <div>A/C Number: <strong>${bank.accountNumber || "—"}</strong></div>
            <div>IFSC / Routing: <strong>${bank.ifscOrRouting || "—"}</strong> ${bank.swiftCode ? `• SWIFT: <strong>${bank.swiftCode}</strong>` : ""}</div>
            ${bank.upiId ? `<div>UPI ID (VPA): <strong>${bank.upiId}</strong></div>` : ""}
            ${bank.upiNumber ? `<div>GPay / UPI Mobile: <strong>${bank.upiNumber}</strong></div>` : ""}
          </div>
          ${terms ? `<div class="print-terms-title" style="margin-top:8px;">Terms & Conditions</div><div style="font-size:10px;color:#475569;white-space:pre-line;line-height:1.4;">${terms}</div>` : ""}
          ${notes ? `<div style="margin-top:6px;font-style:italic;font-size:10px;color:#334155;">Note: ${notes}</div>` : ""}
        </div>

        <div class="print-signatory-box">
          <div style="font-size: 11.5px; font-weight: 800; color: #334155;">For ${comp.name || "ROYAL SPARES"}</div>
          <div>
            <div class="print-sign-line"></div>
            <div style="font-size: 11.5px; font-weight: 800; color: #0F172A;">Authorized Signatory</div>
            <div style="font-size: 9.5px; color: #64748B; margin-top: 2px;">Digitally signed &amp; certified</div>
          </div>
        </div>
      </div>

      <div class="print-bottom-accent">
        <div class="print-contact-strip">
          ${comp.phone ? `<span class="print-contact-item">📞 <strong>${comp.phone}</strong></span>` : ""}
          ${comp.email ? `<span class="print-contact-item">✉️ <strong>${comp.email}</strong></span>` : ""}
          ${comp.address ? `<span class="print-contact-item">📍 ${comp.address}</span>` : ""}
        </div>
        <div class="print-stashbook-badge">
          <span>⚡ Powered by <strong>StashBook</strong> • Official Verified Document</span>
          <span>Security Audit Ref: STASH-${(comp.name || "DOC").substring(0,3).toUpperCase()}-${new Date().getFullYear()}</span>
        </div>
      </div>
    `;
  }

  _renderClientBanner(label, clientName, address, phone, email, taxId) {
    const subParts = [
      address ? `<span>📍 ${address}</span>` : '',
      phone ? `<span>📞 ${phone}</span>` : '',
      email ? `<span>✉️ ${email}</span>` : '',
      taxId ? `<span><strong>Tax ID:</strong> ${taxId}</span>` : ''
    ].filter(Boolean).join('   |   ');

    return `
      <div class="print-client-banner-blue">
        <div class="print-banner-label">${label || "Invoice to:"}</div>
        <div class="print-banner-title">${clientName || "Valued Customer"}</div>
        ${subParts ? `<div class="print-banner-sub">${subParts}</div>` : ""}
      </div>
    `;
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 1. INVOICE PRINT & DOWNLOAD
  // ──────────────────────────────────────────────────────────────────────────
  getInvoiceHtml(inv) {
    const comp = this._getHydratedCompany();
    const curr = inv.currency || comp.currency || "INR";
    const fmt = (v) => window.stashState.formatCurrency(v, curr);

    const client = (window.stashState.state.clients || []).find(c => c.id === inv.clientId) || {};
    const clientName = inv.clientName || client.name || "Valued Customer";
    const clientPhone = inv.clientPhone || client.phone || "—";
    const clientAddress = inv.clientAddress || client.address || "Standard Address";
    const clientEmail = inv.clientEmail || client.email || "N/A";
    const clientTaxId = inv.clientTaxId || inv.clientGstin || client.taxId || "Unregistered";

    const invoiceNumber = inv.invoiceNumber || inv.id || "RSP/26-27/0001";
    const rawInvoiceDate = inv.dateIssued || inv.invoiceDate || inv.date || new Date().toISOString().split("T")[0];
    const rawDueDate = inv.dueDate || "Due on Receipt";
    const paymentTerms = inv.paymentTerms || "Net 15";
    const status = (inv.status || "pending").toLowerCase();
    const paymentMode = inv.paymentMode || inv.paymentMethod || inv.mode || (status === 'paid' ? 'Cash' : 'Pending');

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
    const invoiceDate = formatDateStr(rawInvoiceDate);
    const dueDate = rawDueDate === 'Due on Receipt' ? 'Due on Receipt' : formatDateStr(rawDueDate);

    const items = inv.items || [];
    const grandTotal = Number(inv.totalAmount || 0);
    const amountInWords = inv.amountInWords || window.stashState.numberToIndianWords(grandTotal);

    // UPI QR URI & QR URL
    let upiId = (comp.bankDetails && comp.bankDetails.upiId) ? comp.bankDetails.upiId : "";
    if (!upiId && comp.ownerWhatsapp) {
      upiId = `${String(comp.ownerWhatsapp).replace(/[\s\-\+]/g, '')}@upi`;
    } else if (!upiId && comp.phone) {
      upiId = `${String(comp.phone).replace(/[\s\-\+]/g, '')}@upi`;
    }
    const upiUri = upiId ? `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(comp.name || 'Merchant')}&am=${grandTotal.toFixed(2)}&cu=INR&tn=${encodeURIComponent('Invoice ' + invoiceNumber)}` : "";
    const qrUrl = comp.bankDetails?.qrCodeUrl || (upiUri ? `https://api.qrserver.com/v1/create-qr-code/?size=120x120&data=${encodeURIComponent(upiUri)}` : "");

    return `
      <style>
        @page {
          size: A4 portrait;
          margin: 6mm 8mm 6mm 8mm;
        }
        * {
          box-sizing: border-box;
        }
        .printable-invoice-wrapper {
          width: 794px;
          max-width: 100%;
          margin: 0 auto;
          background: #FFFFFF;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Inter', Helvetica, Arial, sans-serif;
          color: #0F172A;
          padding: 16px 20px;
          box-sizing: border-box;
          line-height: 1.4;
        }
        @media print {
          @page {
            size: A4 portrait;
            margin: 6mm 8mm 6mm 8mm;
          }
          html, body {
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
          }
          .printable-invoice-wrapper {
            width: 100% !important;
            max-width: 100% !important;
            margin: 0 !important;
            padding: 0 4px !important;
            box-shadow: none !important;
          }
          .inv-table {
            width: 100% !important;
            table-layout: fixed !important;
            border-collapse: collapse !important;
          }
          .inv-table th, .inv-table td {
            word-break: break-word !important;
            white-space: normal !important;
            overflow: hidden !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .inv-preview-header,
          .inv-meta-grid,
          .inv-table,
          .inv-bottom-section,
          .inv-words-box,
          .inv-footer-box,
          .inv-terms-signatory {
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }
        }
        .inv-preview-header {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          padding-bottom: 12px;
          margin-bottom: 12px;
          border-bottom: 1.5px solid #E2E8F0;
          page-break-inside: avoid;
        }
        .inv-meta-grid {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          margin-bottom: 12px;
          page-break-inside: avoid;
        }
        .inv-table {
          width: 100%;
          table-layout: fixed;
          border-collapse: collapse;
          margin-bottom: 14px;
        }
        .inv-table thead {
          display: table-header-group;
        }
        .inv-table tbody {
          display: table-row-group;
        }
        .inv-table th {
          background: #F1F5F9;
          color: #475569;
          font-size: 11px;
          font-weight: 800;
          text-transform: uppercase;
          letter-spacing: 0.5px;
          padding: 7px 8px;
          border-bottom: 1.5px solid #CBD5E1;
        }
        .inv-table td {
          padding: 6px 8px;
          font-size: 11.5px;
          border-bottom: 1px solid #E2E8F0;
          vertical-align: middle;
        }
        .inv-table tr {
          page-break-inside: avoid !important;
          break-inside: avoid !important;
        }
        .inv-bottom-section {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          margin-bottom: 10px;
          page-break-inside: avoid !important;
          break-inside: avoid !important;
          gap: 16px;
        }
        .inv-words-box {
          font-size: 12px;
          padding: 7px 12px;
          background: #F8FAFC;
          border-left: 3px solid #10B981;
          border-radius: 4px;
          margin: 8px 0 12px 0;
          color: #0F172A;
          page-break-inside: avoid !important;
          break-inside: avoid !important;
        }
        .inv-footer-box {
          display: flex;
          justify-content: space-between;
          align-items: center;
          background: #F8FAFC;
          border: 1px solid #E2E8F0;
          border-radius: 8px;
          padding: 10px 14px;
          margin-bottom: 12px;
          page-break-inside: avoid !important;
          break-inside: avoid !important;
          gap: 14px;
        }
        .inv-terms-signatory {
          display: flex;
          justify-content: space-between;
          align-items: flex-end;
          font-size: 11px;
          color: #64748B;
          page-break-inside: avoid !important;
          break-inside: avoid !important;
          gap: 16px;
        }
        .status-pill {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          padding: 2px 10px;
          border-radius: 9999px;
          font-size: 11px;
          font-weight: 700;
          text-transform: capitalize;
        }
        .status-dot {
          width: 6px;
          height: 6px;
          border-radius: 50%;
          display: inline-block;
        }
        .status-paid { background: #DCFCE7; color: #166534; }
        .status-paid .status-dot { background: #16A34A; }
        .status-pending { background: #FEF3C7; color: #92400E; }
        .status-pending .status-dot { background: #D97706; }
        .status-overdue { background: #FEE2E2; color: #991B1B; }
        .status-overdue .status-dot { background: #DC2626; }
        .status-draft { background: #F1F5F9; color: #475569; }
        .status-draft .status-dot { background: #64748B; }

        @media print {
          @page {
            size: A4 portrait;
            margin: 8mm 10mm 8mm 10mm;
          }
          html, body {
            background: #FFFFFF !important;
            margin: 0 !important;
            padding: 0 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .printable-invoice-wrapper {
            max-width: 100% !important;
            width: 100% !important;
            padding: 0 !important;
            margin: 0 !important;
            border: none !important;
            box-shadow: none !important;
          }
          .inv-preview-header, .inv-meta-grid, .inv-bottom-section, .inv-words-box, .inv-footer-box, .inv-terms-signatory {
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }
          .inv-table thead {
            display: table-header-group !important;
          }
          .inv-table tr {
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }
        }
      </style>

      <div class="printable-invoice-wrapper" id="printable-area">
        <!-- Header Banner -->
        <div class="inv-preview-header">
          <div>
            ${comp.logoUrl ? `
              <div style="margin-bottom: 6px;">
                <img src="${comp.logoUrl}" alt="Business Logo" style="max-height: 48px; max-width: 180px; object-fit: contain;">
              </div>
            ` : `
              <div style="margin-bottom: 6px; display: inline-flex; align-items: center; justify-content: center; width: 44px; height: 44px; border-radius: 50%; background: linear-gradient(135deg, #06B6D4 0%, #3B82F6 100%); color: #FFFFFF; font-size: 20px; font-weight: 900; box-shadow: 0 4px 10px rgba(59,130,246,0.3);">
                ₹
              </div>
            `}
            <div style="font-size: 22px; font-weight: 900; color: #0F172A; letter-spacing: -0.5px;">
              ${comp.name || "StashBook Business"}
            </div>
            ${comp.tagline ? `<div style="font-size: 11.5px; color: #64748B; margin-top: 2px;">${comp.tagline}</div>` : ""}
            <div style="font-size: 11.5px; color: #475569; margin-top: 5px; line-height: 1.45;">
              ${comp.address ? `${comp.address}<br/>` : ""}
              ${comp.email ? `Email: ${comp.email}` : ""} ${comp.phone ? `| Phone: ${comp.phone}` : ""}<br/>
              <strong>Tax ID / GSTIN:</strong> ${comp.taxId || "—"}
            </div>
          </div>
          <div style="text-align: right;">
            <div style="font-size: 26px; font-weight: 900; color: #10B981; text-transform: uppercase;">TAX INVOICE</div>
            <div style="font-size: 14px; font-weight: 700; font-family: monospace; color: #2563EB; margin-top: 3px;">${invoiceNumber}</div>
            <div style="margin-top: 6px;">
              <span class="status-pill status-${status}"><span class="status-dot"></span> ${status}</span>
            </div>
          </div>
        </div>

        <!-- Meta Grid -->
        <div class="inv-meta-grid">
          <div>
            <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #64748B; margin-bottom: 3px;">Billed To:</div>
            <div style="font-size: 14.5px; font-weight: 800; color: #0F172A;">${clientName}</div>
            <div style="font-size: 12px; color: #475569; margin-top: 4px; line-height: 1.4;">
              ${clientAddress ? `${clientAddress}<br/>` : ""}
              ${clientEmail && clientEmail !== 'N/A' ? `Email: ${clientEmail} ` : ""}${clientPhone && clientPhone !== '—' ? `| Phone: ${clientPhone}` : ""}${(clientEmail && clientEmail !== 'N/A') || (clientPhone && clientPhone !== '—') ? '<br/>' : ''}
              <strong>Client Tax ID:</strong> ${clientTaxId}
            </div>
          </div>
          <div style="text-align: right;">
            <table style="margin-left: auto; font-size: 12px; border-collapse: collapse;">
              <tr>
                <td style="padding: 2px 10px; font-weight: 600; color: #64748B;">Date Issued:</td>
                <td style="padding: 2px 0; font-weight: 700;">${invoiceDate}</td>
              </tr>
              <tr>
                <td style="padding: 2px 10px; font-weight: 600; color: #64748B;">Due Date:</td>
                <td style="padding: 2px 0; font-weight: 700; color: ${status === 'overdue' ? '#DC2626' : '#0F172A'};">${dueDate}</td>
              </tr>
              <tr>
                <td style="padding: 2px 10px; font-weight: 600; color: #64748B;">Payment Terms:</td>
                <td style="padding: 2px 0;">${paymentTerms}</td>
              </tr>
              <tr>
                <td style="padding: 2px 10px; font-weight: 600; color: #64748B;">Payment Mode:</td>
                <td style="padding: 2px 0; font-weight: 700; text-transform: uppercase; color: #0F172A;">${paymentMode}</td>
              </tr>
              <tr>
                <td style="padding: 2px 10px; font-weight: 600; color: #64748B;">Payment Status:</td>
                <td style="padding: 2px 0; font-weight: 800; text-transform: uppercase; color: ${status === 'paid' ? '#16A34A' : (status === 'overdue' ? '#DC2626' : '#D97706')};">${status.toUpperCase()}</td>
              </tr>
            </table>
          </div>
        </div>

        <!-- Line Items Table -->
        <table class="inv-table">
          <thead>
            <tr>
              <th style="width: 5%; text-align: center;">#</th>
              <th style="width: 43%;">Item &amp; Description</th>
              <th style="width: 12%; text-align: center;">HSN/SAC</th>
              <th style="width: 10%; text-align: center;">Qty</th>
              <th style="width: 12%; text-align: right;">Rate</th>
              <th style="width: 6%; text-align: center;">Tax</th>
              <th style="width: 12%; text-align: right;">Amount</th>
            </tr>
          </thead>
          <tbody>
            ${items.map((it, idx) => {
              const qty = it.quantity !== undefined ? it.quantity : 1;
              const unit = it.unit || "";
              const price = Number(it.price !== undefined ? it.price : (it.unitPrice || 0));
              const taxRate = it.taxRate !== undefined ? it.taxRate : (it.taxPercent || 0);
              const total = (it.total !== undefined && it.total !== null && !isNaN(it.total) && Number(it.total) > 0)
                ? Number(it.total)
                : Number((qty * price * (1 - (it.discountPercent || 0) / 100)).toFixed(2));
              return `
              <tr>
                <td style="color: #64748B; font-size: 11.5px; text-align: center;">${idx + 1}</td>
                <td style="word-break: break-word;">
                  <div style="font-weight: 700; color: #0F172A; word-break: break-word;">${it.name || it.description || "Item"}</div>
                  ${(it.description && it.description !== it.name) ? `<div style="font-size: 10.5px; color: #64748B; word-break: break-word;">${it.description}</div>` : ""}
                </td>
                <td style="font-family: monospace; font-size: 11px; color: #64748B; text-align: center;">${it.hsnSac || it.hsn_sac || "—"}</td>
                <td style="text-align: center; font-weight: 600; word-break: break-word;">${qty} ${unit}</td>
                <td style="text-align: right;">${fmt(price)}</td>
                <td style="text-align: center; font-size: 11px; color: #64748B;">${taxRate}%</td>
                <td style="text-align: right; font-weight: 700;">${fmt(total)}</td>
              </tr>
              `;
            }).join("") || `<tr><td colspan="7" style="text-align: center; padding: 18px; color: #94A3B8;">No items listed</td></tr>`}
          </tbody>
        </table>

        <!-- Notes & Totals Summary -->
        <div class="inv-bottom-section">
          <div style="max-width: 420px; flex: 1;">
            <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #64748B; margin-bottom: 4px;">Notes &amp; Instructions:</div>
            <div style="font-size: 11.5px; color: #475569; background: #F8FAFC; padding: 8px 12px; border-radius: 6px; border-left: 3px solid #10B981; line-height: 1.45;">
              ${inv.notes || comp.invoiceNotesDefault || "Thank you for your business. Please remit payment via bank transfer or UPI QR."}
            </div>
          </div>
          <div style="width: 310px;">
            <table style="width: 100%; font-size: 12px; border-collapse: collapse;">
              <tr>
                <td style="padding: 4px 0; color: #64748B;">Subtotal:</td>
                <td style="padding: 4px 0; text-align: right; font-weight: 600;">${fmt(inv.subtotal || grandTotal)}</td>
              </tr>
              ${(Number(inv.discountAmount) > 0) ? `
                <tr>
                  <td style="padding: 4px 0; color: #64748B;">Total Discount:</td>
                  <td style="padding: 4px 0; text-align: right; color: #059669; font-weight: 600;">-${fmt(inv.discountAmount)}</td>
                </tr>
              ` : ""}
              <tr>
                <td style="padding: 4px 0; color: #64748B;">Tax Amount:</td>
                <td style="padding: 4px 0; text-align: right; font-weight: 600;">${fmt(inv.taxAmount || 0)}</td>
              </tr>
              <tr style="border-top: 2px solid #E2E8F0; font-size: 14.5px; font-weight: 800; color: #0F172A;">
                <td style="padding: 6px 0;">Total Amount:</td>
                <td style="padding: 6px 0; text-align: right; color: #10B981;">${fmt(grandTotal)}</td>
              </tr>
              ${(Number(inv.amountPaid) > 0) ? `
                <tr>
                  <td style="padding: 3px 0; color: #64748B; font-size: 11.5px;">Amount Paid:</td>
                  <td style="padding: 3px 0; text-align: right; color: #059669; font-weight: 600; font-size: 11.5px;">-${fmt(inv.amountPaid)}</td>
                </tr>
                <tr style="font-weight: 700; color: #DC2626;">
                  <td style="padding: 3px 0;">Balance Due:</td>
                  <td style="padding: 3px 0; text-align: right;">${fmt(inv.balanceDue || 0)}</td>
                </tr>
              ` : ""}
            </table>
          </div>
        </div>

        <!-- Amount in Words -->
        <div class="inv-words-box">
          <strong>Amount in Words:</strong> &nbsp;<span style="font-style: italic; font-weight: 600; color: #1E293B;">${amountInWords}</span>
        </div>

        <!-- Bank & Payment Details + Dynamic UPI QR -->
        <div class="inv-footer-box">
          <div style="font-size: 11px; color: #475569; line-height: 1.5; flex: 1;">
            <strong style="color: #0F172A; text-transform: uppercase;">Bank &amp; Payment Details:</strong><br/>
            ${comp.bankDetails?.upiId ? `<strong>UPI ID:</strong> ${comp.bankDetails.upiId}<br/>` : (comp.ownerWhatsapp ? `<strong>UPI ID:</strong> ${String(comp.ownerWhatsapp).replace(/[\s\-\+]/g, '')}@upi<br/>` : "")}
            ${comp.bankDetails?.upiNumber ? `<strong>GPay / UPI Mobile:</strong> ${comp.bankDetails.upiNumber}<br/>` : ""}
            ${comp.bankDetails?.bankName ? `<strong>Bank:</strong> ${comp.bankDetails.bankName}<br/>` : ""}
            ${comp.bankDetails?.accountNumber ? `<strong>Account No:</strong> ${comp.bankDetails.accountNumber} | <strong>IFSC:</strong> ${comp.bankDetails.ifscOrRouting || '—'}<br/>` : ""}
            ${comp.bankDetails?.paymentInstructions ? `<span style="color:#047857; font-weight:600;">Note: ${comp.bankDetails.paymentInstructions}</span>` : ""}
          </div>
          <div style="text-align: center; border-left: 1px solid #E2E8F0; padding-left: 14px; min-width: 80px;">
            ${qrUrl ? `
              <img src="${qrUrl}" alt="UPI QR" style="width: 64px; height: 64px; object-fit: contain; display: block; margin: 0 auto;">
              <div style="font-size: 9px; font-weight: 700; color: #64748B; margin-top: 3px;">Scan to Pay</div>
            ` : `
              <div style="font-size: 10px; font-weight: 700; color: #64748B;">UPI Payment Accepted</div>
            `}
          </div>
        </div>

        <!-- Terms & Conditions + Authorized Signatory -->
        <div class="inv-terms-signatory">
          <div style="flex: 1; max-width: 480px;">
            <div style="font-weight: 800; color: #0F172A; text-transform: uppercase; margin-bottom: 2px;">Terms &amp; Conditions:</div>
            <div style="white-space: pre-line; line-height: 1.45;">${comp.termsDefault || "1. Goods once sold will not be taken back except for manufacturing defects.\n2. Warranty, if any, is as per manufacturer's terms.\n3. This is a computer generated invoice."}</div>
          </div>
          <div style="text-align: center; width: 170px;">
            <div style="font-family: 'Brush Script MT', cursive, sans-serif; font-size: 20px; color: #2563EB;">StashBook Auth</div>
            <div style="border-top: 1px solid #CBD5E1; margin-top: 4px; padding-top: 4px; font-weight: 700; color: #0F172A;">Authorized Signatory</div>
            <div style="font-size: 9px; color: #64748B; margin-top: 1px;">For ${comp.name || "Business"}</div>
          </div>
        </div>
      </div>
    `;
  }

  printInvoice(invoiceOrId) {
    try {
      const invoices = (window.stashState && window.stashState.state && window.stashState.state.invoices) || [];
      const inv = (typeof invoiceOrId === "object" && invoiceOrId !== null)
        ? invoiceOrId
        : invoices.find(i => String(i.id) === String(invoiceOrId) || String(i.invoiceNumber) === String(invoiceOrId));
      if (!inv) {
        if (window.stashApp) window.stashApp.showToast("Invoice not found.", "error");
        return;
      }
      const html = this.getInvoiceHtml(inv);
      if (!html) throw new Error("Could not format invoice content.");
      this.directPrint(html);
    } catch (err) {
      console.error("printInvoice error:", err);
      if (window.stashApp) window.stashApp.showToast("Print error: " + err.message, "error");
    }
  }

  printInvoiceDirect(invoiceId) {
    this.printInvoice(invoiceId);
  }

  downloadInvoicePdf(invoiceId) {
    try {
      const invoices = (window.stashState && window.stashState.state && window.stashState.state.invoices) || [];
      const inv = invoices.find(i => String(i.id) === String(invoiceId));
      if (!inv) {
        if (window.stashApp) window.stashApp.showToast("Invoice not found.", "error");
        return;
      }
      const filename = `Invoice-${inv.invoiceNumber || inv.id || 'INV'}.pdf`;
      const html = this.getInvoiceHtml(inv);
      const backendUrl = `/api/documents/pdf/invoice/${encodeURIComponent(inv.id || inv.invoiceNumber)}`;
      this.downloadHtmlAsPdf(html, filename, backendUrl, { type: 'invoice', invoice: inv });
    } catch (err) {
      console.error("downloadInvoicePdf error:", err);
      if (window.stashApp) window.stashApp.showToast("Download error: " + err.message, "error");
    }
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 2. QUOTATION & ESTIMATE PRINT & DOWNLOAD
  // ──────────────────────────────────────────────────────────────────────────
  getEstimateHtml(est) {
    const curr = est.currency || window.stashState.state.company.currency;
    const fmt = (v) => window.stashState.formatCurrency(v, curr);

    const client = window.stashState.state.clients.find(c => c.id === est.clientId) || {};
    const comp = this._getHydratedCompany();

    const itemsHtml = (est.items || []).map((it, idx) => {
      const price = it.price !== undefined ? it.price : (it.unitPrice || 0);
      const tax = it.taxRate !== undefined ? it.taxRate : (it.taxPercent || 0);
      const total = it.total !== undefined ? it.total : ((it.quantity || 1) * price);
      return `
      <tr>
        <td style="width: 30px;" class="text-center">${idx + 1}</td>
        <td><strong>${it.name || it.description || "Service / Quote Item"}</strong></td>
        <td class="text-center" style="width: 60px;">${it.quantity || 1}</td>
        <td class="text-right" style="width: 100px;">${fmt(price)}</td>
        <td class="text-right" style="width: 70px;">${tax}%</td>
        <td class="text-right" style="width: 110px; font-weight: 700;">${fmt(total)}</td>
      </tr>
    `;
    }).join("");

    const statusKey = est.status || "draft";
    const statusLabel = { draft: "DRAFT", sent: "SENT", viewed: "VIEWED", accepted: "ACCEPTED", rejected: "REJECTED", expired: "EXPIRED", converted: "CONVERTED" }[statusKey] || statusKey.toUpperCase();

    return `
      ${this._getSharedPrintStyles()}
      <div class="print-doc">
        ${this._renderClientBanner("Quotation to:", est.clientName || client.name || "Valued Customer", client.address, client.phone, client.email, client.taxId)}

        <div class="print-table-wrap">
          <table class="print-table">
            <thead>
              <tr>
                <th class="text-center" style="width: 44px;">SL.</th>
                <th>Item Description</th>
                <th class="text-right" style="width: 100px;">Price</th>
                <th class="text-center" style="width: 60px;">Qty.</th>
                <th class="text-right" style="width: 110px;">Total</th>
              </tr>
            </thead>
            <tbody>
              ${itemsHtml || `<tr><td colspan="5" class="text-center">No quote line items</td></tr>`}
            </tbody>
          </table>
        </div>

        <div class="print-summary-container">
          <div class="print-summary-box">
            <div class="print-summary-row">
              <span>Subtotal:</span>
              <span>${fmt(est.subtotal || 0)}</span>
            </div>
            ${est.discountAmount > 0 ? `
            <div class="print-summary-row" style="color: #059669;">
              <span>Discount:</span>
              <span>-${fmt(est.discountAmount)}</span>
            </div>` : ""}
            <div class="print-summary-row" style="color: #2563eb;">
              <span>Estimated Tax:</span>
              <span>+${fmt(est.taxAmount || 0)}</span>
            </div>
            <div class="print-summary-row total">
              <span>Estimated Grand Total:</span>
              <span>${fmt(est.totalAmount || 0)}</span>
            </div>
          </div>
        </div>

        ${this._renderBankAndSignatory(est.notes, `This quote is valid until ${est.expiryDate || "30 days from date of issue"}. Pricing is subject to standard terms.`)}
      </div>
    `;
  }

  printEstimate(estimateId) {
    const est = window.stashState.state.estimates.find(e => e.id === estimateId);
    if (!est) {
      if (window.stashApp) window.stashApp.showToast("Estimate not found.", "error");
      return;
    }
    const filename = `Quotation-${est.estimateNumber || 'EST'}.pdf`;
    if (this.isMobile()) {
      this.openMobilePrintStudio(this.getEstimateHtml(est), filename, 'quotation', est, false);
    } else {
      this.triggerPrint(this.getEstimateHtml(est), filename);
    }
  }

  downloadEstimatePdf(estimateId) {
    const est = window.stashState.state.estimates.find(e => e.id === estimateId);
    if (!est) {
      if (window.stashApp) window.stashApp.showToast("Estimate not found.", "error");
      return;
    }
    const filename = `Quotation-${est.estimateNumber || 'EST'}.pdf`;
    const backendUrl = `/api/documents/pdf/quotation/${encodeURIComponent(est.id || est.estimateNumber)}`;
    this.downloadHtmlAsPdf(this.getEstimateHtml(est), filename, backendUrl, { type: 'quotation', quotation: est });
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 3. PAYMENT RECEIPT PRINT & DOWNLOAD
  // ──────────────────────────────────────────────────────────────────────────
  getReceiptHtml(pay) {
    const comp = this._getHydratedCompany();
    const curr = pay.currency || comp.currency || 'INR';
    const fmt = (v) => window.stashState.formatCurrency(v, curr);

    const client = window.stashState.state.clients.find(c => c.id === pay.clientId) || {};
    const inv = window.stashState.state.invoices.find(i => i.id === pay.invoiceId || i.invoiceNumber === pay.invoiceNumber);

    const itemsHtml = ((pay.items || (inv && inv.items)) || []).map((it, idx) => {
      const price = it.price !== undefined ? it.price : (it.unitPrice || 0);
      const total = it.total !== undefined ? it.total : ((it.quantity || 1) * price);
      return `
      <tr>
        <td style="width: 30px;" class="text-center">${idx + 1}</td>
        <td><strong>${it.name || it.description || "Item"}</strong></td>
        <td class="text-right" style="width: 100px;">${fmt(price)}</td>
        <td class="text-center" style="width: 60px;">${it.quantity || 1}</td>
        <td class="text-right" style="width: 110px; font-weight: 700;">${fmt(total)}</td>
      </tr>
    `;
    }).join("");

    return `
      ${this._getSharedPrintStyles()}
      <div class="print-doc" style="background: #ffffff !important; background-color: #ffffff !important; box-shadow: none !important;">
        ${this._renderHeader("OFFICIAL PAYMENT RECEIPT", pay.paymentNumber, pay.date, null, "paid", "SETTLED & RECEIVED")}

        ${this._renderClientBanner("Payment Received From:", pay.clientName || "Customer", pay.address, pay.clientPhone, pay.clientEmail)}

        <div style="background: linear-gradient(135deg, #F0F9FF 0%, #E0F2FE 100%); border: 1.5px solid #BFDBFE; border-left: 5px solid #1D4ED8; border-radius: 10px; padding: 18px 20px; text-align: center; margin: 18px 0;">
          <div style="font-size: 11px; text-transform: uppercase; font-weight: 800; color: #1D4ED8; letter-spacing: 0.5px;">Amount Cleared &amp; Acknowledged</div>
          <div style="font-size: 32px; font-weight: 900; color: #1E40AF; margin: 4px 0;">${fmt(pay.amount || 0)}</div>
          <div style="font-size: 11px; color: #0284C7;">Payment successfully credited to ${comp.name} via ${pay.mode || "verified transaction"}.</div>
        </div>

        ${inv ? `
        <div class="print-table-wrap">
          <table class="print-table">
            <thead>
              <tr>
                <th>Invoice Ref</th>
                <th>Invoice Date</th>
                <th class="text-right">Invoice Total</th>
                <th class="text-right">This Payment</th>
                <th class="text-right">Remaining Balance</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><strong>${inv.invoiceNumber}</strong></td>
                <td>${inv.dateIssued}</td>
                <td class="text-right">${fmt(inv.totalAmount)}</td>
                <td class="text-right" style="color: #059669; font-weight: 700;">${fmt(pay.amount)}</td>
                <td class="text-right" style="font-weight: 700; color: ${inv.balanceDue > 0 ? '#dc2626' : '#059669'};">${fmt(inv.balanceDue || 0)}</td>
              </tr>
            </tbody>
          </table>
        </div>` : ""}

        ${this._renderBankAndSignatory("Payment received with thanks. This official receipt confirms full settlement of the cited amount.", "All payments subject to bank clearance realization.")}
      </div>
    `;
  }

  printPaymentReceipt(paymentId) {
    const pay = window.stashState.state.payments.find(p => p.id === paymentId || p.paymentNumber === paymentId);
    if (!pay) {
      if (window.stashApp) window.stashApp.showToast("Payment record not found.", "error");
      return;
    }
    const filename = `Receipt-${pay.paymentNumber || 'REC'}.pdf`;
    if (this.isMobile()) {
      this.openMobilePrintStudio(this.getReceiptHtml(pay), filename, 'payment', pay, false);
    } else {
      this.triggerPrint(this.getReceiptHtml(pay), filename);
    }
  }

  downloadReceiptPdf(paymentId) {
    const pay = window.stashState.state.payments.find(p => p.id === paymentId || p.paymentNumber === paymentId);
    if (!pay) {
      if (window.stashApp) window.stashApp.showToast("Payment record not found.", "error");
      return;
    }
    const filename = `Receipt-${pay.paymentNumber || 'REC'}.pdf`;
    const backendUrl = `/api/documents/pdf/payment/${encodeURIComponent(pay.id || pay.paymentNumber)}`;
    this.downloadHtmlAsPdf(this.getReceiptHtml(pay), filename, backendUrl, { type: 'payment', payment: pay });
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 4. EXPENSE VOUCHER PRINT
  // ──────────────────────────────────────────────────────────────────────────
  printExpense(expenseId) {
    const exp = window.stashState.state.expenses.find(e => e.id === expenseId || e.expenseNumber === expenseId);
    if (!exp) {
      window.stashApp.showToast("Expense record not found.", "error");
      return;
    }

    const curr = window.stashState.state.company.currency;
    const fmt = (v) => window.stashState.formatCurrency(v, curr);
    const comp = window.stashState.state.company;

    const statusKey = exp.status === "paid" ? "paid" : "pending";
    const statusLabel = exp.status === "paid" ? "PAID / CLEARED" : "PENDING APPROVAL";

    const html = `
      ${this._getSharedPrintStyles()}
      <div class="print-doc">
        ${this._renderHeader("EXPENSE DISBURSEMENT VOUCHER", exp.expenseNumber, exp.date, null, statusKey, statusLabel)}

        <div class="print-entity-grid">
          <div class="print-entity-card">
            <div class="print-entity-header">Disbursed By</div>
            <div class="print-entity-name">${comp.name}</div>
            <div class="print-entity-body">
              <div><strong>Entity Tax ID:</strong> ${comp.taxId || "—"}</div>
              <div>${comp.address || ""}</div>
            </div>
          </div>

          <div class="print-entity-card">
            <div class="print-entity-header">Paid To / Payee</div>
            <div class="print-entity-name">${exp.vendorName || "Payee / Vendor"}</div>
            <div class="print-entity-body">
              <div><strong>Expense Category:</strong> ${exp.category || "General"}</div>
              <div><strong>Payment Mode:</strong> ${exp.paymentMode || "Bank Wire"}</div>
              ${exp.reference ? `<div><strong>Ref / Bill Invoice #:</strong> ${exp.reference}</div>` : ""}
            </div>
          </div>
        </div>

        <div class="print-table-wrap">
          <table class="print-table">
            <thead>
              <tr>
                <th>Voucher Item Details</th>
                <th>Category</th>
                <th>Payment Method</th>
                <th class="text-right">Tax / GST (ITC)</th>
                <th class="text-right">Net Outlay Amount</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <strong>${exp.category} Expenditure</strong>
                  ${exp.notes ? `<div style="font-size: 10px; color: #64748b; margin-top: 2px;">${exp.notes}</div>` : ""}
                </td>
                <td>${exp.category}</td>
                <td>${exp.paymentMode || "—"}</td>
                <td class="text-right">${exp.taxAmount > 0 ? fmt(exp.taxAmount) : "—"}</td>
                <td class="text-right" style="font-weight: 800; color: #dc2626; font-size: 13px;">${fmt(exp.amount || 0)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="print-summary-container">
          <div class="print-summary-box">
            <div class="print-summary-row">
              <span>Gross Expense:</span>
              <span>${fmt(exp.amount || 0)}</span>
            </div>
            ${exp.taxAmount > 0 ? `
            <div class="print-summary-row" style="color: #2563eb;">
              <span>Input Tax Credit (ITC):</span>
              <span>${fmt(exp.taxAmount)}</span>
            </div>` : ""}
            <div class="print-summary-row total">
              <span>Total Disbursed:</span>
              <span>${fmt(exp.amount || 0)}</span>
            </div>
          </div>
        </div>

        <div class="print-footer-grid">
          <div class="print-terms-card">
            <div class="print-terms-title">Accounting Verification Note</div>
            <div style="font-size: 10px; line-height: 1.4;">
              Expense verified against internal procurement authority. Vouched under commercial double-entry ledger in compliance with standard auditing guidelines.
            </div>
            ${exp.reference ? `<div style="margin-top: 4px;">Original Vendor Reference: <strong>${exp.reference}</strong></div>` : ""}
          </div>
          <div class="print-signatory-box">
            <div style="font-size: 10px; font-weight: 700; color: #475569;">Approving Authority</div>
            <div>
              <div class="print-sign-line"></div>
              <div style="font-size: 10px; font-weight: 700;">Financial Controller</div>
            </div>
          </div>
        </div>

        <div class="print-doc-footer">
          <span>StashBook Accounting Suite • Internal Expenditure Voucher</span>
          <span>Printed on: ${new Date().toLocaleString()}</span>
        </div>
      </div>
    `;

    const filename = `Expense-${exp.expenseNumber || 'EXP'}.pdf`;
    if (this.isMobile()) {
      this.openMobilePrintStudio(html, filename, 'expense', exp, false);
    } else {
      this.triggerPrint(html, filename);
    }
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 5. VENDOR BILL PRINT
  // ──────────────────────────────────────────────────────────────────────────
  getVendorBillHtml(bill) {
    const comp = this._getHydratedCompany();
    const curr = bill.currency || comp.currency || 'INR';
    const fmt = (v) => window.stashState.formatCurrency(v, curr);
    const vendor = (window.stashState.state.clients || []).find(c => c.id === bill.vendorId) || {};

    const statusMap = { paid: { k: "paid", l: "PAID IN FULL" }, partially_paid: { k: "partial", l: "PARTIALLY PAID" }, overdue: { k: "overdue", l: "OVERDUE" }, pending: { k: "pending", l: "PENDING SETTLEMENT" } };
    const st = statusMap[bill.status] || { k: "pending", l: (bill.status || "").toUpperCase() };

    const itemsHtml = (bill.items || []).map((it, idx) => {
      const price = it.unitPrice !== undefined ? it.unitPrice : (it.price || it.rate || 0);
      const total = it.total !== undefined ? it.total : ((it.quantity || 1) * price);
      return `
      <tr>
        <td class="text-center" style="width: 44px;">${idx + 1}</td>
        <td><strong>${it.description || it.name || "Supply / Service"}</strong></td>
        <td class="text-center" style="width: 60px;">${it.quantity || 1}</td>
        <td class="text-right" style="width: 100px;">${fmt(price)}</td>
        <td class="text-right" style="width: 110px; font-weight: 700;">${fmt(total)}</td>
      </tr>
    `;
    }).join("");

    return `
      ${this._getSharedPrintStyles()}
      <div class="print-doc" style="background: #ffffff !important; background-color: #ffffff !important; box-shadow: none !important;">
        ${this._renderHeader("VENDOR BILL / ACCOUNTS PAYABLE", bill.billNumber, bill.billDate, bill.dueDate, st.k, st.l)}

        ${this._renderClientBanner("Vendor / Supplier:", bill.vendorName || vendor.name || "Valued Supplier", vendor.address, vendor.phone, vendor.email, vendor.taxId)}

        <div class="print-table-wrap">
          <table class="print-table">
            <thead>
              <tr>
                <th class="text-center" style="width: 44px;">SL.</th>
                <th>Supplied Items &amp; Services Description</th>
                <th class="text-center" style="width: 60px;">Qty.</th>
                <th class="text-right" style="width: 100px;">Unit Rate</th>
                <th class="text-right" style="width: 110px;">Total</th>
              </tr>
            </thead>
            <tbody>
              ${itemsHtml || `<tr><td colspan="5" class="text-center">No line items</td></tr>`}
            </tbody>
          </table>
        </div>

        <div class="print-summary-container">
          <div class="print-summary-box">
            <div class="print-summary-row">
              <span>Subtotal:</span>
              <span>${fmt(bill.subtotal || 0)}</span>
            </div>
            ${bill.discountAmount > 0 ? `
            <div class="print-summary-row" style="color: #059669;">
              <span>Discount (${bill.discountPercent || 0}%):</span>
              <span>-${fmt(bill.discountAmount)}</span>
            </div>` : ""}
            ${bill.taxAmount > 0 ? `
            <div class="print-summary-row" style="color: #2563eb;">
              <span>Tax (${bill.taxPercent || 0}%):</span>
              <span>+${fmt(bill.taxAmount)}</span>
            </div>` : ""}
            <div class="print-summary-row total">
              <span>Total Bill Amount:</span>
              <span>${fmt(bill.totalAmount || 0)}</span>
            </div>
            <div class="print-summary-row paid">
              <span>Disbursed / Paid:</span>
              <span>${fmt(bill.amountPaid || 0)}</span>
            </div>
            <div class="print-summary-row due">
              <span>Outstanding Payable:</span>
              <span>${fmt(bill.balanceDue !== undefined ? bill.balanceDue : (bill.totalAmount - (bill.amountPaid || 0)))}</span>
            </div>
          </div>
        </div>

        ${this._renderBankAndSignatory(bill.notes, "Payment due on or before specified due date. Recorded under Accounts Payable liability ledger.")}
      </div>
    `;
  }

  printVendorBill(billId) {
    const bill = (window.stashState.state.vendorBills || []).find(b => b.id === billId || b.billNumber === billId);
    if (!bill) {
      window.stashApp.showToast("Vendor bill not found.", "error");
      return;
    }
    const html = this.getVendorBillHtml(bill);
    const filename = `VendorBill-${bill.billNumber || 'BILL'}.pdf`;
    if (this.isMobile()) {
      this.openMobilePrintStudio(html, filename, 'vendor_bill', bill, false);
    } else {
      this.triggerPrint(html, filename);
    }
  }

  downloadVendorBillPdf(billId) {
    const bill = (window.stashState.state.vendorBills || []).find(b => b.id === billId || b.billNumber === billId);
    if (!bill) {
      if (window.stashApp) window.stashApp.showToast("Vendor bill not found.", "error");
      return;
    }
    const filename = `VendorBill-${bill.billNumber || 'BILL'}.pdf`;
    const backendUrl = `/api/documents/pdf/vendor_bill/${encodeURIComponent(bill.id || bill.billNumber)}`;
    this.downloadHtmlAsPdf(this.getVendorBillHtml(bill), filename, backendUrl, { type: 'vendor_bill', vendorBill: bill });
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 6. CUSTOMER STATEMENT / LEDGER PRINT
  // ──────────────────────────────────────────────────────────────────────────
  printCustomerStatement(customerId) {
    const cust = window.stashState.state.clients.find(c => c.id === customerId);
    if (!cust) {
      window.stashApp.showToast("Customer record not found.", "error");
      return;
    }

    const curr = window.stashState.state.company.currency;
    const fmt = (v) => window.stashState.formatCurrency(v, curr);
    const comp = window.stashState.state.company;

    // Collect transactions: Invoices and Payments
    const txs = [];
    (window.stashState.state.invoices || []).filter(i => i.clientId === cust.id).forEach(inv => {
      txs.push({
        date: inv.dateIssued,
        type: "INVOICE",
        ref: inv.invoiceNumber,
        desc: `Sales Invoice ${inv.invoiceNumber}`,
        debit: Number(inv.totalAmount || 0),
        credit: 0
      });
    });

    (window.stashState.state.payments || []).filter(p => p.clientId === cust.id || p.clientName === cust.name).forEach(pay => {
      txs.push({
        date: pay.date,
        type: "PAYMENT",
        ref: pay.paymentNumber,
        desc: `Payment Receipt (${pay.mode || "Bank"}) - Ref: ${pay.invoiceNumber || ""}`,
        debit: 0,
        credit: Number(pay.amount || 0)
      });
    });

    txs.sort((a, b) => (a.date || "").localeCompare(b.date || ""));

    let runningBal = Number(cust.openingBalance || 0);
    let totalBilled = 0;
    let totalPaid = 0;

    const rowsHtml = txs.map((tx, idx) => {
      totalBilled += tx.debit;
      totalPaid += tx.credit;
      runningBal = runningBal + tx.debit - tx.credit;
      return `
        <tr>
          <td>${tx.date || "—"}</td>
          <td><span style="font-weight:700;color:${tx.type === 'INVOICE' ? 'var(--sb-blue-primary)' : '#059669'};">${tx.type}</span></td>
          <td style="font-family:monospace;font-weight:600;">${tx.ref}</td>
          <td>${tx.desc}</td>
          <td class="text-right" style="font-weight:600;">${tx.debit > 0 ? fmt(tx.debit) : "—"}</td>
          <td class="text-right" style="font-weight:600;color:#059669;">${tx.credit > 0 ? fmt(tx.credit) : "—"}</td>
          <td class="text-right" style="font-weight:700;color:${runningBal > 0 ? '#dc2626' : '#059669'};">${fmt(runningBal)}</td>
        </tr>
      `;
    }).join("");

    const html = `
      ${this._getSharedPrintStyles()}
      <div class="print-doc">
        ${this._renderHeader("CUSTOMER STATEMENT OF ACCOUNT", cust.id, new Date().toISOString().split("T")[0], null, runningBal > 0 ? "overdue" : "paid", runningBal > 0 ? "OUTSTANDING BALANCE" : "ACCOUNT CLEAR")}

        <div class="print-entity-grid">
          <div class="print-entity-card">
            <div class="print-entity-header">Account Details For Customer</div>
            <div class="print-entity-name">${cust.name}</div>
            <div class="print-entity-body">
              <div>Contact Person: <strong>${cust.contactPerson || "—"}</strong></div>
              <div>${cust.address || "Address on file"}</div>
              <div><strong>GSTIN / Tax ID:</strong> ${cust.taxId || "Unregistered"}</div>
              <div>${cust.email ? `Email: ${cust.email}` : ""} ${cust.phone ? `• Tel: ${cust.phone}` : ""}</div>
            </div>
          </div>

          <div class="print-entity-card">
            <div class="print-entity-header">Issuer / Accounts Receivable Desk</div>
            <div class="print-entity-name">${comp.name}</div>
            <div class="print-entity-body">
              <div>${comp.address || ""}</div>
              <div><strong>Tax ID:</strong> ${comp.taxId || "—"}</div>
              <div>Statement Generated: <strong>${new Date().toLocaleDateString()}</strong></div>
            </div>
          </div>
        </div>

        <div class="print-statement-kpi-grid">
          <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 12px;">
            <div style="font-size: 9.5px; font-weight: 700; color: #64748b; text-transform: uppercase;">Opening Balance</div>
            <div style="font-size: 16px; font-weight: 800; color: #0f172a;">${fmt(cust.openingBalance || 0)}</div>
          </div>
          <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 12px;">
            <div style="font-size: 9.5px; font-weight: 700; color: #64748b; text-transform: uppercase;">Total Invoiced</div>
            <div style="font-size: 16px; font-weight: 800; color: #2563eb;">${fmt(totalBilled)}</div>
          </div>
          <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 12px;">
            <div style="font-size: 9.5px; font-weight: 700; color: #64748b; text-transform: uppercase;">Total Received</div>
            <div style="font-size: 16px; font-weight: 800; color: #059669;">${fmt(totalPaid)}</div>
          </div>
          <div style="background: ${runningBal > 0 ? '#fef2f2' : '#f0fdf4'}; border: 1px solid ${runningBal > 0 ? '#fca5a5' : '#86efac'}; border-radius: 8px; padding: 10px 12px;">
            <div style="font-size: 9.5px; font-weight: 700; color: ${runningBal > 0 ? '#b91c1c' : '#15803d'}; text-transform: uppercase;">Net Outstanding Due</div>
            <div style="font-size: 16px; font-weight: 800; color: ${runningBal > 0 ? '#dc2626' : '#059669'};">${fmt(runningBal)}</div>
          </div>
        </div>

        <div class="print-table-wrap">
          <table class="print-table">
            <thead>
              <tr>
                <th style="width: 75px;">Date</th>
                <th style="width: 80px;">Type</th>
                <th style="width: 100px;">Reference #</th>
                <th>Transaction Particulars</th>
                <th class="text-right" style="width: 90px;">Debit (Dr)</th>
                <th class="text-right" style="width: 90px;">Credit (Cr)</th>
                <th class="text-right" style="width: 100px;">Balance</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml || `<tr><td colspan="7" class="text-center">No transaction records found for this account.</td></tr>`}
            </tbody>
          </table>
        </div>

        ${this._renderBankAndSignatory("Please verify this Statement of Account. If any discrepancies are noted, notify our accounts department within 7 business days.", "Remit all outstanding dues promptly using the banking details above.")}
      </div>
    `;

    this.triggerPrint(html, `Statement-${(cust.name || 'Customer').replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`);
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 7. VENDOR STATEMENT / LEDGER PRINT
  // ──────────────────────────────────────────────────────────────────────────
  printVendorStatement(vendorId) {
    const vend = (window.stashState.state.vendors || []).find(v => v.id === vendorId) ||
                 (window.stashState.state.clients || []).find(c => c.id === vendorId);
    if (!vend) {
      window.stashApp.showToast("Vendor record not found.", "error");
      return;
    }

    const curr = window.stashState.state.company.currency;
    const fmt = (v) => window.stashState.formatCurrency(v, curr);
    const comp = window.stashState.state.company;

    const bills = (window.stashState.state.vendorBills || []).filter(b => b.vendorId === vend.id);

    let totalBilled = 0;
    let totalPaid = 0;
    let totalBalance = 0;

    const rowsHtml = bills.map(b => {
      totalBilled += Number(b.totalAmount || 0);
      totalPaid += Number(b.amountPaid || 0);
      totalBalance += Number(b.balanceDue || 0);
      return `
        <tr>
          <td>${b.billDate || "—"}</td>
          <td><strong>${b.billNumber}</strong></td>
          <td>${b.dueDate || "—"}</td>
          <td>${b.status ? b.status.toUpperCase() : "PENDING"}</td>
          <td class="text-right">${fmt(b.totalAmount || 0)}</td>
          <td class="text-right" style="color: #059669;">${fmt(b.amountPaid || 0)}</td>
          <td class="text-right" style="font-weight: 700; color: ${b.balanceDue > 0 ? '#dc2626' : '#059669'};">${fmt(b.balanceDue || 0)}</td>
        </tr>
      `;
    }).join("");

    const html = `
      ${this._getSharedPrintStyles()}
      <div class="print-doc">
        ${this._renderHeader("VENDOR STATEMENT / ACCOUNTS PAYABLE LEDGER", vend.id, new Date().toISOString().split("T")[0], null, totalBalance > 0 ? "overdue" : "paid", totalBalance > 0 ? "PAYABLES PENDING" : "PAYABLES CLEARED")}

        <div class="print-entity-grid">
          <div class="print-entity-card">
            <div class="print-entity-header">Vendor / Supplier Details</div>
            <div class="print-entity-name">${vend.name}</div>
            <div class="print-entity-body">
              <div>Contact Person: <strong>${vend.contactPerson || "—"}</strong></div>
              <div>${vend.address || "Supplier address on file"}</div>
              <div><strong>Tax ID / GSTIN:</strong> ${vend.taxId || "—"}</div>
              <div>${vend.email ? `Email: ${vend.email}` : ""} ${vend.phone ? `• Tel: ${vend.phone}` : ""}</div>
            </div>
          </div>

          <div class="print-entity-card">
            <div class="print-entity-header">Buyer / Accounts Payable Desk</div>
            <div class="print-entity-name">${comp.name}</div>
            <div class="print-entity-body">
              <div>${comp.address || ""}</div>
              <div><strong>Tax ID:</strong> ${comp.taxId || "—"}</div>
              <div>Statement Generated: <strong>${new Date().toLocaleDateString()}</strong></div>
            </div>
          </div>
        </div>

        <div class="print-statement-kpi-grid" style="grid-template-columns: repeat(3, 1fr);">
          <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 14px;">
            <div style="font-size: 9.5px; font-weight: 700; color: #64748b; text-transform: uppercase;">Total Bills Rendered</div>
            <div style="font-size: 18px; font-weight: 800; color: #0f172a;">${fmt(totalBilled)}</div>
          </div>
          <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 14px;">
            <div style="font-size: 9.5px; font-weight: 700; color: #64748b; text-transform: uppercase;">Disbursements Made</div>
            <div style="font-size: 18px; font-weight: 800; color: #059669;">${fmt(totalPaid)}</div>
          </div>
          <div style="background: ${totalBalance > 0 ? '#fef2f2' : '#f0fdf4'}; border: 1px solid ${totalBalance > 0 ? '#fca5a5' : '#86efac'}; border-radius: 8px; padding: 10px 14px;">
            <div style="font-size: 9.5px; font-weight: 700; color: ${totalBalance > 0 ? '#b91c1c' : '#15803d'}; text-transform: uppercase;">Current Balance Payable</div>
            <div style="font-size: 18px; font-weight: 800; color: ${totalBalance > 0 ? '#dc2626' : '#059669'};">${fmt(totalBalance)}</div>
          </div>
        </div>

        <div class="print-table-wrap">
          <table class="print-table">
            <thead>
              <tr>
                <th>Bill Date</th>
                <th>Bill #</th>
                <th>Due Date</th>
                <th>Status</th>
                <th class="text-right">Bill Total</th>
                <th class="text-right">Paid Amount</th>
                <th class="text-right">Balance Due</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml || `<tr><td colspan="7" class="text-center">No bills recorded for this supplier.</td></tr>`}
            </tbody>
          </table>
        </div>

        ${this._renderBankAndSignatory("Statement reflects confirmed vendor ledger transactions recorded in Accounts Payable.", "All accounts payable disbursements processed under standard commercial terms.")}
      </div>
    `;

    this.triggerPrint(html, `VendorStatement-${(vend.name || 'Vendor').replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`);
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 8. FINANCIAL REPORT PRINT
  // ──────────────────────────────────────────────────────────────────────────
  printReport(reportType) {
    const tab = reportType || (window.reportsStudio ? window.reportsStudio.currentReportTab : "pnl");
    const comp = this._getHydratedCompany();
    const curr = comp.currency || 'INR';
    const fmt = (v) => window.stashState.formatCurrency(v, curr);

    const range = window.reportsStudio ? window.reportsStudio.dateRange : "all";
    const rangeLabels = { all: "All Time", this_month: "This Month", last_month: "Last Month", this_year: "This Financial Year" };
    const periodLabel = rangeLabels[range] || range.replace("_", " ").toUpperCase();

    let title = "FINANCIAL STATEMENT";
    let bodyHtml = "";

    const { invoices, expenses, payments } = window.reportsStudio ? window.reportsStudio.getFilteredData() : {
      invoices: window.stashState.state.invoices,
      expenses: window.stashState.state.expenses,
      payments: window.stashState.state.payments
    };

    if (tab === "pnl") {
      title = "PROFIT & LOSS STATEMENT (INCOME STATEMENT)";
      let totalSales = 0, clearedRev = 0;
      invoices.forEach(i => { totalSales += Number(i.totalAmount || 0); if (i.status === "paid") clearedRev += Number(i.totalAmount || 0); });

      const expCat = {};
      let totalExp = 0;
      expenses.forEach(e => {
        const amt = Number(e.amount || 0);
        totalExp += amt;
        expCat[e.category || "General"] = (expCat[e.category || "General"] || 0) + amt;
      });

      const netProfit = totalSales - totalExp;
      const margin = totalSales > 0 ? ((netProfit / totalSales) * 100).toFixed(1) : 0;

      bodyHtml = `
        <div class="print-report-kpi-grid print-pnl-kpi-grid print-kpi-grid-3" style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-bottom: 20px;">
          <div class="print-kpi-card" style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; min-width: 0; box-sizing: border-box;">
            <div class="print-kpi-label" style="font-size: 10px; font-weight: 700; color: #64748b; text-transform: uppercase; margin-bottom: 4px;">Total Revenue (Invoiced)</div>
            <div class="print-kpi-value" style="font-size: 20px; font-weight: 800; color: #059669; word-break: break-word;">${fmt(totalSales)}</div>
          </div>
          <div class="print-kpi-card" style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; min-width: 0; box-sizing: border-box;">
            <div class="print-kpi-label" style="font-size: 10px; font-weight: 700; color: #64748b; text-transform: uppercase; margin-bottom: 4px;">Operating Expenses</div>
            <div class="print-kpi-value" style="font-size: 20px; font-weight: 800; color: #dc2626; word-break: break-word;">${fmt(totalExp)}</div>
          </div>
          <div class="print-kpi-card" style="background: ${netProfit >= 0 ? '#f0fdf4' : '#fef2f2'}; border: 1px solid ${netProfit >= 0 ? '#86efac' : '#fca5a5'}; border-radius: 8px; padding: 12px; min-width: 0; box-sizing: border-box;">
            <div class="print-kpi-label" style="font-size: 10px; font-weight: 700; color: ${netProfit >= 0 ? '#15803d' : '#b91c1c'}; text-transform: uppercase; margin-bottom: 4px;">Net Profit (${margin}%)</div>
            <div class="print-kpi-value" style="font-size: 20px; font-weight: 800; color: ${netProfit >= 0 ? '#059669' : '#dc2626'}; word-break: break-word;">${fmt(netProfit)}</div>
          </div>
        </div>

        <h3 style="font-size: 13px; font-weight: 700; margin-bottom: 8px; color: #047857;">Expense Breakdown by Cost Category</h3>
        <div class="print-table-wrap" style="width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch; margin-bottom: 16px;">
          <table class="print-table">
            <thead>
              <tr>
                <th>Cost Center / Category</th>
                <th class="text-right">% of Total Outlay</th>
                <th class="text-right">Total Expenditure</th>
              </tr>
            </thead>
            <tbody>
              ${Object.entries(expCat).map(([c, a]) => `
                <tr>
                  <td><strong>${c}</strong></td>
                  <td class="text-right">${totalExp > 0 ? ((a / totalExp) * 100).toFixed(1) : 0}%</td>
                  <td class="text-right" style="font-weight: 700; color: #dc2626;">${fmt(a)}</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      `;
    } else if (tab === "balance_sheet") {
      title = "BALANCE SHEET STATEMENT";
      let receivables = 0;
      invoices.forEach(i => { if (i.status !== "paid") receivables += Number(i.balanceDue !== undefined ? i.balanceDue : (i.totalAmount - (i.amountPaid || 0))); });
      let inventoryVal = 0;
      (window.stashState.state.items || []).forEach(it => { inventoryVal += Number((it.stock || 0) * (it.purchasePrice || (it.sellingPrice * 0.7))); });

      let payables = 0;
      (window.stashState.state.vendorBills || []).forEach(b => { if (b.status !== "paid") payables += Number(b.balanceDue || 0); });

      const totalAssets = receivables + inventoryVal;
      const totalLiabilities = payables;
      const equity = totalAssets - totalLiabilities;

      bodyHtml = `
        <div class="print-balance-sheet-grid" style="display: grid; grid-template-columns: 1fr 1fr; gap: 20px;">
          <div>
            <h3 style="font-size: 13px; font-weight: 700; color: #059669; border-bottom: 1.5px solid #059669; padding-bottom: 4px;">Assets</h3>
            <div class="print-table-wrap" style="width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch;">
              <table class="print-table">
                <tbody>
                  <tr><td>Accounts Receivable (Pending Invoices)</td><td class="text-right" style="font-weight:700;">${fmt(receivables)}</td></tr>
                  <tr><td>Inventory Valuation at Cost</td><td class="text-right" style="font-weight:700;">${fmt(inventoryVal)}</td></tr>
                  <tr style="background:#ecfdf5;font-weight:800;"><td>Total Current Assets</td><td class="text-right">${fmt(totalAssets)}</td></tr>
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <h3 style="font-size: 13px; font-weight: 700; color: #dc2626; border-bottom: 1.5px solid #dc2626; padding-bottom: 4px;">Liabilities & Equity</h3>
            <div class="print-table-wrap" style="width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch;">
              <table class="print-table">
                <tbody>
                  <tr><td>Accounts Payable (Vendor Bills)</td><td class="text-right" style="font-weight:700;">${fmt(payables)}</td></tr>
                  <tr style="background:#fef2f2;font-weight:800;"><td>Total Liabilities</td><td class="text-right">${fmt(totalLiabilities)}</td></tr>
                  <tr><td>Owner's Equity & Retained Earnings</td><td class="text-right" style="font-weight:700;">${fmt(equity)}</td></tr>
                  <tr style="background:#f8fafc;font-weight:800;"><td>Total Liabilities & Equity</td><td class="text-right">${fmt(totalLiabilities + equity)}</td></tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;
    } else if (tab === "tax") {
      title = "TAX & GST SUMMARY STATEMENT (GSTR-1 READY)";
      let taxableSales = 0, taxCollected = 0;
      invoices.forEach(i => { taxableSales += Number(i.subtotal || 0); taxCollected += Number(i.taxAmount || 0); });

      let taxPaidITC = 0;
      expenses.forEach(e => { taxPaidITC += Number(e.taxAmount || 0); });
      (window.stashState.state.vendorBills || []).forEach(b => { taxPaidITC += Number(b.taxAmount || 0); });

      const netTax = taxCollected - taxPaidITC;

      bodyHtml = `
        <div class="print-report-kpi-grid print-tax-kpi-grid print-kpi-grid-3" style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-bottom: 20px;">
          <div class="print-kpi-card" style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; min-width: 0; box-sizing: border-box;">
            <div class="print-kpi-label" style="font-size: 10px; font-weight: 700; color: #64748b; text-transform: uppercase; margin-bottom: 4px;">Output Tax Collected (Sales)</div>
            <div class="print-kpi-value" style="font-size: 20px; font-weight: 800; color: #2563eb; word-break: break-word;">${fmt(taxCollected)}</div>
          </div>
          <div class="print-kpi-card" style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; min-width: 0; box-sizing: border-box;">
            <div class="print-kpi-label" style="font-size: 10px; font-weight: 700; color: #64748b; text-transform: uppercase; margin-bottom: 4px;">Input Tax Credit (ITC Paid)</div>
            <div class="print-kpi-value" style="font-size: 20px; font-weight: 800; color: #059669; word-break: break-word;">${fmt(taxPaidITC)}</div>
          </div>
          <div class="print-kpi-card" style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; min-width: 0; box-sizing: border-box;">
            <div class="print-kpi-label" style="font-size: 10px; font-weight: 700; color: #64748b; text-transform: uppercase; margin-bottom: 4px;">Net Tax Payable to Govt.</div>
            <div class="print-kpi-value" style="font-size: 20px; font-weight: 800; color: ${netTax > 0 ? '#dc2626' : '#059669'}; word-break: break-word;">${fmt(netTax)}</div>
          </div>
        </div>

        <div class="print-table-wrap" style="width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch; margin-bottom: 16px;">
          <table class="print-table">
            <thead>
              <tr>
                <th>Invoice #</th>
                <th>Customer</th>
                <th>Date</th>
                <th>Tax ID / GSTIN</th>
                <th class="text-right">Taxable Value</th>
                <th class="text-right">Tax Collected</th>
              </tr>
            </thead>
            <tbody>
              ${invoices.slice(0, 30).map(i => `
                <tr>
                  <td><strong>${i.invoiceNumber}</strong></td>
                  <td>${i.clientName}</td>
                  <td>${i.dateIssued}</td>
                  <td style="font-family: monospace;">${i.clientTaxId || "Unregistered"}</td>
                  <td class="text-right">${fmt(i.subtotal || 0)}</td>
                  <td class="text-right" style="font-weight: 700; color: #2563eb;">${fmt(i.taxAmount || 0)}</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      `;
    } else {
      // Default report rendering
      const displayArea = document.getElementById("report-display-area");
      bodyHtml = displayArea ? displayArea.innerHTML : `<div style="padding: 20px; text-align: center;">Financial report data</div>`;
    }

    const logoHtml = comp.logoUrl
      ? `<img src="${comp.logoUrl}" alt="${comp.name || 'Company Logo'}" class="print-logo-img print-dp-round" style="width: 58px !important; height: 58px !important; min-width: 58px !important; min-height: 58px !important; border-radius: 50% !important; object-fit: cover !important; aspect-ratio: 1 / 1 !important; border: 2px solid #2563EB !important; display: block !important; overflow: hidden !important; background: #ffffff !important;">`
      : `<div class="print-logo-box" style="width: 54px !important; height: 54px !important; min-width: 54px !important; min-height: 54px !important; border-radius: 50% !important; aspect-ratio: 1 / 1 !important;">${(comp.name || "SB").substring(0, 2).toUpperCase()}</div>`;

    const html = `
      ${this._getSharedPrintStyles()}
      <div class="print-doc">
        <div class="print-top-accent"></div>
        <div class="print-header">
          <div class="print-brand">
            ${logoHtml}
            <div>
              <div class="print-company-name">${comp.name || "StashBook Business"}</div>
              <div class="print-company-tagline">Financial Intelligence & Reporting</div>
            </div>
          </div>
          <div class="print-company-info">
            <div><strong>Entity Tax ID:</strong> ${comp.taxId || "—"}</div>
            <div><strong>Audit Currency:</strong> ${curr}</div>
            <div>Generated: <strong>${new Date().toLocaleString()}</strong></div>
          </div>
        </div>

        <div class="print-doc-banner">
          <div class="print-doc-title">${title}</div>
          <div class="print-meta-grid">
            <div class="print-meta-item">
              <span class="print-meta-label">Audit Period</span>
              <span class="print-meta-value">${periodLabel}</span>
            </div>
          </div>
        </div>

        ${bodyHtml}

        <div class="print-footer-grid" style="margin-top: 24px;">
          <div class="print-terms-card">
            <div class="print-terms-title">Report Governance Certification</div>
            <div style="font-size: 10px; line-height: 1.4;">
              Generated from double-entry accounting records stored within StashBook. Data reconciled with cleared vouchers and accounts ledger.
            </div>
          </div>
          <div class="print-signatory-box">
            <div style="font-size: 10px; font-weight: 700; color: #475569;">Prepared & Certified By</div>
            <div>
              <div class="print-sign-line"></div>
              <div style="font-size: 10px; font-weight: 700;">Head of Accounts & Audit</div>
            </div>
          </div>
        </div>

        <div class="print-doc-footer">
          <span>StashBook Financial Reporting Engine • Confidential Document</span>
          <span>Timestamp: ${new Date().toISOString()}</span>
        </div>
      </div>
    `;

    this.triggerPrint(html, `FinancialReport-${tab}.pdf`);
  }
}

window.printStudio = new PrintStudio();
window.generateHighFidelityPdfBase64 = (html, filename) => window.printStudio.generateHighFidelityPdfBase64(html, filename);

window.addEventListener("beforeprint", () => {
  const mount = document.getElementById("print-mount");
  if (mount && (!mount.innerHTML || !mount.innerHTML.trim())) {
    const previewContent = document.querySelector("#invoice-preview-content .printable-invoice-wrapper") || 
                           document.querySelector("#quote-preview-modal-body .print-doc") ||
                           document.querySelector("#vb-view-content .print-doc");
    if (previewContent) {
      mount.innerHTML = previewContent.outerHTML;
      mount.style.display = "block";
    }
  }
});
