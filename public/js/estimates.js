/**
 * StashBook Estimates & Commercial Quotations Module
 * Supports:
 * - Full Status Lifecycle: Draft, Sent, Viewed, Accepted, Rejected, Expired, Converted to Invoice
 * - Expiration auto-detection
 * - Instant customer Accept / Reject proposal actions
 * - 1-Click Conversion to live Invoice with bidirectional linking & duplicate guard
 * - Integrated Preview Modal & Quotation Sharing Studio
 */

class EstimatesStudio {
  constructor() {
    this.searchQuery = "";
    this.currentPreviewEstimateId = null;
    this.convertingIds = new Set();
    this.editingEstimateId = null;
  }

  init() {
    this.renderEstimateList();
  }

  renderEstimateList() {
    const tbody = document.getElementById("estimates-table-body");
    const countBadge = document.getElementById("nav-estimates-count");
    if (!tbody) return;

    let estimates = window.stashState.state.estimates;
    if (countBadge) {
      countBadge.textContent = estimates.length;
    }

    // Auto-check expiration for proposals past their validity date
    const todayStr = new Date().toISOString().split("T")[0];
    let stateChanged = false;
    estimates.forEach(est => {
      if (est.status !== "accepted" && est.status !== "converted" && est.status !== "rejected") {
        if (est.validUntil && est.validUntil < todayStr && est.status !== "expired") {
          est.status = "expired";
          stateChanged = true;
        }
      }
    });
    if (stateChanged && window.stashState) {
      window.stashState.saveState();
    }

    if (estimates.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="7" style="text-align: center; padding: 40px; color: var(--sb-text-muted);">
            <div style="font-size: 32px; margin-bottom: 8px;">📝</div>
            <div style="font-weight: 600; font-size: 15px;">No quotations found</div>
            <div style="font-size: 12.5px; margin-top: 4px;">Click "+ Create Estimate" to send a price proposal.</div>
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = estimates.map(est => {
      const currency = est.currency || window.stashState.state.company.currency;
      const isExpired = est.status === "expired";
      const isAccepted = est.status === "accepted";
      const isConverted = est.status === "converted";
      const isDraft = est.status === "draft";
      const isSentOrViewed = est.status === "sent" || est.status === "viewed";
      const isRejected = est.status === "rejected";

      // Status pill formatting
      const statusLabel = est.status === "converted" ? "Converted" : est.status.charAt(0).toUpperCase() + est.status.slice(1);

      return `
        <tr class="table-row">
          <td class="table-cell" data-label="Quote #">
            <a href="javascript:void(0)" onclick="window.estimatesStudio.previewQuotation('${est.id}')" style="font-family: monospace; font-weight: 700; color: var(--sb-blue-primary); text-decoration: none;">
              ${est.estimateNumber}
            </a>
            ${isConverted && est.convertedInvoiceNumber ? `
              <div style="font-size: 10.5px; color: var(--sb-text-muted); margin-top: 2px;">
                → <span style="color: #4338CA; font-weight: 600;">${est.convertedInvoiceNumber}</span>
              </div>
            ` : ""}
          </td>
          <td class="table-cell" data-label="Client" style="font-weight: 600;">${est.clientName}</td>
          <td class="table-cell" data-label="Date">${est.dateIssued}</td>
          <td class="table-cell" data-label="Valid Until" style="${isExpired ? 'color: #DC2626; font-weight: 600;' : ''}">${est.validUntil}</td>
          <td class="table-cell" data-label="Amount" style="font-weight: 700;">${window.stashState.formatCurrency(est.totalAmount, currency)}</td>
          <td class="table-cell" data-label="Status">
            <span class="status-pill status-${est.status}">
              <span class="status-dot"></span> ${statusLabel}
            </span>
          </td>
          <td class="table-cell" data-label="Actions">
            <div class="estimate-actions-group">
              <!-- View / Preview Button -->
              <button class="btn btn-glass btn-sm" onclick="window.estimatesStudio.previewQuotation('${est.id}')" title="View Quotation Details">
                👁 View
              </button>

              <!-- Edit Button -->
              <button class="btn btn-glass btn-sm" onclick="window.estimatesStudio.openEditModal('${est.id}')" title="Edit Quotation">
                ✏️ Edit
              </button>

              <!-- Share / Dispatch Button -->
              <button class="btn btn-glass btn-sm" onclick="window.quotationShareStudio.openUnifiedShareModal('${est.id}')" title="Send or Share via WhatsApp, Email or Link">
                ${isDraft ? "↗ Send" : "↗ Share"}
              </button>

              <!-- Contextual State Actions (Only accepted quotes can be converted) -->
              ${est.status === 'accepted' ? `
                <button class="btn btn-primary-green btn-sm" id="convert-btn-${est.id}" data-convert-id="${est.id}" onclick="window.estimatesStudio.convertToInvoice('${est.id}')" title="Convert accepted quote directly into live invoice" style="font-weight: 700;">
                  ⚡ Convert
                </button>
              ` : ""}

              ${(isDraft || isSentOrViewed) ? `
                <button class="btn btn-glass btn-sm ${(isSentOrViewed) ? 'est-half-btn' : ''}" onclick="window.estimatesStudio.acceptQuotation('${est.id}')" title="Customer Accepted Proposal" style="color: #059669; font-weight: 700;">
                  ✓ Accept
                </button>
              ` : ""}

              ${isSentOrViewed ? `
                <button class="btn btn-glass btn-sm est-half-btn" onclick="window.estimatesStudio.rejectQuotation('${est.id}')" title="Customer Rejected Proposal" style="color: #DC2626;">
                  ✕ Reject
                </button>
              ` : ""}

              ${isConverted ? `
                <button class="btn btn-glass btn-sm" onclick="window.stashApp.switchView('invoices'); window.invoiceStudio.previewInvoice('${est.convertedInvoiceId}')" title="Open Created Invoice" style="color: #4338CA; font-weight: 600;">
                  📄 Invoice
                </button>
              ` : ""}

              ${(isRejected || isExpired) ? `
                <button class="btn btn-glass btn-sm" onclick="window.estimatesStudio.cloneQuotation('${est.id}')" title="Clone into fresh proposal">
                  📋 Clone
                </button>
              ` : ""}

              <!-- Print Quotation -->
              <button class="btn btn-glass btn-sm ${(est.status === 'accepted' || isSentOrViewed) ? 'est-half-btn' : ''}" onclick="window.printStudio.printEstimate('${est.id}')" title="Print Quotation PDF">
                🖨 Print
              </button>

              <!-- Delete Quotation -->
              <button class="btn btn-outline-danger btn-sm ${(est.status === 'accepted' || isSentOrViewed) ? 'est-half-btn' : ''}" onclick="window.estimatesStudio.deleteEstimate('${est.id}')" title="Delete Quote">
                🗑 Delete
              </button>
            </div>
          </td>
        </tr>
      `;
    }).join("");
  }

  // ─────────────────────────────────────────────────────────────
  // QUOTATION PREVIEW MODAL
  // ─────────────────────────────────────────────────────────────
  previewQuotation(estId) {
    let est = (window.stashState?.state?.estimates || []).find(e => String(e.id) === String(estId) || String(e.estimateNumber) === String(estId));
    if (!est && window.stashState && !window.stashState.isLoaded && window.stashState.loadPromise) {
      window.stashState.loadPromise.then(() => {
        const found = (window.stashState?.state?.estimates || []).find(e => String(e.id) === String(estId) || String(e.estimateNumber) === String(estId));
        if (found) this.previewQuotation(estId);
      }).catch(() => {});
      return;
    }
    if (!est) {
      if (window.stashApp) window.stashApp.showToast("Quotation not found or still loading...", "warning");
      return;
    }

    this.currentPreviewEstimateId = est.id || estId;

    // If quotation was in 'sent' state, transition to 'viewed' when opened
    if (est.status === "sent") {
      est.status = "viewed";
      if (window.quotationShareStudio) {
        window.quotationShareStudio.logCommunication(est, {
          type: "Quotation Viewed",
          recipient: est.clientName,
          status: "Viewed",
          details: "Proposal opened and reviewed by client"
        });
      }
      if (window.apiClient) window.apiClient.updateQuotationStatus(est.id, "viewed").catch(() => {});
      this.renderEstimateList();
    }

    const modal = document.getElementById("quote-preview-modal");
    const bodyEl = document.getElementById("quote-preview-modal-body");
    const actionsEl = document.getElementById("quote-preview-action-buttons");
    if (!modal || !bodyEl) return;

    const company = window.stashState.state.company;
    const client = window.stashState.state.clients.find(c => c.id === est.clientId) || { name: est.clientName, address: "", email: "", phone: "" };
    const curr = est.currency || company.currency;

    const statusLabel = est.status.charAt(0).toUpperCase() + est.status.slice(1);

    // Build items HTML
    const itemsHtml = (est.items || []).map((it, idx) => {
      const lineTax = (it.quantity * it.price) * ((it.taxRate || 0) / 100);
      const lineTotal = (it.quantity * it.price) + lineTax;
      return `
        <tr>
          <td>
            <div style="font-weight: 600; color: var(--sb-text-main);">${it.name || "Item"}</div>
            ${it.hsnSac ? `<div style="font-size: 11px; color: var(--sb-text-muted);">HSN/SAC: ${it.hsnSac}</div>` : ""}
          </td>
          <td>${it.quantity} ${it.unit || "units"}</td>
          <td>${window.stashState.formatCurrency(it.price, curr)}</td>
          <td>${it.taxRate || 0}%</td>
          <td style="text-align: right; font-weight: 700;">${window.stashState.formatCurrency(lineTotal, curr)}</td>
        </tr>
      `;
    }).join("");

    bodyEl.innerHTML = `
      <div class="quote-preview-container">
        <!-- Top Quotation Bar -->
        <div style="display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 1px solid var(--sb-border-subtle); padding-bottom: 16px; margin-bottom: 20px;">
          <div>
            <div style="font-size: 20px; font-weight: 900; color: var(--sb-text-main);">${company.name || "StashBook Technologies"}</div>
            <div style="font-size: 12px; color: var(--sb-text-muted); margin-top: 3px;">${company.address || ""}</div>
            <div style="font-size: 12px; color: var(--sb-text-muted);">Email: ${company.email || ""} | Phone: ${company.phone || ""}</div>
          </div>
          <div style="text-align: right;">
            <span class="status-pill status-${est.status}" style="font-size: 12px; padding: 4px 10px; margin-bottom: 6px;">
              <span class="status-dot"></span> ${statusLabel}
            </span>
            <div style="font-family: monospace; font-size: 16px; font-weight: 800; color: var(--sb-blue-primary); margin-top: 4px;">
              ${est.estimateNumber}
            </div>
            ${est.convertedInvoiceNumber ? `
              <div style="font-size: 11px; color: #4338CA; font-weight: 700; margin-top: 2px;">
                Converted to: ${est.convertedInvoiceNumber}
              </div>
            ` : ""}
          </div>
        </div>

        <!-- Meta Grid -->
        <div class="quote-preview-grid">
          <div style="background: rgba(248, 250, 252, 0.85); padding: 12px 14px; border-radius: 10px; border: 1px solid var(--sb-border-subtle);">
            <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: var(--sb-text-muted); margin-bottom: 4px;">Proposal Prepared For</div>
            <div style="font-weight: 700; font-size: 14px; color: var(--sb-text-main);">${est.clientName}</div>
            ${client.email ? `<div style="font-size: 12px; color: var(--sb-text-muted); margin-top: 2px;">✉️ ${client.email}</div>` : ""}
            ${client.phone ? `<div style="font-size: 12px; color: var(--sb-text-muted);">📞 ${client.phone}</div>` : ""}
          </div>
          <div style="background: rgba(248, 250, 252, 0.85); padding: 12px 14px; border-radius: 10px; border: 1px solid var(--sb-border-subtle);">
            <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: var(--sb-text-muted); margin-bottom: 4px;">Proposal Timeline</div>
            <div style="font-size: 12.5px; margin-top: 2px;">Date Issued: <strong>${est.dateIssued}</strong></div>
            <div style="font-size: 12.5px; margin-top: 2px;">Valid Until: <strong style="${est.status === 'expired' ? 'color: #DC2626;' : ''}">${est.validUntil}</strong></div>
          </div>
        </div>

        <!-- Line Items Table -->
        <div style="overflow-x: auto;">
          <table class="quote-preview-items-table">
            <thead>
              <tr>
                <th>Description</th>
                <th>Qty</th>
                <th>Rate</th>
                <th>Tax</th>
                <th style="text-align: right;">Amount</th>
              </tr>
            </thead>
            <tbody>
              ${itemsHtml}
            </tbody>
          </table>
        </div>

        <!-- Financial Summary -->
        <div class="quote-preview-summary-box">
          <table class="quote-preview-summary-table">
            <tr>
              <td style="color: var(--sb-text-muted);">Subtotal:</td>
              <td style="text-align: right; font-weight: 600;">${window.stashState.formatCurrency(est.subtotal || 0, curr)}</td>
            </tr>
            <tr>
              <td style="color: var(--sb-text-muted);">Tax:</td>
              <td style="text-align: right; font-weight: 600;">${window.stashState.formatCurrency(est.taxAmount || 0, curr)}</td>
            </tr>
            <tr style="border-top: 2px solid var(--sb-border-subtle); font-size: 15px;">
              <td style="font-weight: 800; padding-top: 8px;">Total Proposal:</td>
              <td style="text-align: right; font-weight: 800; color: #059669; padding-top: 8px;">${window.stashState.formatCurrency(est.totalAmount || 0, curr)}</td>
            </tr>
          </table>
        </div>

        <!-- Notes and Terms -->
        ${est.notes ? `
          <div style="margin-top: 14px; padding: 10px 14px; background: rgba(248,250,252,0.85); border-radius: 8px; font-size: 12px; color: var(--sb-text-muted);">
            <strong style="color: var(--sb-text-main);">Notes & Remarks:</strong> ${est.notes}
          </div>
        ` : ""}
      </div>
    `;

    // Configure footer buttons based on status
    if (actionsEl) {
      let buttonsHtml = `
        <button type="button" class="btn btn-primary-green" onclick="window.printStudio.printEstimate('${est.id}')" title="Print or Download Quotation PDF">🖨 Print & PDF</button>
        <button type="button" class="btn btn-glass" onclick="document.getElementById('quote-preview-modal').close(); window.estimatesStudio.openEditModal('${est.id}')">✏ Edit</button>
        <button type="button" class="btn btn-glass" onclick="document.getElementById('quote-preview-modal').close(); window.quotationShareStudio.openUnifiedShareModal('${est.id}')">↗ Share...</button>
      `;

      if (est.status === "draft" || est.status === "sent" || est.status === "viewed") {
        buttonsHtml += `
          <button type="button" class="btn btn-outline-danger" onclick="window.estimatesStudio.rejectQuotation('${est.id}')">✕ Reject Proposal</button>
          <button type="button" class="btn btn-glass" onclick="window.estimatesStudio.acceptQuotation('${est.id}')">✓ Accept Proposal</button>
        `;
      } else if (est.status === "accepted") {
        buttonsHtml += `
          <button type="button" class="btn btn-primary-green" id="modal-convert-btn-${est.id}" data-convert-id="${est.id}" onclick="window.estimatesStudio.convertToInvoice('${est.id}')">⚡ Convert to Live Invoice</button>
        `;
      } else if (est.status === "converted") {
        buttonsHtml += `
          <button type="button" class="btn btn-primary-blue" onclick="document.getElementById('quote-preview-modal').close(); window.stashApp.switchView('invoices'); window.invoiceStudio.previewInvoice('${est.convertedInvoiceId}')">📄 Open Invoice (${est.convertedInvoiceNumber})</button>
        `;
      } else if (est.status === "rejected" || est.status === "expired") {
        buttonsHtml += `
          <button type="button" class="btn btn-glass" onclick="window.estimatesStudio.cloneQuotation('${est.id}')">📋 Clone as New Quote</button>
        `;
      }

      actionsEl.innerHTML = buttonsHtml;
    }

    modal.showModal();
  }

  // ─────────────────────────────────────────────────────────────
  // ACCEPT / REJECT QUOTATION ACTIONS
  // ─────────────────────────────────────────────────────────────
  async acceptQuotation(estId) {
    const est = window.stashState.state.estimates.find(e => e.id === estId);
    if (!est) return;

    if (typeof confirm === 'function' && !confirm(`Mark Quotation ${est.estimateNumber} as Accepted by ${est.clientName}?`)) return;

    est.status = 'accepted';
    est.acceptedAt = new Date().toISOString();
    if (!est.communications) est.communications = [];

    try {
      if (window.apiClient) await window.apiClient.updateQuotationStatus(estId, 'accepted');
      if (window.stashState && typeof window.stashState.initFromBackend === 'function') {
        await window.stashState.initFromBackend();
      }

      if (window.quotationShareStudio) {
        window.quotationShareStudio.logCommunication(est, {
          type: "Quotation Accepted",
          recipient: est.clientName,
          status: "Accepted",
          details: "Customer accepted quotation terms and commercial proposal"
        });
      }

      this.renderEstimateList();

      const modal = document.getElementById("quote-preview-modal");
      if (modal && modal.open && this.currentPreviewEstimateId === estId) {
        this.previewQuotation(estId);
      }

      if (window.stashApp) {
        window.stashApp.refreshAllViews();
        window.stashApp.showToast(`Quotation ${est.estimateNumber} marked as Accepted! Click 'Convert to Invoice' to issue the bill.`, "success");
      }
    } catch (err) {
      if (window.stashApp) window.stashApp.showToast("Failed to update quotation status: " + err.message, "error");
    }
  }

  async rejectQuotation(estId) {
    const est = window.stashState.state.estimates.find(e => e.id === estId);
    if (!est) return;

    if (typeof confirm === 'function' && !confirm(`Mark Quotation ${est.estimateNumber} as Rejected by ${est.clientName}?`)) return;

    est.status = 'rejected';
    est.rejectedAt = new Date().toISOString();
    if (!est.communications) est.communications = [];

    try {
      if (window.apiClient) await window.apiClient.updateQuotationStatus(estId, 'rejected');
      if (window.stashState && typeof window.stashState.initFromBackend === 'function') {
        await window.stashState.initFromBackend();
      }

      if (window.quotationShareStudio) {
        window.quotationShareStudio.logCommunication(est, {
          type: "Quotation Rejected",
          recipient: est.clientName,
          status: "Declined",
          details: "Customer declined commercial proposal"
        });
      }

      this.renderEstimateList();

      const modal = document.getElementById("quote-preview-modal");
      if (modal && modal.open && this.currentPreviewEstimateId === estId) {
        this.previewQuotation(estId);
      }

      if (window.stashApp) {
        window.stashApp.refreshAllViews();
        window.stashApp.showToast(`Quotation ${est.estimateNumber} marked as rejected.`, "info");
      }
    } catch (err) {
      if (window.stashApp) window.stashApp.showToast("Failed to update quotation status: " + err.message, "error");
    }
  }

  // ─── CLONE QUOTATION ───────────────────────────────────────────────────
  async cloneQuotation(estId) {
    const est = window.stashState.state.estimates.find(e => e.id === estId);
    if (!est) return;

    const newEstNumber = window.stashState.generateEstimateNumber();
    const today = new Date().toISOString().split("T")[0];
    const validUntilDefault = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split("T")[0];

    const newEstId = "EST-" + Date.now() + "-" + Math.floor(100 + Math.random() * 900);
    const newEst = {
      id: newEstId,
      estimateNumber: newEstNumber,
      clientId: est.clientId,
      clientName: est.clientName,
      dateIssued: today,
      validUntil: validUntilDefault,
      status: "draft",
      currency: est.currency || window.stashState.state.company.currency,
      items: JSON.parse(JSON.stringify(est.items || [])),
      subtotal: est.subtotal,
      discountAmount: est.discountAmount || 0,
      taxAmount: est.taxAmount,
      totalAmount: est.totalAmount,
      notes: est.notes || "",
      communications: []
    };

    window.stashState.state.estimates.unshift(newEst);

    const payload = {
      id: newEstId,
      estimateNumber: newEstNumber,
      clientId: est.clientId,
      clientName: est.clientName,
      dateIssued: today,
      validUntil: validUntilDefault,
      status: "draft",
      currency: est.currency || window.stashState.state.company.currency,
      items: newEst.items,
      subtotal: est.subtotal,
      discountAmount: est.discountAmount || 0,
      taxAmount: est.taxAmount,
      totalAmount: est.totalAmount,
      notes: est.notes || ""
    };

    try {
      if (window.apiClient) await window.apiClient.createQuotation(payload);
      if (window.stashState && typeof window.stashState.initFromBackend === 'function') {
        await window.stashState.initFromBackend();
      }

      const previewModal = document.getElementById("quote-preview-modal");
      if (previewModal && previewModal.open) previewModal.close();

      if (window.stashApp) {
        window.stashApp.refreshAllViews();
        window.stashApp.showToast(`Cloned into new proposal ${newEstNumber}!`, "success");
      }
    } catch (err) {
      if (window.stashApp) window.stashApp.showToast("Failed to clone quotation: " + err.message, "error");
    }
  }

  // ─────────────────────────────────────────────────────────────
  // CONVERT TO INVOICE WITH BIDIRECTIONAL LINK & DUPLICATE GUARD
  // ─────────────────────────────────────────────────────────────
  async convertToInvoice(estId) {
    if (this.convertingIds.has(estId)) return;

    const est = window.stashState.state.estimates.find(e => e.id === estId);
    if (!est) return;

    // If already converted, open the converted invoice directly
    if (est.status === "converted" || est.convertedInvoiceId) {
      if (window.stashApp) {
        window.stashApp.switchView("invoices");
        if (est.convertedInvoiceId && window.invoiceStudio && typeof window.invoiceStudio.previewInvoice === 'function') {
          window.invoiceStudio.previewInvoice(est.convertedInvoiceId);
        }
        window.stashApp.showToast(`Quotation ${est.estimateNumber} was already converted to Invoice ${est.convertedInvoiceNumber || ''}.`, "info");
      }
      return;
    }

    // Auto-accept quotation if not already accepted
    if (est.status !== "accepted") {
      est.status = "accepted";
      if (window.apiClient && typeof window.apiClient.updateQuotationStatus === 'function') {
        window.apiClient.updateQuotationStatus(estId, "accepted").catch(() => {});
      }
    }

    // Confirmation dialog
    if (typeof confirm === 'function' && !confirm(`Convert Quotation ${est.estimateNumber} directly into an official Invoice?`)) {
      return;
    }

    // Lock and set loading state to prevent duplicate submissions
    this.convertingIds.add(estId);
    const targetBtns = document.querySelectorAll(`[data-convert-id="${estId}"]`);
    targetBtns.forEach(btn => {
      btn.disabled = true;
      btn.setAttribute("data-original-html", btn.innerHTML);
      btn.innerHTML = `⏳ Converting...`;
    });

    try {
      let createdInvoice = null;
      let targetInvId = null;
      let targetInvNum = null;

      if (window.apiClient && typeof window.apiClient.convertQuotation === 'function') {
        const res = await window.apiClient.convertQuotation(estId, { isPaid: true, paymentMode: 'Cash' });

        if (res && res.alreadyConverted) {
          createdInvoice = res.invoice;
          targetInvId = res.invoiceId || createdInvoice?.id || res.converted_invoice_id;
          targetInvNum = res.invoiceNumber || createdInvoice?.invoice_number || res.converted_invoice_number;

          const currentEst = (window.stashState?.state?.estimates || []).find(e => e.id === estId) || est;
          currentEst.status = "converted";
          if (targetInvId) currentEst.convertedInvoiceId = targetInvId;
          if (targetInvNum) currentEst.convertedInvoiceNumber = targetInvNum;

          if (window.stashState && typeof window.stashState.initFromBackend === 'function') {
            await window.stashState.initFromBackend();
          }
          this.renderEstimateList();

          const previewModal = document.getElementById("quote-preview-modal");
          if (previewModal && previewModal.open) previewModal.close();

          if (window.stashApp) {
            window.stashApp.switchView("invoices");
            if (targetInvId && window.invoiceStudio && typeof window.invoiceStudio.previewInvoice === 'function') {
              window.invoiceStudio.previewInvoice(targetInvId);
            }
            window.stashApp.showToast(res.message || `Quotation ${est.estimateNumber} was already converted.`, "info");
          }
          return;
        }

        if (!res || !res.success) {
          throw new Error(res?.error || res?.message || "Failed to convert quotation on server.");
        }

        createdInvoice = res.invoice;
        targetInvId = res.invoiceId || createdInvoice?.id;
        targetInvNum = res.invoiceNumber || createdInvoice?.invoice_number || createdInvoice?.invoiceNumber;

        // Ensure newly created invoice is in local state immediately
        if (createdInvoice && window.stashState?.state?.invoices) {
          if (!window.stashState.state.invoices.some(i => i.id === createdInvoice.id)) {
            window.stashState.state.invoices.unshift(createdInvoice);
          }
        }

        // Ensure payment receipt from conversion is immediately recorded and visible without duplication
        const pmtReceipt = res.paymentReceipt;
        if (pmtReceipt && window.stashState?.state) {
          if (!Array.isArray(window.stashState.state.payments)) window.stashState.state.payments = [];
          window.stashState.state.payments = window.stashState.state.payments.filter(p => 
            p && p.id !== pmtReceipt.id && 
            !((p.referenceNumber === pmtReceipt.referenceNumber || p.invoiceNumber === pmtReceipt.invoiceNumber) && Math.abs(Number(p.amount) - Number(pmtReceipt.amount)) < 0.01)
          );
          window.stashState.state.payments.unshift(pmtReceipt);
          const bizId = window.apiClient?.getUserBusinessId?.() || window.stashState?.state?.company?.id;
          if (bizId) {
            try {
              const pmtKey = `stashbook_payments_${bizId}`;
              const localPmts = JSON.parse(localStorage.getItem(pmtKey) || '[]');
              const filtered = localPmts.filter(p => 
                p && p.id !== pmtReceipt.id && 
                !((p.referenceNumber === pmtReceipt.referenceNumber || p.invoiceNumber === pmtReceipt.invoiceNumber) && Math.abs(Number(p.amount) - Number(pmtReceipt.amount)) < 0.01)
              );
              filtered.unshift(pmtReceipt);
              localStorage.setItem(pmtKey, JSON.stringify(filtered));
            } catch (_) {}
          }
        }
      }

      if (!targetInvId) {
        throw new Error("Conversion failed: No invoice record was returned by the server.");
      }

      // Sync estimate status and conversion pointers
      const currentEst = (window.stashState?.state?.estimates || []).find(e => e.id === estId) || est;
      currentEst.status = "converted";
      currentEst.convertedInvoiceId = targetInvId;
      currentEst.convertedInvoiceNumber = targetInvNum;

      // Track low stock alerts and ensure stock reflects the deduction
      const quoteItemsToDeduct = currentEst.items || est.items || (createdInvoice && createdInvoice.items) || [];
      const lowStockAlerts = [];
      if (Array.isArray(quoteItemsToDeduct) && quoteItemsToDeduct.length > 0) {
        quoteItemsToDeduct.forEach(itm => {
          const itmQty = Number(itm.quantity || 1);
          let catalogItem = null;
          if (itm.productId) {
            catalogItem = (window.stashState?.state?.items || []).find(p => p && p.id === itm.productId);
          }
          if (!catalogItem && itm.name) {
            const q = itm.name.toLowerCase().trim();
            catalogItem = (window.stashState?.state?.items || []).find(p =>
              p && ((p.name && p.name.toLowerCase().trim() === q) || (p.sku && p.sku.toLowerCase().trim() === q))
            );
          }
          if (catalogItem && catalogItem.type !== "service") {
            const resolvedUnit = itm.unit || catalogItem.unit || "pcs";
            const baseUnit = catalogItem.baseUnit || catalogItem.unit || resolvedUnit;
            const factor = window.stashState?.getUnitConversionFactor ? window.stashState.getUnitConversionFactor(resolvedUnit, baseUnit) : 1;
            const effectiveBaseQty = Number((itmQty * factor).toFixed(4));
            const currentQty = Number(catalogItem.stockQuantity !== undefined ? catalogItem.stockQuantity : (catalogItem.stock || 0));

            const resultingStock = Math.max(0, Number((currentQty - effectiveBaseQty).toFixed(4)));
            catalogItem.stockQuantity = resultingStock;
            catalogItem.stock = resultingStock;

            // Immediately persist deducted stock to local storage cache
            try {
              const localItems = JSON.parse(localStorage.getItem('stashbook_items_local') || '[]');
              const lIdx = localItems.findIndex(p => p && p.id === catalogItem.id);
              if (lIdx !== -1) {
                localItems[lIdx].stockQuantity = resultingStock;
                localItems[lIdx].stock = resultingStock;
              } else {
                localItems.push({
                  ...catalogItem,
                  stockQuantity: resultingStock,
                  stock: resultingStock
                });
              }
              localStorage.setItem('stashbook_items_local', JSON.stringify(localItems));
            } catch (_) {}

            // Sync updated stock to backend / Supabase
            if (window.apiClient && window.apiClient.updateProduct && catalogItem.id) {
              window.apiClient.updateProduct(catalogItem.id, {
                ...catalogItem,
                stockQuantity: resultingStock,
                stock: resultingStock
              }, { silent: true }).catch(() => {});
            }

            const minStock = Number(catalogItem.minStockLevel !== undefined ? catalogItem.minStockLevel : 5);
            if (resultingStock <= minStock) {
              lowStockAlerts.push({
                ...catalogItem,
                stockQuantity: resultingStock,
                stock: resultingStock
              });
            }
          }
        });
      }

      // Reload fresh state from backend to synchronize single accurate PostgreSQL stock
      if (window.stashState && typeof window.stashState.initFromBackend === 'function') {
        await window.stashState.initFromBackend();
      }

      // Check items that were in this quotation and now have stock <= minStockLevel
      const finalLowStockAlerts = [];
      if (Array.isArray(quoteItemsToDeduct) && quoteItemsToDeduct.length > 0) {
        quoteItemsToDeduct.forEach(itm => {
          const prod = (window.stashState?.state?.items || []).find(p =>
            (itm.productId && p && p.id === itm.productId) ||
            (itm.name && p && p.name && p.name.toLowerCase().trim() === itm.name.toLowerCase().trim())
          );
          if (prod && prod.type !== 'service') {
            const s = Number(prod.stockQuantity !== undefined ? prod.stockQuantity : (prod.stock || 0));
            const m = Number(prod.minStockLevel !== undefined ? prod.minStockLevel : 5);
            if (s <= m && !finalLowStockAlerts.some(x => x.id === prod.id)) {
              finalLowStockAlerts.push(prod);
            }
          }
        });
      }
      const alertsToTrigger = finalLowStockAlerts.length > 0 ? finalLowStockAlerts : lowStockAlerts;

      // Trigger stock management and payment receipts re-render immediately
      if (window.inventoryStudio && typeof window.inventoryStudio.renderInventoryList === 'function') {
        window.inventoryStudio.renderInventoryList();
      }
      if (window.stashApp && typeof window.stashApp.renderPaymentsList === 'function') {
        window.stashApp.renderPaymentsList();
      }
      if (window.invoiceStudio && typeof window.invoiceStudio.renderInvoiceList === 'function') {
        window.invoiceStudio.renderInvoiceList();
      }
      if (window.stashState && typeof window.stashState.triggerStateUpdate === 'function') {
        window.stashState.triggerStateUpdate();
      }

      // Trigger real-time alert and WhatsApp share prompt
      if (alertsToTrigger.length > 0 && window.invoiceStudio && typeof window.invoiceStudio.triggerLowStockWhatsAppAlerts === 'function') {
        window.invoiceStudio.triggerLowStockWhatsAppAlerts(alertsToTrigger);
      }

      if (window.quotationShareStudio) {
        window.quotationShareStudio.logCommunication(currentEst, {
          type: "Converted to Invoice",
          recipient: currentEst.clientName,
          status: "Converted",
          details: `Quotation converted to official Invoice ${targetInvNum}`
        });
      }

      if (window.stashState) window.stashState.saveState();
      this.renderEstimateList();

      const previewModal = document.getElementById("quote-preview-modal");
      if (previewModal && previewModal.open) previewModal.close();
      const shareModal = document.getElementById("quote-unified-share-modal");
      if (shareModal && shareModal.open) shareModal.close();

      if (window.stashApp) {
        window.stashApp.switchView("invoices");
        if (window.invoiceStudio && typeof window.invoiceStudio.previewInvoice === 'function') {
          window.invoiceStudio.previewInvoice(targetInvId);
        }
        window.stashApp.showToast(`🎉 Quotation ${est.estimateNumber} converted to Invoice ${targetInvNum}! Payment receipt recorded & stock updated.`, "success");
      }
    } catch (err) {
      targetBtns.forEach(btn => {
        btn.disabled = false;
        const orig = btn.getAttribute("data-original-html");
        if (orig) btn.innerHTML = orig;
      });
      if (window.stashApp) {
        window.stashApp.showToast("Failed to convert quotation: " + (err.message || "Please try again."), "error");
      }
    } finally {
      this.convertingIds.delete(estId);
    }
  }

  // ─── CREATE / EDIT ESTIMATE ─────────────────────────────────────────────
  openCreateModal() {
    const modal = document.getElementById("estimate-editor-modal");
    if (!modal) return;

    this.editingEstimateId = null;
    const titleEl = document.querySelector("#estimate-editor-modal .modal-title");
    if (titleEl) titleEl.textContent = "Commercial Quotation Builder (GST Ready)";
    const saveBtn = document.getElementById("est-save-btn");
    if (saveBtn) saveBtn.textContent = "💾 Save Quotation";

    const company = window.stashState.state.company;
    const clients = window.stashState.state.clients.filter(c => c.type === "customer" || !c.type);
    const estimateNumber = window.stashState.generateEstimateNumber();
    const today = new Date().toISOString().split("T")[0];
    const validUntilDefault = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split("T")[0];

    const defaultClient = clients[0] || {};
    this.populateClientDropdown(defaultClient.id || "");

    const phoneEl = document.getElementById("est-form-client-phone");
    const addrEl = document.getElementById("est-form-client-address");
    if (phoneEl) phoneEl.value = defaultClient.phone || defaultClient.whatsappNumber || "";
    if (addrEl) addrEl.value = defaultClient.billingAddress || defaultClient.address || "";

    const numEl = document.getElementById("est-form-number");
    if (numEl) numEl.value = estimateNumber;

    const dateEl = document.getElementById("est-form-date");
    if (dateEl) dateEl.value = today;

    const validEl = document.getElementById("est-form-valid-until");
    if (validEl) validEl.value = validUntilDefault;

    const posEl = document.getElementById("est-form-place-of-supply");
    if (posEl) posEl.value = company.placeOfSupply || "Tamil Nadu (33)";

    const applyGstEl = document.getElementById("est-form-apply-gst");
    if (applyGstEl) applyGstEl.value = "yes";
    this.onApplyGstChange("yes");

    const notesEl = document.getElementById("est-form-notes");
    if (notesEl) notesEl.value = "Quotation valid for 30 calendar days from issue date.";

    const lineItemsContainer = document.getElementById("est-line-items-tbody");
    if (lineItemsContainer) lineItemsContainer.innerHTML = "";
    this.addLineItemRow();

    this.calculateTotals();
    modal.showModal();
  }

  openEditModal(estId) {
    const est = (window.stashState.state.estimates || []).find(e => e.id === estId);
    if (!est) return;

    const modal = document.getElementById("estimate-editor-modal");
    if (!modal) return;

    this.editingEstimateId = estId;
    const titleEl = document.querySelector("#estimate-editor-modal .modal-title");
    if (titleEl) titleEl.textContent = `Edit Quotation (${est.estimateNumber || ''})`;
    const saveBtn = document.getElementById("est-save-btn");
    if (saveBtn) saveBtn.textContent = "💾 Update Quotation";

    const clients = window.stashState.state.clients.filter(c => c.type === "customer" || !c.type);
    this.populateClientDropdown(est.clientId || "");

    const matchedClient = clients.find(c => c.id === est.clientId) || {};
    const phoneEl = document.getElementById("est-form-client-phone");
    const addrEl = document.getElementById("est-form-client-address");
    if (phoneEl) phoneEl.value = est.clientPhone || matchedClient.phone || "";
    if (addrEl) addrEl.value = est.clientAddress || matchedClient.address || "";

    const set = (id, val) => { const el = document.getElementById(id); if (el) el.value = val !== undefined && val !== null ? val : ""; };
    set("est-form-number", est.estimateNumber);
    set("est-form-date", est.dateIssued);
    set("est-form-valid-until", est.validUntil);
    set("est-form-place-of-supply", est.placeOfSupply || "Tamil Nadu (33)");
    set("est-form-notes", est.notes || "");

    const applyGstVal = est.applyGst !== false ? "yes" : "no";
    const applyGstEl = document.getElementById("est-form-apply-gst");
    if (applyGstEl) applyGstEl.value = applyGstVal;
    this.onApplyGstChange(applyGstVal);

    const lineItemsContainer = document.getElementById("est-line-items-tbody");
    if (lineItemsContainer) lineItemsContainer.innerHTML = "";
    if (est.items && est.items.length) {
      est.items.forEach(it => this.addLineItemRow(it));
    } else {
      this.addLineItemRow();
    }
    this.calculateTotals();

    modal.showModal();
  }

  populateClientDropdown(selectedClientId = "") {
    const clients = (window.stashState?.state?.clients || []).filter(c => c && (c.type === "customer" || !c.type));
    const clientSelect = document.getElementById("est-form-client");
    if (!clientSelect) return;

    clientSelect.innerHTML = `<option value="">-- Select Client --</option>` +
      clients.map(c => `<option value="${c.id}" ${c.id === selectedClientId ? "selected" : ""}>${c.name}</option>`).join("") +
      `<option value="__new__" style="font-weight: 700; color: #1D4ED8;">➕ Add New Customer / Client...</option>`;

    if (selectedClientId) {
      clientSelect.value = selectedClientId;
    }
  }

  openQuickAddClientModal() {
    const modal = document.getElementById("est-quick-add-client-modal");
    if (!modal) return;
    const nameInput = document.getElementById("quick-est-client-name");
    const phoneInput = document.getElementById("quick-est-client-phone");
    const taxInput = document.getElementById("quick-est-client-tax");
    const addrInput = document.getElementById("quick-est-client-address");
    if (nameInput) nameInput.value = "";
    if (phoneInput) phoneInput.value = "";
    if (taxInput) taxInput.value = "";
    if (addrInput) addrInput.value = "";
    modal.showModal();
    if (nameInput) setTimeout(() => nameInput.focus(), 80);
  }

  async saveQuickClient() {
    const name = document.getElementById("quick-est-client-name")?.value.trim();
    const phone = document.getElementById("quick-est-client-phone")?.value.trim();
    const taxId = document.getElementById("quick-est-client-tax")?.value.trim();
    const address = document.getElementById("quick-est-client-address")?.value.trim();

    if (!name) {
      if (window.stashApp?.showToast) window.stashApp.showToast("Please enter customer name.", "error");
      document.getElementById("quick-est-client-name")?.focus();
      return;
    }
    if (!phone) {
      if (window.stashApp?.showToast) window.stashApp.showToast("Please enter phone / WhatsApp number.", "error");
      document.getElementById("quick-est-client-phone")?.focus();
      return;
    }

    const saveBtn = document.getElementById("quick-est-client-save-btn");
    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.textContent = "Saving...";
    }

    const clientId = `cli-${Date.now()}`;
    const newClient = {
      id: clientId,
      name: name,
      companyName: name,
      phone: phone,
      whatsappNumber: phone,
      taxId: taxId || "",
      billingAddress: address || "",
      address: address || "",
      type: "customer",
      status: "active",
      outstandingBalance: 0
    };

    try {
      if (window.apiClient && typeof window.apiClient.createClient === "function") {
        await window.apiClient.createClient(newClient);
      }

      if (window.stashState && window.stashState.state && Array.isArray(window.stashState.state.clients)) {
        if (!window.stashState.state.clients.some(c => c.id === clientId)) {
          window.stashState.state.clients.unshift(newClient);
        }
      }

      if (window.contactsStudio && typeof window.contactsStudio.renderAll === "function") {
        window.contactsStudio.renderAll();
      }

      this.populateClientDropdown(clientId);

      const phoneEl = document.getElementById("est-form-client-phone");
      const addrEl = document.getElementById("est-form-client-address");
      if (phoneEl) phoneEl.value = phone;
      if (addrEl) addrEl.value = address;

      const modal = document.getElementById("est-quick-add-client-modal");
      if (modal) modal.close();

      if (window.stashApp?.showToast) {
        window.stashApp.showToast(`✅ Customer "${name}" added and selected!`, "success");
      }
    } catch (err) {
      console.error("[EstimatesStudio] Quick Add Client error:", err);
      if (window.stashApp?.showToast) {
        window.stashApp.showToast("Failed to save customer: " + err.message, "error");
      }
    } finally {
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.textContent = "💾 Save & Select Customer";
      }
    }
  }

  onClientSelectChange(clientId) {
    if (clientId === "__new__") {
      this.openQuickAddClientModal();
      return;
    }
    if (!clientId) return;
    const client = window.stashState.state.clients.find(c => c.id === clientId);
    if (!client) return;
    const phoneEl = document.getElementById("est-form-client-phone");
    const addrEl = document.getElementById("est-form-client-address");
    if (phoneEl) phoneEl.value = client.phone || client.whatsappNumber || "";
    if (addrEl) addrEl.value = client.billingAddress || client.address || "";
  }

  onApplyGstChange(val) {
    const isGst = val === "yes";
    const taxModeWrap = document.getElementById("est-form-tax-mode-wrap");
    if (taxModeWrap) {
      taxModeWrap.style.display = isGst ? "block" : "none";
    }
    const rows = document.querySelectorAll(".est-line-item-row");
    rows.forEach(r => {
      const taxSelect = r.querySelector(".item-tax");
      if (taxSelect) {
        taxSelect.disabled = !isGst;
        if (!isGst) {
          if (taxSelect.value !== "0") taxSelect.dataset.prevTax = taxSelect.value;
          taxSelect.value = "0";
        } else if (taxSelect.dataset.prevTax) {
          taxSelect.value = taxSelect.dataset.prevTax;
        }
      }
    });
    this.calculateTotals();
  }

  getUnitOptionsHtml(currentUnit = "pcs", category = "") {
    const c = String(category || "").toLowerCase();
    const u = String(currentUnit || "").toLowerCase();
    const isGas = c.includes("gas") || c.includes("refrigerant") || u === "kg" || u.includes("500 g") || u.includes("250 g");
    const isLength = c.includes("copper") || c.includes("cable") || c.includes("tube") || c.includes("pipe") || c.includes("wire") ||
      u.includes("metre") || u.includes("meter") || u === "m" || u === "mtr" || u.includes("(m)") ||
      u.includes("feet") || u.includes("foot") || u === "ft" || u.includes("(ft)");

    if (isGas) {
      return `
        <option value="kg">1 kg (Full)</option>
        <option value="500 g (½ kg)">500 g (½ kg)</option>
        <option value="250 g (¼ kg)">250 g (¼ kg)</option>
        <option value="750 g (¾ kg)">750 g (¾ kg)</option>
        <option value="g">grams (g)</option>
      `;
    }
    if (isLength) {
      return `
        <option value="metre">Metre (m)</option>
        <option value="feet">Feet (ft)</option>
        <option value="rft">Running Feet (Rft)</option>
      `;
    }
    return `
      <option value="pcs">Pieces (pcs)</option>
      <option value="Pocket">Pocket</option>
      <option value="nos">Nos</option>
      <option value="set">Set</option>
      <option value="box">Box</option>
      <option value="kg">kg</option>
      <option value="metre">Metre (m)</option>
      <option value="feet">Feet (ft)</option>
    `;
  }

  _getSecondaryStockBadge(stock, unit) {
    return "";
  }

  addLineItemRow(itemData = {}) {
    const tbody = document.getElementById("est-line-items-tbody");
    if (!tbody) return;

    const rowId = "est-row-" + Math.random().toString(36).substring(2, 9);
    const items = window.stashState.state.items || [];
    const matchedItem = (itemData.itemId || itemData.productId || itemData.name)
      ? (items.find(it => it.id === itemData.itemId || it.id === itemData.productId || it.name === itemData.name) || {})
      : {};

    const initialName = itemData.name || matchedItem.name || "";
    const initialHsn = itemData.hsnSac || matchedItem.hsnSac || "";
    const initialPrice = itemData.price !== undefined ? itemData.price : (matchedItem.sellingPrice || 0);
    const initialCategory = matchedItem.category || "";

    let initialUnit = itemData.unit || matchedItem.unit || matchedItem.baseUnit || "";
    if (!initialUnit || initialUnit === "unit") {
      const catL = initialCategory.toLowerCase();
      const nameL = initialName.toLowerCase();
      if (catL.includes("gas") || nameL.includes("gas") || nameL.includes("r32") || nameL.includes("r410") || nameL.includes("r22")) {
        initialUnit = "kg";
      } else if (catL.includes("copper") || catL.includes("cable") || catL.includes("tube") || nameL.includes("cable") || nameL.includes("pipe")) {
        initialUnit = "metre";
      } else {
        initialUnit = "pcs";
      }
    }

    const basePrice = itemData.price !== undefined ? itemData.price : (matchedItem.sellingPrice || 0);
    const baseUnit = matchedItem.baseUnit || matchedItem.unit || initialUnit || "pcs";
    const applyGst = document.getElementById("est-form-apply-gst")?.value !== "no";
    const initialTaxRate = applyGst ? ((itemData.taxRate !== undefined && itemData.taxRate !== null) ? Number(itemData.taxRate) : ((itemData.tax_rate !== undefined && itemData.tax_rate !== null) ? Number(itemData.tax_rate) : 18)) : 0;

    const tr = document.createElement("tr");
    tr.id = rowId;
    tr.className = "est-line-item-row";
    tr.setAttribute("data-product-id", matchedItem.id || itemData.itemId || itemData.productId || "");
    tr.setAttribute("data-base-price", basePrice);
    tr.setAttribute("data-base-unit", baseUnit);

    tr.innerHTML = `
      <td class="col-item-desc" data-label="Item / Service">
        <div class="product-search-wrapper">
          <div style="display: flex; gap: 4px; align-items: center;">
            <div style="position: relative; flex: 1;">
              <input type="text"
                class="glass-input item-search-input"
                placeholder="⚡ Search AC parts, Gas, Cables..."
                value="${initialName}"
                autocomplete="off"
                onfocus="window.estimatesStudio.onProductSearchFocus('${rowId}', this)"
                oninput="window.estimatesStudio.onProductSearchInput('${rowId}', this.value)"
                onkeydown="window.estimatesStudio.onProductSearchKeydown('${rowId}', event)">
              <div id="est-search-dropdown-${rowId}" class="product-search-dropdown" style="display: none;"></div>
            </div>
            <button type="button" class="btn btn-glass btn-sm" style="padding: 6px 9px; font-size: 11px; white-space: nowrap; font-weight: 700; color: #10B981;" onclick="window.inventoryStudio.openCreateModal('${rowId}', 'estimate')" title="Create and add new product to catalog">
              + New
            </button>
          </div>
        </div>
        <input type="hidden" class="item-name" value="${initialName}">
      </td>
      <td class="col-item-hsn" data-label="HSN/SAC">
        <input type="text" class="glass-input item-hsn" placeholder="HSN/SAC" value="${initialHsn}" onkeydown="window.estimatesStudio.handleLineItemKeydown('${rowId}', event, this)">
      </td>
      <td class="col-item-qty" data-label="Qty">
        <input type="number" class="glass-input item-qty" min="0.01" step="any" value="${itemData.quantity || 1}" oninput="window.estimatesStudio.calculateTotals()" onkeydown="window.estimatesStudio.handleLineItemKeydown('${rowId}', event, this)">
      </td>
      <td class="col-item-unit" data-label="Unit">
        <input type="text" class="glass-input item-unit" list="est-unit-options-${rowId}" placeholder="Unit (pcs, kg, m)" value="${initialUnit}" onchange="window.estimatesStudio.onUnitChange('${rowId}', this.value)" oninput="window.estimatesStudio.calculateTotals()" onkeydown="window.estimatesStudio.handleLineItemKeydown('${rowId}', event, this)">
        <datalist id="est-unit-options-${rowId}">
          ${this.getUnitOptionsHtml(initialUnit, initialCategory)}
        </datalist>
      </td>
      <td class="col-item-price" data-label="Rate (₹)">
        <input type="number" class="glass-input item-price" min="0" step="any" value="${initialPrice}" oninput="window.estimatesStudio.calculateTotals()" onkeydown="window.estimatesStudio.handleLineItemKeydown('${rowId}', event, this)">
      </td>
      <td class="col-item-disc" data-label="Disc %">
        <input type="number" class="glass-input item-disc" min="0" max="100" step="any" value="${itemData.discountPercent || 0}" oninput="window.estimatesStudio.calculateTotals()" onkeydown="window.estimatesStudio.handleLineItemKeydown('${rowId}', event, this)">
      </td>
      <td class="col-item-tax" data-label="Tax %">
        <select class="glass-select item-tax" onchange="window.estimatesStudio.calculateTotals()" onkeydown="window.estimatesStudio.handleLineItemKeydown('${rowId}', event, this)" ${!applyGst ? 'disabled' : ''}>
          <option value="0" ${Number(initialTaxRate) === 0 ? "selected" : ""}>0%</option>
          <option value="5" ${Number(initialTaxRate) === 5 ? "selected" : ""}>5%</option>
          <option value="12" ${Number(initialTaxRate) === 12 ? "selected" : ""}>12%</option>
          <option value="18" ${(Number(initialTaxRate) === 18 || initialTaxRate === undefined || initialTaxRate === null || isNaN(Number(initialTaxRate))) && Number(initialTaxRate) !== 0 ? "selected" : ""}>18%</option>
          <option value="28" ${Number(initialTaxRate) === 28 ? "selected" : ""}>28%</option>
        </select>
      </td>
      <td class="col-item-total" style="text-align: right; font-weight: 700; color: #0F172A;">
        <span class="line-row-amount">₹0.00</span>
      </td>
      <td class="col-item-action">
        <button type="button" class="btn btn-outline-danger btn-sm delete-line-item-btn" onclick="window.estimatesStudio.removeLineItemRow('${rowId}')" title="Delete Item">🗑</button>
      </td>
    `;
    tbody.appendChild(tr);
    this.calculateTotals();
  }

  handleLineItemKeydown(rowId, event, inputEl) {
    const key = event.key;
    if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter"].includes(key)) {
      return;
    }

    const row = document.getElementById(rowId);
    if (!row) return;

    const tbody = row.parentElement;
    if (!tbody) return;

    const rows = Array.from(tbody.querySelectorAll(".est-line-item-row"));
    const rowIndex = rows.indexOf(row);
    if (rowIndex === -1) return;

    const colSelectors = [
      ".item-search-input",
      ".item-hsn",
      ".item-qty",
      ".item-unit",
      ".item-price",
      ".item-disc",
      ".item-tax"
    ];

    let colIndex = colSelectors.findIndex(sel => inputEl.matches(sel));
    if (colIndex === -1) return;

    const isTextInput = inputEl.type === "text";
    if (isTextInput && (key === "ArrowLeft" || key === "ArrowRight")) {
      const len = inputEl.value.length;
      const start = inputEl.selectionStart;
      const end = inputEl.selectionEnd;
      const allSelected = (start === 0 && end === len && len > 0);

      if (key === "ArrowLeft" && start !== 0 && !allSelected) {
        return;
      }
      if (key === "ArrowRight" && end !== len && !allSelected) {
        return;
      }
    }

    if (key === "Enter") {
      event.preventDefault();
      if (colIndex < colSelectors.length - 1) {
        const nextInput = row.querySelector(colSelectors[colIndex + 1]);
        if (nextInput) {
          nextInput.focus();
          if (nextInput.select) nextInput.select();
        }
      } else {
        if (rowIndex < rows.length - 1) {
          const nextRow = rows[rowIndex + 1];
          const firstInput = nextRow.querySelector(colSelectors[0]);
          if (firstInput) {
            firstInput.focus();
            if (firstInput.select) firstInput.select();
          }
        } else {
          this.addLineItemRow();
          const updatedRows = Array.from(tbody.querySelectorAll(".est-line-item-row"));
          const newRow = updatedRows[updatedRows.length - 1];
          if (newRow) {
            const firstInput = newRow.querySelector(colSelectors[0]);
            if (firstInput) {
              setTimeout(() => {
                firstInput.focus();
                if (firstInput.select) firstInput.select();
              }, 40);
            }
          }
        }
      }
      return;
    }

    if (key === "ArrowRight") {
      if (colIndex < colSelectors.length - 1) {
        event.preventDefault();
        const nextInput = row.querySelector(colSelectors[colIndex + 1]);
        if (nextInput) {
          nextInput.focus();
          if (nextInput.select) nextInput.select();
        }
      } else {
        event.preventDefault();
        if (rowIndex < rows.length - 1) {
          const nextRow = rows[rowIndex + 1];
          const firstInput = nextRow.querySelector(colSelectors[0]);
          if (firstInput) {
            firstInput.focus();
            if (firstInput.select) firstInput.select();
          }
        } else {
          this.addLineItemRow();
          const updatedRows = Array.from(tbody.querySelectorAll(".est-line-item-row"));
          const newRow = updatedRows[updatedRows.length - 1];
          if (newRow) {
            const firstInput = newRow.querySelector(colSelectors[0]);
            if (firstInput) {
              setTimeout(() => {
                firstInput.focus();
                if (firstInput.select) firstInput.select();
              }, 40);
            }
          }
        }
      }
      return;
    }

    if (key === "ArrowLeft") {
      if (colIndex > 0) {
        event.preventDefault();
        const prevInput = row.querySelector(colSelectors[colIndex - 1]);
        if (prevInput) {
          prevInput.focus();
          if (prevInput.select) prevInput.select();
        }
      } else if (rowIndex > 0) {
        event.preventDefault();
        const prevRow = rows[rowIndex - 1];
        const lastInput = prevRow.querySelector(colSelectors[colSelectors.length - 1]);
        if (lastInput) {
          lastInput.focus();
          if (lastInput.select) lastInput.select();
        }
      }
      return;
    }

    if (key === "ArrowUp") {
      event.preventDefault();
      if (rowIndex > 0) {
        const prevRow = rows[rowIndex - 1];
        const targetInput = prevRow.querySelector(colSelectors[colIndex]);
        if (targetInput) {
          targetInput.focus();
          if (targetInput.select) targetInput.select();
        }
      }
      return;
    }

    if (key === "ArrowDown") {
      event.preventDefault();
      if (rowIndex < rows.length - 1) {
        const nextRow = rows[rowIndex + 1];
        const targetInput = nextRow.querySelector(colSelectors[colIndex]);
        if (targetInput) {
          targetInput.focus();
          if (targetInput.select) targetInput.select();
        }
      } else {
        this.addLineItemRow();
        const updatedRows = Array.from(tbody.querySelectorAll(".est-line-item-row"));
        const newRow = updatedRows[updatedRows.length - 1];
        if (newRow) {
          const targetInput = newRow.querySelector(colSelectors[colIndex]) || newRow.querySelector(colSelectors[0]);
          if (targetInput) {
            setTimeout(() => {
              targetInput.focus();
              if (targetInput.select) targetInput.select();
            }, 40);
          }
        }
      }
      return;
    }
  }

  positionProductDropdown(rowId) {
    const dropdown = document.getElementById(`est-search-dropdown-${rowId}`);
    const row = document.getElementById(rowId);
    if (!dropdown || !row) return;
    const inputEl = row.querySelector(".item-search-input");
    if (!inputEl) return;
    const rect = inputEl.getBoundingClientRect();
    dropdown.style.position = "fixed";
    dropdown.style.top = `${Math.round(rect.bottom + 3)}px`;
    dropdown.style.left = `${Math.round(rect.left)}px`;
    dropdown.style.width = `${Math.max(Math.round(rect.width), 340)}px`;
    dropdown.style.zIndex = "99999999";
  }

  onProductSearchFocus(rowId, inputEl) {
    this._renderProductSearchDropdown(rowId, inputEl.value || "");
  }

  onProductSearchInput(rowId, query) {
    if (this._prodSearchTimer) clearTimeout(this._prodSearchTimer);
    this._prodSearchTimer = setTimeout(() => {
      this._renderProductSearchDropdown(rowId, query);
    }, 120);
  }

  _renderProductSearchDropdown(rowId, query) {
    const dropdown = document.getElementById(`est-search-dropdown-${rowId}`);
    if (!dropdown) return;

    document.querySelectorAll(".product-search-dropdown").forEach(el => {
      if (el.id !== `est-search-dropdown-${rowId}`) el.style.display = "none";
    });

    const q = (query || "").trim().toLowerCase();
    const items = window.stashState.state.items || [];
    const allMatches = q
      ? items.filter(it =>
          (it.name && it.name.toLowerCase().includes(q)) ||
          (it.sku && it.sku.toLowerCase().includes(q)) ||
          (it.category && it.category.toLowerCase().includes(q)) ||
          (it.hsnSac && it.hsnSac.includes(q))
        )
      : items;

    const matches = allMatches.slice(0, 15);

    if (matches.length === 0) {
      dropdown.innerHTML = `
        <div style="padding: 12px; font-size: 12px; color: #64748B; text-align: center;">
          No matching products found for <strong>"${query}"</strong>
        </div>
        <div onclick="window.inventoryStudio.openCreateModal('${rowId}', 'estimate')" style="padding: 9px 12px; background: #EFF6FF; color: #2563EB; font-weight: 700; font-size: 12px; cursor: pointer; text-align: center; border-top: 1px solid #DBEAFE;">
          ➕ + Add "${query}" as New Product to Catalog
        </div>
      `;
      dropdown.style.display = "block";
      this.positionProductDropdown(rowId);
      return;
    }

    dropdown.innerHTML = matches.map((it, idx) => {
      const stock = Number(it.stockQuantity !== undefined ? it.stockQuantity : (it.stock || 0));
      const minStock = Number(it.minStockLevel || 5);
      const stockColor = stock <= minStock ? "#DC2626" : "#059669";
      const unitLabel = it.unit || it.baseUnit || "pcs";
      const catLabel = it.category || "AC Part";

      const isRoll = unitLabel.toLowerCase().includes('roll');
      const rLen = Number(it.lengthPerRoll || it.rollLength || 90);
      const rollCount = it.fullRolls !== undefined ? it.fullRolls : (it.totalRolls !== undefined ? it.totalRolls : (rLen > 0 ? Math.floor(stock / rLen) : stock));
      const stockText = isRoll ? `${rollCount} Roll${rollCount !== 1 ? 's' : ''}` : `${stock} ${unitLabel}`;

      return `
        <div class="search-drop-item ${idx === 0 ? 'active' : ''}"
             data-id="${it.id}"
             onclick="window.estimatesStudio.selectProduct('${rowId}', '${it.id}')">
          <div style="flex: 1; min-width: 0;">
            <div style="font-weight: 700; font-size: 12.5px; color: #0F172A; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
              ${it.name}
            </div>
            <div style="font-size: 11px; color: #64748B; display: flex; align-items: center; gap: 6px; margin-top: 2px;">
              <span style="background: #F1F5F9; color: #334155; padding: 1px 5px; border-radius: 4px; font-family: monospace; font-size: 10px; font-weight: 700;">${it.sku || 'SKU'}</span>
              <span>${catLabel}</span>
              <span>•</span>
              <span style="color: ${stockColor}; font-weight: 600;">Stock: ${stockText}</span>
            </div>
          </div>
          <div style="text-align: right; margin-left: 10px; white-space: nowrap;">
            <div style="font-size: 13px; font-weight: 800; color: #059669;">₹${it.sellingPrice || 0}</div>
            <div style="font-size: 10px; color: #94A3B8;">per ${unitLabel}</div>
          </div>
        </div>
      `;
    }).join("") + `
      <div onclick="window.inventoryStudio.openCreateModal('${rowId}', 'estimate')" style="padding: 8px 12px; background: #F8FAFC; color: #2563EB; font-weight: 700; font-size: 11.5px; cursor: pointer; text-align: center; border-top: 1px solid #E2E8F0;">
        ➕ + Add New Product to Catalog
      </div>
    `;

    dropdown.style.display = "block";
    this.positionProductDropdown(rowId);
  }

  onProductSearchKeydown(rowId, event) {
    const dropdown = document.getElementById(`est-search-dropdown-${rowId}`);
    if (!dropdown || dropdown.style.display === "none") {
      this.handleLineItemKeydown(rowId, event, event.target);
      return;
    }

    const items = dropdown.querySelectorAll(".search-drop-item");
    if (!items || items.length === 0) return;

    let activeIdx = -1;
    items.forEach((it, idx) => {
      if (it.classList.contains("active")) activeIdx = idx;
    });

    if (event.key === "ArrowDown") {
      event.preventDefault();
      const nextIdx = (activeIdx + 1) % items.length;
      items.forEach(it => it.classList.remove("active"));
      items[nextIdx].classList.add("active");
      items[nextIdx].scrollIntoView({ block: "nearest" });
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      const prevIdx = (activeIdx - 1 + items.length) % items.length;
      items.forEach(it => it.classList.remove("active"));
      items[prevIdx].classList.add("active");
      items[prevIdx].scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter") {
      event.preventDefault();
      const targetItem = activeIdx >= 0 ? items[activeIdx] : items[0];
      if (targetItem) {
        const prodId = targetItem.getAttribute("data-id");
        if (prodId) this.selectProduct(rowId, prodId);
      }
    } else if (event.key === "Escape") {
      dropdown.style.display = "none";
    }
  }

  selectProduct(rowId, itemId) {
    const row = document.getElementById(rowId);
    if (!row || !itemId) return;

    const catalogItem = (window.stashState.state.items || []).find(it => it.id === itemId);
    if (!catalogItem) return;

    const cat = (catalogItem.category || "").toLowerCase();
    const name = (catalogItem.name || "").toLowerCase();

    let chosenUnit = catalogItem.unit || catalogItem.baseUnit || "";
    if (!chosenUnit || chosenUnit === "unit") {
      if (cat.includes("gas") || name.includes("gas") || name.includes("r32") || name.includes("r410") || name.includes("r22")) {
        chosenUnit = "kg";
      } else if (cat.includes("copper") || cat.includes("cable") || cat.includes("tube") || name.includes("cable") || name.includes("pipe")) {
        chosenUnit = "metre";
      } else {
        chosenUnit = "pcs";
      }
    }

    const baseUnit = catalogItem.baseUnit || chosenUnit || "pcs";
    const basePrice = catalogItem.sellingPrice || 0;

    row.setAttribute("data-product-id", catalogItem.id);
    row.setAttribute("data-base-price", basePrice);
    row.setAttribute("data-base-unit", baseUnit);

    const searchInput = row.querySelector(".item-search-input");
    const hiddenName = row.querySelector(".item-name");
    const hsnInput = row.querySelector(".item-hsn");
    const unitInput = row.querySelector(".item-unit");
    const priceInput = row.querySelector(".item-price");
    const taxSelect = row.querySelector(".item-tax");
    const qtyInput = row.querySelector(".item-qty");

    if (searchInput) searchInput.value = catalogItem.name;
    if (hiddenName) hiddenName.value = catalogItem.name;
    if (hsnInput) hsnInput.value = catalogItem.hsnSac || "";
    if (unitInput) unitInput.value = chosenUnit;
    if (priceInput) priceInput.value = basePrice;
    const catTax = (catalogItem.taxRate !== undefined && catalogItem.taxRate !== null)
      ? catalogItem.taxRate
      : ((catalogItem.tax_rate !== undefined && catalogItem.tax_rate !== null) ? catalogItem.tax_rate : 18);
    if (taxSelect) taxSelect.value = String(catTax);

    const datalist = document.getElementById(`est-unit-options-${rowId}`);
    if (datalist) {
      datalist.innerHTML = this.getUnitOptionsHtml(chosenUnit, catalogItem.category);
    }

    const dropdown = document.getElementById(`est-search-dropdown-${rowId}`);
    if (dropdown) dropdown.style.display = "none";

    this.calculateTotals();

    if (qtyInput) {
      setTimeout(() => {
        qtyInput.focus();
        qtyInput.select();
      }, 50);
    }
  }

  onUnitChange(rowId, unit) {
    const row = document.getElementById(rowId);
    if (!row) return;

    const basePrice = parseFloat(row.getAttribute("data-base-price")) || 0;
    const baseUnit = row.getAttribute("data-base-unit") || "pcs";
    const factor = window.stashState.getUnitConversionFactor(unit, baseUnit);

    const priceEl = row.querySelector(".item-price");
    if (priceEl && basePrice > 0) {
      if (unit === "g" || unit === "gram" || unit === "grams") {
        priceEl.value = (basePrice / 1000).toFixed(2);
      } else {
        priceEl.value = (basePrice * factor).toFixed(2);
      }
    }
    this.calculateTotals();
  }

  onItemPickerChange(rowId, itemId) {
    this.selectProduct(rowId, itemId);
  }

  refreshAllItemPickers(newlyCreatedItemId = null, targetRowId = null) {
    if (targetRowId && newlyCreatedItemId) {
      this.selectProduct(targetRowId, newlyCreatedItemId);
    }
    this.calculateTotals();
  }

  removeLineItemRow(rowId) {
    const row = document.getElementById(rowId);
    if (row) {
      row.remove();
      this.calculateTotals();
    }
  }

  calculateTotals() {
    const rows = document.querySelectorAll(".est-line-item-row");
    const isInterState = document.getElementById("est-form-tax-mode")?.value === "inter";
    const applyGst = document.getElementById("est-form-apply-gst")?.value !== "no";
    const currency = document.getElementById("est-form-currency")?.value || window.stashState.state.company.currency || "INR";

    const items = [];
    rows.forEach(r => {
      const qty = parseFloat(r.querySelector(".item-qty")?.value) || 0;
      const unit = r.querySelector(".item-unit")?.value || "unit";
      const price = parseFloat(r.querySelector(".item-price")?.value) || 0;
      const disc = parseFloat(r.querySelector(".item-disc")?.value) || 0;
      const taxRate = applyGst ? (parseFloat(r.querySelector(".item-tax")?.value) || 0) : 0;

      const raw = qty * price;
      const discAmt = raw * (disc / 100);
      const net = raw - discAmt;

      const amountSpan = r.querySelector(".line-row-amount");
      if (amountSpan) {
        amountSpan.textContent = window.stashState.formatCurrency(net, currency);
      }

      items.push({
        name: r.querySelector(".item-name")?.value || "Item",
        hsnSac: r.querySelector(".item-hsn")?.value || "",
        quantity: qty,
        unit: unit,
        price: price,
        discountPercent: disc,
        taxRate: taxRate
      });
    });

    const totals = window.stashState.calculateInvoiceTotals(items, 0, 18, isInterState, applyGst);

    const subtotalEl = document.getElementById("est-calc-subtotal");
    const discEl = document.getElementById("est-calc-discount");
    const taxEl = document.getElementById("est-calc-tax");
    const grandEl = document.getElementById("est-calc-grand-total");
    const breakdownEl = document.getElementById("est-calc-tax-breakdown");
    const wordsEl = document.getElementById("est-calc-amount-in-words");

    if (subtotalEl) subtotalEl.textContent = window.stashState.formatCurrency(totals.subtotal, currency);
    if (discEl) discEl.textContent = "-" + window.stashState.formatCurrency(totals.discountAmount, currency);
    if (taxEl) taxEl.textContent = window.stashState.formatCurrency(totals.taxAmount, currency);
    if (grandEl) grandEl.textContent = window.stashState.formatCurrency(totals.totalAmount, currency);

    if (breakdownEl) {
      if (!applyGst) {
        breakdownEl.textContent = `(Without GST / Exempt)`;
      } else if (isInterState) {
        breakdownEl.textContent = `(IGST: ${window.stashState.formatCurrency(totals.taxBreakdown.igst, currency)})`;
      } else {
        breakdownEl.textContent = `(CGST: ${window.stashState.formatCurrency(totals.taxBreakdown.cgst, currency)} + SGST: ${window.stashState.formatCurrency(totals.taxBreakdown.sgst, currency)})`;
      }
    }

    if (wordsEl) {
      wordsEl.textContent = window.stashState.numberToIndianWords(totals.totalAmount);
    }

    return totals;
  }

  async saveEstimate(shouldPrintAfter = false) {
    if (this.isSubmitting) return;

    const clientId = document.getElementById("est-form-client")?.value;
    const existingClient = (window.stashState?.state?.clients || []).find(c => c.id === clientId);
    const client = existingClient || {
      id: null,
      name: document.getElementById("est-form-client")?.selectedOptions?.[0]?.text || "Client",
      phone: document.getElementById("est-form-client-phone")?.value.trim() || "",
      address: document.getElementById("est-form-client-address")?.value.trim() || ""
    };

    if (!existingClient && !client.name) {
      window.stashApp.showToast("Please select a customer.", "error");
      return;
    }

    const rows = document.querySelectorAll(".est-line-item-row");
    const items = [];
    rows.forEach(r => {
      const prodId = r.getAttribute("data-product-id") || null;
      const searchInputVal = r.querySelector(".item-search-input")?.value.trim() || "";
      const hiddenName = r.querySelector(".item-name")?.value.trim() || "";
      const itemName = searchInputVal || hiddenName || "Item";
      const unit = r.querySelector(".item-unit")?.value.trim() || "pcs";
      const qty = parseFloat(r.querySelector(".item-qty")?.value) || 1;
      const price = parseFloat(r.querySelector(".item-price")?.value) || 0;
      const disc = parseFloat(r.querySelector(".item-disc")?.value) || 0;
      const tax = parseFloat(r.querySelector(".item-tax")?.value) || 0;

      if (!searchInputVal && !prodId && price <= 0) return;

      const raw = qty * price;
      const discAmt = raw * (disc / 100);
      const lineTotal = Number((raw - discAmt).toFixed(2));

      items.push({
        productId: prodId,
        itemId: prodId,
        name: itemName,
        description: itemName,
        hsnSac: r.querySelector(".item-hsn")?.value.trim() || "",
        quantity: qty,
        unit: unit,
        price: price,
        discountPercent: disc,
        taxRate: tax,
        total: lineTotal,
        amount: lineTotal
      });
    });

    if (items.length === 0) {
      window.stashApp.showToast("Please enter or select at least one item.", "error");
      return;
    }

    const isInterState = (document.getElementById("est-form-tax-mode")?.value || "intra") === "inter";
    const applyGst = document.getElementById("est-form-apply-gst")?.value !== "no";
    const totals = window.stashState.calculateInvoiceTotals(items, 0, 18, isInterState, applyGst);
    const estimateNumber = document.getElementById("est-form-number").value.trim() || window.stashState.generateEstimateNumber();

    const isEdit = Boolean(this.editingEstimateId);
    const existingEst = isEdit ? (window.stashState.state.estimates || []).find(e => e.id === this.editingEstimateId) : null;

    const payload = {
      estimateNumber: estimateNumber,
      clientId: (client.id && client.id !== 'cli-quote') ? client.id : null,
      clientName: client.name,
      clientPhone: document.getElementById("est-form-client-phone")?.value.trim() || client.phone || "",
      clientAddress: document.getElementById("est-form-client-address")?.value.trim() || client.address || "",
      dateIssued: document.getElementById("est-form-date").value,
      validUntil: document.getElementById("est-form-valid-until").value,
      placeOfSupply: document.getElementById("est-form-place-of-supply")?.value || "Tamil Nadu (33)",
      status: existingEst ? existingEst.status : "draft",
      currency: (existingEst && existingEst.currency) || window.stashState.state.company.currency || "INR",
      applyGst: applyGst,
      items: items,
      subtotal: totals.subtotal,
      discountAmount: totals.discountAmount,
      taxAmount: totals.taxAmount,
      taxBreakdown: totals.taxBreakdown,
      totalAmount: totals.totalAmount,
      notes: document.getElementById("est-form-notes").value
    };

    const btn = document.getElementById("est-save-btn");
    if (btn) { btn.disabled = true; btn.textContent = isEdit ? 'Updating...' : 'Saving...'; }
    this.isSubmitting = true;

    try {
      let savedEstId = this.editingEstimateId;
      if (isEdit) {
        if (window.apiClient) {
          await window.apiClient.updateQuotation(this.editingEstimateId, payload);
        }
        const idx = window.stashState.state.estimates.findIndex(e => e.id === this.editingEstimateId);
        if (idx !== -1) {
          window.stashState.state.estimates[idx] = { ...window.stashState.state.estimates[idx], ...payload };
        }
        window.stashApp.showToast(`Quotation ${estimateNumber} updated!`, "success");
      } else {
        const newId = "est-" + Date.now();
        payload.id = newId;
        savedEstId = newId;
        if (window.apiClient) {
          try {
            const res = await window.apiClient.createQuotation(payload);
            if (res && res.id) savedEstId = res.id;
          } catch (_) {}
        }
        const existingIdx = window.stashState.state.estimates.findIndex(e => e.id === savedEstId || (estimateNumber && e.estimateNumber === estimateNumber));
        if (existingIdx >= 0) {
          window.stashState.state.estimates[existingIdx] = { ...window.stashState.state.estimates[existingIdx], ...payload, id: savedEstId };
        } else {
          window.stashState.state.estimates.unshift({ ...payload, id: savedEstId });
        }
        window.stashApp.showToast(`Quotation ${estimateNumber} created!`, "success");
      }

      window.stashState.saveState();
      this.editingEstimateId = null;
      const modal = document.getElementById("estimate-editor-modal");
      if (modal && modal.open) modal.close();
      this.renderEstimateList();

      if (shouldPrintAfter && window.printStudio && savedEstId) {
        setTimeout(() => {
          window.printStudio.printEstimate(savedEstId);
        }, 150);
      }
    } catch (err) {
      window.stashApp.showToast(`Failed to ${isEdit ? 'update' : 'save'} quotation: ` + err.message, "error");
    } finally {
      this.isSubmitting = false;
      if (btn) {
        btn.disabled = false;
        btn.textContent = isEdit ? '💾 Update Quotation' : '💾 Save Quotation';
      }
    }
  }

  async deleteEstimate(estId) {
    if (!confirm("Delete this quotation?")) return;
    try {
      await window.apiClient.deleteQuotation(estId);
      this.renderEstimateList();
      window.stashApp.showToast("Quotation deleted.", "info");
    } catch (err) {
      window.stashApp.showToast("Failed to delete quotation: " + err.message, "error");
    }
  }

  // ─── CSV EXPORT ───────────────────────────────────────────────────────────
  exportCsv() {
    const estimates = window.stashState.state.estimates || [];
    const headers = ["Estimate #","Client","Date Issued","Valid Until","Subtotal","Tax","Total Amount","Status"];
    const rows = estimates.map(e => [
      e.estimateNumber, e.clientName, e.dateIssued, e.validUntil,
      e.subtotal, e.taxAmount, e.totalAmount, e.status
    ]);
    if (window.stashApp) window.stashApp.downloadCsv(headers, rows, "Quotations");
  }
}


window.estimatesStudio = new EstimatesStudio();
