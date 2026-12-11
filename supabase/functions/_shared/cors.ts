// CORS headers for Supabase Edge Functions
export function getCorsHeaders(req?: Request) {
  const origin = req?.headers?.get('Origin') || req?.headers?.get('origin') || '*';
  const reqHeaders = req?.headers?.get('Access-Control-Request-Headers') || 
                     req?.headers?.get('access-control-request-headers') || 
                     'authorization, x-client-info, apikey, content-type, x-sb-auth-token, x-business-id, x-idempotency-key, x-razorpay-signature, x-webhook-signature, x-webhook-timestamp, cf-signature';
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': reqHeaders,
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin, Access-Control-Request-Headers'
  };
}

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-sb-auth-token, x-business-id, x-idempotency-key, x-razorpay-signature, x-webhook-signature, x-webhook-timestamp, cf-signature',
  'Access-Control-Max-Age': '86400'
};

export function handleCors(req: Request): Response | null {
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: getCorsHeaders(req)
    });
  }
  return null;
}
