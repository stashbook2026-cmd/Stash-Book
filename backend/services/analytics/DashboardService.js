/**
 * StashBook Dashboard & Analytics Service
 * Real-time PostgreSQL aggregations for financial metrics, margins, and chart timeframes.
 */

const db = require('../../db');

class DashboardService {
  _formatDate(d) {
    if (!d) return '';
    if (typeof d === 'string') return d.split('T')[0];
    if (d instanceof Date) {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    }
    return String(d).split('T')[0];
  }

  /**
   * Compute comprehensive dashboard metrics directly in PostgreSQL
   */
  async getMetrics(businessId = 'default-biz') {
    // 1. Invoices Aggregation
    const invMetrics = await db.query(
      `SELECT
        COALESCE(SUM(amount_paid), 0.00) as total_revenue,
        COALESCE(SUM(total_amount), 0.00) as total_gross_sales,
        COALESCE(SUM(subtotal), 0.00) as total_net_sales,
        COALESCE(SUM(tax_amount), 0.00) as total_tax,
        COUNT(id) FILTER (WHERE status = 'paid') as cleared_count,
        COUNT(id) FILTER (WHERE status != 'cancelled') as total_invoices,
        COALESCE(SUM(balance_due) FILTER (WHERE status IN ('pending', 'partial', 'partially_paid', 'overdue')), 0.00) as outstanding_amount,
        COALESCE(SUM(balance_due) FILTER (WHERE status = 'overdue'), 0.00) as overdue_amount,
        COUNT(id) FILTER (WHERE status = 'draft') as count_draft,
        COUNT(id) FILTER (WHERE status = 'pending') as count_pending,
        COUNT(id) FILTER (WHERE status IN ('partial', 'partially_paid')) as count_partial,
        COUNT(id) FILTER (WHERE status = 'paid') as count_paid,
        COUNT(id) FILTER (WHERE status = 'overdue') as count_overdue
       FROM invoices
       WHERE business_id = $1 AND status != 'cancelled'`,
      [businessId]
    );

    const invRow = invMetrics.rows[0];
    const totalRevenue = Number(invRow.total_revenue) || 0;
    const totalGrossSales = Number(invRow.total_gross_sales) || 0;
    const totalNetSales = Number(invRow.total_net_sales) || 0;
    const totalTax = Number(invRow.total_tax) || 0;
    const clearedCount = Number(invRow.cleared_count) || 0;
    const totalInvoices = Number(invRow.total_invoices) || 0;
    const outstandingAmount = Number(invRow.outstanding_amount) || 0;
    const overdueAmount = Number(invRow.overdue_amount) || 0;

    // 2. Expenses Aggregation
    const expMetrics = await db.query(
      `SELECT COALESCE(SUM(amount), 0.00) as total_expenses FROM expenses WHERE business_id = $1`,
      [businessId]
    );
    const totalExpenses = Number(expMetrics.rows[0].total_expenses) || 0;

    // 3. Vendor Bills Aggregation
    const billMetrics = await db.query(
      `SELECT
        COALESCE(SUM(balance_due) FILTER (WHERE status != 'paid' AND status != 'cancelled'), 0.00) as total_payables,
        COUNT(id) FILTER (WHERE status IN ('pending', 'partial')) as pending_bills,
        COUNT(id) FILTER (WHERE status = 'overdue') as overdue_bills
       FROM vendor_bills
       WHERE business_id = $1 AND status != 'cancelled'`,
      [businessId]
    );
    const billRow = billMetrics.rows[0];
    const totalPayables = Number(billRow.total_payables) || 0;
    const pendingBills = Number(billRow.pending_bills) || 0;
    const overdueBills = Number(billRow.overdue_bills) || 0;

    // 4. Expenses by Category
    const expCatRes = await db.query(
      `SELECT category, COALESCE(SUM(amount), 0.00) as amount
       FROM expenses
       WHERE business_id = $1
       GROUP BY category
       ORDER BY amount DESC`,
      [businessId]
    );
    const expenseByCategory = {};
    expCatRes.rows.forEach(r => {
      expenseByCategory[r.category] = Number(r.amount);
    });

    // 5. Cost of Goods Sold (COGS) Aggregation
    const cogsRes = await db.query(
      `SELECT COALESCE(SUM(
        ii.quantity * 
        CASE 
          WHEN COALESCE(p.purchase_price, 0) > 0 THEN p.purchase_price
          ELSE (ii.price * 0.75)
        END *
        CASE
          WHEN LOWER(ii.unit) IN ('500 g (½ kg)', '500g', '0.5 kg', '1/2 kg') THEN 0.5
          WHEN LOWER(ii.unit) IN ('250 g (¼ kg)', '250g', '0.25 kg', '1/4 kg') THEN 0.25
          WHEN LOWER(ii.unit) IN ('750 g (¾ kg)', '750g', '0.75 kg', '3/4 kg') THEN 0.75
          WHEN LOWER(ii.unit) IN ('g', 'gram', 'grams') THEN 0.001
          WHEN LOWER(ii.unit) IN ('feet', 'ft') THEN 0.3048
          ELSE 1.0
        END
      ), 0.00) as total_cogs
      FROM invoice_items ii
      JOIN invoices i ON ii.invoice_id = i.id
      LEFT JOIN products p ON (ii.product_id = p.id OR LOWER(ii.name) = LOWER(p.name))
      WHERE i.business_id = $1 AND i.status != 'cancelled'`,
      [businessId]
    );
    const totalCogs = Number(cogsRes.rows[0]?.total_cogs) || 0;
    const totalOutlays = totalCogs > 0 ? (totalCogs + totalExpenses) : (totalExpenses + totalPayables);
    const effectiveSales = totalNetSales > 0 ? totalNetSales : totalRevenue;
    const netProfit = effectiveSales - totalOutlays;
    const grossMargin = effectiveSales > 0 ? Number(((netProfit / effectiveSales) * 100).toFixed(1)) : 0;

    return {
      totalRevenue,
      totalGrossSales,
      totalNetSales,
      totalTax,
      clearedCount,
      totalInvoices,
      outstandingAmount,
      overdueAmount,
      totalExpenses,
      totalCogs,
      netProfit,
      grossMargin,
      totalPayables,
      pendingBills,
      overdueBills,
      invoiceStatusCounts: {
        draft: Number(invRow.count_draft) || 0,
        pending: Number(invRow.count_pending) || 0,
        partial: Number(invRow.count_partial) || 0,
        paid: Number(invRow.count_paid) || 0,
        overdue: Number(invRow.count_overdue) || 0
      },
      expenseByCategory
    };
  }

  /**
   * Get period chart buckets directly from PostgreSQL
   */
  async getChartData(timeframe = '30D', businessId = 'default-biz') {
    const now = new Date();
    const buckets = [];

    if (timeframe === '7D') {
      for (let i = 6; i >= 0; i--) {
        const d = new Date(now);
        d.setDate(d.getDate() - i);
        const dateStr = d.toISOString().split('T')[0];
        buckets.push({
          label: d.toLocaleDateString('en-US', { weekday: 'short' }),
          dateStr,
          revenue: 0,
          purchases: 0,
          expenses: 0,
          profit: 0
        });
      }

      const revRes = await db.query(
        `SELECT date_issued, SUM(amount_paid) as rev 
         FROM invoices 
         WHERE business_id = $1 AND status IN ('paid', 'partial', 'partially_paid') AND date_issued >= $2
         GROUP BY date_issued`,
        [businessId, buckets[0].dateStr]
      );
      const pmtRes = await db.query(
        `SELECT payment_date, SUM(amount) as rev 
         FROM payments 
         WHERE business_id = $1 AND reference_type = 'invoice' AND payment_date >= $2
         GROUP BY payment_date`,
        [businessId, buckets[0].dateStr]
      );
      const purcRes = await db.query(
        `SELECT bill_date, SUM(total_amount) as purc
         FROM vendor_bills
         WHERE business_id = $1 AND bill_date >= $2
         GROUP BY bill_date`,
        [businessId, buckets[0].dateStr]
      );
      const expRes = await db.query(
        `SELECT date, SUM(amount) as exp 
         FROM expenses 
         WHERE business_id = $1 AND date >= $2
         GROUP BY date`,
        [businessId, buckets[0].dateStr]
      );

      const revMap = {};
      revRes.rows.forEach(r => {
        const d = this._formatDate(r.date_issued);
        revMap[d] = Number(r.rev);
      });
      pmtRes.rows.forEach(r => {
        const d = this._formatDate(r.payment_date);
        revMap[d] = Math.max(revMap[d] || 0, Number(r.rev));
      });
      const purcMap = {};
      purcRes.rows.forEach(r => {
        const d = this._formatDate(r.bill_date);
        purcMap[d] = Number(r.purc);
      });
      const expMap = {};
      expRes.rows.forEach(r => {
        const d = this._formatDate(r.date);
        expMap[d] = Number(r.exp);
      });

      buckets.forEach(b => {
        b.revenue = revMap[b.dateStr] || 0;
        b.purchases = purcMap[b.dateStr] || 0;
        b.expenses = expMap[b.dateStr] || 0;
        b.profit = b.revenue - b.purchases - b.expenses;
      });
    } else if (timeframe === '90D') {
      for (let p = 5; p >= 0; p--) {
        const pStart = new Date(now);
        pStart.setDate(now.getDate() - (p * 15) - 14);
        const pEnd = new Date(now);
        pEnd.setDate(now.getDate() - (p * 15));
        buckets.push({
          label: pStart.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
          startDate: pStart.toISOString().split('T')[0],
          endDate: pEnd.toISOString().split('T')[0],
          revenue: 0,
          purchases: 0,
          expenses: 0,
          profit: 0
        });
      }

      for (const b of buckets) {
        const revRes = await db.query(
          `SELECT COALESCE(SUM(amount_paid), 0.00) as rev 
           FROM invoices 
           WHERE business_id = $1 AND status IN ('paid', 'partial', 'partially_paid') AND date_issued >= $2 AND date_issued <= $3`,
          [businessId, b.startDate, b.endDate]
        );
        const pmtRes = await db.query(
          `SELECT COALESCE(SUM(amount), 0.00) as rev 
           FROM payments 
           WHERE business_id = $1 AND reference_type = 'invoice' AND payment_date >= $2 AND payment_date <= $3`,
          [businessId, b.startDate, b.endDate]
        );
        const purcRes = await db.query(
          `SELECT COALESCE(SUM(total_amount), 0.00) as purc
           FROM vendor_bills
           WHERE business_id = $1 AND bill_date >= $2 AND bill_date <= $3`,
          [businessId, b.startDate, b.endDate]
        );
        const expRes = await db.query(
          `SELECT COALESCE(SUM(amount), 0.00) as exp 
           FROM expenses 
           WHERE business_id = $1 AND date >= $2 AND date <= $3`,
          [businessId, b.startDate, b.endDate]
        );
        b.revenue = Math.max(Number(revRes.rows[0].rev) || 0, Number(pmtRes.rows[0].rev) || 0);
        b.purchases = Number(purcRes.rows[0].purc) || 0;
        b.expenses = Number(expRes.rows[0].exp) || 0;
        b.profit = b.revenue - b.purchases - b.expenses;
      }
    } else if (timeframe === '1Y') {
      for (let m = 11; m >= 0; m--) {
        const mDate = new Date(now.getFullYear(), now.getMonth() - m, 1);
        const mStart = new Date(mDate.getFullYear(), mDate.getMonth(), 1);
        const mEnd = new Date(mDate.getFullYear(), mDate.getMonth() + 1, 0);
        buckets.push({
          label: mDate.toLocaleDateString('en-US', { month: 'short' }),
          startDate: mStart.toISOString().split('T')[0],
          endDate: mEnd.toISOString().split('T')[0],
          revenue: 0,
          purchases: 0,
          expenses: 0,
          profit: 0
        });
      }

      for (const b of buckets) {
        const revRes = await db.query(
          `SELECT COALESCE(SUM(amount_paid), 0.00) as rev 
           FROM invoices 
           WHERE business_id = $1 AND status IN ('paid', 'partial', 'partially_paid') AND date_issued >= $2 AND date_issued <= $3`,
          [businessId, b.startDate, b.endDate]
        );
        const pmtRes = await db.query(
          `SELECT COALESCE(SUM(amount), 0.00) as rev 
           FROM payments 
           WHERE business_id = $1 AND reference_type = 'invoice' AND payment_date >= $2 AND payment_date <= $3`,
          [businessId, b.startDate, b.endDate]
        );
        const purcRes = await db.query(
          `SELECT COALESCE(SUM(total_amount), 0.00) as purc
           FROM vendor_bills
           WHERE business_id = $1 AND bill_date >= $2 AND bill_date <= $3`,
          [businessId, b.startDate, b.endDate]
        );
        const expRes = await db.query(
          `SELECT COALESCE(SUM(amount), 0.00) as exp 
           FROM expenses 
           WHERE business_id = $1 AND date >= $2 AND date <= $3`,
          [businessId, b.startDate, b.endDate]
        );
        b.revenue = Math.max(Number(revRes.rows[0].rev) || 0, Number(pmtRes.rows[0].rev) || 0);
        b.purchases = Number(purcRes.rows[0].purc) || 0;
        b.expenses = Number(expRes.rows[0].exp) || 0;
        b.profit = b.revenue - b.purchases - b.expenses;
      }
    } else {
      // Default 30D (4 weeks)
      for (let w = 3; w >= 0; w--) {
        const weekStart = new Date(now);
        weekStart.setDate(now.getDate() - (w * 7) - 6);
        const weekEnd = new Date(now);
        weekEnd.setDate(now.getDate() - (w * 7));
        buckets.push({
          label: `Wk ${4 - w}`,
          weekStart: weekStart.toISOString().split('T')[0],
          weekEnd: weekEnd.toISOString().split('T')[0],
          revenue: 0,
          purchases: 0,
          expenses: 0,
          profit: 0
        });
      }

      for (const b of buckets) {
        const revRes = await db.query(
          `SELECT COALESCE(SUM(amount_paid), 0.00) as rev 
           FROM invoices 
           WHERE business_id = $1 AND status IN ('paid', 'partial', 'partially_paid') AND date_issued >= $2 AND date_issued <= $3`,
          [businessId, b.weekStart, b.weekEnd]
        );
        const pmtRes = await db.query(
          `SELECT COALESCE(SUM(amount), 0.00) as rev 
           FROM payments 
           WHERE business_id = $1 AND reference_type = 'invoice' AND payment_date >= $2 AND payment_date <= $3`,
          [businessId, b.weekStart, b.weekEnd]
        );
        const purcRes = await db.query(
          `SELECT COALESCE(SUM(total_amount), 0.00) as purc
           FROM vendor_bills
           WHERE business_id = $1 AND bill_date >= $2 AND bill_date <= $3`,
          [businessId, b.weekStart, b.weekEnd]
        );
        const expRes = await db.query(
          `SELECT COALESCE(SUM(amount), 0.00) as exp 
           FROM expenses 
           WHERE business_id = $1 AND date >= $2 AND date <= $3`,
          [businessId, b.weekStart, b.weekEnd]
        );
        b.revenue = Math.max(Number(revRes.rows[0].rev) || 0, Number(pmtRes.rows[0].rev) || 0);
        b.purchases = Number(purcRes.rows[0].purc) || 0;
        b.expenses = Number(expRes.rows[0].exp) || 0;
        b.profit = b.revenue - b.purchases - b.expenses;
      }
    }

    return buckets;
  }
}

module.exports = new DashboardService();
