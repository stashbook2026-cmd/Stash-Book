/**
 * Vercel Serverless Function: GET /api/supabase-config
 * Returns public Supabase and AI configuration
 */

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, apikey, x-sb-auth-token, x-business-id',
      'Access-Control-Allow-Methods': 'GET, OPTIONS'
    });
    return res.end();
  }

  const supabaseUrl =
    process.env.SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.STASHBOOK_SUPABASE_URL ||
    'https://zrpchnadazzryovzhiwe.supabase.co';

  const supabaseAnonKey =
    process.env.SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.STASHBOOK_SUPABASE_ANON_KEY ||
    'sb_publishable_auds1ZwZ8kONKB00qozcUw_GTw5WM0k';

  const geminiApiKey =
    process.env.GEMINI_API_KEY ||
    process.env.NEXT_PUBLIC_GEMINI_API_KEY ||
    '';

  const origin = (req.headers && req.headers.origin) ? req.headers.origin : '*';
  res.writeHead(200, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, apikey, x-sb-auth-token, x-business-id',
    'Access-Control-Allow-Methods': 'GET, OPTIONS'
  });

  res.end(
    JSON.stringify({
      supabaseUrl,
      supabaseAnonKey,
      geminiApiKey,
      NEXT_PUBLIC_SUPABASE_URL: supabaseUrl,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: supabaseAnonKey
    })
  );
};
