/**
 * StashBook Payment Ledger Service
 * Unifies Inbound Invoice Receipts and Outbound Vendor Disbursements.
 */

const db = require('../../db');
const auditService = require('../audit/AuditService');

class PaymentLedgerService {
  /**
   * Get all payment records
   */
  async getAllPayments(businessId = 'default-biz') {
    const res = await db.query(
      `SELECT * FROM payments WHERE business_id = $1 ORDER BY payment_date DESC, created_at DESC`,
      [businessId]
    );
    return res.rows.map(row => this.formatPayment(row));
  }

  /**
   * Get payment by ID
   */
  async getPaymentById(id) {
    const res = await db.query('SELECT * FROM payments WHERE id = $1', [id]);
    if (res.rows.length === 0) return null;
    return this.formatPayment(res.rows[0]);
  }

  /**
   * Record a payment
   */
  async recordPayment(data, businessId = 'default-biz') {
    const id = data.id || `REC-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;

    let invoiceId = data.invoiceId || (data.referenceType === 'invoice' ? data.referenceId : null);
    if (invoiceId) {
      const invChk = await db.query('SELECT id FROM invoices WHERE id = $1', [invoiceId]);
      if (invChk.rows.length === 0) {
        const invByNum = await db.query('SELECT id FROM invoices WHERE invoice_number = $1', [invoiceId]);
        invoiceId = invByNum.rows.length > 0 ? invByNum.rows[0].id : null;
      }
    }

    let vendorBillId = data.vendorBillId || (data.referenceType === 'vendor_bill' ? data.referenceId : null);
    if (vendorBillId) {
      const billChk = await db.query('SELECT id FROM vendor_bills WHERE id = $1', [vendorBillId]);
      if (billChk.rows.length === 0) {
        const billByNum = await db.query('SELECT id FROM vendor_bills WHERE bill_number = $1', [vendorBillId]);
        vendorBillId = billByNum.rows.length > 0 ? billByNum.rows[0].id : null;
      }
    }

    // Ensure business exists to satisfy foreign key constraint
    await db.query(`
      INSERT INTO businesses (id, name, approval_status, created_at, updated_at)
      VALUES ($1, 'My Business', 'approved', NOW(), NOW())
      ON CONFLICT (id) DO NOTHING
    `, [businessId]).catch(() => {});

    const res = await db.query(
      `INSERT INTO payments
        (id, business_id, payment_number, reference_type, reference_id, reference_number,
         invoice_id, vendor_bill_id, client_or_vendor_id, client_or_vendor_name,
         amount, payment_date, payment_mode, transaction_ref, notes, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, NOW())
       RETURNING *`,
      [
        id,
        businessId,
        data.paymentNumber || `REC-${Date.now()}`,
        data.referenceType || 'invoice',
        data.referenceId || null,
        data.referenceNumber || null,
        invoiceId,
        vendorBillId,
        data.clientOrVendorId || null,
        data.clientOrVendorName || null,
        Number(data.amount || 0),
        data.paymentDate || new Date().toISOString().split('T')[0],
        data.paymentMode || 'Online',
        data.transactionRef || null,
        data.notes || null
      ]
    );

    await auditService.logAction(businessId, 'user', 'RECORD_PAYMENT', 'PAYMENT', id, {
      amount: data.amount,
      referenceType: data.referenceType,
      referenceNumber: data.referenceNumber
    });

    return this.formatPayment(res.rows[0]);
  }

  /**
   * Delete a payment record
   */
  async deletePayment(id) {
    const res = await db.query('SELECT * FROM payments WHERE id = $1', [id]);
    if (res.rows.length === 0) return false;
    await db.query('DELETE FROM payments WHERE id = $1', [id]);
    await auditService.logAction(res.rows[0].business_id || 'default-biz', 'user', 'DELETE', 'PAYMENT', id, {
      paymentNumber: res.rows[0].payment_number
    });
    return true;
  }

  formatPayment(row) {
    if (!row) return null;
    return {
      id: row.id,
      businessId: row.business_id,
      paymentNumber: row.payment_number,
      referenceType: row.reference_type,
      referenceId: row.reference_id,
      referenceNumber: row.reference_number,
      invoiceId: row.invoice_id,
      vendorBillId: row.vendor_bill_id,
      clientOrVendorId: row.client_or_vendor_id,
      clientId: row.client_or_vendor_id, // frontend Customer Ledger compatibility
      vendorId: row.client_or_vendor_id, // frontend Vendor Ledger compatibility
      clientOrVendorName: row.client_or_vendor_name || '',
      clientName: row.client_or_vendor_name || '', // frontend compatibility
      invoiceNumber: row.reference_number || '', // frontend compatibility
      amount: Number(row.amount) || 0,
      paymentDate: row.payment_date instanceof Date ? row.payment_date.toISOString().split('T')[0] : String(row.payment_date).split('T')[0],
      date: row.payment_date instanceof Date ? row.payment_date.toISOString().split('T')[0] : String(row.payment_date).split('T')[0], // frontend compatibility
      paymentMode: row.payment_mode || 'Online',
      mode: row.payment_mode || 'Online', // frontend compatibility
      transactionRef: row.transaction_ref || '',
      notes: row.notes || '',
      createdAt: row.created_at
    };
  }
}

module.exports = new PaymentLedgerService();
