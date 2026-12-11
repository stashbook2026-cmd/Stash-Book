import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { corsHeaders, handleCors } from '../_shared/cors.ts';
import { getAdminClient, getUserAndBusiness } from '../_shared/supabaseClient.ts';

serve(async (req: Request) => {
  const corsResponse = handleCors(req);
  if (corsResponse) return corsResponse;

  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/sequence\/?/, '').replace(/^\/api\/sequence\/?/, '');
  const admin = getAdminClient();
  const { businessId } = await getUserAndBusiness(req);

  try {
    const type = (url.searchParams.get('type') || path || 'invoice').toLowerCase();
    const currentYear = new Date().getFullYear();

    let prefix = 'INV';
    let table = 'invoices';
    let column = 'invoice_number';

    if (type.includes('quote') || type.includes('estimate')) {
      prefix = 'EST';
      table = 'quotations';
      column = 'estimate_number';
    } else if (type.includes('bill')) {
      prefix = 'BILL';
      table = 'vendor_bills';
      column = 'bill_number';
    } else if (type.includes('pay') || type.includes('receipt')) {
      prefix = 'REC';
      table = 'payments';
      column = 'payment_number';
    } else if (type.includes('exp')) {
      prefix = 'EXP';
      table = 'expenses';
      column = 'expense_number';
    }

    // Query count of records in current year for this business
    const { count, error } = await admin
      .from(table)
      .select('*', { count: 'exact', head: true })
      .eq('business_id', businessId);

    const nextSeq = (count || 0) + 1;
    const formattedNumber = `${prefix}-${currentYear}-${String(nextSeq).padStart(4, '0')}`;

    return new Response(
      JSON.stringify({
        success: true,
        type,
        nextNumber: formattedNumber,
        sequence: nextSeq
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err.message }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 500 }
    );
  }
});
