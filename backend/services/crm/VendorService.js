/**
 * StashBook Vendor Service
 * Manages supplier directory, contact details, and payables balances.
 */

const db = require('../../db');
const auditService = require('../audit/AuditService');

class VendorService {
  /**
   * Get all vendors with live calculated outstanding payables
   */
  async getAllVendors(businessId = 'default-biz') {
    const sql = `
      SELECT 
        v.*,
        COALESCE(SUM(b.total_amount), 0.00) as total_billed,
        COALESCE(SUM(b.amount_paid), 0.00) as total_paid,
        COALESCE(SUM(b.balance_due) FILTER (WHERE b.status NOT IN ('paid', 'cancelled')), 0.00) as live_balance,
        COUNT(b.id) as total_bills
      FROM vendors v
      LEFT JOIN vendor_bills b ON b.vendor_id = v.id
      WHERE v.business_id = $1
      GROUP BY v.id
      ORDER BY v.name ASC
    `;
    const res = await db.query(sql, [businessId]);
    return res.rows.map(row => this.formatVendor(row));
  }

  /**
   * Get vendor by ID
   */
  async getVendorById(id) {
    const res = await db.query('SELECT * FROM vendors WHERE id = $1', [id]);
    if (res.rows.length === 0) return null;
    return this.formatVendor(res.rows[0]);
  }

  /**
   * Create vendor
   */
  async createVendor(data, businessId = 'default-biz') {
    const id = data.id || `VEN-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;

    // Ensure business exists to satisfy foreign key constraint
    await db.query(`
      INSERT INTO businesses (id, name, approval_status, created_at, updated_at)
      VALUES ($1, 'My Business', 'approved', NOW(), NOW())
      ON CONFLICT (id) DO NOTHING
    `, [businessId]).catch(() => {});

    const res = await db.query(
      `INSERT INTO vendors
        (id, business_id, name, company_name, email, phone, tax_id, address, status, outstanding_balance, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW(), NOW())
       RETURNING *`,
      [
        id,
        businessId,
        data.name,
        data.companyName || data.company || null,
        data.email || null,
        data.phone || null,
        data.taxId || null,
        data.address || null,
        data.status || 'active',
        Number(data.outstandingBalance || 0.00)
      ]
    );

    await auditService.logAction(businessId, 'user', 'CREATE', 'VENDOR', id, { name: data.name });
    return this.formatVendor(res.rows[0]);
  }

  /**
   * Update vendor
   */
  async updateVendor(id, data) {
    const current = await this.getVendorById(id);
    if (!current) throw new Error(`Vendor not found with ID: ${id}`);

    const res = await db.query(
      `UPDATE vendors SET
        name = $2, company_name = $3, email = $4, phone = $5, tax_id = $6,
        address = $7, status = $8, outstanding_balance = $9, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        id,
        data.name !== undefined ? data.name : current.name,
        data.companyName !== undefined ? data.companyName : current.companyName,
        data.email !== undefined ? data.email : current.email,
        data.phone !== undefined ? data.phone : current.phone,
        data.taxId !== undefined ? data.taxId : current.taxId,
        data.address !== undefined ? data.address : current.address,
        data.status !== undefined ? data.status : current.status,
        data.outstandingBalance !== undefined ? Number(data.outstandingBalance) : current.outstandingBalance
      ]
    );

    await auditService.logAction(current.businessId || 'default-biz', 'user', 'UPDATE', 'VENDOR', id, { id });
    return this.formatVendor(res.rows[0]);
  }

  /**
   * Delete vendor
   */
  async deleteVendor(id) {
    const current = await this.getVendorById(id);
    if (!current) return false;

    await db.query('DELETE FROM vendors WHERE id = $1', [id]);
    await auditService.logAction(current.businessId || 'default-biz', 'user', 'DELETE', 'VENDOR', id, { name: current.name });
    return true;
  }

  /**
   * Recalculate vendor's balance based on live vendor bills
   */
  async recalculateBalance(vendorId, client = db) {
    if (!vendorId) return 0;
    const res = await client.query(
      `SELECT COALESCE(SUM(balance_due) FILTER (WHERE status NOT IN ('paid', 'cancelled')), 0.00) as sum_due
       FROM vendor_bills
       WHERE vendor_id = $1`,
      [vendorId]
    );
    const sumDue = Number(res.rows[0]?.sum_due) || 0;
    await client.query('UPDATE vendors SET outstanding_balance = $1, updated_at = NOW() WHERE id = $2', [sumDue, vendorId]);
    return sumDue;
  }

  formatVendor(row) {
    if (!row) return null;
    return {
      id: row.id,
      businessId: row.business_id,
      name: row.name,
      companyName: row.company_name || '',
      email: row.email || '',
      phone: row.phone || '',
      taxId: row.tax_id || '',
      address: row.address || '',
      status: row.status || 'active',
      outstandingBalance: Number(row.live_balance !== undefined ? row.live_balance : row.outstanding_balance) || 0,
      totalBilled: Number(row.total_billed) || 0,
      totalPaid: Number(row.total_paid) || 0,
      totalBills: Number(row.total_bills) || 0,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }
}

module.exports = new VendorService();
