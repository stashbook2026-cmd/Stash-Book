/**
 * StashBook Inventory & Products/Services Catalog
 * Ultra-fast stock management optimized for 2,000+ products
 * Includes multi-location tracking, automated CallMeBot alerts, stock movement audit trail,
 * in-memory search, sorting, filtering, and high-performance pagination.
 */

class InventoryStudio {
  constructor() {
    this.searchQuery = "";
    this.selectedLocation = "ALL";
    this.selectedStatus = "ALL"; // ALL | IN_STOCK | LOW_STOCK | OUT_OF_STOCK
    this.sortBy = "NAME_ASC"; // NAME_ASC | NAME_DESC | STOCK_ASC | STOCK_DESC | PRICE_DESC | PRICE_ASC
    this.currentPage = 1;
    this.pageSize = 8;
    this.pendingCallbackRowId = null;
    this.pendingCallbackType = null; // 'invoice' | 'estimate'
    this.editingItemId = null;
    this.currentHistoryItemId = null;
    this.isSubmitting = false;
  }

  init() {
    this.renderInventoryList();
  }

  handleSearch(val) {
    if (this._searchTimer) clearTimeout(this._searchTimer);
    this._searchTimer = setTimeout(() => {
      this.searchQuery = (val || "").trim().toLowerCase();
      this.currentPage = 1;
      this.renderInventoryList();
    }, 180);
  }

  toggleLocationPopup(e) {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    const popup = document.getElementById("inv-location-popup");
    if (!popup) return;
    const isShowing = popup.style.display === "block";
    if (isShowing) {
      popup.style.display = "none";
    } else {
      this.renderLocationPopup();
      popup.style.display = "block";
    }
  }

  getAvailableLocations() {
    const defaultLocs = ["A1", "B1", "C1", "Godown"];
    const locSet = new Set(defaultLocs);
    try {
      const customLocs = JSON.parse(localStorage.getItem('stashbook_custom_locations') || '[]');
      if (Array.isArray(customLocs)) {
        customLocs.forEach(c => { if (c && typeof c === 'string') locSet.add(c.trim()); });
      }
    } catch (_) { }
    const items = (window.stashState && window.stashState.state && window.stashState.state.items) || [];
    items.forEach(it => {
      const loc = (it.location || "").trim();
      if (loc) {
        const matchDefault = defaultLocs.find(d => d.toLowerCase() === loc.toLowerCase());
        if (matchDefault) {
          locSet.add(matchDefault);
        } else {
          locSet.add(loc);
        }
      }
    });
    return Array.from(locSet);
  }

  addCustomLocation(locName) {
    if (!locName || !locName.trim()) return;
    const clean = locName.trim();
    try {
      const customLocs = JSON.parse(localStorage.getItem('stashbook_custom_locations') || '[]');
      const arr = Array.isArray(customLocs) ? customLocs : [];
      if (!arr.some(c => c.toLowerCase() === clean.toLowerCase())) {
        arr.push(clean);
        localStorage.setItem('stashbook_custom_locations', JSON.stringify(arr));
      }
    } catch (_) { }
  }


  getLocationBadge(locStr) {
    const raw = (locStr || "A1").trim();
    let code = "A1";
    if (/^[A-Z][0-9]$/i.test(raw)) {
      code = raw.toUpperCase();
    } else if (raw.toLowerCase().includes("godown")) {
      code = "Godown";
    } else {
      const match = raw.match(/^([A-Z][0-9]?)/i);
      code = match ? match[1].toUpperCase() : raw;
    }

    const badgeStyles = {
      'A1': { color: '#137333', bg: '#E6F4EA', border: '#A7F3D0' },
      'A2': { color: '#059669', bg: '#D1FAE5', border: '#A7F3D0' },
      'B1': { color: '#1A73E8', bg: '#E8F0FE', border: '#BFDBFE' },
      'B2': { color: '#D97706', bg: '#FEF3C7', border: '#FDE68A' },
      'C1': { color: '#9333EA', bg: '#F3E8FD', border: '#E9D5FF' },
      'Godown': { color: '#334155', bg: '#F1F5F9', border: '#CBD5E1' }
    };

    const s = badgeStyles[code] || badgeStyles[raw] || { color: '#1A73E8', bg: '#E8F0FE', border: '#BFDBFE' };
    const label = code === 'Godown' ? '🏭 Godown' : `📍 ${code}`;
    return `<span style="display: inline-block; padding: 4px 10px; border-radius: 6px; font-weight: 700; font-size: 11.5px; color: ${s.color}; background: ${s.bg}; border: 1px solid ${s.border}; letter-spacing: 0.3px;">${label}</span>`;
  }

  renderLocationPopup() {
    const popup = document.getElementById("inv-location-popup");
    if (!popup) return;

    const items = (window.stashState && window.stashState.state && window.stashState.state.items) || [];
    const locList = this.getAvailableLocations();
    const currLoc = this.selectedLocation || "ALL";

    popup.innerHTML = `
      <div style="padding: 6px 14px 4px; font-size: 11px; font-weight: 700; color: #94A3B8; text-transform: uppercase; letter-spacing: 0.5px;">FILTER BY STOCK LOCATION</div>
      <div class="inv-loc-option ${currLoc === 'ALL' ? 'active' : ''}" onclick="window.inventoryStudio.selectLocation('ALL')" style="padding: 9px 14px; font-size: 13px; font-weight: 600; cursor: pointer; display: flex; align-items: center; justify-content: space-between; color: ${currLoc === 'ALL' ? '#059669' : '#1E293B'}; background: ${currLoc === 'ALL' ? '#ECFDF5' : 'transparent'};">
        <span>📍 All Locations (${items.length})</span>
        ${currLoc === 'ALL' ? '<span style="color:#059669; font-weight: 800;">✓</span>' : ''}
      </div>
      <div style="height: 1px; background: #F1F5F9; margin: 4px 0;"></div>
      <div style="max-height: 260px; overflow-y: auto;">
        ${locList.map(loc => {
      const isSelected = currLoc.toLowerCase() === loc.toLowerCase();
      const countAtLoc = items.filter(it => (it.location || '').trim().toLowerCase() === loc.toLowerCase()).length;
      const label = loc.toLowerCase() === 'godown' ? '🏭 Godown' : `📍 ${loc}`;
      return `
            <div class="inv-loc-option ${isSelected ? 'active' : ''}" onclick="window.inventoryStudio.selectLocation('${loc}')" style="padding: 8px 14px; font-size: 13px; font-weight: 500; cursor: pointer; display: flex; align-items: center; justify-content: space-between; color: ${isSelected ? '#059669' : '#334155'}; background: ${isSelected ? '#ECFDF5' : 'transparent'};">
              <span style="display: flex; align-items: center; gap: 8px;">
                <span style="font-weight: 700; font-size: 12px; color: ${isSelected ? '#059669' : '#1E293B'};">${label}</span>
                <span style="color: #64748B;">(${countAtLoc} items)</span>
              </span>
              ${isSelected ? '<span style="color:#059669; font-weight: 800;">✓</span>' : ''}
            </div>
          `;
    }).join('')}
      </div>
      <div style="height: 1px; background: #F1F5F9; margin: 4px 0;"></div>
      <div onclick="window.inventoryStudio.promptAddNewLocationFromFilter()" style="padding: 9px 14px; font-size: 12.5px; font-weight: 700; color: #2563EB; cursor: pointer; display: flex; align-items: center; gap: 6px; background: #F8FAFC; border-radius: 0 0 10px 10px;">
        <span>➕ + Add New Location...</span>
      </div>
    `;
  }

  promptAddNewLocationFromFilter() {
    const popup = document.getElementById("inv-location-popup");
    if (popup) popup.style.display = "none";
    const newLoc = window.prompt("Enter new stock location name (e.g. D1, Shelf-4, Warehouse 2):");
    if (newLoc && newLoc.trim()) {
      const clean = newLoc.trim();
      this.addCustomLocation(clean);
      this.selectLocation(clean);
    }
  }

  selectLocation(loc) {
    this.selectedLocation = loc || "ALL";
    const labelEl = document.getElementById("inv-current-location-label");
    if (labelEl) {
      labelEl.textContent = loc === "ALL" ? "All Locations" : loc;
    }
    const popup = document.getElementById("inv-location-popup");
    if (popup) popup.style.display = "none";
    this.currentPage = 1;
    this.renderInventoryList();
  }

  handleLocationFilter(val) {
    this.selectLocation(val);
  }

  handleStatusFilter(val) {
    this.selectedStatus = val || "ALL";
    this.currentPage = 1;
    this.renderInventoryList();
  }

  handleSort(val) {
    this.sortBy = val || "NAME_ASC";
    this.renderInventoryList();
  }

  handlePageSizeChange(val) {
    this.pageSize = parseInt(val, 10) || 25;
    this.currentPage = 1;
    this.renderInventoryList();
  }

  prevPage() {
    if (this.currentPage > 1) {
      this.currentPage--;
      this.renderInventoryList();
    }
  }

  nextPage() {
    this.currentPage++;
    this.renderInventoryList();
  }

  goToPage(p) {
    this.currentPage = Math.max(1, p);
    this.renderInventoryList();
  }

  _getSecondaryStockDisplay(stockVal, unit) {
    if (!unit || stockVal === undefined || stockVal === null) return "";
    const u = String(unit).toLowerCase().trim();
    const isMtr = u.includes("metre") || u.includes("meter") || u === "m" || u.includes("(m)") || u === "mtr";
    const isFt = u.includes("feet") || u.includes("foot") || u === "ft" || u.includes("(ft)");
    const isInch = u.includes("inch") || u === "in" || u.includes("(in)");
    const isKg = (u === "kg" || u.includes("kilogram") || u === "kgs") && !u.includes("½") && !u.includes("¼");
    const isGm = (u === "g" || u === "gm" || u.includes("gram")) && !isKg;

    if (isMtr) {
      const feetVal = Number((stockVal * 3.28084).toFixed(1));
      return `<div style="font-size: 11px; color: #2563EB; font-weight: 700; margin-top: 3px; background: #EFF6FF; padding: 2px 7px; border-radius: 4px; display: inline-block;">= ${feetVal} Feet (ft)</div>`;
    }
    if (isFt) {
      const mtrVal = Number((stockVal * 0.3048).toFixed(2));
      return `<div style="font-size: 11px; color: #2563EB; font-weight: 700; margin-top: 3px; background: #EFF6FF; padding: 2px 7px; border-radius: 4px; display: inline-block;">= ${mtrVal} Metre (m)</div>`;
    }
    if (isInch) {
      const ftVal = Number((stockVal / 12).toFixed(1));
      return `<div style="font-size: 11px; color: #2563EB; font-weight: 700; margin-top: 3px; background: #EFF6FF; padding: 2px 7px; border-radius: 4px; display: inline-block;">= ${ftVal} Feet (ft)</div>`;
    }
    if (isKg) {
      const gVal = Math.round(stockVal * 1000).toLocaleString();
      return `<div style="font-size: 11px; color: #059669; font-weight: 700; margin-top: 3px; background: #ECFDF5; padding: 2px 7px; border-radius: 4px; display: inline-block;">= ${gVal} g</div>`;
    }
    if (isGm) {
      const kgVal = Number((stockVal / 1000).toFixed(3));
      return `<div style="font-size: 11px; color: #059669; font-weight: 700; margin-top: 3px; background: #ECFDF5; padding: 2px 7px; border-radius: 4px; display: inline-block;">= ${kgVal} kg</div>`;
    }
    return "";
  }

  renderInventoryList() {
    const tbody = document.getElementById("inventory-table-body");
    const countBadge = document.getElementById("nav-inventory-count");
    if (!tbody) return;

    let items = (window.stashState && window.stashState.state && window.stashState.state.items) || [];
    if (countBadge) {
      countBadge.textContent = items.length;
    }

    // Populate Dynamic Locations in filter dropdown — optimized single-pass frequency map
    const locFilterEl = document.getElementById("inv-location-filter");
    if (locFilterEl) {
      const currentSelected = (this.selectedLocation || "ALL").toLowerCase();
      const locCounts = {};
      items.forEach(it => {
        const l = (it.location || '').trim().toLowerCase();
        if (l) locCounts[l] = (locCounts[l] || 0) + 1;
      });
      const locList = this.getAvailableLocations();

      let locOptionsHtml = `<option value="ALL" ${currentSelected === 'all' ? 'selected' : ''}>📍 All Locations (${items.length})</option>`;
      locList.forEach(loc => {
        const lLower = loc.toLowerCase();
        const isSelected = currentSelected === lLower;
        const countAtLoc = locCounts[lLower] || 0;
        const label = lLower === 'godown' ? '🏭 Godown' : `📍 ${loc}`;
        locOptionsHtml += `<option value="${loc}" ${isSelected ? 'selected' : ''}>${label} (${countAtLoc})</option>`;
      });
      locFilterEl.innerHTML = locOptionsHtml;
    }

    // Identify Overall Low Stock & Out of Stock Items (cached to avoid looping 1,500+ items on page change)
    if (!this._cachedMetrics || this._cachedMetricsItemsRef !== items || this._cachedMetricsCount !== items.length) {
      let totalStockQty = 0;
      let totalStockValuation = 0;
      let lowStockCount = 0;
      let outOfStockCount = 0;
      const lowStockItems = [];

      items.forEach(it => {
        const isG = !it.type || (it.type || "").toLowerCase() === "goods" || (it.type || "").toLowerCase() === "product";
        const sVal = Number(it.stockQuantity !== undefined ? it.stockQuantity : (it.stock !== undefined ? it.stock : 0));
        const mVal = Number(it.minStockLevel !== undefined && it.minStockLevel !== null ? it.minStockLevel : (it.minStock !== undefined && it.minStock !== null ? it.minStock : 5));
        const sPrice = Number(it.sellingPrice || it.price || 0);

        if (isG) {
          totalStockQty += sVal;
          totalStockValuation += (sVal * sPrice);
          if (sVal <= 0) {
            outOfStockCount++;
            lowStockItems.push(it);
          } else if (sVal <= mVal) {
            lowStockCount++;
            lowStockItems.push(it);
          }
        }
      });

      this._cachedMetrics = { totalStockQty, totalStockValuation, lowStockCount, outOfStockCount, lowStockItems };
      this._cachedMetricsItemsRef = items;
      this._cachedMetricsCount = items.length;
    }

    const { totalStockQty, totalStockValuation, lowStockCount, outOfStockCount, lowStockItems } = this._cachedMetrics;

    // Render Summary Metrics Badges
    const metricsEl = document.getElementById("inv-metrics-summary");
    if (metricsEl) {
      metricsEl.innerHTML = `
        <span style="background: #F1F5F9; color: #334155; padding: 5px 10px; border-radius: 6px; border: 1px solid #E2E8F0;">
          📦 ${items.length} Products
        </span>
        <span style="background: #ECFDF5; color: #047857; padding: 5px 10px; border-radius: 6px; border: 1px solid #A7F3D0;">
          💰 Valuation: ${window.stashState.formatCurrency(totalStockValuation)}
        </span>
        ${lowStockCount > 0 ? `
          <span style="background: #FEF3C7; color: #92400E; padding: 5px 10px; border-radius: 6px; border: 1px solid #FDE68A; cursor: pointer;" onclick="window.inventoryStudio.handleStatusFilter('LOW_STOCK')" title="Click to filter low stock">
            ⚠️ ${lowStockCount} Low
          </span>
        ` : ''}
        ${outOfStockCount > 0 ? `
          <span style="background: #FEE2E2; color: #991B1B; padding: 5px 10px; border-radius: 6px; border: 1px solid #FECACA; cursor: pointer;" onclick="window.inventoryStudio.handleStatusFilter('OUT_OF_STOCK')" title="Click to filter out of stock">
            🚫 ${outOfStockCount} Out of Stock
          </span>
        ` : ''}
      `;
    }

    // Render Low Stock Alert Banner
    let alertBannerContainer = document.getElementById("inventory-low-stock-banner");
    if (!alertBannerContainer) {
      alertBannerContainer = document.createElement("div");
      alertBannerContainer.id = "inventory-low-stock-banner";
      const tableToolbar = document.querySelector("#view-inventory .inventory-table-toolbar");
      if (tableToolbar && tableToolbar.parentNode) {
        tableToolbar.parentNode.insertBefore(alertBannerContainer, tableToolbar.nextSibling);
      }
    }

    if (alertBannerContainer) {
      if (lowStockItems.length > 0) {
        alertBannerContainer.innerHTML = `
          <div style="background: linear-gradient(135deg, #FEF2F2 0%, #FEE2E2 100%); border: 1.5px solid #F87171; border-radius: 12px; padding: 14px 18px; margin: 0 0 16px 0; display: flex; align-items: center; justify-content: space-between; gap: 15px; flex-wrap: wrap; box-shadow: 0 4px 12px rgba(239, 68, 68, 0.1);">
            <div style="display: flex; align-items: center; gap: 12px;">
              <span style="font-size: 26px;">⚠️</span>
              <div>
                <div style="font-weight: 800; color: #991B1B; font-size: 14.5px;">
                  ${lowStockItems.length} Product${lowStockItems.length > 1 ? 's' : ''} Require Immediate Attention!
                </div>
                <div style="font-size: 12.5px; color: #B91C1C; margin-top: 3px;">
                  ${lowStockItems.slice(0, 5).map(p => `<strong>${p.name}</strong> (${Number(p.stockQuantity !== undefined ? p.stockQuantity : (p.stock || 0))} ${p.unit || 'units'} left${p.location ? ` @ <em>${p.location}</em>` : ''})`).join(', ')}${lowStockItems.length > 5 ? ` and ${lowStockItems.length - 5} more...` : ''}
                </div>
              </div>
            </div>
            <button type="button" class="btn btn-sm" style="background: #10B981; color: white; font-weight: 700; padding: 8px 14px; border: none; border-radius: 8px; cursor: pointer; display: flex; align-items: center; gap: 6px; box-shadow: 0 2px 8px rgba(16, 185, 129, 0.25);" onclick="window.inventoryStudio.sendAllLowStockWhatsApp()">
              📲 Send WhatsApp Stock Alerts
            </button>
          </div>
        `;
        alertBannerContainer.style.display = "block";
      } else {
        alertBannerContainer.innerHTML = "";
        alertBannerContainer.style.display = "none";
      }
    }

    // Filter Items by Search, Location, and Stock Status
    let filtered = items.filter(item => {
      // 1. Search Query Filter
      if (this.searchQuery) {
        const q = this.searchQuery;
        const nameMatch = (item.name || "").toLowerCase().includes(q);
        const skuMatch = (item.sku || "").toLowerCase().includes(q);
        const hsnMatch = (item.hsnSac || item.hsn_sac || "").toLowerCase().includes(q);
        const descMatch = (item.description || "").toLowerCase().includes(q);
        const locMatch = (item.location || "Main Shop").toLowerCase().includes(q);
        if (!nameMatch && !skuMatch && !hsnMatch && !descMatch && !locMatch) {
          return false;
        }
      }

      // 2. Location Filter
      if (this.selectedLocation !== "ALL") {
        const itemLoc = (item.location || "").trim().toLowerCase();
        if (itemLoc !== this.selectedLocation.toLowerCase()) {
          return false;
        }
      }

      // 3. Status Filter
      if (this.selectedStatus !== "ALL") {
        const isGoods = !item.type || (item.type || "").toLowerCase() === "goods" || (item.type || "").toLowerCase() === "product";
        const stockVal = Number(item.stockQuantity !== undefined ? item.stockQuantity : (item.stock !== undefined ? item.stock : 0));
        const minStockVal = Number(item.minStockLevel !== undefined && item.minStockLevel !== null ? item.minStockLevel : (item.minStock !== undefined && item.minStock !== null ? item.minStock : 5));

        if (!isGoods) return true;

        if (this.selectedStatus === "IN_STOCK") {
          return stockVal > minStockVal;
        } else if (this.selectedStatus === "LOW_STOCK") {
          return stockVal <= minStockVal && stockVal > 0;
        } else if (this.selectedStatus === "OUT_OF_STOCK") {
          return stockVal <= 0;
        }
      }

      return true;
    });

    // Sorting
    filtered.sort((a, b) => {
      const nameA = (a.name || "").toLowerCase();
      const nameB = (b.name || "").toLowerCase();
      const stockA = Number(a.stockQuantity !== undefined ? a.stockQuantity : (a.stock || 0));
      const stockB = Number(b.stockQuantity !== undefined ? b.stockQuantity : (b.stock || 0));
      const priceA = Number(a.sellingPrice || a.price || 0);
      const priceB = Number(b.sellingPrice || b.price || 0);

      switch (this.sortBy) {
        case "NAME_ASC":
          return nameA < nameB ? -1 : (nameA > nameB ? 1 : 0);
        case "NAME_DESC":
          return nameB < nameA ? -1 : (nameB > nameA ? 1 : 0);
        case "STOCK_ASC":
          return stockA - stockB;
        case "STOCK_DESC":
          return stockB - stockA;
        case "PRICE_DESC":
          return priceB - priceA;
        case "PRICE_ASC":
          return priceA - priceB;
        default:
          return nameA < nameB ? -1 : (nameA > nameB ? 1 : 0);
      }
    });

    // High Performance In-Memory Pagination for 2,000+ Items
    const totalFiltered = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalFiltered / this.pageSize));
    if (this.currentPage > totalPages) this.currentPage = totalPages;
    if (this.currentPage < 1) this.currentPage = 1;

    const startIndex = (this.currentPage - 1) * this.pageSize;
    const endIndex = Math.min(startIndex + this.pageSize, totalFiltered);
    const paginatedItems = filtered.slice(startIndex, endIndex);

    // Update Pagination UI
    const infoEl = document.getElementById("inv-pagination-info");
    const indicatorEl = document.getElementById("inv-page-indicator");
    const prevBtn = document.getElementById("inv-page-prev");
    const nextBtn = document.getElementById("inv-page-next");

    if (infoEl) {
      if (totalFiltered === 0) {
        infoEl.textContent = "Showing 0 of 0 products";
      } else {
        infoEl.textContent = `Showing ${startIndex + 1} – ${endIndex} of ${totalFiltered} product${totalFiltered > 1 ? 's' : ''}`;
      }
    }
    if (indicatorEl) {
      indicatorEl.textContent = `${this.currentPage} / ${totalPages}`;
    }
    if (prevBtn) {
      prevBtn.disabled = (this.currentPage <= 1);
    }
    if (nextBtn) {
      nextBtn.disabled = (this.currentPage >= totalPages);
    }

    if (paginatedItems.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="8" style="text-align: center; padding: 40px; color: var(--sb-text-muted);">
            <div style="font-size: 32px; margin-bottom: 8px;">📦</div>
            <div style="font-weight: 600; font-size: 15px;">No products match your search or filter</div>
            <div style="font-size: 12.5px; margin-top: 4px;">Try clearing filters or add a new stock item.</div>
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = paginatedItems.map(item => {
      const isGoods = !item.type || (item.type || "").toLowerCase() === "goods" || (item.type || "").toLowerCase() === "product";
      const uStr = (item.unit || '').toLowerCase().trim();
      const isRollUnit = uStr.includes('roll');
      const stockVal = Number(item.stockQuantity !== undefined ? item.stockQuantity : (item.stock !== undefined ? item.stock : 0));
      const minStockVal = Number(item.minStockLevel !== undefined && item.minStockLevel !== null ? item.minStockLevel : (item.minStock !== undefined && item.minStock !== null ? item.minStock : 5));
      const isOutOfStock = isGoods && (stockVal <= 0);
      const isLowStock = isGoods && (stockVal <= minStockVal) && !isOutOfStock;
      const margin = item.sellingPrice > 0 ? (((item.sellingPrice - (item.purchasePrice || 0)) / item.sellingPrice) * 100).toFixed(0) : 0;
      const hsnDisplay = item.hsnSac || item.hsn_sac || "-";
      const itemLocation = (item.location || "").trim();
      const rollLen = Number(item.lengthPerRoll || item.length_per_roll || item.rollLength || item.roll_length || 0);
      const fullRolls = item.fullRolls !== undefined ? item.fullRolls : (item.full_rolls !== undefined ? item.full_rolls : (rollLen > 0 ? Math.floor(stockVal / rollLen) : stockVal));

      return `
        <tr class="table-row">
          <td class="table-cell" data-label="SKU" style="padding: 12px 10px; font-size: 12.5px; vertical-align: middle;">
            <a href="javascript:void(0)" onclick="window.inventoryStudio.openEditModal('${item.id}')" style="font-weight: 700; color: #2563EB; text-decoration: none; font-size: 12.5px; font-family: monospace;">
              ${item.sku || "SKU-0000"}
            </a>
          </td>
          <td class="table-cell" data-label="Product Name" style="padding: 12px 10px; min-width: 260px; vertical-align: middle;">
            <div style="font-weight: 700; color: #0F172A; font-size: 13.5px; line-height: 1.45; word-break: break-word;" title="${item.name}">${item.name}</div>
            ${item.description ? `<div style="font-size: 11.5px; color: #64748B; margin-top: 3px; line-height: 1.3;">${item.description}</div>` : ''}
          </td>
          <td class="table-cell" data-label="Location" style="padding: 12px 10px; text-align: center; vertical-align: middle;">
            ${itemLocation ? this.getLocationBadge(itemLocation) : '<span style="color:#94A3B8;font-size:12px;">—</span>'}
          </td>
          <td class="table-cell" data-label="Stock In Hand" style="padding: 12px 10px; vertical-align: middle;">
            ${isGoods ? `
              ${isRollUnit ? `
                <div style="font-weight: 800; color: ${isOutOfStock ? '#DC2626' : (isLowStock ? '#D97706' : '#047857')}; font-size: 13px;">
                  ${fullRolls} Full Roll(s)
                </div>
                ${rollLen > 0 ? `
                  <div style="font-size: 11.5px; color: #2563EB; font-weight: 700; margin-top: 2px;">
                    Total: ${stockVal} Metres
                  </div>
                ` : ''}
              ` : `
                <div style="font-weight: 700; color: ${isOutOfStock ? '#DC2626' : (isLowStock ? '#D97706' : '#0F172A')}; font-size: 13.5px;">
                  ${stockVal} ${item.unit || "pcs"}
                </div>
              `}
              ${isOutOfStock ? `
                <div style="margin-top: 2px;">
                  <span style="font-size: 9.5px; color: #991B1B; font-weight: 800; background: #FEE2E2; padding: 1px 5px; border-radius: 3px;">🚫 Out of Stock</span>
                </div>
              ` : (isLowStock ? `
                <div style="margin-top: 2px;">
                  <span style="font-size: 9.5px; color: #92400E; font-weight: 800; background: #FEF3C7; padding: 1px 5px; border-radius: 3px;">⚠️ Low (${minStockVal})</span>
                </div>
              ` : "")}
            ` : `
              <span style="color: var(--sb-text-muted); font-size: 11.5px;">Unlimited</span>
            `}
          </td>
          <td class="table-cell" data-label="Price" style="padding: 12px 10px; vertical-align: middle;">
            <div style="font-weight: 700; color: #0F172A; font-size: 13px;">
              ${window.stashState.formatCurrency(item.sellingPrice)}
              ${isRollUnit ? '<span style="font-size:10.5px;color:#64748B;">/roll</span>' : `<span style="font-size:10.5px;color:#64748B;">/${item.unit || 'pc'}</span>`}
            </div>
            ${(isRollUnit && (item.secondarySellingPrice || item.secondary_selling_price)) ? `
              <div style="font-size: 11px; color: #059669; font-weight: 700; margin-top: 2px;">
                ₹${item.secondarySellingPrice || item.secondary_selling_price}/m (Cut)
              </div>
            ` : ''}
          </td>
          <td class="table-cell" data-label="Action" style="text-align: right; padding: 12px 10px; white-space: nowrap; width: 180px; min-width: 170px; vertical-align: middle;">
            <div style="display: inline-flex; align-items: center; justify-content: flex-end; gap: 6px;">
              ${(isLowStock || isOutOfStock) ? `
                <button type="button" class="btn btn-sm" onclick="window.inventoryStudio.sendSingleProductWhatsAppAlert('${item.id}')" style="display: inline-flex; align-items: center; gap: 4px; padding: 5px 8px; border-radius: 6px; border: 1px solid #86EFAC; background: #F0FDF4; color: #15803D; font-weight: 700; font-size: 11.5px; cursor: pointer;" title="Send WhatsApp alert for this product">
                  📲 Alert
                </button>
              ` : ''}
              ${isRollUnit ? `
                <button type="button" class="btn btn-sm" onclick="window.inventoryStudio.openRollsBreakdownModal('${item.id}')" style="display: inline-flex; align-items: center; justify-content: center; padding: 5px 8px; border-radius: 6px; border: 1px solid #BFDBFE; background: #EFF6FF; color: #1D4ED8; font-weight: 700; font-size: 11.5px; cursor: pointer;" title="View Roll Status & Cut Ledger">
                  🎞️
                </button>
              ` : ''}
              <button type="button" class="btn btn-sm inv-edit-btn" onclick="window.inventoryStudio.openEditModal('${item.id}')" style="display: inline-flex; align-items: center; gap: 4px; padding: 5px 10px; border-radius: 6px; border: 1px solid #93C5FD; background: #EFF6FF; color: #1D4ED8; font-weight: 700; font-size: 12px; cursor: pointer; transition: all 0.15s ease;" title="Edit Product">
                ✏️ Edit
              </button>
              <button type="button" class="btn btn-sm inv-delete-btn" onclick="window.inventoryStudio.deleteItem('${item.id}')" style="display: inline-flex; align-items: center; gap: 4px; padding: 5px 8px; border-radius: 6px; border: 1px solid #FECACA; background: #FEF2F2; color: #DC2626; font-weight: 700; font-size: 12px; cursor: pointer; transition: all 0.15s ease;" title="Delete Product from Inventory">
                🗑️
              </button>
            </div>
          </td>
        </tr>
      `;
    }).join("");
  }

  openCreateModal(rowId = null, contextType = null) {
    this.pendingCallbackRowId = rowId;
    this.pendingCallbackType = contextType;
    this.editingItemId = null;

    const modal = document.getElementById("item-editor-modal");
    if (!modal) return;

    const titleEl = document.getElementById("item-modal-title");
    if (titleEl) titleEl.textContent = "Add Product / Service to Catalog";
    const saveBtn = document.getElementById("item-save-btn");
    if (saveBtn) saveBtn.textContent = "Save to Catalog";
    const delBtn = document.getElementById("item-modal-delete-btn");
    if (delBtn) delBtn.style.display = "none";

    document.getElementById("item-form-sku").value = "SKU-" + Math.floor(1000 + Math.random() * 9000);
    document.getElementById("item-form-name").value = "";
    document.getElementById("item-form-hsn").value = "";
    document.getElementById("item-form-selling-price").value = "";
    document.getElementById("item-form-purchase-price").value = "";
    document.getElementById("item-form-stock").value = "50";
    document.getElementById("item-form-min-stock").value = "5";
    const rollInput = document.getElementById("item-form-length-per-roll");
    if (rollInput) rollInput.value = "";
    const secPriceInput = document.getElementById("item-form-secondary-price");
    if (secPriceInput) secPriceInput.value = "";
    const secUnitInput = document.getElementById("item-form-secondary-unit");
    if (secUnitInput) secUnitInput.value = "metre";
    this._populateLocationDropdown("A1");
    const unitEl = document.getElementById("item-form-unit");
    if (unitEl) unitEl.value = "pcs";
    this.onUnitSelectChange("pcs");
    const taxEl = document.getElementById("item-form-tax");
    if (taxEl) taxEl.value = "18";
    document.getElementById("item-form-desc").value = "";

    modal.showModal();
  }

  onUnitSelectChange(unitVal) {
    const isRoll = (unitVal || '').toLowerCase().includes('roll');
    const rollGroup = document.getElementById("item-form-roll-length-group");
    if (rollGroup) {
      rollGroup.style.display = isRoll ? "block" : "none";
    }
    const dualUnitRow = document.getElementById("item-form-dual-unit-row");
    if (dualUnitRow) {
      dualUnitRow.style.display = isRoll ? "grid" : "none";
    }
    const stockInput = document.getElementById("item-form-stock");
    const stockLabel = stockInput ? stockInput.parentElement.querySelector("label") : null;
    if (stockLabel) {
      stockLabel.textContent = isRoll ? "Stock In Hand (Number of Rolls)" : "Initial Stock In Hand";
    }
  }

  promptAddNewLocationFromModal() {
    const newLoc = window.prompt("Enter new stock location name (e.g. D1, Shelf-4, Warehouse 2):");
    if (newLoc && newLoc.trim()) {
      const clean = newLoc.trim();
      this.addCustomLocation(clean);
      this._populateLocationDropdown(clean);
    }
  }

  _populateLocationDropdown(selectedLoc = "") {
    const locInput = document.getElementById("item-form-location");
    if (!locInput) return;

    const locList = this.getAvailableLocations();
    let optionsHtml = `<option value="">Select location (A1, B1, C1, Godown)</option>`;
    locList.forEach(l => {
      const isSelected = Boolean(selectedLoc && selectedLoc.trim().toLowerCase() === l.toLowerCase());
      const label = l.toLowerCase() === 'godown' ? '🏭 Godown' : `📍 ${l}`;
      optionsHtml += `<option value="${l}" ${isSelected ? 'selected' : ''}>${label}</option>`;
    });
    optionsHtml += `<option value="__ADD_NEW__" style="color: #2563EB; font-weight: 700;">➕ + Add New Location...</option>`;

    locInput.innerHTML = optionsHtml;
    if (selectedLoc && selectedLoc.trim()) {
      const match = locList.find(l => l.toLowerCase() === selectedLoc.trim().toLowerCase());
      locInput.value = match || selectedLoc;
    } else {
      locInput.value = "A1";
    }

    locInput.onchange = (e) => {
      if (e.target.value === '__ADD_NEW__') {
        const newLoc = window.prompt("Enter new stock location name (e.g. D1, Shelf-4, Warehouse 2):");
        if (newLoc && newLoc.trim()) {
          const clean = newLoc.trim();
          this.addCustomLocation(clean);
          this._populateLocationDropdown(clean);
        } else {
          e.target.value = selectedLoc || "A1";
        }
      }
    };
  }

  openEditModal(itemId) {
    const item = window.stashState.state.items.find(it => it.id === itemId);
    if (!item) {
      window.stashApp.showToast("Product not found.", "error");
      return;
    }

    this.editingItemId = itemId;
    this._editingOriginalStock = Number(item.stockQuantity !== undefined ? item.stockQuantity : (item.stock || 0));
    const modal = document.getElementById("item-editor-modal");
    if (!modal) return;

    const titleEl = document.getElementById("item-modal-title");
    if (titleEl) titleEl.textContent = `Edit Product / Stock Item (${item.name})`;
    const saveBtn = document.getElementById("item-save-btn");
    if (saveBtn) saveBtn.textContent = "Save to Catalog";
    const delBtn = document.getElementById("item-modal-delete-btn");
    if (delBtn) delBtn.style.display = "inline-flex";

    const hsnValue = item.hsnSac || item.hsn_sac || "";
    const minStockValue = item.minStockLevel !== undefined && item.minStockLevel !== null ? item.minStockLevel : (item.minStock !== undefined && item.minStock !== null ? item.minStock : 5);

    document.getElementById("item-form-sku").value = item.sku || "";
    document.getElementById("item-form-name").value = item.name || "";
    document.getElementById("item-form-type").value = (item.type || "goods").toLowerCase();
    document.getElementById("item-form-hsn").value = hsnValue;
    document.getElementById("item-form-selling-price").value = item.sellingPrice || item.price || 0;
    document.getElementById("item-form-purchase-price").value = item.purchasePrice || item.costPrice || 0;
    const taxRateVal = (item.taxRate !== undefined && item.taxRate !== null)
      ? item.taxRate
      : ((item.tax_rate !== undefined && item.tax_rate !== null) ? item.tax_rate : 18);
    const taxEl = document.getElementById("item-form-tax");
    if (taxEl) taxEl.value = String(taxRateVal);
    const isRollItem = (item.unit || "").toLowerCase().includes("roll");
    let displayStock = item.stockQuantity !== undefined ? item.stockQuantity : (item.stock || 0);
    const rollLen = Number(item.lengthPerRoll || item.length_per_roll || item.rollLength || item.roll_length || 90);
    if (isRollItem) {
      if (item.fullRolls !== undefined && item.fullRolls !== null) {
        displayStock = Number(item.fullRolls);
      } else if (item.totalRolls !== undefined && item.totalRolls !== null && item.totalRolls > 0) {
        displayStock = Number(item.totalRolls);
      } else if (rollLen > 0) {
        displayStock = Math.floor(displayStock / rollLen);
      }
    }
    document.getElementById("item-form-stock").value = displayStock;
    document.getElementById("item-form-min-stock").value = minStockValue;
    const rollInput = document.getElementById("item-form-length-per-roll");
    if (rollInput) {
      const len = (item.lengthPerRoll !== undefined && item.lengthPerRoll !== null && item.lengthPerRoll !== "")
        ? item.lengthPerRoll
        : (item.length_per_roll !== undefined && item.length_per_roll !== null && item.length_per_roll !== "")
          ? item.length_per_roll
          : (item.rollLength !== undefined && item.rollLength !== null && item.rollLength !== "")
            ? item.rollLength
            : (item.roll_length !== undefined && item.roll_length !== null && item.roll_length !== "")
              ? item.roll_length
              : "";
      rollInput.value = len;
    }
    const secPriceInput = document.getElementById("item-form-secondary-price");
    if (secPriceInput) secPriceInput.value = item.secondarySellingPrice || item.secondary_selling_price || item.meterPrice || "";
    const secUnitInput = document.getElementById("item-form-secondary-unit");
    if (secUnitInput) secUnitInput.value = item.secondaryUnit || item.secondary_unit || "metre";
    this._populateLocationDropdown(item.location || "A1");
    const currentUnit = item.unit || "pcs";
    const unitEl = document.getElementById("item-form-unit");
    if (unitEl) unitEl.value = currentUnit;
    this.onUnitSelectChange(currentUnit);
    document.getElementById("item-form-desc").value = item.description || "";

    modal.showModal();
  }

  async saveItem() {
    const name = document.getElementById("item-form-name").value.trim();
    if (!name) {
      window.stashApp.showToast("Please enter an item name.", "error");
      return;
    }

    const sku = document.getElementById("item-form-sku").value.trim();
    const type = document.getElementById("item-form-type").value;
    const hsnSac = document.getElementById("item-form-hsn").value.trim();
    const sellingPrice = parseFloat(document.getElementById("item-form-selling-price").value) || 0;
    const purchasePrice = parseFloat(document.getElementById("item-form-purchase-price").value) || 0;
    const taxVal = document.getElementById("item-form-tax")?.value;
    const parsedTax = parseFloat(taxVal);
    const taxRate = !isNaN(parsedTax) ? parsedTax : 18;
    const stock = parseFloat(document.getElementById("item-form-stock").value) || 0;
    const rawMinStock = parseFloat(document.getElementById("item-form-min-stock").value);
    const minStock = !isNaN(rawMinStock) ? rawMinStock : 5;
    const unit = (document.getElementById("item-form-unit")?.value || "pcs").trim();
    const isRollUnit = unit.toLowerCase().includes("roll");
    const rawLen = parseFloat(document.getElementById("item-form-length-per-roll")?.value);
    const lengthPerRoll = (isRollUnit && !isNaN(rawLen) && rawLen > 0) ? rawLen : (isRollUnit ? 90 : null);
    const secondaryPrice = isRollUnit ? (parseFloat(document.getElementById("item-form-secondary-price")?.value) || null) : null;
    const secondaryUnit = isRollUnit ? (document.getElementById("item-form-secondary-unit")?.value?.trim() || "metre") : null;
    const location = (document.getElementById("item-form-location")?.value || "").trim() || "A1";
    const desc = document.getElementById("item-form-desc").value.trim();

    if (purchasePrice > sellingPrice && sellingPrice > 0) {
      if (!confirm(`Warning: Purchase Cost (₹${purchasePrice}) is higher than Selling Price (₹${sellingPrice}). This will cause negative profit margin on sales of this item. Do you want to proceed?`)) {
        return;
      }
    }

    const stockQuantityMetres = (isRollUnit && lengthPerRoll) ? (stock * lengthPerRoll) : stock;

    const payload = {
      sku: sku || undefined,
      name,
      type,
      hsnSac,
      hsn_sac: hsnSac,
      unit,
      sellingPrice,
      purchasePrice,
      taxRate,
      tax_rate: taxRate,
      stock,
      stockQuantity: stockQuantityMetres,
      rolls: isRollUnit ? stock : undefined,
      fullRolls: isRollUnit ? stock : undefined,
      minStock,
      minStockLevel: minStock,
      min_stock_level: minStock,
      lengthPerRoll,
      length_per_roll: lengthPerRoll,
      rollLength: lengthPerRoll,
      roll_length: lengthPerRoll,
      secondaryUnit,
      secondary_unit: secondaryUnit,
      secondarySellingPrice: secondaryPrice,
      secondary_selling_price: secondaryPrice,
      location,
      description: desc
    };

    const btn = document.querySelector('#item-editor-modal button[onclick*="saveItem"]');
    if (this.isSubmitting) return;
    const isEdit = Boolean(this.editingItemId);
    if (btn) { btn.disabled = true; btn.textContent = isEdit ? 'Updating...' : 'Saving...'; }
    this.isSubmitting = true;

    try {
      if (isEdit) {
        const updateRes = await window.apiClient.updateProduct(this.editingItemId, payload);
        const idx = window.stashState.state.items.findIndex(it => it.id === this.editingItemId);
        if (idx !== -1) {
          window.stashState.state.items[idx] = { ...window.stashState.state.items[idx], ...payload };
        }
        window.stashApp.showToast(`"${name}" updated successfully!`, "success");
        const prevStock = this._editingOriginalStock !== undefined ? this._editingOriginalStock : stock;
        if (!(updateRes && updateRes.success) && stock <= minStock && stock < prevStock) {
          this.sendLowStockWhatsApp(this.editingItemId).catch(() => { });
        }
        this._editingOriginalStock = undefined;
      } else {
        const res = await window.apiClient.createProduct(payload);
        const createdItem = res.product || res;
        window.stashApp.showToast(`"${name}" added to catalog at ${location}!`, "success");

        if (this.pendingCallbackType === "invoice" && this.pendingCallbackRowId) {
          window.invoiceStudio.refreshAllItemPickers(createdItem.id, this.pendingCallbackRowId);
        } else if (this.pendingCallbackType === "estimate" && this.pendingCallbackRowId) {
          window.estimatesStudio.refreshAllItemPickers(createdItem.id, this.pendingCallbackRowId);
        }
      }

      this.editingItemId = null;
      this.pendingCallbackRowId = null;
      this.pendingCallbackType = null;
      this._cachedMetrics = null;

      const modal = document.getElementById("item-editor-modal");
      if (modal && modal.open) modal.close();
      this.renderInventoryList();
    } catch (err) {
      window.stashApp.showToast("Failed to save product: " + err.message, "error");
    } finally {
      this.isSubmitting = false;
      if (btn) { btn.disabled = false; btn.textContent = isEdit ? 'Save to Catalog' : 'Save Item'; }
    }
  }

  async deleteItem(itemId) {
    const item = window.stashState.state.items.find(it => it.id === itemId);
    const itemName = item ? `"${item.name}"` : "this catalog item";
    if (!confirm(`Are you sure you want to delete ${itemName}? This will remove it from inventory.`)) return;

    try {
      if (window.apiClient && typeof window.apiClient.deleteProduct === 'function') {
        await window.apiClient.deleteProduct(itemId);
      }
      window.stashState.state.items = (window.stashState.state.items || []).filter(it => it.id !== itemId);
      try {
        const local = JSON.parse(localStorage.getItem('stashbook_items_local') || '[]');
        localStorage.setItem('stashbook_items_local', JSON.stringify(local.filter(it => it && it.id !== itemId)));
      } catch (_) { }
      window.stashState.saveState();
      this._cachedMetrics = null;
      this.renderInventoryList();
      window.stashApp?.showToast?.("Item deleted from catalog.", "info");
    } catch (err) {
      console.error("[InventoryStudio] deleteItem error:", err);
      window.stashApp?.showToast?.("Failed to delete item: " + err.message, "error");
    }
  }

  async deleteCurrentItem() {
    if (!this.editingItemId) return;
    const id = this.editingItemId;
    const modal = document.getElementById("item-editor-modal");
    if (modal) modal.close();
    await this.deleteItem(id);
  }

  // Coil / Cable Rolls & Cut Ledger Modal
  async openRollsBreakdownModal(itemId) {
    const item = window.stashState.state.items.find(it => it.id === itemId);
    if (!item) return;

    const modal = document.getElementById("item-rolls-modal");
    if (!modal) return;

    const titleEl = document.getElementById("item-rolls-modal-title");
    const subtitleEl = document.getElementById("item-rolls-modal-subtitle");
    const cardsEl = document.getElementById("item-rolls-summary-cards");
    const gridEl = document.getElementById("item-rolls-grid");
    const deductionsBody = document.getElementById("item-rolls-deductions-body");

    if (titleEl) titleEl.textContent = `🎞️ Rolls Breakdown: ${item.name} (${item.sku || 'N/A'})`;
    if (subtitleEl) subtitleEl.textContent = `Selling Unit: Roll (Full) & Metre (Cut) | Standard Roll Length: ${item.lengthPerRoll || item.length_per_roll || 90}m`;

    if (cardsEl) cardsEl.innerHTML = `<div style="grid-column: 1/-1; text-align: center; padding: 12px; color: #64748B;">Loading rolls data...</div>`;
    if (gridEl) gridEl.innerHTML = '';
    if (deductionsBody) deductionsBody.innerHTML = `<tr><td colspan="6" style="text-align: center; padding: 16px; color: #64748B;">Loading cut history...</td></tr>`;

    modal.showModal();

    try {
      const res = await window.apiClient.get(`/api/products/${encodeURIComponent(itemId)}/rolls`);
      const deductionsRes = await window.apiClient.get(`/api/products/${encodeURIComponent(itemId)}/roll-deductions`).catch(() => ({ deductions: [] }));

      const totalRolls = res.totalRolls || 0;
      const fullRolls = res.fullRolls || 0;
      const partialRolls = res.partialRolls || 0;
      const emptyRolls = res.emptyRolls || 0;
      const totalMetres = res.totalRemainingMetres || res.totalMetres || 0;
      const rolls = res.rolls || [];
      const deductions = deductionsRes.deductions || [];

      if (cardsEl) {
        cardsEl.innerHTML = `
          <div style="background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; padding: 10px 14px; text-align: center;">
            <div style="font-size: 11px; font-weight: 700; color: #64748B; text-transform: uppercase;">Total Rolls</div>
            <div style="font-size: 20px; font-weight: 800; color: #0F172A; margin-top: 2px;">${totalRolls}</div>
          </div>
          <div style="background: #ECFDF5; border: 1px solid #A7F3D0; border-radius: 8px; padding: 10px 14px; text-align: center;">
            <div style="font-size: 11px; font-weight: 700; color: #065F46; text-transform: uppercase;">🟢 Full Rolls</div>
            <div style="font-size: 20px; font-weight: 800; color: #047857; margin-top: 2px;">${fullRolls}</div>
          </div>
          <div style="background: #FEF3C7; border: 1px solid #FDE68A; border-radius: 8px; padding: 10px 14px; text-align: center;">
            <div style="font-size: 11px; font-weight: 700; color: #92400E; text-transform: uppercase;">🟡 Cut / Partial</div>
            <div style="font-size: 20px; font-weight: 800; color: #D97706; margin-top: 2px;">${partialRolls}</div>
          </div>
          <div style="background: #FEE2E2; border: 1px solid #FECACA; border-radius: 8px; padding: 10px 14px; text-align: center;">
            <div style="font-size: 11px; font-weight: 700; color: #991B1B; text-transform: uppercase;">🔴 Empty Rolls</div>
            <div style="font-size: 20px; font-weight: 800; color: #DC2626; margin-top: 2px;">${emptyRolls}</div>
          </div>
          <div style="background: #EFF6FF; border: 1px solid #BFDBFE; border-radius: 8px; padding: 10px 14px; text-align: center;">
            <div style="font-size: 11px; font-weight: 700; color: #1D4ED8; text-transform: uppercase;">📏 Total Metres</div>
            <div style="font-size: 20px; font-weight: 800; color: #2563EB; margin-top: 2px;">${totalMetres} m</div>
          </div>
        `;
      }

      if (gridEl) {
        if (rolls.length === 0) {
          gridEl.innerHTML = `<div style="grid-column: 1/-1; text-align: center; padding: 24px; color: #64748B;">No roll units tracked in database. When you purchase rolls or save length per roll, individual rolls appear here.</div>`;
        } else {
          gridEl.innerHTML = rolls.map(r => {
            const isFull = !r.isEmpty && r.status === 'full' && r.remainingLength >= r.initialLength;
            const isEmpty = r.isEmpty || r.remainingLength <= 0;
            const bg = isEmpty ? '#FEF2F2' : (isFull ? '#F0FDF4' : '#FFFBEB');
            const border = isEmpty ? '#FCA5A5' : (isFull ? '#86EFAC' : '#FCD34D');
            const textColor = isEmpty ? '#991B1B' : (isFull ? '#166534' : '#92400E');
            const badgeText = isEmpty ? 'EMPTY' : (isFull ? 'FULL ROLL' : 'PARTIAL / CUT');

            return `
              <div style="background: ${bg}; border: 1.5px solid ${border}; border-radius: 8px; padding: 12px; box-sizing: border-box;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
                  <span style="font-weight: 800; font-size: 13px; color: #0F172A;">Roll #${r.rollNumber}</span>
                  <span style="font-size: 9px; font-weight: 800; padding: 2px 6px; border-radius: 4px; background: rgba(0,0,0,0.06); color: ${textColor};">${badgeText}</span>
                </div>
                <div style="font-size: 15px; font-weight: 800; color: ${textColor};">
                  ${r.remainingLength} <span style="font-size: 11px; font-weight: 600;">/ ${r.initialLength} m</span>
                </div>
                <div style="margin-top: 8px; width: 100%; background: rgba(0,0,0,0.08); height: 6px; border-radius: 3px; overflow: hidden;">
                  <div style="width: ${Math.min(100, Math.max(0, (r.remainingLength / (r.initialLength || 90)) * 100))}%; height: 100%; background: ${textColor};"></div>
                </div>
              </div>
            `;
          }).join('');
        }
      }

      if (deductionsBody) {
        if (deductions.length === 0) {
          deductionsBody.innerHTML = `<tr><td colspan="6" style="text-align: center; padding: 18px; color: #94A3B8;">No cuts recorded yet for this product.</td></tr>`;
        } else {
          deductionsBody.innerHTML = deductions.map(d => `
            <tr>
              <td style="padding: 8px 12px;">${new Date(d.created_at || d.createdAt).toLocaleDateString()}</td>
              <td style="padding: 8px 12px; font-weight: 700;">Roll #${d.roll_number || d.rollNumber}</td>
              <td style="padding: 8px 12px; color: #2563EB; font-weight: 600;">${d.invoice_number || d.invoiceNumber || '-'}</td>
              <td style="padding: 8px 12px; text-align: right; color: #DC2626; font-weight: 700;">-${d.metres_deducted || d.metresDeducted} m</td>
              <td style="padding: 8px 12px; text-align: right; font-weight: 700;">${d.resulting_length !== undefined ? d.resulting_length : d.resultingLength} m</td>
              <td style="padding: 8px 12px; color: #64748B;">${d.notes || 'Cut sale'}</td>
            </tr>
          `).join('');
        }
      }
    } catch (err) {
      console.warn('[InventoryStudio] getProductRolls error:', err);
      if (cardsEl) cardsEl.innerHTML = `<div style="grid-column: 1/-1; text-align: center; padding: 12px; color: #DC2626;">Failed to load rolls info: ${err.message}</div>`;
    }
  }

  // Stock Movement Audit Ledger & Quick Adjustment Modal
  async openStockHistoryModal(productId) {
    const item = window.stashState.state.items.find(it => it.id === productId);
    if (!item) return;

    this.currentHistoryItemId = productId;
    const modal = document.getElementById("stock-history-modal");
    if (!modal) return;

    const titleEl = document.getElementById("stock-history-modal-title");
    const summaryEl = document.getElementById("stock-history-summary");
    const tbody = document.getElementById("stock-history-table-body");

    if (titleEl) {
      titleEl.textContent = `📦 Stock History: ${item.name} (${item.sku || 'N/A'})`;
    }

    const curStock = Number(item.stockQuantity !== undefined ? item.stockQuantity : (item.stock || 0));
    const loc = item.location || 'Main Shop';
    const minStock = Number(item.minStockLevel || item.minStock || 5);

    if (summaryEl) {
      summaryEl.innerHTML = `
        <span style="background: #F1F5F9; color: #334155; padding: 4px 10px; border-radius: 6px; font-weight: 700;">
          📍 Location: ${loc}
        </span>
        <span style="background: #EFF6FF; color: #1D4ED8; padding: 4px 10px; border-radius: 6px; font-weight: 700;">
          📊 Current Stock: ${curStock} ${item.unit || 'units'}
        </span>
        <span style="background: #FEF3C7; color: #92400E; padding: 4px 10px; border-radius: 6px; font-weight: 700;">
          ⚠️ Min Threshold: ${minStock} ${item.unit || 'units'}
        </span>
      `;
    }

    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; padding: 24px; color: var(--sb-text-muted);">Fetching movements audit trail...</td></tr>`;
    }

    modal.showModal();

    try {
      const res = await window.apiClient.getStockMovements(productId);
      const movements = (res && res.movements) ? res.movements : (Array.isArray(res) ? res : []);

      if (!tbody) return;
      if (movements.length === 0) {
        tbody.innerHTML = `
          <tr>
            <td colspan="6" style="text-align: center; padding: 30px; color: var(--sb-text-muted);">
              No past stock movements recorded for this item yet. Stock adjustments, sales, and purchases will be logged here automatically.
            </td>
          </tr>
        `;
        return;
      }

      tbody.innerHTML = movements.map(m => {
        const change = Number(m.quantity_change || m.quantityChange || 0);
        const resStock = Number(m.resulting_stock !== undefined ? m.resulting_stock : (m.resultingStock || 0));
        const dateStr = m.created_at ? new Date(m.created_at).toLocaleString() : 'N/A';
        const typeStr = (m.type || 'ADJUSTMENT').toUpperCase();

        let badgeBg = '#EFF6FF';
        let badgeColor = '#1D4ED8';
        if (typeStr === 'SALE') { badgeBg = '#FEF2F2'; badgeColor = '#DC2626'; }
        if (typeStr === 'PURCHASE') { badgeBg = '#ECFDF5'; badgeColor = '#059669'; }
        if (typeStr === 'RETURN') { badgeBg = '#F0FDF4'; badgeColor = '#16A34A'; }
        if (typeStr === 'DAMAGE') { badgeBg = '#FFF1F2'; badgeColor = '#BE123C'; }

        return `
          <tr class="table-row">
            <td style="font-family: monospace; font-size: 11.5px; white-space: nowrap;">${dateStr}</td>
            <td>
              <span style="background: ${badgeBg}; color: ${badgeColor}; font-weight: 700; font-size: 10.5px; padding: 2px 7px; border-radius: 4px; text-transform: uppercase;">
                ${typeStr}
              </span>
            </td>
            <td style="font-size: 12px; font-weight: 600;">${m.notes || m.reference_id || 'Manual'}</td>
            <td style="text-align: right; font-weight: 700; font-family: monospace; color: ${change >= 0 ? '#059669' : '#DC2626'};">
              ${change > 0 ? '+' : ''}${change}
            </td>
            <td style="text-align: right; font-weight: 700; font-family: monospace;">
              ${resStock}
            </td>
            <td style="font-size: 12px; color: var(--sb-text-muted);">${m.notes || '-'}</td>
          </tr>
        `;
      }).join("");
    } catch (err) {
      if (tbody) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: #DC2626; padding: 20px;">Could not load movements: ${err.message}</td></tr>`;
      }
    }
  }

  async submitQuickAdjustment() {
    if (!this.currentHistoryItemId) return;
    const qtyInput = document.getElementById("stock-adj-qty");
    const notesInput = document.getElementById("stock-adj-notes");
    const typeSelect = document.getElementById("stock-adj-type");

    const rawQty = parseFloat(qtyInput?.value);
    if (isNaN(rawQty) || rawQty === 0) {
      window.stashApp.showToast("Please enter a valid non-zero adjustment quantity (+/-).", "error");
      return;
    }

    const type = typeSelect?.value || 'ADJUSTMENT';
    let qtyChange = rawQty;
    if (type === 'DAMAGE' && qtyChange > 0) qtyChange = -qtyChange;
    if (type === 'RETURN' && qtyChange < 0) qtyChange = Math.abs(qtyChange);

    const notes = (notesInput?.value || "").trim() || `Manual ${type.toLowerCase()} via Stock Studio`;

    try {
      const res = await window.apiClient.adjustStock(this.currentHistoryItemId, qtyChange, type, notes);

      // Update in local state
      const item = window.stashState.state.items.find(it => it.id === this.currentHistoryItemId);
      if (item) {
        const newStock = Math.max(0, Number(item.stockQuantity !== undefined ? item.stockQuantity : (item.stock || 0)) + qtyChange);
        item.stock = newStock;
        item.stockQuantity = newStock;
        window.stashState.saveState();

        const minStock = Number(item.minStockLevel !== undefined && item.minStockLevel !== null ? item.minStockLevel : (item.minStock || 5));
        if (newStock <= minStock) {
          this.sendLowStockWhatsApp(this.currentHistoryItemId).catch(() => { });
        }
      }

      window.stashApp.showToast(`Stock updated by ${qtyChange > 0 ? '+' : ''}${qtyChange} units!`, "success");
      if (qtyInput) qtyInput.value = "";
      if (notesInput) notesInput.value = "";

      // Refresh history modal and inventory list
      this.openStockHistoryModal(this.currentHistoryItemId);
      this.renderInventoryList();
    } catch (err) {
      window.stashApp.showToast("Stock adjustment failed: " + err.message, "error");
    }
  }

  _getOwnerWhatsappPhone() {
    const comp = window.stashState.state.company || {};
    return comp.ownerWhatsapp ||
      comp.phone ||
      (typeof localStorage !== 'undefined' ? (localStorage.getItem('stashbook_company_owner_whatsapp') || localStorage.getItem('stashbook_company_phone')) : '') ||
      "";
  }

  async sendLowStockWhatsApp(itemId) {
    const item = window.stashState.state.items.find(it => it.id === itemId);
    if (!item) return;
    const comp = window.stashState.state.company || {};
    const ownerPhone = this._getOwnerWhatsappPhone();
    if (!ownerPhone) {
      window.stashApp?.showToast("Owner WhatsApp number not configured in Settings.", "warning");
      return;
    }

    const curStock = Number(item.stockQuantity !== undefined ? item.stockQuantity : (item.stock || 0));
    const minStock = Number(item.minStockLevel !== undefined && item.minStockLevel !== null ? item.minStockLevel : (item.minStock || 5));
    const loc = item.location || "A1";
    const isOut = curStock <= 0;

    const msg = `${isOut ? '🚨 *OUT OF STOCK ALERT*' : '⚠️ *LOW STOCK ALERT*'} - *${comp.name || 'My Business'}*\n\n` +
      `📦 *Product:* ${item.name}\n` +
      `🏷️ *SKU:* ${item.sku || 'N/A'}\n` +
      `📍 *Location:* ${loc}\n` +
      `📉 *Available Stock:* ${curStock} ${item.unit || 'units'} ${isOut ? '(ZERO STOCK!)' : `(Min: ${minStock})`}\n` +
      `ℹ️ *Action:* ${isOut ? 'Immediate restocking required!' : 'Reorder to prevent stockout!'}`;

    try {
      window.stashApp?.showToast(`Sending background WhatsApp alert for ${item.name}...`, "info", 2000);
      const res = await fetch('/api/communication/whatsapp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: ownerPhone,
          message: msg,
          type: 'Low Stock Alert',
          product: item,
          businessName: comp.name || 'ROYAL SPARES',
          location: loc
        })
      });
      const data = await res.json().catch(() => ({}));
      if (data && data.success) {
        window.stashApp?.showToast(`✅ WhatsApp alert sent in background to ${ownerPhone}!`, "success");
      } else {
        window.stashApp?.showToast(`WhatsApp alert queued for ${item.name}`, "info");
      }
    } catch (_) {
      window.stashApp?.showToast(`Stock alert registered for ${item.name}`, "info");
    }
  }

  async sendSingleProductWhatsAppAlert(itemId) {
    const item = (window.stashState.state.items || []).find(it => it.id === itemId);
    if (!item) return;

    const comp = window.stashState.state.company || {};
    const ownerPhone = this._getOwnerWhatsappPhone();
    const curStock = Number(item.stockQuantity !== undefined ? item.stockQuantity : (item.stock || 0));
    const minStock = Number(item.minStockLevel !== undefined && item.minStockLevel !== null ? item.minStockLevel : (item.minStock || 5));
    const loc = item.location || 'A1';
    const isOut = curStock <= 0;
    const statusText = isOut ? '🚨 OUT OF STOCK' : '⚠️ LOW STOCK';

    let msg = `*${statusText} ALERT - ${comp.name || 'My Business'}*\n\n`;
    msg += `📦 Product: *${item.name}*\n`;
    msg += `🏷️ SKU: *${item.sku || 'N/A'}*\n`;
    msg += `📍 Location: *${loc}*\n`;
    msg += `📉 Current Stock: *${curStock} ${item.unit || 'pcs'}* ${isOut ? '(ZERO STOCK!)' : `(Min Alert: ${minStock})`}\n`;
    msg += `💰 Price: ₹${item.sellingPrice || 0}\n\n`;
    msg += `ℹ️ *Action:* Urgent purchase order / restocking required!`;

    const cleanPhone = (ownerPhone || "").replace(/[^0-9]/g, "");
    const waUrl = cleanPhone
      ? `https://wa.me/${cleanPhone.length === 10 ? '91' + cleanPhone : cleanPhone}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
    window.open(waUrl, '_blank');
    window.stashApp?.showToast(`Opened WhatsApp alert for ${item.name}!`, "success");
  }

  async sendAllLowStockWhatsApp() {
    const items = window.stashState.state.items || [];
    const lowStockItems = items.filter(it => {
      const isG = !it.type || (it.type || "").toLowerCase() === "goods" || (it.type || "").toLowerCase() === "product";
      const sVal = Number(it.stockQuantity !== undefined ? it.stockQuantity : (it.stock !== undefined ? it.stock : 0));
      const mVal = Number(it.minStockLevel !== undefined && it.minStockLevel !== null ? it.minStockLevel : (it.minStock !== undefined && it.minStock !== null ? it.minStock : 5));
      return isG && sVal <= mVal;
    });

    if (lowStockItems.length === 0) {
      window.stashApp?.showToast("All items have healthy stock! No low stock alerts.", "info");
      return;
    }

    const comp = window.stashState.state.company || {};
    const ownerPhone = this._getOwnerWhatsappPhone();

    let msg = `⚠️ *LOW STOCK ALERT REPORT - ${comp.name || 'My Business'}*\n`;
    msg += `📅 Date: ${new Date().toLocaleDateString('en-IN')}\n\n`;
    lowStockItems.forEach((it, idx) => {
      const curStock = Number(it.stockQuantity !== undefined ? it.stockQuantity : (it.stock || 0));
      const loc = it.location || 'A1';
      const statusIcon = curStock <= 0 ? '🚨 [OUT OF STOCK]' : '⚠️ [LOW]';
      msg += `${idx + 1}. *${it.name}* (${it.sku || 'N/A'})\n   📍 Location: ${loc}\n   • In Stock: *${curStock} ${it.unit || 'pcs'}* (Min: ${it.minStockLevel || 5}) ${statusIcon}\n\n`;
    });
    msg += `ℹ️ *Action:* Immediate procurement or vendor restocking required!`;

    const cleanPhone = (ownerPhone || "").replace(/[^0-9]/g, "");
    const waUrl = cleanPhone
      ? `https://wa.me/${cleanPhone.length === 10 ? '91' + cleanPhone : cleanPhone}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
    window.open(waUrl, '_blank');
    window.stashApp?.showToast(`Opened WhatsApp low stock report for ${lowStockItems.length} items!`, "success");
  }

  async sendManualLowStockAlert() {
    return this.sendAllLowStockWhatsApp();
  }
}

window.inventoryStudio = new InventoryStudio();

document.addEventListener('click', (e) => {
  const container = document.querySelector('.inv-location-dropdown-container');
  const popup = document.getElementById('inv-location-popup');
  if (popup && popup.style.display === 'block' && container && !container.contains(e.target)) {
    popup.style.display = 'none';
  }
});

