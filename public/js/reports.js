/**
 * StashBook Enterprise Financial Reports & Double-Entry Accounting Hub
 * Generates P&L, Balance Sheet, Cash Flow, Tax (GSTR-1), A/R Aging, A/P Aging,
 * Item Sales Performance, and Category Expense Breakdown with Date Filters and CSV Export.
 */

class ReportsStudio {
  constructor() {
    this.currentReportTab = "pnl";
    this.dateRange = "all"; // 'all' | 'this_month' | 'last_month' | 'this_year'
  }

  init() {
    this.renderActiveReport();
    this.bindEvents();
  }

  bindEvents() {
    const reportTabs = document.querySelectorAll(".report-tab-btn");
    reportTabs.forEach(btn => {
      btn.addEventListener("click", () => {
        reportTabs.forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        this.currentReportTab = btn.getAttribute("data-report");
        this.renderActiveReport();
      });
    });
  }

  setDateRange(range) {
    this.dateRange = range;
    this.renderActiveReport();
  }

  getFilteredData() {
    const now = new Date();
    const invoices = window.stashState.state.invoices;
    const expenses = window.stashState.state.expenses;
    const payments = window.stashState.state.payments;

    if (this.dateRange === "all") {
      return { invoices, expenses, payments };
    }

    const isMatch = (dateStr) => {
      if (!dateStr) return false;
      const d = new Date(dateStr);
      if (this.dateRange === "this_month") {
        return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
      } else if (this.dateRange === "last_month") {
        const lastM = now.getMonth() === 0 ? 11 : now.getMonth() - 1;
        const lastY = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
        return d.getMonth() === lastM && d.getFullYear() === lastY;
      } else if (this.dateRange === "this_year") {
        return d.getFullYear() === now.getFullYear();
      }
      return true;
    };

    return {
      invoices: invoices.filter(i => isMatch(i.dateIssued)),
      expenses: expenses.filter(e => isMatch(e.date)),
      payments: payments.filter(p => isMatch(p.paymentDate || p.date))
    };
  }

  renderFilterBar(reportTitle, onExportCsv) {
    return `
      <div class="report-filter-bar" style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 14px; margin-bottom: 20px; padding-bottom: 16px; border-bottom: 1px solid rgba(226, 232, 240, 0.8);">
        <div class="report-title-block" style="flex: 1 1 auto; min-width: 200px;">
          <h2 class="section-h2" style="font-size: 19px; font-weight: 800; color: #0F172A; line-height: 1.3; margin: 0 0 4px 0; letter-spacing: -0.2px;">${reportTitle}</h2>
          <p class="section-p" style="font-size: 12px; color: #64748B; margin: 0;">Filter period: <strong style="color: #0F172A;">${this.dateRange.replace('_', ' ').toUpperCase()}</strong> • Generated in real-time</p>
        </div>
        <div class="report-filter-controls" style="display: inline-flex; flex-direction: row; align-items: center; gap: 10px; flex-shrink: 0;">
          <select class="glass-select report-period-select" onchange="window.reportsStudio.setDateRange(this.value)" style="width: 180px; min-width: 160px; max-width: 200px; height: 38px; border-radius: 9px; font-size: 13px; font-weight: 600; padding: 0 10px; background: #FFFFFF; border: 1px solid rgba(203, 213, 225, 0.9); box-shadow: 0 1px 3px rgba(0, 0, 0, 0.04); color: #0F172A;">
            <option value="all" ${this.dateRange === 'all' ? 'selected' : ''}>All Time</option>
            <option value="this_month" ${this.dateRange === 'this_month' ? 'selected' : ''}>This Month</option>
            <option value="last_month" ${this.dateRange === 'last_month' ? 'selected' : ''}>Last Month</option>
            <option value="this_year" ${this.dateRange === 'this_year' ? 'selected' : ''}>This Financial Year</option>
          </select>
          <div class="report-filter-actions" style="display: inline-flex; flex-direction: row; align-items: center; gap: 8px; flex-shrink: 0;">
            <button type="button" class="btn btn-glass btn-sm report-action-btn" onclick="window.reportsStudio.${onExportCsv}()" style="width: auto; min-height: 38px; height: 38px; padding: 0 16px; font-size: 13px; font-weight: 600; display: inline-flex; align-items: center; justify-content: center; gap: 6px; border-radius: 9px; white-space: nowrap;">📥 Export CSV</button>
            <button type="button" class="btn btn-primary-blue btn-sm report-action-btn" onclick="window.printStudio.printReport(window.reportsStudio.currentReportTab)" style="width: auto; min-height: 38px; height: 38px; padding: 0 16px; font-size: 13px; font-weight: 600; display: inline-flex; align-items: center; justify-content: center; gap: 6px; border-radius: 9px; white-space: nowrap;">🖨 Print Report</button>
          </div>
        </div>
      </div>
    `;
  }

  renderActiveReport() {
    const container = document.getElementById("report-display-area");
    if (!container) return;

    if (this.currentReportTab === "pnl") {
      this.renderProfitAndLoss(container);
    } else if (this.currentReportTab === "balance_sheet") {
      this.renderBalanceSheet(container);
    } else if (this.currentReportTab === "tax") {
      this.renderTaxSummary(container);
    } else if (this.currentReportTab === "items") {
      this.renderItemSalesPerformance(container);
    } else if (this.currentReportTab === "expense_breakdown") {
      this.renderExpenseBreakdown(container);
    }
  }

  // 1. PROFIT & LOSS STATEMENT
  renderProfitAndLoss(container) {
    const { invoices, expenses } = this.getFilteredData();
    // Exclude draft and cancelled invoices from operating revenue
    const activeInvoices = (invoices || []).filter(inv => inv.status !== "draft" && inv.status !== "cancelled");
    let totalSales = 0;
    let clearedRevenue = 0;
    let pendingRevenue = 0;
    let totalCogs = 0;

    activeInvoices.forEach(inv => {
      const total = Number(inv.totalAmount || 0);
      const paid = Number(inv.amountPaid !== undefined && inv.amountPaid !== null ? inv.amountPaid : (inv.status === "paid" ? total : 0));
      const due = Number(inv.balanceDue !== undefined && inv.balanceDue !== null ? inv.balanceDue : Math.max(0, total - paid));
      
      totalSales += total;
      clearedRevenue += paid;
      if (inv.status !== "paid") {
        pendingRevenue += due;
      }

      if (Array.isArray(inv.items)) {
        inv.items.forEach(itm => {
          const qty = Number(itm.quantity || 1);
          const catalogItem = (window.stashState.state.items || []).find(i => i.id === itm.productId || i.name === itm.name);
          const unitCost = Number(itm.purchasePrice || (catalogItem ? catalogItem.purchasePrice : 0)) || 0;
          totalCogs += qty * unitCost;
        });
      }
    });

    const expensesByCategory = {};
    let totalExpenses = 0;

    (expenses || []).forEach(exp => {
      const amt = Number(exp.amount || 0);
      const cat = exp.category || "General";
      expensesByCategory[cat] = (expensesByCategory[cat] || 0) + amt;
      totalExpenses += amt;
    });

    const grossProfit = totalSales - totalCogs;
    const netProfit = totalSales - totalExpenses;
    const margin = totalSales > 0 ? ((netProfit / totalSales) * 100).toFixed(1) : 0;

    container.innerHTML = `
      <div class="glass-pane report-main-pane">
        ${this.renderFilterBar("Profit & Loss Statement (P&L)", "exportPnlCsv")}

        <div class="report-two-col-grid">
          <div class="glass-pane-solid" style="padding: 18px; border-radius: 12px;">
            <div style="font-size: 12.5px; font-weight: 700; color: #059669; text-transform: uppercase; margin-bottom: 12px;">1. Operating Sales & Revenue</div>
            <table style="width: 100%; font-size: 13px; border-collapse: collapse;">
              <tr>
                <td style="padding: 6px 0;">Total Invoiced Sales (${activeInvoices.length} invoices)</td>
                <td style="padding: 6px 0; text-align: right; font-weight: 700;">${window.stashState.formatCurrency(totalSales)}</td>
              </tr>
              <tr>
                <td style="padding: 6px 0; color: #64748B;">Settled / Cleared Revenue</td>
                <td style="padding: 6px 0; text-align: right; color: #059669; font-weight: 600;">${window.stashState.formatCurrency(clearedRevenue)}</td>
              </tr>
              <tr>
                <td style="padding: 6px 0; color: #64748B;">Pending Receivables</td>
                <td style="padding: 6px 0; text-align: right; color: #2563EB;">${window.stashState.formatCurrency(pendingRevenue)}</td>
              </tr>
              ${totalCogs > 0 ? `
              <tr>
                <td style="padding: 6px 0; color: #64748B;">Cost of Goods Sold (COGS)</td>
                <td style="padding: 6px 0; text-align: right; color: #D97706;">-${window.stashState.formatCurrency(totalCogs)}</td>
              </tr>
              <tr>
                <td style="padding: 6px 0; font-weight: 600;">Gross Profit</td>
                <td style="padding: 6px 0; text-align: right; font-weight: 700; color: #059669;">${window.stashState.formatCurrency(grossProfit)}</td>
              </tr>
              ` : ""}
              <tr style="border-top: 2px solid #E2E8F0; font-weight: 800; font-size: 14px;">
                <td style="padding: 8px 0;">Gross Revenue</td>
                <td style="padding: 8px 0; text-align: right; color: #059669;">${window.stashState.formatCurrency(totalSales)}</td>
              </tr>
            </table>
          </div>

          <div class="glass-pane-solid" style="padding: 18px; border-radius: 12px;">
            <div style="font-size: 12.5px; font-weight: 700; color: #DC2626; text-transform: uppercase; margin-bottom: 12px;">2. Operating Expenses & Overheads</div>
            <table style="width: 100%; font-size: 13px; border-collapse: collapse;">
              ${Object.entries(expensesByCategory).length === 0 ? `
                <tr><td colspan="2" style="padding: 8px 0; color: #94A3B8; text-align: center;">No expenses recorded</td></tr>
              ` : Object.entries(expensesByCategory).map(([cat, amt]) => `
                <tr>
                  <td style="padding: 5px 0; color: #475569;">${cat}</td>
                  <td style="padding: 5px 0; text-align: right; font-weight: 600; color: #DC2626;">-${window.stashState.formatCurrency(amt)}</td>
                </tr>
              `).join("")}
              <tr style="border-top: 2px solid #E2E8F0; font-weight: 800; font-size: 14px;">
                <td style="padding: 8px 0;">Total Operating Overheads</td>
                <td style="padding: 8px 0; text-align: right; color: #DC2626;">-${window.stashState.formatCurrency(totalExpenses)}</td>
              </tr>
            </table>
          </div>
        </div>

        <div class="glass-pane report-stat-banner" style="background: rgba(16, 185, 129, 0.08); border-color: rgba(16, 185, 129, 0.3); padding: 18px 20px; border-radius: 12px;">
          <div>
            <div style="font-size: 12.5px; font-weight: 700; text-transform: uppercase; color: var(--sb-text-muted);">Net Operating Profit (EBITDA)</div>
            <div style="font-size: 12px; color: var(--sb-text-muted); margin-top: 2px;">Gross revenue generated minus operational costs</div>
          </div>
          <div style="text-align: right;">
            <div style="font-size: 28px; font-weight: 900; color: ${netProfit >= 0 ? '#059669' : '#DC2626'};">
              ${window.stashState.formatCurrency(netProfit)}
            </div>
            <div style="font-size: 12px; font-weight: 700; color: #059669;">
              Net Margin: ${margin}%
            </div>
          </div>
        </div>
      </div>
    `;
  }

  // 2. BALANCE SHEET SUMMARY
  renderBalanceSheet(container) {
    const metrics = window.stashState.getDashboardMetrics();
    let inventoryAssetValue = 0;
    window.stashState.state.items.forEach(it => {
      if (it.type === "goods") {
        inventoryAssetValue += (it.stock || 0) * (it.purchasePrice || (it.sellingPrice * 0.6));
      }
    });

    let accountsPayable = 0;
    const vendorBills = window.stashState.state.vendorBills || [];
    if (vendorBills.length > 0) {
      vendorBills.forEach(b => {
        if (b.status !== "paid" && b.status !== "cancelled") {
          accountsPayable += Number(b.balanceDue || 0);
        }
      });
    } else {
      const allVendors = (window.stashState.state.vendors || []).concat(
        (window.stashState.state.clients || []).filter(c => c.type === "vendor")
      );
      const seenVendors = new Set();
      allVendors.forEach(v => {
        if (!seenVendors.has(v.id)) {
          seenVendors.add(v.id);
          accountsPayable += Number(v.outstandingBalance || 0);
        }
      });
    }

    let totalTaxPayable = 0;
    window.stashState.state.invoices.forEach(inv => {
      totalTaxPayable += (inv.taxAmount || 0);
    });

    const totalAssets = metrics.totalRevenue + metrics.outstandingAmount + inventoryAssetValue;
    const totalLiabilities = accountsPayable + (totalTaxPayable * 0.5);
    const ownerEquity = totalAssets - totalLiabilities;

    container.innerHTML = `
      <div class="glass-pane report-main-pane">
        ${this.renderFilterBar("Balance Sheet (Financial Position)", "exportBalanceSheetCsv")}

        <div class="report-two-col-grid">
          <div class="glass-pane-solid" style="padding: 18px; border-radius: 12px;">
            <div style="font-size: 12.5px; font-weight: 700; color: #2563EB; text-transform: uppercase; margin-bottom: 12px;">Assets</div>
            <table style="width: 100%; font-size: 13px; border-collapse: collapse;">
              <tr>
                <td style="padding: 6px 0;">Cash & Bank Balances</td>
                <td style="padding: 6px 0; text-align: right; font-weight: 600;">${window.stashState.formatCurrency(metrics.totalRevenue - metrics.totalExpenses)}</td>
              </tr>
              <tr>
                <td style="padding: 6px 0;">Accounts Receivable (Customer Balances)</td>
                <td style="padding: 6px 0; text-align: right; font-weight: 600;">${window.stashState.formatCurrency(metrics.outstandingAmount)}</td>
              </tr>
              <tr>
                <td style="padding: 6px 0;">Inventory Goods in Stock</td>
                <td style="padding: 6px 0; text-align: right; font-weight: 600;">${window.stashState.formatCurrency(inventoryAssetValue)}</td>
              </tr>
              <tr style="border-top: 2px solid #E2E8F0; font-weight: 800; font-size: 14px;">
                <td style="padding: 8px 0;">Total Assets</td>
                <td style="padding: 8px 0; text-align: right; color: #2563EB;">${window.stashState.formatCurrency(totalAssets)}</td>
              </tr>
            </table>
          </div>

          <div class="glass-pane-solid" style="padding: 18px; border-radius: 12px;">
            <div style="font-size: 12.5px; font-weight: 700; color: #D97706; text-transform: uppercase; margin-bottom: 12px;">Liabilities & Equity</div>
            <table style="width: 100%; font-size: 13px; border-collapse: collapse;">
              <tr>
                <td style="padding: 6px 0;">Accounts Payable (Vendor Balances)</td>
                <td style="padding: 6px 0; text-align: right; font-weight: 600;">${window.stashState.formatCurrency(accountsPayable)}</td>
              </tr>
              <tr>
                <td style="padding: 6px 0;">Tax & GST Accrued Liability</td>
                <td style="padding: 6px 0; text-align: right; font-weight: 600;">${window.stashState.formatCurrency(totalTaxPayable * 0.5)}</td>
              </tr>
              <tr>
                <td style="padding: 6px 0; color: #059669; font-weight: 600;">Retained Earnings & Owner's Equity</td>
                <td style="padding: 6px 0; text-align: right; font-weight: 700; color: #059669;">${window.stashState.formatCurrency(ownerEquity)}</td>
              </tr>
              <tr style="border-top: 2px solid #E2E8F0; font-weight: 800; font-size: 14px;">
                <td style="padding: 8px 0;">Total Liabilities & Equity</td>
                <td style="padding: 8px 0; text-align: right; color: #0F172A;">${window.stashState.formatCurrency(totalAssets)}</td>
              </tr>
            </table>
          </div>
        </div>
      </div>
    `;
  }


  // (Cash Flow, A/R Aging, A/P Aging reports removed per requirements)

  // 4. TAX & GST GSTR-1 SUMMARY
  renderTaxSummary(container) {
    const { invoices, expenses } = this.getFilteredData();
    let outwardTaxable = 0;
    let cgstCollected = 0;
    let sgstCollected = 0;
    let igstCollected = 0;
    let totalTaxCollected = 0;

    invoices.forEach(inv => {
      outwardTaxable += inv.subtotal - (inv.discountAmount || 0);
      cgstCollected += inv.taxBreakdown?.cgst || 0;
      sgstCollected += inv.taxBreakdown?.sgst || 0;
      igstCollected += inv.taxBreakdown?.igst || 0;
      totalTaxCollected += inv.taxAmount || 0;
    });

    let inwardTaxCredit = 0;
    expenses.forEach(exp => {
      inwardTaxCredit += exp.taxAmount || 0;
    });

    const netTaxPayable = totalTaxCollected - inwardTaxCredit;

    container.innerHTML = `
      <div class="glass-pane report-main-pane">
        ${this.renderFilterBar("Tax & GST GSTR-1 / VAT Summary", "exportTaxCsv")}

        <div class="table-responsive" style="margin-bottom: 20px;">
          <table class="data-table">
            <thead>
              <tr>
                <th>Tax Category</th>
                <th style="text-align: right;">Taxable Amount</th>
                <th style="text-align: right;">CGST Rate (9%)</th>
                <th style="text-align: right;">SGST Rate (9%)</th>
                <th style="text-align: right;">IGST Rate (18%)</th>
                <th style="text-align: right;">Total Tax Collected</th>
              </tr>
            </thead>
            <tbody>
              <tr class="table-row">
                <td class="table-cell" data-label="Category"><strong>Outward B2B Invoices (Sales)</strong></td>
                <td class="table-cell" data-label="Taxable Amount" style="text-align: right; font-weight: 700;">${window.stashState.formatCurrency(outwardTaxable)}</td>
                <td class="table-cell" data-label="CGST (9%)" style="text-align: right;">${window.stashState.formatCurrency(cgstCollected)}</td>
                <td class="table-cell" data-label="SGST (9%)" style="text-align: right;">${window.stashState.formatCurrency(sgstCollected)}</td>
                <td class="table-cell" data-label="IGST (18%)" style="text-align: right;">${window.stashState.formatCurrency(igstCollected)}</td>
                <td class="table-cell" data-label="Tax Collected" style="text-align: right; font-weight: 800; color: #059669;">${window.stashState.formatCurrency(totalTaxCollected)}</td>
              </tr>
              <tr class="table-row">
                <td class="table-cell" data-label="Category"><strong>Inward Eligible Input Tax Credit (ITC - Expenses)</strong></td>
                <td class="table-cell" data-label="Taxable Amount" style="text-align: right;">-</td>
                <td class="table-cell" data-label="CGST (9%)" style="text-align: right;">-</td>
                <td class="table-cell" data-label="SGST (9%)" style="text-align: right;">-</td>
                <td class="table-cell" data-label="IGST (18%)" style="text-align: right;">-</td>
                <td class="table-cell" data-label="Tax Credit" style="text-align: right; font-weight: 800; color: #2563EB;">-${window.stashState.formatCurrency(inwardTaxCredit)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="glass-pane-solid report-stat-banner" style="padding: 18px 20px; border-radius: 12px;">
          <div>
            <div style="font-weight: 800; font-size: 15px; color: var(--sb-text-main);">Net Tax Remittance Liability</div>
            <div style="font-size: 12px; color: var(--sb-text-muted);">Output tax liability minus eligible input tax credits</div>
          </div>
          <div style="font-size: 24px; font-weight: 900; color: #2563EB;">
            ${window.stashState.formatCurrency(netTaxPayable)}
          </div>
        </div>
      </div>
    `;
  }

  // 5. ACCOUNTS RECEIVABLE AGING
  renderAgingReport(container) {
    const today = new Date();
    const buckets = {
      current: { label: "0 - 30 Days (Current)", amount: 0, count: 0 },
      thirty: { label: "31 - 60 Days", amount: 0, count: 0 },
      sixty: { label: "61 - 90 Days", amount: 0, count: 0 },
      ninety: { label: "90+ Days (High Risk)", amount: 0, count: 0 }
    };

    window.stashState.state.invoices.forEach(inv => {
      if (inv.status !== "paid" && (inv.balanceDue > 0 || inv.status === "pending")) {
        const invDate = new Date(inv.dateIssued);
        const diffDays = Math.floor((today - invDate) / (1000 * 60 * 60 * 24));
        const due = inv.balanceDue || inv.totalAmount;

        if (diffDays <= 30) {
          buckets.current.amount += due;
          buckets.current.count++;
        } else if (diffDays <= 60) {
          buckets.thirty.amount += due;
          buckets.thirty.count++;
        } else if (diffDays <= 90) {
          buckets.sixty.amount += due;
          buckets.sixty.count++;
        } else {
          buckets.ninety.amount += due;
          buckets.ninety.count++;
        }
      }
    });

    container.innerHTML = `
      <div class="glass-pane report-main-pane">
        ${this.renderFilterBar("Accounts Receivable (A/R Aging Schedule)", "exportAgingCsv")}

        <div class="report-four-col-grid">
          ${Object.values(buckets).map(b => `
            <div class="glass-pane-solid" style="padding: 16px; border-radius: 12px;">
              <div style="font-size: 11.5px; font-weight: 700; color: var(--sb-text-muted); text-transform: uppercase;">${b.label}</div>
              <div style="font-size: 22px; font-weight: 800; color: ${b.label.includes('90+') ? '#DC2626' : 'var(--sb-text-main)'}; margin: 4px 0;">
                ${window.stashState.formatCurrency(b.amount)}
              </div>
              <div style="font-size: 11px; color: var(--sb-text-muted);">${b.count} invoices pending</div>
            </div>
          `).join("")}
        </div>
      </div>
    `;
  }

  // 6. ACCOUNTS PAYABLE AGING
  renderApAgingReport(container) {
    const vendors = window.stashState.state.clients.filter(c => c.type === "vendor");
    let totalPayables = 0;
    vendors.forEach(v => totalPayables += (v.outstandingBalance || 0));

    container.innerHTML = `
      <div class="glass-pane report-main-pane">
        ${this.renderFilterBar("Accounts Payable (A/P Supplier Schedule)", "exportApAgingCsv")}

        <div class="table-responsive">
          <table class="data-table">
            <thead>
              <tr>
                <th>Vendor / Supplier</th>
                <th>Tax ID</th>
                <th>Contact Person</th>
                <th>Phone</th>
                <th style="text-align: right;">Outstanding Payable</th>
              </tr>
            </thead>
            <tbody>
              ${vendors.map(v => `
                <tr class="table-row">
                  <td class="table-cell" data-label="Vendor"><strong>${v.name}</strong></td>
                  <td class="table-cell" data-label="Tax ID" style="font-family: monospace; font-size: 11.5px;">${v.taxId || "N/A"}</td>
                  <td class="table-cell" data-label="Contact">${v.contactPerson || "-"}</td>
                  <td class="table-cell" data-label="Phone">${v.phone || "-"}</td>
                  <td class="table-cell" data-label="Payable" style="text-align: right; font-weight: 800; color: #DC2626;">${window.stashState.formatCurrency(v.outstandingBalance || 0)}</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  // 7. ITEM SALES PERFORMANCE
  renderItemSalesPerformance(container) {
    const { invoices } = this.getFilteredData();
    const itemStats = {};

    window.stashState.state.items.forEach(it => {
      itemStats[it.name] = {
        name: it.name,
        sku: it.sku,
        unitsSold: 0,
        revenue: 0,
        type: it.type
      };
    });

    invoices.forEach(inv => {
      inv.items.forEach(it => {
        if (!itemStats[it.name]) {
          itemStats[it.name] = { name: it.name, sku: it.hsnSac || "CUSTOM", unitsSold: 0, revenue: 0, type: "goods" };
        }
        itemStats[it.name].unitsSold += it.quantity;
        itemStats[it.name].revenue += it.total;
      });
    });

    const sorted = Object.values(itemStats).sort((a, b) => b.revenue - a.revenue);

    container.innerHTML = `
      <div class="glass-pane report-main-pane">
        ${this.renderFilterBar("Product & Service Sales Performance", "exportItemPerformanceCsv")}

        <div class="table-responsive">
          <table class="data-table">
            <thead>
              <tr>
                <th>Product / Service</th>
                <th>SKU / Identifier</th>
                <th>Type</th>
                <th style="text-align: right;">Units Sold</th>
                <th style="text-align: right;">Gross Revenue</th>
              </tr>
            </thead>
            <tbody>
              ${sorted.map(s => `
                <tr class="table-row">
                  <td class="table-cell" data-label="Item" style="font-weight: 700;">${s.name}</td>
                  <td class="table-cell" data-label="SKU" style="font-family: monospace; color: var(--sb-blue-primary);">${s.sku}</td>
                  <td class="table-cell" data-label="Type" style="text-transform: capitalize;">${s.type}</td>
                  <td class="table-cell" data-label="Units Sold" style="text-align: right; font-weight: 600;">${s.unitsSold}</td>
                  <td class="table-cell" data-label="Gross Revenue" style="text-align: right; font-weight: 800; color: #059669;">${window.stashState.formatCurrency(s.revenue)}</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  // 8. EXPENSE CATEGORY BREAKDOWN
  renderExpenseBreakdown(container) {
    const { expenses } = this.getFilteredData();
    const cats = {};
    let total = 0;

    expenses.forEach(e => {
      cats[e.category] = (cats[e.category] || 0) + Number(e.amount || 0);
      total += Number(e.amount || 0);
    });

    container.innerHTML = `
      <div class="glass-pane report-main-pane">
        ${this.renderFilterBar("Expense Distribution by Category", "exportExpensesCsv")}

        <div class="table-responsive">
          <table class="data-table">
            <thead>
              <tr>
                <th>Expense Category</th>
                <th style="text-align: right;">Total Amount</th>
                <th style="text-align: right;">% Share</th>
              </tr>
            </thead>
            <tbody>
              ${Object.entries(cats).map(([cat, amt]) => {
                const pct = total > 0 ? ((amt / total) * 100).toFixed(1) : 0;
                return `
                  <tr class="table-row">
                    <td class="table-cell" data-label="Category"><strong>${cat}</strong></td>
                    <td class="table-cell" data-label="Amount" style="text-align: right; font-weight: 700; color: #DC2626;">${window.stashState.formatCurrency(amt)}</td>
                    <td class="table-cell" data-label="Share" style="text-align: right; font-weight: 600;">${pct}%</td>
                  </tr>
                `;
              }).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  // CSV EXPORT METHODS
  exportPnlCsv() {
    const { invoices, expenses } = this.getFilteredData();
    let csv = "Section,Item,Amount\n";
    invoices.forEach(i => csv += `"Revenue","${i.invoiceNumber} - ${i.clientName}",${i.totalAmount}\n`);
    expenses.forEach(e => csv += `"Expense","${e.category} - ${e.vendorName}",-${e.amount}\n`);
    this.downloadCsv(csv, "Profit_and_Loss");
  }

  exportBalanceSheetCsv() {
    const metrics = window.stashState.getDashboardMetrics();
    let accountsPayable = 0;
    const vendorBills = window.stashState.state.vendorBills || [];
    if (vendorBills.length > 0) {
      vendorBills.forEach(b => {
        if (b.status !== "paid" && b.status !== "cancelled") {
          accountsPayable += Number(b.balanceDue || 0);
        }
      });
    } else {
      const allVendors = (window.stashState.state.vendors || []).concat(
        (window.stashState.state.clients || []).filter(c => c.type === "vendor")
      );
      const seenVendors = new Set();
      allVendors.forEach(v => {
        if (!seenVendors.has(v.id)) {
          seenVendors.add(v.id);
          accountsPayable += Number(v.outstandingBalance || 0);
        }
      });
    }
    let csv = "Type,Line Item,Amount\n";
    csv += `"Asset","Cash & Bank",${metrics.totalRevenue - metrics.totalExpenses}\n`;
    csv += `"Asset","Accounts Receivable",${metrics.outstandingAmount}\n`;
    csv += `"Liability","Accounts Payable",${accountsPayable}\n`;
    this.downloadCsv(csv, "Balance_Sheet");
  }

  exportTaxCsv() {
    const { invoices } = this.getFilteredData();
    let csv = "Invoice,Client,Subtotal,CGST,SGST,IGST,Total Tax\n";
    invoices.forEach(i => csv += `"${i.invoiceNumber}","${i.clientName}",${i.subtotal},${i.taxBreakdown?.cgst || 0},${i.taxBreakdown?.sgst || 0},${i.taxBreakdown?.igst || 0},${i.taxAmount}\n`);
    this.downloadCsv(csv, "Tax_Schedule");
  }

  // exportAgingCsv and exportApAgingCsv removed (reports no longer available)

  exportItemPerformanceCsv() {
    const items = window.stashState.state.items;
    let csv = "Item,SKU,Type,Price,Cost,Stock\n";
    items.forEach(it => csv += `"${it.name}","${it.sku}","${it.type}",${it.sellingPrice},${it.purchasePrice || 0},${it.stock || 0}\n`);
    this.downloadCsv(csv, "Item_Performance");
  }

  // exportCashFlowCsv removed (Cash Flow report no longer available)

  exportExpensesCsv() {
    const expenses = window.stashState.state.expenses;
    let csv = "Voucher,Vendor,Category,Date,Amount,Tax\n";
    expenses.forEach(e => csv += `"${e.expenseNumber}","${e.vendorName}","${e.category}","${e.date}",${e.amount},${e.taxAmount || 0}\n`);
    this.downloadCsv(csv, "Expenses");
  }

  downloadCsv(csvContent, filename) {
    if (window.stashApp && typeof window.stashApp.downloadCsvString === "function") {
      return window.stashApp.downloadCsvString(csvContent, filename);
    }
    const blob = new Blob([csvContent], { type: "text/csv" });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.setAttribute("href", url);
    a.setAttribute("download", `StashBook_${filename}_${Date.now()}.csv`);
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { if (a.parentNode) a.parentNode.removeChild(a); }, 2000);
    window.stashApp.showToast(`Exported ${filename}.csv!`, "success");
  }
}

window.reportsStudio = new ReportsStudio();
