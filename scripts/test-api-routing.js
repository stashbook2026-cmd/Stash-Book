/**
 * Test script for StashBook API Routing and Production Endpoints.
 */

const https = require('https');
const http = require('http');
const fs = require('fs');
const path = require('path');

function request(urlStr, options = {}, postData = null) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);
    const transport = parsed.protocol === 'https:' ? https : http;

    const reqOpts = {
      hostname: parsed.hostname,
      port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
      path: parsed.pathname + parsed.search,
      method: options.method || 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {})
      },
      timeout: 30000
    };

    const req = transport.request(reqOpts, (res) => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, data: JSON.parse(body), headers: res.headers });
        } catch (_) {
          resolve({ status: res.statusCode, raw: body, headers: res.headers });
        }
      });
    });

    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Request timed out'));
    });

    if (postData) {
      req.write(typeof postData === 'string' ? postData : JSON.stringify(postData));
    }
    req.end();
  });
}

async function runTests() {
  console.log('======================================================');
  console.log('⚡ STASHBOOK API ROUTING & PRODUCTION VERIFICATION');
  console.log('======================================================\n');

  let passed = 0;
  let total = 0;

  function assert(condition, message) {
    total++;
    if (condition) {
      console.log(`  ✓ ${message}`);
      passed++;
    } else {
      console.error(`  ✕ FAILED: ${message}`);
    }
  }

  // 1. Verify netlify.toml and public/_redirects
  console.log('[Test 1] Verifying Netlify redirect configurations...');
  const netlifyToml = fs.readFileSync(path.join(__dirname, '..', 'netlify.toml'), 'utf8');
  assert(
    netlifyToml.includes('from = "/api/*"') &&
    netlifyToml.includes('to = "https://stashbook.onrender.com/api/:splat"') &&
    netlifyToml.includes('status = 200') &&
    netlifyToml.includes('force = true'),
    'netlify.toml has correct 200 force proxy redirect for /api/*'
  );

  const redirectsContent = fs.readFileSync(path.join(__dirname, '..', 'public', '_redirects'), 'utf8');
  const lines = redirectsContent.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#'));
  assert(
    lines[0].includes('/api/*') && lines[0].includes('https://stashbook.onrender.com/api/:splat'),
    'public/_redirects has /api/* proxy as the FIRST active rule'
  );
  assert(
    lines[0].includes('200!'),
    'public/_redirects uses 200! force proxy syntax'
  );

  // 2. Verify ApiClient URL resolution logic
  console.log('\n[Test 2] Verifying ApiClient URL resolution & normalization...');
  const apiClientCode = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'api-client.js'), 'utf8');

  // Evaluate in simulated contexts
  function testClient(hostname, globalVars = {}) {
    const mockWindow = {
      location: { hostname },
      ...globalVars
    };
    const fn = new Function('window', 'localStorage', `${apiClientCode}; return { ApiClient, client: window.apiClient };`);
    const mockStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    return fn(mockWindow, mockStorage);
  }

  // Localhost
  const localEnv = testClient('localhost');
  assert(localEnv.client.baseUrl === '', 'Localhost resolves baseUrl to empty string (local dev server)');
  assert(localEnv.client.buildUrl('/api/clients') === '/api/clients', 'Localhost buildUrl(/api/clients) returns /api/clients');

  // 127.0.0.1
  const ipEnv = testClient('127.0.0.1');
  assert(ipEnv.client.baseUrl === '', '127.0.0.1 resolves baseUrl to empty string');

  // Netlify production domain
  const netlifyEnv = testClient('stashbookbilling.netlify.app');
  assert(netlifyEnv.client.baseUrl === 'https://stashbook.onrender.com', 'Netlify production resolves baseUrl to https://stashbook.onrender.com');
  assert(
    netlifyEnv.client.buildUrl('/api/clients') === 'https://stashbook.onrender.com/api/clients',
    'Netlify production buildUrl(/api/clients) returns https://stashbook.onrender.com/api/clients'
  );

  // Test no duplicate /api/api
  const clientWithApiSuffix = new netlifyEnv.ApiClient('https://stashbook.onrender.com/api');
  assert(
    clientWithApiSuffix.buildUrl('/api/clients') === 'https://stashbook.onrender.com/api/clients',
    'No /api/api/... generated if baseUrl ends with /api'
  );

  // Test no trailing slash duplicate
  const clientWithSlash = new netlifyEnv.ApiClient('https://stashbook.onrender.com/');
  assert(
    clientWithSlash.buildUrl('/api/clients') === 'https://stashbook.onrender.com/api/clients',
    'No double slash generated if baseUrl has trailing slash'
  );

  // Test absolute URL passed directly
  assert(
    netlifyEnv.client.buildUrl('https://stashbook.onrender.com/api/clients') === 'https://stashbook.onrender.com/api/clients',
    'Absolute URL is not doubled'
  );

  // Test Vite env variable
  const viteEnv = testClient('custom-domain.com', { VITE_API_URL: 'https://custom-backend.com' });
  assert(viteEnv.client.baseUrl === 'https://custom-backend.com', 'VITE_API_URL is respected when present');

  // 3. Verify Render backend live production endpoints
  console.log('\n[Test 3] Verifying live Render backend production endpoints...');
  const RENDER_BASE = 'https://stashbook.onrender.com';

  // GET /api/config
  const configRes = await request(`${RENDER_BASE}/api/config`);
  assert(configRes.status === 200, `GET ${RENDER_BASE}/api/config returned 200 OK`);

  // GET /api/sync/state
  const stateRes = await request(`${RENDER_BASE}/api/sync/state`);
  assert(stateRes.status === 200 && stateRes.data.success, `GET ${RENDER_BASE}/api/sync/state returned 200 OK`);

  // GET /api/invoices
  const invoicesRes = await request(`${RENDER_BASE}/api/invoices`);
  assert(invoicesRes.status === 200 && invoicesRes.data.success, `GET ${RENDER_BASE}/api/invoices returned 200 OK`);

  // GET /api/quotations
  const quotesRes = await request(`${RENDER_BASE}/api/quotations`);
  assert(quotesRes.status === 200 && quotesRes.data.success, `GET ${RENDER_BASE}/api/quotations returned 200 OK`);

  // GET /api/vendors
  const vendorsRes = await request(`${RENDER_BASE}/api/vendors`);
  assert(vendorsRes.status === 200 && vendorsRes.data.success, `GET ${RENDER_BASE}/api/vendors returned 200 OK`);

  // GET /api/products
  const productsRes = await request(`${RENDER_BASE}/api/products`);
  assert(productsRes.status === 200 && productsRes.data.success, `GET ${RENDER_BASE}/api/products returned 200 OK`);

  // GET /api/payments/overview
  const paymentsRes = await request(`${RENDER_BASE}/api/payments/overview`);
  assert(paymentsRes.status === 200 && paymentsRes.data.success, `GET ${RENDER_BASE}/api/payments/overview returned 200 OK`);

  // 4. Test Client Creation and PostgreSQL Persistence on Render backend
  console.log('\n[Test 4] Testing Client POST and PostgreSQL Persistence on Render backend...');
  const testClientPayload = {
    name: `Enterprise Client ${Date.now()}`,
    email: `client_${Date.now()}@testcorp.com`,
    phone: '+91 98765 43210',
    address: '45 Tech Boulevard, Cyber City',
    gstin: '29ABCDE1234F1Z5'
  };

  const createClientRes = await request(`${RENDER_BASE}/api/clients`, { method: 'POST' }, testClientPayload);
  assert(createClientRes.status === 200 || createClientRes.status === 201, `POST ${RENDER_BASE}/api/clients returned status ${createClientRes.status}`);
  const createdClient = createClientRes.data.client || createClientRes.data;
  assert(createdClient && (createdClient.id || createdClient.name === testClientPayload.name), `Client created successfully (ID: ${createdClient.id || 'N/A'})`);

  // Re-fetch clients to verify persistence in PostgreSQL
  const clientsListRes = await request(`${RENDER_BASE}/api/clients`);
  assert(clientsListRes.status === 200 && clientsListRes.data.success, `GET ${RENDER_BASE}/api/clients returned 200 OK`);
  const foundClient = (clientsListRes.data.clients || []).find(c => c.name === testClientPayload.name || c.email === testClientPayload.email);
  assert(!!foundClient, `Newly created client is persisted in PostgreSQL and returned on reload`);

  // 5. Test local server endpoint compatibility
  console.log('\n[Test 5] Testing Localhost development backend...');
  const localStateRes = await request('http://localhost:3030/api/sync/state');
  assert(localStateRes.status === 200 && localStateRes.data.success, 'Localhost server responds with 200 on /api/sync/state');

  console.log(`\n======================================================`);
  console.log(`SUMMARY: ${passed}/${total} assertions passed.`);
  if (passed === total) {
    console.log('✅ ALL API ROUTING & PERSISTENCE TESTS PASSED (100%)');
  } else {
    console.log('⚠️ SOME TESTS FAILED');
  }
  console.log('======================================================\n');
}

runTests().catch(err => {
  console.error('Test execution error:', err);
});
