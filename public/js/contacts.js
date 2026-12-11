/**
 * StashBook Customers & Vendors CRM / Party Ledger Module
 * Manages separate Customer and Vendor views, Party Ledgers, and Outstanding Balances.
 */

class ContactsStudio {
  constructor() {
    this.currentType = "all";
    this.searchQuery = "";
    this.customerSearch = "";
    this.vendorSearch = "";
  }

  init() {
    this.renderContactsList();
    this.renderCustomersList();
    this.renderVendorsList();
  }

  _calcTotalBilled(type) {
    if (type === "customer") {
      return (window.stashState?.state?.invoices || []).reduce((sum, inv) => sum + Number(inv.totalAmount || 0), 0);
    } else if (type === "vendor") {
      return (window.stashState?.state?.vendorBills || []).reduce((sum, vb) => sum + Number(vb.totalAmount || 0), 0);
    }
    return 0;
  }

  _calcTotalReceived(type) {
    if (type === "customer") {
      return (window.stashState?.state?.invoices || []).reduce((sum, inv) => sum + Number(inv.amountPaid || 0), 0);
    }
    return 0;
  }

  _calcTotalPaid(type) {
    if (type === "vendor") {
      return (window.stashState?.state?.vendorBills || []).reduce((sum, vb) => sum + Number(vb.amountPaid || 0), 0);
    }
    return 0;
  }

  // ─── COMBINED (legacy internal use) ───────────────────────────────────────
  renderContactsList() {
    const tbody = document.getElementById("contacts-table-body");
    const countBadge = document.getElementById("nav-contacts-count");
    let clients = window.stashState.state.clients;
    if (countBadge) countBadge.textContent = clients.length;
    if (!tbody) return;

    if (this.currentType !== "all") clients = clients.filter(c=>c.type===this.currentType);

    if (clients.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:40px;color:var(--sb-text-muted);">
        <div style="font-size:32px;margin-bottom:8px;">👥</div>
        <div style="font-weight:600;font-size:15px;">No contacts found</div>
        <div style="font-size:12.5px;margin-top:4px;">Click "+ Add Contact" to add customers or suppliers.</div>
      </td></tr>`;
      return;
    }

    tbody.innerHTML = clients.map(c => this._contactRow(c, 6)).join("");
  }

  // ─── CUSTOMERS LIST ────────────────────────────────────────────────────────
  renderCustomersList() {
    const tbody = document.getElementById("customers-table-body");
    const countBadge = document.getElementById("nav-customers-count");
    if (!tbody) return;

    let customers = window.stashState.state.clients.filter(c=>c.type==="customer");
    if (countBadge) countBadge.textContent = customers.length;

    if (this.customerSearch) {
      const q = this.customerSearch.toLowerCase();
      customers = customers.filter(c =>
        (c.name||"").toLowerCase().includes(q) ||
        (c.email||"").toLowerCase().includes(q) ||
        (c.phone||"").toLowerCase().includes(q) ||
        (c.taxId||"").toLowerCase().includes(q)
      );
    }

    // KPI Cards
    const totalBilledAll = this._calcTotalBilled("customer");
    const totalReceivedAll = this._calcTotalReceived("customer");
    const outstanding = customers.reduce((s,c)=>s+(c.outstandingBalance||0),0);
    const active = customers.filter(c=>(c.outstandingBalance||0)>0).length;

    const setKpi = (id,val) => { const el=document.getElementById(id); if(el) el.textContent=val; };
    setKpi("cust-kpi-total", customers.length);
    setKpi("cust-kpi-active", active);
    setKpi("cust-kpi-outstanding", window.stashState.formatCurrency(outstanding));
    setKpi("cust-kpi-billed", window.stashState.formatCurrency(totalBilledAll));

    if (customers.length === 0) {
      tbody.innerHTML = `<tr><td colspan="10" style="text-align:center;padding:48px;color:var(--sb-text-muted);">
        <div style="font-size:36px;margin-bottom:8px;">👤</div>
        <div style="font-weight:600;font-size:15px;">No customers yet</div>
        <div style="font-size:12.5px;margin-top:4px;">Add your first customer to start managing billing relationships.</div>
      </td></tr>`;
      return;
    }

    const curr = window.stashState.state.company.currency;
    tbody.innerHTML = customers.map(c => {
      const initials = c.name.split(" ").map(n=>n[0]).join("").substring(0,2).toUpperCase();
      let totalBilled = 0, totalReceived = 0;
      window.stashState.state.invoices.forEach(inv => {
        if (inv.clientId === c.id) {
          totalBilled += Number(inv.totalAmount||0);
          totalReceived += Number(inv.amountPaid||0);
        }
      });
      const outstanding = c.outstandingBalance || 0;
      const status = outstanding > 0 ? "pending" : "paid";
      const statusLabel = outstanding > 0 ? "Outstanding" : "Clear";
      return `
        <tr class="table-row">
          <td class="table-cell" data-label="Customer">
            <div class="client-info">
              <div class="client-avatar" style="background:linear-gradient(135deg,#34D399,#60A5FA);">${initials}</div>
              <div>
                <div style="font-weight:700;">${c.name}</div>
                <div style="font-size:11.5px;color:var(--sb-text-muted);">${c.contactPerson||""}</div>
              </div>
            </div>
          </td>
          <td class="table-cell" data-label="Contact">${c.contactPerson||"—"}</td>
          <td class="table-cell" data-label="Email">${c.email||"—"}</td>
          <td class="table-cell" data-label="Phone">${c.phone||"—"}</td>
          <td class="table-cell" data-label="Tax ID" style="font-family:monospace;font-size:12px;">${c.taxId||"Unregistered"}</td>
          <td class="table-cell" data-label="Billed" style="font-weight:600;">${window.stashState.formatCurrency(totalBilled,curr)}</td>
          <td class="table-cell" data-label="Received" style="color:#059669;font-weight:600;">${window.stashState.formatCurrency(totalReceived,curr)}</td>
          <td class="table-cell" data-label="Balance" style="font-weight:700;color:${outstanding>0?"#DC2626":"#059669"};">${window.stashState.formatCurrency(outstanding,curr)}</td>
          <td class="table-cell" data-label="Status"><span class="status-pill status-${status}"><span class="status-dot"></span>${statusLabel}</span></td>
          <td class="table-cell" data-label="Actions">
            <div class="customer-actions-group">
              <button class="btn btn-glass btn-sm" onclick="window.contactsStudio.openLedgerModal('${c.id}')">Ledger</button>
              <button class="btn btn-glass btn-sm" onclick="window.contactsStudio.openEditModal('${c.id}')">Edit</button>
              <button class="btn btn-outline-danger btn-sm" onclick="window.contactsStudio.deleteContact('${c.id}')" title="Delete">🗑 Delete</button>
            </div>
          </td>
        </tr>`;
    }).join("");
  }

  // ─── VENDORS LIST ──────────────────────────────────────────────────────────
  renderVendorsList() {
    const tbody = document.getElementById("vendors-table-body");
    const countBadge = document.getElementById("nav-vendors-count");
    if (!tbody) return;

    let vendors = window.stashState.state.vendors || [];
    if (countBadge) countBadge.textContent = vendors.length;

    if (this.vendorSearch) {
      const q = this.vendorSearch.toLowerCase();
      vendors = vendors.filter(v =>
        (v.name||"").toLowerCase().includes(q) ||
        (v.email||"").toLowerCase().includes(q) ||
        (v.phone||"").toLowerCase().includes(q) ||
        (v.taxId||"").toLowerCase().includes(q)
      );
    }

    // KPI Cards
    const totalBilledAll = this._calcTotalBilled("vendor");
    const totalPaidAll = this._calcTotalPaid("vendor");
    const outstanding = vendors.reduce((s,v)=>s+(v.outstandingBalance||0),0);
    const active = vendors.filter(v=>(v.outstandingBalance||0)>0).length;

    const setKpi = (id,val) => { const el=document.getElementById(id); if(el) el.textContent=val; };
    setKpi("vend-kpi-total", vendors.length);
    setKpi("vend-kpi-active", active);
    setKpi("vend-kpi-outstanding", window.stashState.formatCurrency(outstanding));
    setKpi("vend-kpi-billed", window.stashState.formatCurrency(totalBilledAll));

    if (vendors.length === 0) {
      tbody.innerHTML = `<tr><td colspan="10" style="text-align:center;padding:48px;color:var(--sb-text-muted);">
        <div style="font-size:36px;margin-bottom:8px;">🏢</div>
        <div style="font-weight:600;font-size:15px;">No vendors yet</div>
        <div style="font-size:12.5px;margin-top:4px;">Add your first vendor to start tracking supplier payments.</div>
      </td></tr>`;
      return;
    }

    const curr = window.stashState.state.company.currency;
    tbody.innerHTML = vendors.map(v => {
      const initials = v.name.split(" ").map(n=>n[0]).join("").substring(0,2).toUpperCase();
      let totalBills = 0, totalPaid = 0;
      (window.stashState.state.vendorBills||[]).forEach(bill => {
        if (bill.vendorId === v.id) {
          totalBills += Number(bill.totalAmount||0);
          totalPaid += Number(bill.amountPaid || bill.paidAmount || 0);
        }
      });
      const outstanding = Number(v.outstandingBalance !== undefined ? v.outstandingBalance : Math.max(0, totalBills - totalPaid));
      const status = outstanding > 0 ? "pending" : "paid";
      const statusLabel = outstanding > 0 ? "Has Payables" : "Clear";
      return `
        <tr class="table-row">
          <td class="table-cell" data-label="Vendor">
            <div class="client-info">
              <div class="client-avatar" style="background:linear-gradient(135deg,#F59E0B,#DC2626);">${initials}</div>
              <div>
                <div style="font-weight:700;">${v.name}</div>
                <div style="font-size:11.5px;color:var(--sb-text-muted);">${v.contactPerson||""}</div>
              </div>
            </div>
          </td>
          <td class="table-cell" data-label="Contact">${v.contactPerson||"—"}</td>
          <td class="table-cell" data-label="Email">${v.email||"—"}</td>
          <td class="table-cell" data-label="Phone">${v.phone||"—"}</td>
          <td class="table-cell" data-label="Tax ID" style="font-family:monospace;font-size:12px;">${v.taxId||"Unregistered"}</td>
          <td class="table-cell" data-label="Total Bills" style="font-weight:600;">${window.stashState.formatCurrency(totalBills,curr)}</td>
          <td class="table-cell" data-label="Total Paid" style="color:#059669;font-weight:600;">${window.stashState.formatCurrency(totalPaid,curr)}</td>
          <td class="table-cell" data-label="Payable Due" style="font-weight:700;color:${outstanding>0?"#DC2626":"#059669"};">${window.stashState.formatCurrency(outstanding,curr)}</td>
          <td class="table-cell" data-label="Status"><span class="status-pill status-${status}"><span class="status-dot"></span>${statusLabel}</span></td>
          <td class="table-cell" data-label="Actions">
            <div class="vendor-actions-group">
              <button class="btn btn-glass btn-sm" onclick="window.contactsStudio.openLedgerModal('${v.id}')">Ledger</button>
              <button class="btn btn-glass btn-sm" onclick="window.contactsStudio.openEditModal('${v.id}')">Edit</button>
              <button class="btn btn-outline-danger btn-sm" onclick="window.contactsStudio.deleteContact('${v.id}')" title="Delete">🗑 Delete</button>
            </div>
          </td>
        </tr>`;
    }).join("");
  }

  _calcTotalBilled(type) {
    let total = 0;
    window.stashState.state.clients.filter(c=>c.type===type).forEach(c=>{
      window.stashState.state.invoices.forEach(inv=>{
        if(inv.clientId===c.id) total+=Number(inv.totalAmount||0);
      });
    });
    return total;
  }

  _calcTotalReceived(type) {
    let total = 0;
    window.stashState.state.clients.filter(c=>c.type===type).forEach(c=>{
      window.stashState.state.invoices.forEach(inv=>{
        if(inv.clientId===c.id) total+=Number(inv.amountPaid||0);
      });
    });
    return total;
  }

  _contactRow(c, colspan) {
    const isVendor = c.type === "vendor";
    const initials = c.name.split(" ").map(n=>n[0]).join("").substring(0,2).toUpperCase();
    let totalBilled = 0;
    window.stashState.state.invoices.forEach(inv=>{
      if(inv.clientId===c.id) totalBilled+=inv.totalAmount;
    });
    return `
      <tr class="table-row">
        <td class="table-cell">
          <div class="client-info">
            <div class="client-avatar" style="background:${isVendor?'linear-gradient(135deg,#F59E0B,#DC2626)':'linear-gradient(135deg,#34D399,#60A5FA)'};">${initials}</div>
            <div>
              <div style="font-weight:700;">${c.name}</div>
              <div style="font-size:11.5px;color:var(--sb-text-muted);">${c.contactPerson?`${c.contactPerson} • `:""}${c.email}</div>
            </div>
          </div>
        </td>
        <td class="table-cell">
          <span style="font-size:11.5px;font-weight:700;text-transform:uppercase;padding:3px 8px;border-radius:6px;${isVendor?'background:rgba(245,158,11,0.12);color:#D97706;':'background:rgba(16,185,129,0.12);color:#059669;'}">
            ${c.type}
          </span>
        </td>
        <td class="table-cell">
          <div style="font-family:monospace;font-size:12px;color:var(--sb-text-muted);">${c.taxId||"Unregistered"}</div>
          <div style="font-size:11.5px;color:var(--sb-text-muted);">${c.phone||"-"}</div>
        </td>
        <td class="table-cell" style="font-weight:600;">${window.stashState.formatCurrency(totalBilled)}</td>
        <td class="table-cell" style="font-weight:800;color:${c.outstandingBalance>0?"#DC2626":"#059669"};">${window.stashState.formatCurrency(c.outstandingBalance||0)}</td>
        <td class="table-cell">
          <div style="display:flex;gap:6px;justify-content:flex-end;">
            <button class="btn btn-glass btn-sm" onclick="window.contactsStudio.openLedgerModal('${c.id}')">Ledger</button>
            <button class="btn btn-outline-danger btn-sm" onclick="window.contactsStudio.deleteContact('${c.id}')">🗑 Delete</button>
          </div>
        </td>
      </tr>`;
  }

  // ─── ADD CUSTOMER MODAL ───────────────────────────────────────────────────
  openAddCustomerModal() {
    const modal = document.getElementById("contact-editor-modal");
    if (!modal) return;
    document.getElementById("contact-form-type").value = "customer";
    this._clearContactForm();
    document.getElementById("contact-modal-title").textContent = "Add Customer";
    modal.showModal();
  }

  openAddVendorModal() {
    const modal = document.getElementById("contact-editor-modal");
    if (!modal) return;
    document.getElementById("contact-form-type").value = "vendor";
    this._clearContactForm();
    document.getElementById("contact-modal-title").textContent = "Add Vendor";
    modal.showModal();
  }

  openCreateModal() {
    const modal = document.getElementById("contact-editor-modal");
    if (!modal) return;
    this._clearContactForm();
    document.getElementById("contact-modal-title").textContent = "Add Customer / Vendor";
    modal.showModal();
  }

  openEditModal(contactId) {
    const c = window.stashState.state.clients.find(x=>x.id===contactId);
    if (!c) return;
    const modal = document.getElementById("contact-editor-modal");
    if (!modal) return;

    const set = (id,val) => { const el=document.getElementById(id); if(el) el.value=val||""; };
    set("contact-form-name", c.name);
    set("contact-form-type", c.type);
    set("contact-form-person", c.contactPerson);
    set("contact-form-email", c.email);
    set("contact-form-phone", c.phone);
    set("contact-form-tax", c.taxId);
    set("contact-form-address", c.address);
    set("contact-form-balance", c.openingBalance||0);

    document.getElementById("contact-modal-title").textContent = `Edit ${c.type==="vendor"?"Vendor":"Customer"}`;
    // Store editing ID
    modal.dataset.editId = contactId;
    modal.showModal();
  }

  _clearContactForm() {
    ["contact-form-name","contact-form-person","contact-form-email","contact-form-phone","contact-form-tax","contact-form-address"].forEach(id=>{
      const el=document.getElementById(id); if(el) el.value="";
    });
    const bal = document.getElementById("contact-form-balance");
    if (bal) bal.value = "0";
    const modal = document.getElementById("contact-editor-modal");
    if (modal) modal.dataset.editId = "";
  }

  async saveContact() {
    const name = document.getElementById('contact-form-name')?.value.trim();
    if (!name) { window.stashApp.showToast('Please enter contact/company name.', 'error'); return; }

    const type = document.getElementById('contact-form-type')?.value || 'customer';
    const person = document.getElementById('contact-form-person')?.value.trim();
    const email = document.getElementById('contact-form-email')?.value.trim();
    const phone = document.getElementById('contact-form-phone')?.value.trim();
    const taxId = document.getElementById('contact-form-tax')?.value.trim();
    const address = document.getElementById('contact-form-address')?.value.trim();
    const balance = parseFloat(document.getElementById('contact-form-balance')?.value) || 0;

    const modal = document.getElementById('contact-editor-modal');
    const editId = modal?.dataset.editId;

    const payload = {
      name,
      companyName: person || '',
      email: email || '',
      phone: phone || '',
      taxId: taxId || '',
      billingAddress: address || '',
      address: address || '',
      outstandingBalance: balance
    };

    const btn = document.querySelector('#contact-editor-modal button[onclick*="saveContact"]');
    if (this.isSubmitting) return;
    if (btn) { btn.disabled = true; btn.textContent = 'Saving...'; }
    this.isSubmitting = true;

    try {
      if (editId) {
        // Update existing
        if (type === 'vendor') {
          await window.apiClient.updateVendor(editId, payload);
        } else {
          await window.apiClient.updateClient(editId, payload);
        }
        window.stashApp.showToast(`${name} updated!`, 'success');
      } else {
        // Create new
        if (type === 'vendor') {
          await window.apiClient.createVendor(payload);
        } else {
          await window.apiClient.createClient(payload);
        }
        window.stashApp.showToast(`${name} added to ${type}s directory!`, 'success');
      }

      modal?.close();
      // Re-sync state from backend to get the live data
      await window.stashState.initFromBackend();
      this.renderAll();
    } catch (err) {
      window.stashApp.showToast('Failed to save contact: ' + err.message, 'error');
    } finally {
      this.isSubmitting = false;
      if (btn) { btn.disabled = false; btn.textContent = 'Save Contact'; }
    }
  }

  renderAll() {
    this.renderContactsList();
    this.renderCustomersList();
    this.renderVendorsList();
  }

  // ─── LEDGER ───────────────────────────────────────────────────────────────
  openLedgerModal(contactId) {
    const contact = (window.stashState.state.clients || []).find(c=>c.id===contactId) ||
                    (window.stashState.state.vendors || []).find(v=>v.id===contactId);
    if (!contact) return;

    const modal = document.getElementById("ledger-modal");
    const container = document.getElementById("ledger-modal-content");
    if (!modal || !container) return;
    modal.dataset.contactId = contact.id;
    modal.dataset.contactType = contact.type || (contact.vendorId ? "vendor" : "customer");

    const isVendor = contact.type === "vendor" || !contact.billingAddress;
    const transactions = [];

    if (isVendor) {
      // Vendor Ledger: Vendor Bills and Vendor Payments
      const bills = (window.stashState.state.vendorBills || []).filter(b => b.vendorId === contact.id);
      const payments = (window.stashState.state.payments || []).filter(p => p.vendorId === contact.id || p.clientOrVendorId === contact.id);

      bills.forEach(bill => {
        transactions.push({
          date: bill.billDate,
          type: "Vendor Bill",
          ref: bill.billNumber,
          debit: 0,
          credit: Number(bill.totalAmount || 0),
          status: bill.status
        });
      });

      payments.forEach(pay => {
        transactions.push({
          date: pay.paymentDate || pay.date,
          type: "Vendor Payment",
          ref: pay.paymentNumber + " (" + (pay.paymentMode || pay.mode || "Bank Transfer") + ")",
          debit: Number(pay.amount || 0),
          credit: 0,
          status: "settled"
        });
      });
    } else {
      // Customer Ledger: Invoices and Customer Payments
      const invoices = (window.stashState.state.invoices || []).filter(i => i.clientId === contact.id);
      const payments = (window.stashState.state.payments || []).filter(p => p.clientId === contact.id || (p.referenceType === "invoice" && p.clientOrVendorId === contact.id));

      invoices.forEach(inv => {
        transactions.push({
          date: inv.dateIssued,
          type: "Invoice",
          ref: inv.invoiceNumber,
          debit: Number(inv.totalAmount || 0),
          credit: 0,
          status: inv.status
        });
      });

      payments.forEach(pay => {
        transactions.push({
          date: pay.paymentDate || pay.date,
          type: "Payment Receipt",
          ref: pay.paymentNumber + " (" + (pay.paymentMode || pay.mode || "Bank") + ")",
          debit: 0,
          credit: Number(pay.amount || 0),
          status: "settled"
        });
      });
    }

    transactions.sort((a, b) => new Date(a.date) - new Date(b.date));

    let runningBalance = contact.openingBalance || 0;
    const balanceTitle = isVendor ? "Current Outstanding Payable" : "Current Outstanding Balance";
    const debitHeader = isVendor ? "Debit (-) Payments" : "Debit (+) Invoices";
    const creditHeader = isVendor ? "Credit (+) Bills" : "Credit (-) Payments";

    container.innerHTML = `
      <div style="margin-bottom:18px;display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:14px;">
        <div style="flex:1 1 240px;min-width:200px;">
          <div style="font-size:20px;font-weight:900;color:var(--sb-text-main);">${contact.name}</div>
          <div style="font-size:12px;color:var(--sb-text-muted);margin-top:4px;line-height:1.5;">
            ${contact.address||contact.billingAddress ? `<div>📍 ${contact.address||contact.billingAddress}</div>` : ""}
            <div>Tax ID: <strong>${contact.taxId||"N/A"}</strong> ${contact.email ? `• ✉️ ${contact.email}` : ""}</div>
          </div>
        </div>
        <div style="flex:1 1 200px;text-align:right;background:${contact.outstandingBalance>0?"#FEF2F2":"#F0FDF4"};padding:12px 18px;border-radius:12px;border:1.5px solid ${contact.outstandingBalance>0?"#FCA5A5":"#86EFAC"};min-width:180px;box-sizing:border-box;">
          <div style="font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:0.4px;color:${contact.outstandingBalance>0?"#991B1B":"#166534"};">${balanceTitle}</div>
          <div style="font-size:22px;font-weight:900;color:${contact.outstandingBalance>0?"#DC2626":"#059669"};margin-top:2px;">
            ${window.stashState.formatCurrency(contact.outstandingBalance||0)}
          </div>
        </div>
      </div>
      <div class="ledger-swipe-hint" style="display:flex;align-items:center;justify-content:space-between;padding:7px 12px;background:#EFF6FF;border:1px solid #BFDBFE;border-radius:8px;margin-top:12px;margin-bottom:6px;font-size:11.5px;color:var(--sb-blue-primary);font-weight:700;">
        <span>👉 Swipe table left/right to view Debit, Credit &amp; Balance</span>
        <span style="font-size:10px;background:#DBEAFE;padding:2px 6px;border-radius:4px;color:#1E40AF;">6 Columns</span>
      </div>
      <div class="table-responsive" style="width:100%;max-width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch;border-radius:10px;border:1.5px solid #BFDBFE;margin-top:4px;">
        <table class="data-table" style="min-width:520px;width:100%;border-collapse:collapse;">
          <thead>
            <tr style="background:var(--sb-blue-primary);color:#FFFFFF;">
              <th style="padding:10px 10px;font-size:11px;font-weight:800;text-transform:uppercase;color:#FFFFFF;text-align:left;width:75px;">Date</th>
              <th style="padding:10px 10px;font-size:11px;font-weight:800;text-transform:uppercase;color:#FFFFFF;text-align:left;width:95px;">Particulars</th>
              <th style="padding:10px 10px;font-size:11px;font-weight:800;text-transform:uppercase;color:#FFFFFF;text-align:left;width:95px;">Voucher Ref</th>
              <th style="padding:10px 10px;font-size:11px;font-weight:800;text-transform:uppercase;color:#FFFFFF;text-align:right;width:85px;">${debitHeader}</th>
              <th style="padding:10px 10px;font-size:11px;font-weight:800;text-transform:uppercase;color:#FFFFFF;text-align:right;width:85px;">${creditHeader}</th>
              <th style="padding:10px 10px;font-size:11px;font-weight:800;text-transform:uppercase;color:#FFFFFF;text-align:right;width:85px;">Balance</th>
            </tr>
          </thead>
          <tbody>
            ${contact.openingBalance>0?`<tr class="table-row"><td class="table-cell" style="padding:10px 12px;">-</td><td class="table-cell" style="padding:10px 12px;font-weight:700;">Opening Balance</td><td class="table-cell" style="padding:10px 12px;">-</td><td class="table-cell" style="padding:10px 12px;text-align:right;">${window.stashState.formatCurrency(contact.openingBalance)}</td><td class="table-cell" style="padding:10px 12px;text-align:right;">-</td><td class="table-cell" style="padding:10px 12px;text-align:right;font-weight:800;">${window.stashState.formatCurrency(runningBalance)}</td></tr>`:""}
            ${transactions.length===0?`<tr><td colspan="6" style="text-align:center;padding:32px 16px;color:var(--sb-text-muted);font-size:13px;">No transaction history for this party.</td></tr>`:
              transactions.map((t, idx)=>{
                if (isVendor) {
                  runningBalance = runningBalance + t.credit - t.debit;
                } else {
                  runningBalance = runningBalance + t.debit - t.credit;
                }
                const rowBg = idx % 2 === 0 ? "background:#FFFFFF;" : "background:#F8FAFC;";
                return `<tr class="table-row" style="${rowBg}">
                  <td class="table-cell" style="padding:10px 12px;font-size:12px;color:var(--sb-text-muted);">${t.date}</td>
                  <td class="table-cell" style="padding:10px 12px;font-size:12.5px;font-weight:700;color:var(--sb-text-main);">${t.type}</td>
                  <td class="table-cell" style="padding:10px 12px;font-family:monospace;font-size:12px;font-weight:700;color:var(--sb-blue-primary);">${t.ref}</td>
                  <td class="table-cell" style="padding:10px 12px;text-align:right;font-size:12.5px;font-weight:600;color:${t.debit>0?(isVendor?"#059669":"#DC2626"):"inherit"};">${t.debit>0?window.stashState.formatCurrency(t.debit):"-"}</td>
                  <td class="table-cell" style="padding:10px 12px;text-align:right;font-size:12.5px;font-weight:600;color:${t.credit>0?(isVendor?"#DC2626":"#059669"):"inherit"};">${t.credit>0?window.stashState.formatCurrency(t.credit):"-"}</td>
                  <td class="table-cell" style="padding:10px 12px;text-align:right;font-size:13px;font-weight:800;color:${runningBalance>0?"#DC2626":"#059669"};">${window.stashState.formatCurrency(runningBalance)}</td>
                </tr>`;
              }).join("")}
          </tbody>
        </table>
      </div>`;

    modal.showModal();
  }

  async deleteContact(contactId) {
    if (!confirm('Delete this contact? This cannot be undone.')) return;
    // Find the contact to determine its type
    const c = window.stashState.state.clients.find(x => x.id === contactId);
    if (!c) return;
    try {
      if (c.type === 'vendor') {
        await window.apiClient.deleteVendor(contactId);
      } else {
        await window.apiClient.deleteClient(contactId);
      }
      await window.stashState.initFromBackend();
      window.stashApp.showToast('Contact removed.', 'info');
    } catch (err) {
      window.stashApp.showToast('Failed to delete contact: ' + err.message, 'error');
    }
  }

  // ─── CSV EXPORTS ──────────────────────────────────────────────────────────
  exportCustomersCsv() {
    const customers = window.stashState.state.clients.filter(c=>c.type==="customer");
    const headers = ["Customer","Contact Person","Email","Phone","GSTIN / Tax ID","Total Billed","Amount Received","Outstanding"];
    const rows = customers.map(c => {
      let billed=0, received=0;
      window.stashState.state.invoices.forEach(inv=>{ if(inv.clientId===c.id){billed+=inv.totalAmount;received+=inv.amountPaid||0;} });
      return [c.name,c.contactPerson||"",c.email||"",c.phone||"",c.taxId||"",billed.toFixed(2),received.toFixed(2),(c.outstandingBalance||0).toFixed(2)];
    });
    window.stashApp.downloadCsv(headers, rows, "Customers");
  }

  exportVendorsCsv() {
    const vendors = window.stashState.state.clients.filter(c=>c.type==="vendor");
    const headers = ["Vendor","Contact Person","Email","Phone","GSTIN / Tax ID","Total Bills","Paid Amount","Amount Payable"];
    const rows = vendors.map(v => {
      let bills=0, paid=0;
      (window.stashState.state.vendorBills||[]).forEach(b=>{ if(b.vendorId===v.id){bills+=b.totalAmount;paid+=b.amountPaid||0;} });
      return [v.name,v.contactPerson||"",v.email||"",v.phone||"",v.taxId||"",bills.toFixed(2),paid.toFixed(2),(v.outstandingBalance||0).toFixed(2)];
    });
    window.stashApp.downloadCsv(headers, rows, "Vendors");
  }
}

window.contactsStudio = new ContactsStudio();
