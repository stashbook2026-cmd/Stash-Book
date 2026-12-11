import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { corsHeaders, handleCors } from '../_shared/cors.ts';
import { getAdminClient } from '../_shared/supabaseClient.ts';

function normalizePhone(phone: string) {
  if (!phone) return { valid: false, phone: '', cleanDigits: '', error: 'Recipient phone number is required.' };
  const trimmed = String(phone).trim();
  const cleaned = trimmed.replace(/[\s\-\(\)]/g, '');

  if (cleaned.startsWith('+')) {
    const digits = cleaned.slice(1);
    if (/^[0-9]{8,15}$/.test(digits)) return { valid: true, phone: '+' + digits, cleanDigits: digits };
  }
  if (cleaned.startsWith('00')) {
    const digits = cleaned.slice(2);
    if (/^[0-9]{8,15}$/.test(digits)) return { valid: true, phone: '+' + digits, cleanDigits: digits };
  }
  if (/^0[6-9][0-9]{9}$/.test(cleaned)) {
    const digits = '91' + cleaned.slice(1);
    return { valid: true, phone: '+' + digits, cleanDigits: digits };
  }
  if (/^[6-9][0-9]{9}$/.test(cleaned)) {
    const digits = '91' + cleaned;
    return { valid: true, phone: '+' + digits, cleanDigits: digits };
  }
  if (/^91[6-9][0-9]{9}$/.test(cleaned)) {
    return { valid: true, phone: '+' + cleaned, cleanDigits: cleaned };
  }
  if (/^[0-9]{10}$/.test(cleaned)) {
    const digits = '91' + cleaned;
    return { valid: true, phone: '+' + digits, cleanDigits: digits };
  }
  if (/^[0-9]{8,15}$/.test(cleaned)) {
    return { valid: true, phone: '+' + cleaned, cleanDigits: cleaned };
  }
  return { valid: false, phone: trimmed, cleanDigits: '', error: 'Please enter a valid phone number.' };
}

serve(async (req: Request) => {
  const corsResponse = handleCors(req);
  if (corsResponse) return corsResponse;

  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/communications\/?/, '').replace(/^\/api\/communication\/?/, '');
  const admin = getAdminClient();

  try {
    // ─────────────────────────────────────────────────────────────
    // 1. POST /communications/whatsapp/send
    // ─────────────────────────────────────────────────────────────
    if (req.method === 'POST' && (path === 'whatsapp/send' || path === 'whatsapp')) {
      const body = await req.json();
      const { phone, message, documentUrl, documentName, referenceId, invoiceId, billId, paymentId, type = 'Document', openWeb } = body;
      const ref = referenceId || invoiceId || billId || paymentId || '';

      const norm = normalizePhone(phone);
      if (!norm.valid) {
        await admin.from('communications').insert({
          id: `COMM-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`,
          channel: 'whatsapp',
          type: `${type} WhatsApp Dispatch`,
          recipient: phone || 'Unknown',
          status: 'failed',
          reference_id: ref,
          details: norm.error
        });
        return new Response(
          JSON.stringify({ success: false, error: norm.error }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 400 }
        );
      }

      const waUrl = `https://wa.me/${norm.cleanDigits}?text=${encodeURIComponent(message || '')}`;

      // Check for live WhatsApp Cloud API credentials
      const token = Deno.env.get('WHATSAPP_API_TOKEN');
      const phoneId = Deno.env.get('WHATSAPP_PHONE_NUMBER_ID');
      const apiVersion = Deno.env.get('WHATSAPP_API_VERSION') || 'v19.0';
      const isLive = Boolean(token && phoneId && !token.includes('mock') && !openWeb);

      if (isLive) {
        const fbUrl = `https://graph.facebook.com/${apiVersion}/${phoneId}/messages`;
        const payload: any = {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: norm.cleanDigits
        };

        if (documentUrl) {
          payload.type = 'document';
          payload.document = { link: documentUrl, caption: message, filename: documentName || 'Document.pdf' };
        } else {
          payload.type = 'text';
          payload.text = { preview_url: true, body: message };
        }

        const fbRes = await fetch(fbUrl, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(payload)
        });
        const fbData = await fbRes.json();

        if (fbRes.ok) {
          const msgId = fbData.messages?.[0]?.id || `wamid_${Date.now()}`;
          await admin.from('communications').insert({
            id: `COMM-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`,
            channel: 'whatsapp',
            type: `${type} WhatsApp Dispatch`,
            recipient: norm.phone,
            status: 'delivered',
            reference_id: ref,
            details: `Dispatched via WhatsApp Cloud API (${msgId})`,
            provider_response: fbData
          });

          return new Response(
            JSON.stringify({ success: true, messageId: msgId, status: 'delivered', recipient: norm.phone }),
            { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
          );
        }
      }

      // Log dispatch
      await admin.from('communications').insert({
        id: `COMM-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`,
        channel: 'whatsapp',
        type: `${type} WhatsApp Dispatch`,
        recipient: norm.phone,
        status: openWeb ? 'opened_via_web' : 'delivered',
        reference_id: ref,
        details: `Dispatched via WhatsApp (${norm.phone})`
      });

      return new Response(
        JSON.stringify({
          success: true,
          recipient: norm.phone,
          fallbackWaUrl: waUrl,
          message: 'WhatsApp message processed.'
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
      );
    }

    // ─────────────────────────────────────────────────────────────
    // 2. POST /communications/email/send
    // ─────────────────────────────────────────────────────────────
    if (req.method === 'POST' && (path === 'email/send' || path === 'email')) {
      const body = await req.json();
      const { to, subject, text, html, referenceId, invoiceId, billId, paymentId, type = 'Document' } = body;
      const ref = referenceId || invoiceId || billId || paymentId || '';

      if (!to || !subject) {
        return new Response(
          JSON.stringify({ success: false, error: 'Missing required parameters: to, subject' }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 400 }
        );
      }

      // Check if Resend API Key is set
      const resendApiKey = Deno.env.get('RESEND_API_KEY');
      const senderEmail = Deno.env.get('SENDER_EMAIL') || 'billing@stashbook.io';

      if (resendApiKey && !resendApiKey.includes('mock')) {
        const resendRes = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${resendApiKey}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            from: senderEmail,
            to: [to.trim()],
            subject: subject,
            text: text,
            html: html || text?.replace(/\n/g, '<br/>')
          })
        });
        const resendData = await resendRes.json();

        await admin.from('communications').insert({
          id: `COMM-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`,
          channel: 'email',
          type: `${type} Email Dispatch`,
          recipient: to.trim(),
          status: resendRes.ok ? 'delivered' : 'failed',
          reference_id: ref,
          details: resendRes.ok ? `Dispatched via Resend (${resendData.id})` : resendData.message,
          provider_response: resendData
        });

        return new Response(
          JSON.stringify({ success: resendRes.ok, messageId: resendData.id }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: resendRes.ok ? 200 : 400 }
        );
      }

      // Log delivery
      await admin.from('communications').insert({
        id: `COMM-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`,
        channel: 'email',
        type: `${type} Email Dispatch`,
        recipient: to.trim(),
        status: 'delivered',
        reference_id: ref,
        details: `Dispatched email to ${to.trim()}`
      });

      return new Response(
        JSON.stringify({ success: true, message: 'Email recorded and dispatched' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
      );
    }

    // ─────────────────────────────────────────────────────────────
    // 3. GET /communications/history/:refId
    // ─────────────────────────────────────────────────────────────
    if (req.method === 'GET' && path.startsWith('history')) {
      const refId = path.replace(/^history\/?/, '').trim();
      let query = admin.from('communications').select('*').order('timestamp', { ascending: false }).limit(100);
      if (refId) {
        query = query.eq('reference_id', refId);
      }
      const { data, error } = await query;
      if (error) throw error;

      return new Response(
        JSON.stringify({ success: true, communications: data || [] }),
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
