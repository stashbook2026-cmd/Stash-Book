import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { corsHeaders, handleCors } from '../_shared/cors.ts';
import { getAdminClient, getUserAndBusiness } from '../_shared/supabaseClient.ts';

const ADMIN_EMAIL = 'stashbook2026@gmail.com';
const TOKEN_EXPIRY_HOURS = 24;

async function sha256(text: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(text);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

serve(async (req: Request) => {
  const corsResponse = handleCors(req);
  if (corsResponse) return corsResponse;

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }

  const admin = getAdminClient();
  const { user } = await getUserAndBusiness(req);

  if (!user) {
    return new Response(JSON.stringify({ success: false, error: 'Unauthorized: Valid user session required' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }

  try {
    const body = await req.json();
    const businessName = (body.businessName || body.name || '').trim();
    const currency = (body.currency || 'INR').trim().toUpperCase();
    const taxId = (body.taxId || '').trim();
    const phone = (body.phone || '').trim();
    const address = (body.address || '').trim();
    const category = (body.category || 'General Commercial').trim();

    if (!businessName) {
      return new Response(JSON.stringify({ success: false, error: 'Business name is required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const businessId = `biz-${user.id.replace(/-/g, '').substring(0, 12)}`;

    // Upsert business with approval_status = 'pending'
    const { error: bizErr } = await admin.from('businesses').upsert({
      id: businessId,
      name: businessName,
      currency,
      currency_symbol: currency === 'USD' ? '$' : '₹',
      tax_id: taxId || null,
      phone: phone || null,
      address: address || null,
      email: user.email,
      approval_status: 'pending',
      updated_at: new Date().toISOString()
    }, { onConflict: 'id' });

    if (bizErr) throw bizErr;

    // Link user profile to business
    await admin.from('users').upsert({
      id: user.id,
      business_id: businessId,
      email: user.email,
      name: businessName,
      role: 'OWNER',
      updated_at: new Date().toISOString()
    }, { onConflict: 'id' });

    // Generate cryptographic tokens
    const rawApprove = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
    const rawReject = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');

    const approveHash = await sha256(rawApprove);
    const rejectHash = await sha256(rawReject);
    const expiresAt = new Date(Date.now() + TOKEN_EXPIRY_HOURS * 3600 * 1000).toISOString();

    // Store hashes
    await admin.from('business_approval_tokens').insert([
      {
        id: `bat-${Date.now()}-app-${Math.random().toString(36).substr(2, 6)}`,
        business_id: businessId,
        user_id: user.email,
        token_hash: approveHash,
        action: 'approve',
        expires_at: expiresAt
      },
      {
        id: `bat-${Date.now()}-rej-${Math.random().toString(36).substr(2, 6)}`,
        business_id: businessId,
        user_id: user.email,
        token_hash: rejectHash,
        action: 'reject',
        expires_at: expiresAt
      }
    ]);

    const reqOrigin = req.headers.get('origin') || Deno.env.get('FRONTEND_URL') || 'https://stashbook-app.vercel.app';
    const approveUrl = `${reqOrigin}/api/business/decision-page?action=approve&token=${rawApprove}&bizId=${businessId}`;
    const rejectUrl = `${reqOrigin}/api/business/decision-page?action=reject&token=${rawReject}&bizId=${businessId}`;

    // Send email via server-side Resend or SMTP if configured
    const resendKey = Deno.env.get('RESEND_API_KEY');
    if (resendKey) {
      try {
        await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${resendKey}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            from: 'StashBook System <system@stashbook.io>',
            to: [ADMIN_EMAIL],
            subject: `[Action Required] New Business Registration: ${businessName}`,
            html: `
              <h2>New Business Registration Request</h2>
              <p><strong>Business:</strong> ${businessName}</p>
              <p><strong>Owner Email:</strong> ${user.email}</p>
              <p><strong>Phone:</strong> ${phone || 'Not provided'}</p>
              <p><strong>Category:</strong> ${category}</p>
              <p><a href="${approveUrl}">Approve Business</a> | <a href="${rejectUrl}">Reject Request</a></p>
            `
          })
        });
      } catch (_) {}
    }

    return new Response(JSON.stringify({
      success: true,
      pendingApproval: true,
      approvalStatus: 'pending',
      businessId,
      message: 'Your business registration request has been submitted and is awaiting approval.'
    }), {
      status: 201,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }
});
