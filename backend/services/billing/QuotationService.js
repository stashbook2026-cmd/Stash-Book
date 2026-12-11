/**
 * StashBook Quotation Service
 * Manages Commercial Estimates, 7-Status Lifecycle, and Atomic Conversion to Invoice.
 */

const db = require('../../db');
const auditService = require('../audit/AuditService');
const invoiceService = require('./InvoiceService');

class QuotationService {
  /**
   * Get all quotations with line items
   */
  async getAllQuotations(businessId = 'default-biz') {
    const quoteRes = await db.query(
      `SELECT * FROM quotations WHERE business_id = $1 ORDER BY date_issued DESC, created_at DESC`,
      [businessId]
    );

    if (quoteRes.rows.length === 0) return [];

    const quoteIds = quoteRes.rows.map(r => r.id);
    const itemsRes = await db.query(
      `SELECT * FROM quotation_items WHERE quotation_id = ANY($1) ORDER BY sort_order ASC`,
      [quoteIds]
    );

    const itemsByQuote = {};
    itemsRes.rows.forEach(item => {
      if (!itemsByQuote[item.quotation_id]) itemsByQuote[item.quotation_id] = [];
      itemsByQuote[item.quotation_id].push({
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

    return quoteRes.rows.map(row => this.formatQuotation(row, itemsByQuote[row.id] || []));
  }

  /**
   * Get quotation by ID
   */
  async getQuotationById(id) {
    const quoteRes = await db.query('SELECT * FROM quotations WHERE id = $1', [id]);
    if (quoteRes.rows.length === 0) return null;

    const itemsRes = await db.query(
      'SELECT * FROM quotation_items WHERE quotation_id = $1 ORDER BY sort_order ASC',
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

    return this.formatQuotation(quoteRes.rows[0], items);
  }

  /**
   * Find quotation by number or ID
   */
  async findQuotation(numOrId) {
    if (!numOrId) return null;
    const clean = String(numOrId).trim();
    const cleanNormalized = clean.toLowerCase().replace(/[^a-z0-9]/g, '');

    const quoteRes = await db.query(
      `SELECT * FROM quotations 
       WHERE id = $1 
          OR LOWER(estimate_number) = LOWER($1)
          OR LOWER(REGEXP_REPLACE(estimate_number, '[^a-zA-Z0-9]', '', 'g')) = $2
       LIMIT 1`,
      [clean, cleanNormalized]
    );

    if (quoteRes.rows.length === 0) return null;
    const row = quoteRes.rows[0];

    const itemsRes = await db.query(
      'SELECT * FROM quotation_items WHERE quotation_id = $1 ORDER BY sort_order ASC',
      [row.id]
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

    return this.formatQuotation(row, items);
  }

  /**
   * Generate next sequential estimate number for a business
   */
  async getNextEstimateNumber(businessId = 'default-biz', client = db) {
    const currentYear = new Date().getFullYear();
    const prefix = `EST-${currentYear}-`;

    const res = await client.query(
      `SELECT estimate_number FROM quotations WHERE business_id = $1 AND estimate_number LIKE $2`,
      [businessId, `${prefix}%`]
    );

    let maxNum = 0;
    for (const row of res.rows) {
      const numPart = (row.estimate_number || '').replace(prefix, '');
      const parsed = parseInt(numPart, 10);
      if (!isNaN(parsed) && parsed > maxNum) {
        maxNum = parsed;
      }
    }

    let nextNum = maxNum + 1;
    let candidate = `${prefix}${String(nextNum).padStart(4, '0')}`;

    while (true) {
      const check = await client.query(
        `SELECT 1 FROM quotations WHERE business_id = $1 AND estimate_number = $2`,
        [businessId, candidate]
      );
      if (check.rows.length === 0) break;
      nextNum++;
      candidate = `${prefix}${String(nextNum).padStart(4, '0')}`;
    }

    return candidate;
  }

  /**
   * Create quotation
   */
  async createQuotation(data, businessId = 'default-biz') {
    if (!data.clientName && !data.clientId) {
      throw new Error('Client information (clientName or clientId) is required to issue a commercial quotation.');
    }
    if (!data.items || !Array.isArray(data.items) || data.items.length === 0) {
      throw new Error('At least one itemized line is required to issue a quotation.');
    }

    return await db.withTransaction(async (client) => {
      // Ensure business exists to satisfy foreign key constraint
      await client.query(`
        INSERT INTO businesses (id, name, approval_status, created_at, updated_at)
        VALUES ($1, 'My Business', 'approved', NOW(), NOW())
        ON CONFLICT (id) DO NOTHING
      `, [businessId]).catch(() => {});

      const id = data.id || `EST-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
      let estimateNumber = data.estimateNumber || data.quotationNumber;
      if (!estimateNumber) {
        estimateNumber = await this.getNextEstimateNumber(businessId, client);
      } else {
        const check = await client.query(
          `SELECT 1 FROM quotations WHERE business_id = $1 AND estimate_number = $2`,
          [businessId, estimateNumber]
        );
        if (check.rows.length > 0) {
          estimateNumber = await this.getNextEstimateNumber(businessId, client);
        }
      }

      const applyGst = data.applyGst !== false;
      const calc = invoiceService.calculateTotals(
        data.items || [],
        Number(data.discountPercent) || 0,
        Number(data.taxRate) || 18,
        data.isInterState || false,
        applyGst
      );

      // Validate that clientId exists in clients table to prevent foreign key constraint violations
      let safeClientId = data.clientId || null;
      if (safeClientId) {
        try {
          const clientCheck = await client.query('SELECT id FROM clients WHERE id = $1', [safeClientId]);
          if (clientCheck.rows.length === 0) {
            if (data.clientName) {
              const nameCheck = await client.query('SELECT id FROM clients WHERE name = $1 AND business_id = $2 LIMIT 1', [data.clientName, businessId]);
              safeClientId = nameCheck.rows.length > 0 ? nameCheck.rows[0].id : null;
            } else {
              safeClientId = null;
            }
          }
        } catch (_) {
          safeClientId = null;
        }
      }

      const res = await client.query(
        `INSERT INTO quotations
          (id, business_id, client_id, client_name, estimate_number, date_issued, valid_until,
           currency, subtotal, discount_percent, discount_amount, tax_rate, tax_amount,
           tax_breakdown, total_amount, status, notes, terms, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, NOW(), NOW())
         RETURNING *`,
        [
          id,
          businessId,
          safeClientId,
          data.clientName || null,
          estimateNumber,
          data.dateIssued || new Date().toISOString().split('T')[0],
          data.validUntil || null,
          data.currency || 'USD',
          calc.subtotal,
          Number(data.discountPercent) || 0,
          calc.discountAmount,
          Number(data.taxRate) || 18,
          calc.taxAmount,
          JSON.stringify(calc.taxBreakdown),
          calc.totalAmount,
          data.status || 'draft',
          data.notes || null,
          data.terms || null
        ]
      );

      for (let i = 0; i < calc.items.length; i++) {
        const itm = calc.items[i];
        const itmId = `${id}-itm-${i + 1}`;

        let validProductId = null;
        if (itm.productId) {
          const prodCheck = await client.query('SELECT id FROM products WHERE id = $1', [itm.productId]);
          if (prodCheck.rows.length > 0) validProductId = itm.productId;
        }

        await client.query(
          `INSERT INTO quotation_items
            (id, quotation_id, product_id, name, description, hsn_sac, quantity, unit, price, tax_rate, discount_percent, total, sort_order)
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

      await auditService.logAction(businessId, 'user', 'CREATE', 'QUOTATION', id, {
        estimateNumber: data.estimateNumber,
        totalAmount: calc.totalAmount
      });

      return this.formatQuotation(res.rows[0], calc.items);
    });
  }

  /**
   * Update quotation
   */
  async updateQuotation(id, data) {
    const current = await this.getQuotationById(id);
    if (!current) throw new Error(`Quotation not found: ${id}`);

    return await db.withTransaction(async (client) => {
      const applyGst = data.applyGst !== undefined ? data.applyGst !== false : (current.taxAmount > 0);
      const calc = invoiceService.calculateTotals(
        data.items || current.items,
        data.discountPercent !== undefined ? Number(data.discountPercent) : current.discountPercent,
        data.taxRate !== undefined ? Number(data.taxRate) : current.taxRate,
        data.isInterState || false,
        applyGst
      );

      // Validate that clientId exists in clients table to prevent foreign key constraint violations
      let safeClientId = data.clientId !== undefined ? data.clientId : current.clientId;
      if (safeClientId) {
        try {
          const clientCheck = await client.query('SELECT id FROM clients WHERE id = $1', [safeClientId]);
          if (clientCheck.rows.length === 0) {
            const checkName = data.clientName !== undefined ? data.clientName : current.clientName;
            if (checkName) {
              const nameCheck = await client.query('SELECT id FROM clients WHERE name = $1 AND business_id = $2 LIMIT 1', [checkName, current.businessId || 'default-biz']);
              safeClientId = nameCheck.rows.length > 0 ? nameCheck.rows[0].id : null;
            } else {
              safeClientId = null;
            }
          }
        } catch (_) {
          safeClientId = null;
        }
      }

      const res = await client.query(
        `UPDATE quotations SET
          client_id = $2, client_name = $3, estimate_number = $4, date_issued = $5, valid_until = $6,
          currency = $7, subtotal = $8, discount_percent = $9, discount_amount = $10,
          tax_rate = $11, tax_amount = $12, tax_breakdown = $13, total_amount = $14,
          status = $15, notes = $16, terms = $17, updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [
          id,
          safeClientId,
          data.clientName !== undefined ? data.clientName : current.clientName,
          data.estimateNumber || data.quotationNumber || current.estimateNumber,
          data.dateIssued || current.dateIssued,
          data.validUntil !== undefined ? data.validUntil : current.validUntil,
          data.currency || current.currency,
          calc.subtotal,
          data.discountPercent !== undefined ? Number(data.discountPercent) : current.discountPercent,
          calc.discountAmount,
          data.taxRate !== undefined ? Number(data.taxRate) : current.taxRate,
          calc.taxAmount,
          JSON.stringify(calc.taxBreakdown),
          calc.totalAmount,
          data.status || current.status,
          data.notes !== undefined ? data.notes : current.notes,
          data.terms !== undefined ? data.terms : current.terms
        ]
      );

      await client.query('DELETE FROM quotation_items WHERE quotation_id = $1', [id]);
      for (let i = 0; i < calc.items.length; i++) {
        const itm = calc.items[i];
        const itmId = `${id}-itm-${i + 1}`;
        let validProductId = null;
        if (itm.productId) {
          const prodCheck = await client.query('SELECT id FROM products WHERE id = $1', [itm.productId]);
          if (prodCheck.rows.length > 0) validProductId = itm.productId;
        }

        await client.query(
          `INSERT INTO quotation_items
            (id, quotation_id, product_id, name, description, hsn_sac, quantity, unit, price, tax_rate, discount_percent, total, sort_order)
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

      await auditService.logAction(current.businessId || 'default-biz', 'user', 'UPDATE', 'QUOTATION', id, { id });
      return this.formatQuotation(res.rows[0], calc.items);
    });
  }

  /**
   * Update status (e.g. sent, viewed, accepted, rejected)
   */
  async updateStatus(id, status) {
    const res = await db.query(
      `UPDATE quotations SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
      [status, id]
    );
    if (res.rows.length === 0) return null;
    await auditService.logAction(res.rows[0].business_id, 'user', 'STATUS_CHANGE', 'QUOTATION', id, { status });
    return this.getQuotationById(id);
  }

  /**
   * Convert Quotation to Invoice atomically inside a single ACID transaction
   */
  async convertToInvoice(quotationId, businessId = 'default-biz', options = {}) {
    return await db.withTransaction(async (client) => {
      // 1. Row-level lock on quotation to serialize concurrent conversion attempts
      let qRes = await client.query(
        'SELECT * FROM quotations WHERE id = $1 FOR UPDATE',
        [quotationId]
      );
      if (qRes.rows.length === 0) {
        // Fallback: check by estimate_number
        qRes = await client.query(
          'SELECT * FROM quotations WHERE estimate_number = $1 FOR UPDATE',
          [quotationId]
        );
      }

      // If still not found and frontend provided quotation snapshot, insert it on the fly
      if (qRes.rows.length === 0 && options && options.quotation) {
        const qData = options.quotation;
        const qId = qData.id || quotationId;
        const estNum = qData.estimateNumber || qData.quotationNumber || quotationId;
        const applyGst = qData.applyGst !== false;
        const calc = invoiceService.calculateTotals(
          qData.items || [],
          Number(qData.discountPercent) || 0,
          Number(qData.taxRate) || 18,
          qData.isInterState || false,
          applyGst
        );

        await client.query(
          `INSERT INTO quotations
            (id, business_id, client_id, client_name, estimate_number, date_issued, valid_until,
             currency, subtotal, discount_percent, discount_amount, tax_rate, tax_amount,
             tax_breakdown, total_amount, status, notes, terms, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, 'accepted', $16, $17, NOW(), NOW())
           ON CONFLICT (id) DO UPDATE SET status = 'accepted', updated_at = NOW()`,
          [
            qId,
            businessId,
            qData.clientId || null,
            qData.clientName || 'Customer',
            estNum,
            qData.dateIssued || new Date().toISOString().split('T')[0],
            qData.validUntil || null,
            qData.currency || 'USD',
            calc.subtotal,
            Number(qData.discountPercent) || 0,
            calc.discountAmount,
            Number(qData.taxRate) || 18,
            calc.taxAmount,
            JSON.stringify(calc.taxBreakdown),
            calc.totalAmount,
            qData.notes || null,
            qData.terms || null
          ]
        );

        if (Array.isArray(qData.items) && qData.items.length > 0) {
          for (let i = 0; i < calc.items.length; i++) {
            const itm = calc.items[i];
            const itmId = `${qId}-itm-${i + 1}`;
            let validProductId = null;
            if (itm.productId) {
              const prodCheck = await client.query('SELECT id FROM products WHERE id = $1', [itm.productId]);
              if (prodCheck.rows.length > 0) validProductId = itm.productId;
            }
            await client.query(
              `INSERT INTO quotation_items
                (id, quotation_id, product_id, name, description, hsn_sac, quantity, unit, price, tax_rate, discount_percent, total, sort_order)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
               ON CONFLICT (id) DO NOTHING`,
              [
                itmId,
                qId,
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
        }

        qRes = await client.query('SELECT * FROM quotations WHERE id = $1 FOR UPDATE', [qId]);
      }

      if (qRes.rows.length === 0) {
        return { success: false, error: `Quotation not found: ${quotationId}` };
      }
      const quoteRow = qRes.rows[0];

      // 2. Prevent duplicate conversion: check if already converted
      if (quoteRow.status === 'converted' || quoteRow.converted_invoice_id) {
        let existingInvoice = null;
        if (quoteRow.converted_invoice_id) {
          const invRes = await client.query('SELECT * FROM invoices WHERE id = $1', [quoteRow.converted_invoice_id]);
          if (invRes.rows.length > 0) {
            const itemsRes = await client.query(
              'SELECT * FROM invoice_items WHERE invoice_id = $1 ORDER BY sort_order ASC',
              [quoteRow.converted_invoice_id]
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
            existingInvoice = invoiceService.formatInvoice(invRes.rows[0], items);
          }
        }

        return {
          success: true,
          alreadyConverted: true,
          quotationId: quoteRow.id,
          invoiceId: quoteRow.converted_invoice_id,
          invoiceNumber: quoteRow.converted_invoice_number,
          invoice: existingInvoice,
          message: `This quotation has already been converted to Invoice ${quoteRow.converted_invoice_number || ''}.`
        };
      }

      // 3. Status validation: Auto-accept quotation on conversion if not yet accepted
      if (quoteRow.status !== 'accepted') {
        await client.query(
          'UPDATE quotations SET status = $1, updated_at = NOW() WHERE id = $2',
          ['accepted', quoteRow.id]
        );
        quoteRow.status = 'accepted';
      }

      // 4. Fetch quotation line items
      const itemsRes = await client.query(
        'SELECT * FROM quotation_items WHERE quotation_id = $1 ORDER BY sort_order ASC',
        [quoteRow.id]
      );
      const quoteItems = itemsRes.rows.map(item => ({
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

      // 5. Create invoice within the same transaction client with payment & stock deduction
      const targetBusinessId = quoteRow.business_id || businessId;
      const today = new Date().toISOString().split('T')[0];
      const dueDate = quoteRow.valid_until
        ? (quoteRow.valid_until instanceof Date ? quoteRow.valid_until.toISOString().split('T')[0] : String(quoteRow.valid_until).split('T')[0])
        : new Date(Date.now() + 14 * 86400000).toISOString().split('T')[0];

      const totalAmt = Number(quoteRow.total_amount);
      const isPaid = options.isPaid !== false;
      const paidAmt = isPaid ? Number(options.amountPaid !== undefined ? options.amountPaid : totalAmt) : 0;
      const balanceDue = Math.max(0, Number((totalAmt - paidAmt).toFixed(2)));
      const invoiceStatus = paidAmt >= totalAmt ? 'paid' : (paidAmt > 0 ? 'partial' : 'pending');
      const paymentMode = options.paymentMode || 'Cash';

      const newInvoice = await invoiceService.createInvoice({
        clientId: quoteRow.client_id,
        clientName: quoteRow.client_name,
        dateIssued: today,
        dueDate: dueDate,
        currency: quoteRow.currency || 'USD',
        subtotal: Number(quoteRow.subtotal),
        discountPercent: Number(quoteRow.discount_percent),
        discountAmount: Number(quoteRow.discount_amount),
        taxRate: Number(quoteRow.tax_rate),
        taxAmount: Number(quoteRow.tax_amount),
        taxBreakdown: typeof quoteRow.tax_breakdown === 'string' ? JSON.parse(quoteRow.tax_breakdown) : (quoteRow.tax_breakdown || {}),
        totalAmount: totalAmt,
        amountPaid: paidAmt,
        balanceDue: balanceDue,
        status: invoiceStatus,
        paymentMode: paymentMode,
        notes: quoteRow.notes,
        terms: quoteRow.terms,
        quotationId: quoteRow.id,
        quotationNumber: quoteRow.estimate_number,
        items: quoteItems
      }, targetBusinessId, client);

      // 6. Mark quotation as converted
      await client.query(
        `UPDATE quotations SET
          status = 'converted',
          converted_invoice_id = $1,
          converted_invoice_number = $2,
          converted_at = NOW(),
          updated_at = NOW()
         WHERE id = $3`,
        [newInvoice.id, newInvoice.invoiceNumber, quoteRow.id]
      );

      // 7. Retrieve created payment receipt if payment was recorded
      let paymentReceipt = null;
      if (paidAmt > 0) {
        try {
          const pRes = await client.query(
            'SELECT * FROM payments WHERE invoice_id = $1 ORDER BY created_at DESC LIMIT 1',
            [newInvoice.id]
          );
          if (pRes.rows.length > 0) {
            const pr = pRes.rows[0];
            paymentReceipt = {
              id: pr.id,
              paymentNumber: pr.payment_number,
              referenceType: pr.reference_type || 'invoice',
              referenceId: pr.reference_id || newInvoice.id,
              referenceNumber: pr.reference_number || newInvoice.invoiceNumber,
              invoiceId: pr.invoice_id || newInvoice.id,
              invoiceNumber: pr.reference_number || newInvoice.invoiceNumber,
              clientOrVendorId: pr.client_or_vendor_id,
              clientOrVendorName: pr.client_or_vendor_name,
              clientName: pr.client_or_vendor_name,
              amount: Number(pr.amount),
              paymentDate: pr.payment_date,
              paymentMode: pr.payment_mode,
              transactionRef: pr.transaction_ref,
              notes: pr.notes
            };
          }
        } catch (_) {}
      }

      // 8. Audit log
      await auditService.logAction(targetBusinessId, 'user', 'CONVERT_TO_INVOICE', 'QUOTATION', quotationId, {
        invoiceId: newInvoice.id,
        invoiceNumber: newInvoice.invoiceNumber,
        paid: isPaid,
        receiptId: paymentReceipt?.id
      });

      return {
        success: true,
        alreadyConverted: false,
        quotationId,
        invoiceId: newInvoice.id,
        invoiceNumber: newInvoice.invoiceNumber,
        invoice: newInvoice,
        paymentReceipt: paymentReceipt,
        message: `Quotation converted to Invoice ${newInvoice.invoiceNumber} successfully.`
      };
    });
  }

  /**
   * Delete quotation
   */
  async deleteQuotation(id) {
    const current = await this.getQuotationById(id);
    if (!current) return false;

    await db.query('DELETE FROM quotations WHERE id = $1', [id]);
    await auditService.logAction(current.businessId || 'default-biz', 'user', 'DELETE', 'QUOTATION', id, {
      estimateNumber: current.estimateNumber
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

  formatQuotation(row, items = []) {
    if (!row) return null;
    return {
      id: row.id,
      businessId: row.business_id,
      clientId: row.client_id,
      clientName: row.client_name || '',
      estimateNumber: row.estimate_number,
      quotationNumber: row.estimate_number,
      dateIssued: this._formatDate(row.date_issued),
      validUntil: this._formatDate(row.valid_until),
      currency: row.currency || 'USD',
      subtotal: Number(row.subtotal) || 0,
      discountPercent: Number(row.discount_percent) || 0,
      discountAmount: Number(row.discount_amount) || 0,
      taxRate: Number(row.tax_rate) || 18,
      taxAmount: Number(row.tax_amount) || 0,
      taxBreakdown: typeof row.tax_breakdown === 'string' ? JSON.parse(row.tax_breakdown) : (row.tax_breakdown || {}),
      totalAmount: Number(row.total_amount) || 0,
      status: row.status || 'draft',
      convertedInvoiceId: row.converted_invoice_id || null,
      convertedInvoiceNumber: row.converted_invoice_number || null,
      convertedAt: row.converted_at,
      notes: row.notes || '',
      terms: row.terms || '',
      items: items,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }
}

module.exports = new QuotationService();
