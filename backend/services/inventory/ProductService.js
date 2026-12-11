/**
 * StashBook Product & Inventory Service
 * Manages item catalog, prices, categories, units, and stock movement ledger.
 */

const db = require('../../db');
const auditService = require('../audit/AuditService');

class ProductService {
  /**
   * Get all products / items with optional search, filters, location, and pagination (optimized for 2,000+ items)
   */
  async getAllProducts(businessId = 'default-biz', options = {}) {
    const { search, location, status, sort = 'name_asc', page, limit } = options;
    const params = [businessId];
    let query = `SELECT p.*,
      COALESCE(pr_agg.full_rolls, 0) as full_rolls,
      COALESCE(pr_agg.total_rolls, 0) as total_rolls
      FROM products p
      LEFT JOIN (
        SELECT 
          product_id,
          COUNT(*) as total_rolls,
          COUNT(*) FILTER (WHERE is_empty = false AND status = 'full' AND remaining_length >= initial_length) as full_rolls
        FROM product_rolls
        WHERE business_id = $1
        GROUP BY product_id
      ) pr_agg ON pr_agg.product_id = p.id
      WHERE p.business_id = $1`;

    if (search && search.trim()) {
      params.push(`%${search.trim().toLowerCase()}%`);
      query += ` AND (LOWER(p.name) LIKE $${params.length} OR LOWER(COALESCE(p.sku, '')) LIKE $${params.length} OR LOWER(COALESCE(p.hsn_sac, '')) LIKE $${params.length} OR LOWER(COALESCE(p.location, '')) LIKE $${params.length})`;
    }

    if (location && location !== 'all') {
      params.push(location.trim());
      query += ` AND p.location = $${params.length}`;
    }

    if (status === 'low_stock') {
      query += ` AND p.stock_quantity <= p.min_stock_level AND p.stock_quantity > 0`;
    } else if (status === 'out_of_stock') {
      query += ` AND p.stock_quantity <= 0`;
    } else if (status === 'in_stock') {
      query += ` AND p.stock_quantity > p.min_stock_level`;
    }

    // Sorting
    switch (sort) {
      case 'name_desc':
        query += ` ORDER BY p.name DESC`;
        break;
      case 'stock_asc':
        query += ` ORDER BY p.stock_quantity ASC, p.name ASC`;
        break;
      case 'stock_desc':
        query += ` ORDER BY p.stock_quantity DESC, p.name ASC`;
        break;
      case 'price_asc':
        query += ` ORDER BY p.selling_price ASC, p.name ASC`;
        break;
      case 'price_desc':
        query += ` ORDER BY p.selling_price DESC, p.name ASC`;
        break;
      case 'name_asc':
      default:
        query += ` ORDER BY p.name ASC`;
        break;
    }

    if (page && limit) {
      const p = Math.max(1, parseInt(page, 10));
      const l = Math.max(1, Math.min(500, parseInt(limit, 10)));
      const offset = (p - 1) * l;
      params.push(l, offset);
      query += ` LIMIT $${params.length - 1} OFFSET $${params.length}`;
    }

    const res = await db.query(query, params);
    return res.rows.map(row => this.formatProduct(row));
  }

  /**
   * Get single product by ID
   */
  async getProductById(id) {
    const res = await db.query(
      `SELECT p.*,
        COALESCE(pr_agg.full_rolls, 0) as full_rolls,
        COALESCE(pr_agg.total_rolls, 0) as total_rolls
       FROM products p
       LEFT JOIN (
         SELECT 
           product_id,
           COUNT(*) as total_rolls,
           COUNT(*) FILTER (WHERE is_empty = false AND status = 'full' AND remaining_length >= initial_length) as full_rolls
         FROM product_rolls
         WHERE product_id = $1
         GROUP BY product_id
       ) pr_agg ON pr_agg.product_id = p.id
       WHERE p.id = $1`,
      [id]
    );
    if (res.rows.length === 0) return null;
    return this.formatProduct(res.rows[0]);
  }

  /**
   * Create product
   */
  async createProduct(data, businessId = 'default-biz') {
    const id = data.id || `ITEM-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
    const stockQty = Number(data.stockQuantity || data.stock || 0);
    const location = (data.location || 'Main Shop').trim();

    // Ensure business exists to satisfy foreign key constraint
    await db.query(`
      INSERT INTO businesses (id, name, approval_status, created_at, updated_at)
      VALUES ($1, 'My Business', 'approved', NOW(), NOW())
      ON CONFLICT (id) DO NOTHING
    `, [businessId]).catch(() => {});

    const isRollUnit = (data.unit || '').toLowerCase().includes('roll');
    const rollLen = isRollUnit
      ? Number(data.lengthPerRoll || data.length_per_roll || data.rollLength || data.roll_length || 90)
      : null;
    const secUnit = data.secondaryUnit || data.secondary_unit || (isRollUnit ? 'metre' : null);
    const secPrice = (data.secondarySellingPrice !== undefined && data.secondarySellingPrice !== null) ? Number(data.secondarySellingPrice) : ((data.secondary_selling_price !== undefined && data.secondary_selling_price !== null) ? Number(data.secondary_selling_price) : null);
    const initialProductStock = isRollUnit ? 0 : stockQty;
    const taxRate = (data.taxRate !== undefined && data.taxRate !== null)
      ? Number(data.taxRate)
      : ((data.tax_rate !== undefined && data.tax_rate !== null) ? Number(data.tax_rate) : 18);

    const res = await db.query(
      `INSERT INTO products
        (id, business_id, name, sku, hsn_sac, type, selling_price, purchase_price, stock_quantity, min_stock_level, unit, category, location, roll_length, secondary_unit, secondary_selling_price, is_active, tax_rate, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, NOW(), NOW())
       RETURNING *`,
      [
        id,
        businessId,
        data.name,
        data.sku || null,
        data.hsnSac || data.hsn || null,
        data.type || 'GOODS',
        Number(data.sellingPrice || data.price || 0),
        Number(data.purchasePrice || 0),
        initialProductStock,
        Number(data.minStockLevel || 5),
        data.unit || 'pcs',
        data.category || null,
        location,
        rollLen,
        secUnit,
        secPrice,
        data.isActive !== false,
        taxRate
      ]
    );

    // If roll product with initial stock, add individual rolls
    if (isRollUnit && stockQty > 0 && rollLen) {
      await this.addRolls(id, businessId, stockQty, rollLen);
    } else if (stockQty > 0) {
      await this.logStockMovement(businessId, id, stockQty, stockQty, 'INITIAL', 'MANUAL', id, `Initial stock on creation (${location})`);
    }

    await auditService.logAction(businessId, 'user', 'CREATE', 'PRODUCT', id, { name: data.name, stockQty, location });
    return this.formatProduct(res.rows[0]);
  }

  /**
   * Update product
   */
  async updateProduct(id, data) {
    let current = await this.getProductById(id);
    if (!current) {
      if (data.name) {
        const nameCheck = await db.query('SELECT * FROM products WHERE LOWER(name) = LOWER($1) LIMIT 1', [data.name.trim()]);
        if (nameCheck.rows.length > 0) {
          id = nameCheck.rows[0].id;
          current = this.formatProduct(nameCheck.rows[0]);
        }
      }
    }

    // Auto-upsert product if not currently in PostgreSQL table
    if (!current) {
      const bizId = data.businessId || 'default-biz';
      await db.query(`
        INSERT INTO businesses (id, name, approval_status, created_at, updated_at)
        VALUES ($1, 'My Business', 'approved', NOW(), NOW())
        ON CONFLICT (id) DO NOTHING
      `, [bizId]).catch(() => {});

      const upsertTaxRate = (data.taxRate !== undefined && data.taxRate !== null)
        ? Number(data.taxRate)
        : ((data.tax_rate !== undefined && data.tax_rate !== null) ? Number(data.tax_rate) : 18);

      const newProd = await db.query(
        `INSERT INTO products
          (id, business_id, name, sku, hsn_sac, type, selling_price, purchase_price, stock_quantity, min_stock_level, unit, category, is_active, tax_rate, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, NOW(), NOW())
         ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          stock_quantity = EXCLUDED.stock_quantity,
          tax_rate = EXCLUDED.tax_rate,
          updated_at = NOW()
         RETURNING *`,
        [
          id,
          bizId,
          data.name || 'Product',
          data.sku || null,
          data.hsnSac || null,
          data.type || 'goods',
          Number(data.sellingPrice || data.price || 0),
          Number(data.purchasePrice || data.costPrice || 0),
          Number(data.stockQuantity !== undefined ? data.stockQuantity : (data.stock || 0)),
          Number(data.minStockLevel || 5),
          data.unit || 'pcs',
          data.category || 'General',
          data.isActive !== false,
          upsertTaxRate
        ]
      );
      await auditService.logAction(bizId, 'user', 'CREATE', 'PRODUCT', id, { id, name: data.name });
      return this.formatProduct(newProd.rows[0]);
    }

    let newStockQty = data.stockQuantity !== undefined ? Number(data.stockQuantity) : (data.stock !== undefined ? Number(data.stock) : current.stockQuantity);
    const newLocation = data.location !== undefined ? data.location.trim() : (current.location || 'Main Shop');
    const isRollUnit = String(data.unit !== undefined ? data.unit : (current.unit || '')).toLowerCase().includes('roll');
    let rollLen = null;
    if (data.lengthPerRoll !== undefined && data.lengthPerRoll !== null && data.lengthPerRoll !== '') {
      rollLen = Number(data.lengthPerRoll);
    } else if (data.length_per_roll !== undefined && data.length_per_roll !== null && data.length_per_roll !== '') {
      rollLen = Number(data.length_per_roll);
    } else if (data.rollLength !== undefined && data.rollLength !== null && data.rollLength !== '') {
      rollLen = Number(data.rollLength);
    } else if (data.roll_length !== undefined && data.roll_length !== null && data.roll_length !== '') {
      rollLen = Number(data.roll_length);
    } else if (isRollUnit) {
      rollLen = current.rollLength || 90;
    }
    const secUnit = data.secondaryUnit !== undefined ? data.secondaryUnit : (data.secondary_unit !== undefined ? data.secondary_unit : current.secondaryUnit);
    const secPrice = data.secondarySellingPrice !== undefined && data.secondarySellingPrice !== null ? Number(data.secondarySellingPrice) : (data.secondary_selling_price !== undefined && data.secondary_selling_price !== null ? Number(data.secondary_selling_price) : current.secondarySellingPrice);

    if (isRollUnit && (data.rolls !== undefined || data.rollCount !== undefined)) {
      const targetRolls = Math.max(0, parseInt(data.rolls !== undefined ? data.rolls : data.rollCount, 10));
      const rLen = rollLen || 90;
      try {
        const existingRollsRes = await db.query('SELECT COUNT(*) FROM product_rolls WHERE product_id = $1', [id]);
        const currentRollCount = Number(existingRollsRes.rows[0]?.count || 0);
        if (targetRolls > currentRollCount) {
          await this.addRolls(id, current.businessId || 'default-biz', targetRolls - currentRollCount, rLen);
        } else if (targetRolls < currentRollCount) {
          const diff = currentRollCount - targetRolls;
          await db.query(`
            DELETE FROM product_rolls
            WHERE id IN (
              SELECT id FROM product_rolls WHERE product_id = $1 ORDER BY roll_number DESC LIMIT $2
            )
          `, [id, diff]);
        }
        newStockQty = targetRolls * rLen;
      } catch (_) {}
    }

    const taxRate = (data.taxRate !== undefined && data.taxRate !== null)
      ? Number(data.taxRate)
      : ((data.tax_rate !== undefined && data.tax_rate !== null)
        ? Number(data.tax_rate)
        : (current.taxRate !== undefined && current.taxRate !== null ? Number(current.taxRate) : 18));

    const res = await db.query(
      `UPDATE products SET
        name = $2, sku = $3, hsn_sac = $4, type = $5, selling_price = $6,
        purchase_price = $7, min_stock_level = $8, unit = $9, category = $10,
        is_active = $11, stock_quantity = $12, location = $13, roll_length = $14,
        secondary_unit = $15, secondary_selling_price = $16, tax_rate = $17, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        id,
        data.name !== undefined ? data.name : current.name,
        data.sku !== undefined ? data.sku : current.sku,
        data.hsnSac !== undefined ? data.hsnSac : current.hsnSac,
        data.type !== undefined ? data.type : current.type,
        data.sellingPrice !== undefined ? Number(data.sellingPrice) : (data.price !== undefined ? Number(data.price) : current.sellingPrice),
        data.purchasePrice !== undefined ? Number(data.purchasePrice) : current.purchasePrice,
        data.minStockLevel !== undefined ? Number(data.minStockLevel) : current.minStockLevel,
        data.unit !== undefined ? data.unit : current.unit,
        data.category !== undefined ? data.category : current.category,
        data.isActive !== undefined ? data.isActive : current.isActive,
        newStockQty,
        newLocation,
        rollLen,
        secUnit,
        secPrice,
        taxRate
      ]
    );

    // If stock decreased below threshold, check if stock alert needed
    const rawMinStock = data.minStockLevel !== undefined && data.minStockLevel !== null
      ? data.minStockLevel
      : (current.minStockLevel !== undefined && current.minStockLevel !== null ? current.minStockLevel : 5);
    const minStock = Number(rawMinStock);
    if (newStockQty <= minStock && newStockQty < current.stockQuantity) {
      this._dispatchStockAlert(current.businessId || 'default-biz', {
        id,
        name: data.name || current.name,
        sku: data.sku || current.sku,
        stockQuantity: newStockQty,
        minStockLevel: minStock,
        unit: data.unit || current.unit,
        location: newLocation
      }).catch(() => {});
    }

    await auditService.logAction(current.businessId || 'default-biz', 'user', 'UPDATE', 'PRODUCT', id, { id });
    return this.formatProduct(res.rows[0]);
  }

  /**
   * Adjust stock level and record in stock movement audit ledger
   */
  async adjustStock(id, qtyChange, type = 'ADJUSTMENT', refType = 'MANUAL', refId = null, notes = '') {
    const adjResult = await db.withTransaction(async (client) => {
      const pRes = await client.query('SELECT * FROM products WHERE id = $1 FOR UPDATE', [id]);
      if (pRes.rows.length === 0) throw new Error(`Product not found: ${id}`);

      const prod = pRes.rows[0];
      const currentStock = Number(prod.stock_quantity) || 0;
      const change = Number(qtyChange) || 0;
      const newStock = currentStock + change;

      await client.query('UPDATE products SET stock_quantity = $1, updated_at = NOW() WHERE id = $2', [newStock, id]);

      const mvId = `mov-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
      await client.query(
        `INSERT INTO stock_movements
          (id, business_id, product_id, quantity_change, resulting_stock, type, reference_type, reference_id, notes, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())`,
        [mvId, prod.business_id, id, change, newStock, type, refType, refId, notes]
      );

      return {
        productId: id,
        productName: prod.name,
        sku: prod.sku,
        unit: prod.unit,
        location: prod.location || 'Main Shop',
        minStockLevel: Number(prod.min_stock_level || 5),
        businessId: prod.business_id,
        previousStock: currentStock,
        quantityChange: change,
        newStock: newStock
      };
    });

    // Automatically trigger WhatsApp stock alert if resulting stock is at/below threshold or 0
    if (adjResult.newStock <= adjResult.minStockLevel && adjResult.quantityChange < 0) {
      this._dispatchStockAlert(adjResult.businessId || 'default-biz', {
        id: adjResult.productId,
        name: adjResult.productName,
        sku: adjResult.sku,
        stockQuantity: adjResult.newStock,
        minStockLevel: adjResult.minStockLevel,
        unit: adjResult.unit,
        location: adjResult.location
      }).catch(() => {});
    }

    return adjResult;
  }

  /**
   * Dispatch stock alert strictly to the product owner's configured Company Settings WhatsApp/phone.
   * Never falls back to global/developer numbers when a business has no phone configured.
   */
  async _dispatchStockAlert(businessId, productData) {
    if (!businessId || !productData) return;
    try {
      const bizRes = await db.query(
        'SELECT name, phone, bank_details FROM businesses WHERE id = $1',
        [businessId]
      );
      const biz = bizRes.rows[0];
      if (!biz) return;

      let bank = biz.bank_details;
      if (typeof bank === 'string') {
        try { bank = JSON.parse(bank); } catch (_) { bank = {}; }
      }
      bank = bank || {};

      const ownerPhone = String(bank.ownerWhatsapp || biz.phone || '').trim();
      if (!ownerPhone) return;

      const waService = require('../communication/WhatsAppService');
      await waService.sendStockAlert({
        product: productData,
        businessName: (biz.name || '').trim() || 'StashBook Business',
        location: productData.location,
        ownerPhone
      });
    } catch (_) {}
  }

  /**
   * Log a stock movement entry
   */
  async logStockMovement(businessId, productId, qtyChange, resultingStock, type, refType, refId, notes) {
    const mvId = `mov-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
    await db.query(
      `INSERT INTO stock_movements
        (id, business_id, product_id, quantity_change, resulting_stock, type, reference_type, reference_id, notes, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())`,
      [mvId, businessId, productId, qtyChange, resultingStock, type, refType, refId, notes]
    );
  }

  /**
   * Get stock movements history for a product or business
   */
  async getStockMovements(productId = null, businessId = 'default-biz', limit = 50) {
    if (productId) {
      const res = await db.query(
        `SELECT m.*, p.name as product_name 
         FROM stock_movements m 
         JOIN products p ON p.id = m.product_id 
         WHERE m.product_id = $1 
         ORDER BY m.created_at DESC LIMIT $2`,
        [productId, limit]
      );
      return res.rows;
    } else {
      const res = await db.query(
        `SELECT m.*, p.name as product_name 
         FROM stock_movements m 
         JOIN products p ON p.id = m.product_id 
         WHERE m.business_id = $1 
         ORDER BY m.created_at DESC LIMIT $2`,
        [businessId, limit]
      );
      return res.rows;
    }
  }

  /**
   * Delete product
   */
  async deleteProduct(id) {
    const current = await this.getProductById(id);
    if (!current) return false;

    await db.query('DELETE FROM products WHERE id = $1', [id]);
    await auditService.logAction(current.businessId || 'default-biz', 'user', 'DELETE', 'PRODUCT', id, { name: current.name });
    return true;
  }

  /**
   * Get all individual rolls and roll summary statistics for a product
   */
  async getProductRolls(productId, client = db) {
    const rollsRes = await client.query(
      `SELECT * FROM product_rolls WHERE product_id = $1 ORDER BY roll_number ASC`,
      [productId]
    );
    const rolls = rollsRes.rows.map(r => ({
      id: r.id,
      productId: r.product_id,
      rollNumber: r.roll_number,
      initialLength: Number(r.initial_length),
      remainingLength: Number(r.remaining_length),
      isEmpty: Boolean(r.is_empty),
      status: r.status,
      createdAt: r.created_at,
      updatedAt: r.updated_at
    }));

    const totalMetres = rolls.reduce((acc, r) => acc + (r.isEmpty ? 0 : r.remainingLength), 0);
    // Crucial rule: Full rolls must be calculated separately from total remaining metres!
    // Only rolls where status is 'full' (or remainingLength === initialLength and !isEmpty) count as full rolls.
    const fullRolls = rolls.filter(r => !r.isEmpty && r.status === 'full' && r.remainingLength >= r.initialLength).length;
    const partialRolls = rolls.filter(r => !r.isEmpty && (r.status === 'partial' || r.remainingLength < r.initialLength)).length;
    const emptyRolls = rolls.filter(r => r.isEmpty || r.remainingLength <= 0).length;

    return {
      productId,
      totalRolls: rolls.length,
      fullRolls, // Available complete rolls
      partialRolls,
      emptyRolls,
      totalRemainingMetres: Number(totalMetres.toFixed(2)),
      totalMetres: Number(totalMetres.toFixed(2)),
      rolls
    };
  }

  /**
   * Add rolls to a product (e.g. from purchase vendor bill or initial inwarding)
   */
  async addRolls(productId, businessId, rollCount = 1, lengthPerRoll = 90, client = db) {
    const count = Math.max(1, parseInt(rollCount, 10));
    const len = Number(lengthPerRoll) || 90;

    const maxRes = await client.query(
      `SELECT COALESCE(MAX(roll_number), 0) as max_num FROM product_rolls WHERE product_id = $1`,
      [productId]
    );
    let startNum = Number(maxRes.rows[0]?.max_num || 0);

    const createdRolls = [];
    for (let i = 1; i <= count; i++) {
      const rollNum = startNum + i;
      const rollId = `roll-${productId}-${rollNum}-${Date.now()}`;
      await client.query(
        `INSERT INTO product_rolls 
          (id, business_id, product_id, roll_number, initial_length, remaining_length, is_empty, status, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, false, 'full', NOW(), NOW())`,
        [rollId, businessId, productId, rollNum, len, len]
      );
      createdRolls.push({ id: rollId, rollNumber: rollNum, length: len });
    }

    const totalMetresAdded = count * len;
    await client.query(
      `UPDATE products 
       SET stock_quantity = COALESCE(stock_quantity, 0) + $1, updated_at = NOW()
       WHERE id = $2`,
      [totalMetresAdded, productId]
    );

    return {
      success: true,
      rollsAdded: count,
      lengthPerRoll: len,
      totalMetresAdded,
      createdRolls
    };
  }

  /**
   * Deduct complete full rolls (selling unit: Roll)
   * Only complete rolls count as full rolls.
   */
  async deductRoll(productId, businessId, count = 1, invoiceId = null, invoiceNumber = '', client = db) {
    const qty = Math.max(1, parseInt(count, 10));
    const fullRollsRes = await client.query(
      `SELECT * FROM product_rolls 
       WHERE product_id = $1 AND is_empty = false AND status = 'full' AND remaining_length >= initial_length
       ORDER BY roll_number ASC
       LIMIT $2
       FOR UPDATE`,
      [productId, qty]
    );

    if (fullRollsRes.rows.length < qty) {
      throw new Error(`Insufficient complete rolls available. Requested ${qty} full roll(s), but only ${fullRollsRes.rows.length} complete roll(s) in stock.`);
    }

    let validInvoiceId = null;
    if (invoiceId) {
      const invCheck = await client.query('SELECT 1 FROM invoices WHERE id = $1', [invoiceId]);
      if (invCheck.rows.length > 0) validInvoiceId = invoiceId;
    }

    let totalMetresDeducted = 0;
    const affectedRolls = [];

    for (const roll of fullRollsRes.rows) {
      const initialLen = Number(roll.initial_length);
      const prevLen = Number(roll.remaining_length);
      await client.query(
        `UPDATE product_rolls 
         SET remaining_length = 0, is_empty = true, status = 'empty', updated_at = NOW()
         WHERE id = $1`,
        [roll.id]
      );

      const dedId = `ded-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
      await client.query(
        `INSERT INTO roll_deductions 
          (id, business_id, product_id, roll_id, roll_number, invoice_id, invoice_number, metres_deducted, previous_length, resulting_length, notes, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW())`,
        [
          dedId,
          businessId,
          productId,
          roll.id,
          roll.roll_number,
          validInvoiceId,
          invoiceNumber,
          initialLen,
          prevLen,
          0,
          `Full roll sale (Roll #${roll.roll_number}) via Invoice ${invoiceNumber || invoiceId || ''}`
        ]
      );

      totalMetresDeducted += initialLen;
      affectedRolls.push(roll.roll_number);
    }

    const pUpd = await client.query(
      `UPDATE products 
       SET stock_quantity = GREATEST(0, stock_quantity - $1), updated_at = NOW()
       WHERE id = $2
       RETURNING *`,
      [totalMetresDeducted, productId]
    );

    return {
      success: true,
      deductedCount: qty,
      totalMetresDeducted,
      affectedRolls,
      product: pUpd.rows[0]
    };
  }

  /**
   * Deduct cut cable by the metre (selling unit: Metre)
   * Automatic roll selection: selects suitable roll with sufficient remaining metres.
   * Prefers the earliest suitable roll with the lowest remaining quantity (so partial rolls get emptied first).
   */
  async deductMetres(productId, businessId, requestedMetres, invoiceId = null, invoiceNumber = '', client = db) {
    let metresNeeded = Number(requestedMetres);
    if (isNaN(metresNeeded) || metresNeeded <= 0) {
      throw new Error(`Invalid metre quantity requested: ${requestedMetres}`);
    }

    const totalMetresRes = await client.query(
      `SELECT COALESCE(SUM(remaining_length), 0) as total_remaining 
       FROM product_rolls 
       WHERE product_id = $1 AND is_empty = false`,
      [productId]
    );
    const totalRemaining = Number(totalMetresRes.rows[0]?.total_remaining || 0);
    if (totalRemaining < metresNeeded) {
      throw new Error(`Insufficient cut cable metres available. Requested ${metresNeeded}m, but only ${totalRemaining}m remaining in total stock.`);
    }

    // First try: Find single suitable roll with sufficient remaining metres.
    // Prefer the earliest suitable roll with the lowest remaining quantity (e.g. Roll 1 has 5m, Roll 2 has 10m -> 4m taken from Roll 1).
    const singleRollRes = await client.query(
      `SELECT * FROM product_rolls 
       WHERE product_id = $1 AND is_empty = false AND remaining_length >= $2
       ORDER BY remaining_length ASC, roll_number ASC
       LIMIT 1
       FOR UPDATE`,
      [productId, metresNeeded]
    );

    const deductions = [];

    let validInvoiceId = null;
    if (invoiceId) {
      const invCheck = await client.query('SELECT 1 FROM invoices WHERE id = $1', [invoiceId]);
      if (invCheck.rows.length > 0) validInvoiceId = invoiceId;
    }

    if (singleRollRes.rows.length > 0) {
      const roll = singleRollRes.rows[0];
      const prevLen = Number(roll.remaining_length);
      const newLen = Number((prevLen - metresNeeded).toFixed(4));
      const isEmpty = newLen <= 0.001;
      const finalLen = isEmpty ? 0 : newLen;
      const status = isEmpty ? 'empty' : (finalLen >= Number(roll.initial_length) ? 'full' : 'partial');

      await client.query(
        `UPDATE product_rolls 
         SET remaining_length = $1, is_empty = $2, status = $3, updated_at = NOW()
         WHERE id = $4`,
        [finalLen, isEmpty, status, roll.id]
      );

      const dedId = `ded-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
      await client.query(
        `INSERT INTO roll_deductions 
          (id, business_id, product_id, roll_id, roll_number, invoice_id, invoice_number, metres_deducted, previous_length, resulting_length, notes, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW())`,
        [
          dedId,
          businessId,
          productId,
          roll.id,
          roll.roll_number,
          validInvoiceId,
          invoiceNumber,
          metresNeeded,
          prevLen,
          finalLen,
          `Cut cable sale (${metresNeeded}m) from Roll #${roll.roll_number} via Invoice ${invoiceNumber || invoiceId || ''}`
        ]
      );

      deductions.push({ rollNumber: roll.roll_number, deducted: metresNeeded, resulting: finalLen, status });
    } else {
      // Fulfil across suitable partial rolls in ascending order of remaining length
      const multiRollsRes = await client.query(
        `SELECT * FROM product_rolls 
         WHERE product_id = $1 AND is_empty = false 
         ORDER BY remaining_length ASC, roll_number ASC
         FOR UPDATE`,
        [productId]
      );

      let remainingToDeduct = metresNeeded;
      for (const roll of multiRollsRes.rows) {
        if (remainingToDeduct <= 0) break;
        const prevLen = Number(roll.remaining_length);
        const take = Math.min(prevLen, remainingToDeduct);
        const newLen = Number((prevLen - take).toFixed(4));
        const isEmpty = newLen <= 0.001;
        const finalLen = isEmpty ? 0 : newLen;
        const status = isEmpty ? 'empty' : (finalLen >= Number(roll.initial_length) ? 'full' : 'partial');

        await client.query(
          `UPDATE product_rolls 
           SET remaining_length = $1, is_empty = $2, status = $3, updated_at = NOW()
           WHERE id = $4`,
          [finalLen, isEmpty, status, roll.id]
        );

        const dedId = `ded-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
        await client.query(
          `INSERT INTO roll_deductions 
            (id, business_id, product_id, roll_id, roll_number, invoice_id, invoice_number, metres_deducted, previous_length, resulting_length, notes, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW())`,
          [
            dedId,
            businessId,
            productId,
            roll.id,
            roll.roll_number,
            validInvoiceId,
            invoiceNumber,
            take,
            prevLen,
            finalLen,
            `Cut cable sale (${take}m) from Roll #${roll.roll_number} via Invoice ${invoiceNumber || invoiceId || ''}`
          ]
        );

        deductions.push({ rollNumber: roll.roll_number, deducted: take, resulting: finalLen, status });
        remainingToDeduct -= take;
      }
    }

    const pUpd = await client.query(
      `UPDATE products 
       SET stock_quantity = GREATEST(0, stock_quantity - $1), updated_at = NOW()
       WHERE id = $2
       RETURNING *`,
      [metresNeeded, productId]
    );

    return {
      success: true,
      metresRequested: metresNeeded,
      deductions,
      product: pUpd.rows[0]
    };
  }

  /**
   * Get roll deduction history for a product or roll
   */
  async getRollDeductions(productId, limit = 50) {
    const res = await db.query(
      `SELECT rd.*, p.name as product_name 
       FROM roll_deductions rd
       JOIN products p ON p.id = rd.product_id
       WHERE rd.product_id = $1 
       ORDER BY rd.created_at DESC LIMIT $2`,
      [productId, limit]
    );
    return res.rows;
  }

  formatProduct(row) {
    if (!row) return null;
    return {
      id: row.id,
      businessId: row.business_id,
      name: row.name,
      sku: row.sku || '',
      hsnSac: row.hsn_sac || '',
      type: row.type || 'GOODS',
      sellingPrice: Number(row.selling_price) || 0,
      price: Number(row.selling_price) || 0, // frontend alias
      purchasePrice: Number(row.purchase_price) || 0,
      taxRate: (row.tax_rate !== undefined && row.tax_rate !== null) ? Number(row.tax_rate) : 18,
      tax_rate: (row.tax_rate !== undefined && row.tax_rate !== null) ? Number(row.tax_rate) : 18,
      stockQuantity: Number(row.stock_quantity) || 0,
      stock: Number(row.stock_quantity) || 0, // frontend alias
      minStockLevel: Number(row.min_stock_level) || 5,
      unit: row.unit || 'pcs',
      category: row.category || 'General',
      location: row.location || 'Main Shop',
      rollLength: (() => {
        const pUnit = (row.unit || '').toLowerCase();
        const pSecUnit = (row.secondary_unit || '').toLowerCase();
        const pCatName = ((row.category || '') + ' ' + (row.name || '')).toLowerCase();
        const isCableType = ['copper', 'cable', 'wire', 'tube', 'pipe'].some(k => pCatName.includes(k));
        const isRoll = pUnit.includes('roll') || pUnit.includes('coil') || (isCableType && (pSecUnit.includes('m') || pSecUnit.includes('ft') || Boolean(row.roll_length)));
        return isRoll ? (row.roll_length !== null && row.roll_length !== undefined ? Number(row.roll_length) : 90) : null;
      })(),
      lengthPerRoll: (() => {
        const pUnit = (row.unit || '').toLowerCase();
        const pSecUnit = (row.secondary_unit || '').toLowerCase();
        const pCatName = ((row.category || '') + ' ' + (row.name || '')).toLowerCase();
        const isCableType = ['copper', 'cable', 'wire', 'tube', 'pipe'].some(k => pCatName.includes(k));
        const isRoll = pUnit.includes('roll') || pUnit.includes('coil') || (isCableType && (pSecUnit.includes('m') || pSecUnit.includes('ft') || Boolean(row.roll_length)));
        return isRoll ? (row.roll_length !== null && row.roll_length !== undefined ? Number(row.roll_length) : 90) : null;
      })(),
      length_per_roll: (() => {
        const pUnit = (row.unit || '').toLowerCase();
        const pSecUnit = (row.secondary_unit || '').toLowerCase();
        const pCatName = ((row.category || '') + ' ' + (row.name || '')).toLowerCase();
        const isCableType = ['copper', 'cable', 'wire', 'tube', 'pipe'].some(k => pCatName.includes(k));
        const isRoll = pUnit.includes('roll') || pUnit.includes('coil') || (isCableType && (pSecUnit.includes('m') || pSecUnit.includes('ft') || Boolean(row.roll_length)));
        return isRoll ? (row.roll_length !== null && row.roll_length !== undefined ? Number(row.roll_length) : 90) : null;
      })(),
      roll_length: (() => {
        const pUnit = (row.unit || '').toLowerCase();
        const pSecUnit = (row.secondary_unit || '').toLowerCase();
        const pCatName = ((row.category || '') + ' ' + (row.name || '')).toLowerCase();
        const isCableType = ['copper', 'cable', 'wire', 'tube', 'pipe'].some(k => pCatName.includes(k));
        const isRoll = pUnit.includes('roll') || pUnit.includes('coil') || (isCableType && (pSecUnit.includes('m') || pSecUnit.includes('ft') || Boolean(row.roll_length)));
        return isRoll ? (row.roll_length !== null && row.roll_length !== undefined ? Number(row.roll_length) : 90) : null;
      })(),
      secondaryUnit: row.secondary_unit || null,
      secondarySellingPrice: row.secondary_selling_price ? Number(row.secondary_selling_price) : null,
      fullRolls: ((row.unit || '').toLowerCase().includes('roll') && row.full_rolls !== undefined) ? Number(row.full_rolls) : undefined,
      totalRolls: ((row.unit || '').toLowerCase().includes('roll') && row.total_rolls !== undefined) ? Number(row.total_rolls) : undefined,
      isActive: row.is_active,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }
}

module.exports = new ProductService();
