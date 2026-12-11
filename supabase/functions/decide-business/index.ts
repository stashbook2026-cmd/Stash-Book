import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { corsHeaders, handleCors } from '../_shared/cors.ts';
import { getAdminClient } from '../_shared/supabaseClient.ts';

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

  try {
    const body = await req.json();
    const token = (body.token || '').trim();
    const action = (body.action || '').trim().toLowerCase();

    if (!token) {
      return new Response(JSON.stringify({ success: false, error: 'Verification token is required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    if (action !== 'approve' && action !== 'reject') {
      return new Response(JSON.stringify({ success: false, error: 'Action must be approve or reject' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const tokenHash = await sha256(token);

    // Look up token
    const { data: tok, error: tokErr } = await admin
      .from('business_approval_tokens')
      .select('*')
      .eq('token_hash', tokenHash)
      .maybeSingle();

    if (tokErr || !tok) {
      return new Response(JSON.stringify({ success: false, error: 'Invalid or unrecognized approval token' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    if (tok.used_at) {
      return new Response(JSON.stringify({ success: false, error: 'This token has already been used and processed' }), {
        status: 409,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    if (new Date(tok.expires_at) < new Date()) {
      return new Response(JSON.stringify({ success: false, error: 'This approval token has expired' }), {
        status: 410,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const newStatus = action === 'approve' ? 'approved' : 'rejected';

    // Mark token used
    await admin
      .from('business_approval_tokens')
      .update({ used_at: new Date().toISOString() })
      .eq('id', tok.id);

    // Invalidate counterpart tokens for this business
    await admin
      .from('business_approval_tokens')
      .update({ used_at: new Date().toISOString() })
      .eq('business_id', tok.business_id)
      .is('used_at', null);

    // Update business approval status
    const { data: updatedBiz, error: updateErr } = await admin
      .from('businesses')
      .update({ approval_status: newStatus, updated_at: new Date().toISOString() })
      .eq('id', tok.business_id)
      .select()
      .single();

    if (updateErr) throw updateErr;

    return new Response(JSON.stringify({
      success: true,
      action,
      approvalStatus: newStatus,
      businessId: tok.business_id,
      businessName: updatedBiz?.name || '',
      message: action === 'approve'
        ? `Business "${updatedBiz?.name}" has been approved successfully.`
        : `Business "${updatedBiz?.name}" registration request has been rejected.`
    }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }
});
