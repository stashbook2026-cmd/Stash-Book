/**
 * StashBook Invoice Service
 * Financial Calculation Engine, Line Item Processor, Payment Allocation & PostgreSQL Persistence.
 */

const db = require('../../db');
const auditService = require('../audit/AuditService');
const clientService = require('../crm/ClientService');
const productService = require('../inventory/ProductService');

class InvoiceService {
  /**
   * Safe decimal calculation for invoice line items and totals
   */
  calculateTotals(items = [], discountPercent = 0, defaultTaxRate = 18, isInterState = false, applyGst = true) {
    let subtotal = 0;
    let totalDiscount = 0;
    let totalTax = 0;

    const processedItems = items.map(item => {
      const qty = Number(item.quantity) || 1;
      const price = Number(
        item.price !== undefined && item.price !== null ? item.price :
        (item.unitPrice !== undefined && item.unitPrice !== null ? item.unitPrice :
        (item.rate !== undefined && item.rate !== null ? item.rate : 0))
      ) || 0;
      const disc = item.discountPercent !== undefined && item.discountPercent !== null ? Number(item.discountPercent) : (Number(discountPercent) || 0);
      const taxRate = applyGst ? (item.taxRate !== undefined ? Number(item.taxRate) : defaultTaxRate) : 0;

      const rawItemTotal = qty * price;
      const itemDiscAmount = rawItemTotal * (disc / 100);
      const discountedItemTotal = rawItemTotal - itemDiscAmount;
      const itemTaxAmount = applyGst ? (discountedItemTotal * (taxRate / 100)) : 0;

      subtotal += rawItemTotal;
      totalDiscount += itemDiscAmount;
      totalTax += itemTaxAmount;

      return {
        productId: item.productId || item.itemId || null,
        name: item.name || item.description || 'Item',
        description: item.description || item.name || null,
        hsnSac: item.hsnSac || null,
        quantity: qty,
        unit: item.unit || 'pcs',
        price: price,
        discountPercent: disc,
        taxRate: taxRate,
        total: Number(discountedItemTotal.toFixed(2))
      };
    });

    const discountedSubtotal = subtotal - totalDiscount;
    const grandTotal = Number((discountedSubtotal + totalTax).toFixed(2));

    const taxBreakdown = applyGst
      ? (isInterState
          ? { cgst: 0, sgst: 0, igst: Number(totalTax.toFixed(2)) }
          : { cgst: Number((totalTax / 2).toFixed(2)), sgst: Number((totalTax / 2).toFixed(2)), igst: 0 })
      : { cgst: 0, sgst: 0, igst: 0 };

    return {
      items: processedItems,
      subtotal: Number(subtotal.toFixed(2)),
      discountAmount: Number(totalDiscount.toFixed(2)),
      taxAmount: Number(totalTax.toFixed(2)),
      taxBreakdown,
      totalAmount: grandTotal
    };
  }

  /**
   * Universal Unit Normalizer & Factor Calculation (Length: metre/feet/inch, Weight: kg/g, Count: pcs/nos)
   */
  getUnitConversionFactor(unit, baseUnit = "") {
    if (!unit) return 1;
    const u = String(unit).toLowerCase().trim();
    const b = String(baseUnit || "").toLowerCase().trim();

    // Helper matchers for flexible text formats
    const isFt = (s) => s.includes("feet") || s.includes("foot") || s === "ft" || s.startsWith("ft ") || s.includes("(ft)") || s.includes("ft.");
    const isMtr = (s) => s.includes("metre") || s.includes("meter") || s === "m" || s.startsWith("m ") || s.includes("(m)") || s === "mtr" || s === "mtrs";
    const isInch = (s) => s.includes("inch") || s === "in" || s.includes("(in)") || s.includes("in.");

    const isKg = (s) => (s === "kg" || s.includes("kilogram") || s === "kgs" || s.includes("(kg)")) && !s.includes("½") && !s.includes("¼") && !s.includes("¾");
    const isGram = (s) => (s === "g" || s === "gm" || s.includes("gram")) && !s.includes("kg") && !s.includes("kilo");

    // ── LENGTH CONVERSIONS (Metre <-> Feet <-> Inch) ──
    if (isMtr(b) || (!b && (isFt(u) || isMtr(u) || isInch(u)))) {
      // Base Unit is METRE
      if (isFt(u)) return 0.3048; // 1 foot = 0.3048 metres (1 / 3.28084)
      if (isInch(u)) return 0.0254; // 1 inch = 0.0254 metres
      if (isMtr(u)) return 1;
    } else if (isFt(b)) {
      // Base Unit is FEET
      if (isMtr(u)) return 3.28084; // 1 metre = 3.28084 feet
      if (isInch(u)) return 1 / 12; // 1 inch = 0.08333 feet
      if (isFt(u)) return 1;
    } else if (isInch(b)) {
      // Base Unit is INCH
      if (isMtr(u)) return 39.3701;
      if (isFt(u)) return 12;
      if (isInch(u)) return 1;
    }

    // ── WEIGHT CONVERSIONS (Kilogram <-> Grams & Fractions) ──
    if (isKg(b) || (!b && (isKg(u) || isGram(u) || u.includes("½") || u.includes("¼") || u.includes("¾")))) {
      // Base Unit is KG
      if (u.includes("500") || u.includes("½") || u.includes("1/2")) return 0.5;
      if (u.includes("250") || u.includes("¼") || u.includes("1/4")) return 0.25;
      if (u.includes("750") || u.includes("¾") || u.includes("3/4")) return 0.75;
      if (isGram(u)) return 0.001;
      if (isKg(u)) return 1;
    } else if (isGram(b)) {
      // Base Unit is GRAMS
      if (isKg(u)) return 1000;
      if (u.includes("500") || u.includes("½") || u.includes("1/2")) return 500;
      if (u.includes("250") || u.includes("¼") || u.includes("1/4")) return 250;
      if (u.includes("750") || u.includes("¾") || u.includes("3/4")) return 750;
      if (isGram(u)) return 1;
    }

    return 1;
  }

  /**
   * Get all invoices with items
   */
  async getAllInvoices(businessId = 'default-biz') {
    const invRes = await db.query(
      `SELECT * FROM invoices WHERE business_id = $1 ORDER BY date_issued DESC, created_at DESC`,
      [businessId]
    );

    if (invRes.rows.length === 0) return [];

    const invoiceIds = invRes.rows.map(r => r.id);
    const itemsRes = await db.query(
      `SELECT * FROM invoice_items WHERE invoice_id = ANY($1) ORDER BY sort_order ASC`,
      [invoiceIds]
    );

    const itemsByInv = {};
    itemsRes.rows.forEach(item => {
      if (!itemsByInv[item.invoice_id]) itemsByInv[item.invoice_id] = [];
      itemsByInv[item.invoice_id].push({
        id: item.id,
        productId: item.product_id,
        name: item.name,
        description: item.description,
        hsnSac: item.hsn_sac,
        quantity: Number(item.quantity),
        unit: item.unit,
        price: Number(item.price),
        taxRate: Number(item.tax_rate),
        discountPercent: Number(item.discount_percent),
        total: Number(item.total)
      });
    });

    return invRes.rows.map(row => this.formatInvoice(row, itemsByInv[row.id] || []));
  }

  /**
   * Get invoice by ID
   */
  async getInvoiceById(id) {
    const invRes = await db.query('SELECT * FROM invoices WHERE id = $1', [id]);
    if (invRes.rows.length === 0) return null;

    const itemsRes = await db.query(
      'SELECT * FROM invoice_items WHERE invoice_id = $1 ORDER BY sort_order ASC',
      [id]
    );

    const items = itemsRes.rows.map(item => ({
      id: item.id,
      productId: item.product_id,
      name: item.name,
      description: item.description,
      hsnSac: item.hsn_sac,
      quantity: Number(item.quantity),
      unit: item.unit,
      price: Number(item.price),
      taxRate: Number(item.tax_rate),
      discountPercent: Number(item.discount_percent),
      total: Number(item.total)
    }));

    return this.formatInvoice(invRes.rows[0], items);
  }

  /**
   * Safely generate next sequential invoice number with PostgreSQL advisory lock.
   * Format matches project convention: RSP/YY-YY/XXXX (e.g. RSP/26-27/0001)
   * Enforces global uniqueness across the entire invoices table.
   */
  async generateNextInvoiceNumber(client, businessId = 'default-biz') {
    const now = new Date();
    const currentYear = now.getFullYear();
    const fyStartYear = now.getMonth() >= 3 ? currentYear : currentYear - 1;
    const prefix = `RSP/${String(fyStartYear).slice(-2)}-${String(fyStartYear + 1).slice(-2)}/`;

    const res = await client.query(
      `SELECT invoice_number FROM invoices WHERE invoice_number LIKE $1`,
      [`${prefix}%`]
    );

    let maxNum = 0;
    for (const row of res.rows) {
      const numPart = row.invoice_number.replace(prefix, '');
      const parsed = parseInt(numPart, 10);
      if (!isNaN(parsed) && parsed > maxNum) {
        maxNum = parsed;
      }
    }

    let nextNum = maxNum + 1;
    let candidate = `${prefix}${String(nextNum).padStart(4, '0')}`;

    while (true) {
      const check = await client.query(
        `SELECT 1 FROM invoices WHERE invoice_number = $1`,
        [candidate]
      );
      if (check.rows.length === 0) break;
      nextNum++;
      candidate = `${prefix}${String(nextNum).padStart(4, '0')}`;
    }

    return candidate;
  }

  /**
   * Peek next available invoice number without locking
   */
  async peekNextInvoiceNumber(businessId = 'default-biz') {
    const now = new Date();
    const currentYear = now.getFullYear();
    const fyStartYear = now.getMonth() >= 3 ? currentYear : currentYear - 1;
    const prefix = `RSP/${String(fyStartYear).slice(-2)}-${String(fyStartYear + 1).slice(-2)}/`;

    const res = await db.query(
      `SELECT invoice_number FROM invoices WHERE invoice_number LIKE $1`,
      [`${prefix}%`]
    );

    let maxNum = 0;
    for (const row of res.rows) {
      const numPart = row.invoice_number.replace(prefix, '');
      const parsed = parseInt(numPart, 10);
      if (!isNaN(parsed) && parsed > maxNum) {
        maxNum = parsed;
      }
    }

    let nextNum = maxNum + 1;
    let candidate = `${prefix}${String(nextNum).padStart(4, '0')}`;

    while (true) {
      const check = await db.query(
        `SELECT 1 FROM invoices WHERE invoice_number = $1`,
        [candidate]
      );
      if (check.rows.length === 0) break;
      nextNum++;
      candidate = `${prefix}${String(nextNum).padStart(4, '0')}`;
    }

    return candidate;
  }

  /**
   * Create invoice with transaction safety and optional existing transaction client
   */
  async createInvoice(data, businessId = 'default-biz', existingClient = null) {
    const executeInTx = async (client) => {
      // Ensure business exists to satisfy foreign key constraint
      await client.query(`
        INSERT INTO businesses (id, name, approval_status, created_at, updated_at)
        VALUES ($1, 'My Business', 'approved', NOW(), NOW())
        ON CONFLICT (id) DO NOTHING
      `, [businessId]).catch(() => {});

      // Serialize invoice creation globally using PostgreSQL advisory transaction lock
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['invoice_sequence_global_lock']);

      let finalInvoiceNumber = data.invoiceNumber ? String(data.invoiceNumber).trim() : '';

      // Replace legacy auto-prefixes (INV-2026- / RSV-2026- / RSP-2026-) if sent by a stale cached tab
      if (!finalInvoiceNumber || /^(INV|RSV|RSP)-\d{4}-/i.test(finalInvoiceNumber)) {
        finalInvoiceNumber = await this.generateNextInvoiceNumber(client, businessId);
      } else {
        // Check if requested number is already taken table-wide
        const exists = await client.query(
          'SELECT 1 FROM invoices WHERE invoice_number = $1',
          [finalInvoiceNumber]
        );
        if (exists.rows.length > 0) {
          // Collision: safely allocate next sequential unique number
          finalInvoiceNumber = await this.generateNextInvoiceNumber(client, businessId);
        }
      }

      const id = data.id || `INV-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
      const applyGst = data.applyGst !== false;
      const calc = this.calculateTotals(
        data.items || [],
        Number(data.discountPercent) || 0,
        Number(data.taxRate) || 18,
        data.isInterState || false,
        applyGst
      );

      const totalAmount = calc.totalAmount;
      const amountPaid = Number(data.amountPaid || 0);
      const balanceDue = Number((totalAmount - amountPaid).toFixed(2));
      let status = data.status || (amountPaid >= totalAmount ? 'paid' : (amountPaid > 0 ? 'partial' : 'pending'));

      // Validate that clientId exists in clients table to prevent foreign key constraint violations
      let safeClientId = data.clientId || null;
      if (safeClientId) {
        try {
          const clientCheck = await client.query('SELECT id FROM clients WHERE id = $1', [safeClientId]);
          if (clientCheck.rows.length === 0) {
            if (data.clientName) {
              const nameCheck = await client.query('SELECT id FROM clients WHERE name = $1 AND business_id = $2 LIMIT 1', [data.clientName, businessId]);
              if (nameCheck.rows.length > 0) {
                safeClientId = nameCheck.rows[0].id;
              } else {
                safeClientId = null;
              }
            } else {
              safeClientId = null;
            }
          }
        } catch (_) {
          safeClientId = null;
        }
      }

      const res = await client.query(
        `INSERT INTO invoices
          (id, business_id, client_id, client_name, invoice_number, date_issued, due_date, currency,
           subtotal, discount_percent, discount_amount, tax_rate, tax_amount, tax_breakdown,
           total_amount, amount_paid, balance_due, status, payment_mode, notes, terms,
           quotation_id, quotation_number, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, NOW(), NOW())
         RETURNING *`,
        [
          id,
          businessId,
          safeClientId,
          data.clientName || null,
          finalInvoiceNumber,
          data.dateIssued || new Date().toISOString().split('T')[0],
          data.dueDate || null,
          data.currency || 'USD',
          calc.subtotal,
          Number(data.discountPercent) || 0,
          calc.discountAmount,
          Number(data.taxRate) || 18,
          calc.taxAmount,
          JSON.stringify(calc.taxBreakdown),
          totalAmount,
          amountPaid,
          balanceDue,
          status,
          data.paymentMode || null,
          data.notes || null,
          data.terms || null,
          data.quotationId || null,
          data.quotationNumber || null
        ]
      );

      const affectedProducts = [];

      // Insert line items
      for (let i = 0; i < calc.items.length; i++) {
        const itm = calc.items[i];
        const itmId = `${id}-itm-${i + 1}`;

        let validProductId = null;
        let productBaseUnit = 'pcs';
        if (itm.productId) {
          const prodCheck = await client.query('SELECT id, unit FROM products WHERE id = $1', [itm.productId]);
          if (prodCheck.rows.length > 0) {
            validProductId = itm.productId;
            productBaseUnit = prodCheck.rows[0].unit || 'pcs';
          }
        }
        if (!validProductId && itm.name) {
          const nameCheck = await client.query('SELECT id, unit FROM products WHERE LOWER(name) = LOWER($1) LIMIT 1', [itm.name.trim()]);
          if (nameCheck.rows.length > 0) {
            validProductId = nameCheck.rows[0].id;
            productBaseUnit = nameCheck.rows[0].unit || 'pcs';
          }
        }

        await client.query(
          `INSERT INTO invoice_items
            (id, invoice_id, product_id, name, description, hsn_sac, quantity, unit, price, tax_rate, discount_percent, total, sort_order)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
          [
            itmId,
            id,
            validProductId,
            itm.name,
            itm.description,
            itm.hsnSac,
            itm.quantity,
            itm.unit,
            itm.price,
            itm.taxRate,
            itm.discountPercent,
            itm.total,
            i
          ]
        );

        // Deduct inventory stock
        if (validProductId) {
          // Check if product manages rolls in product_rolls
          const rollCheck = await client.query(
            `SELECT COUNT(*) as roll_count FROM product_rolls WHERE product_id = $1`,
            [validProductId]
          );
          const hasRolls = Number(rollCheck.rows[0]?.roll_count || 0) > 0;

          let updatedProd = null;
          let curStock = 0;
          let deductedQty = 0;

          if (hasRolls) {
            const u = String(itm.unit || '').toLowerCase().trim();
            const isRollUnit = u === 'roll' || u === 'rolls' || u.includes('roll') || u.includes('coil');

            if (isRollUnit) {
              const rollRes = await productService.deductRoll(validProductId, businessId, itm.quantity, id, finalInvoiceNumber, client);
              updatedProd = rollRes.product;
              curStock = Number(updatedProd?.stock_quantity || 0);
              deductedQty = Number(rollRes.totalMetresDeducted || 0);

              try {
                await client.query(
                  `INSERT INTO stock_movements
                    (id, business_id, product_id, quantity_change, resulting_stock, type, reference_type, reference_id, notes, created_at)
                   VALUES ($1, $2, $3, $4, $5, 'SALE', 'INVOICE', $6, $7, NOW())`,
                  [
                    `sm-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
                    businessId,
                    validProductId,
                    -rollRes.totalMetresDeducted,
                    curStock,
                    id,
                    `Sold ${itm.quantity} full roll(s) [Roll(s) #${rollRes.affectedRolls.join(', #')}] via Invoice ${finalInvoiceNumber}`
                  ]
                );
              } catch (_) {}
            } else {
              // Metre or Feet cut sale
              const u = String(itm.unit || '').toLowerCase().trim();
              const isFeetUnit = u === 'feet' || u === 'foot' || u === 'ft' || u === 'rft';
              const metresToDeduct = isFeetUnit ? (Number(itm.quantity) / 3.28084) : Number(itm.quantity);

              const mtrRes = await productService.deductMetres(validProductId, businessId, metresToDeduct, id, finalInvoiceNumber, client);
              updatedProd = mtrRes.product;
              curStock = Number(updatedProd?.stock_quantity || 0);
              deductedQty = Number(mtrRes.metresRequested || metresToDeduct || 0);

              const rollNotes = mtrRes.deductions.map(d => `#${d.rollNumber} (-${d.deducted}m, bal: ${d.resulting}m)`).join(', ');
              try {
                await client.query(
                  `INSERT INTO stock_movements
                    (id, business_id, product_id, quantity_change, resulting_stock, type, reference_type, reference_id, notes, created_at)
                   VALUES ($1, $2, $3, $4, $5, 'SALE', 'INVOICE', $6, $7, NOW())`,
                  [
                    `sm-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
                    businessId,
                    validProductId,
                    -mtrRes.metresRequested,
                    curStock,
                    id,
                    `Sold ${itm.quantity} ${itm.unit || 'm'} (${metresToDeduct.toFixed(2)}m) from Roll ${rollNotes} via Invoice ${finalInvoiceNumber}`
                  ]
                );
              } catch (_) {}
            }
          } else {
            // Standard multi-unit conversion deduction
            const factor = this.getUnitConversionFactor(itm.unit, productBaseUnit);
            const effectiveDeduction = Number((itm.quantity * factor).toFixed(4));
            deductedQty = effectiveDeduction;

            const prodUpd = await client.query(
              `UPDATE products SET stock_quantity = stock_quantity - $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
              [effectiveDeduction, validProductId]
            );

            if (prodUpd.rows.length > 0) {
              updatedProd = prodUpd.rows[0];
              curStock = Number(updatedProd.stock_quantity);

              try {
                await client.query(
                  `INSERT INTO stock_movements
                    (id, business_id, product_id, quantity_change, resulting_stock, type, reference_type, reference_id, notes, created_at)
                   VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())`,
                  [
                    `sm-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
                    businessId,
                    validProductId,
                    -effectiveDeduction,
                    curStock,
                    'SALE',
                    'INVOICE',
                    id,
                    `Sold via Invoice ${finalInvoiceNumber}`
                  ]
                );
              } catch (_) {}
            }
          }

          if (updatedProd) {
            affectedProducts.push({
              id: updatedProd.id,
              name: updatedProd.name,
              sku: updatedProd.sku,
              unit: updatedProd.unit || 'units',
              location: updatedProd.location || '',
              curStock,
              prevStock: Number((curStock + deductedQty).toFixed(4)),
              minStockLevel: (updatedProd.min_stock_level !== null && updatedProd.min_stock_level !== undefined)
                ? Number(updatedProd.min_stock_level)
                : 5
            });
          }
        }
      }

      // If client attached, update their balance
      if (safeClientId) {
        await clientService.recalculateBalance(safeClientId);
      }

      // If payment was made on creation (full or partial), record in payments ledger table
      if (amountPaid > 0) {
        try {
          const pmtId = `REC-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
          await client.query(
            `INSERT INTO payments
              (id, business_id, payment_number, reference_type, reference_id, reference_number,
               invoice_id, client_or_vendor_id, client_or_vendor_name, amount, payment_date, payment_mode,
               transaction_ref, notes, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, NOW())`,
            [
              pmtId,
              businessId,
              `REC-${Date.now().toString().slice(-6)}`,
              'invoice',
              id,
              finalInvoiceNumber,
              id,
              safeClientId,
              data.clientName || 'Customer',
              amountPaid,
              data.dateIssued || new Date().toISOString().split('T')[0],
              data.paymentMode || 'Cash',
              data.transactionRef || data.partialRef || null,
              status === 'paid' ? 'Full payment on invoice creation' : 'Advance / partial payment on invoice creation'
            ]
          );
        } catch (e) {
          console.warn('[InvoiceService] Failed to record initial payment in ledger:', e.message);
        }
      }

      await auditService.logAction(businessId, 'user', 'CREATE', 'INVOICE', id, {
        invoiceNumber: finalInvoiceNumber,
        totalAmount
      });

      return {
        invoice: this.formatInvoice(res.rows[0], calc.items),
        affectedProducts,
        invoiceId: id,
        finalInvoiceNumber
      };
    };

    let txResult = null;
    if (existingClient) {
      txResult = await executeInTx(existingClient);
    } else {
      txResult = await db.withTransaction(executeInTx);
    }

    const createdInvoice = (txResult && txResult.invoice) ? txResult.invoice : txResult;
    const affected = (txResult && txResult.affectedProducts) ? txResult.affectedProducts : [];

    // Trigger automatic low-stock WhatsApp alert post-commit (Requirement 7)
    if (affected.length > 0) {
      this.triggerAutomatedStockAlerts(businessId, txResult.invoiceId, txResult.finalInvoiceNumber, affected).catch(err => {
        console.warn('[InvoiceService] Automatic stock alert dispatch note:', err.message);
      });
    }

    return createdInvoice;
  }

  /**
   * Post-commit Automated Low-Stock WhatsApp Alert Dispatcher (Requirement 7)
   * Dispatches strictly to shop's configured WhatsApp number from Settings.
   * Checks strictly below shop threshold, deduplicates retries via automatic_stock_alerts_log.
   */
  async triggerAutomatedStockAlerts(businessId, invoiceId, invoiceNumber, affectedProducts = []) {
    if (!affectedProducts || affectedProducts.length === 0) return;

    try {
      const businessService = require('../business/BusinessService');
      const waService = require('../communication/WhatsAppService');

      const biz = await businessService.getBusiness(businessId);
      if (!biz) return;

      const shopPhone = (biz.ownerWhatsapp || biz.phone || '').trim();
      if (!shopPhone) return;

      const bank = biz.bankDetails || {};
      const defaultThreshold = Number(bank.minStockThreshold !== undefined ? bank.minStockThreshold : 5);

      for (const prod of affectedProducts) {
        const curStock = Number(prod.curStock);
        const prodThreshold = (prod.minStockLevel !== undefined && prod.minStockLevel !== null)
          ? Number(prod.minStockLevel)
          : defaultThreshold;

        // Dispatch only when real DB stock actually dropped to/below this product's threshold
        if (curStock > prodThreshold || (prod.prevStock !== undefined && curStock >= Number(prod.prevStock))) {
          continue;
        }

        // Idempotency check: prevent duplicate alert events when same invoice operation is retried
        const existingCheck = await db.query(
          `SELECT id FROM automatic_stock_alerts_log WHERE invoice_id = $1 AND product_id = $2`,
          [invoiceId, prod.id]
        );
        if (existingCheck.rows.length > 0) {
          continue;
        }

        let validInvoiceId = null;
        if (invoiceId) {
          const invCheck = await db.query('SELECT 1 FROM invoices WHERE id = $1', [invoiceId]);
          if (invCheck.rows.length > 0) validInvoiceId = invoiceId;
        }

        const alertLogId = `asa-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
        try {
          await db.query(
            `INSERT INTO automatic_stock_alerts_log 
              (id, business_id, invoice_id, product_id, phone, stock_quantity, threshold, status, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending', NOW())`,
            [alertLogId, businessId, validInvoiceId, prod.id, shopPhone, curStock, prodThreshold]
          );
        } catch (err) {
          console.error('[InvoiceService] automatic_stock_alerts_log INSERT error:', err.message);
          continue;
        }

        const alertRes = await waService.sendStockAlert({
          product: {
            id: prod.id,
            name: prod.name,
            sku: prod.sku,
            stockQuantity: curStock,
            minStockLevel: prodThreshold,
            unit: prod.unit,
            location: prod.location || 'Main Shop'
          },
          businessName: biz.name || 'StashBook Business',
          location: prod.location || 'Main Shop',
          ownerPhone: shopPhone
        });

        await db.query(
          `UPDATE automatic_stock_alerts_log 
           SET status = $1, provider_response = $2 
           WHERE id = $3`,
          [alertRes.success ? 'delivered' : (alertRes.notConfigured ? 'not_configured' : 'failed'), JSON.stringify(alertRes), alertLogId]
        );
      }
    } catch (e) {
      console.warn('[InvoiceService] Automatic low-stock alert warning:', e.message);
    }
  }

  /**
   * Update invoice
   */
  async updateInvoice(id, data) {
    const current = await this.getInvoiceById(id);
    if (!current) throw new Error(`Invoice not found: ${id}`);

    return await db.withTransaction(async (client) => {
      const applyGst = data.applyGst !== undefined ? data.applyGst !== false : (current.taxAmount > 0);
      const calc = this.calculateTotals(
        data.items || current.items,
        data.discountPercent !== undefined ? Number(data.discountPercent) : current.discountPercent,
        data.taxRate !== undefined ? Number(data.taxRate) : current.taxRate,
        data.isInterState || false,
        applyGst
      );

      const totalAmount = calc.totalAmount;
      const amountPaid = data.amountPaid !== undefined ? Number(data.amountPaid) : current.amountPaid;
      const balanceDue = Number((totalAmount - amountPaid).toFixed(2));
      let status = data.status || (amountPaid >= totalAmount ? 'paid' : (amountPaid > 0 ? 'partial' : 'pending'));

      const res = await client.query(
        `UPDATE invoices SET
          client_id = $2, client_name = $3, invoice_number = $4, date_issued = $5, due_date = $6,
          currency = $7, subtotal = $8, discount_percent = $9, discount_amount = $10,
          tax_rate = $11, tax_amount = $12, tax_breakdown = $13, total_amount = $14,
          amount_paid = $15, balance_due = $16, status = $17, payment_mode = $18,
          notes = $19, terms = $20, updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [
          id,
          data.clientId !== undefined ? data.clientId : current.clientId,
          data.clientName !== undefined ? data.clientName : current.clientName,
          data.invoiceNumber || current.invoiceNumber,
          data.dateIssued || current.dateIssued,
          data.dueDate !== undefined ? data.dueDate : current.dueDate,
          data.currency || current.currency,
          calc.subtotal,
          data.discountPercent !== undefined ? Number(data.discountPercent) : current.discountPercent,
          calc.discountAmount,
          data.taxRate !== undefined ? Number(data.taxRate) : current.taxRate,
          calc.taxAmount,
          JSON.stringify(calc.taxBreakdown),
          totalAmount,
          amountPaid,
          balanceDue,
          status,
          data.paymentMode !== undefined ? data.paymentMode : current.paymentMode,
          data.notes !== undefined ? data.notes : current.notes,
          data.terms !== undefined ? data.terms : current.terms
        ]
      );

      // Replace items
      await client.query('DELETE FROM invoice_items WHERE invoice_id = $1', [id]);
      for (let i = 0; i < calc.items.length; i++) {
        const itm = calc.items[i];
        const itmId = `${id}-itm-${i + 1}`;

        let validProductId = null;
        if (itm.productId) {
          const prodCheck = await client.query('SELECT id FROM products WHERE id = $1', [itm.productId]);
          if (prodCheck.rows.length > 0) validProductId = itm.productId;
        }

        await client.query(
          `INSERT INTO invoice_items
            (id, invoice_id, product_id, name, description, hsn_sac, quantity, unit, price, tax_rate, discount_percent, total, sort_order)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
          [
            itmId,
            id,
            validProductId,
            itm.name,
            itm.description,
            itm.hsnSac,
            itm.quantity,
            itm.unit,
            itm.price,
            itm.taxRate,
            itm.discountPercent,
            itm.total,
            i
          ]
        );
      }

      if (data.clientId || current.clientId) {
        await clientService.recalculateBalance(data.clientId || current.clientId);
      }

      await auditService.logAction(current.businessId || 'default-biz', 'user', 'UPDATE', 'INVOICE', id, { id });
      return this.formatInvoice(res.rows[0], calc.items);
    });
  }

  /**
   * Record payment on an invoice inside an atomic transaction with row locking
   */
  async recordInvoicePayment(invoiceId, pmtData) {
    return await db.withTransaction(async (client) => {
      // 1. Row-level lock on the target invoice to serialize payment updates and eliminate race conditions
      const invRes = await client.query('SELECT * FROM invoices WHERE id = $1 FOR UPDATE', [invoiceId]);
      if (invRes.rows.length === 0) throw new Error(`Invoice not found: ${invoiceId}`);
      const invoice = this.formatInvoice(invRes.rows[0]);

      // 2. Guard: already fully paid
      if (invoice.balanceDue <= 0.005 || invoice.status === 'paid') {
        throw new Error('This invoice has already been fully paid.');
      }

      // 3. Amount validation
      const pmtAmount = Number(pmtData.amount) || 0;
      if (pmtAmount <= 0) {
        throw new Error('Payment amount must be greater than 0.');
      }
      if (pmtAmount > (invoice.balanceDue + 0.01)) {
        throw new Error(`Payment amount (${pmtAmount}) cannot exceed remaining balance due of ${invoice.balanceDue}.`);
      }

      // 4. Duplicate payment prevention: check transaction_ref within same invoice
      if (pmtData.transactionRef) {
        const dupRef = await client.query(
          'SELECT id FROM payments WHERE invoice_id = $1 AND transaction_ref = $2 LIMIT 1',
          [invoiceId, pmtData.transactionRef]
        );
        if (dupRef.rows.length > 0) {
          throw new Error(`A payment with transaction reference '${pmtData.transactionRef}' has already been recorded for this invoice.`);
        }
      }

      // 5. Duplicate payment prevention: check payment_number uniqueness
      if (pmtData.paymentNumber) {
        const dupNum = await client.query(
          'SELECT id FROM payments WHERE payment_number = $1 LIMIT 1',
          [pmtData.paymentNumber]
        );
        if (dupNum.rows.length > 0) {
          throw new Error(`A payment with receipt number '${pmtData.paymentNumber}' has already been recorded.`);
        }
      }

      // 6. Compute new balance and status
      const newAmountPaid = Number((invoice.amountPaid + pmtAmount).toFixed(2));
      const newBalanceDue = Math.max(0, Number((invoice.totalAmount - newAmountPaid).toFixed(2)));
      const newStatus = newBalanceDue <= 0.005 ? 'paid' : (newAmountPaid > 0 ? 'partially_paid' : 'pending');

      // 7. Update invoice in PostgreSQL
      await client.query(
        `UPDATE invoices SET
          amount_paid = $1, balance_due = $2, status = $3, payment_mode = $4, updated_at = NOW()
         WHERE id = $5`,
        [newAmountPaid, newBalanceDue, newStatus, pmtData.paymentMode || 'Online', invoiceId]
      );

      // 8. Record real entry in payments ledger table
      const pmtId = pmtData.id || `REC-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
      await client.query(
        `INSERT INTO payments
          (id, business_id, payment_number, reference_type, reference_id, reference_number,
           invoice_id, client_or_vendor_id, client_or_vendor_name, amount, payment_date, payment_mode,
           transaction_ref, notes, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, NOW())`,
        [
          pmtId,
          invoice.businessId || 'default-biz',
          pmtData.paymentNumber || `REC-${Date.now()}`,
          'invoice',
          invoiceId,
          invoice.invoiceNumber,
          invoiceId,
          invoice.clientId,
          invoice.clientName,
          pmtAmount,
          pmtData.paymentDate || new Date().toISOString().split('T')[0],
          pmtData.paymentMode || 'Online',
          pmtData.transactionRef || null,
          pmtData.notes || null
        ]
      );

      // 9. Recalculate client outstanding balance
      if (invoice.clientId) {
        await clientService.recalculateBalance(invoice.clientId);
      }

      // 10. Audit logging
      await auditService.logAction(invoice.businessId || 'default-biz', 'user', 'PAYMENT', 'INVOICE', invoiceId, {
        paymentAmount: pmtAmount,
        newStatus,
        newBalanceDue
      });

      return {
        invoiceId,
        amountPaid: newAmountPaid,
        balanceDue: newBalanceDue,
        status: newStatus,
        paymentId: pmtId
      };
    });
  }

  /**
   * Delete invoice
   */
  async deleteInvoice(id) {
    const current = await this.getInvoiceById(id);
    if (!current) return false;

    // Restore stock and record RETURN movement for goods items
    if (current.items && current.items.length > 0) {
      for (const itm of current.items) {
        if (itm.productId) {
          try {
            const factor = this.getUnitConversionFactor(itm.unit, null);
            const returnQty = Number((itm.quantity * factor).toFixed(4));
            const upRes = await db.query(
              `UPDATE products SET stock_quantity = stock_quantity + $1, updated_at = NOW() WHERE id = $2 RETURNING stock_quantity`,
              [returnQty, itm.productId]
            );
            if (upRes.rows.length > 0) {
              const resultingStock = Number(upRes.rows[0].stock_quantity);
              await db.query(
                `INSERT INTO stock_movements
                  (id, business_id, product_id, quantity_change, resulting_stock, type, reference_type, reference_id, notes, created_at)
                 VALUES ($1, $2, $3, $4, $5, 'RETURN', 'INVOICE_DELETE', $6, $7, NOW())`,
                [
                  `sm-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
                  current.businessId || 'default-biz',
                  itm.productId,
                  returnQty,
                  resultingStock,
                  id,
                  `Restocked from deleted Invoice ${current.invoiceNumber}`
                ]
              );
            }
          } catch (_) {}
        }
      }
    }

    await db.query('DELETE FROM invoices WHERE id = $1', [id]);
    if (current.clientId) {
      await clientService.recalculateBalance(current.clientId);
    }
    await auditService.logAction(current.businessId || 'default-biz', 'user', 'DELETE', 'INVOICE', id, {
      invoiceNumber: current.invoiceNumber
    });
    return true;
  }

  _formatDate(d) {
    if (!d) return null;
    if (typeof d === 'string') return d.split('T')[0];
    if (d instanceof Date) {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    }
    return String(d).split('T')[0];
  }

  formatInvoice(row, items = []) {
    if (!row) return null;
    const rawStatus = row.status || 'pending';
    const normalizedStatus = rawStatus === 'partial' ? 'partially_paid' : rawStatus;
    return {
      id: row.id,
      businessId: row.business_id,
      clientId: row.client_id,
      clientName: row.client_name || '',
      invoiceNumber: row.invoice_number,
      dateIssued: this._formatDate(row.date_issued),
      dueDate: this._formatDate(row.due_date),
      currency: row.currency || 'USD',
      subtotal: Number(row.subtotal) || 0,
      discountPercent: Number(row.discount_percent) || 0,
      discountAmount: Number(row.discount_amount) || 0,
      taxRate: Number(row.tax_rate) || 18,
      taxAmount: Number(row.tax_amount) || 0,
      taxBreakdown: typeof row.tax_breakdown === 'string' ? JSON.parse(row.tax_breakdown) : (row.tax_breakdown || {}),
      totalAmount: Number(row.total_amount) || 0,
      amountPaid: Number(row.amount_paid) || 0,
      balanceDue: Number(row.balance_due) || 0,
      status: normalizedStatus,
      paymentMode: row.payment_mode || '',
      notes: row.notes || '',
      terms: row.terms || '',
      quotationId: row.quotation_id || null,
      quotationNumber: row.quotation_number || null,
      items: items,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }
}

module.exports = new InvoiceService();
