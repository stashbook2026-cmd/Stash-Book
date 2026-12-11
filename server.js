const http = require('http');
const fs = require('fs');
const path = require('path');

const config = require('./backend/config');
const { handleApiRoute } = require('./backend/routes/api');
const dailyBackupService = require('./backend/services/backup/DailyBackupService');

let PORT = process.env.PORT || config.port || 3030;
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

const server = http.createServer(async (req, res) => {
  const reqUrlClean = req.url.split('?')[0];

  // Public Supabase configuration endpoint (serves only public URL and anon key from env/files)
  if (reqUrlClean === '/api/supabase-config') {
    const envFiles = [
      path.join(__dirname, '.env.supabase'),
      path.join(__dirname, '.env.local'),
      path.join(__dirname, '.env')
    ];
    let supabaseUrl =
      process.env.SUPABASE_URL ||
      process.env.NEXT_PUBLIC_SUPABASE_URL ||
      process.env.STASHBOOK_SUPABASE_URL ||
      '';
    let supabaseAnonKey =
      process.env.SUPABASE_ANON_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
      process.env.SUPABASE_PUBLISHABLE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
      process.env.STASHBOOK_SUPABASE_ANON_KEY ||
      '';
    let geminiApiKey = process.env.GEMINI_API_KEY || '';

    for (const envPath of envFiles) {
      if (fs.existsSync(envPath)) {
        const lines = fs.readFileSync(envPath, 'utf8').split('\n');
        lines.forEach(line => {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith('#')) return;
          const idx = trimmed.indexOf('=');
          if (idx !== -1) {
            const k = trimmed.slice(0, idx).trim();
            const v = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
            if (!supabaseUrl && (k === 'SUPABASE_URL' || k === 'NEXT_PUBLIC_SUPABASE_URL' || k === 'STASHBOOK_SUPABASE_URL') && v) {
              supabaseUrl = v;
            }
            if (
              !supabaseAnonKey &&
              (k === 'SUPABASE_ANON_KEY' ||
                k === 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY' ||
                k === 'SUPABASE_PUBLISHABLE_KEY' ||
                k === 'NEXT_PUBLIC_SUPABASE_ANON_KEY' ||
                k === 'STASHBOOK_SUPABASE_ANON_KEY') &&
              v
            ) {
              supabaseAnonKey = v;
            }
            if (!geminiApiKey && k === 'GEMINI_API_KEY' && v) {
              geminiApiKey = v;
              process.env.GEMINI_API_KEY = v;
            }
          }
        });
      }
    }

    const origin = req.headers && req.headers.origin ? req.headers.origin : '*';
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
        geminiApiKey: geminiApiKey || process.env.GEMINI_API_KEY || '',
        NEXT_PUBLIC_SUPABASE_URL: supabaseUrl,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: supabaseAnonKey
      })
    );
    return;
  }

  // Delegate to Backend API Router if matching an API route
  try {
    const isApiHandled = await handleApiRoute(req, res);
    if (isApiHandled) return;
  } catch (apiErr) {
    console.error('Unhandled API Router exception:', apiErr);
    const origin = req.headers && req.headers.origin ? req.headers.origin : '*';
    res.writeHead(500, {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, apikey, x-sb-auth-token, x-business-id, x-idempotency-key, x-razorpay-signature, x-webhook-signature, x-webhook-timestamp, cf-signature',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS'
    });
    res.end(JSON.stringify({ success: false, error: 'Internal server error', details: apiErr.message }));
    return;
  }

  let reqUrl = req.url.split('?')[0];
  if (reqUrl === '/') reqUrl = '/index.html';
  if (reqUrl.startsWith('/quote/') || reqUrl === '/quote') {
    reqUrl = '/quote.html';
  }
  if (!path.extname(reqUrl)) {
    if (fs.existsSync(path.join(PUBLIC_DIR, reqUrl + '.html'))) {
      reqUrl = reqUrl + '.html';
    }
  }

  const filePath = path.join(PUBLIC_DIR, reqUrl);

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('404 Not Found');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-cache, no-store, must-revalidate, max-age=0',
      'Pragma': 'no-cache',
      'Expires': '0'
    });

    const stream = fs.createReadStream(filePath);
    stream.pipe(res);
  });
});

function startServer(port) {
  const onError = (err) => {
    if (err.code === 'EADDRINUSE') {
      console.log(`Port ${port} is in use, trying port ${Number(port) + 1}...`);
      try { server.close(); } catch (_) {}
      startServer(Number(port) + 1);
    } else {
      console.error('Server error:', err);
    }
  };

  server.once('error', onError);

  server.listen(port, () => {
    server.removeListener('error', onError);
    console.log(`⚡ StashBook Billing Platform running at http://localhost:${port}`);
  });
}

// Validate required environment variables during backend startup
config.validateEnv();

startServer(PORT);

// Initialize automated daily database cloud backup scheduler (9:00 PM IST)
dailyBackupService.startDailyBackupScheduler();

