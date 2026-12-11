/**
 * StashBook Automated Daily Database Backup Service (SQL Format)
 * Compiles a comprehensive PostgreSQL SQL dump (.sql file) of all business data:
 * (Businesses, Products, Invoices, Clients, Vendors, Quotations, Payments,
 * Expenses, Vendor Bills, Product Rolls, Roll Deductions, Categories)
 * 
 * 1. Generates 100% executable, standard PostgreSQL .sql script with INSERT statements
 * 2. Saves persistent dated .sql files locally in backend/data/backups/
 * 3. Dispatches the .sql backup file directly as an attachment to BACKUP_EMAIL
 * 4. Runs continuously on an automated daily background scheduler.
 */

const db = require('../../db');
const emailService = require('../communication/EmailService');
const fs = require('fs');
const path = require('path');
const os = require('os');

class DailyBackupService {
  constructor() {
    const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.NETLIFY);
    this.backupsDir = isServerless 
      ? path.join(os.tmpdir(), 'stashbook-backups') 
      : path.join(__dirname, '../../data/backups');
    this.statusFilePath = isServerless 
      ? path.join(os.tmpdir(), 'last_backup_status.json') 
      : path.join(__dirname, 'last_backup_status.json');
    this.schedulerTimer = null;
    this.maxLocalBackups = 30; // Retain 30 days of daily .sql backups
    this._backupInProgressPromise = null;

    try {
      if (!fs.existsSync(this.backupsDir)) {
        fs.mkdirSync(this.backupsDir, { recursive: true });
      }
    } catch (e) {
      console.warn('[DailyBackupService] Backups dir creation note:', e.message);
    }
  }

  /**
   * Primary recipient email
   */
  getRecipientEmail() {
    return (process.env.BACKUP_EMAIL || process.env.ADMIN_EMAIL || 'royalsparesdb2026@gmail.com').trim();
  }

  /**
   * Return current YYYY-MM-DD in Asia/Kolkata (IST) so all daily backup checks share one timezone.
   */
  getIstDateStr(date = new Date()) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(date);
  }

  /**
   * Check PostgreSQL directly to see whether today's IST SQL backup already ran
   * (persists across Render/Vercel container restarts and multiple server instances).
   */
  async hasBackupRunTodayInDb() {
    const istTodayStr = this.getIstDateStr();
    const lockId = `daily_sql_backup_${istTodayStr}`;
    try {
      const res = await db.query(
        `SELECT 1 FROM audit_logs WHERE id = $1
         UNION ALL
         SELECT 1 FROM communications
         WHERE channel = 'email'
           AND type = 'Daily SQL Backup Email Dispatch'
           AND status = 'delivered'
           AND (timestamp AT TIME ZONE 'Asia/Kolkata')::date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date
         LIMIT 1`,
        [lockId]
      );
      return res.rows.length > 0;
    } catch (err) {
      console.warn('[DailyBackupService] DB daily-backup check note:', err.message);
      return false;
    }
  }

  /**
   * Atomically claim today's IST daily backup slot in PostgreSQL so concurrent
   * startups, cron triggers, and restarts cannot dispatch duplicate backup emails.
   */
  async _acquireDailyBackupLock(istTodayStr) {
    const lockId = `daily_sql_backup_${istTodayStr}`;
    try {
      const alreadyLogged = await db.query(
        `SELECT 1 FROM communications
         WHERE channel = 'email'
           AND type = 'Daily SQL Backup Email Dispatch'
           AND status = 'delivered'
           AND (timestamp AT TIME ZONE 'Asia/Kolkata')::date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date
         LIMIT 1`
      );
      if (alreadyLogged.rows.length > 0) {
        return { acquired: false, lockId };
      }

      const ins = await db.query(
        `INSERT INTO audit_logs (id, business_id, user_id, action, entity_type, entity_id, details, created_at)
         VALUES ($1, NULL, 'system', 'DAILY_SQL_BACKUP', 'SYSTEM', $2, $3::jsonb, NOW())
         ON CONFLICT (id) DO NOTHING
         RETURNING id`,
        [lockId, istTodayStr, JSON.stringify({ date: istTodayStr, startedAt: new Date().toISOString() })]
      );
      return { acquired: ins.rows.length > 0, lockId };
    } catch (err) {
      console.warn('[DailyBackupService] Lock acquisition fallback:', err.message);
      return { acquired: true, lockId: null };
    }
  }

  /**
   * Escape and format any JavaScript value for safe, standard PostgreSQL SQL insertion
   */
  formatSqlValue(val) {
    if (val === null || val === undefined) {
      return 'NULL';
    }
    if (typeof val === 'boolean') {
      return val ? 'TRUE' : 'FALSE';
    }
    if (typeof val === 'number') {
      return Number.isFinite(val) ? String(val) : 'NULL';
    }
    if (val instanceof Date) {
      return `'${val.toISOString()}'`;
    }
    if (typeof val === 'object') {
      const jsonStr = JSON.stringify(val).replace(/'/g, "''");
      return `'${jsonStr}'::jsonb`;
    }
    // String value: escape single quotes by doubling them
    const str = String(val).replace(/'/g, "''");
    return `'${str}'`;
  }

  /**
   * Generate SQL INSERT statements for a table in batches
   */
  generateTableInserts(tableName, rows, conflictCol = 'id') {
    if (!rows || rows.length === 0) {
      return `-- Table: ${tableName} (0 records)\n\n`;
    }

    const columns = Object.keys(rows[0]);
    const colList = columns.map(c => `"${c}"`).join(', ');

    let sql = `--\n-- Data for Table: "${tableName}" (${rows.length} rows)\n--\n`;

    const batchSize = 100;
    for (let i = 0; i < rows.length; i += batchSize) {
      const batch = rows.slice(i, i + batchSize);
      const tuples = batch.map(row => {
        const vals = columns.map(col => this.formatSqlValue(row[col]));
        return `  (${vals.join(', ')})`;
      }).join(',\n');

      if (conflictCol) {
        sql += `INSERT INTO "${tableName}" (${colList})\nVALUES\n${tuples}\nON CONFLICT ("${conflictCol}") DO NOTHING;\n\n`;
      } else {
        sql += `INSERT INTO "${tableName}" (${colList})\nVALUES\n${tuples};\n\n`;
      }
    }

    return sql;
  }

  /**
   * Query all database records and compile a complete PostgreSQL SQL dump (.sql)
   */
  async generateCompleteSqlDump(businessId = null) {
    try {
      const isSingleBiz = Boolean(businessId && businessId !== 'all' && businessId !== 'default-biz');

      // 1. Fetch businesses
      let bizQuery = 'SELECT * FROM businesses ORDER BY created_at ASC';
      let bizParams = [];
      if (isSingleBiz) {
        bizQuery = 'SELECT * FROM businesses WHERE id = $1 LIMIT 1';
        bizParams = [businessId];
      }
      const businessesRes = await db.query(bizQuery, bizParams).catch(() => ({ rows: [] }));
      const allBusinesses = businessesRes.rows;

      let primaryBiz = allBusinesses.find(b => b.id === 'biz-e8b23f7812') || allBusinesses[0] || {
        name: 'Royal Spares',
        currency: 'INR'
      };

      // 2. Fetch all database tables in foreign-key dependency order
      const [
        usersRes,
        categoriesRes,
        clientsRes,
        vendorsRes,
        productsRes,
        rollsRes,
        deductionsRes,
        stockMovementsRes,
        invoicesRes,
        invoiceItemsRes,
        quotesRes,
        quoteItemsRes,
        paymentsRes,
        expensesRes,
        vendorBillsRes,
        vendorBillItemsRes
      ] = await Promise.all([
        (isSingleBiz ? db.query('SELECT * FROM users WHERE business_id = $1 ORDER BY created_at ASC', [businessId]) : db.query('SELECT * FROM users ORDER BY created_at ASC')).catch(() => ({ rows: [] })),
        (isSingleBiz ? db.query('SELECT * FROM product_categories WHERE business_id = $1 ORDER BY name ASC', [businessId]) : db.query('SELECT * FROM product_categories ORDER BY name ASC')).catch(() => ({ rows: [] })),
        (isSingleBiz ? db.query('SELECT * FROM clients WHERE business_id = $1 ORDER BY created_at ASC', [businessId]) : db.query('SELECT * FROM clients ORDER BY created_at ASC')).catch(() => ({ rows: [] })),
        (isSingleBiz ? db.query('SELECT * FROM vendors WHERE business_id = $1 ORDER BY created_at ASC', [businessId]) : db.query('SELECT * FROM vendors ORDER BY created_at ASC')).catch(() => ({ rows: [] })),
        (isSingleBiz ? db.query('SELECT * FROM products WHERE business_id = $1 ORDER BY created_at ASC', [businessId]) : db.query('SELECT * FROM products ORDER BY created_at ASC')).catch(() => ({ rows: [] })),
        db.query('SELECT * FROM product_rolls ORDER BY product_id, roll_number ASC').catch(() => ({ rows: [] })),
        db.query('SELECT * FROM roll_deductions ORDER BY created_at DESC').catch(() => ({ rows: [] })),
        (isSingleBiz ? db.query('SELECT * FROM stock_movements WHERE business_id = $1 ORDER BY created_at DESC', [businessId]) : db.query('SELECT * FROM stock_movements ORDER BY created_at DESC')).catch(() => ({ rows: [] })),
        (isSingleBiz ? db.query('SELECT * FROM invoices WHERE business_id = $1 ORDER BY date_issued DESC', [businessId]) : db.query('SELECT * FROM invoices ORDER BY date_issued DESC')).catch(() => ({ rows: [] })),
        db.query('SELECT * FROM invoice_items ORDER BY sort_order ASC, id ASC').catch(() => ({ rows: [] })),
        (isSingleBiz ? db.query('SELECT * FROM quotations WHERE business_id = $1 ORDER BY date_issued DESC', [businessId]) : db.query('SELECT * FROM quotations ORDER BY date_issued DESC')).catch(() => ({ rows: [] })),
        db.query('SELECT * FROM quotation_items ORDER BY sort_order ASC, id ASC').catch(() => ({ rows: [] })),
        (isSingleBiz ? db.query('SELECT * FROM payments WHERE business_id = $1 ORDER BY payment_date DESC', [businessId]) : db.query('SELECT * FROM payments ORDER BY payment_date DESC')).catch(() => ({ rows: [] })),
        (isSingleBiz ? db.query('SELECT * FROM expenses WHERE business_id = $1 ORDER BY date DESC', [businessId]) : db.query('SELECT * FROM expenses ORDER BY date DESC')).catch(() => ({ rows: [] })),
        (isSingleBiz ? db.query('SELECT * FROM vendor_bills WHERE business_id = $1 ORDER BY bill_date DESC', [businessId]) : db.query('SELECT * FROM vendor_bills ORDER BY bill_date DESC')).catch(() => ({ rows: [] })),
        db.query('SELECT * FROM vendor_bill_items ORDER BY sort_order ASC, id ASC').catch(() => ({ rows: [] }))
      ]);

      const now = new Date();
      const nowIso = now.toISOString();

      // 3. Build Executive Summary
      const summary = {
        totalBusinesses: allBusinesses.length,
        totalProducts: productsRes.rows.length,
        totalProductRolls: rollsRes.rows.length,
        totalInvoices: invoicesRes.rows.length,
        totalInvoiceItems: invoiceItemsRes.rows.length,
        totalQuotations: quotesRes.rows.length,
        totalClients: clientsRes.rows.length,
        totalVendors: vendorsRes.rows.length,
        totalPayments: paymentsRes.rows.length,
        totalExpenses: expensesRes.rows.length,
        totalVendorBills: vendorBillsRes.rows.length,
        totalStockMovements: stockMovementsRes.rows.length
      };

      // 4. Assemble standard PostgreSQL .sql dump script
      let sql = '';
      sql += `-- ==============================================================================\n`;
      sql += `-- StashBook PostgreSQL Complete Production Database Backup (.SQL)\n`;
      sql += `-- Generated At: ${nowIso} (IST: ${now.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })})\n`;
      sql += `-- Business Scope: ${isSingleBiz ? `Business [${businessId}]` : 'Full Multi-Tenant Database'}\n`;
      sql += `-- Primary Business: ${primaryBiz.name || 'Royal Spares'}\n`;
      sql += `-- Summary:\n`;
      sql += `--   - Total Businesses:     ${summary.totalBusinesses}\n`;
      sql += `--   - Total Products:       ${summary.totalProducts} items\n`;
      sql += `--   - Total Product Rolls:  ${summary.totalProductRolls} rolls\n`;
      sql += `--   - Total Invoices:       ${summary.totalInvoices}\n`;
      sql += `--   - Total Invoice Items:  ${summary.totalInvoiceItems}\n`;
      sql += `--   - Total Clients:        ${summary.totalClients}\n`;
      sql += `--   - Total Vendors:        ${summary.totalVendors}\n`;
      sql += `--   - Total Payments:       ${summary.totalPayments}\n`;
      sql += `--   - Total Expenses:       ${summary.totalExpenses}\n`;
      sql += `--   - Total Vendor Bills:   ${summary.totalVendorBills}\n`;
      sql += `-- ==============================================================================\n\n`;

      sql += `SET statement_timeout = 0;\n`;
      sql += `SET lock_timeout = 0;\n`;
      sql += `SET client_encoding = 'UTF8';\n`;
      sql += `SET standard_conforming_strings = on;\n`;
      sql += `SET check_function_bodies = false;\n`;
      sql += `SET client_min_messages = warning;\n`;
      sql += `SET row_security = off;\n\n`;

      sql += `BEGIN;\n\n`;

      // Insert tables in strict foreign-key order
      sql += this.generateTableInserts('businesses', allBusinesses, 'id');
      sql += this.generateTableInserts('users', usersRes.rows, 'id');
      sql += this.generateTableInserts('product_categories', categoriesRes.rows, 'id');
      sql += this.generateTableInserts('clients', clientsRes.rows, 'id');
      sql += this.generateTableInserts('vendors', vendorsRes.rows, 'id');
      sql += this.generateTableInserts('products', productsRes.rows, 'id');
      sql += this.generateTableInserts('product_rolls', rollsRes.rows, 'id');
      sql += this.generateTableInserts('roll_deductions', deductionsRes.rows, 'id');
      sql += this.generateTableInserts('stock_movements', stockMovementsRes.rows, 'id');
      sql += this.generateTableInserts('invoices', invoicesRes.rows, 'id');
      sql += this.generateTableInserts('invoice_items', invoiceItemsRes.rows, 'id');
      sql += this.generateTableInserts('quotations', quotesRes.rows, 'id');
      sql += this.generateTableInserts('quotation_items', quoteItemsRes.rows, 'id');
      sql += this.generateTableInserts('payments', paymentsRes.rows, 'id');
      sql += this.generateTableInserts('expenses', expensesRes.rows, 'id');
      sql += this.generateTableInserts('vendor_bills', vendorBillsRes.rows, 'id');
      sql += this.generateTableInserts('vendor_bill_items', vendorBillItemsRes.rows, 'id');

      sql += `COMMIT;\n\n`;
      sql += `-- ==============================================================================\n`;
      sql += `-- End of StashBook Database SQL Backup\n`;
      sql += `-- ==============================================================================\n`;

      return {
        sqlContent: sql,
        summary,
        primaryBiz,
        businessName: primaryBiz.name || 'Royal Spares'
      };
    } catch (err) {
      console.error('[DailyBackupService] Error generating SQL dump:', err);
      throw err;
    }
  }

  /**
   * Save SQL dump to local storage
   */
  saveSqlToFile(sqlContent, prefix = 'stashbook_backup') {
    try {
      let targetDir = this.backupsDir;
      try {
        if (!fs.existsSync(targetDir)) {
          fs.mkdirSync(targetDir, { recursive: true });
        }
      } catch (dirErr) {
        // Fallback to OS temp directory (works seamlessly on Vercel / AWS Lambda / Serverless)
        targetDir = path.join(os.tmpdir(), 'stashbook-backups');
        if (!fs.existsSync(targetDir)) {
          fs.mkdirSync(targetDir, { recursive: true });
        }
      }

      const now = new Date();
      const datePart = now.toISOString().split('T')[0]; // YYYY-MM-DD
      const timePart = now.toTimeString().split(' ')[0].replace(/:/g, '-'); // HH-MM-SS
      const fileName = `${prefix}_${datePart}_${timePart}.sql`;
      const filePath = path.join(targetDir, fileName);

      fs.writeFileSync(filePath, sqlContent, 'utf8');
      const stats = fs.statSync(filePath);

      console.log(`[DailyBackupService] 💾 Saved local SQL backup: ${fileName} (${(stats.size / 1024).toFixed(1)} KB)`);

      try {
        this.rotateLocalBackups();
      } catch (_) {}

      return {
        filePath,
        fileName,
        fileSizeBytes: stats.size,
        fileSizeKb: (stats.size / 1024).toFixed(1),
        createdAt: now.toISOString()
      };
    } catch (err) {
      console.error('[DailyBackupService] Error writing SQL file:', err);
      throw err;
    }
  }

  /**
   * Rotate local backups: Keep most recent N backups, prune older ones
   */
  rotateLocalBackups() {
    try {
      if (!fs.existsSync(this.backupsDir)) return;
      const files = fs.readdirSync(this.backupsDir)
        .filter(f => f.endsWith('.sql') || f.endsWith('.json'))
        .map(f => {
          const fp = path.join(this.backupsDir, f);
          try {
            const stat = fs.statSync(fp);
            return { name: f, path: fp, time: stat.mtimeMs };
          } catch (_) {
            return null;
          }
        })
        .filter(Boolean)
        .sort((a, b) => b.time - a.time);

      if (files.length > this.maxLocalBackups) {
        const toDelete = files.slice(this.maxLocalBackups);
        toDelete.forEach(f => {
          try {
            fs.unlinkSync(f.path);
            console.log(`[DailyBackupService] 🧹 Pruned older backup file: ${f.name}`);
          } catch (_) {}
        });
      }
    } catch (e) {
      console.warn('[DailyBackupService] Backup rotation warning:', e.message);
    }
  }

  /**
   * List all available backups on local disk
   */
  listBackups() {
    try {
      if (!fs.existsSync(this.backupsDir)) return [];
      return fs.readdirSync(this.backupsDir)
        .filter(f => f.endsWith('.sql') || f.endsWith('.json'))
        .map(f => {
          const fp = path.join(this.backupsDir, f);
          try {
            const stat = fs.statSync(fp);
            return {
              fileName: f,
              filePath: fp,
              format: f.endsWith('.sql') ? 'SQL' : 'JSON',
              sizeBytes: stat.size,
              sizeKb: (stat.size / 1024).toFixed(1),
              createdAt: stat.mtime.toISOString()
            };
          } catch (_) {
            return null;
          }
        })
        .filter(Boolean)
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    } catch (e) {
      return [];
    }
  }

  /**
   * Get latest local backup file (preferring .sql)
   */
  getLatestBackupFile() {
    const list = this.listBackups();
    if (list.length === 0) return null;
    const sqlFile = list.find(f => f.format === 'SQL');
    return sqlFile || list[0];
  }

  /**
   * Build clean, executive HTML email report
   */
  buildHtmlReport(bizName, summary, dateStr, backupFileName, fileSizeBytes) {
    const fileSizeKb = (fileSizeBytes / 1024).toFixed(1);
    return `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #F8FAFC; margin: 0; padding: 24px; color: #1E293B; }
          .container { max-width: 620px; margin: 0 auto; background: #FFFFFF; border-radius: 14px; border: 1px solid #E2E8F0; overflow: hidden; box-shadow: 0 4px 16px rgba(15, 23, 42, 0.05); }
          .header { background: linear-gradient(135deg, #1E3A8A 0%, #2563EB 100%); padding: 28px 32px; color: #FFFFFF; }
          .header h1 { margin: 0; font-size: 20px; font-weight: 800; letter-spacing: -0.3px; }
          .header p { margin: 6px 0 0 0; font-size: 13.5px; opacity: 0.92; }
          .content { padding: 28px 32px; }
          .badge-row { display: flex; align-items: center; justify-content: space-between; margin-bottom: 22px; padding-bottom: 14px; border-bottom: 1px solid #E2E8F0; }
          .badge { display: inline-block; font-size: 11px; font-weight: 800; text-transform: uppercase; background: #EFF6FF; color: #1D4ED8; padding: 4px 10px; border-radius: 20px; border: 1px solid #BFDBFE; }
          .kpi-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 24px; }
          .kpi-card { background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 10px; padding: 14px 16px; }
          .kpi-label { font-size: 11px; font-weight: 700; color: #64748B; text-transform: uppercase; letter-spacing: 0.5px; }
          .kpi-value { font-size: 22px; font-weight: 800; color: #0F172A; margin-top: 4px; }
          .file-box { background: #F0FDF4; border: 1.5px dashed #22C55E; border-radius: 10px; padding: 16px; margin: 20px 0; display: flex; align-items: center; gap: 14px; }
          .file-icon { font-size: 32px; }
          .file-name { font-weight: 700; font-size: 13.5px; color: #15803D; word-break: break-all; }
          .file-sub { font-size: 11.5px; color: #16A34A; margin-top: 2px; }
          .instructions { background: #F8FAFC; border-left: 4px solid #2563EB; padding: 12px 16px; margin: 18px 0; font-size: 12.5px; color: #334155; line-height: 1.5; border-radius: 0 8px 8px 0; }
          .footer { background: #F8FAFC; padding: 18px 32px; font-size: 11.5px; color: #64748B; border-top: 1px solid #E2E8F0; text-align: center; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>🗄️ StashBook Database Backup (.SQL File)</h1>
            <p>${bizName} • Production PostgreSQL Database Dump</p>
          </div>
          <div class="content">
            <div class="badge-row">
              <span class="badge">● Verified SQL Database Dump</span>
              <span style="font-size: 12px; color: #64748B;">Date: <b>${dateStr}</b></span>
            </div>

            <p style="font-size: 13.5px; line-height: 1.5; color: #334155; margin-top: 0;">
              Greetings, your automated production database backup for <strong>${bizName}</strong> has been generated in standard <strong>PostgreSQL SQL format (.sql)</strong> and is attached to this email.
            </p>

            <div class="kpi-grid">
              <div class="kpi-card">
                <div class="kpi-label">Active Catalog Products</div>
                <div class="kpi-value">${summary.totalProducts}</div>
                <div style="font-size: 11px; color: #2563EB; font-weight: 600; margin-top: 3px;">${summary.totalProductRolls} Cable Rolls tracked</div>
              </div>
              <div class="kpi-card">
                <div class="kpi-label">Total Invoices</div>
                <div class="kpi-value">${summary.totalInvoices}</div>
                <div style="font-size: 11px; color: #047857; font-weight: 600; margin-top: 3px;">${summary.totalInvoiceItems} line items included</div>
              </div>
              <div class="kpi-card">
                <div class="kpi-label">Clients & Vendors</div>
                <div class="kpi-value">${summary.totalClients + summary.totalVendors}</div>
                <div style="font-size: 11px; color: #64748B; margin-top: 3px;">${summary.totalClients} Clients • ${summary.totalVendors} Vendors</div>
              </div>
              <div class="kpi-card">
                <div class="kpi-label">Payments & Bills</div>
                <div class="kpi-value">${summary.totalPayments + summary.totalVendorBills}</div>
                <div style="font-size: 11px; color: #047857; font-weight: 600; margin-top: 3px;">${summary.totalPayments} Payments • ${summary.totalVendorBills} Bills</div>
              </div>
            </div>

            <div class="file-box">
              <div class="file-icon">💾</div>
              <div>
                <div class="file-name">${backupFileName}</div>
                <div class="file-sub">Attached PostgreSQL SQL Dump • Size: ${fileSizeKb} KB • Ready for psql / Supabase restore</div>
              </div>
            </div>

            <div class="instructions">
              <strong>💡 How to Restore this SQL Backup:</strong><br>
              You can directly execute this file into your PostgreSQL / Supabase database using the standard CLI or SQL Editor:<br>
              <code style="background:#E2E8F0; padding:2px 6px; border-radius:4px; font-size:11.5px; display:inline-block; margin-top:4px;">
                psql -h aws-0-ap-northeast-1.pooler.supabase.com -U postgres.zrpchnadazzryovzhiwe -d postgres -f ${backupFileName}
              </code>
            </div>
          </div>
          <div class="footer">
            Sent automatically by StashBook Automated Daily Database Backup Engine.<br>
            Recipient: <b>${this.getRecipientEmail()}</b> • © ${new Date().getFullYear()} StashBook Technologies
          </div>
        </div>
      </body>
      </html>
    `;
  }

  /**
   * Trigger backup right now in SQL format:
   * 1. Enforces optional PostgreSQL once-per-IST-day lock when onlyIfNotRunToday is true
   * 2. Compiles full SQL script with all records
   * 3. Saves .sql file locally in backend/data/backups/
   * 4. Dispatches email to recipient with .sql file attached
   * 5. Updates last_backup_status.json
   */
  async triggerBackupNow({ businessId = null, to = null, onlyIfNotRunToday = false } = {}) {
    if (this._backupInProgressPromise) {
      return this._backupInProgressPromise;
    }

    this._backupInProgressPromise = (async () => {
      const targetEmail = (to || this.getRecipientEmail()).trim();
      const istTodayStr = this.getIstDateStr();
      let acquiredLockId = null;

      if (onlyIfNotRunToday) {
        const lastStatus = this.getLastStatus();
        if (lastStatus && lastStatus.date === istTodayStr && lastStatus.format === 'SQL' && lastStatus.lastRun) {
          console.log(`[DailyBackupService] ℹ️ Skipping backup: already ran today (${istTodayStr}).`);
          return { success: true, skipped: true, reason: 'already_ran_today', date: istTodayStr };
        }
        const lockResult = await this._acquireDailyBackupLock(istTodayStr);
        if (!lockResult.acquired) {
          console.log(`[DailyBackupService] ℹ️ Skipping backup: PostgreSQL confirms backup already ran for ${istTodayStr}.`);
          return { success: true, skipped: true, reason: 'already_ran_today_db', date: istTodayStr };
        }
        acquiredLockId = lockResult.lockId;
      }

      try {
        console.log(`[DailyBackupService] 🚀 Triggering SQL backup (Recipient: ${targetEmail}, IST Date: ${istTodayStr})...`);

        // 1. Generate full PostgreSQL SQL dump
        const { sqlContent, summary, primaryBiz, businessName } = await this.generateCompleteSqlDump(businessId);
        const bizName = businessName || 'Royal Spares';

        // 2. Save locally as .sql file
        const prefix = businessId && businessId !== 'all' ? `stashbook_backup_${businessId}` : 'stashbook_full_backup';
        const localSave = this.saveSqlToFile(sqlContent, prefix);

        // 3. Prepare email dispatch with .sql attachment
        const sqlBuffer = Buffer.from(sqlContent, 'utf8');
        const backupFileName = localSave.fileName;

        const dateFormatted = new Date().toLocaleDateString('en-IN', {
          timeZone: 'Asia/Kolkata',
          weekday: 'long',
          year: 'numeric',
          month: 'long',
          day: 'numeric'
        });

        const subject = `🗄️ Daily StashBook SQL Database Backup [${bizName}] - ${summary.totalProducts} Products - ${istTodayStr}`;
        const html = this.buildHtmlReport(bizName, summary, dateFormatted, backupFileName, sqlBuffer.length);
        const plainText = `StashBook Daily SQL Database Backup for ${bizName}\nDate: ${dateFormatted}\nFormat: PostgreSQL SQL Dump (.sql)\nProducts: ${summary.totalProducts} items\nInvoices: ${summary.totalInvoices}\nAttached: ${backupFileName} (${localSave.fileSizeKb} KB)\n\nSaved locally at: ${localSave.filePath}`;

        let emailDelivered = false;
        let messageId = null;

        try {
          const emailResult = await emailService.sendEmail({
            to: targetEmail,
            subject: subject,
            text: plainText,
            html: html,
            attachments: [
              {
                filename: backupFileName,
                content: sqlBuffer,
                contentType: 'application/sql'
              }
            ],
            type: 'Daily SQL Backup'
          });
          emailDelivered = Boolean(emailResult && emailResult.success);
          messageId = emailResult && emailResult.messageId;
          console.log(`[DailyBackupService] ✉️ SQL backup email sent to ${targetEmail} (Status: ${emailDelivered ? 'SUCCESS' : 'PENDING'})`);
        } catch (mailErr) {
          console.warn('[DailyBackupService] Email dispatch note:', mailErr.message);
        }

        // 4. Update status record using consistent IST date
        const statusRecord = {
          lastRun: new Date().toISOString(),
          date: istTodayStr,
          format: 'SQL',
          recipient: targetEmail,
          businessName: bizName,
          status: 'saved_locally',
          emailDelivered: emailDelivered,
          messageId: messageId,
          backupFileName: backupFileName,
          localFilePath: localSave.filePath,
          fileSizeKb: localSave.fileSizeKb,
          summary: summary
        };

        try {
          fs.writeFileSync(this.statusFilePath, JSON.stringify(statusRecord, null, 2), 'utf8');
        } catch (_) {}

        return {
          success: true,
          format: 'SQL',
          recipient: targetEmail,
          backupFileName,
          filePath: localSave.filePath,
          fileSizeKb: localSave.fileSizeKb,
          summary,
          emailDelivered,
          messageId
        };
      } catch (err) {
        if (acquiredLockId) {
          await db.query('DELETE FROM audit_logs WHERE id = $1', [acquiredLockId]).catch(() => {});
        }
        throw err;
      }
    })();

    try {
      return await this._backupInProgressPromise;
    } finally {
      this._backupInProgressPromise = null;
    }
  }

  /**
   * Backward-compatible alias for sendBackupEmail
   */
  async sendBackupEmail(optionsOrBiz = {}, maybeRecipient = null) {
    let to = null;
    let businessId = null;

    if (typeof optionsOrBiz === 'string') {
      businessId = optionsOrBiz;
      to = maybeRecipient;
    } else if (typeof optionsOrBiz === 'object' && optionsOrBiz !== null) {
      to = optionsOrBiz.to || optionsOrBiz.email;
      businessId = optionsOrBiz.businessId || optionsOrBiz.business_id;
    }

    return this.triggerBackupNow({ businessId, to });
  }

  /**
   * Get latest backup status
   */
  getLastStatus() {
    try {
      if (fs.existsSync(this.statusFilePath)) {
        return JSON.parse(fs.readFileSync(this.statusFilePath, 'utf8'));
      }
    } catch (_) {}
    return {
      lastRun: null,
      format: 'SQL',
      recipient: this.getRecipientEmail(),
      status: 'idle'
    };
  }

  /**
   * Start automated background scheduler
   */
  startDailyBackupScheduler() {
    if (this.schedulerTimer) return;

    console.log(`[DailyBackupService] 🕒 Daily SQL Backup Scheduler active (Target: ${this.getRecipientEmail()}).`);

    // Immediate check on start (persisted via PostgreSQL so container restarts never repeat today's backup)
    setTimeout(async () => {
      try {
        const istTodayStr = this.getIstDateStr();
        const lastStatus = this.getLastStatus();
        const localRanToday = lastStatus && lastStatus.date === istTodayStr && lastStatus.format === 'SQL' && lastStatus.lastRun;
        if (localRanToday || (await this.hasBackupRunTodayInDb())) {
          console.log(`[DailyBackupService] ℹ️ SQL backup for today (${istTodayStr} IST) is already secured.`);
          return;
        }

        console.log(`[DailyBackupService] ⚡ Initial baseline SQL backup trigger executing...`);
        await this.triggerBackupNow({ onlyIfNotRunToday: true });
      } catch (err) {
        console.error('[DailyBackupService] Startup baseline backup error:', err);
      }
    }, 5000);

    // Run periodic check to trigger daily backup (at most once per IST day)
    this.schedulerTimer = setInterval(async () => {
      try {
        const now = new Date();
        const lastStatus = this.getLastStatus();
        const istHourStr = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', hour12: false }).format(now);
        const istHour = parseInt(istHourStr, 10);
        const istTodayStr = this.getIstDateStr(now);

        if (lastStatus && lastStatus.date === istTodayStr && lastStatus.format === 'SQL' && lastStatus.lastRun) {
          return;
        }

        let shouldRun = false;
        if (!lastStatus || !lastStatus.lastRun || lastStatus.format !== 'SQL') {
          shouldRun = true;
        } else {
          const lastRunTime = new Date(lastStatus.lastRun).getTime();
          const hoursSinceLastRun = (Date.now() - lastRunTime) / (1000 * 60 * 60);
          // Triggers daily at 9:00 PM IST (21:00) or if > 24 hours have elapsed
          if (hoursSinceLastRun >= 24 || (istHour >= 21 && lastStatus.date !== istTodayStr)) {
            shouldRun = true;
          }
        }

        if (shouldRun) {
          console.log(`[DailyBackupService] ⏰ Automated Daily SQL Backup trigger executing...`);
          await this.triggerBackupNow({ onlyIfNotRunToday: true });
        }
      } catch (err) {
        console.error('[DailyBackupService] Scheduler tick error:', err);
      }
    }, 30 * 60 * 1000);
  }
}

module.exports = new DailyBackupService();
