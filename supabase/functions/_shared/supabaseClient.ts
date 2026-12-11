import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.8';

export function getAdminClient() {
  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  
  return createClient(supabaseUrl, supabaseServiceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false
    }
  });
}

export async function getUserAndBusiness(req: Request) {
  const admin = getAdminClient();
  const authHeader = req.headers.get('Authorization') || req.headers.get('x-sb-auth-token');
  
  if (!authHeader) {
    return { user: null, businessId: 'default-biz' };
  }

  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  const { data: { user }, error } = await admin.auth.getUser(token);

  if (error || !user) {
    return { user: null, businessId: 'default-biz' };
  }

  // Look up business_id from public.users
  const { data: profile } = await admin
    .from('users')
    .select('business_id, role, name')
    .eq('id', user.id)
    .single();

  const businessId = profile?.business_id || user.user_metadata?.business_id || 'default-biz';

  return { user, profile, businessId };
}
