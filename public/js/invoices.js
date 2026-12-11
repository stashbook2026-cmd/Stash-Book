/**
 * StashBook Invoices Management Studio
 * Handles Invoice creation, real-time calculations, status lifecycle,
 * payment recording, PDF/Print generation with Custom Logo, and inline product creation.
 */

class InvoiceStudio {
  constructor() {
    this.currentFilter = "all";
    this.currentDateFilter = "all";
    this.currentSort = "date_desc";
    this.customDateFrom = "";
    this.customDateTo = "";
    this.searchQuery = "";
  }

  init() {
    this.renderInvoiceList();
    this.bindEvents();
  }

  bindEvents() {
    const invSearch = document.getElementById("invoice-search-input");
    if (invSearch) {
      invSearch.addEventListener("input", (e) => {
        this.searchQuery = e.target.value.toLowerCase();
        this.renderInvoiceList();
      });
    }

    const filterContainer = document.getElementById("invoice-filter-chips");
    if (filterContainer) {
      filterContainer.querySelectorAll(".filter-chip").forEach(chip => {
        chip.addEventListener("click", () => {
          filterContainer.querySelectorAll(".filter-chip").forEach(c => c.classList.remove("active"));
          chip.classList.add("active");
          this.currentFilter = chip.getAttribute("data-filter");
          this.renderInvoiceList();
        });
      });
    }

    // Date Filter Chips (All Dates, Today, Yesterday, This Week, This Month, Custom)
    const dateChipsContainer = document.getElementById("invoice-date-chips");
    const customDateContainer = document.getElementById("invoice-custom-date-container");
    if (dateChipsContainer) {
      dateChipsContainer.querySelectorAll(".filter-chip").forEach(chip => {
        chip.addEventListener("click", () => {
          dateChipsContainer.querySelectorAll(".filter-chip").forEach(c => c.classList.remove("active"));
          chip.classList.add("active");
          const mode = chip.getAttribute("data-date-filter");
          this.currentDateFilter = mode;

          if (customDateContainer) {
            if (mode === "custom") {
              customDateContainer.style.display = "inline-flex";
            } else {
              customDateContainer.style.display = "none";
            }
          }

          this.renderInvoiceList();
        });
      });
    }

    // Custom Date Range Apply Button
    const applyDateBtn = document.getElementById("invoice-apply-date-btn");
    const dateFromInput = document.getElementById("invoice-date-from");
    const dateToInput = document.getElementById("invoice-date-to");
    if (applyDateBtn && dateFromInput && dateToInput) {
      applyDateBtn.addEventListener("click", () => {
        this.customDateFrom = dateFromInput.value;
        this.customDateTo = dateToInput.value;
        this.renderInvoiceList();
      });
    }

    // Sort Dropdown
    const sortSelect = document.getElementById("invoice-sort-select");
    if (sortSelect) {
      sortSelect.addEventListener("change", (e) => {
        this.currentSort = e.target.value;
        this.renderInvoiceList();
      });
    }
  }

  getInvoiceDateStr(inv) {
    if (!inv) return "";
    const raw = inv.issueDate || inv.dateIssued || (inv.createdAt ? String(inv.createdAt).split("T")[0] : "") || "";
    return String(raw).trim().substring(0, 10);
  }

  renderInvoiceList() {
    const tbody = document.getElementById("invoices-table-body");
    const countBadge = document.getElementById("nav-invoice-count");
    if (!tbody) return;

    // Clean deduplication: remove any duplicate invoice entries by ID or invoiceNumber
    const seen = new Set();
    window.stashState.state.invoices = (window.stashState.state.invoices || []).filter(inv => {
      if (!inv) return false;
      const key = String(inv.invoiceNumber || inv.id || Math.random());
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    let invoices = [...window.stashState.state.invoices];

    if (countBadge) {
      countBadge.textContent = invoices.length;
    }

    // 1. Status Filter
    if (this.currentFilter !== "all") {
      invoices = invoices.filter(inv => {
        if (this.currentFilter === "partial" || this.currentFilter === "partially_paid") {
          return inv.status === "partial" || inv.status === "partially_paid";
        }
        if (this.currentFilter === "pending" || this.currentFilter === "unpaid") {
          return inv.status === "pending" || inv.status === "unpaid";
        }
        return inv.status === this.currentFilter;
      });
    }

    // 2. Date Filter
    if (this.currentDateFilter !== "all") {
      const now = new Date();
      const padZero = (n) => String(n).padStart(2, "0");
      const todayStr = `${now.getFullYear()}-${padZero(now.getMonth() + 1)}-${padZero(now.getDate())}`;

      const yesterday = new Date(now);
      yesterday.setDate(yesterday.getDate() - 1);
      const yesterdayStr = `${yesterday.getFullYear()}-${padZero(yesterday.getMonth() + 1)}-${padZero(yesterday.getDate())}`;

      const currentYearMonth = `${now.getFullYear()}-${padZero(now.getMonth() + 1)}`;

      // Week calculation (start of current week: Monday or 7 days back)
      const sevenDaysAgo = new Date(now);
      sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
      const sevenDaysAgoStr = `${sevenDaysAgo.getFullYear()}-${padZero(sevenDaysAgo.getMonth() + 1)}-${padZero(sevenDaysAgo.getDate())}`;

      invoices = invoices.filter(inv => {
        const invDate = this.getInvoiceDateStr(inv);
        if (!invDate) return false;

        if (this.currentDateFilter === "today") {
          return invDate === todayStr;
        }
        if (this.currentDateFilter === "yesterday") {
          return invDate === yesterdayStr;
        }
        if (this.currentDateFilter === "this_week") {
          return invDate >= sevenDaysAgoStr && invDate <= todayStr;
        }
        if (this.currentDateFilter === "this_month") {
          return invDate.startsWith(currentYearMonth);
        }
        if (this.currentDateFilter === "custom") {
          if (this.customDateFrom && invDate < this.customDateFrom) return false;
          if (this.customDateTo && invDate > this.customDateTo) return false;
          return true;
        }
        return true;
      });
    }

    // 3. Search Query Filter
    if (this.searchQuery) {
      invoices = invoices.filter(inv =>
        (inv.invoiceNumber && inv.invoiceNumber.toLowerCase().includes(this.searchQuery)) ||
        (inv.clientName && inv.clientName.toLowerCase().includes(this.searchQuery))
      );
    }

    // 4. Sort Ordering
    invoices.sort((a, b) => {
      const dateA = this.getInvoiceDateStr(a);
      const dateB = this.getInvoiceDateStr(b);
      const amtA = Number(a.totalAmount || a.total || 0);
      const amtB = Number(b.totalAmount || b.total || 0);

      switch (this.currentSort) {
        case "date_asc":
          return dateA.localeCompare(dateB) || String(a.invoiceNumber || "").localeCompare(String(b.invoiceNumber || ""));
        case "amount_desc":
          return amtB - amtA;
        case "amount_asc":
          return amtA - amtB;
        case "client_asc":
          return (a.clientName || "").localeCompare(b.clientName || "");
        case "date_desc":
        default:
          return dateB.localeCompare(dateA) || String(b.invoiceNumber || "").localeCompare(String(a.invoiceNumber || ""));
      }
    });

    // 5. Update Filtered Sales Summary Banner
    const summaryContainer = document.getElementById("invoice-filtered-summary");
    const summaryTotal = document.getElementById("invoice-filtered-total");
    const summaryCount = document.getElementById("invoice-filtered-count");
    if (summaryContainer && summaryTotal && summaryCount) {
      if (this.currentDateFilter !== "all" || this.currentFilter !== "all" || this.searchQuery) {
        const totalSum = invoices.reduce((sum, inv) => sum + Number(inv.totalAmount || inv.total || 0), 0);
        summaryTotal.textContent = `₹${totalSum.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        summaryCount.textContent = `${invoices.length} bill${invoices.length === 1 ? "" : "s"}`;
        summaryContainer.style.display = "inline-flex";
      } else {
        summaryContainer.style.display = "none";
      }
    }

    if (invoices.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="7" style="text-align: center; padding: 40px; color: var(--sb-text-muted);">
            <div style="font-size: 32px; margin-bottom: 8px;">📄</div>
            <div style="font-weight: 600; font-size: 15px;">No invoices found</div>
            <div style="font-size: 12.5px; margin-top: 4px;">Click "+ Create Invoice" to issue a new commercial invoice.</div>
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = invoices.map(inv => {
      const client = window.stashState.state.clients.find(c => c.id === inv.clientId) || {};
      const initials = (inv.clientName || "CL").split(" ").map(n => n ? n[0] : "").join("").substring(0, 2).toUpperCase() || "CL";
      const currency = inv.currency || window.stashState.state.company.currency;
      const statusLabel = {
        draft: "Draft",
        pending: "Pending",
        unpaid: "Unpaid",
        partially_paid: "Partially Paid",
        partial: "Partially Paid",
        paid: "Paid",
        overdue: "Overdue",
        cancelled: "Cancelled"
      }[inv.status] || (inv.status ? inv.status.charAt(0).toUpperCase() + inv.status.slice(1) : "");
      const statusClass = (inv.status === "partially_paid" || inv.status === "partial") ? "partial" : inv.status;
      const hasBalance = Number(inv.balanceDue || 0) > 0.005;

      return `
        <tr class="table-row">
          <td class="table-cell" data-label="Invoice #">
            <span style="font-family: monospace; font-weight: 700; color: var(--sb-blue-primary);">${inv.invoiceNumber}</span>
            ${inv.quotationNumber ? `
              <div style="font-size: 10.5px; color: var(--sb-text-muted); margin-top: 2px;">
                from <span style="color: #059669; font-weight: 600;">${inv.quotationNumber}</span>
              </div>
            ` : ""}
          </td>
          <td class="table-cell" data-label="Client">
            <div class="client-info">
              <div class="client-avatar">${initials}</div>
              <div>
                <div style="font-weight: 600;">${inv.clientName}</div>
                <div style="font-size: 11px; color: var(--sb-text-muted);">${client.email || "No email"}</div>
              </div>
            </div>
          </td>
          <td class="table-cell" data-label="Date">${inv.dateIssued}</td>
          <td class="table-cell" data-label="Due Date" style="color: ${inv.status === 'overdue' ? '#DC2626' : 'var(--sb-text-muted)'}; font-size: 12.5px;">
            ${inv.dueDate || "Due on Receipt"}
          </td>
          <td class="table-cell" data-label="Amount" style="font-weight: 700;">
            ${window.stashState.formatCurrency(inv.totalAmount, currency)}
            ${hasBalance && inv.status !== "pending" && inv.status !== "unpaid" ? `<div style="font-size: 10.5px; color: #D97706;">Due: ${window.stashState.formatCurrency(inv.balanceDue, currency)}</div>` : ""}
          </td>
          <td class="table-cell" data-label="Status">
            <span class="status-pill status-${statusClass}">
              <span class="status-dot"></span> ${statusLabel}
            </span>
            ${inv.paymentLink ? `
              <div style="margin-top: 3px;">
                <span class="pi-status-badge ${inv.paymentLink.status === 'successful' ? 'pi-status-badge--success' : 'pi-status-badge--info'}" style="font-size: 9.5px; padding: 1px 6px;">
                  ${inv.paymentLink.status === 'successful' ? '✓ Paid Link' : '🔗 Link Ready'}
                </span>
              </div>
            ` : ""}
          </td>
          <td class="table-cell" data-label="Actions">
            <div class="invoice-actions-group">
              <button class="btn btn-glass btn-sm" onclick="window.invoiceStudio.previewInvoice('${inv.id}')" title="Preview Invoice">
                👁 View
              </button>
              <button class="btn btn-glass btn-sm" onclick="window.invoiceStudio.editInvoice('${inv.id}')" title="Edit Invoice">
                ✏️ Edit
              </button>
              <button class="btn btn-glass btn-sm" onclick="window.invoiceShareStudio.openUnifiedShareModal('${inv.id}')" title="Share via WhatsApp, Email, PDF">
                ↗ Share
              </button>
              ${(inv.status !== "paid" && hasBalance) ? `
                <button class="btn btn-primary-green btn-sm inv-pay-btn" onclick="window.invoiceStudio.openRecordPayment('${inv.id}')" title="Record Payment">
                  💳 Pay
                </button>
              ` : ""}
              <button class="btn btn-glass btn-sm" onclick="window.printStudio.printInvoice('${inv.id}')" title="Print Invoice">
                🖨 Print
              </button>
              <button class="btn btn-glass btn-sm" onclick="window.printStudio.downloadInvoicePdf('${inv.id}')" title="Download Invoice PDF">
                📥 PDF
              </button>
              <button class="btn btn-outline-danger btn-sm" onclick="window.invoiceStudio.deleteInvoice('${inv.id}')" title="Delete Invoice">
                🗑 Delete
              </button>
            </div>
          </td>
        </tr>
      `;
    }).join("");
  }

  editInvoice(invId) {
    const inv = window.stashState.state.invoices.find(i => i.id === invId);
    if (!inv) {
      window.stashApp.showToast("Invoice not found.", "error");
      return;
    }
    this.openCreateModal(inv);
  }

  openCreateModal(initialData = null) {
    const modal = document.getElementById("invoice-editor-modal");
    if (!modal) return;

    this.editingInvoiceId = (initialData && initialData.id) ? initialData.id : null;
    const titleEl = document.getElementById("inv-modal-title");
    if (titleEl) {
      titleEl.textContent = this.editingInvoiceId
        ? `Edit Tax Invoice (${initialData.invoiceNumber || ''})`
        : "Tax Invoice Builder (GST Ready)";
    }
    const saveBtn = document.getElementById("inv-save-btn");
    if (saveBtn) {
      saveBtn.innerHTML = this.editingInvoiceId ? "💾 Update Invoice" : "💾 Save Invoice";
    }

    const company = window.stashState.state.company;
    const sellerNameEl = document.getElementById("inv-modal-seller-name");
    const sellerGstinEl = document.getElementById("inv-modal-seller-gstin");
    if (sellerNameEl) sellerNameEl.textContent = company.name || "My Business";
    if (sellerGstinEl) sellerGstinEl.textContent = company.taxId || "Not Registered (Add in Settings)";

    const clients = window.stashState.state.clients.filter(c => c.type === "customer" || !c.type);
    const items = window.stashState.state.items;

    const invoiceNumber = initialData?.invoiceNumber || window.stashState.generateInvoiceNumber();
    const today = new Date().toISOString().split("T")[0];

    // Populate customer autocomplete datalist
    const datalist = document.getElementById("inv-customer-datalist");
    if (datalist) {
      datalist.innerHTML = clients.map(c => `
        <option value="${c.name}">${c.phone ? c.phone + ' - ' : ''}${c.address ? c.address.substring(0, 32) : ''}</option>
      `).join("");
    }

    const defaultClient = initialData ? {
      name: initialData.clientName || "",
      phone: initialData.clientPhone || "",
      address: initialData.clientAddress || "",
      taxId: initialData.clientGstin || "",
      id: initialData.clientId || ""
    } : (clients[0] || {});

    const clientNameInput = document.getElementById("inv-form-client-name");
    const clientPhoneInput = document.getElementById("inv-form-client-phone");
    const clientAddressInput = document.getElementById("inv-form-client-address");
    const clientGstinInput = document.getElementById("inv-form-client-gstin");
    const clientIdInput = document.getElementById("inv-form-client");

    if (clientNameInput) clientNameInput.value = defaultClient.name || "";
    if (clientPhoneInput) clientPhoneInput.value = defaultClient.phone || "";
    if (clientAddressInput) clientAddressInput.value = defaultClient.address || "";
    if (clientGstinInput) clientGstinInput.value = defaultClient.taxId || "";
    if (clientIdInput) clientIdInput.value = defaultClient.id || "";

    const numInput = document.getElementById("inv-form-number");
    if (numInput) numInput.value = invoiceNumber;

    if (window.apiClient && !initialData?.invoiceNumber) {
      window.apiClient.get('/api/invoices/next-number').then(r => {
        if (r && r.nextNumber) {
          const el = document.getElementById("inv-form-number");
          if (el) el.value = r.nextNumber;
        }
      }).catch(() => { });
    }

    const dateInput = document.getElementById("inv-form-date");
    if (dateInput) dateInput.value = initialData?.dateIssued || today;

    const posInput = document.getElementById("inv-form-place-of-supply");
    if (posInput) posInput.value = initialData?.placeOfSupply || company.placeOfSupply || "Tamil Nadu (33)";

    const revInput = document.getElementById("inv-form-reverse-charge");
    if (revInput) revInput.value = initialData?.reverseCharge || "No";

    const payModeInput = document.getElementById("inv-form-payment-mode");
    if (payModeInput) payModeInput.value = initialData?.paymentMode || "cash";

    const statusInput = document.getElementById("inv-form-status");
    if (statusInput) {
      let initStatus = initialData?.status || "paid";
      if (initStatus === "partially_paid") initStatus = "partial";
      statusInput.value = initStatus;
      this.onPaymentStatusChange(initStatus, initialData);
    }

    const currencyInput = document.getElementById("inv-form-currency");
    if (currencyInput) currencyInput.value = initialData?.currency || company.currency || "INR";

    const notesInput = document.getElementById("inv-form-notes");
    if (notesInput) notesInput.value = initialData?.notes || company.invoiceNotesDefault || "";

    const applyGstSelect = document.getElementById("inv-form-apply-gst");
    const initialApplyGst = initialData?.applyGst !== undefined ? (initialData.applyGst ? "yes" : "no") : "yes";
    if (applyGstSelect) applyGstSelect.value = initialApplyGst;
    this.onApplyGstChange(initialApplyGst);

    const lineItemsContainer = document.getElementById("inv-line-items-tbody");
    if (lineItemsContainer) lineItemsContainer.innerHTML = "";

    const seedItems = initialData?.items && initialData.items.length > 0
      ? initialData.items
      : [{ itemId: "", name: "", hsnSac: "", quantity: 1, unit: "pcs", price: 0, discountPercent: 0, taxRate: 18 }];

    seedItems.forEach(item => {
      this.addLineItemRow(item);
    });

    this.calculateFormTotals();
    modal.showModal();
  }

  onApplyGstChange(val) {
    const isGst = val === "yes";
    const taxModeWrap = document.getElementById("inv-form-tax-mode-wrap");
    if (taxModeWrap) {
      taxModeWrap.style.display = isGst ? "block" : "none";
    }
    const rows = document.querySelectorAll(".line-item-row");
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
    this.calculateFormTotals();
  }

  onCustomerNameInput(val) {
    const term = (val || "").trim().toLowerCase();
    const idEl = document.getElementById("inv-form-client");
    if (!term) {
      if (idEl) idEl.value = "";
      return;
    }
    const match = window.stashState.state.clients.find(c =>
      (c.name && c.name.toLowerCase() === term) ||
      (c.phone && c.phone.replace(/[\s\-\+]/g, '').includes(term))
    );
    if (match) {
      const phoneEl = document.getElementById("inv-form-client-phone");
      const addrEl = document.getElementById("inv-form-client-address");
      const gstinEl = document.getElementById("inv-form-client-gstin");
      if (phoneEl && match.phone) phoneEl.value = match.phone;
      if (addrEl && match.address) addrEl.value = match.address;
      if (gstinEl && match.taxId) gstinEl.value = match.taxId;
      if (idEl) idEl.value = match.id;
    } else {
      if (idEl) idEl.value = "";
    }
  }

  onPaymentModeChange(val) {
    const statusSelect = document.getElementById("inv-form-status");
    if (val === "cash" && statusSelect) {
      statusSelect.value = "paid";
    }
    if (val === "upi") {
      this.showDynamicUpiQrModal();
    }
  }

  onPaymentStatusChange(val, initialData = null) {
    const wrap = document.getElementById("inv-form-partial-wrap");
    const amountInput = document.getElementById("inv-form-amount-paid");
    const refInput = document.getElementById("inv-form-partial-ref");

    if (val === "partial") {
      if (wrap) wrap.style.display = "block";
      if (initialData) {
        if (amountInput && initialData.amountPaid !== undefined) {
          amountInput.value = initialData.amountPaid;
        }
        if (refInput && initialData.transactionRef) {
          refInput.value = initialData.transactionRef;
        }
      }
      this.updatePartialPaymentPreview();
    } else {
      if (wrap) wrap.style.display = "none";
      if (amountInput && (!initialData || val === "paid")) {
        amountInput.value = "";
      }
    }
  }

  onPartialAmountInput(val) {
    this.updatePartialPaymentPreview();
  }

  setPartialPercent(pct) {
    const totals = this.calculateFormTotals(false);
    const grand = Number(totals?.totalAmount || 0);
    const calculated = Number(((grand * pct) / 100).toFixed(2));
    const amountInput = document.getElementById("inv-form-amount-paid");
    if (amountInput) {
      amountInput.value = calculated;
      this.updatePartialPaymentPreview();
    }
  }

  updatePartialPaymentPreview() {
    const wrap = document.getElementById("inv-form-partial-wrap");
    if (!wrap || wrap.style.display === "none") return;

    const totals = this.calculateFormTotals(false);
    const grand = Number(totals?.totalAmount || 0);
    const amountInput = document.getElementById("inv-form-amount-paid");
    const currency = document.getElementById("inv-form-currency")?.value || window.stashState.state.company.currency || "INR";
    const paidVal = parseFloat(amountInput?.value) || 0;
    const balanceDue = Math.max(0, Number((grand - paidVal).toFixed(2)));

    const badge = document.getElementById("inv-form-balance-badge");
    const statusText = document.getElementById("inv-form-partial-status-text");

    if (badge) {
      if (paidVal >= grand && grand > 0) {
        badge.textContent = `✅ Fully Settled (Balance: ${window.stashState.formatCurrency(0, currency)})`;
        badge.style.background = "#D1FAE5";
        badge.style.color = "#065F46";
        badge.style.borderColor = "#A7F3D0";
      } else {
        badge.textContent = `Remaining Due: ${window.stashState.formatCurrency(balanceDue, currency)}`;
        badge.style.background = "#FEF3C7";
        badge.style.color = "#92400E";
        badge.style.borderColor = "#FCD34D";
      }
    }

    if (statusText) {
      if (paidVal > grand) {
        statusText.innerHTML = `<span style="color:#DC2626;font-weight:700;">⚠️ Amount entered (${window.stashState.formatCurrency(paidVal, currency)}) exceeds total invoice value (${window.stashState.formatCurrency(grand, currency)}).</span>`;
      } else if (paidVal > 0) {
        statusText.innerHTML = `Advance Paid: <strong>${window.stashState.formatCurrency(paidVal, currency)}</strong> • Remaining <strong>${window.stashState.formatCurrency(balanceDue, currency)}</strong> will automatically reflect in Receivables.`;
      } else {
        statusText.textContent = "Enter advance payment received. Remaining balance will automatically reflect in Receivables.";
      }
    }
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
    if (isLength || u.includes("roll") || u.includes("coil")) {
      return `
        <option value="Roll">Full Roll (Coil)</option>
        <option value="metre">Metre (m)</option>
        <option value="feet">Feet (ft)</option>
        <option value="rft">Running Feet (Rft)</option>
      `;
    }
    // AC Spare Parts (Compressor, Remote, Motor, Capacitor, etc.) & general goods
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
    const tbody = document.getElementById("inv-line-items-tbody");
    if (!tbody) return;

    const rowId = "row-" + Math.random().toString(36).substring(2, 9);
    const items = window.stashState.state.items || [];
    const matchedItem = (itemData.itemId || itemData.productId || itemData.name)
      ? (items.find(it => it.id === itemData.itemId || it.id === itemData.productId || it.name === itemData.name) || {})
      : {};

    const initialName = itemData.name || matchedItem.name || "";
    const initialHsn = itemData.hsnSac || matchedItem.hsnSac || "";
    const initialPrice = itemData.price !== undefined ? itemData.price : (matchedItem.sellingPrice || 0);
    const initialCategory = matchedItem.category || "";

    // Intelligent Unit Default: Gas -> kg; Cable -> metre; AC Spares & default goods -> pcs (NEVER kg for AC parts!)
    let initialUnit = itemData.unit || matchedItem.unit || matchedItem.baseUnit || "";
    if (!initialUnit || initialUnit === "unit") {
      const catL = initialCategory.toLowerCase();
      const nameL = initialName.toLowerCase();
      if (catL.includes("gas") || nameL.includes("gas") || nameL.includes("r32") || nameL.includes("r410") || nameL.includes("r22")) {
        initialUnit = "kg";
      } else if (catL.includes("copper") || catL.includes("cable") || catL.includes("tube") || nameL.includes("cable") || nameL.includes("pipe")) {
        initialUnit = "metre";
      } else {
        initialUnit = "pcs"; // AC Spares (Compressors, Motors, Remotes, Capacitors)
      }
    }

    const basePrice = itemData.price !== undefined ? itemData.price : (matchedItem.sellingPrice || 0);
    const baseUnit = matchedItem.baseUnit || matchedItem.unit || initialUnit || "pcs";
    const applyGst = document.getElementById("inv-form-apply-gst")?.value !== "no";
    const initialTaxRate = applyGst ? ((itemData.taxRate !== undefined && itemData.taxRate !== null) ? Number(itemData.taxRate) : ((itemData.tax_rate !== undefined && itemData.tax_rate !== null) ? Number(itemData.tax_rate) : 18)) : 0;

    const tr = document.createElement("tr");
    tr.id = rowId;
    tr.className = "line-item-row";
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
                onfocus="window.invoiceStudio.onProductSearchFocus('${rowId}', this)"
                oninput="window.invoiceStudio.onProductSearchInput('${rowId}', this.value)"
                onkeydown="window.invoiceStudio.onProductSearchKeydown('${rowId}', event)">
              <div id="search-dropdown-${rowId}" class="product-search-dropdown" style="display: none;"></div>
            </div>
            <button type="button" class="btn btn-glass btn-sm" style="padding: 6px 9px; font-size: 11px; white-space: nowrap; font-weight: 700; color: #10B981;" onclick="window.inventoryStudio.openCreateModal('${rowId}', 'invoice')" title="Create and add new product to catalog">
              + New
            </button>
          </div>
        </div>
        <input type="hidden" class="item-name" value="${initialName}">
      </td>
      <td class="col-item-hsn" data-label="HSN/SAC">
        <input type="text" class="glass-input item-hsn" placeholder="HSN/SAC" value="${initialHsn}" onkeydown="window.invoiceStudio.handleLineItemKeydown('${rowId}', event, this)">
      </td>
      <td class="col-item-qty" data-label="Qty">
        <input type="number" class="glass-input item-qty" min="0.01" step="any" value="${itemData.quantity || 1}" oninput="window.invoiceStudio.calculateFormTotals()" onkeydown="window.invoiceStudio.handleLineItemKeydown('${rowId}', event, this)">
      </td>
      <td class="col-item-unit" data-label="Unit">
        <input type="text" class="glass-input item-unit" list="unit-options-${rowId}" placeholder="Unit (pcs, kg, m)" value="${initialUnit}" onchange="window.invoiceStudio.onUnitChange('${rowId}', this.value)" oninput="window.invoiceStudio.calculateFormTotals()" onkeydown="window.invoiceStudio.handleLineItemKeydown('${rowId}', event, this)">
        <div id="unit-hint-${rowId}" style="font-size: 10.5px; font-weight: 700; color: #2563EB; margin-top: 2px; min-height: 14px; white-space: nowrap;"></div>
        <datalist id="unit-options-${rowId}">
          ${this.getUnitOptionsHtml(initialUnit, initialCategory)}
        </datalist>
      </td>
      <td class="col-item-price" data-label="Rate (₹)">
        <input type="number" class="glass-input item-price" min="0" step="any" value="${initialPrice}" oninput="window.invoiceStudio.calculateFormTotals()" onkeydown="window.invoiceStudio.handleLineItemKeydown('${rowId}', event, this)">
      </td>
      <td class="col-item-disc" data-label="Disc %">
        <input type="number" class="glass-input item-disc" min="0" max="100" step="any" value="${itemData.discountPercent || 0}" oninput="window.invoiceStudio.calculateFormTotals()" onkeydown="window.invoiceStudio.handleLineItemKeydown('${rowId}', event, this)">
      </td>
      <td class="col-item-tax" data-label="Tax %">
        <select class="glass-select item-tax" onchange="window.invoiceStudio.calculateFormTotals()" onkeydown="window.invoiceStudio.handleLineItemKeydown('${rowId}', event, this)" ${!applyGst ? 'disabled' : ''}>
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
        <button type="button" class="btn btn-outline-danger btn-sm delete-line-item-btn" onclick="window.invoiceStudio.removeLineItemRow('${rowId}')" title="Delete Item">🗑</button>
      </td>
    `;
    tbody.appendChild(tr);
    this.calculateFormTotals();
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

    const rows = Array.from(tbody.querySelectorAll(".line-item-row"));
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

    // Check text cursor position for Left / Right on text inputs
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

    // Handle Enter: advance to next column or create new row at the end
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
          const updatedRows = Array.from(tbody.querySelectorAll(".line-item-row"));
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

    // Handle ArrowRight:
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
          const updatedRows = Array.from(tbody.querySelectorAll(".line-item-row"));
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

    // Handle ArrowLeft:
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

    // Handle ArrowUp:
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

    // Handle ArrowDown:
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
        const updatedRows = Array.from(tbody.querySelectorAll(".line-item-row"));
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
    const dropdown = document.getElementById(`search-dropdown-${rowId}`);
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
    const dropdown = document.getElementById(`search-dropdown-${rowId}`);
    if (!dropdown) return;

    // Close any other open dropdowns first
    document.querySelectorAll(".product-search-dropdown").forEach(el => {
      if (el.id !== `search-dropdown-${rowId}`) el.style.display = "none";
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
        <div onclick="window.inventoryStudio.openCreateModal('${rowId}', 'invoice')" style="padding: 9px 12px; background: #EFF6FF; color: #2563EB; font-weight: 700; font-size: 12px; cursor: pointer; text-align: center; border-top: 1px solid #DBEAFE;">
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
             onclick="window.invoiceStudio.selectProduct('${rowId}', '${it.id}')">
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
      <div onclick="window.inventoryStudio.openCreateModal('${rowId}', 'invoice')" style="padding: 8px 12px; background: #F8FAFC; color: #2563EB; font-weight: 700; font-size: 11.5px; cursor: pointer; text-align: center; border-top: 1px solid #E2E8F0;">
        ➕ + Add New Product to Catalog
      </div>
    `;

    dropdown.style.display = "block";
    this.positionProductDropdown(rowId);
  }

  onProductSearchKeydown(rowId, event) {
    const dropdown = document.getElementById(`search-dropdown-${rowId}`);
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

    // Determine correct default unit based on item type
    let chosenUnit = catalogItem.unit || catalogItem.baseUnit || "";
    const uCat = (catalogItem.unit || catalogItem.baseUnit || "").toLowerCase();
    const secUCat = (catalogItem.secondaryUnit || catalogItem.secondary_unit || "").toLowerCase();
    const catNameCat = ((catalogItem.category || "") + " " + (catalogItem.name || "")).toLowerCase();
    const isCableTypeCat = ['copper', 'cable', 'wire', 'tube', 'pipe'].some(k => catNameCat.includes(k));
    const isRollItem = uCat.includes('roll') || uCat.includes('coil') || (isCableTypeCat && (secUCat.includes('m') || secUCat.includes('ft') || Boolean(catalogItem.lengthPerRoll || catalogItem.rollLength)));

    if (!chosenUnit || chosenUnit === "unit") {
      if (cat.includes("gas") || name.includes("gas") || name.includes("r32") || name.includes("r410") || name.includes("r22")) {
        chosenUnit = "kg";
      } else if (isCableTypeCat || isRollItem) {
        chosenUnit = isRollItem ? "Roll" : "metre";
      } else {
        chosenUnit = "pcs"; // AC Spares (Compressors, Fan Motors, Remotes, Capacitors) default to pcs!
      }
    }

    const baseUnit = catalogItem.baseUnit || chosenUnit || "pcs";
    let basePrice = catalogItem.sellingPrice || 0;
    if (isRollItem) {
      const rollLen = Number(catalogItem.lengthPerRoll || catalogItem.rollLength || 90);
      let metrePrice = Number(catalogItem.secondarySellingPrice || catalogItem.secondary_selling_price || catalogItem.meterPrice || 0);
      if (metrePrice <= 0 && catalogItem.sellingPrice > 0 && rollLen > 0) {
        metrePrice = Number((catalogItem.sellingPrice / rollLen).toFixed(2));
      }
      if (chosenUnit.toLowerCase().includes("metre") || chosenUnit.toLowerCase() === "m") {
        basePrice = metrePrice || 45;
      } else if (chosenUnit.toLowerCase().includes("feet") || chosenUnit.toLowerCase() === "ft") {
        basePrice = metrePrice > 0 ? Number((metrePrice / 3.28084).toFixed(2)) : 14;
      } else {
        basePrice = catalogItem.sellingPrice || catalogItem.price || 3500;
      }
    }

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

    // Update dynamic unit datalist for this row
    const datalist = document.getElementById(`unit-options-${rowId}`);
    if (datalist) {
      datalist.innerHTML = this.getUnitOptionsHtml(chosenUnit, catalogItem.category);
    }

    // Hide search dropdown
    const dropdown = document.getElementById(`search-dropdown-${rowId}`);
    if (dropdown) dropdown.style.display = "none";

    this.calculateFormTotals();

    // Fast shop counter UX: automatically focus quantity input and select text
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

    // Dynamically refresh datalist options for this row
    const datalist = document.getElementById(`unit-options-${rowId}`);
    if (datalist) {
      datalist.innerHTML = this.getUnitOptionsHtml(unit);
    }

    const prodId = row.getAttribute("data-product-id");
    const catalogItem = (window.stashState.state.items || []).find(it => it && it.id === prodId);
    const u = String(unit || "").toLowerCase().trim();
    const isRoll = u === "roll" || u === "rolls" || u.includes("roll") || u.includes("coil");
    const isMetre = u === "metre" || u === "meter" || u === "m" || u === "mtr";
    const isFeet = u === "feet" || u === "foot" || u === "ft" || u === "rft";

    const priceEl = row.querySelector(".item-price");

    if (catalogItem && (isRoll || isMetre || isFeet)) {
      const rollPrice = Number(catalogItem.sellingPrice || catalogItem.price || 0);
      const rollLen = Number(catalogItem.lengthPerRoll || catalogItem.rollLength || 90);
      let metrePrice = Number(catalogItem.secondarySellingPrice || catalogItem.secondary_selling_price || catalogItem.meterPrice || 0);
      if (metrePrice <= 0 && rollPrice > 0 && rollLen > 0) {
        metrePrice = Number((rollPrice / rollLen).toFixed(2));
      }

      if (isRoll) {
        if (priceEl && rollPrice > 0) priceEl.value = rollPrice;
      } else if (isMetre) {
        if (priceEl && metrePrice > 0) priceEl.value = metrePrice;
      } else if (isFeet) {
        // Automatically calculate feet price from per metre price: 1 metre = 3.28084 feet
        const feetPrice = metrePrice > 0 ? Number((metrePrice / 3.28084).toFixed(2)) : 0;
        if (priceEl && feetPrice > 0) priceEl.value = feetPrice;
      }
    } else {
      const basePrice = parseFloat(row.getAttribute("data-base-price")) || 0;
      const baseUnit = row.getAttribute("data-base-unit") || "pcs";
      const factor = window.stashState.getUnitConversionFactor(unit, baseUnit);

      if (priceEl && basePrice > 0) {
        if (unit === "g" || unit === "gram" || unit === "grams") {
          priceEl.value = (basePrice / 1000).toFixed(2);
        } else {
          priceEl.value = (basePrice * factor).toFixed(2);
        }
      }
    }
    this.calculateFormTotals();
  }

  onItemPickerChange(rowId, itemId) {
    this.selectProduct(rowId, itemId);
  }

  refreshAllItemPickers(newlyCreatedItemId = null, targetRowId = null) {
    if (targetRowId && newlyCreatedItemId) {
      this.selectProduct(targetRowId, newlyCreatedItemId);
    }
    this.calculateFormTotals();
  }

  removeLineItemRow(rowId) {
    const row = document.getElementById(rowId);
    if (row) {
      row.remove();
      this.calculateFormTotals();
    }
  }

  calculateFormTotals(updatePreview = true) {
    const rows = document.querySelectorAll(".line-item-row");
    const isInterState = document.getElementById("inv-form-tax-mode")?.value === "inter";
    const currency = document.getElementById("inv-form-currency")?.value || window.stashState.state.company.currency || "INR";

    const items = [];
    rows.forEach(r => {
      const rowId = r.id;
      const qty = parseFloat(r.querySelector(".item-qty")?.value) || 0;
      const unit = (r.querySelector(".item-unit")?.value || "unit").toLowerCase().trim();
      const price = parseFloat(r.querySelector(".item-price")?.value) || 0;
      const disc = parseFloat(r.querySelector(".item-disc")?.value) || 0;
      const taxRate = parseFloat(r.querySelector(".item-tax")?.value) || 0;

      // Update live unit conversion hint under unit input
      const hintEl = document.getElementById(`unit-hint-${rowId}`);
      if (hintEl) {
        const isKg = (unit === "kg" || unit.includes("kilo")) && !unit.includes("½") && !unit.includes("¼");
        const isMtr = unit.includes("metre") || unit.includes("meter") || unit === "m" || unit === "mtr" || unit.includes("(m)");
        const isFt = unit.includes("feet") || unit.includes("foot") || unit === "ft" || unit.includes("(ft)");
        if (isKg && qty > 0) {
          hintEl.textContent = `≈ ${(qty * 1000).toLocaleString()} g`;
        } else if (isMtr && qty > 0) {
          hintEl.textContent = `≈ ${(qty * 3.28084).toFixed(1)} Feet`;
        } else if (isFt && qty > 0) {
          hintEl.textContent = `≈ ${(qty * 0.3048).toFixed(2)} Metre`;
        } else {
          hintEl.textContent = "";
        }
      }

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

    const applyGst = document.getElementById("inv-form-apply-gst")?.value !== "no";
    const totals = window.stashState.calculateInvoiceTotals(items, 0, 18, isInterState, applyGst);

    const subtotalEl = document.getElementById("inv-calc-subtotal");
    const discEl = document.getElementById("inv-calc-discount");
    const taxEl = document.getElementById("inv-calc-tax");
    const grandEl = document.getElementById("inv-calc-grand-total");
    const breakdownEl = document.getElementById("inv-calc-tax-breakdown");
    const wordsEl = document.getElementById("inv-calc-amount-in-words");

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

    if (updatePreview) {
      const statusSelect = document.getElementById("inv-form-status");
      if (statusSelect && statusSelect.value === "partial") {
        this.updatePartialPaymentPreview();
      }
    }

    return totals;
  }

  showDynamicUpiQrModal() {
    const totals = this.calculateFormTotals();
    const grandTotal = totals ? totals.totalAmount : 0;
    const invNum = document.getElementById("inv-form-number")?.value || "RSP/26-27/0001";
    const comp = window.stashState.state.company;
    const upiId = comp.bankDetails?.upiId || "6374208218@upi";
    const bizName = comp.name || "ROYAL SPARES";

    const modal = document.getElementById("dynamic-upi-qr-modal");
    const imgBox = document.getElementById("dynamic-upi-qr-img-box");
    const amtEl = document.getElementById("dynamic-upi-qr-amount");
    const vpaEl = document.getElementById("dynamic-upi-qr-vpa");
    const bizEl = document.getElementById("dynamic-upi-qr-bizname");

    if (amtEl) amtEl.textContent = window.stashState.formatCurrency(grandTotal, "INR");
    if (vpaEl) vpaEl.textContent = upiId;
    if (bizEl) bizEl.textContent = bizName;

    const upiUri = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(bizName)}&am=${grandTotal.toFixed(2)}&cu=INR&tn=${encodeURIComponent('Bill ' + invNum)}`;
    const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(upiUri)}`;

    if (imgBox) {
      imgBox.innerHTML = `<img src="${qrUrl}" alt="UPI QR Code" style="width: 100%; height: 100%; object-fit: contain; border-radius: 8px;">`;
    }

    if (modal) modal.showModal();
  }

  confirmUpiPaymentFromModal() {
    const modeSelect = document.getElementById("inv-form-payment-mode");
    const statusSelect = document.getElementById("inv-form-status");
    if (modeSelect) modeSelect.value = "upi";
    if (statusSelect) statusSelect.value = "paid";
    window.stashApp.showToast("UPI Payment confirmed as Paid!", "success");
  }

  triggerLowStockWhatsAppAlerts(lowStockAlerts) {
    if (!lowStockAlerts || lowStockAlerts.length === 0) return;
    const company = window.stashState.state.company || {};
    const ownerPhone = company.ownerWhatsapp ||
      company.phone ||
      (typeof localStorage !== 'undefined' ? (localStorage.getItem('stashbook_company_owner_whatsapp') || localStorage.getItem('stashbook_company_phone')) : '') ||
      "";

    lowStockAlerts.forEach((prod) => {
      const curStock = prod.stockQuantity !== undefined ? prod.stockQuantity : (prod.stock || 0);
      const minStock = prod.minStockLevel !== undefined ? prod.minStockLevel : 5;
      const unit = prod.unit || 'units';
      const loc = prod.location || 'A1';

      const msg = `⚠️ *LOW STOCK ALERT - ${company.name || 'StashBook'}*\n\n` +
        `📦 *Product:* ${prod.name} (${prod.sku || ''})\n` +
        `📍 *Location:* ${loc}\n` +
        `📉 *Current Stock:* ${curStock} ${unit}\n` +
        `⚠️ *Min Stock Level:* ${minStock} ${unit}\n` +
        `ℹ️ *Action:* Reorder immediately to avoid stockout!`;

      // 1. Send automatic silent background WhatsApp alert via backend (CallMeBot / TextMeBot / Meta Cloud API)
      if (ownerPhone) {
        fetch('/api/communication/whatsapp/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phone: ownerPhone,
            message: msg,
            type: 'Low Stock Alert',
            product: prod,
            businessName: company.name || 'ROYAL SPARES',
            location: loc
          })
        }).catch(() => { });
      }

      window.stashApp?.showToast(
        `⚠️ Low Stock Alert: ${prod.name} is down to ${curStock} ${unit}! Automatic WhatsApp alert sent to owner.`,
        "warning",
        4500
      );
    });
  }

  async saveInvoice(shouldPrintAfter = false) {
    if (this.isSubmitting) return;
    this.isSubmitting = true;

    try {
      // Close any open product search dropdowns
      document.querySelectorAll(".product-search-dropdown").forEach(d => { d.style.display = "none"; });

      let clientName = document.getElementById("inv-form-client-name")?.value.trim();
      if (!clientName) {
        clientName = "Cash Customer";
      }

      const clientPhone = document.getElementById("inv-form-client-phone")?.value.trim() || "";
      const clientAddress = document.getElementById("inv-form-client-address")?.value.trim() || "";
      const clientGstin = document.getElementById("inv-form-client-gstin")?.value.trim() || "";
      let clientId = document.getElementById("inv-form-client")?.value || "";

      // Find or create customer (strictly verify ID matches typed name)
      let client = null;
      if (clientId) {
        const byId = window.stashState.state.clients.find(c => c.id === clientId);
        if (byId && byId.name && byId.name.toLowerCase().trim() === clientName.toLowerCase().trim()) {
          client = byId;
        }
      }
      if (!client) {
        client = window.stashState.state.clients.find(c =>
          c.name && c.name.toLowerCase().trim() === clientName.toLowerCase().trim()
        );
      }

      if (!client) {
        client = {
          id: "cli-" + Date.now(),
          name: clientName,
          phone: clientPhone,
          address: clientAddress,
          taxId: clientGstin,
          type: "customer"
        };
        window.stashState.state.clients.unshift(client);
        if (window.apiClient) {
          window.apiClient.createClient(client).catch(() => { });
        }
      } else {
        client.name = clientName;
        if (clientPhone) client.phone = clientPhone;
        if (clientAddress) client.address = clientAddress;
        if (clientGstin) client.taxId = clientGstin;
      }

      const rows = document.querySelectorAll(".line-item-row");
      if (rows.length === 0) {
        window.stashApp.showToast("Please add at least one line item.", "error");
        return;
      }

      const items = [];
      const lowStockAlerts = [];

      let hasValidationError = false;
      rows.forEach(r => {
        if (hasValidationError) return;

        const prodId = r.getAttribute("data-product-id") || r.querySelector(".item-picker")?.value || null;
        const searchInputVal = r.querySelector(".item-search-input")?.value.trim() || "";
        const hiddenName = r.querySelector(".item-name")?.value.trim() || "";
        const itemName = searchInputVal || hiddenName || "Item";
        const unit = r.querySelector(".item-unit")?.value.trim() || "pcs";
        const qty = parseFloat(r.querySelector(".item-qty")?.value) || 1;
        const price = parseFloat(r.querySelector(".item-price")?.value) || 0;
        const disc = parseFloat(r.querySelector(".item-disc")?.value) || 0;
        const tax = parseFloat(r.querySelector(".item-tax")?.value) || 0;

        // Skip empty unedited row
        if (!searchInputVal && !prodId && price <= 0) {
          return;
        }

        let catalogItem = (window.stashState.state.items || []).find(it =>
          (prodId && it.id === prodId) ||
          (it.name && it.name.toLowerCase() === itemName.toLowerCase())
        );

        // Smart fallback match if user typed partial product name without clicking dropdown
        if (!catalogItem && itemName && itemName.length >= 2 && itemName !== "Item") {
          const q = itemName.toLowerCase();
          catalogItem = (window.stashState.state.items || []).find(it =>
            (it.name && it.name.toLowerCase().startsWith(q)) ||
            (it.name && it.name.toLowerCase().includes(q)) ||
            (it.sku && it.sku.toLowerCase() === q)
          );
        }

        // Preserve the exact item name entered by user; do NOT overwrite with catalog default!
        const resolvedName = (itemName && itemName !== "Item") ? itemName : (catalogItem ? catalogItem.name : "Item");
        let resolvedPrice = price;
        if (resolvedPrice <= 0 && catalogItem && (catalogItem.sellingPrice || catalogItem.price)) {
          resolvedPrice = parseFloat(catalogItem.sellingPrice || catalogItem.price) || 0;
        }

        let resolvedUnit = unit;
        if ((!resolvedUnit || resolvedUnit === "unit") && catalogItem) {
          resolvedUnit = catalogItem.unit || catalogItem.baseUnit || "pcs";
        }

        const catItemUnit = (catalogItem?.unit || catalogItem?.baseUnit || '').toLowerCase();
        const catItemSecUnit = (catalogItem?.secondaryUnit || catalogItem?.secondary_unit || '').toLowerCase();
        const catItemCatName = ((catalogItem?.category || '') + ' ' + (catalogItem?.name || '')).toLowerCase();
        const isCableType = ['copper', 'cable', 'wire', 'tube', 'pipe'].some(k => catItemCatName.includes(k));
        const isRollItem = catItemUnit.includes('roll') || catItemUnit.includes('coil') || (isCableType && (catItemSecUnit.includes('m') || catItemSecUnit.includes('ft') || Boolean(catalogItem?.lengthPerRoll || catalogItem?.rollLength)));

        const u = String(resolvedUnit || '').toLowerCase().trim();
        const isRollUnit = u === 'roll' || u === 'rolls' || u.includes('roll') || u.includes('coil');
        const isMetreUnit = u === 'metre' || u === 'meter' || u === 'm' || u === 'mtr';
        const isFeetUnit = u === 'feet' || u === 'foot' || u === 'ft' || u === 'rft';

        // Auto-resolve unit price for cable/roll products if not manually overridden
        if (isRollItem) {
          const rollLen = Number(catalogItem?.lengthPerRoll || catalogItem?.rollLength || 90);
          let metrePrice = Number(catalogItem?.secondarySellingPrice || catalogItem?.secondary_selling_price || catalogItem?.meterPrice || 0);
          if (metrePrice <= 0 && catalogItem?.sellingPrice > 0 && rollLen > 0) {
            metrePrice = Number((catalogItem.sellingPrice / rollLen).toFixed(2));
          }
          if (isMetreUnit && metrePrice > 0) {
            if (resolvedPrice <= 0 || resolvedPrice === Number(catalogItem?.sellingPrice || catalogItem?.price)) {
              resolvedPrice = metrePrice;
            }
          } else if (isFeetUnit && metrePrice > 0) {
            if (resolvedPrice <= 0 || resolvedPrice === Number(catalogItem?.sellingPrice || catalogItem?.price)) {
              resolvedPrice = Number((metrePrice / 3.28084).toFixed(2));
            }
          } else if (isRollUnit && (catalogItem?.sellingPrice || catalogItem?.price)) {
            if (resolvedPrice <= 0 || resolvedPrice === Number(catalogItem?.secondarySellingPrice || catalogItem?.meterPrice)) {
              resolvedPrice = Number(catalogItem?.sellingPrice || catalogItem?.price);
            }
          }
        }

        const baseUnit = catalogItem?.baseUnit || catalogItem?.unit || resolvedUnit || "pcs";
        let effectiveBaseQty = 0;
        if (isRollItem) {
          const rollLen = Number(catalogItem.lengthPerRoll || catalogItem.rollLength || 90);
          if (isRollUnit) {
            effectiveBaseQty = Number((qty * rollLen).toFixed(4));
          } else if (isFeetUnit) {
            effectiveBaseQty = Number((qty / 3.28084).toFixed(4));
          } else {
            effectiveBaseQty = Number(qty.toFixed(4));
          }
        } else {
          const effectiveFactor = window.stashState.getUnitConversionFactor(resolvedUnit, baseUnit);
          effectiveBaseQty = Number((qty * effectiveFactor).toFixed(4));
        }

        // Validate stock availability for roll/cut cable
        if (catalogItem && catalogItem.type !== "service") {
          const currentStockMetres = Number(catalogItem.stockQuantity !== undefined ? catalogItem.stockQuantity : (catalogItem.stock || 0));
          const rollLen = Number(catalogItem.lengthPerRoll || catalogItem.rollLength || 90);

          let fullRollsAvail = catalogItem.fullRolls !== undefined ? catalogItem.fullRolls : (catalogItem.full_rolls !== undefined ? catalogItem.full_rolls : undefined);
          if (fullRollsAvail === undefined) {
            const secU = String(catalogItem.secondaryUnit || catalogItem.secondary_unit || '').toLowerCase();
            const hasMetreCut = secU.includes('m') || secU.includes('ft') || Boolean(catalogItem.secondarySellingPrice || catalogItem.secondary_selling_price || catalogItem.meterPrice);
            if (hasMetreCut && currentStockMetres >= rollLen && rollLen > 0) {
              fullRollsAvail = Math.floor(currentStockMetres / rollLen);
            } else {
              fullRollsAvail = Math.max(0, Math.floor(currentStockMetres));
            }
          }

          if (isRollItem && isRollUnit) {
            if (qty > fullRollsAvail) {
              const secU = String(catalogItem.secondaryUnit || catalogItem.secondary_unit || '').toLowerCase();
              const hasMetreCut = secU.includes('m') || secU.includes('ft');
              const cutPieceMsg = hasMetreCut ? ` The remaining stock is in open cut pieces (please bill as Metres).` : '';
              window.stashApp.showToast(`Cannot sell ${qty} Full Roll(s) of "${catalogItem.name}". Only ${fullRollsAvail} unbroken full roll(s) available in stock.${cutPieceMsg}`, "error");
              hasValidationError = true;
              return;
            }
          } else if (isRollItem && isMetreUnit) {
            if (qty > currentStockMetres) {
              window.stashApp.showToast(`Cannot cut ${qty}m of "${catalogItem.name}". Only ${currentStockMetres}m total available in stock.`, "error");
              hasValidationError = true;
              return;
            }
          }
        }

        const lineBase = qty * resolvedPrice;
        const lineDisc = lineBase * (disc / 100);
        const lineTotal = Number((lineBase - lineDisc).toFixed(2));

        items.push({
          productId: catalogItem ? catalogItem.id : (prodId && prodId !== "__NEW__" ? prodId : null),
          name: resolvedName,
          description: resolvedName,
          hsnSac: r.querySelector(".item-hsn")?.value.trim() || catalogItem?.hsnSac || "",
          quantity: qty,
          unit: resolvedUnit,
          price: resolvedPrice,
          purchasePrice: catalogItem ? (catalogItem.purchasePrice || catalogItem.costPrice || 0) : 0,
          discountPercent: disc,
          taxRate: tax,
          effectiveBaseQty: effectiveBaseQty,
          total: lineTotal,
          amount: lineTotal
        });

        // Deduct stock optimistically in local UI only on NEW invoice creation
        // (Backend InvoiceService.createInvoice performs the authoritative atomic DB deduction and WhatsApp alert;
        // editing an invoice must never subtract stock again or fire duplicate/stale 0-stock alerts.)
        if (!this.editingInvoiceId && catalogItem && catalogItem.type !== "service") {
          const currentQty = Number(catalogItem.stockQuantity !== undefined ? catalogItem.stockQuantity : (catalogItem.stock || 0));
          const updatedStock = Math.max(0, Number((currentQty - effectiveBaseQty).toFixed(4)));
          catalogItem.stockQuantity = updatedStock;
          catalogItem.stock = updatedStock;

          if (isRollItem) {
            const rollLen = Number(catalogItem.lengthPerRoll || catalogItem.rollLength || 90);
            if (isRollUnit) {
              const fullRollsAvail = catalogItem.fullRolls !== undefined ? catalogItem.fullRolls : (catalogItem.full_rolls !== undefined ? catalogItem.full_rolls : Math.floor(currentQty / rollLen));
              const left = Math.max(0, fullRollsAvail - qty);
              catalogItem.fullRolls = left;
              catalogItem.full_rolls = left;
            } else {
              catalogItem.fullRolls = Math.floor(updatedStock / rollLen);
              catalogItem.full_rolls = catalogItem.fullRolls;
            }
          }

          // Sync local storage cache optimistically until reloadFromBackend() reconciles with PostgreSQL
          try {
            const localItems = JSON.parse(localStorage.getItem('stashbook_items_local') || '[]');
            const lIdx = localItems.findIndex(p => p && p.id === catalogItem.id);
            if (lIdx !== -1) {
              localItems[lIdx].stockQuantity = updatedStock;
              localItems[lIdx].stock = updatedStock;
            } else {
              localItems.push({
                ...catalogItem,
                stockQuantity: updatedStock,
                stock: updatedStock
              });
            }
            localStorage.setItem('stashbook_items_local', JSON.stringify(localItems));
          } catch (_) { }

          const itemMinStock = (catalogItem.minStockLevel !== undefined && catalogItem.minStockLevel !== null)
            ? Number(catalogItem.minStockLevel)
            : 5;
          if (updatedStock <= itemMinStock && updatedStock < currentQty) {
            lowStockAlerts.push({
              ...catalogItem,
              stock: updatedStock,
              stockQuantity: updatedStock,
              minStockLevel: itemMinStock
            });
          }
        }
      });

      if (hasValidationError) {
        return;
      }

      if (items.length === 0) {
        window.stashApp.showToast("Please enter or select at least one product.", "error");
        return;
      }

      const applyGst = document.getElementById("inv-form-apply-gst")?.value !== "no";
      const isInterState = (document.getElementById("inv-form-tax-mode")?.value || "intra") === "inter";
      let invoiceNumber = document.getElementById("inv-form-number")?.value?.trim() || window.stashState.generateInvoiceNumber();
      if (!this.editingInvoiceId && /^(INV|RSV|RSP)-\d{4}-/i.test(invoiceNumber)) {
        invoiceNumber = window.stashState.generateInvoiceNumber();
      }
      const currency = document.getElementById("inv-form-currency")?.value || window.stashState.state.company.currency || "INR";
      const paymentMode = document.getElementById("inv-form-payment-mode")?.value || "cash";
      const paymentStatus = document.getElementById("inv-form-status")?.value || "paid";
      const placeOfSupply = document.getElementById("inv-form-place-of-supply")?.value || "Tamil Nadu (33)";
      const reverseCharge = document.getElementById("inv-form-reverse-charge")?.value || "No";
      const formDate = document.getElementById("inv-form-date")?.value || new Date().toISOString().split("T")[0];

      const totals = window.stashState.calculateInvoiceTotals(items, 0, 18, isInterState, applyGst);
      let amountPaid = 0;
      let balanceDue = totals.totalAmount;
      let effectiveStatus = paymentStatus;

      if (paymentStatus === "paid") {
        amountPaid = totals.totalAmount;
        balanceDue = 0;
        effectiveStatus = "paid";
      } else if (paymentStatus === "partial") {
        const rawPaid = parseFloat(document.getElementById("inv-form-amount-paid")?.value) || 0;
        amountPaid = Math.min(totals.totalAmount, Math.max(0, rawPaid));
        balanceDue = Math.max(0, Number((totals.totalAmount - amountPaid).toFixed(2)));
        if (balanceDue <= 0.005 && totals.totalAmount > 0) {
          effectiveStatus = "paid";
        } else if (amountPaid > 0) {
          effectiveStatus = "partially_paid";
        } else {
          effectiveStatus = "pending";
        }
      } else {
        amountPaid = 0;
        balanceDue = totals.totalAmount;
        effectiveStatus = "pending";
      }

      const partialRef = document.getElementById("inv-form-partial-ref")?.value?.trim() || "";

      const payload = {
        invoiceNumber,
        clientId: client.id,
        clientName: client.name,
        clientPhone: clientPhone || client.phone || "",
        phone: clientPhone || client.phone || "",
        customerPhone: clientPhone || client.phone || "",
        clientAddress: clientAddress || client.address || "",
        clientGstin: clientGstin || client.taxId || "",
        sellerName: window.stashState.state.company?.name || "",
        sellerGstin: window.stashState.state.company?.taxId || "",
        dateIssued: formDate,
        dueDate: document.getElementById("inv-form-due-date")?.value || formDate,
        currency,
        placeOfSupply,
        reverseCharge,
        paymentMode,
        status: effectiveStatus,
        paymentStatus: effectiveStatus,
        applyGst,
        totalAmount: totals.totalAmount,
        amountPaid: amountPaid,
        balanceDue: balanceDue,
        subtotal: totals.subtotal,
        taxAmount: totals.taxAmount,
        taxBreakdown: totals.taxBreakdown,
        discountAmount: totals.discountAmount,
        items,
        isInterState,
        transactionRef: partialRef,
        terms: document.getElementById("inv-form-notes")?.value || window.stashState.state.company.termsDefault,
        notes: document.getElementById("inv-form-notes")?.value || window.stashState.state.company.invoiceNotesDefault
      };

      const modal = document.getElementById("invoice-editor-modal");
      if (this.editingInvoiceId) {
        let updated = null;
        if (window.apiClient) {
          try {
            const res = await window.apiClient.updateInvoice(this.editingInvoiceId, payload);
            updated = (res && res.invoice) ? res.invoice : res;
          } catch (_) { }
        }

        if (!updated || !updated.id) {
          updated = {
            ...payload,
            id: this.editingInvoiceId
          };
        }

        const idx = window.stashState.state.invoices.findIndex(i => i.id === this.editingInvoiceId);
        if (idx !== -1) {
          window.stashState.state.invoices[idx] = updated;
        } else {
          window.stashState.state.invoices.unshift(updated);
        }
        window.stashState.saveState();
        if (window.inventoryStudio && window.inventoryStudio.renderInventoryList) {
          window.inventoryStudio.renderInventoryList();
        }
        window.stashState.triggerStateUpdate();

        if (modal && modal.open) modal.close();
        this.renderInvoiceList();

        window.stashApp.showToast(`Invoice ${updated.invoiceNumber || invoiceNumber} updated successfully!`, "success");
        const finishedId = this.editingInvoiceId;
        this.editingInvoiceId = null;

        if (shouldPrintAfter) {
          const invToPrint = updated || finishedId;
          if (this.previewInvoice) {
            this.previewInvoice(finishedId);
          }
          setTimeout(() => {
            if (window.printStudio && window.printStudio.printInvoice) {
              window.printStudio.printInvoice(invToPrint);
            }
          }, 350);
        }
        return;
      }

      let created = null;
      let stockSyncedOnServer = false;
      if (window.apiClient) {
        try {
          const res = await window.apiClient.createInvoice(payload);
          created = (res && res.invoice) ? res.invoice : res;
          stockSyncedOnServer = Boolean(res && res.stockSyncedOnServer);
        } catch (_) { }
      }

      if (!created || !created.id) {
        created = {
          ...payload,
          id: "inv-" + Date.now()
        };
      }

      // Add to local state with deduplication & immediately reflect deducted stock in Stock Management
      const existingIdx = window.stashState.state.invoices.findIndex(i =>
        i && (i.id === created.id || (i.invoiceNumber && i.invoiceNumber === created.invoiceNumber))
      );
      if (existingIdx !== -1) {
        window.stashState.state.invoices[existingIdx] = created;
      } else {
        window.stashState.state.invoices.unshift(created);
      }

      // If initial payment was made on creation, record immediate receipt in state.payments & localStorage
      if (amountPaid > 0) {
        const pmtNumber = window.stashState?.generatePaymentNumber ? window.stashState.generatePaymentNumber() : `REC-${Date.now().toString().slice(-6)}`;
        const pmtReceipt = {
          id: `REC-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
          paymentNumber: pmtNumber,
          referenceType: 'invoice',
          referenceId: created.id,
          referenceNumber: created.invoiceNumber || invoiceNumber,
          invoiceId: created.id,
          invoiceNumber: created.invoiceNumber || invoiceNumber,
          clientOrVendorId: client.id || null,
          clientOrVendorName: client.name || 'Customer',
          clientName: client.name || 'Customer',
          amount: amountPaid,
          paymentDate: formDate,
          paymentMode: paymentMode || 'Cash',
          transactionRef: partialRef || '',
          reference: partialRef || '',
          notes: effectiveStatus === 'paid' ? 'Full payment on invoice creation' : 'Advance / Partial payment on invoice creation'
        };

        if (window.stashState && window.stashState.state) {
          if (!Array.isArray(window.stashState.state.payments)) window.stashState.state.payments = [];
          window.stashState.state.payments = window.stashState.state.payments.filter(p => p && p.id !== pmtReceipt.id);
          window.stashState.state.payments.unshift(pmtReceipt);
        }
        try {
          const bizId = window.apiClient?.getUserBusinessId?.() || window.stashState?.state?.company?.id;
          const pmtKey = bizId ? `stashbook_payments_${bizId}` : null;
          if (pmtKey) {
            const localPmts = JSON.parse(localStorage.getItem(pmtKey) || '[]');
            const filteredPmts = localPmts.filter(p => p && p.id !== pmtReceipt.id);
            filteredPmts.unshift(pmtReceipt);
            localStorage.setItem(pmtKey, JSON.stringify(filteredPmts));
          }
          localStorage.removeItem('stashbook_payments_local');
        } catch (_) { }
      }

      window.stashState.saveState();
      if (window.inventoryStudio && window.inventoryStudio.renderInventoryList) {
        window.inventoryStudio.renderInventoryList();
      }
      if (window.stashApp && typeof window.stashApp.renderPaymentsList === 'function') {
        window.stashApp.renderPaymentsList();
      }
      window.stashState.triggerStateUpdate();
      if (window.stashState && window.stashState.reloadFromBackend) {
        window.stashState.reloadFromBackend().then(() => {
          if (window.inventoryStudio && window.inventoryStudio.renderInventoryList) {
            window.inventoryStudio.renderInventoryList();
          }
          if (window.stashApp && typeof window.stashApp.renderPaymentsList === 'function') {
            window.stashApp.renderPaymentsList();
          }
        }).catch(() => { });
      }

      if (modal && modal.open) modal.close();
      this.renderInvoiceList();

      // Offline fallback only: when server API handled createInvoice, backend InvoiceService already
      // dispatches the WhatsApp alert using exact post-commit PostgreSQL stock_quantity.
      if (!stockSyncedOnServer && lowStockAlerts.length > 0) {
        this.triggerLowStockWhatsAppAlerts(lowStockAlerts);
      }

      window.stashApp.showToast(`Invoice ${created.invoiceNumber || invoiceNumber} created! (Payment: ${paymentMode.toUpperCase()} - ${paymentStatus.toUpperCase()})`, "success");

      if (shouldPrintAfter) {
        const invToPrint = created || created.id;
        if (this.previewInvoice) {
          this.previewInvoice(created.id);
        }
        setTimeout(() => {
          if (window.printStudio && window.printStudio.printInvoice) {
            window.printStudio.printInvoice(invToPrint);
          }
        }, 350);
      }
    } catch (err) {
      window.stashApp.showToast("Failed to save invoice: " + err.message, "error");
    } finally {
      this.isSubmitting = false;
    }
  }

  previewInvoice(invId) {
    let inv = (window.stashState?.state?.invoices || []).find(i => String(i.id) === String(invId) || String(i.invoiceNumber) === String(invId));
    if (!inv && window.stashState && !window.stashState.isLoaded && window.stashState.loadPromise) {
      window.stashState.loadPromise.then(() => {
        const found = (window.stashState?.state?.invoices || []).find(i => String(i.id) === String(invId) || String(i.invoiceNumber) === String(invId));
        if (found) this.previewInvoice(invId);
      }).catch(() => { });
      return;
    }
    if (!inv) {
      if (window.stashApp) window.stashApp.showToast("Invoice not found or still loading...", "warning");
      return;
    }

    const company = window.stashState.state.company;
    const client = window.stashState.state.clients.find(c => c.id === inv.clientId) || {
      name: inv.clientName,
      taxId: "N/A",
      address: "Standard Address",
      email: "client@email.com"
    };

    // Transition status to viewed if it was sent
    if (inv.status === "sent") {
      inv.status = "viewed";
      if (window.invoiceShareStudio) {
        window.invoiceShareStudio.logCommunication(inv, {
          type: "Invoice Viewed",
          recipient: client.name || inv.clientName,
          status: "Viewed",
          details: "Invoice opened & viewed"
        });
      }
      window.apiClient.updateInvoice(inv.id, { status: "viewed" }).catch(() => { });
      this.renderInvoiceList();
    }

    const modal = document.getElementById("invoice-preview-modal");
    const container = document.getElementById("invoice-preview-content");
    if (!modal || !container) return;

    const invHtml = window.printStudio ? window.printStudio.getInvoiceHtml(inv) : "";
    container.innerHTML = invHtml;

    const printBtn = document.getElementById("inv-preview-print-btn");
    const shareBtn = document.getElementById("inv-preview-share-btn");
    const downloadBtn = document.getElementById("inv-preview-download-btn");
    const payBtn = document.getElementById("inv-preview-pay-btn");
    const reqPayBtn = document.getElementById("inv-preview-request-pay-btn");

    if (printBtn) printBtn.onclick = () => window.printStudio.printInvoice(inv.id);
    if (downloadBtn) downloadBtn.onclick = () => window.printStudio.downloadInvoicePdf(inv.id);
    if (reqPayBtn) reqPayBtn.onclick = () => this.openRequestPaymentModal(inv.id);
    if (shareBtn) {
      shareBtn.onclick = () => {
        window.invoiceShareStudio.openUnifiedShareModal(inv.id);
      };
    }
    if (payBtn) {
      const hasDue = Number(inv.balanceDue || 0) > 0.005 && inv.status !== "paid";
      payBtn.style.display = hasDue ? "inline-flex" : "none";
      payBtn.onclick = () => {
        modal.close();
        this.openRecordPayment(inv.id);
      };
    }

    modal.showModal();
  }

  openRecordPayment(invId) {
    const inv = window.stashState.state.invoices.find(i => i.id === invId || i.invoiceNumber === invId);
    if (!inv) return;

    const modal = document.getElementById("record-payment-modal");
    if (!modal) return;

    const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val; };
    const setText = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };

    setVal("pay-form-inv-id", inv.id);
    setText("pay-form-inv-number", inv.invoiceNumber || "");
    setText("pay-form-client", inv.clientName || "Client");
    setText("pay-form-total", window.stashState.formatCurrency(inv.totalAmount || 0, inv.currency));
    setText("pay-form-due", window.stashState.formatCurrency(inv.balanceDue || inv.totalAmount || 0, inv.currency));
    setVal("pay-form-amount", (inv.balanceDue !== undefined && inv.balanceDue !== null) ? inv.balanceDue : (inv.totalAmount || 0));
    setVal("pay-form-date", new Date().toISOString().split("T")[0]);
    setVal("pay-form-ref", "TX-" + Math.floor(100000 + Math.random() * 900000));

    if (modal.showModal && !modal.open) {
      modal.showModal();
    }
  }

  openRecordPaymentModal(invId) {
    return this.openRecordPayment(invId);
  }

  async savePayment() {
    if (this.isSubmitting) return;

    const invId = document.getElementById('pay-form-inv-id').value;
    const inv = window.stashState.state.invoices.find(i => i.id === invId || i.invoiceNumber === invId);
    if (!inv) return;

    if (inv.status === 'paid' || Number(inv.balanceDue || 0) <= 0.005) {
      window.stashApp.showToast('This invoice is already fully paid.', 'info');
      return;
    }

    const amount = parseFloat(document.getElementById('pay-form-amount').value) || 0;
    if (amount <= 0) {
      window.stashApp.showToast('Please enter a valid payment amount.', 'error');
      return;
    }

    if (amount > (Number(inv.balanceDue) + 0.01)) {
      window.stashApp.showToast(`Payment amount cannot exceed remaining balance due of ${window.stashState.formatCurrency(inv.balanceDue, inv.currency)}.`, 'error');
      return;
    }

    const payDate = document.getElementById('pay-form-date').value;
    const mode = document.getElementById('pay-form-mode').value;
    const ref = document.getElementById('pay-form-ref').value;
    const notes = document.getElementById('pay-form-notes').value;

    const btn = document.querySelector('#record-payment-modal button[onclick*="savePayment"]');
    if (btn) { btn.disabled = true; btn.textContent = 'Recording...'; }
    this.isSubmitting = true;

    try {
      await window.apiClient.recordInvoicePayment(invId, {
        amount,
        paymentDate: payDate,
        paymentMode: mode,
        transactionRef: ref,
        notes,
        paymentNumber: window.stashState.generatePaymentNumber()
      });

      const modal = document.getElementById('record-payment-modal');
      if (modal && modal.open) modal.close();

      // Re-sync state from backend / local
      try {
        await window.stashState.initFromBackend();
      } catch (_) { }

      this.renderInvoiceList();
      if (window.stashApp && typeof window.stashApp.renderPaymentsList === 'function') {
        window.stashApp.renderPaymentsList();
      }
      if (window.stashApp && typeof window.stashApp.renderDashboard === 'function') {
        window.stashApp.renderDashboard();
      }

      window.stashApp.showToast(`Payment of ${window.stashState.formatCurrency(amount, inv.currency)} recorded for ${inv.invoiceNumber}!`, 'success');
    } catch (err) {
      window.stashApp.showToast('Failed to record payment: ' + err.message, 'error');
    } finally {
      this.isSubmitting = false;
      if (btn) { btn.disabled = false; btn.textContent = 'Record Payment'; }
    }
  }

  async duplicateInvoice(invId) {
    const source = window.stashState.state.invoices.find(i => i.id === invId);
    if (!source) return;

    const duplicate = JSON.parse(JSON.stringify(source));
    duplicate.invoiceNumber = window.stashState.generateInvoiceNumber();
    duplicate.dateIssued = new Date().toISOString().split("T")[0];
    duplicate.status = "draft";
    duplicate.amountPaid = 0;
    duplicate.balanceDue = duplicate.totalAmount;
    delete duplicate.id;

    try {
      await window.apiClient.createInvoice(duplicate);
      await window.stashState.initFromBackend();
      window.stashApp.showToast(`Invoice duplicated as ${duplicate.invoiceNumber}!`, "info");
    } catch (err) {
      window.stashApp.showToast("Failed to duplicate invoice: " + err.message, "error");
    }
  }

  async deleteInvoice(invId) {
    if (!confirm('Are you sure you want to delete this invoice? This action cannot be undone.')) return;
    try {
      if (window.apiClient) {
        await window.apiClient.deleteInvoice(invId).catch(() => { });
      }
      window.stashState.state.invoices = window.stashState.state.invoices.filter(i => i.id !== invId);
      window.stashState.saveState();
      this.renderInvoiceList();
      window.stashApp.showToast('Invoice deleted successfully.', 'info');
    } catch (err) {
      window.stashApp.showToast('Failed to delete invoice: ' + err.message, 'error');
    }
  }

  // ─── REQUEST PAYMENT (WhatsApp / UPI) ───────────────────────────────────
  openRequestPaymentModal(invId) {
    const id = invId || this.currentInvoiceId;
    const inv = window.stashState.state.invoices.find(i => i.id === id);
    if (!inv) {
      if (window.stashApp) window.stashApp.showToast("Invoice not found.", "error");
      return;
    }
    this.currentInvoiceId = inv.id;

    const modal = document.getElementById("request-payment-modal");
    if (!modal) return;

    const client = window.stashState.state.clients.find(c => c.id === inv.clientId) || {};
    const comp = window.stashState.state.company || {};
    let bank = comp.bankDetails || {};
    if (!bank.accountNumber && !bank.upiId) {
      try {
        const saved = JSON.parse(localStorage.getItem('stashbook_company_profile') || '{}');
        if (saved && saved.bankDetails) bank = { ...bank, ...saved.bankDetails };
      } catch (_) { }
    }
    const curr = inv.currency || comp.currency || "INR";
    const fmt = (v) => window.stashState ? window.stashState.formatCurrency(v, curr) : `₹${v}`;

    const totalStr = fmt(inv.totalAmount || 0);
    const balanceDue = inv.balanceDue !== undefined && inv.balanceDue !== null ? inv.balanceDue : (inv.status === 'paid' ? 0 : inv.totalAmount);
    const dueStr = fmt(balanceDue);

    const setText = (elId, val) => {
      const el = document.getElementById(elId);
      if (el) el.textContent = val || "";
    };

    setText("req-pay-client-name", inv.clientName || client.name || "Customer");
    setText("req-pay-inv-num", `Invoice #${inv.invoiceNumber}`);
    setText("req-pay-amount-due", dueStr);
    setText("req-pay-due-date", inv.dueDate || "Due on receipt");

    const phoneInput = document.getElementById("req-pay-phone");
    if (phoneInput) {
      phoneInput.value = client.whatsappNumber || client.phone || inv.clientPhone || "";
    }

    const invIdInput = document.getElementById("req-pay-inv-id");
    if (invIdInput) invIdInput.value = inv.id;

    // Generate the professional payment request message
    const displayName = bank.accountName || comp.name || "Business";
    const upiId = bank.upiId || "";
    const upiNumber = bank.upiNumber || comp.phone || "";
    const instructions = bank.paymentInstructions || "Please share payment confirmation / UTR once transfer is complete.";

    let msg = `Dear ${inv.clientName || "Valued Customer"},\n\n`;
    msg += `Kindly find the payment request for Invoice ${inv.invoiceNumber} from ${comp.name}.\n\n`;
    msg += `INVOICE SUMMARY:\n`;
    msg += `• Invoice Number: ${inv.invoiceNumber}\n`;
    msg += `• Total Amount:   ${totalStr}\n`;
    msg += `• Balance Due:    ${dueStr}\n`;
    msg += `• Due Date:       ${inv.dueDate || "Due on Receipt"}\n\n`;

    msg += `PAYMENT METHODS:\n`;
    if (upiId) msg += `• UPI ID (VPA):   ${upiId}\n`;
    if (upiNumber) msg += `• Google Pay/UPI: ${upiNumber}\n`;
    if (displayName) msg += `• Account Name:   ${displayName}\n`;

    if (bank.bankName && bank.accountNumber) {
      msg += `\nBANK WIRE TRANSFER:\n`;
      msg += `• Bank Name:      ${bank.bankName}\n`;
      msg += `• Account Number: ${bank.accountNumber}\n`;
      if (bank.ifscOrRouting) msg += `• IFSC / Routing: ${bank.ifscOrRouting}\n`;
    }

    if (instructions) {
      msg += `\nINSTRUCTIONS:\n${instructions}\n`;
    }

    msg += `\nThank you for your business!\n— ${comp.name}`;

    const msgBox = document.getElementById("req-pay-message");
    if (msgBox) msgBox.value = msg;

    const statusLabel = document.getElementById("req-pay-status-label");
    if (statusLabel) statusLabel.innerHTML = "";

    const sendBtn = document.getElementById("req-pay-send-btn");
    if (sendBtn) {
      sendBtn.disabled = false;
      sendBtn.innerHTML = "💬 Send via WhatsApp";
    }

    modal.showModal();
  }

  copyPaymentRequestMessage() {
    const msgBox = document.getElementById("req-pay-message");
    const text = msgBox ? msgBox.value : "";
    if (!text) return;

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }

    if (window.stashApp) {
      window.stashApp.showToast("Payment request message copied to clipboard!", "success");
    }
  }

  async dispatchPaymentRequestWhatsApp() {
    const phoneInput = document.getElementById("req-pay-phone");
    const msgBox = document.getElementById("req-pay-message");
    const invId = document.getElementById("req-pay-inv-id")?.value;
    const rawPhone = phoneInput ? phoneInput.value.trim() : "";
    const message = msgBox ? msgBox.value.trim() : "";

    if (!message) {
      if (window.stashApp) window.stashApp.showToast("Message cannot be empty.", "warning");
      return;
    }

    const cleanDigits = rawPhone.replace(/[^0-9]/g, "");
    if (cleanDigits.length < 7) {
      if (window.stashApp) window.stashApp.showToast("Please enter a valid recipient phone number.", "warning");
      return;
    }

    const sendBtn = document.getElementById("req-pay-send-btn");
    const statusLabel = document.getElementById("req-pay-status-label");

    if (sendBtn) {
      sendBtn.disabled = true;
      sendBtn.innerHTML = "⏳ Sending...";
    }
    if (statusLabel) {
      statusLabel.innerHTML = "<span style='color:var(--sb-blue-primary);'>Sending payment request via WhatsApp...</span>";
    }

    try {
      // 1. Try sending via backend WhatsApp integration
      const response = await fetch("/api/communication/whatsapp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: rawPhone,
          message: message,
          invoiceId: invId || null,
          referenceId: invId || null,
          type: "Invoice Payment Request"
        })
      });

      const data = await response.json().catch(() => ({ success: false }));

      // 2. Open WhatsApp Web / App link as standard reliable fallback or primary
      const waPhone = cleanDigits.length === 10 ? `91${cleanDigits}` : cleanDigits;
      const waUrl = (data && data.fallbackWaUrl) || `https://wa.me/${waPhone}?text=${encodeURIComponent(message)}`;
      window.open(waUrl, "_blank");

      // 3. Log communication event on invoice
      const inv = window.stashState.state.invoices.find(i => i.id === invId);
      if (inv) {
        if (!inv.communications) inv.communications = [];
        inv.communications.unshift({
          type: "Payment Request via WhatsApp",
          recipient: rawPhone,
          date: new Date().toISOString().split("T")[0],
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          status: "Dispatched",
          details: `Dispatched payment request with UPI & bank details`
        });
        window.stashState.saveState();
      }

      if (statusLabel) {
        statusLabel.innerHTML = "<span style='color:#059669; font-weight:700;'>✓ WhatsApp opened & payment request dispatched!</span>";
      }
      if (window.stashApp) {
        window.stashApp.showToast("Payment request dispatched to WhatsApp!", "success");
      }

      setTimeout(() => {
        const modal = document.getElementById("request-payment-modal");
        if (modal && modal.open) modal.close();
      }, 1500);

    } catch (err) {
      console.warn("[RequestPayment] Backend send notice, opening wa.me fallback:", err);
      const waPhone = cleanDigits.length === 10 ? `91${cleanDigits}` : cleanDigits;
      window.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(message)}`, "_blank");

      if (statusLabel) {
        statusLabel.innerHTML = "<span style='color:#059669; font-weight:700;'>✓ Opened WhatsApp direct chat with pre-filled message!</span>";
      }
      if (window.stashApp) {
        window.stashApp.showToast("Opened WhatsApp chat with payment request!", "info");
      }
    } finally {
      if (sendBtn) {
        sendBtn.disabled = false;
        sendBtn.innerHTML = "💬 Send via WhatsApp";
      }
    }
  }
}

window.invoiceStudio = new InvoiceStudio();

// Close open product autocomplete dropdowns when clicking outside
document.addEventListener("click", (e) => {
  if (!e.target.closest(".product-search-wrapper")) {
    document.querySelectorAll(".product-search-dropdown").forEach(el => {
      el.style.display = "none";
    });
  }
});

// Reposition open product autocomplete dropdowns on scroll or window resize
window.addEventListener("scroll", () => {
  document.querySelectorAll(".product-search-dropdown").forEach(el => {
    if (el.style.display === "block") {
      const rowId = el.id.replace("search-dropdown-", "");
      if (window.invoiceStudio && window.invoiceStudio.positionProductDropdown) {
        window.invoiceStudio.positionProductDropdown(rowId);
      }
    }
  });
}, true);

window.addEventListener("resize", () => {
  document.querySelectorAll(".product-search-dropdown").forEach(el => {
    if (el.style.display === "block") {
      const rowId = el.id.replace("search-dropdown-", "");
      if (window.invoiceStudio && window.invoiceStudio.positionProductDropdown) {
        window.invoiceStudio.positionProductDropdown(rowId);
      }
    }
  });
});
