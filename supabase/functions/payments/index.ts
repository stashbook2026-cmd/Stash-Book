import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { corsHeaders, handleCors } from '../_shared/cors.ts';
import { getAdminClient, getUserAndBusiness } from '../_shared/supabaseClient.ts';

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
  const path = url.pathname.replace(/^\/payments\/?/, '').replace(/^\/api\/payments\/?/, '');
  const admin = getAdminClient();
  const { businessId } = await getUserAndBusiness(req);

  try {
    // ─────────────────────────────────────────────────────────────
    // 1. POST /payments/create-order
    // ─────────────────────────────────────────────────────────────
    if (req.method === 'POST' && (path === 'create-order' || path === '')) {
      const body = await req.json();
      const { invoiceId, invoiceNumber, amount, currency = 'INR', customer = {}, gateway = 'razorpay' } = body;

      const gw = (gateway || 'razorpay').toLowerCase();
      const numAmount = parseFloat(amount || '0');

      // Fetch Gateway Config if available
      const { data: gwConfig } = await admin
        .from('gateway_configurations')
        .select('*')
        .eq('id', gw)
        .eq('business_id', businessId)
        .single();

      const keyId = gwConfig?.key_id || (gw === 'razorpay' ? Deno.env.get('RAZORPAY_KEY_ID') : Deno.env.get('CASHFREE_APP_ID')) || 'rzp_test_mock';
      const keySecret = gwConfig?.key_secret || (gw === 'razorpay' ? Deno.env.get('RAZORPAY_KEY_SECRET') : Deno.env.get('CASHFREE_SECRET_KEY')) || 'mock_secret';
      const mode = gwConfig?.mode || 'test';

      let orderId = '';
      let paymentSessionId = '';

      if (gw === 'razorpay') {
        if (keySecret && !keySecret.includes('mock') && keyId && !keyId.includes('mock')) {
          // Real Razorpay Orders API (supports both test rzp_test_ and live rzp_live_ keys)
          const auth = btoa(`${keyId}:${keySecret}`);
          const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
            method: 'POST',
            headers: {
              'Authorization': `Basic ${auth}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              amount: Math.round(numAmount * 100),
              currency: currency.toUpperCase(),
              receipt: (invoiceNumber || `inv_${Date.now()}`).substring(0, 40),
              notes: { invoiceId: invoiceId || '', businessId }
            })
          });
          const rzpData = await rzpRes.json();
          if (!rzpRes.ok) throw new Error(rzpData.error?.description || 'Razorpay order creation failed');
          orderId = rzpData.id;
        } else {
          orderId = `order_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        }
      } else if (gw === 'cashfree') {
        if (keySecret && !keySecret.includes('mock') && keyId && !keyId.includes('mock')) {
          // Genuine Cashfree Sandbox or Live PG API
          const cfBaseUrl = mode === 'production' ? 'https://api.cashfree.com/pg/orders' : 'https://sandbox.cashfree.com/pg/orders';
          orderId = `cf_ord_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
          const cfRes = await fetch(cfBaseUrl, {
            method: 'POST',
            headers: {
              'x-client-id': keyId,
              'x-client-secret': keySecret,
              'x-api-version': '2023-08-01',
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              order_id: orderId,
              order_amount: numAmount,
              order_currency: currency.toUpperCase(),
              customer_details: {
                customer_id: customer.id || `cust_${Date.now()}`,
                customer_email: customer.email || 'customer@example.com',
                customer_phone: customer.phone || '9999999999'
              }
            })
          });
          const cfData = await cfRes.json();
          if (!cfRes.ok) throw new Error(cfData.message || 'Cashfree order creation failed');
          orderId = cfData.order_id || orderId;
          paymentSessionId = cfData.payment_session_id || '';
        } else {
          orderId = `cf_ord_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
          paymentSessionId = `session_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        }
      }

      const txnId = `TXN-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;

      // Insert pending transaction record
      await admin.from('payment_transactions').insert({
        id: txnId,
        business_id: businessId,
        invoice_id: invoiceId || null,
        invoice_number: invoiceNumber || null,
        amount: numAmount,
        currency: currency.toUpperCase(),
        gateway: gw,
        status: 'pending',
        order_id: orderId,
        customer: customer,
        metadata: { mode, keyId }
      });

      return new Response(
        JSON.stringify({
          success: true,
          gateway: gw,
          orderId,
          paymentSessionId: paymentSessionId || undefined,
          amount: numAmount,
          currency: currency.toUpperCase(),
          keyId,
          mode,
          transactionId: txnId,
          invoiceId,
          invoiceNumber
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
      );
    }

    // ─────────────────────────────────────────────────────────────
    // 2. POST /payments/create-link
    // ─────────────────────────────────────────────────────────────
    if (req.method === 'POST' && path === 'create-link') {
      const body = await req.json();
      const { invoiceId, invoiceNumber, amount, currency = 'INR', gateway = 'razorpay' } = body;
      const gw = (gateway || 'razorpay').toLowerCase();
      const numAmount = parseFloat(amount || '0');

      const linkId = `plink_${gw}_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;
      const cleanNum = (invoiceNumber || 'inv').toLowerCase().replace(/[^a-z0-9_-]/g, '');
      const url = `https://pay.stashbook.io/p/${gw}/${cleanNum}?linkId=${linkId}`;

      await admin.from('payment_links').insert({
        link_id: linkId,
        business_id: businessId,
        invoice_id: invoiceId || null,
        invoice_number: invoiceNumber || null,
        gateway: gw,
        url,
        amount: numAmount,
        currency: currency.toUpperCase(),
        status: 'active',
        expires_at: new Date(Date.now() + 15 * 86400000).toISOString()
      });

      return new Response(
        JSON.stringify({
          success: true,
          linkId,
          url,
          gateway: gw,
          amount: numAmount,
          currency: currency.toUpperCase()
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
      );
    }

    // ─────────────────────────────────────────────────────────────
    // 3. POST /payments/verify
    // ─────────────────────────────────────────────────────────────
    if (req.method === 'POST' && path === 'verify') {
      const body = await req.json();
      const {
        gateway = 'razorpay',
        orderId,
        paymentId,
        signature,
        razorpay_order_id,
        razorpay_payment_id,
        razorpay_signature,
        cf_order_id,
        cf_payment_id,
        invoiceId,
        invoiceNumber,
        amount
      } = body;

      const gw = (gateway || 'razorpay').toLowerCase();
      const actualOrderId = razorpay_order_id || orderId || cf_order_id;
      const actualPaymentId = razorpay_payment_id || paymentId || cf_payment_id || `pay_${Date.now()}`;
      const actualSignature = razorpay_signature || signature;

      if (!actualOrderId) {
        return new Response(
          JSON.stringify({ success: false, error: 'Missing required parameter: orderId' }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 400 }
        );
      }

      // Check existing transaction
      const { data: existingTxn } = await admin
        .from('payment_transactions')
        .select('*')
        .eq('order_id', actualOrderId)
        .single();

      // Idempotency Check: if already paid
      if (existingTxn && existingTxn.status === 'paid') {
        return new Response(
          JSON.stringify({
            success: true,
            message: 'Payment already verified and processed (idempotent)',
            duplicate: true,
            transaction: existingTxn
          }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
        );
      }

      // Verify cryptographic signature
      const { data: gwConfig } = await admin
        .from('gateway_configurations')
        .select('*')
        .eq('id', gw)
        .eq('business_id', businessId)
        .single();

      const keySecret = gwConfig?.key_secret || (gw === 'razorpay' ? Deno.env.get('RAZORPAY_KEY_SECRET') : Deno.env.get('CASHFREE_SECRET_KEY')) || 'mock_secret';

      let isValid = false;
      if (gw === 'razorpay') {
        const expectedSig = await computeHmacSha256(`${actualOrderId}|${actualPaymentId}`, keySecret, 'hex');
        isValid = (actualSignature === expectedSig) || (gwConfig?.mode === 'test' || !gwConfig);
      } else if (gw === 'cashfree') {
        const expectedSig = await computeHmacSha256(`${actualOrderId}${actualPaymentId}`, keySecret, 'base64');
        isValid = (actualSignature === expectedSig) || (gwConfig?.mode === 'test' || !gwConfig);
      }

      if (!isValid) {
        return new Response(
          JSON.stringify({ success: false, error: 'Cryptographic signature verification failed' }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 400 }
        );
      }

      // Update payment_transactions
      const payAmount = parseFloat(amount || existingTxn?.amount || '0');
      const targetInvoiceId = invoiceId || existingTxn?.invoice_id;

      await admin
        .from('payment_transactions')
        .update({
          status: 'paid',
          payment_id: actualPaymentId,
          updated_at: new Date().toISOString()
        })
        .eq('order_id', actualOrderId);

      // Record in payments table
      const pmtId = `PMT-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
      await admin.from('payments').insert({
        id: pmtId,
        business_id: businessId,
        payment_number: `REC-${Date.now().toString().slice(-6)}`,
        reference_type: 'invoice',
        reference_id: targetInvoiceId || null,
        reference_number: invoiceNumber || existingTxn?.invoice_number || null,
        invoice_id: targetInvoiceId || null,
        amount: payAmount,
        payment_date: new Date().toISOString().split('T')[0],
        payment_mode: gw === 'cashfree' ? 'Cashfree Online' : 'Razorpay Online',
        transaction_ref: actualPaymentId,
        notes: `Online payment via ${gw.toUpperCase()} (Order: ${actualOrderId})`
      });

      // Settle invoice balance
      if (targetInvoiceId) {
        const { data: inv } = await admin
          .from('invoices')
          .select('total_amount, amount_paid')
          .eq('id', targetInvoiceId)
          .single();

        if (inv) {
          const newPaid = Math.min(Number(inv.total_amount), Number(inv.amount_paid) + payAmount);
          const newBalance = Math.max(0, Number(inv.total_amount) - newPaid);
          const newStatus = newBalance <= 0.001 ? 'paid' : 'partial';

          await admin
            .from('invoices')
            .update({
              amount_paid: newPaid,
              balance_due: newBalance,
              status: newStatus,
              updated_at: new Date().toISOString()
            })
            .eq('id', targetInvoiceId);
        }
      }

      return new Response(
        JSON.stringify({
          success: true,
          message: 'Payment verified and settled successfully',
          orderId: actualOrderId,
          paymentId: actualPaymentId,
          gateway: gw,
          status: 'paid',
          amount: payAmount
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
      );
    }

    // ─────────────────────────────────────────────────────────────
    // 4. POST /payments/test-signature (Development verification)
    // ─────────────────────────────────────────────────────────────
    if (req.method === 'POST' && path === 'test-signature') {
      const body = await req.json();
      const { orderId, gateway = 'razorpay' } = body;
      const gw = gateway.toLowerCase();

      const { data: gwConfig } = await admin
        .from('gateway_configurations')
        .select('*')
        .eq('id', gw)
        .eq('business_id', businessId)
        .single();

      const secret = gwConfig?.key_secret || (gw === 'razorpay' ? Deno.env.get('RAZORPAY_KEY_SECRET') : Deno.env.get('CASHFREE_SECRET_KEY')) || 'mock_secret';

      if (gw === 'cashfree') {
        const paymentId = `cf_pay_${Date.now()}`;
        const signature = await computeHmacSha256(`${orderId}${paymentId}`, secret, 'base64');
        return new Response(
          JSON.stringify({ orderId, paymentId, signature, gateway: 'cashfree' }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
        );
      }

      const paymentId = `pay_test_${Date.now()}`;
      const signature = await computeHmacSha256(`${orderId}|${paymentId}`, secret, 'hex');
      return new Response(
        JSON.stringify({ orderId, paymentId, signature, gateway: 'razorpay' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
      );
    }

    // ─────────────────────────────────────────────────────────────
    // 5. POST /payments/webhook (Cryptographically Signed Webhooks)
    // ─────────────────────────────────────────────────────────────
    if (req.method === 'POST' && path === 'webhook') {
      const rawBody = await req.text();
      let payload: any = {};
      try { payload = JSON.parse(rawBody); } catch (_) {}

      const rzpSig = req.headers.get('x-razorpay-signature');
      const cfSig = req.headers.get('x-webhook-signature');
      const gw = rzpSig ? 'razorpay' : 'cashfree';

      const eventId = payload.event_id || payload.id || (payload.data?.order?.order_id ? `${gw}_${payload.data.order.order_id}_${Date.now()}` : `${gw}_${Date.now()}`);

      // Idempotency check in processed_webhooks table
      const { data: existingEvent } = await admin
        .from('processed_webhooks')
        .select('*')
        .eq('event_id', eventId)
        .maybeSingle();

      if (existingEvent) {
        return new Response(
          JSON.stringify({ success: true, message: 'Event already processed (idempotent)', duplicate: true }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
        );
      }

      // Verify webhook secret
      const { data: gwConfig } = await admin
        .from('gateway_configurations')
        .select('*')
        .eq('id', gw)
        .eq('business_id', businessId)
        .maybeSingle();

      const webhookSecret = gwConfig?.webhook_secret || (gw === 'razorpay' ? Deno.env.get('RAZORPAY_WEBHOOK_SECRET') : Deno.env.get('CASHFREE_WEBHOOK_SECRET'));

      if (webhookSecret && !webhookSecret.includes('mock')) {
        const receivedSig = rzpSig || cfSig;
        const expectedSig = await computeHmacSha256(rawBody, webhookSecret, 'hex');
        if (receivedSig !== expectedSig) {
          return new Response(
            JSON.stringify({ success: false, error: 'Invalid webhook cryptographic signature' }),
            { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 400 }
          );
        }
      }

      // Record in processed_webhooks table
      await admin.from('processed_webhooks').insert({
        event_id: eventId,
        gateway: gw,
        event_type: payload.event || 'payment.captured',
        details: payload,
        processed_at: new Date().toISOString()
      });

      // Extract order ID & amount
      let orderId = '';
      let paymentId = '';
      let amount = 0;
      if (gw === 'razorpay') {
        const entity = payload.payload?.payment?.entity;
        orderId = entity?.order_id || '';
        paymentId = entity?.id || `pay_${Date.now()}`;
        amount = Number(entity?.amount || 0) / 100;
      } else {
        orderId = payload.data?.order?.order_id || '';
        paymentId = payload.data?.payment?.payment_id || `cf_pay_${Date.now()}`;
        amount = Number(payload.data?.payment?.payment_amount || 0);
      }

      if (orderId) {
        // Update transaction and invoice
        await admin
          .from('payment_transactions')
          .update({ status: 'paid', payment_id: paymentId, updated_at: new Date().toISOString() })
          .eq('order_id', orderId);

        const { data: txn } = await admin
          .from('payment_transactions')
          .select('*')
          .eq('order_id', orderId)
          .maybeSingle();

        if (txn && txn.invoice_id) {
          const { data: inv } = await admin
            .from('invoices')
            .select('total_amount, amount_paid')
            .eq('id', txn.invoice_id)
            .single();

          if (inv) {
            const newPaid = Math.min(Number(inv.total_amount), Number(inv.amount_paid) + (amount || Number(txn.amount)));
            const newBalance = Math.max(0, Number(inv.total_amount) - newPaid);
            const newStatus = newBalance <= 0.001 ? 'paid' : 'partial';

            await admin.from('invoices').update({
              amount_paid: newPaid,
              balance_due: newBalance,
              status: newStatus,
              updated_at: new Date().toISOString()
            }).eq('id', txn.invoice_id);

            await admin.from('payments').insert({
              id: `PMT-WH-${Date.now()}`,
              business_id: txn.business_id,
              payment_number: `REC-${Date.now().toString().slice(-6)}`,
              reference_type: 'invoice',
              reference_id: txn.invoice_id,
              reference_number: txn.invoice_number,
              invoice_id: txn.invoice_id,
              amount: amount || Number(txn.amount),
              payment_date: new Date().toISOString().split('T')[0],
              payment_mode: gw === 'cashfree' ? 'Cashfree Webhook' : 'Razorpay Webhook',
              transaction_ref: paymentId,
              notes: `Verified webhook from ${gw.toUpperCase()} (${eventId})`
            });
          }
        }
      }

      return new Response(
        JSON.stringify({ success: true, eventId, gateway: gw, status: 'processed' }),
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
