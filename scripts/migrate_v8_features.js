/**
 * StashBook Enterprise v8.0 Database Migration
 * - Adds approval_status to businesses table (marks existing as approved)
 * - Creates business_approval_tokens table for secure single-use email approval
 * - Adds roll_length, secondary_unit, secondary_selling_price to products
 * - Creates product_rolls table for individual roll metre balance tracking
 * - Creates roll_deductions table for roll deduction audit history
 * - Creates automatic_stock_alerts_log table for WhatsApp CallMeBot deduplication
 */

const db = require('../backend/db');

async function runMigration() {
  console.log('🔄 Starting v8.0 Database Migrations...');

  await db.withTransaction(async (client) => {
    // 1. Businesses approval_status
    await client.query(`
      ALTER TABLE businesses ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'pending';
    `);
    // Ensure all existing businesses are marked approved so current users are not locked out
    await client.query(`
      UPDATE businesses SET approval_status = 'approved' WHERE approval_status IS NULL OR approval_status = 'pending';
    `);
    console.log('✅ businesses.approval_status column ready (existing businesses approved).');

    // 2. Business Approval Tokens
    await client.query(`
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
    console.log('✅ business_approval_tokens table ready.');

    // 3. Products Roll and Metre configuration
    await client.query(`
      ALTER TABLE products ADD COLUMN IF NOT EXISTS roll_length NUMERIC(15, 2) DEFAULT 90.00;
      ALTER TABLE products ADD COLUMN IF NOT EXISTS secondary_unit TEXT DEFAULT NULL;
      ALTER TABLE products ADD COLUMN IF NOT EXISTS secondary_selling_price NUMERIC(15, 2) DEFAULT NULL;
    `);
    console.log('✅ products roll configuration columns ready.');

    // 4. Product Rolls table
    await client.query(`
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
    console.log('✅ product_rolls table ready.');

    // 5. Roll Deductions ledger
    await client.query(`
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
      CREATE INDEX IF NOT EXISTS idx_roll_deductions_inv ON roll_deductions(invoice_id);
    `);
    console.log('✅ roll_deductions table ready.');

    // 6. Automatic Stock Alerts Log (Idempotency Ledger)
    await client.query(`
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
    console.log('✅ automatic_stock_alerts_log table ready.');
  });

  console.log('🎉 All v8.0 Database Migrations executed successfully.');
}

runMigration()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ Migration failed:', err);
    process.exit(1);
  });
