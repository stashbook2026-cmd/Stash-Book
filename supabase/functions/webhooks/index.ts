import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { corsHeaders, handleCors } from '../_shared/cors.ts';
import { getAdminClient } from '../_shared/supabaseClient.ts';

async function computeHmacSha256(message: string, secret: string, encoding: 'hex' | 'base64' = 'hex'): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  const bytes = new Uint8Array(signature);
  
  if (encoding === 'base64') {
    return btoa(String.fromCharCode(...bytes));
  }
  return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

serve(async (req: Request) => {
  const corsResponse = handleCors(req);
  if (corsResponse) return corsResponse;

  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/webhooks\/?/, '').replace(/^\/api\/webhooks\/?/, '');
  const admin = getAdminClient();

  try {
    const rawBody = await req.text();
    let jsonBody: any = {};
    try {
      jsonBody = JSON.parse(rawBody);
    } catch (_) {}

    // ─────────────────────────────────────────────────────────────
    // 1. RAZORPAY WEBHOOK
    // ─────────────────────────────────────────────────────────────
    if (path.includes('razorpay')) {
      const signature = req.headers.get('x-razorpay-signature') || '';
      const webhookSecret = Deno.env.get('RAZORPAY_WEBHOOK_SECRET') || '';

      if (webhookSecret && signature) {
        const expectedSig = await computeHmacSha256(rawBody, webhookSecret, 'hex');
        if (signature !== expectedSig) {
          return new Response(
            JSON.stringify({ error: 'Invalid Razorpay webhook signature' }),
            { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 400 }
          );
        }
      }

      const event = jsonBody.event;
      const eventId = jsonBody.event_id || `rzp_evt_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;

      // Idempotency check via processed_webhooks
      const { data: existingEvent } = await admin
        .from('processed_webhooks')
        .select('event_id')
        .eq('event_id', eventId)
        .single();

      if (existingEvent) {
        return new Response(
          JSON.stringify({ status: 'ok', message: 'Event already processed (idempotent)', duplicate: true }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
        );
      }

      await admin.from('processed_webhooks').insert({
        event_id: eventId,
        gateway: 'razorpay',
        event_type: event,
        details: jsonBody
      });

      if (event === 'payment.captured' || event === 'order.paid') {
        const paymentObj = jsonBody.payload?.payment?.entity;
        const orderId = paymentObj?.order_id;
        const paymentId = paymentObj?.id;
        const amount = paymentObj ? Number(paymentObj.amount) / 100 : 0;

        if (orderId) {
          const { data: txn } = await admin
            .from('payment_transactions')
            .select('*')
            .eq('order_id', orderId)
            .single();

          if (txn && txn.status !== 'paid') {
            await admin
              .from('payment_transactions')
              .update({
                status: 'paid',
                payment_id: paymentId,
                updated_at: new Date().toISOString()
              })
              .eq('order_id', orderId);

            if (txn.invoice_id) {
              const { data: inv } = await admin
                .from('invoices')
                .select('total_amount, amount_paid')
                .eq('id', txn.invoice_id)
                .single();

              if (inv) {
                const newPaid = Math.min(Number(inv.total_amount), Number(inv.amount_paid) + amount);
                const newBalance = Math.max(0, Number(inv.total_amount) - newPaid);
                await admin
                  .from('invoices')
                  .update({
                    amount_paid: newPaid,
                    balance_due: newBalance,
                    status: newBalance <= 0.001 ? 'paid' : 'partial',
                    updated_at: new Date().toISOString()
                  })
                  .eq('id', txn.invoice_id);
              }
            }
          }
        }
      }

      return new Response(
        JSON.stringify({ status: 'ok', received: true }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
      );
    }

    // ─────────────────────────────────────────────────────────────
    // 2. CASHFREE WEBHOOK
    // ─────────────────────────────────────────────────────────────
    if (path.includes('cashfree')) {
      const signature = req.headers.get('x-webhook-signature') || '';
      const timestamp = req.headers.get('x-webhook-timestamp') || '';
      const webhookSecret = Deno.env.get('CASHFREE_WEBHOOK_SECRET') || '';

      if (webhookSecret && signature && timestamp) {
        const expectedSig = await computeHmacSha256(`${timestamp}${rawBody}`, webhookSecret, 'base64');
        if (signature !== expectedSig) {
          return new Response(
            JSON.stringify({ error: 'Invalid Cashfree webhook signature' }),
            { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 400 }
          );
        }
      }

      const eventType = jsonBody.type || jsonBody.event;
      const eventId = jsonBody.event_id || jsonBody.data?.order?.order_id || `cf_evt_${Date.now()}`;

      // Idempotency check
      const { data: existingEvent } = await admin
        .from('processed_webhooks')
        .select('event_id')
        .eq('event_id', eventId)
        .single();

      if (existingEvent) {
        return new Response(
          JSON.stringify({ status: 'ok', message: 'Event already processed (idempotent)', duplicate: true }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
        );
      }

      await admin.from('processed_webhooks').insert({
        event_id: eventId,
        gateway: 'cashfree',
        event_type: eventType,
        details: jsonBody
      });

      if (eventType === 'PAYMENT_SUCCESS_WEBHOOK' || eventType === 'PAYMENT_SUCCESS') {
        const orderId = jsonBody.data?.order?.order_id;
        const paymentId = jsonBody.data?.payment?.cf_payment_id?.toString();
        const amount = Number(jsonBody.data?.payment?.payment_amount || 0);

        if (orderId) {
          const { data: txn } = await admin
            .from('payment_transactions')
            .select('*')
            .eq('order_id', orderId)
            .single();

          if (txn && txn.status !== 'paid') {
            await admin
              .from('payment_transactions')
              .update({
                status: 'paid',
                payment_id: paymentId,
                updated_at: new Date().toISOString()
              })
              .eq('order_id', orderId);

            if (txn.invoice_id) {
              const { data: inv } = await admin
                .from('invoices')
                .select('total_amount, amount_paid')
                .eq('id', txn.invoice_id)
                .single();

              if (inv) {
                const newPaid = Math.min(Number(inv.total_amount), Number(inv.amount_paid) + amount);
                const newBalance = Math.max(0, Number(inv.total_amount) - newPaid);
                await admin
                  .from('invoices')
                  .update({
                    amount_paid: newPaid,
                    balance_due: newBalance,
                    status: newBalance <= 0.001 ? 'paid' : 'partial',
                    updated_at: new Date().toISOString()
                  })
                  .eq('id', txn.invoice_id);
              }
            }
          }
        }
      }

      return new Response(
        JSON.stringify({ status: 'ok', received: true }),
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
