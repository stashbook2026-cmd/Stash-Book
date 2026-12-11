import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { corsHeaders, handleCors } from '../_shared/cors.ts';
import { getAdminClient } from '../_shared/supabaseClient.ts';

serve(async (req: Request) => {
  const corsResponse = handleCors(req);
  if (corsResponse) return corsResponse;

  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/public-quotations\/?/, '').replace(/^\/api\/public\/quotations\/?/, '');
  const admin = getAdminClient();

  try {
    // ─────────────────────────────────────────────────────────────
    // 1. GET /public-quotations (by query param ?num= or path /public-quotations/:id)
    // ─────────────────────────────────────────────────────────────
    if (req.method === 'GET') {
      const quoteId = (url.searchParams.get('num') || url.searchParams.get('id') || path || '').trim();

      if (!quoteId) {
        return new Response(
          JSON.stringify({ success: false, error: 'Quotation parameter required (?num= or path)' }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 400 }
        );
      }

      // Query quotation by id or estimate_number
      const { data: quote, error: qErr } = await admin
        .from('quotations')
        .select('*')
        .or(`id.eq.${quoteId},estimate_number.eq.${quoteId}`)
        .single();

      if (qErr || !quote) {
        return new Response(
          JSON.stringify({ success: false, error: 'Quotation not found' }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 404 }
        );
      }

      // Query quotation items
      const { data: items } = await admin
        .from('quotation_items')
        .select('*')
        .eq('quotation_id', quote.id)
        .order('sort_order', { ascending: true });

      // Query company profile
      const { data: company } = await admin
        .from('businesses')
        .select('name, tagline, logo_url, email, phone, address, website, currency, currency_symbol, tax_id, bank_details')
        .eq('id', quote.business_id)
        .single();

      // Format to camelCase matching frontend expectations in quote.html
      const quotationFormatted = {
        id: quote.id,
        estimateNumber: quote.estimate_number,
        dateIssued: quote.date_issued,
        validUntil: quote.valid_until,
        clientName: quote.client_name,
        currency: quote.currency,
        subtotal: Number(quote.subtotal),
        discountPercent: Number(quote.discount_percent),
        discountAmount: Number(quote.discount_amount),
        taxRate: Number(quote.tax_rate),
        taxAmount: Number(quote.tax_amount),
        taxBreakdown: quote.tax_breakdown,
        totalAmount: Number(quote.total_amount),
        status: quote.status,
        notes: quote.notes,
        terms: quote.terms,
        items: (items || []).map(it => ({
          id: it.id,
          name: it.name,
          description: it.description,
          hsnSac: it.hsn_sac,
          quantity: Number(it.quantity),
          unit: it.unit,
          price: Number(it.price),
          taxRate: Number(it.tax_rate),
          discountPercent: Number(it.discount_percent),
          total: Number(it.total)
        }))
      };

      return new Response(
        JSON.stringify({
          success: true,
          quotation: quotationFormatted,
          company: company || { name: 'StashBook Business' },
          business: company || { name: 'StashBook Business' }
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
      );
    }

    // ─────────────────────────────────────────────────────────────
    // 2. POST /public-quotations/respond
    // ─────────────────────────────────────────────────────────────
    if (req.method === 'POST' && (path === 'respond' || path === '')) {
      const body = await req.json();
      const { quotationId, quotationNumber, action } = body;

      const targetRef = quotationId || quotationNumber;
      if (!targetRef) {
        return new Response(
          JSON.stringify({ success: false, error: 'Quotation identifier required' }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 400 }
        );
      }

      const newStatus = action === 'accept' ? 'accepted' : 'rejected';

      const { data: updatedQuote, error: uErr } = await admin
        .from('quotations')
        .update({ status: newStatus, updated_at: new Date().toISOString() })
        .or(`id.eq.${targetRef},estimate_number.eq.${targetRef}`)
        .select('*')
        .single();

      if (uErr || !updatedQuote) {
        return new Response(
          JSON.stringify({ success: false, error: 'Quotation not found or update failed' }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 404 }
        );
      }

      // Log audit trail
      await admin.from('audit_logs').insert({
        id: `AUD-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`,
        business_id: updatedQuote.business_id,
        user_id: 'public_portal_client',
        action: `QUOTATION_${newStatus.toUpperCase()}`,
        entity_type: 'QUOTATION',
        entity_id: updatedQuote.id,
        details: { estimateNumber: updatedQuote.estimate_number, action, clientName: updatedQuote.client_name }
      });

      return new Response(
        JSON.stringify({
          success: true,
          message: `Quotation proposal marked as ${newStatus}`,
          status: newStatus,
          quotationId: updatedQuote.id
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
      );
    }

    return new Response(
      JSON.stringify({ error: `Not Found: ${path}` }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 404 }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err.message }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 500 }
    );
  }
});
