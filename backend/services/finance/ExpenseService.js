/**
 * StashBook Expense Service
 * Manages operational expenditures, tax deductions, and category allocations.
 */

const db = require('../../db');
const auditService = require('../audit/AuditService');

class ExpenseService {
  /**
   * Get all expenses
   */
  async getAllExpenses(businessId = 'default-biz') {
    const res = await db.query(
      `SELECT * FROM expenses WHERE business_id = $1 ORDER BY date DESC, created_at DESC`,
      [businessId]
    );
    return res.rows.map(row => this.formatExpense(row));
  }

  /**
   * Get expense by ID
   */
  async getExpenseById(id) {
    const res = await db.query('SELECT * FROM expenses WHERE id = $1', [id]);
    if (res.rows.length === 0) return null;
    return this.formatExpense(res.rows[0]);
  }

  /**
   * Generate next sequential expense number for a business
   */
  async getNextExpenseNumber(businessId = 'default-biz', client = db) {
    const currentYear = new Date().getFullYear();
    const prefix = `EXP-${currentYear}-`;

    const res = await client.query(
      `SELECT expense_number FROM expenses WHERE business_id = $1 AND expense_number LIKE $2`,
      [businessId, `${prefix}%`]
    );

    let maxNum = 0;
    for (const row of res.rows) {
      const numPart = (row.expense_number || '').replace(prefix, '');
      const parsed = parseInt(numPart, 10);
      if (!isNaN(parsed) && parsed > maxNum) {
        maxNum = parsed;
      }
    }

    let nextNum = maxNum + 1;
    let candidate = `${prefix}${String(nextNum).padStart(4, '0')}`;

    while (true) {
      const check = await client.query(
        `SELECT 1 FROM expenses WHERE business_id = $1 AND expense_number = $2`,
        [businessId, candidate]
      );
      if (check.rows.length === 0) break;
      nextNum++;
      candidate = `${prefix}${String(nextNum).padStart(4, '0')}`;
    }

    return candidate;
  }

  /**
   * Create expense
   */
  async createExpense(data, businessId = 'default-biz') {
    const id = data.id || `EXP-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;

    // Ensure business exists to satisfy foreign key constraint
    await db.query(`
      INSERT INTO businesses (id, name, approval_status, created_at, updated_at)
      VALUES ($1, 'My Business', 'approved', NOW(), NOW())
      ON CONFLICT (id) DO NOTHING
    `, [businessId]).catch(() => {});

    let expenseNumber = data.expenseNumber;
    if (!expenseNumber) {
      expenseNumber = await this.getNextExpenseNumber(businessId);
    } else {
      const check = await db.query(
        `SELECT 1 FROM expenses WHERE business_id = $1 AND expense_number = $2`,
        [businessId, expenseNumber]
      );
      if (check.rows.length > 0) {
        expenseNumber = await this.getNextExpenseNumber(businessId);
      }
    }

    const res = await db.query(
      `INSERT INTO expenses
        (id, business_id, expense_number, date, amount, tax_amount, category, vendor_id, vendor_name,
         payment_mode, reference_number, description, status, receipt_url, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, NOW(), NOW())
       RETURNING *`,
      [
        id,
        businessId,
        expenseNumber,
        data.date || new Date().toISOString().split('T')[0],
        Number(data.amount || 0),
        Number(data.taxAmount || 0),
        data.category || 'General',
        data.vendorId || null,
        data.vendorName || null,
        data.paymentMode || 'Cash',
        data.referenceNumber || data.reference || null,
        data.description || data.notes || null,
        data.status || 'paid',
        data.receiptUrl || null
      ]
    );

    await auditService.logAction(businessId, 'user', 'CREATE', 'EXPENSE', id, {
      expenseNumber,
      amount: data.amount,
      category: data.category
    });

    return this.formatExpense(res.rows[0]);
  }

  /**
   * Update expense
   */
  async updateExpense(id, data) {
    const current = await this.getExpenseById(id);
    if (!current) throw new Error(`Expense not found: ${id}`);

    const res = await db.query(
      `UPDATE expenses SET
        date = $2, amount = $3, tax_amount = $4, category = $5, vendor_id = $6,
        vendor_name = $7, payment_mode = $8, reference_number = $9, description = $10,
        status = $11, receipt_url = $12, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        id,
        data.date || current.date,
        data.amount !== undefined ? Number(data.amount) : current.amount,
        data.taxAmount !== undefined ? Number(data.taxAmount) : current.taxAmount,
        data.category || current.category,
        data.vendorId !== undefined ? data.vendorId : current.vendorId,
        data.vendorName !== undefined ? data.vendorName : current.vendorName,
        data.paymentMode || current.paymentMode,
        data.referenceNumber !== undefined ? data.referenceNumber : current.referenceNumber,
        data.description !== undefined ? data.description : current.description,
        data.status || current.status,
        data.receiptUrl !== undefined ? data.receiptUrl : current.receiptUrl
      ]
    );

    await auditService.logAction(current.businessId || 'default-biz', 'user', 'UPDATE', 'EXPENSE', id, { id });
    return this.formatExpense(res.rows[0]);
  }

  /**
   * Delete expense
   */
  async deleteExpense(id) {
    const current = await this.getExpenseById(id);
    if (!current) return false;

    await db.query('DELETE FROM expenses WHERE id = $1', [id]);
    await auditService.logAction(current.businessId || 'default-biz', 'user', 'DELETE', 'EXPENSE', id, {
      expenseNumber: current.expenseNumber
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

  formatExpense(row) {
    if (!row) return null;
    return {
      id: row.id,
      businessId: row.business_id,
      expenseNumber: row.expense_number,
      date: this._formatDate(row.date),
      amount: Number(row.amount) || 0,
      taxAmount: Number(row.tax_amount) || 0,
      category: row.category || 'General',
      vendorId: row.vendor_id,
      vendorName: row.vendor_name || '',
      paymentMode: row.payment_mode || 'Bank Transfer',
      referenceNumber: row.reference_number || '',
      description: row.description || '',
      notes: row.description || '', // frontend compatibility
      status: row.status || 'paid',
      receiptUrl: row.receipt_url || '',
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }
}

module.exports = new ExpenseService();
