/**
 * StashBook PostgreSQL Migration & Legacy Data Importer
 * Idempotent: safe to run multiple times without duplicating data.
 * Backs up data/store.json and imports all legacy entities into PostgreSQL.
 */

const fs = require('fs');
const path = require('path');
const db = require('./index');

const ROOT_DIR = path.resolve(__dirname, '..', '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');
const SCHEMA_PATH = path.join(__dirname, 'schema.sql');

/**
 * 1. Ensure Schema is Created
 */
async function runSchemaMigrations() {
  console.log('🔄 Applying PostgreSQL schema migrations...');
  const schemaSql = fs.readFileSync(SCHEMA_PATH, 'utf8');
  await db.query(schemaSql);

  // Performance & feature migration: location column and product indexes for 2,000+ items
  try {
    await db.query(`ALTER TABLE products ADD COLUMN IF NOT EXISTS location TEXT DEFAULT 'Main Shop'`);
    await db.query(`CREATE INDEX IF NOT EXISTS idx_products_location ON products(business_id, location)`);
    await db.query(`CREATE INDEX IF NOT EXISTS idx_products_stock ON products(business_id, stock_quantity)`);
    await db.query(`CREATE INDEX IF NOT EXISTS idx_products_name ON products(business_id, name)`);

    // v8.0 Enterprise Migrations
    await db.query(`ALTER TABLE businesses ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'pending'`);
    await db.query(`
      CREATE TABLE IF NOT EXISTS business_approval_tokens (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
        user_id TEXT,
        token_hash TEXT NOT NULL UNIQUE,
        action TEXT NOT NULL CHECK (action IN ('approve', 'reject')),
        expires_at TIMESTAMPTZ NOT NULL,
        used_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_approval_tokens_hash ON business_approval_tokens(token_hash);
      CREATE INDEX IF NOT EXISTS idx_approval_tokens_biz ON business_approval_tokens(business_id);
    `);
    await db.query(`
      ALTER TABLE products ADD COLUMN IF NOT EXISTS roll_length NUMERIC(15, 2) DEFAULT 90.00;
      ALTER TABLE products ADD COLUMN IF NOT EXISTS secondary_unit TEXT DEFAULT NULL;
      ALTER TABLE products ADD COLUMN IF NOT EXISTS secondary_selling_price NUMERIC(15, 2) DEFAULT NULL;
    `);
    await db.query(`
      CREATE TABLE IF NOT EXISTS product_rolls (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
        product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        roll_number INT NOT NULL,
        initial_length NUMERIC(15, 2) NOT NULL DEFAULT 90.00,
        remaining_length NUMERIC(15, 2) NOT NULL DEFAULT 90.00,
        is_empty BOOLEAN NOT NULL DEFAULT false,
        status TEXT NOT NULL DEFAULT 'full',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT uq_product_roll UNIQUE (product_id, roll_number)
      );
      CREATE INDEX IF NOT EXISTS idx_prod_rolls_prod ON product_rolls(product_id);
      CREATE INDEX IF NOT EXISTS idx_prod_rolls_status ON product_rolls(product_id, status);
    `);
    await db.query(`
      CREATE TABLE IF NOT EXISTS roll_deductions (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
        product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        roll_id TEXT NOT NULL REFERENCES product_rolls(id) ON DELETE CASCADE,
        roll_number INT NOT NULL,
        invoice_id TEXT REFERENCES invoices(id) ON DELETE SET NULL,
        invoice_number TEXT,
        metres_deducted NUMERIC(15, 2) NOT NULL,
        previous_length NUMERIC(15, 2) NOT NULL,
        resulting_length NUMERIC(15, 2) NOT NULL,
        notes TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_roll_deductions_prod ON roll_deductions(product_id);
      CREATE INDEX IF NOT EXISTS idx_roll_deductions_roll ON roll_deductions(roll_id);
    `);
    await db.query(`
      CREATE TABLE IF NOT EXISTS automatic_stock_alerts_log (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
        invoice_id TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
        product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        phone TEXT NOT NULL,
        stock_quantity NUMERIC(15, 2) NOT NULL,
        threshold NUMERIC(15, 2) NOT NULL,
        status TEXT NOT NULL DEFAULT 'sent',
        provider_response JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT uq_inv_prod_alert UNIQUE (invoice_id, product_id)
      );
      CREATE INDEX IF NOT EXISTS idx_auto_alerts_inv ON automatic_stock_alerts_log(invoice_id);
    `);
  } catch (_) {}

  console.log('✅ PostgreSQL schema migrations applied successfully.');
}

/**
 * Ensure default business exists in businesses table
 */
async function ensureDefaultBusiness(bizId = 'default-biz') {
  await db.query(
    `INSERT INTO businesses 
      (id, name, tagline, logo_url, tax_id, pan_no, email, phone, address, website, currency, currency_symbol, default_tax_rate, bank_details, invoice_notes_default, terms_default, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, NOW(), NOW())
     ON CONFLICT (id) DO NOTHING`,
    [
      bizId,
      'ROYAL SPARES',
      'AC & Refrigeration Spares',
      '',
      '33AABCR1234F1Z5',
      'AABCR1234F',
      'royalspares.mkg@gmail.com',
      '+91 63742 08218',
      '240/1, M K P Nagar, Palayamkottai, Tirunelveli, Tamil Nadu - 627002',
      '',
      'INR',
      '₹',
      18.00,
      JSON.stringify({
        bankName: 'State Bank of India',
        accountName: 'ROYAL SPARES',
        accountNumber: '38927401928',
        ifscOrRouting: 'SBIN0001234',
        swiftCode: '',
        upiId: '6374208218@upi'
      }),
      '1. Goods once sold will not be taken back except for manufacturing defects.\n2. Warranty, if any, is as per manufacturer terms.\n3. This is a computer generated invoice.',
      '1. Goods once sold will not be taken back except for manufacturing defects.\n2. Warranty, if any, is as per manufacturer terms.\n3. This is a computer generated invoice.'
    ]
  );
}

/**
 * Ensure default gateway configurations exist (Razorpay & Cashfree)
 */
async function ensureDefaultGatewayConfigurations(bizId = 'default-biz') {
  const config = require('../config');

  await db.query(
    `INSERT INTO gateway_configurations 
      (id, business_id, name, enabled, is_default, mode, key_id, key_secret, webhook_url, webhook_secret, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW(), NOW())
     ON CONFLICT (id) DO NOTHING`,
    [
      'razorpay',
      bizId,
      'Razorpay',
      config.razorpay.isConfigured(),
      true,
      config.razorpay.mode || 'test',
      config.razorpay.keyId || '',
      config.razorpay.keySecret || '',
      '/api/webhooks/razorpay',
      config.razorpay.webhookSecret || '',
      config.razorpay.isConfigured() ? 'connected' : 'disconnected'
    ]
  );

  await db.query(
    `INSERT INTO gateway_configurations 
      (id, business_id, name, enabled, is_default, mode, key_id, key_secret, webhook_url, webhook_secret, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW(), NOW())
     ON CONFLICT (id) DO NOTHING`,
    [
      'cashfree',
      bizId,
      'Cashfree Payments',
      config.cashfree.isConfigured(),
      false,
      config.cashfree.env || 'sandbox',
      config.cashfree.appId || '',
      config.cashfree.secretKey || '',
      '/api/webhooks/cashfree',
      config.cashfree.webhookSecret || '',
      config.cashfree.isConfigured() ? 'connected' : 'disconnected'
    ]
  );
}

/**
 * 2. Back up legacy store.json
 */
function backupStoreJson() {
  if (!fs.existsSync(STORE_PATH)) {
    console.log('ℹ️  No data/store.json found to back up.');
    return null;
  }
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(DATA_DIR, `store.backup.${timestamp}.json`);
  fs.copyFileSync(STORE_PATH, backupPath);
  console.log(`📦 Created backup of legacy store.json at: ${backupPath}`);
  return backupPath;
}

/**
 * 3. Migrate data/store.json into PostgreSQL
 */
async function migrateStoreJson() {
  if (!fs.existsSync(STORE_PATH)) return;

  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const store = JSON.parse(raw);

    // Migrate transactions
    if (Array.isArray(store.transactions) && store.transactions.length > 0) {
      console.log(`Migrating ${store.transactions.length} payment transactions...`);
      for (const txn of store.transactions) {
        let validInvoiceId = null;
        if (txn.invoiceId) {
          const invCheck = await db.query('SELECT id FROM invoices WHERE id = $1', [txn.invoiceId]);
          if (invCheck.rows.length > 0) validInvoiceId = txn.invoiceId;
        }

        await db.query(
          `INSERT INTO payment_transactions 
            (id, business_id, invoice_id, invoice_number, amount, currency, gateway, status, order_id, payment_id, method, customer, link_id, metadata, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
           ON CONFLICT (id) DO NOTHING`,
          [
            txn.id,
            txn.businessId || 'default-biz',
            validInvoiceId,
            txn.invoiceNumber || null,
            txn.amount || 0,
            txn.currency || 'INR',
            txn.gateway || 'razorpay',
            txn.status || 'pending',
            txn.orderId || null,
            txn.paymentId || null,
            txn.method || 'Online',
            txn.customer ? JSON.stringify(txn.customer) : null,
            txn.linkId || null,
            txn.metadata ? JSON.stringify(txn.metadata) : null,
            txn.createdAt || new Date(),
            txn.updatedAt || new Date()
          ]
        );
      }
    }

    // Migrate processed webhooks
    if (Array.isArray(store.processedWebhooks) && store.processedWebhooks.length > 0) {
      console.log(`Migrating ${store.processedWebhooks.length} processed webhooks...`);
      for (const wh of store.processedWebhooks) {
        await db.query(
          `INSERT INTO processed_webhooks (event_id, gateway, event_type, details, processed_at)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (event_id) DO NOTHING`,
          [
            wh.eventId,
            wh.details && wh.details.gateway ? wh.details.gateway : 'webhook',
            wh.details && wh.details.eventType ? wh.details.eventType : null,
            wh.details ? JSON.stringify(wh.details) : null,
            wh.processedAt || new Date()
          ]
        );
      }
    }

    // Migrate communications
    if (Array.isArray(store.communications) && store.communications.length > 0) {
      console.log(`Migrating ${store.communications.length} communications...`);
      for (const comm of store.communications) {
        await db.query(
          `INSERT INTO communications (id, timestamp, channel, type, recipient, status, reference_id, details, provider_response)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           ON CONFLICT (id) DO NOTHING`,
          [
            comm.id,
            comm.timestamp || new Date(),
            comm.channel || 'whatsapp',
            comm.type || 'message',
            comm.recipient || '',
            comm.status || 'delivered',
            comm.referenceId || null,
            comm.details || '',
            comm.providerResponse ? JSON.stringify(comm.providerResponse) : null
          ]
        );
      }
    }

    console.log('✅ store.json records successfully migrated to PostgreSQL.');
  } catch (err) {
    console.error('Error migrating store.json:', err);
    throw err;
  }
}

/**
 * 4. Safe, Idempotent Import of stashbook_enterprise_data_v2
 * @param {Object} stateData 
 */
async function importLegacyState(stateData) {
  if (!stateData) throw new Error('No state data provided for import.');

  return await db.withTransaction(async (client) => {
    // 1. Business / Company
    const comp = stateData.company || {};
    const bizId = comp.id || 'default-biz';
    await client.query(
      `INSERT INTO businesses 
        (id, name, tagline, logo_url, tax_id, pan_no, email, phone, address, website, currency, currency_symbol, default_tax_rate, bank_details, invoice_notes_default, terms_default, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, NOW())
       ON CONFLICT (id) DO UPDATE SET
        name = EXCLUDED.name,
        tagline = EXCLUDED.tagline,
        logo_url = EXCLUDED.logo_url,
        tax_id = EXCLUDED.tax_id,
        pan_no = EXCLUDED.pan_no,
        email = EXCLUDED.email,
        phone = EXCLUDED.phone,
        address = EXCLUDED.address,
        website = EXCLUDED.website,
        currency = EXCLUDED.currency,
        currency_symbol = EXCLUDED.currency_symbol,
        default_tax_rate = EXCLUDED.default_tax_rate,
        bank_details = EXCLUDED.bank_details,
        invoice_notes_default = EXCLUDED.invoice_notes_default,
        terms_default = EXCLUDED.terms_default,
        updated_at = NOW()`,
      [
        bizId,
        comp.name || 'StashBook Technologies Inc.',
        comp.tagline || '',
        comp.logoUrl || '',
        comp.taxId || '',
        comp.panNo || '',
        comp.email || '',
        comp.phone || '',
        comp.address || '',
        comp.website || '',
        comp.currency || 'USD',
        comp.currencySymbol || '$',
        Number(comp.defaultTaxRate) || 18.00,
        comp.bankDetails ? JSON.stringify(comp.bankDetails) : null,
        comp.invoiceNotesDefault || '',
        comp.termsDefault || ''
      ]
    );

    // 2. Clients
    if (Array.isArray(stateData.clients)) {
      for (const cli of stateData.clients) {
        if (!cli.id || !cli.name) continue;
        await client.query(
          `INSERT INTO clients 
            (id, business_id, name, company_name, email, phone, whatsapp_number, billing_address, shipping_address, tax_id, notes, status, outstanding_balance, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NOW())
           ON CONFLICT (id) DO UPDATE SET
            name = EXCLUDED.name,
            company_name = EXCLUDED.company_name,
            email = EXCLUDED.email,
            phone = EXCLUDED.phone,
            whatsapp_number = EXCLUDED.whatsapp_number,
            billing_address = EXCLUDED.billing_address,
            shipping_address = EXCLUDED.shipping_address,
            tax_id = EXCLUDED.tax_id,
            notes = EXCLUDED.notes,
            status = EXCLUDED.status,
            outstanding_balance = EXCLUDED.outstanding_balance,
            updated_at = NOW()`,
          [
            cli.id,
            bizId,
            cli.name,
            cli.companyName || cli.company || null,
            cli.email || null,
            cli.phone || null,
            cli.whatsappNumber || cli.phone || null,
            cli.billingAddress || cli.address || null,
            cli.shippingAddress || null,
            cli.taxId || cli.gstin || null,
            cli.notes || null,
            cli.status || 'active',
            Number(cli.outstandingBalance) || 0.00
          ]
        );
      }
    }

    // 3. Vendors
    if (Array.isArray(stateData.vendors)) {
      for (const ven of stateData.vendors) {
        if (!ven.id || !ven.name) continue;
        await client.query(
          `INSERT INTO vendors
            (id, business_id, name, company_name, email, phone, tax_id, address, status, outstanding_balance, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
           ON CONFLICT (id) DO UPDATE SET
            name = EXCLUDED.name,
            company_name = EXCLUDED.company_name,
            email = EXCLUDED.email,
            phone = EXCLUDED.phone,
            tax_id = EXCLUDED.tax_id,
            address = EXCLUDED.address,
            status = EXCLUDED.status,
            outstanding_balance = EXCLUDED.outstanding_balance,
            updated_at = NOW()`,
          [
            ven.id,
            bizId,
            ven.name,
            ven.companyName || ven.company || null,
            ven.email || null,
            ven.phone || null,
            ven.taxId || null,
            ven.address || null,
            ven.status || 'active',
            Number(ven.outstandingBalance) || 0.00
          ]
        );
      }
    }

    // 4. Products / Items
    if (Array.isArray(stateData.items)) {
      for (const item of stateData.items) {
        if (!item.id || !item.name) continue;
        await client.query(
          `INSERT INTO products
            (id, business_id, name, sku, hsn_sac, type, selling_price, purchase_price, stock_quantity, min_stock_level, unit, category, is_active, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NOW())
           ON CONFLICT (id) DO UPDATE SET
            name = EXCLUDED.name,
            sku = EXCLUDED.sku,
            hsn_sac = EXCLUDED.hsn_sac,
            type = EXCLUDED.type,
            selling_price = EXCLUDED.selling_price,
            purchase_price = EXCLUDED.purchase_price,
            stock_quantity = EXCLUDED.stock_quantity,
            min_stock_level = EXCLUDED.min_stock_level,
            unit = EXCLUDED.unit,
            category = EXCLUDED.category,
            is_active = EXCLUDED.is_active,
            updated_at = NOW()`,
          [
            item.id,
            bizId,
            item.name,
            item.sku || null,
            item.hsnSac || item.hsn || null,
            item.type || 'GOODS',
            Number(item.sellingPrice || item.price || 0),
            Number(item.purchasePrice || 0),
            Number(item.stockQuantity || item.stock || 0),
            Number(item.minStockLevel || 5),
            item.unit || 'pcs',
            item.category || null,
            item.isActive !== false
          ]
        );
      }
    }

    // 5. Invoices & Items
    if (Array.isArray(stateData.invoices)) {
      for (const inv of stateData.invoices) {
        if (!inv.id || !inv.invoiceNumber) continue;
        const dupCheck = await client.query('SELECT id FROM invoices WHERE invoice_number = $1', [inv.invoiceNumber]);
        if (dupCheck.rows.length > 0 && dupCheck.rows[0].id !== inv.id) {
          inv.id = dupCheck.rows[0].id;
        }
        await client.query(
          `INSERT INTO invoices
            (id, business_id, client_id, client_name, invoice_number, date_issued, due_date, currency, subtotal, discount_percent, discount_amount, tax_rate, tax_amount, tax_breakdown, total_amount, amount_paid, balance_due, status, payment_mode, notes, terms, quotation_id, quotation_number, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, NOW())
           ON CONFLICT (id) DO UPDATE SET
            client_id = EXCLUDED.client_id,
            client_name = EXCLUDED.client_name,
            invoice_number = EXCLUDED.invoice_number,
            date_issued = EXCLUDED.date_issued,
            due_date = EXCLUDED.due_date,
            currency = EXCLUDED.currency,
            subtotal = EXCLUDED.subtotal,
            discount_percent = EXCLUDED.discount_percent,
            discount_amount = EXCLUDED.discount_amount,
            tax_rate = EXCLUDED.tax_rate,
            tax_amount = EXCLUDED.tax_amount,
            tax_breakdown = EXCLUDED.tax_breakdown,
            total_amount = EXCLUDED.total_amount,
            amount_paid = EXCLUDED.amount_paid,
            balance_due = EXCLUDED.balance_due,
            status = EXCLUDED.status,
            payment_mode = EXCLUDED.payment_mode,
            notes = EXCLUDED.notes,
            terms = EXCLUDED.terms,
            updated_at = NOW()`,
          [
            inv.id,
            bizId,
            inv.clientId || null,
            inv.clientName || null,
            inv.invoiceNumber,
            inv.dateIssued || new Date().toISOString().split('T')[0],
            inv.dueDate || null,
            inv.currency || comp.currency || 'USD',
            Number(inv.subtotal || 0),
            Number(inv.discountPercent || 0),
            Number(inv.discountAmount || 0),
            Number(inv.taxRate || 18),
            Number(inv.taxAmount || 0),
            inv.taxBreakdown ? JSON.stringify(inv.taxBreakdown) : null,
            Number(inv.totalAmount || 0),
            Number(inv.amountPaid || 0),
            Number(inv.balanceDue !== undefined ? inv.balanceDue : (inv.totalAmount - (inv.amountPaid || 0))),
            inv.status || 'pending',
            inv.paymentMode || null,
            inv.notes || null,
            inv.terms || null,
            inv.quotationId || null,
            inv.quotationNumber || null
          ]
        );

        // Delete existing items to replace cleanly
        await client.query('DELETE FROM invoice_items WHERE invoice_id = $1', [inv.id]);
        if (Array.isArray(inv.items)) {
          for (let i = 0; i < inv.items.length; i++) {
            const itm = inv.items[i];
            const itmId = `${inv.id}-itm-${i + 1}`;
            await client.query(
              `INSERT INTO invoice_items 
                (id, invoice_id, product_id, name, description, hsn_sac, quantity, unit, price, tax_rate, discount_percent, total, sort_order)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
              [
                itmId,
                inv.id,
                itm.productId || itm.id || null,
                itm.name || 'Item',
                itm.description || null,
                itm.hsnSac || null,
                Number(itm.quantity || 1),
                itm.unit || 'pcs',
                Number(itm.price || 0),
                Number(itm.taxRate || 18),
                Number(itm.discountPercent || 0),
                Number(itm.total || 0),
                i
              ]
            );
          }
        }
      }
    }

    // 6. Quotations & Items
    if (Array.isArray(stateData.estimates)) {
      for (const est of stateData.estimates) {
        if (!est.id || !est.estimateNumber) continue;
        await client.query(
          `INSERT INTO quotations
            (id, business_id, client_id, client_name, estimate_number, date_issued, valid_until, currency, subtotal, discount_percent, discount_amount, tax_rate, tax_amount, tax_breakdown, total_amount, status, converted_invoice_id, converted_invoice_number, converted_at, notes, terms, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, NOW())
           ON CONFLICT (id) DO UPDATE SET
            client_id = EXCLUDED.client_id,
            client_name = EXCLUDED.client_name,
            estimate_number = EXCLUDED.estimate_number,
            date_issued = EXCLUDED.date_issued,
            valid_until = EXCLUDED.valid_until,
            currency = EXCLUDED.currency,
            subtotal = EXCLUDED.subtotal,
            discount_percent = EXCLUDED.discount_percent,
            discount_amount = EXCLUDED.discount_amount,
            tax_rate = EXCLUDED.tax_rate,
            tax_amount = EXCLUDED.tax_amount,
            tax_breakdown = EXCLUDED.tax_breakdown,
            total_amount = EXCLUDED.total_amount,
            status = EXCLUDED.status,
            converted_invoice_id = EXCLUDED.converted_invoice_id,
            converted_invoice_number = EXCLUDED.converted_invoice_number,
            converted_at = EXCLUDED.converted_at,
            notes = EXCLUDED.notes,
            terms = EXCLUDED.terms,
            updated_at = NOW()`,
          [
            est.id,
            bizId,
            est.clientId || null,
            est.clientName || null,
            est.estimateNumber,
            est.dateIssued || new Date().toISOString().split('T')[0],
            est.validUntil || null,
            est.currency || comp.currency || 'USD',
            Number(est.subtotal || 0),
            Number(est.discountPercent || 0),
            Number(est.discountAmount || 0),
            Number(est.taxRate || 18),
            Number(est.taxAmount || 0),
            est.taxBreakdown ? JSON.stringify(est.taxBreakdown) : null,
            Number(est.totalAmount || 0),
            est.status || 'draft',
            est.convertedInvoiceId || null,
            est.convertedInvoiceNumber || null,
            est.convertedAt ? new Date(est.convertedAt) : null,
            est.notes || null,
            est.terms || null
          ]
        );

        await client.query('DELETE FROM quotation_items WHERE quotation_id = $1', [est.id]);
        if (Array.isArray(est.items)) {
          for (let i = 0; i < est.items.length; i++) {
            const itm = est.items[i];
            const itmId = `${est.id}-itm-${i + 1}`;
            await client.query(
              `INSERT INTO quotation_items 
                (id, quotation_id, product_id, name, description, hsn_sac, quantity, unit, price, tax_rate, discount_percent, total, sort_order)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
              [
                itmId,
                est.id,
                itm.productId || itm.id || null,
                itm.name || 'Item',
                itm.description || null,
                itm.hsnSac || null,
                Number(itm.quantity || 1),
                itm.unit || 'pcs',
                Number(itm.price || 0),
                Number(itm.taxRate || 18),
                Number(itm.discountPercent || 0),
                Number(itm.total || 0),
                i
              ]
            );
          }
        }
      }
    }

    // 7. Vendor Bills & Items
    if (Array.isArray(stateData.vendorBills)) {
      for (const bill of stateData.vendorBills) {
        if (!bill.id || !bill.billNumber) continue;
        await client.query(
          `INSERT INTO vendor_bills
            (id, business_id, vendor_id, vendor_name, bill_number, bill_date, due_date, currency, subtotal, tax_amount, total_amount, amount_paid, balance_due, status, category, notes, payment_mode, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, NOW())
           ON CONFLICT (id) DO UPDATE SET
            vendor_id = EXCLUDED.vendor_id,
            vendor_name = EXCLUDED.vendor_name,
            bill_number = EXCLUDED.bill_number,
            bill_date = EXCLUDED.bill_date,
            due_date = EXCLUDED.due_date,
            currency = EXCLUDED.currency,
            subtotal = EXCLUDED.subtotal,
            tax_amount = EXCLUDED.tax_amount,
            total_amount = EXCLUDED.total_amount,
            amount_paid = EXCLUDED.amount_paid,
            balance_due = EXCLUDED.balance_due,
            status = EXCLUDED.status,
            category = EXCLUDED.category,
            notes = EXCLUDED.notes,
            payment_mode = EXCLUDED.payment_mode,
            updated_at = NOW()`,
          [
            bill.id,
            bizId,
            bill.vendorId || null,
            bill.vendorName || null,
            bill.billNumber,
            bill.billDate || new Date().toISOString().split('T')[0],
            bill.dueDate || null,
            bill.currency || comp.currency || 'USD',
            Number(bill.subtotal || 0),
            Number(bill.taxAmount || 0),
            Number(bill.totalAmount || 0),
            Number(bill.amountPaid || 0),
            Number(bill.balanceDue !== undefined ? bill.balanceDue : (bill.totalAmount - (bill.amountPaid || 0))),
            bill.status || 'pending',
            bill.category || null,
            bill.notes || null,
            bill.paymentMode || null
          ]
        );

        await client.query('DELETE FROM vendor_bill_items WHERE vendor_bill_id = $1', [bill.id]);
        if (Array.isArray(bill.items)) {
          for (let i = 0; i < bill.items.length; i++) {
            const itm = bill.items[i];
            const itmId = `${bill.id}-itm-${i + 1}`;
            await client.query(
              `INSERT INTO vendor_bill_items 
                (id, vendor_bill_id, product_id, description, quantity, price, tax_rate, total, sort_order)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
              [
                itmId,
                bill.id,
                itm.productId || itm.id || null,
                itm.description || itm.name || 'Item',
                Number(itm.quantity || 1),
                Number(itm.price || 0),
                Number(itm.taxRate || 18),
                Number(itm.total || 0),
                i
              ]
            );
          }
        }
      }
    }

    // 8. Expenses
    if (Array.isArray(stateData.expenses)) {
      for (const exp of stateData.expenses) {
        if (!exp.id || !exp.expenseNumber) continue;
        await client.query(
          `INSERT INTO expenses
            (id, business_id, expense_number, date, amount, tax_amount, category, vendor_id, vendor_name, payment_mode, reference_number, description, status, receipt_url, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, NOW())
           ON CONFLICT (id) DO UPDATE SET
            date = EXCLUDED.date,
            amount = EXCLUDED.amount,
            tax_amount = EXCLUDED.tax_amount,
            category = EXCLUDED.category,
            vendor_id = EXCLUDED.vendor_id,
            vendor_name = EXCLUDED.vendor_name,
            payment_mode = EXCLUDED.payment_mode,
            reference_number = EXCLUDED.reference_number,
            description = EXCLUDED.description,
            status = EXCLUDED.status,
            receipt_url = EXCLUDED.receipt_url,
            updated_at = NOW()`,
          [
            exp.id,
            bizId,
            exp.expenseNumber,
            exp.date || new Date().toISOString().split('T')[0],
            Number(exp.amount || 0),
            Number(exp.taxAmount || 0),
            exp.category || 'General',
            exp.vendorId || null,
            exp.vendorName || null,
            exp.paymentMode || 'Bank Transfer',
            exp.referenceNumber || null,
            exp.description || exp.notes || null,
            exp.status || 'paid',
            exp.receiptUrl || null
          ]
        );
      }
    }

    // 9. Payments
    if (Array.isArray(stateData.payments)) {
      for (const pmt of stateData.payments) {
        if (!pmt.id) continue;
        let invoiceId = pmt.invoiceId || (pmt.referenceType === 'invoice' ? pmt.referenceId : null);
        if (invoiceId) {
          const invChk = await client.query('SELECT id FROM invoices WHERE id = $1', [invoiceId]);
          if (invChk.rows.length === 0) {
            const invByNum = await client.query('SELECT id FROM invoices WHERE invoice_number = $1', [invoiceId]);
            invoiceId = invByNum.rows.length > 0 ? invByNum.rows[0].id : null;
          }
        }

        let vendorBillId = pmt.vendorBillId || (pmt.referenceType === 'vendor_bill' ? pmt.referenceId : null);
        if (vendorBillId) {
          const billChk = await client.query('SELECT id FROM vendor_bills WHERE id = $1', [vendorBillId]);
          if (billChk.rows.length === 0) {
            const billByNum = await client.query('SELECT id FROM vendor_bills WHERE bill_number = $1', [vendorBillId]);
            vendorBillId = billByNum.rows.length > 0 ? billByNum.rows[0].id : null;
          }
        }

        await client.query(
          `INSERT INTO payments
            (id, business_id, payment_number, reference_type, reference_id, reference_number, invoice_id, vendor_bill_id, client_or_vendor_id, client_or_vendor_name, amount, payment_date, payment_mode, transaction_ref, notes)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
           ON CONFLICT (id) DO NOTHING`,
          [
            pmt.id,
            bizId,
            pmt.paymentNumber || `REC-${Date.now()}`,
            pmt.referenceType || 'invoice',
            pmt.referenceId || null,
            pmt.referenceNumber || null,
            invoiceId,
            vendorBillId,
            pmt.clientOrVendorId || null,
            pmt.clientOrVendorName || null,
            Number(pmt.amount || 0),
            pmt.paymentDate || pmt.date || new Date().toISOString().split('T')[0],
            pmt.paymentMode || pmt.mode || 'Online',
            pmt.transactionRef || null,
            pmt.notes || null
          ]
        );
      }
    }

    // 10. Audit Log
    const counts = {
      clients: (stateData.clients || []).length,
      vendors: (stateData.vendors || []).length,
      items: (stateData.items || []).length,
      invoices: (stateData.invoices || []).length,
      estimates: (stateData.estimates || []).length,
      vendorBills: (stateData.vendorBills || []).length,
      expenses: (stateData.expenses || []).length,
      payments: (stateData.payments || []).length
    };

    await client.query(
      `INSERT INTO audit_logs (id, business_id, user_id, action, entity_type, entity_id, details)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        `audit-${Date.now()}`,
        bizId,
        'system-migration',
        'MIGRATE',
        'ENTERPRISE_STATE',
        bizId,
        JSON.stringify({ counts, timestamp: new Date().toISOString() })
      ]
    );

    return counts;
  });
}

/**
 * Main migration entrypoint
 */
async function runMigration() {
  try {
    console.log('🚀 Starting StashBook PostgreSQL Migration...');
    await runSchemaMigrations();
    await ensureDefaultBusiness();
    await ensureDefaultGatewayConfigurations();
    backupStoreJson();
    await migrateStoreJson();
    console.log('🎉 StashBook PostgreSQL Migration completed successfully!');
  } catch (err) {
    console.error('Migration failed:', err);
    process.exit(1);
  }
}

if (require.main === module) {
  runMigration().then(() => process.exit(0));
}

module.exports = {
  runSchemaMigrations,
  ensureDefaultBusiness,
  ensureDefaultGatewayConfigurations,
  backupStoreJson,
  migrateStoreJson,
  importLegacyState,
  runMigration
};
