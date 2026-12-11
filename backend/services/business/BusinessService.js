/**
 * StashBook Business & Settings Service
 * Manages company profile, tax identifiers, bank details, and invoice defaults.
 */

const db = require('../../db');
const auditService = require('../audit/AuditService');

const DEFAULT_COMPANY = {
  id: 'default-biz',
  name: 'My Business',
  tagline: '',
  logoUrl: '',
  taxId: '',
  panNo: '',
  email: '',
  phone: '',
  address: '',
  website: '',
  currency: 'INR',
  currencySymbol: '₹',
  defaultTaxRate: 18.00,
  bankDetails: {
    bankName: '',
    accountName: '',
    accountNumber: '',
    ifscOrRouting: '',
    swiftCode: '',
    upiId: ''
  },
  invoiceNotesDefault: '1. Goods once sold will not be taken back except for manufacturing defects.\n2. Warranty, if any, is as per manufacturer terms.\n3. This is a computer generated invoice.',
  termsDefault: '1. Goods once sold will not be taken back except for manufacturing defects.\n2. Warranty, if any, is as per manufacturer terms.\n3. This is a computer generated invoice.'
};

class BusinessService {
  /**
   * Get business profile by ID
   */
  async getBusiness(id) {
    if (!id) return null;
    const res = await db.query('SELECT * FROM businesses WHERE id = $1', [id]);
    if (res.rows.length === 0) {
      if (id === 'biz-1789190880312') {
        await this.createOrSeedDefault(id);
        const reQuery = await db.query('SELECT * FROM businesses WHERE id = $1', [id]);
        return this.formatBusiness(reQuery.rows[0]);
      }
      return {
        id,
        name: 'My Business',
        tagline: '',
        logoUrl: '',
        taxId: '',
        panNo: '',
        email: '',
        phone: '',
        ownerWhatsapp: '',
        address: '',
        website: '',
        currency: 'INR',
        currencySymbol: '₹',
        defaultTaxRate: 18,
        bankDetails: {
          bankName: '',
          accountName: '',
          accountNumber: '',
          ifscOrRouting: '',
          upiId: ''
        },
        invoiceNotesDefault: '1. Goods once sold will not be taken back.\n2. This is a computer generated invoice.',
        termsDefault: '1. Goods once sold will not be taken back.\n2. This is a computer generated invoice.'
      };
    }
    return this.formatBusiness(res.rows[0]);
  }

  /**
   * Seed default business record
   */
  async createOrSeedDefault(id = 'biz-1789190880312') {
    const targetId = id || 'biz-1789190880312';
    await db.query(
      `INSERT INTO businesses
        (id, name, tagline, logo_url, tax_id, pan_no, email, phone, address, website, currency, currency_symbol, default_tax_rate, bank_details, invoice_notes_default, terms_default, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, NOW(), NOW())
       ON CONFLICT (id) DO NOTHING`,
      [
        targetId,
        DEFAULT_COMPANY.name,
        DEFAULT_COMPANY.tagline,
        DEFAULT_COMPANY.logoUrl,
        DEFAULT_COMPANY.taxId,
        DEFAULT_COMPANY.panNo,
        DEFAULT_COMPANY.email,
        DEFAULT_COMPANY.phone,
        DEFAULT_COMPANY.address,
        DEFAULT_COMPANY.website,
        DEFAULT_COMPANY.currency,
        DEFAULT_COMPANY.currencySymbol,
        DEFAULT_COMPANY.defaultTaxRate,
        JSON.stringify(DEFAULT_COMPANY.bankDetails),
        DEFAULT_COMPANY.invoiceNotesDefault,
        DEFAULT_COMPANY.termsDefault
      ]
    );
  }

  /**
   * Update business details
   */
  async updateBusiness(id = 'default-biz', updates = {}) {
    if (updates && updates.id && id && id !== 'default-biz' && updates.id !== 'default-biz' && updates.id !== id) {
      throw new Error(`Cross-tenant business profile update rejected (${updates.id} !== ${id})`);
    }
    const current = await this.getBusiness(id);
    let bankObj = typeof current.bankDetails === 'object' && current.bankDetails ? { ...current.bankDetails } : {};
    if (typeof updates.bankDetails === 'object' && updates.bankDetails) {
      bankObj = { ...bankObj, ...updates.bankDetails };
    }
    if (updates.upiId !== undefined) bankObj.upiId = updates.upiId;
    if (updates.ownerWhatsapp !== undefined) bankObj.ownerWhatsapp = updates.ownerWhatsapp;

    const updated = {
      name: updates.name !== undefined ? updates.name : current.name,
      tagline: updates.tagline !== undefined ? updates.tagline : current.tagline,
      logoUrl: (updates.logoUrl !== undefined && updates.logoUrl !== null)
        ? updates.logoUrl
        : ((updates.logo_url !== undefined && updates.logo_url !== null) ? updates.logo_url : current.logoUrl),
      taxId: updates.taxId !== undefined ? updates.taxId : current.taxId,
      panNo: updates.panNo !== undefined ? updates.panNo : current.panNo,
      email: updates.email !== undefined ? updates.email : current.email,
      phone: updates.phone !== undefined ? updates.phone : current.phone,
      address: updates.address !== undefined ? updates.address : current.address,
      website: updates.website !== undefined ? updates.website : current.website,
      currency: updates.currency !== undefined ? updates.currency : current.currency,
      currencySymbol: updates.currencySymbol !== undefined ? updates.currencySymbol : current.currencySymbol,
      defaultTaxRate: updates.defaultTaxRate !== undefined ? Number(updates.defaultTaxRate) : current.defaultTaxRate,
      bankDetails: bankObj,
      invoiceNotesDefault: updates.invoiceNotesDefault !== undefined ? updates.invoiceNotesDefault : current.invoiceNotesDefault,
      termsDefault: updates.termsDefault !== undefined ? updates.termsDefault : current.termsDefault
    };

    const res = await db.query(
      `UPDATE businesses SET
        name = $2, tagline = $3, logo_url = $4, tax_id = $5, pan_no = $6, email = $7, phone = $8,
        address = $9, website = $10, currency = $11, currency_symbol = $12, default_tax_rate = $13,
        bank_details = $14, invoice_notes_default = $15, terms_default = $16, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        id,
        updated.name,
        updated.tagline,
        updated.logoUrl,
        updated.taxId,
        updated.panNo,
        updated.email,
        updated.phone,
        updated.address,
        updated.website,
        updated.currency,
        updated.currencySymbol,
        updated.defaultTaxRate,
        JSON.stringify(updated.bankDetails),
        updated.invoiceNotesDefault,
        updated.termsDefault
      ]
    );

    await auditService.logAction(id, 'user', 'UPDATE', 'BUSINESS_PROFILE', id, { updatedFields: Object.keys(updates) });

    return this.formatBusiness(res.rows[0]);
  }

  /**
   * Helper to format DB row for frontend consumption (camelCase)
   */
  formatBusiness(row) {
    if (!row) return null;
    let bank = row.bank_details;
    if (typeof bank === 'string') {
      try { bank = JSON.parse(bank); } catch (_) { bank = {}; }
    }
    bank = bank || {};
    return {
      id: row.id,
      name: row.name,
      tagline: row.tagline || '',
      logoUrl: row.logo_url || '',
      taxId: row.tax_id || '',
      panNo: row.pan_no || '',
      email: row.email || '',
      phone: row.phone || '',
      ownerWhatsapp: (bank.ownerWhatsapp !== undefined && bank.ownerWhatsapp !== null && bank.ownerWhatsapp !== '') ? bank.ownerWhatsapp : (row.phone || ''),
      address: row.address || '',
      website: row.website || '',
      currency: row.currency || 'INR',
      currencySymbol: row.currency_symbol || (row.currency === 'USD' ? '$' : '₹'),
      defaultTaxRate: Number(row.default_tax_rate) || 18,
      bankDetails: {
        ...bank,
        upiId: (bank.upiId !== undefined && bank.upiId !== null && bank.upiId !== '') ? bank.upiId : '',
        ownerWhatsapp: (bank.ownerWhatsapp !== undefined && bank.ownerWhatsapp !== null && bank.ownerWhatsapp !== '') ? bank.ownerWhatsapp : (row.phone || '')
      },
      invoiceNotesDefault: row.invoice_notes_default || '',
      termsDefault: row.terms_default || '',
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }
}

module.exports = new BusinessService();
