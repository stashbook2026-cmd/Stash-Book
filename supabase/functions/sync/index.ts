import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { corsHeaders, handleCors, getCorsHeaders } from '../_shared/cors.ts';
import { getAdminClient, getUserAndBusiness } from '../_shared/supabaseClient.ts';

serve(async (req: Request) => {
  const corsResponse = handleCors(req);
  if (corsResponse) return corsResponse;

  const currentCors = getCorsHeaders(req);

  try {
    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/sync\/?/, '').replace(/^\/api\/sync\/?/, '');
    const admin = getAdminClient();
    const { businessId } = await getUserAndBusiness(req);
    // ─────────────────────────────────────────────────────────────
    // 1. GET /sync/state (Loads full current business state)
    // ─────────────────────────────────────────────────────────────
    if (req.method === 'GET' && (path === 'state' || path === '')) {
      const [
        bizRes,
        clientsRes,
        vendorsRes,
        prodsRes,
        invsRes,
        quotesRes,
        billsRes,
        expsRes,
        pmtsRes
      ] = await Promise.all([
        admin.from('businesses').select('*').eq('id', businessId).single(),
        admin.from('clients').select('*').eq('business_id', businessId),
        admin.from('vendors').select('*').eq('business_id', businessId),
        admin.from('products').select('*').eq('business_id', businessId),
        admin.from('invoices').select('*').eq('business_id', businessId).order('date_issued', { ascending: false }),
        admin.from('quotations').select('*').eq('business_id', businessId).order('date_issued', { ascending: false }),
        admin.from('vendor_bills').select('*').eq('business_id', businessId).order('bill_date', { ascending: false }),
        admin.from('expenses').select('*').eq('business_id', businessId).order('date', { ascending: false }),
        admin.from('payments').select('*').eq('business_id', businessId).order('payment_date', { ascending: false })
      ]);

      const invIds = (invsRes.data || []).map((r: any) => r.id).filter(Boolean);
      const quoteIds = (quotesRes.data || []).map((r: any) => r.id).filter(Boolean);
      const billIds = (billsRes.data || []).map((r: any) => r.id).filter(Boolean);

      const [invItemsRes, quoteItemsRes, billItemsRes] = await Promise.all([
        invIds.length > 0 ? admin.from('invoice_items').select('*').in('invoice_id', invIds) : Promise.resolve({ data: [] }),
        quoteIds.length > 0 ? admin.from('quotation_items').select('*').in('quotation_id', quoteIds) : Promise.resolve({ data: [] }),
        billIds.length > 0 ? admin.from('vendor_bill_items').select('*').in('vendor_bill_id', billIds) : Promise.resolve({ data: [] })
      ]);

      const company = bizRes.data ? {
        id: bizRes.data.id,
        name: bizRes.data.name,
        tagline: bizRes.data.tagline,
        logoUrl: bizRes.data.logo_url,
        taxId: bizRes.data.tax_id,
        panNo: bizRes.data.pan_no,
        email: bizRes.data.email,
        phone: bizRes.data.phone,
        address: bizRes.data.address,
        website: bizRes.data.website,
        currency: bizRes.data.currency,
        currencySymbol: bizRes.data.currency_symbol,
        defaultTaxRate: Number(bizRes.data.default_tax_rate || 18),
        bankDetails: bizRes.data.bank_details || {},
        invoiceNotesDefault: bizRes.data.invoice_notes_default,
        termsDefault: bizRes.data.terms_default
      } : {
        id: businessId,
        name: 'StashBook Business',
        currency: 'USD',
        currencySymbol: '$',
        defaultTaxRate: 18
      };

      const rawClients = (clientsRes.data || []).map(c => ({
        id: c.id,
        name: c.name,
        companyName: c.company_name,
        email: c.email,
        phone: c.phone,
        whatsappNumber: c.whatsapp_number,
        billingAddress: c.billing_address,
        shippingAddress: c.shipping_address,
        taxId: c.tax_id,
        notes: c.notes,
        status: c.status,
        outstandingBalance: Number(c.outstanding_balance || 0),
        type: 'customer',
        address: c.billing_address || ''
      }));

      const rawVendors = (vendorsRes.data || []).map(v => ({
        id: v.id,
        name: v.name,
        companyName: v.company_name,
        email: v.email,
        phone: v.phone,
        taxId: v.tax_id,
        address: v.address,
        status: v.status,
        outstandingBalance: Number(v.outstanding_balance || 0),
        type: 'vendor'
      }));

      const mergedClients = [...rawClients, ...rawVendors];

      const items = (prodsRes.data || []).map(p => ({
        id: p.id,
        name: p.name,
        sku: p.sku,
        hsnSac: p.hsn_sac,
        type: p.type,
        sellingPrice: Number(p.selling_price || 0),
        purchasePrice: Number(p.purchase_price || 0),
        stockQuantity: Number(p.stock_quantity || 0),
        minStockLevel: Number(p.min_stock_level || 0),
        unit: p.unit,
        category: p.category,
        isActive: p.is_active
      }));

      // Map invoice items
      const invItemsMap = new Map<string, any[]>();
      (invItemsRes.data || []).forEach(it => {
        const list = invItemsMap.get(it.invoice_id) || [];
        list.push({
          id: it.id,
          productId: it.product_id,
          name: it.name,
          description: it.description,
          hsnSac: it.hsn_sac,
          quantity: Number(it.quantity || 1),
          unit: it.unit,
          price: Number(it.price || 0),
          taxRate: Number(it.tax_rate || 18),
          discountPercent: Number(it.discount_percent || 0),
          total: Number(it.total || 0),
          sortOrder: it.sort_order
        });
        invItemsMap.set(it.invoice_id, list);
      });

      const invoices = (invsRes.data || []).map(i => ({
        id: i.id,
        clientId: i.client_id,
        clientName: i.client_name,
        invoiceNumber: i.invoice_number,
        dateIssued: i.date_issued,
        dueDate: i.due_date,
        currency: i.currency,
        subtotal: Number(i.subtotal || 0),
        discountPercent: Number(i.discount_percent || 0),
        discountAmount: Number(i.discount_amount || 0),
        taxRate: Number(i.tax_rate || 18),
        taxAmount: Number(i.tax_amount || 0),
        taxBreakdown: i.tax_breakdown,
        totalAmount: Number(i.total_amount || 0),
        amountPaid: Number(i.amount_paid || 0),
        balanceDue: Number(i.balance_due || 0),
        status: i.status,
        paymentMode: i.payment_mode,
        notes: i.notes,
        terms: i.terms,
        quotationId: i.quotation_id,
        quotationNumber: i.quotation_number,
        items: invItemsMap.get(i.id) || []
      }));

      // Map quotation items
      const quoteItemsMap = new Map<string, any[]>();
      (quoteItemsRes.data || []).forEach(it => {
        const list = quoteItemsMap.get(it.quotation_id) || [];
        list.push({
          id: it.id,
          productId: it.product_id,
          name: it.name,
          description: it.description,
          hsnSac: it.hsn_sac,
          quantity: Number(it.quantity || 1),
          unit: it.unit,
          price: Number(it.price || 0),
          taxRate: Number(it.tax_rate || 18),
          discountPercent: Number(it.discount_percent || 0),
          total: Number(it.total || 0),
          sortOrder: it.sort_order
        });
        quoteItemsMap.set(it.quotation_id, list);
      });

      const estimates = (quotesRes.data || []).map(q => ({
        id: q.id,
        clientId: q.client_id,
        clientName: q.client_name,
        estimateNumber: q.estimate_number,
        dateIssued: q.date_issued,
        validUntil: q.valid_until,
        currency: q.currency,
        subtotal: Number(q.subtotal || 0),
        discountPercent: Number(q.discount_percent || 0),
        discountAmount: Number(q.discount_amount || 0),
        taxRate: Number(q.tax_rate || 18),
        taxAmount: Number(q.tax_amount || 0),
        taxBreakdown: q.tax_breakdown,
        totalAmount: Number(q.total_amount || 0),
        status: q.status,
        notes: q.notes,
        terms: q.terms,
        items: quoteItemsMap.get(q.id) || []
      }));

      // Map vendor bill items
      const billItemsMap = new Map<string, any[]>();
      (billItemsRes.data || []).forEach(it => {
        const list = billItemsMap.get(it.vendor_bill_id) || [];
        list.push({
          id: it.id,
          productId: it.product_id,
          description: it.description,
          quantity: Number(it.quantity || 1),
          price: Number(it.price || 0),
          taxRate: Number(it.tax_rate || 18),
          total: Number(it.total || 0),
          sortOrder: it.sort_order
        });
        billItemsMap.set(it.vendor_bill_id, list);
      });

      const vendorBills = (billsRes.data || []).map(b => ({
        id: b.id,
        vendorId: b.vendor_id,
        vendorName: b.vendor_name,
        billNumber: b.bill_number,
        billDate: b.bill_date,
        dueDate: b.due_date,
        currency: b.currency,
        subtotal: Number(b.subtotal || 0),
        taxAmount: Number(b.tax_amount || 0),
        totalAmount: Number(b.total_amount || 0),
        amountPaid: Number(b.amount_paid || 0),
        balanceDue: Number(b.balance_due || 0),
        status: b.status,
        category: b.category,
        notes: b.notes,
        paymentMode: b.payment_mode,
        items: billItemsMap.get(b.id) || []
      }));

      const expenses = (expsRes.data || []).map(e => ({
        id: e.id,
        expenseNumber: e.expense_number,
        date: e.date,
        amount: Number(e.amount || 0),
        taxAmount: Number(e.tax_amount || 0),
        category: e.category,
        vendorId: e.vendor_id,
        vendorName: e.vendor_name,
        paymentMode: e.payment_mode,
        referenceNumber: e.reference_number,
        description: e.description,
        status: e.status,
        receiptUrl: e.receipt_url
      }));

      const payments = (pmtsRes.data || []).map(p => ({
        id: p.id,
        paymentNumber: p.payment_number,
        referenceType: p.reference_type,
        referenceId: p.reference_id,
        referenceNumber: p.reference_number,
        invoiceId: p.invoice_id,
        vendorBillId: p.vendor_bill_id,
        clientOrVendorId: p.client_or_vendor_id,
        clientOrVendorName: p.client_or_vendor_name,
        amount: Number(p.amount || 0),
        paymentDate: p.payment_date,
        paymentMode: p.payment_mode,
        transactionRef: p.transaction_ref,
        notes: p.notes
      }));

      return new Response(
        JSON.stringify({
          success: true,
          state: {
            company,
            clients: mergedClients,
            vendors: rawVendors,
            items,
            invoices,
            estimates,
            expenses,
            vendorBills,
            payments,
            meta: {
              lastUpdated: new Date().toISOString(),
              version: '3.0.0-supabase',
              source: 'Supabase PostgreSQL'
            }
          }
        }),
        { headers: { ...currentCors, 'Content-Type': 'application/json' }, status: 200 }
      );
    }

    return new Response(
      JSON.stringify({ error: `Not Found: ${path}` }),
      { headers: { ...currentCors, 'Content-Type': 'application/json' }, status: 404 }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err.message }),
      { headers: { ...currentCors, 'Content-Type': 'application/json' }, status: 500 }
    );
  }
});
