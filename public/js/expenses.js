/**
 * StashBook Expenses Studio
 * Dedicated expense tracking with KPIs, chart, status, search, and CSV export.
 */

class ExpensesStudio {
  constructor() {
    this.searchQuery = "";
    this.filterStatus = "all";
    this.chartTimeframe = "30D";
  }

  init() {
    this.render();
  }

  render() {
    this.renderKPIs();
    this.renderChart();
    this.renderExpenseList();
  }

  // ─── KPI CARDS ────────────────────────────────────────────────────────────
  renderKPIs() {
    const expenses = window.stashState.state.expenses || [];
    const now = new Date();
    const thisMonth = now.getMonth();
    const thisYear = now.getFullYear();

    let total = 0, thisMonthTotal = 0, pending = 0;
    const categories = new Set();

    expenses.forEach(exp => {
      const amt = Number(exp.amount||0);
      total += amt;
      categories.add(exp.category||"Uncategorized");
      if (exp.status === "pending") pending += amt;
      if (exp.date) {
        const d = new Date(exp.date);
        if (d.getMonth()===thisMonth && d.getFullYear()===thisYear) thisMonthTotal += amt;
      }
    });

    const set = (id,val) => { const el=document.getElementById(id); if(el) el.textContent=val; };
    set("exp-kpi-total", window.stashState.formatCurrency(total));
    set("exp-kpi-this-month", window.stashState.formatCurrency(thisMonthTotal));
    set("exp-kpi-pending", window.stashState.formatCurrency(pending));
    set("exp-kpi-categories", categories.size);

    if (expenses.length === 0) {
      const badge = document.getElementById("nav-expenses-count");
      if (badge) badge.textContent = "0";
    } else {
      const badge = document.getElementById("nav-expenses-count");
      if (badge) badge.textContent = expenses.length;
    }
  }

  // ─── CHART ────────────────────────────────────────────────────────────────
  renderChart() {
    const container = document.getElementById("exp-chart-container");
    if (!container) return;

    const expenses = window.stashState.state.expenses || [];
    const tf = this.chartTimeframe;
    const now = new Date();
    let buckets = [];

    if (tf === "7D") {
      for (let i=6;i>=0;i--) {
        const d=new Date(now); d.setDate(d.getDate()-i);
        buckets.push({label:d.toLocaleDateString("en-US",{weekday:"short"}), dateStr:d.toISOString().split("T")[0], amount:0});
      }
      buckets.forEach(b => expenses.forEach(e => { if(e.date===b.dateStr) b.amount+=Number(e.amount||0); }));
    } else if (tf === "30D") {
      for (let w=3;w>=0;w--) {
        const wS=new Date(now); wS.setDate(now.getDate()-w*7-6);
        const wE=new Date(now); wE.setDate(now.getDate()-w*7);
        buckets.push({label:`Wk ${4-w}`, weekStart:wS.toISOString().split("T")[0], weekEnd:wE.toISOString().split("T")[0], amount:0});
      }
      buckets.forEach(b => expenses.forEach(e => { if(e.date>=b.weekStart&&e.date<=b.weekEnd) b.amount+=Number(e.amount||0); }));
    } else if (tf === "90D") {
      for (let m=2;m>=0;m--) {
        const d=new Date(now.getFullYear(),now.getMonth()-m,1);
        buckets.push({label:d.toLocaleDateString("en-US",{month:"short"}), month:d.getMonth(), year:d.getFullYear(), amount:0});
      }
      buckets.forEach(b => expenses.forEach(e => {
        if(!e.date) return;
        const d=new Date(e.date);
        if(d.getMonth()===b.month&&d.getFullYear()===b.year) b.amount+=Number(e.amount||0);
      }));
    } else {
      for (let m=11;m>=0;m--) {
        const d=new Date(now.getFullYear(),now.getMonth()-m,1);
        buckets.push({label:d.toLocaleDateString("en-US",{month:"short"}), month:d.getMonth(), year:d.getFullYear(), amount:0});
      }
      buckets.forEach(b => expenses.forEach(e => {
        if(!e.date) return;
        const d=new Date(e.date);
        if(d.getMonth()===b.month&&d.getFullYear()===b.year) b.amount+=Number(e.amount||0);
      }));
    }

    const hasData = buckets.some(b=>b.amount>0);
    if (!hasData) {
      container.innerHTML=`
        <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:160px;color:var(--sb-text-muted);">
          <div style="font-size:36px;margin-bottom:8px;">💳</div>
          <div style="font-weight:600;font-size:14px;">No expense data yet</div>
          <div style="font-size:12px;margin-top:4px;">Record your first expense to see trends here.</div>
        </div>`;
      return;
    }

    const W = 800, H = 160, pad = { top: 16, right: 16, bottom: 28, left: 55 };
    const iW = W - pad.left - pad.right, iH = H - pad.top - pad.bottom;
    const maxVal = Math.max(...buckets.map(b => b.amount), 10) * 1.15;
    const getY = v => H - pad.bottom - (Math.max(v, 0) / maxVal) * iH;
    const baseY = H - pad.bottom;

    const groupCount = buckets.length;
    const groupWidth = iW / (groupCount || 1);
    const barW = Math.min(Math.max(groupWidth - 8, 6), 26);
    const fmt = v => window.stashState.formatCurrency(v);

    const barsSvg = buckets.map((b, i) => {
      const groupCenterX = pad.left + (i + 0.5) * groupWidth;
      const amt = Math.max(Number(b.amount || 0), 0);
      const barH = Math.abs(getY(amt) - baseY);
      const barY = baseY - barH;
      const barX = groupCenterX - barW / 2;

      return `
        <g class="exp-chart-group" data-label="${b.label}" data-amount="${amt}" style="cursor:pointer;" tabindex="0">
          <rect x="${groupCenterX - groupWidth / 2}" y="${pad.top}" width="${groupWidth}" height="${iH}"
                fill="transparent" class="exp-chart-hit-area"/>
          <rect x="${barX}" y="${barY}" width="${barW}" height="${Math.max(barH, 1)}"
                rx="3" fill="#DC2626" class="exp-chart-bar">
            <title>${b.label}: ${fmt(amt)}</title>
          </rect>
          <text x="${groupCenterX}" y="${H - 8}" font-size="10" font-weight="600" fill="#64748B" text-anchor="middle">
            ${b.label}
          </text>
        </g>
      `;
    }).join('');

    container.innerHTML = `
      <div style="position:relative;width:100%;">
        <svg class="chart-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" style="width:100%;height:${H}px;">
          <line x1="${pad.left}" y1="${getY(maxVal * 0.5)}" x2="${W - pad.right}" y2="${getY(maxVal * 0.5)}" class="chart-grid-line" stroke="rgba(148,163,184,0.18)" stroke-dasharray="3,3"/>
          <line x1="${pad.left}" y1="${getY(maxVal * 0.25)}" x2="${W - pad.right}" y2="${getY(maxVal * 0.25)}" class="chart-grid-line" stroke="rgba(148,163,184,0.18)" stroke-dasharray="3,3"/>
          <text x="${pad.left - 6}" y="${getY(maxVal * 0.5) + 4}" font-size="9" font-weight="600" fill="#94A3B8" text-anchor="end">${fmt(maxVal * 0.5)}</text>
          <line x1="${pad.left}" y1="${baseY}" x2="${W - pad.right}" y2="${baseY}" stroke="#94A3B8" stroke-width="1.2" opacity="0.6"/>
          ${barsSvg}
        </svg>
        <div id="exp-chart-tooltip" class="chart-tooltip" style="position:absolute;pointer-events:none;opacity:0;transition:opacity 0.12s ease;z-index:20;background:rgba(15,23,42,0.95);border:1px solid rgba(255,255,255,0.15);border-radius:8px;padding:6px 12px;font-size:12px;color:white;box-shadow:0 8px 24px rgba(0,0,0,0.3);"></div>
        <div class="chart-legend" style="display:flex;justify-content:center;gap:18px;margin-top:6px;font-size:12px;font-weight:600;color:var(--sb-text-muted);">
          <span class="legend-item" style="display:inline-flex;align-items:center;gap:5px;"><span class="legend-dot" style="display:inline-block;width:10px;height:10px;border-radius:2px;background:#DC2626"></span>Expenses</span>
        </div>
      </div>`;

    const tip = container.querySelector("#exp-chart-tooltip");
    container.querySelectorAll(".exp-chart-group").forEach(grp => {
      const showTip = () => {
        const label = grp.dataset.label;
        const amt = Number(grp.dataset.amount || 0);
        tip.innerHTML = `
          <div style="font-weight:700;margin-bottom:2px;">${label}</div>
          <div style="color:#F87171;">Expense: ${fmt(amt)}</div>
        `;
        const r = grp.getBoundingClientRect();
        const cr = container.getBoundingClientRect();
        const left = Math.max(10, Math.min(r.left - cr.left + (r.width / 2) - 50, cr.width - 130));
        tip.style.left = `${left}px`;
        tip.style.top = `6px`;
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
    document.querySelectorAll(".exp-tf-btn").forEach(b=>b.classList.remove("active"));
    document.querySelector(`.exp-tf-btn[data-tf="${tf}"]`)?.classList.add("active");
    this.renderChart();
  }

  // ─── EXPENSE LIST ─────────────────────────────────────────────────────────
  renderExpenseList() {
    const tbody = document.getElementById("expenses-table-body");
    const countBadge = document.getElementById("nav-expenses-count");
    if (!tbody) return;

    let expenses = window.stashState.state.expenses || [];
    if (countBadge) countBadge.textContent = expenses.length;

    if (this.filterStatus !== "all") {
      expenses = expenses.filter(e => (e.status||"paid") === this.filterStatus);
    }
    if (this.searchQuery) {
      const q = this.searchQuery.toLowerCase();
      expenses = expenses.filter(e =>
        (e.expenseNumber||"").toLowerCase().includes(q) ||
        (e.vendorName||"").toLowerCase().includes(q) ||
        (e.category||"").toLowerCase().includes(q)
      );
    }

    if (expenses.length === 0) {
      tbody.innerHTML = `
        <tr><td colspan="8" style="text-align:center;padding:48px;color:var(--sb-text-muted);">
          <div style="font-size:36px;margin-bottom:8px;">💳</div>
          <div style="font-weight:600;font-size:15px;">No expenses recorded</div>
          <div style="font-size:12.5px;margin-top:4px;">Click "+ Add Expense" to log your first business expense.</div>
        </td></tr>`;
      return;
    }

    const curr = window.stashState.state.company.currency;
    tbody.innerHTML = expenses.map(exp => {
      const status = exp.status || "paid";
      return `
        <tr class="table-row">
          <td class="table-cell" data-label="Expense #"><span style="font-family:monospace;font-weight:700;color:#DC2626;">${exp.expenseNumber}</span></td>
          <td class="table-cell" data-label="Date">${exp.date}</td>
          <td class="table-cell" data-label="Vendor / Payee" style="font-weight:600;">${exp.vendorName||"General"}</td>
          <td class="table-cell" data-label="Category">
            <span style="background:rgba(37,99,235,0.08);color:var(--sb-blue-primary);padding:3px 8px;border-radius:6px;font-size:12px;font-weight:600;">${exp.category}</span>
          </td>
          <td class="table-cell" data-label="Payment Mode">${exp.paymentMode||"—"}</td>
          <td class="table-cell" data-label="Amount" style="font-weight:700;color:#DC2626;">
            ${window.stashState.formatCurrency(exp.amount,curr)}
            ${exp.taxAmount>0?`<div style="font-size:11px;color:#64748B;">Tax: ${window.stashState.formatCurrency(exp.taxAmount,curr)}</div>`:""}
          </td>
          <td class="table-cell" data-label="Status"><span class="status-pill status-${status==="paid"?"paid":"pending"}"><span class="status-dot"></span>${status==="paid"?"Paid":"Pending"}</span></td>
          <td class="table-cell" data-label="Actions">
            <div class="expense-actions-group">
              <button class="btn btn-glass btn-sm" onclick="window.printStudio.printExpense('${exp.id}')" title="Print Expense Voucher">🖨 Print</button>
              <button class="btn btn-outline-danger btn-sm" onclick="window.expensesStudio.deleteExpense('${exp.id}')" title="Delete">🗑 Delete</button>
            </div>
          </td>
        </tr>`;
    }).join("");
  }

  // ─── ADD EXPENSE MODAL ────────────────────────────────────────────────────
  openCreateModal() {
    const modal = document.getElementById("expense-editor-modal");
    if (!modal) return;

    const vendors = window.stashState.state.clients.filter(c => c.type === "vendor");
    const vendorSelect = document.getElementById("exp-form-vendor");
    if (vendorSelect) {
      vendorSelect.innerHTML = `<option value="">-- Choose Vendor or Enter Name --</option>` +
        vendors.map(v=>`<option value="${v.id}">${v.name}</option>`).join("");
    }

    const today = new Date().toISOString().split("T")[0];
    const set = (id,val) => { const el=document.getElementById(id); if(el) el.value=val; };
    set("exp-form-number", window.stashState.generateExpenseNumber());
    set("exp-form-date", today);
    set("exp-form-amount", "");
    set("exp-form-tax", "");
    set("exp-form-ref", "");
    set("exp-form-notes", "");

    modal.showModal();
  }

  async saveExpense() {
    const amount = parseFloat(document.getElementById("exp-form-amount")?.value) || 0;
    if (amount <= 0) { window.stashApp.showToast("Please enter a valid expense amount.", "error"); return; }

    const date = document.getElementById("exp-form-date")?.value;
    if (!date) { window.stashApp.showToast("Date is required.", "error"); return; }

    const vendorId = document.getElementById("exp-form-vendor")?.value;
    const vendor = window.stashState.state.clients.find(c => c.id === vendorId);
    const vendorCustom = document.getElementById("exp-form-vendor-custom")?.value.trim();
    const vendorName = vendor ? vendor.name : (vendorCustom || "Vendor");

    const category = document.getElementById("exp-form-category")?.value || "General";
    const mode = document.getElementById("exp-form-mode")?.value || "Bank";
    const ref = document.getElementById("exp-form-ref")?.value || "";
    const taxAmount = parseFloat(document.getElementById("exp-form-tax")?.value) || 0;
    const notes = document.getElementById("exp-form-notes")?.value || "";
    const expNumber = document.getElementById("exp-form-number")?.value.trim() || window.stashState.generateExpenseNumber();
    const status = document.getElementById("exp-form-status")?.value || "paid";

    const payload = {
      expenseNumber: expNumber,
      vendorId: vendorId || null,
      vendorName: vendorName,
      category: category,
      date: date,
      amount: amount,
      taxDeductible: taxAmount > 0,
      taxAmount: taxAmount,
      paymentMode: mode,
      reference: ref,
      notes: notes,
      status: status
    };

    const btn = document.querySelector('#expense-editor-modal button[onclick*="saveExpense"]');
    if (btn) { btn.disabled = true; btn.textContent = 'Saving...'; }

    try {
      await window.apiClient.createExpense(payload);
      document.getElementById("expense-editor-modal")?.close();
      await window.stashState.initFromBackend();
      this.render();
      window.stashApp.showToast(`Expense ${expNumber} recorded!`, "success");
    } catch (err) {
      window.stashApp.showToast("Failed to record expense: " + err.message, "error");
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Save Expense'; }
    }
  }

  async deleteExpense(expId) {
    if (!confirm("Delete this expense record?")) return;
    try {
      await window.apiClient.deleteExpense(expId);
      await window.stashState.initFromBackend();
      this.render();
      window.stashApp.showToast("Expense removed.", "info");
    } catch (err) {
      window.stashApp.showToast("Failed to delete expense: " + err.message, "error");
    }
  }

  setSearch(q) { this.searchQuery = q; this.renderExpenseList(); }
  setFilter(status) {
    this.filterStatus = status;
    document.querySelectorAll("#exp-filter-chips .filter-chip").forEach(b=>b.classList.remove("active"));
    document.querySelector(`#exp-filter-chips .filter-chip[data-filter="${status}"]`)?.classList.add("active");
    this.renderExpenseList();
  }

  exportCsv() {
    const expenses = window.stashState.state.expenses || [];
    const headers = ["Expense Number","Date","Vendor / Payee","Category","Payment Method","Amount","Tax","Status"];
    const rows = expenses.map(e=>[e.expenseNumber,e.date,e.vendorName,e.category,e.paymentMode||"—",e.amount,e.taxAmount||0,e.status||"paid"]);
    window.stashApp.downloadCsv(headers, rows, "Expenses");
  }
}

window.expensesStudio = new ExpensesStudio();
