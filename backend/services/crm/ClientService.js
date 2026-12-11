/**
 * StashBook Client Service
 * Manages customer directory, contacts, addresses, and live receivables balance.
 */

const db = require('../../db');
const auditService = require('../audit/AuditService');

class ClientService {
  /**
   * Get all clients with live calculated outstanding balance
   */
  async getAllClients(businessId = 'default-biz') {
    // Left join with invoices to compute exact outstanding balance
    const sql = `
      SELECT 
        c.*,
        COALESCE(SUM(i.balance_due) FILTER (WHERE i.status NOT IN ('paid', 'cancelled')), 0.00) as live_balance,
        COUNT(i.id) as total_invoices
      FROM clients c
      LEFT JOIN invoices i ON i.client_id = c.id
      WHERE c.business_id = $1
      GROUP BY c.id
      ORDER BY c.name ASC
    `;
    const res = await db.query(sql, [businessId]);
    return res.rows.map(row => this.formatClient(row));
  }

  /**
   * Get single client by ID
   */
  async getClientById(id) {
    const res = await db.query('SELECT * FROM clients WHERE id = $1', [id]);
    if (res.rows.length === 0) return null;
    return this.formatClient(res.rows[0]);
  }

  /**
   * Create a new client
   */
  async createClient(data, businessId = 'default-biz') {
    const id = data.id || `CLI-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;

    // Ensure business exists to satisfy foreign key constraint
    await db.query(`
      INSERT INTO businesses (id, name, approval_status, created_at, updated_at)
      VALUES ($1, 'My Business', 'approved', NOW(), NOW())
      ON CONFLICT (id) DO NOTHING
    `, [businessId]).catch(() => {});

    const res = await db.query(
      `INSERT INTO clients
        (id, business_id, name, company_name, email, phone, whatsapp_number, billing_address, shipping_address, tax_id, notes, status, outstanding_balance, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NOW(), NOW())
       RETURNING *`,
      [
        id,
        businessId,
        data.name,
        data.companyName || data.company || null,
        data.email || null,
        data.phone || null,
        data.whatsappNumber || data.phone || null,
        data.billingAddress || data.address || null,
        data.shippingAddress || null,
        data.taxId || data.gstin || null,
        data.notes || null,
        data.status || 'active',
        Number(data.outstandingBalance || 0.00)
      ]
    );

    await auditService.logAction(businessId, 'user', 'CREATE', 'CLIENT', id, { name: data.name });
    return this.formatClient(res.rows[0]);
  }

  /**
   * Update existing client
   */
  async updateClient(id, data) {
    const current = await this.getClientById(id);
    if (!current) throw new Error(`Client not found with ID: ${id}`);

    const res = await db.query(
      `UPDATE clients SET
        name = $2, company_name = $3, email = $4, phone = $5, whatsapp_number = $6,
        billing_address = $7, shipping_address = $8, tax_id = $9, notes = $10,
        status = $11, outstanding_balance = $12, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        id,
        data.name !== undefined ? data.name : current.name,
        data.companyName !== undefined ? data.companyName : current.companyName,
        data.email !== undefined ? data.email : current.email,
        data.phone !== undefined ? data.phone : current.phone,
        data.whatsappNumber !== undefined ? data.whatsappNumber : current.whatsappNumber,
        data.billingAddress !== undefined ? data.billingAddress : current.billingAddress,
        data.shippingAddress !== undefined ? data.shippingAddress : current.shippingAddress,
        data.taxId !== undefined ? data.taxId : current.taxId,
        data.notes !== undefined ? data.notes : current.notes,
        data.status !== undefined ? data.status : current.status,
        data.outstandingBalance !== undefined ? Number(data.outstandingBalance) : current.outstandingBalance
      ]
    );

    await auditService.logAction(current.businessId || 'default-biz', 'user', 'UPDATE', 'CLIENT', id, { id });
    return this.formatClient(res.rows[0]);
  }

  /**
   * Delete client
   */
  async deleteClient(id) {
    const current = await this.getClientById(id);
    if (!current) return false;

    await db.query('DELETE FROM clients WHERE id = $1', [id]);
    await auditService.logAction(current.businessId || 'default-biz', 'user', 'DELETE', 'CLIENT', id, { name: current.name });
    return true;
  }

  /**
   * Recalculate and update outstanding balance for client
   */
  async recalculateBalance(clientId) {
    const res = await db.query(
      `SELECT COALESCE(SUM(balance_due), 0.00) as sum_due
       FROM invoices
       WHERE client_id = $1 AND status NOT IN ('paid', 'cancelled')`,
      [clientId]
    );
    const sumDue = Number(res.rows[0].sum_due) || 0;
    await db.query('UPDATE clients SET outstanding_balance = $1, updated_at = NOW() WHERE id = $2', [sumDue, clientId]);
    return sumDue;
  }

  formatClient(row) {
    if (!row) return null;
    return {
      id: row.id,
      businessId: row.business_id,
      name: row.name,
      companyName: row.company_name || row.company || '',
      email: row.email || '',
      phone: row.phone || '',
      whatsappNumber: row.whatsapp_number || row.phone || '',
      billingAddress: row.billing_address || '',
      shippingAddress: row.shipping_address || '',
      taxId: row.tax_id || '',
      notes: row.notes || '',
      status: row.status || 'active',
      outstandingBalance: Number(row.live_balance !== undefined ? row.live_balance : row.outstanding_balance) || 0,
      totalInvoices: Number(row.total_invoices) || 0,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }
}

module.exports = new ClientService();
