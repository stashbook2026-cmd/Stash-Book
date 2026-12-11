/**
 * StashBook Vendor Bills Studio
 * Complete vendor bill lifecycle: create, record payments, track overdue, export CSV.
 */

class VendorBillsStudio {
  constructor() {
    this.searchQuery = "";
    this.filterStatus = "all";
    this.chartTimeframe = "30D";
    this.editingBillId = null;
  }

  init() {
    this.render();
  }

  render() {
    window.stashState.updateOverdueStatuses();
    this.renderKPIs();
    this.renderChart();
    this.renderBillsList();
    this.renderUpcomingPayments();
  }

  // ─── KPI CARDS ────────────────────────────────────────────────────────────
  renderKPIs() {
    const bills = window.stashState.state.vendorBills || [];
    const today = new Date().toISOString().split("T")[0];

    let totalBills = bills.length;
    let totalPayable = 0;
    let paidCount = 0;
    let pendingCount = 0;
    let overdueCount = 0;

    bills.forEach(b => {
      if (b.status === "paid") paidCount++;
      else if (b.status === "overdue") { overdueCount++; totalPayable += Number(b.balanceDue || 0); }
      else { pendingCount++; totalPayable += Number(b.balanceDue || 0); }
    });

    const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    set("vb-kpi-total-bills", totalBills);
    set("vb-kpi-total-payable", window.stashState.formatCurrency(totalPayable));
    set("vb-kpi-paid-bills", paidCount);
    set("vb-kpi-pending-bills", pendingCount);
    set("vb-kpi-overdue-bills", overdueCount);
    set("nav-purchases-count", totalBills);
    set("nav-vendor-bills-count", totalBills);
  }

  // ─── CHART ────────────────────────────────────────────────────────────────
  renderChart() {
    const container = document.getElementById("vb-chart-container");
    if (!container) return;

    const bills = window.stashState.state.vendorBills || [];
    const tf = this.chartTimeframe;
    const now = new Date();

    // Build buckets
    let buckets = [];
    if (tf === "7D") {
      for (let i = 6; i >= 0; i--) {
        const d = new Date(now); d.setDate(d.getDate() - i);
        buckets.push({ label: d.toLocaleDateString("en-US",{weekday:"short"}), dateStr: d.toISOString().split("T")[0], created:0, paid:0, pending:0 });
      }
      buckets.forEach(b => {
        bills.forEach(bill => {
          if (bill.billDate === b.dateStr) b.created += Number(bill.totalAmount||0);
          if (bill.status === "paid" && bill.billDate === b.dateStr) b.paid += Number(bill.totalAmount||0);
          if ((bill.status === "pending"||bill.status==="partially_paid") && bill.billDate === b.dateStr) b.pending += Number(bill.balanceDue||0);
        });
      });
    } else if (tf === "30D") {
      for (let w = 3; w >= 0; w--) {
        const wStart = new Date(now); wStart.setDate(now.getDate() - w*7 - 6);
        const wEnd = new Date(now); wEnd.setDate(now.getDate() - w*7);
        buckets.push({ label:`Wk ${4-w}`, weekStart:wStart.toISOString().split("T")[0], weekEnd:wEnd.toISOString().split("T")[0], created:0, paid:0, pending:0 });
      }
      buckets.forEach(b => {
        bills.forEach(bill => {
          if (bill.billDate >= b.weekStart && bill.billDate <= b.weekEnd) {
            b.created += Number(bill.totalAmount||0);
            if (bill.status==="paid") b.paid += Number(bill.totalAmount||0);
            else b.pending += Number(bill.balanceDue||0);
          }
        });
      });
    } else if (tf === "90D") {
      for (let m = 2; m >= 0; m--) {
        const d = new Date(now.getFullYear(), now.getMonth()-m, 1);
        buckets.push({ label:d.toLocaleDateString("en-US",{month:"short"}), month:d.getMonth(), year:d.getFullYear(), created:0, paid:0, pending:0 });
      }
      buckets.forEach(b => {
        bills.forEach(bill => {
          if (!bill.billDate) return;
          const bd = new Date(bill.billDate);
          if (bd.getMonth()===b.month && bd.getFullYear()===b.year) {
            b.created += Number(bill.totalAmount||0);
            if (bill.status==="paid") b.paid += Number(bill.totalAmount||0);
            else b.pending += Number(bill.balanceDue||0);
          }
        });
      });
    } else {
      for (let m = 11; m >= 0; m--) {
        const d = new Date(now.getFullYear(), now.getMonth()-m, 1);
        buckets.push({ label:d.toLocaleDateString("en-US",{month:"short"}), month:d.getMonth(), year:d.getFullYear(), created:0, paid:0, pending:0 });
      }
      buckets.forEach(b => {
        bills.forEach(bill => {
          if (!bill.billDate) return;
          const bd = new Date(bill.billDate);
          if (bd.getMonth()===b.month && bd.getFullYear()===b.year) {
            b.created += Number(bill.totalAmount||0);
            if (bill.status==="paid") b.paid += Number(bill.totalAmount||0);
            else b.pending += Number(bill.balanceDue||0);
          }
        });
      });
    }

    const hasData = buckets.some(b => b.created > 0 || b.paid > 0 || b.pending > 0);
    if (!hasData) {
      container.innerHTML = `
        <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:180px;color:var(--sb-text-muted);">
          <div style="font-size:36px;margin-bottom:8px;">📄</div>
          <div style="font-weight:600;font-size:14px;">No vendor bill data yet</div>
          <div style="font-size:12px;margin-top:4px;">Create vendor bills to see payment trends here.</div>
        </div>`;
      return;
    }

    const width = 800, height = 180, pad = { top: 20, right: 20, bottom: 28, left: 55 };
    const innerW = width - pad.left - pad.right, innerH = height - pad.top - pad.bottom;
    const maxVal = Math.max(...buckets.map(b => Math.max(b.created, b.paid, b.pending)), 10) * 1.15;
    const getY = v => height - pad.bottom - (Math.max(v, 0) / maxVal) * innerH;
    const baseY = height - pad.bottom;

    const groupCount = buckets.length;
    const groupWidth = innerW / (groupCount || 1);
    const barSpacing = 2;
    const barW = Math.min(Math.max((groupWidth - 14) / 3 - barSpacing, 4), 20);

    const fmt = v => window.stashState.formatCurrency(v);
    const yLabels = [0.25, 0.5, 0.75, 1].map(f => ({ y: getY(maxVal * f), val: fmt(maxVal * f) }));

    const barsSvg = buckets.map((b, i) => {
      const groupCenterX = pad.left + (i + 0.5) * groupWidth;
      const created = Math.max(Number(b.created || 0), 0);
      const paid = Math.max(Number(b.paid || 0), 0);
      const pending = Math.max(Number(b.pending || 0), 0);

      const createdH = Math.abs(getY(created) - baseY);
      const createdY = baseY - createdH;
      const createdX = groupCenterX - barW * 1.5 - barSpacing;

      const paidH = Math.abs(getY(paid) - baseY);
      const paidY = baseY - paidH;
      const paidX = groupCenterX - barW * 0.5;

      const pendingH = Math.abs(getY(pending) - baseY);
      const pendingY = baseY - pendingH;
      const pendingX = groupCenterX + barW * 0.5 + barSpacing;

      return `
        <g class="vb-chart-group" data-label="${b.label}"
           data-created="${created}" data-paid="${paid}" data-pending="${pending}"
           style="cursor:pointer;" tabindex="0">
          <!-- Hit Area -->
          <rect x="${groupCenterX - groupWidth / 2}" y="${pad.top}" width="${groupWidth}" height="${innerH}"
                fill="transparent" class="vb-chart-hit-area"/>

          <!-- Bills Created Bar -->
          <rect x="${createdX}" y="${createdY}" width="${barW}" height="${Math.max(createdH, 1)}"
                rx="2" fill="#2563EB" class="vb-chart-bar vb-bar-created">
            <title>Bills Created: ${fmt(created)}</title>
          </rect>

          <!-- Paid Bar -->
          <rect x="${paidX}" y="${paidY}" width="${barW}" height="${Math.max(paidH, 1)}"
                rx="2" fill="#10B981" class="vb-chart-bar vb-bar-paid">
            <title>Paid: ${fmt(paid)}</title>
          </rect>

          <!-- Pending Bar -->
          <rect x="${pendingX}" y="${pendingY}" width="${barW}" height="${Math.max(pendingH, 1)}"
                rx="2" fill="#F59E0B" class="vb-chart-bar vb-bar-pending">
            <title>Pending: ${fmt(pending)}</title>
          </rect>

          <!-- X Axis Label -->
          <text x="${groupCenterX}" y="${height - 8}" font-size="10" font-weight="600" fill="#64748B" text-anchor="middle">
            ${b.label}
          </text>
        </g>
      `;
    }).join('');

    container.innerHTML = `
      <div style="position:relative;width:100%;">
        <svg class="chart-svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" style="width:100%;height:${height}px;">
          <!-- Horizontal Grid Lines & Y-Labels -->
          ${yLabels.map(yl => `
            <line x1="${pad.left}" y1="${yl.y}" x2="${width - pad.right}" y2="${yl.y}" class="chart-grid-line" stroke="rgba(148,163,184,0.18)" stroke-dasharray="3,3"/>
            <text x="${pad.left - 6}" y="${yl.y + 4}" font-size="9" font-weight="600" fill="#94A3B8" text-anchor="end">${yl.val}</text>
          `).join('')}

          <!-- Zero Baseline -->
          <line x1="${pad.left}" y1="${baseY}" x2="${width - pad.right}" y2="${baseY}" stroke="#94A3B8" stroke-width="1.2" opacity="0.6"/>

          <!-- Grouped Bars -->
          ${barsSvg}
        </svg>

        <div id="vb-chart-tooltip" class="chart-tooltip" style="position:absolute;pointer-events:none;opacity:0;transition:opacity 0.12s ease;z-index:20;background:rgba(15,23,42,0.95);border:1px solid rgba(255,255,255,0.15);border-radius:8px;padding:8px 12px;font-size:12px;color:white;box-shadow:0 8px 24px rgba(0,0,0,0.3);"></div>
        <div class="chart-legend" style="display:flex;justify-content:center;gap:18px;margin-top:8px;font-size:12px;font-weight:600;color:var(--sb-text-muted);">
          <span class="legend-item" style="display:inline-flex;align-items:center;gap:5px;"><span class="legend-dot" style="display:inline-block;width:10px;height:10px;border-radius:2px;background:#2563EB"></span>Bills Created</span>
          <span class="legend-item" style="display:inline-flex;align-items:center;gap:5px;"><span class="legend-dot" style="display:inline-block;width:10px;height:10px;border-radius:2px;background:#10B981"></span>Paid</span>
          <span class="legend-item" style="display:inline-flex;align-items:center;gap:5px;"><span class="legend-dot" style="display:inline-block;width:10px;height:10px;border-radius:2px;background:#F59E0B"></span>Pending</span>
        </div>
      </div>`;

    // Interactive Tooltips
    const tip = container.querySelector("#vb-chart-tooltip");
    container.querySelectorAll(".vb-chart-group").forEach(grp => {
      const showTip = (e) => {
        const label = grp.dataset.label;
        const created = Number(grp.dataset.created || 0);
        const paid = Number(grp.dataset.paid || 0);
        const pending = Number(grp.dataset.pending || 0);

        tip.innerHTML = `
          <div style="font-weight:700;margin-bottom:4px;border-bottom:1px solid rgba(255,255,255,0.15);padding-bottom:2px;">${label}</div>
          <div style="color:#60A5FA;">Created: ${fmt(created)}</div>
          <div style="color:#34D399;">Paid: ${fmt(paid)}</div>
          <div style="color:#FBBF24;">Pending: ${fmt(pending)}</div>
        `;

        const r = grp.getBoundingClientRect();
        const cr = container.getBoundingClientRect();
        const left = Math.max(10, Math.min(r.left - cr.left + (r.width / 2) - 60, cr.width - 150));
        tip.style.left = `${left}px`;
        tip.style.top = `10px`;
        tip.style.opacity = "1";
      };

      grp.addEventListener("mouseenter", showTip);
      grp.addEventListener("focus", showTip);
      grp.addEventListener("mouseleave", () => { tip.style.opacity = "0"; });
      grp.addEventListener("blur", () => { tip.style.opacity = "0"; });
    });
  }

  setChartTimeframe(tf) {
    this.chartTimeframe = tf;
    // Update active button
    document.querySelectorAll(".vb-tf-btn").forEach(b=>b.classList.remove("active"));
    document.querySelector(`.vb-tf-btn[data-tf="${tf}"]`)?.classList.add("active");
    this.renderChart();
  }

  // ─── BILLS LIST ───────────────────────────────────────────────────────────
  renderBillsList() {
    const tbody = document.getElementById("vendor-bills-table-body");
    const countBadge = document.getElementById("nav-purchases-count") || document.getElementById("nav-vendor-bills-count");
    if (!tbody) return;

    let bills = (window.stashState.state.vendorBills || []).slice();
    if (countBadge) countBadge.textContent = bills.length;

    // Filter by status
    if (this.filterStatus !== "all") {
      bills = bills.filter(b => b.status === this.filterStatus);
    }
    // Search
    if (this.searchQuery) {
      const q = this.searchQuery.toLowerCase();
      bills = bills.filter(b =>
        (b.billNumber||"").toLowerCase().includes(q) ||
        (b.vendorName||"").toLowerCase().includes(q) ||
        (Array.isArray(b.items) && b.items.some(it => (it.description || it.name || "").toLowerCase().includes(q)))
      );
    }

    if (bills.length === 0) {
      tbody.innerHTML = `
        <tr><td colspan="10" style="text-align:center;padding:48px;color:var(--sb-text-muted);">
          <div style="font-size:36px;margin-bottom:8px;">📄</div>
          <div style="font-weight:600;font-size:15px;">No vendor bills found</div>
          <div style="font-size:12.5px;margin-top:4px;">Click "+ Create Purchase Bill" to create your first bill and track payables.</div>
        </td></tr>`;
      return;
    }

    const curr = window.stashState.state.company.currency;
    const esc = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    tbody.innerHTML = bills.map(bill => {
      const statusLabels = { draft:"Draft", pending:"Pending", partially_paid:"Partially Paid", paid:"Paid", overdue:"Overdue" };
      const statusKey = bill.status === "partially_paid" ? "partial" : bill.status;
      const statusLabel = statusLabels[bill.status] || bill.status;
      const itemNamesHtml = Array.isArray(bill.items) && bill.items.length > 0
        ? bill.items.map(it => {
            const iName = esc(it.description || it.name || "Item");
            const iQty = Number(it.quantity || 1);
            return `<div style="font-size:12px;line-height:1.35;color:#1E293B;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:220px;" title="${iName} (${iQty})">${iName} <span style="color:#059669;font-weight:700;">×${iQty}</span></div>`;
          }).join("")
        : `<span style="color:#94A3B8;font-size:12px;">—</span>`;
      return `
        <tr class="table-row">
          <td class="table-cell" data-label="Bill #"><span style="font-family:monospace;font-weight:700;color:var(--sb-blue-primary);">${esc(bill.billNumber)}</span></td>
          <td class="table-cell" data-label="Vendor"><strong>${esc(bill.vendorName || "—")}</strong></td>
          <td class="table-cell" data-label="Products / Items">${itemNamesHtml}</td>
          <td class="table-cell" data-label="Bill Date">${bill.billDate || "—"}</td>
          <td class="table-cell" data-label="Due Date">${bill.dueDate || "—"}</td>
          <td class="table-cell" data-label="Total" style="font-weight:700;">${window.stashState.formatCurrency(bill.totalAmount||0, curr)}</td>
          <td class="table-cell" data-label="Paid" style="color:#059669;font-weight:600;">${window.stashState.formatCurrency(bill.amountPaid||0, curr)}</td>
          <td class="table-cell" data-label="Balance Due" style="font-weight:700;color:${bill.balanceDue>0?'#DC2626':'#059669'};">${window.stashState.formatCurrency(bill.balanceDue||0, curr)}</td>
          <td class="table-cell" data-label="Status"><span class="status-pill status-${statusKey}"><span class="status-dot"></span>${statusLabel}</span></td>
          <td class="table-cell" data-label="Actions">
            <div class="vendor-bill-actions-group">
              <button class="btn btn-glass btn-sm" onclick="window.vendorBillsStudio.viewBill('${bill.id}')">View</button>
              <button class="btn btn-glass btn-sm" onclick="window.vendorBillsStudio.openEditModal('${bill.id}')">Edit</button>
              <button class="btn btn-glass btn-sm" onclick="window.invoiceShareStudio.openUnifiedShareModal('${bill.id}', 'vendor_bill')" title="Share Bill">↗ Share</button>
              <button class="btn btn-glass btn-sm" onclick="window.printStudio.printVendorBill('${bill.id}')" title="Print Vendor Bill">🖨 Print</button>
              <button class="btn btn-glass btn-sm" onclick="window.vendorBillsStudio.openRecordPaymentModal('${bill.id}')" ${bill.status==='paid'?'disabled':''}>Pay</button>
              <button class="btn btn-outline-danger btn-sm" onclick="window.vendorBillsStudio.deleteBill('${bill.id}')" title="Delete">🗑 Delete</button>
            </div>
          </td>
        </tr>`;
    }).join("");
  }

  // ─── UPCOMING PAYMENTS ────────────────────────────────────────────────────
  renderUpcomingPayments() {
    const container = document.getElementById("vb-upcoming-tbody");
    if (!container) return;

    const bills = (window.stashState.state.vendorBills || []).filter(b => b.status !== "paid" && b.balanceDue > 0);
    bills.sort((a,b) => (a.dueDate||"").localeCompare(b.dueDate||""));
    const upcoming = bills.slice(0, 10);

    if (!upcoming.length) {
      container.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:24px;color:var(--sb-text-muted);">No upcoming payments. All bills are settled!</td></tr>`;
      return;
    }

    const today = new Date(); today.setHours(0,0,0,0);
    const curr = window.stashState.state.company.currency;

    container.innerHTML = upcoming.map(bill => {
      const due = bill.dueDate ? new Date(bill.dueDate) : null;
      let daysRem = due ? Math.ceil((due - today)/(1000*60*60*24)) : null;
      let daysLabel = "—";
      let daysColor = "var(--sb-text-main)";
      if (daysRem !== null) {
        if (daysRem < 0) { daysLabel = `${Math.abs(daysRem)}d overdue`; daysColor = "#DC2626"; }
        else if (daysRem === 0) { daysLabel = "Due today"; daysColor = "#D97706"; }
        else if (daysRem <= 7) { daysLabel = `${daysRem}d left`; daysColor = "#D97706"; }
        else { daysLabel = `${daysRem}d left`; daysColor = "#059669"; }
      }
      const statusLabel = { draft:"Draft", pending:"Pending", partially_paid:"Partially Paid", overdue:"Overdue" }[bill.status] || bill.status;
      const statusKey = bill.status === "partially_paid" ? "partial" : bill.status;
      return `
        <tr class="table-row">
          <td class="table-cell" data-label="Vendor"><strong>${bill.vendorName||"—"}</strong></td>
          <td class="table-cell" data-label="Bill #"><span style="font-family:monospace;color:var(--sb-blue-primary);">${bill.billNumber}</span></td>
          <td class="table-cell" data-label="Due Date">${bill.dueDate||"—"}</td>
          <td class="table-cell" data-label="Balance" style="font-weight:700;">${window.stashState.formatCurrency(bill.balanceDue||0, curr)}</td>
          <td class="table-cell" data-label="Timeline" style="font-weight:700;color:${daysColor};">${daysLabel}</td>
          <td class="table-cell" data-label="Status"><span class="status-pill status-${statusKey}"><span class="status-dot"></span>${statusLabel}</span></td>
        </tr>`;
    }).join("");
  }

  _getAllVendors() {
    const merged = [];
    const seenIds = new Set();
    const seenNames = new Set();
    const sources = [
      ...(window.stashState?.state?.vendors || []),
      ...((window.stashState?.state?.clients || []).filter(c => c && c.type === "vendor"))
    ];
    sources.forEach(v => {
      if (!v || !v.name) return;
      const keyName = String(v.name).trim().toLowerCase();
      if ((v.id && seenIds.has(v.id)) || (keyName && seenNames.has(keyName))) return;
      if (v.id) seenIds.add(v.id);
      if (keyName) seenNames.add(keyName);
      merged.push(v);
    });
    return merged.sort((a, b) => String(a.name).localeCompare(String(b.name)));
  }

  _populateVendorSelect(selectedId = "", selectedName = "") {
    const vSel = document.getElementById("vb-form-vendor");
    if (!vSel) return;
    const vendors = this._getAllVendors();
    const targetName = String(selectedName || "").trim().toLowerCase();
    const matched = vendors.find(v =>
      (selectedId && v.id === selectedId) ||
      (targetName && String(v.name || "").trim().toLowerCase() === targetName)
    );
    const resolvedId = matched ? matched.id : "";
    vSel.innerHTML = `<option value="">-- Select Vendor --</option>` +
      vendors.map(v => `<option value="${v.id}" ${v.id === resolvedId ? "selected" : ""}>${v.name}</option>`).join("");
  }

  onVendorSelectChange(vendorId) {
    const nameInput = document.getElementById("vb-form-vendor-name");
    if (!nameInput) return;
    if (!vendorId) {
      nameInput.value = "";
      return;
    }
    const vendor = this._getAllVendors().find(v => v.id === vendorId);
    if (vendor) nameInput.value = vendor.name;
  }

  onVendorNameInput(val) {
    const vSel = document.getElementById("vb-form-vendor");
    if (!vSel) return;
    const typed = String(val || "").trim().toLowerCase();
    if (!typed) {
      vSel.value = "";
      return;
    }
    const matched = this._getAllVendors().find(v => String(v.name || "").trim().toLowerCase() === typed);
    vSel.value = matched ? matched.id : "";
  }

  // ─── OPEN CREATE MODAL ────────────────────────────────────────────────────
  openCreateModal() {
    const modal = document.getElementById("vendor-bill-editor-modal");
    if (!modal) return;

    this.editingBillId = null;
    const titleEl = document.querySelector("#vendor-bill-editor-modal .modal-title");
    if (titleEl) titleEl.textContent = "Record Vendor Bill";
    const saveBtn = document.querySelector('#vendor-bill-editor-modal button[onclick*="saveBill"]');
    if (saveBtn) saveBtn.textContent = "Save Vendor Bill";

    this._populateVendorSelect();

    const today = new Date().toISOString().split("T")[0];
    const due30 = new Date(Date.now() + 30*86400000).toISOString().split("T")[0];

    const set = (id, val) => { const el=document.getElementById(id); if(el) el.value=val; };
    set("vb-form-vendor-name", "");
    set("vb-form-number", window.stashState.generateVendorBillNumber());
    set("vb-form-bill-date", today);
    set("vb-form-due-date", due30);
    set("vb-form-ref", "");
    set("vb-form-tax", "0");
    set("vb-form-discount", "0");
    set("vb-form-notes", "");

    const tbody = document.getElementById("vb-line-items-tbody");
    if (tbody) tbody.innerHTML = "";
    this.addBillLineItem();
    this.calculateBillTotals();

    modal.showModal();
  }

  // ─── OPEN EDIT MODAL ──────────────────────────────────────────────────────
  openEditModal(billId) {
    const bill = (window.stashState.state.vendorBills || []).find(b => b.id === billId);
    if (!bill) return;

    const modal = document.getElementById("vendor-bill-editor-modal");
    if (!modal) return;

    this.editingBillId = billId;
    const titleEl = document.querySelector("#vendor-bill-editor-modal .modal-title");
    if (titleEl) titleEl.textContent = "Edit Vendor Bill";
    const saveBtn = document.querySelector('#vendor-bill-editor-modal button[onclick*="saveBill"]');
    if (saveBtn) saveBtn.textContent = "Update Vendor Bill";

    this._populateVendorSelect(bill.vendorId, bill.vendorName);

    const set = (id, val) => { const el = document.getElementById(id); if (el) el.value = val !== undefined && val !== null ? val : ""; };
    set("vb-form-vendor-name", bill.vendorName || "");
    set("vb-form-number", bill.billNumber);
    set("vb-form-bill-date", bill.billDate);
    set("vb-form-due-date", bill.dueDate);
    set("vb-form-ref", bill.reference || "");
    const taxRateVal = bill.taxPercent !== undefined ? bill.taxPercent : (bill.subtotal > 0 ? Math.round((bill.taxAmount / bill.subtotal) * 100) : 0);
    set("vb-form-tax", taxRateVal);
    set("vb-form-discount", bill.discountPercent || 0);
    set("vb-form-notes", bill.notes || "");

    const tbody = document.getElementById("vb-line-items-tbody");
    if (tbody) tbody.innerHTML = "";
    if (bill.items && bill.items.length) {
      bill.items.forEach(it => this.addBillLineItem(it));
    } else {
      this.addBillLineItem();
    }
    this.calculateBillTotals();

    modal.showModal();
  }

  addBillLineItem(itemData = {}) {
    const tbody = document.getElementById("vb-line-items-tbody");
    if (!tbody) return;
    const rowId = "vbr-" + Math.random().toString(36).substring(2, 9);
    const items = window.stashState?.state?.items || [];
    const tr = document.createElement("tr");
    tr.id = rowId;
    tr.className = "vb-line-item-row";
    if (itemData.productId) tr.dataset.itemId = itemData.productId;
    tr.innerHTML = `
      <td class="vb-col-desc">
        <select class="glass-select vb-item-picker" onchange="window.vendorBillsStudio.onItemPickerChange('${rowId}', this.value)">
          <option value="">-- Choose from Product/Service Catalog --</option>
          ${items.map(it => `<option value="${it.id}" ${itemData.productId === it.id ? "selected" : ""}>${it.name} (${it.sku || "N/A"}) - ${window.stashState.formatCurrency(it.purchasePrice || it.price || 0)}</option>`).join("")}
        </select>
        <input type="text" class="glass-input vb-item-desc" placeholder="Item description" value="${itemData.description || ""}" oninput="window.vendorBillsStudio.onItemDescInput('${rowId}', this.value)" onchange="window.vendorBillsStudio.calculateBillTotals()">
      </td>
      <td class="vb-col-qty" data-label="Qty">
        <input type="number" class="glass-input vb-item-qty" value="${itemData.quantity || 1}" min="1" step="any" oninput="window.vendorBillsStudio.calculateBillTotals()">
      </td>
      <td class="vb-col-price" data-label="Unit Price">
        <input type="number" class="glass-input vb-item-price" value="${itemData.unitPrice || itemData.price || 0}" step="any" min="0" oninput="window.vendorBillsStudio.calculateBillTotals()">
      </td>
      <td class="vb-col-total" data-label="Total">
        <div class="vb-line-total-val" id="vbr-total-${rowId}">0.00</div>
      </td>
      <td class="vb-col-action">
        <button type="button" class="btn btn-outline-danger btn-sm vb-item-delete-btn" onclick="document.getElementById('${rowId}').remove();window.vendorBillsStudio.calculateBillTotals()" title="Remove line item">
          <span class="vb-del-text-desktop">✕</span>
          <span class="vb-del-text-mobile">🗑 Delete Item</span>
        </button>
      </td>`;
    tbody.appendChild(tr);
  }

  onItemPickerChange(rowId, itemId) {
    const row = document.getElementById(rowId);
    if (!row) return;
    if (!itemId) {
      delete row.dataset.itemId;
      return;
    }
    const item = (window.stashState?.state?.items || []).find(it => it.id === itemId);
    if (item) {
      const descInput = row.querySelector(".vb-item-desc");
      const priceInput = row.querySelector(".vb-item-price");
      if (descInput) descInput.value = item.name;
      if (priceInput) priceInput.value = item.purchasePrice || item.costPrice || item.price || 0;
      row.dataset.itemId = item.id;
      this.calculateBillTotals();
    }
  }

  onItemDescInput(rowId, val) {
    const row = document.getElementById(rowId);
    if (!row) return;
    const selectedId = row.dataset.itemId;
    if (selectedId) {
      const item = (window.stashState?.state?.items || []).find(it => it.id === selectedId);
      const typed = String(val || "").trim().toLowerCase();
      const selectedName = String(item?.name || "").trim().toLowerCase();
      if (!item || typed !== selectedName) {
        delete row.dataset.itemId;
        const picker = row.querySelector(".vb-item-picker");
        if (picker) picker.value = "";
      }
    }
  }

  calculateBillTotals() {
    const tbody = document.getElementById("vb-line-items-tbody");
    if (!tbody) return;
    let subtotal = 0;
    tbody.querySelectorAll("tr").forEach(row => {
      const qtyInput = row.querySelector(".vb-item-qty") || row.querySelectorAll("input[type=number]")[0];
      const priceInput = row.querySelector(".vb-item-price") || row.querySelectorAll("input[type=number]")[1];
      if (qtyInput && priceInput) {
        const qty = parseFloat(qtyInput.value) || 1;
        const price = parseFloat(priceInput.value) || 0;
        const lineTotal = qty * price;
        subtotal += lineTotal;
        const totalCell = row.querySelector("[id^='vbr-total-']");
        if (totalCell) totalCell.textContent = lineTotal.toFixed(2);
      }
    });
    const taxPct = parseFloat(document.getElementById("vb-form-tax")?.value)||0;
    const discPct = parseFloat(document.getElementById("vb-form-discount")?.value)||0;
    const discAmount = subtotal * (discPct/100);
    const taxAmount = (subtotal - discAmount) * (taxPct/100);
    const total = subtotal - discAmount + taxAmount;

    const set = (id, val) => { const el=document.getElementById(id); if(el) el.textContent=val; };
    set("vb-calc-subtotal", window.stashState.formatCurrency(subtotal));
    set("vb-calc-discount", "-"+window.stashState.formatCurrency(discAmount));
    set("vb-calc-tax", "+"+window.stashState.formatCurrency(taxAmount));
    set("vb-calc-total", window.stashState.formatCurrency(total));
  }

  async saveBill() {
    let vendorId = document.getElementById("vb-form-vendor")?.value || "";
    const typedVendorName = document.getElementById("vb-form-vendor-name")?.value.trim() || "";
    const billDate = document.getElementById("vb-form-bill-date")?.value;
    const dueDate = document.getElementById("vb-form-due-date")?.value;
    const billNumber = document.getElementById("vb-form-number")?.value.trim();

    if (!vendorId && !typedVendorName) { window.stashApp.showToast("Please select or enter a vendor name.", "error"); return; }
    if (!billNumber) { window.stashApp.showToast("Bill number is required.", "error"); return; }
    if (!billDate) { window.stashApp.showToast("Bill date is required.", "error"); return; }
    if (!dueDate) { window.stashApp.showToast("Due date is required.", "error"); return; }
    if (dueDate < billDate) { window.stashApp.showToast("Due date cannot be before bill date.", "error"); return; }

    const allVendors = this._getAllVendors();
    const matchedVendor = allVendors.find(v =>
      (vendorId && v.id === vendorId) ||
      (typedVendorName && String(v.name || "").trim().toLowerCase() === typedVendorName.toLowerCase())
    );

    let vendorName = typedVendorName || matchedVendor?.name || "Custom Vendor";
    if (matchedVendor) {
      vendorId = matchedVendor.id;
    } else if (typedVendorName && window.apiClient && typeof window.apiClient.createVendor === "function") {
      try {
        const vRes = await window.apiClient.createVendor({
          name: typedVendorName,
          companyName: typedVendorName,
          type: "vendor"
        });
        const createdVendor = (vRes && vRes.vendor) ? vRes.vendor : vRes;
        if (createdVendor && createdVendor.id) {
          vendorId = createdVendor.id;
          vendorName = createdVendor.name || typedVendorName;
          if (window.stashState?.state) {
            window.stashState.state.vendors = window.stashState.state.vendors || [];
            if (!window.stashState.state.vendors.some(v => v.id === vendorId)) {
              window.stashState.state.vendors.push({ ...createdVendor, type: "vendor" });
            }
          }
        }
      } catch (_) {}
    }

    const taxPct = parseFloat(document.getElementById("vb-form-tax")?.value)||0;
    // Collect line items
    const tbody = document.getElementById("vb-line-items-tbody");
    const items = [];
    let hasItem = false;
    tbody?.querySelectorAll("tr").forEach(row => {
      const desc = (row.querySelector(".vb-item-desc") || row.querySelector("input[type=text]"))?.value.trim();
      const qtyInput = row.querySelector(".vb-item-qty") || row.querySelectorAll("input[type=number]")[0];
      const priceInput = row.querySelector(".vb-item-price") || row.querySelectorAll("input[type=number]")[1];
      const qty = parseFloat(qtyInput?.value) || 1;
      const price = parseFloat(priceInput?.value) || 0;
      const prodId = row.dataset?.itemId || row.querySelector(".vb-item-picker")?.value || null;
      const matchedItem = prodId ? (window.stashState?.state?.items || []).find(it => it && it.id === prodId) : null;

      if (desc || price > 0) {
        hasItem = true;
        items.push({
          productId: prodId || null,
          itemId: prodId || null,
          name: desc || "Line Item",
          description: desc || "Line Item",
          unit: matchedItem?.unit || "pcs",
          quantity: qty,
          price: price,
          unitPrice: price,
          rate: price,
          taxRate: taxPct,
          total: Number((qty * price).toFixed(2))
        });
      }
    });

    if (!hasItem) { window.stashApp.showToast("Add at least one line item to the bill.", "error"); return; }

    const subtotal = items.reduce((s,i)=>s+i.total,0);
    const discPct = parseFloat(document.getElementById("vb-form-discount")?.value)||0;
    const discAmount = subtotal*(discPct/100);
    const taxAmount = (subtotal-discAmount)*(taxPct/100);
    const totalAmount = subtotal - discAmount + taxAmount;

    const newBill = {
      billNumber,
      vendorId: vendorId || "",
      vendorName,
      billDate,
      dueDate,
      reference: document.getElementById("vb-form-ref")?.value.trim()||"",
      items,
      subtotal: Number(subtotal.toFixed(2)),
      discountPercent: discPct,
      discountAmount: Number(discAmount.toFixed(2)),
      taxPercent: taxPct,
      taxAmount: Number(taxAmount.toFixed(2)),
      totalAmount: Number(totalAmount.toFixed(2)),
      amountPaid: this.editingBillId ? (window.stashState.state.vendorBills.find(b => b.id === this.editingBillId)?.amountPaid || 0) : 0,
      paidAmount: this.editingBillId ? (window.stashState.state.vendorBills.find(b => b.id === this.editingBillId)?.amountPaid || 0) : 0,
      balanceDue: this.editingBillId ? Math.max(0, Number((totalAmount - (window.stashState.state.vendorBills.find(b => b.id === this.editingBillId)?.amountPaid || 0)).toFixed(2))) : Number(totalAmount.toFixed(2)),
      status: this.editingBillId ? (window.stashState.state.vendorBills.find(b => b.id === this.editingBillId)?.status || "pending") : "pending",
      paymentTerms: "Net 30",
      notes: document.getElementById("vb-form-notes")?.value.trim()||""
    };

    const isEdit = Boolean(this.editingBillId);
    const btn = document.querySelector('#vendor-bill-editor-modal button[onclick*="saveBill"]');
    if (btn) { btn.disabled = true; btn.textContent = isEdit ? 'Updating...' : 'Saving...'; }

    try {
      if (isEdit) {
        await window.apiClient.updateVendorBill(this.editingBillId, newBill);
        window.stashApp.showToast(`Bill ${billNumber} updated!`, "success");
      } else {
        const createRes = await window.apiClient.createVendorBill(newBill);
        await this.syncBillItemsToStock(items, {
          serverAlreadySynced: Boolean(createRes && createRes.syncedStockOnServer)
        });
        window.stashState.saveState();
        window.stashApp.showToast(`Bill ${billNumber} created! Product catalog & stock updated.`, "success");
      }
      this.editingBillId = null;
      document.getElementById("vendor-bill-editor-modal")?.close();
      await window.stashState.initFromBackend();
      this.render();
      if (window.inventoryStudio && typeof window.inventoryStudio.renderInventoryList === 'function') {
        window.inventoryStudio.renderInventoryList();
      }
    } catch (err) {
      window.stashApp.showToast(`Failed to ${isEdit ? 'update' : 'create'} vendor bill: ` + err.message, "error");
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = isEdit ? 'Update Vendor Bill' : 'Save Vendor Bill'; }
    }
  }

  async syncBillItemsToStock(items, options = {}) {
    if (!Array.isArray(items) || items.length === 0) return;
    const { serverAlreadySynced = false } = options;
    let itemsToSync = items;

    if (serverAlreadySynced && window.apiClient && typeof window.apiClient.get === 'function') {
      try {
        const pRes = await window.apiClient.get('/api/products', { silent: true });
        const freshProducts = pRes?.products || pRes?.items;
        if (Array.isArray(freshProducts)) {
          if (window.stashState && window.stashState.state) {
            window.stashState.state.items = freshProducts;
          }
          try {
            localStorage.setItem('stashbook_items_local', JSON.stringify(freshProducts.slice(0, 100)));
          } catch (_) {}

          itemsToSync = items.filter(itm => {
            const name = (itm.description || itm.name || '').trim().toLowerCase();
            if (!name && !itm.productId) return false;
            return !freshProducts.some(p =>
              p && (
                (itm.productId && p.id === itm.productId) ||
                (name && (p.name || '').trim().toLowerCase() === name) ||
                (name && p.sku && p.sku.trim().toLowerCase() === name)
              )
            );
          });

          if (itemsToSync.length === 0) {
            if (window.inventoryStudio && typeof window.inventoryStudio.renderInventoryList === 'function') {
              window.inventoryStudio.renderInventoryList();
            }
            if (window.stashState && typeof window.stashState.triggerStateUpdate === 'function') {
              window.stashState.triggerStateUpdate();
            }
            return;
          }
        }
      } catch (_) {}
    }

    const currentItems = window.stashState.state.items || [];
    let updatedAny = false;

    for (const itm of itemsToSync) {
      const itmQty = Number(itm.quantity || 1);
      const itmPrice = Number(itm.price !== undefined ? itm.price : (itm.unitPrice || 0));
      const itmName = (itm.description || itm.name || "").trim();
      if (!itmName && !itm.productId) continue;

      let catItem = null;
      if (itm.productId) {
        catItem = currentItems.find(p => p && p.id === itm.productId);
      }
      if (!catItem && itmName) {
        const q = itmName.toLowerCase().trim();
        catItem = currentItems.find(p => {
          if (!p) return false;
          const pName = (p.name || "").toLowerCase().trim();
          const pSku = (p.sku || "").toLowerCase().trim();
          return (
            pName === q ||
            (pSku && q === pSku)
          );
        });
      }

      if (catItem) {
        // Product exists in catalog -> Increment stock quantity & update purchase price
        const curStock = Number(catItem.stockQuantity !== undefined ? catItem.stockQuantity : (catItem.stock || 0));
        const updatedStock = Number((curStock + itmQty).toFixed(4));
        catItem.stockQuantity = updatedStock;
        catItem.stock = updatedStock;
        if (itmPrice > 0) catItem.purchasePrice = itmPrice;

        try {
          const localItems = JSON.parse(localStorage.getItem('stashbook_items_local') || '[]');
          const idx = localItems.findIndex(p => p && p.id === catItem.id);
          if (idx !== -1) {
            localItems[idx].stockQuantity = updatedStock;
            localItems[idx].stock = updatedStock;
            if (itmPrice > 0) localItems[idx].purchasePrice = itmPrice;
          } else {
            localItems.push({ ...catItem });
          }
          localStorage.setItem('stashbook_items_local', JSON.stringify(localItems));
        } catch (_) {}

        if (window.apiClient && typeof window.apiClient.updateProduct === 'function' && catItem.id) {
          try {
            await window.apiClient.updateProduct(catItem.id, {
              ...catItem,
              stockQuantity: updatedStock,
              stock: updatedStock
            }, { silent: true });
          } catch (_) {}
        }
        updatedAny = true;
      } else {
        // Product does not exist -> Automatically create in Stock Management & persist to DB
        const newId = "ITEM-" + Date.now() + "-" + Math.floor(100 + Math.random() * 900);
        const cleanSku = (itmName.replace(/[^a-zA-Z0-9]/g, '').substring(0, 4).toUpperCase() || 'ITEM') + '-' + Math.floor(100 + Math.random() * 900);
        const newProduct = {
          id: newId,
          name: itmName,
          sku: cleanSku,
          type: "GOODS",
          category: "General",
          location: "Main Shop",
          stockQuantity: itmQty,
          stock: itmQty,
          minStockLevel: 5,
          purchasePrice: itmPrice,
          sellingPrice: Number(itmPrice > 0 ? (itmPrice * 1.25).toFixed(2) : 0),
          unit: (itm.unit && itm.unit !== 'unit') ? itm.unit : "pcs",
          taxRate: itm.taxRate !== undefined ? itm.taxRate : 18,
          hsnSac: itm.hsnSac || itm.hsn || ""
        };

        if (window.apiClient && typeof window.apiClient.createProduct === 'function') {
          try {
            await window.apiClient.createProduct(newProduct);
          } catch (_) {
            currentItems.unshift(newProduct);
          }
        } else {
          currentItems.unshift(newProduct);
        }
        try {
          const localItems = JSON.parse(localStorage.getItem('stashbook_items_local') || '[]');
          const filtered = localItems.filter(p => p && p.id !== newId);
          filtered.unshift(newProduct);
          localStorage.setItem('stashbook_items_local', JSON.stringify(filtered.slice(0, 100)));
        } catch (_) {}

        updatedAny = true;
      }
    }

    if (updatedAny) {
      if (window.inventoryStudio && typeof window.inventoryStudio.renderInventoryList === 'function') {
        window.inventoryStudio.renderInventoryList();
      }
      if (window.stashState && typeof window.stashState.triggerStateUpdate === 'function') {
        window.stashState.triggerStateUpdate();
      }
    }
  }

  // ─── RECORD PAYMENT ───────────────────────────────────────────────────────
  openRecordPaymentModal(billId) {
    const bill = (window.stashState.state.vendorBills||[]).find(b=>b.id===billId);
    if (!bill) return;

    const modal = document.getElementById("vb-payment-modal");
    if (!modal) return;

    const set = (id,val) => { const el=document.getElementById(id); if(el) el.value=val; };
    const setText = (id,val) => { const el=document.getElementById(id); if(el) el.textContent=val; };

    set("vbp-bill-id", billId);
    setText("vbp-bill-number", bill.billNumber);
    setText("vbp-vendor-name", bill.vendorName);
    setText("vbp-bill-total", window.stashState.formatCurrency(bill.totalAmount));
    setText("vbp-bill-balance", window.stashState.formatCurrency(bill.balanceDue));
    set("vbp-amount", "");
    set("vbp-date", new Date().toISOString().split("T")[0]);
    set("vbp-ref", "");

    modal.showModal();
  }

  async saveVendorBillPayment() {
    const billId = document.getElementById("vbp-bill-id")?.value;
    const amount = parseFloat(document.getElementById("vbp-amount")?.value)||0;
    const date = document.getElementById("vbp-date")?.value;
    const mode = document.getElementById("vbp-mode")?.value||"Bank Transfer";
    const ref = document.getElementById("vbp-ref")?.value.trim()||"";

    if (!amount || amount <= 0) { window.stashApp.showToast("Enter a valid payment amount.", "error"); return; }
    if (!date) { window.stashApp.showToast("Payment date is required.", "error"); return; }

    const bills = window.stashState.state.vendorBills||[];
    const bill = bills.find(b=>b.id===billId);
    if (!bill) { window.stashApp.showToast("Bill not found.", "error"); return; }

    if (amount > bill.balanceDue) {
      window.stashApp.showToast(`Payment exceeds balance due (${window.stashState.formatCurrency(bill.balanceDue)}).`, "error");
      return;
    }

    const btn = document.querySelector('#vb-payment-modal button[onclick*="saveVendorBillPayment"]');
    if (btn) { btn.disabled = true; btn.textContent = 'Recording...'; }

    try {
      await window.apiClient.recordVendorBillPayment(billId, {
        amount,
        paymentDate: date,
        paymentMode: mode,
        transactionRef: ref
      });
      document.getElementById("vb-payment-modal")?.close();
      await window.stashState.initFromBackend();
      window.stashApp.showToast(`Payment of ${window.stashState.formatCurrency(amount)} recorded!`, "success");
    } catch (err) {
      window.stashApp.showToast("Failed to record payment: " + err.message, "error");
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Record Payment'; }
    }
  }

  // ─── VIEW BILL ────────────────────────────────────────────────────────────
  viewBill(billId) {
    let bill = (window.stashState?.state?.vendorBills || []).find(b => String(b.id) === String(billId) || String(b.billNumber) === String(billId));
    if (!bill && window.stashState && !window.stashState.isLoaded && window.stashState.loadPromise) {
      window.stashState.loadPromise.then(() => {
        const found = (window.stashState?.state?.vendorBills || []).find(b => String(b.id) === String(billId) || String(b.billNumber) === String(billId));
        if (found) this.viewBill(billId);
      }).catch(() => {});
      return;
    }
    if (!bill) {
      if (window.stashApp) window.stashApp.showToast("Vendor bill not found or still loading...", "warning");
      return;
    }
    const curr = window.stashState.state.company.currency;
    const statusLabel = { draft:"Draft", pending:"Pending", partially_paid:"Partially Paid", paid:"Paid", overdue:"Overdue" }[bill.status]||bill.status;

    const modal = document.getElementById("vb-view-modal");
    const content = document.getElementById("vb-view-content");
    if (!modal || !content) return;
    modal.dataset.billId = bill.id;

    content.innerHTML = `
      <div style="margin-bottom:16px;display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:12px;">
        <div>
          <div style="font-size:22px;font-weight:800;">${bill.billNumber}</div>
          <div style="font-size:13px;color:var(--sb-text-muted);">Vendor: <strong>${bill.vendorName||"—"}</strong></div>
          <div style="font-size:12px;color:var(--sb-text-muted);">Bill Date: ${bill.billDate} | Due: ${bill.dueDate}</div>
        </div>
        <span class="status-pill status-${bill.status==="partially_paid"?"partial":bill.status}" style="font-size:13px;padding:5px 14px;">
          <span class="status-dot"></span>${statusLabel}
        </span>
      </div>
      <div class="table-responsive">
        <table class="data-table">
          <thead><tr><th>Description</th><th>Qty</th><th>Unit Price</th><th style="text-align:right;">Total</th></tr></thead>
          <tbody>
            ${(bill.items||[]).map(it=>`
              <tr class="table-row">
                <td class="table-cell">${it.description||it.name||"Item"}</td>
                <td class="table-cell">${it.quantity || 1}</td>
                <td class="table-cell">${window.stashState.formatCurrency(it.unitPrice || it.price || it.rate || 0, curr)}</td>
                <td class="table-cell" style="text-align:right;font-weight:700;">${window.stashState.formatCurrency(it.total !== undefined ? it.total : ((it.quantity || 1) * (it.unitPrice || it.price || it.rate || 0)), curr)}</td>
              </tr>`).join("")}
          </tbody>
        </table>
      </div>
      <div style="margin-top:16px;text-align:right;font-size:13px;">
        <div>Subtotal: <strong>${window.stashState.formatCurrency(bill.subtotal||0,curr)}</strong></div>
        ${bill.discountAmount>0?`<div>Discount: <strong style="color:#059669;">-${window.stashState.formatCurrency(bill.discountAmount,curr)}</strong></div>`:""}
        ${bill.taxAmount>0?`<div>Tax (${bill.taxPercent||0}%): <strong>${window.stashState.formatCurrency(bill.taxAmount,curr)}</strong></div>`:""}
        <div style="font-size:16px;font-weight:800;margin-top:6px;">Total: ${window.stashState.formatCurrency(bill.totalAmount||0,curr)}</div>
        <div style="color:#059669;">Paid: ${window.stashState.formatCurrency(bill.amountPaid||0,curr)}</div>
        <div style="color:${bill.balanceDue>0?"#DC2626":"#059669"};font-weight:700;">Balance Due: ${window.stashState.formatCurrency(bill.balanceDue||0,curr)}</div>
      </div>
      ${bill.notes?`<div style="margin-top:12px;font-size:12.5px;color:var(--sb-text-muted);">Notes: ${bill.notes}</div>`:""}
      ${bill.attachmentUrl ? `
        <div style="margin-top:12px;padding:10px 14px;background:rgba(59,130,246,0.06);border:1px solid rgba(59,130,246,0.2);border-radius:8px;display:flex;align-items:center;justify-content:space-between;">
          <span style="font-size:13px;font-weight:600;color:var(--sb-blue-primary);">📎 Original Scanned Bill Attached</span>
          <a href="${bill.attachmentUrl}" target="_blank" class="btn btn-glass btn-xs" style="text-decoration:none;">🔍 View Original Bill</a>
        </div>
      ` : ''}
      <div style="margin-top:18px;display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;border-top:1px solid var(--sb-border-subtle);padding-top:12px;">
        <button type="button" class="btn btn-glass btn-sm" onclick="window.printStudio.downloadVendorBillPdf('${bill.id}')">📥 Download PDF</button>
        <button type="button" class="btn btn-glass btn-sm" onclick="window.printStudio.printVendorBill('${bill.id}')">🖨 Print</button>
        <button type="button" class="btn btn-glass btn-sm" onclick="window.invoiceShareStudio.openUnifiedShareModal('${bill.id}', 'vendor_bill')">↗ Share</button>
        ${bill.attachmentUrl ? `<a href="${bill.attachmentUrl}" target="_blank" class="btn btn-glass btn-sm" style="text-decoration:none;">📎 Original Bill</a>` : ''}
        <button type="button" class="btn btn-glass btn-sm" onclick="document.getElementById('vb-view-modal').close();window.vendorBillsStudio.openEditModal('${bill.id}')">✏ Edit Bill</button>
      </div>`;

    modal.showModal();
  }

  async deleteBill(billId) {
    if (!confirm("Delete this vendor bill? This action cannot be undone.")) return;
    try {
      await window.apiClient.deleteVendorBill(billId);
      await window.stashState.initFromBackend();
      window.stashApp.showToast("Vendor bill deleted.", "info");
    } catch (err) {
      window.stashApp.showToast("Failed to delete vendor bill: " + err.message, "error");
    }
  }

  // ─── SEARCH & FILTER ──────────────────────────────────────────────────────
  setSearch(q) { this.searchQuery = q; this.renderBillsList(); }
  setFilter(status) {
    this.filterStatus = status;
    document.querySelectorAll("#vb-filter-chips .filter-chip").forEach(b=>b.classList.remove("active"));
    document.querySelector(`#vb-filter-chips .filter-chip[data-filter="${status}"]`)?.classList.add("active");
    this.renderBillsList();
  }

  // ─── CSV EXPORT ───────────────────────────────────────────────────────────
  exportCsv() {
    const bills = window.stashState.state.vendorBills||[];
    const headers = ["Bill Number","Vendor","Bill Date","Due Date","Total Amount","Paid Amount","Balance Due","Status"];
    const rows = bills.map(b=>[b.billNumber,b.vendorName,b.billDate,b.dueDate,b.totalAmount,b.amountPaid||0,b.balanceDue||0,b.status]);
    window.stashApp.downloadCsv(headers, rows, "Vendor_Bills");
  }
}

window.vendorBillsStudio = new VendorBillsStudio();
