/**
 * StashBook Payments & Integrations Studio v3.0
 * Real Business Payment Details, UPI & Bank Wire Integration,
 * Dynamic Live Customer Preview, and Invoice Payment Settlement Tracking.
 * Directly persisted to PostgreSQL & Supabase businesses.bank_details JSONB.
 */

class PaymentsIntegrationsStudio {
  constructor() {
    this.currentFilter = "all";
    this.searchQuery = "";
    this.pendingQrUrl = null;
    this.isLoaded = false;
  }

  init() {
    this.loadData();
  }

  render() {
    this.loadData();
  }

  async loadData() {
    try {
      const comp = (window.stashState && window.stashState.state && window.stashState.state.company) || {};
      const bank = comp.bankDetails || {};

      // 1. Populate Form inputs
      const setVal = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.value = val !== undefined && val !== null ? val : "";
      };

      setVal("pi-upi-number", bank.upiNumber || comp.phone || "");
      setVal("pi-upi-id", bank.upiId || "");
      setVal("pi-display-name", bank.accountName || comp.name || "");
      setVal("pi-instructions", bank.paymentInstructions || "Please mention Invoice # in UPI remarks and share screenshot on WhatsApp for instant receipt.");
      setVal("pi-bank-name", bank.bankName || "");
      setVal("pi-bank-account", bank.accountNumber || "");
      setVal("pi-bank-routing", bank.ifscOrRouting || "");

      this.pendingQrUrl = bank.qrCodeUrl || null;
      this.renderQrPreview(this.pendingQrUrl);

      // 2. Render Live Preview
      this.updateLivePreview();

      // 3. Render Real KPIs and Invoices Table
      this.renderKpis();
      this.renderInvoicesTable();

      this.isLoaded = true;
    } catch (err) {
      console.error("[PaymentsIntegrations] Load data error:", err);
    }
  }

  renderQrPreview(url) {
    const box = document.getElementById("pi-qr-preview-box");
    if (!box) return;
    if (url) {
      box.innerHTML = `<img src="${url}" alt="QR Code" style="width: 100%; height: 100%; object-fit: contain; border-radius: 6px;">`;
    } else {
      box.innerHTML = `<span style="font-size: 24px;">📱</span>`;
    }
  }

  handleQrUpload(input) {
    if (!input || !input.files || !input.files[0]) return;
    const file = input.files[0];
    if (file.size > 2 * 1024 * 1024) {
      if (window.stashApp) window.stashApp.showToast("QR code image should be under 2MB.", "warning");
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      this.pendingQrUrl = e.target.result;
      this.renderQrPreview(this.pendingQrUrl);
      this.updateLivePreview();
      if (window.stashApp) window.stashApp.showToast("QR code preview loaded! Click 'Save Payment Details' to persist.", "info");
    };
    reader.readAsDataURL(file);
  }

  clearQrCode() {
    this.pendingQrUrl = "";
    const fileInput = document.getElementById("pi-qr-input");
    if (fileInput) fileInput.value = "";
    this.renderQrPreview(null);
    this.updateLivePreview();
    if (window.stashApp) window.stashApp.showToast("Custom QR cleared. Default auto-generated UPI QR will be used.", "info");
  }

  updateLivePreview() {
    const comp = (window.stashState && window.stashState.state && window.stashState.state.company) || {};
    const bank = comp.bankDetails || {};

    const getVal = (id, fallback) => {
      const el = document.getElementById(id);
      return (el && el.value.trim()) || fallback || "";
    };

    const displayName = getVal("pi-display-name", comp.name || "Your Business Name");
    const upiId = getVal("pi-upi-id", bank.upiId || "yourbusiness@upi");
    const upiNumber = getVal("pi-upi-number", bank.upiNumber || comp.phone || "+91 98765 43210");
    const instructions = getVal("pi-instructions", "Please mention Invoice # in remarks and share payment confirmation.");
    const bankName = getVal("pi-bank-name", bank.bankName || "");
    const bankAccount = getVal("pi-bank-account", bank.accountNumber || "");
    const bankRouting = getVal("pi-bank-routing", bank.ifscOrRouting || "");

    const setText = (id, text) => {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    };

    setText("preview-display-name", displayName);
    setText("preview-upi-id", upiId);
    setText("preview-upi-number", upiNumber);

    const instrEl = document.getElementById("preview-instructions");
    if (instrEl) {
      instrEl.textContent = instructions || "Please share payment confirmation once transfer is complete.";
    }

    // Bank container
    const bankBox = document.getElementById("preview-bank-container");
    if (bankBox) {
      if (bankName || bankAccount || bankRouting) {
        bankBox.style.display = "block";
        setText("preview-bank-name", bankName || "—");
        setText("preview-bank-account", bankAccount || "—");
        setText("preview-bank-routing", bankRouting || "—");
      } else {
        bankBox.style.display = "none";
      }
    }

    // QR image preview
    const qrImg = document.getElementById("preview-qr-img");
    if (qrImg) {
      if (this.pendingQrUrl) {
        qrImg.src = this.pendingQrUrl;
      } else if (upiId && upiId !== "yourbusiness@upi") {
        // Dynamic official UPI QR intent code
        const upiString = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(displayName)}&cu=INR`;
        qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(upiString)}&margin=4`;
      } else {
        qrImg.src = "favicon.svg";
      }
    }
  }

  async savePaymentDetails() {
    const comp = (window.stashState && window.stashState.state && window.stashState.state.company) || {};
    if (!comp.bankDetails) comp.bankDetails = {};

    const getVal = (id) => {
      const el = document.getElementById(id);
      return el ? el.value.trim() : "";
    };

    const upiNumber = getVal("pi-upi-number");
    const upiId = getVal("pi-upi-id");
    const displayName = getVal("pi-display-name");

    if (!displayName) {
      if (window.stashApp) window.stashApp.showToast("Please enter Account Holder / Display Name.", "warning");
      return;
    }

    if (!upiId && !upiNumber) {
      if (window.stashApp) window.stashApp.showToast("Please provide either a UPI ID or GPay/UPI Number.", "warning");
      return;
    }

    // Update state object
    comp.bankDetails.upiNumber = upiNumber;
    comp.bankDetails.upiId = upiId;
    comp.bankDetails.accountName = displayName;
    comp.bankDetails.paymentInstructions = getVal("pi-instructions");
    comp.bankDetails.bankName = getVal("pi-bank-name");
    comp.bankDetails.accountNumber = getVal("pi-bank-account");
    comp.bankDetails.ifscOrRouting = getVal("pi-bank-routing");
    if (this.pendingQrUrl !== null) {
      comp.bankDetails.qrCodeUrl = this.pendingQrUrl;
    }

    try {
      localStorage.setItem('stashbook_company_profile', JSON.stringify(comp));
    } catch (_) {}

    // Keep Settings inputs in sync
    const setSetting = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.value = val || "";
    };
    setSetting("set-upi-id", upiId);
    setSetting("set-bank-name", comp.bankDetails.bankName);
    setSetting("set-bank-account", comp.bankDetails.accountNumber);
    setSetting("set-bank-routing", comp.bankDetails.ifscOrRouting);

    const btn = document.querySelector('button[onclick*="savePaymentDetails"]');
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = `<span>⏳ Saving...</span>`;
    }

    try {
      if (window.apiClient && typeof window.apiClient.updateBusiness === "function") {
        await window.apiClient.updateBusiness(comp);
      }
      if (window.stashState) window.stashState.saveState();

      if (window.stashApp) {
        window.stashApp.showToast("Business payment details & UPI setup saved successfully!", "success");
      }
      this.updateLivePreview();
    } catch (err) {
      console.error("[PaymentsIntegrations] Save error:", err);
      if (window.stashApp) window.stashApp.showToast("Saved locally. Backend sync warning: " + err.message, "info");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = `<span>💾 Save Payment Details</span>`;
      }
    }
  }

  copyPreviewText(type) {
    const comp = (window.stashState && window.stashState.state && window.stashState.state.company) || {};
    const bank = comp.bankDetails || {};
    let textToCopy = "";

    if (type === "upi") {
      const input = document.getElementById("pi-upi-id");
      textToCopy = (input && input.value.trim()) || bank.upiId || "";
    } else {
      const input = document.getElementById("pi-upi-number");
      textToCopy = (input && input.value.trim()) || bank.upiNumber || comp.phone || "";
    }

    if (!textToCopy) {
      if (window.stashApp) window.stashApp.showToast("No detail configured to copy.", "warning");
      return;
    }

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(textToCopy);
    } else {
      const ta = document.createElement("textarea");
      ta.value = textToCopy;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }

    if (window.stashApp) {
      window.stashApp.showToast(`Copied ${type === "upi" ? "UPI ID" : "Phone Number"}: ${textToCopy}`, "success");
    }
  }

  renderKpis() {
    const invoices = (window.stashState && window.stashState.state && window.stashState.state.invoices) || [];
    const curr = (window.stashState && window.stashState.state && window.stashState.state.company.currency) || "INR";
    const fmt = (v) => window.stashState ? window.stashState.formatCurrency(v, curr) : `₹${v}`;

    let totalInvoiced = 0;
    let totalPaid = 0;
    let totalPending = 0;
    let totalOverdue = 0;
    let paidCount = 0;
    let pendingCount = 0;
    let overdueCount = 0;

    const todayStr = new Date().toISOString().split("T")[0];

    invoices.forEach(inv => {
      const total = Number(inv.totalAmount || 0);
      const paid = Number(inv.amountPaid !== undefined && inv.amountPaid !== null ? inv.amountPaid : (inv.status === "paid" ? total : 0));
      const due = Number(inv.balanceDue !== undefined && inv.balanceDue !== null ? inv.balanceDue : Math.max(0, total - paid));

      totalInvoiced += total;
      totalPaid += paid;

      if (inv.status === "paid" || due <= 0) {
        paidCount++;
      } else {
        totalPending += due;
        pendingCount++;
        if (inv.dueDate && inv.dueDate < todayStr) {
          totalOverdue += due;
          overdueCount++;
        }
      }
    });

    const setText = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };

    setText("pi-kpi-total", fmt(totalInvoiced));
    setText("pi-kpi-total-sub", `${invoices.length} total invoices`);

    setText("pi-kpi-success", fmt(totalPaid));
    setText("pi-kpi-success-sub", `${paidCount} settled invoices`);

    setText("pi-kpi-pending", fmt(totalPending));
    setText("pi-kpi-pending-sub", `${pendingCount} awaiting payment`);

    setText("pi-kpi-failed", fmt(totalOverdue));
    setText("pi-kpi-failed-sub", `${overdueCount} past due date`);

    const clientsCount = (window.stashState && window.stashState.state && window.stashState.state.clients && window.stashState.state.clients.length) || 0;
    setText("pi-kpi-refunded", String(clientsCount));
    setText("pi-kpi-refunded-sub", "Registered debtors");
  }

  setFilter(filter) {
    this.currentFilter = filter;
    document.querySelectorAll(".pi-filter-chip").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.filter === filter);
    });
    this.renderInvoicesTable();
  }

  setSearch(query) {
    this.searchQuery = (query || "").toLowerCase().trim();
    this.renderInvoicesTable();
  }

  renderInvoicesTable() {
    const tbody = document.getElementById("pi-invoices-tbody");
    if (!tbody) return;

    const invoices = (window.stashState && window.stashState.state && window.stashState.state.invoices) || [];
    const curr = (window.stashState && window.stashState.state && window.stashState.state.company.currency) || "INR";
    const fmt = (v) => window.stashState ? window.stashState.formatCurrency(v, curr) : `₹${v}`;
    const todayStr = new Date().toISOString().split("T")[0];

    let filtered = invoices.filter(inv => {
      // Status filter
      if (this.currentFilter === "paid" && (inv.status !== "paid" || Number(inv.balanceDue || 0) > 0.005)) return false;
      if (this.currentFilter === "partial") {
        const isPartial = inv.status === "partial" || inv.status === "partially_paid" || (Number(inv.amountPaid || 0) > 0 && Number(inv.balanceDue || 0) > 0.005);
        if (!isPartial) return false;
      }
      if (this.currentFilter === "pending") {
        const isPending = (inv.status === "pending" || inv.status === "unpaid") && (Number(inv.amountPaid || 0) <= 0.005);
        if (!isPending) return false;
      }
      if (this.currentFilter === "overdue") {
        const isOverdue = inv.status !== "paid" && (Number(inv.balanceDue || 0) > 0.005) && inv.dueDate && inv.dueDate < todayStr;
        if (!isOverdue) return false;
      }

      // Search filter
      if (this.searchQuery) {
        const matchNum = (inv.invoiceNumber || "").toLowerCase().includes(this.searchQuery);
        const matchClient = (inv.clientName || "").toLowerCase().includes(this.searchQuery);
        return matchNum || matchClient;
      }
      return true;
    });

    if (!filtered.length) {
      tbody.innerHTML = `
        <tr>
          <td colspan="8" style="text-align: center; padding: 28px; color: var(--sb-text-muted);">
            No matching invoices found for this filter.
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = filtered.map(inv => {
      const isPaid = inv.status === "paid" || (inv.balanceDue !== undefined && Number(inv.balanceDue) <= 0.005);
      const isPartial = !isPaid && (inv.status === "partial" || inv.status === "partially_paid" || Number(inv.amountPaid || 0) > 0);
      const isOverdue = !isPaid && inv.dueDate && inv.dueDate < todayStr;
      const statusKey = isPaid ? "paid" : (isOverdue ? "overdue" : (isPartial ? "partial" : "pending"));
      const statusLabel = isPaid ? "PAID" : (isOverdue ? "OVERDUE" : (isPartial ? "PARTIAL" : "PENDING"));
      const balance = inv.balanceDue !== undefined && inv.balanceDue !== null ? Number(inv.balanceDue) : (isPaid ? 0 : Number(inv.totalAmount || 0));

      return `
        <tr class="table-row">
          <td class="table-cell" data-label="Invoice #">
            <span style="font-family: monospace; font-weight: 700; color: var(--sb-blue-primary); cursor: pointer;" onclick="window.stashApp.switchView('invoices'); window.invoiceStudio.previewInvoice('${inv.id}')">
              ${inv.invoiceNumber}
            </span>
          </td>
          <td class="table-cell" data-label="Customer">
            <strong>${inv.clientName || "—"}</strong>
          </td>
          <td class="table-cell" data-label="Date">${inv.dateIssued || "—"}</td>
          <td class="table-cell" data-label="Due Date">${inv.dueDate || "—"}</td>
          <td class="table-cell" data-label="Total" style="text-align: right; font-weight: 700;">
            ${fmt(inv.totalAmount || 0)}
          </td>
          <td class="table-cell" data-label="Balance Due" style="text-align: right; font-weight: 800; color: ${balance > 0 ? '#DC2626' : '#059669'};">
            ${fmt(balance)}
            ${isPartial && inv.amountPaid ? `<div style="font-size: 11px; font-weight: 600; color: #059669;">Paid: ${fmt(inv.amountPaid)}</div>` : ''}
          </td>
          <td class="table-cell" data-label="Status">
            <span class="status-pill status-${statusKey}">
              <span class="status-dot"></span>${statusLabel}
            </span>
          </td>
          <td class="table-cell" data-label="Actions">
            <div class="pi-card-actions-group">
              ${!isPaid ? `
                <button type="button" class="btn btn-primary-green btn-sm" onclick="window.invoiceStudio.openRequestPaymentModal('${inv.id}')" title="Request Payment via WhatsApp">
                  💬 Request Pay
                </button>
                <button type="button" class="btn btn-glass btn-sm" onclick="window.invoiceStudio.openRecordPaymentModal('${inv.id}')" title="Record Manual Payment">
                  💳 Record
                </button>
              ` : `
                <button type="button" class="btn btn-glass btn-sm" onclick="window.invoiceStudio.openRequestPaymentModal('${inv.id}')" title="Share Payment Receipt">
                  💬 Share Receipt
                </button>
              `}
              <button type="button" class="btn btn-glass btn-sm" onclick="window.stashApp.switchView('invoices'); window.invoiceStudio.previewInvoice('${inv.id}')" title="View Full Invoice">
                📄 View
              </button>
            </div>
          </td>
        </tr>
      `;
    }).join("");
  }
}

// Global Singleton
window.paymentsIntegrationsStudio = new PaymentsIntegrationsStudio();
