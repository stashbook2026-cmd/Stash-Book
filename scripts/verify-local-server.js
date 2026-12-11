const assert = require('assert');

async function testLocalServer() {
  console.log('Testing localhost:3030 endpoints...');
  
  // 1. Fetch index.html
  const res = await fetch('http://localhost:3030/');
  assert.strictEqual(res.status, 200, 'index.html must return 200 OK');
  const html = await res.text();
  
  assert.ok(html.includes('id="app-init-loader"'), 'app-init-loader must exist');
  assert.ok(html.includes('id="auth-toggle-pwd-btn"'), 'auth-toggle-pwd-btn must exist');
  assert.ok(html.includes('id="auth-signup-toggle-pwd-btn"'), 'auth-signup-toggle-pwd-btn must exist');
  assert.ok(html.includes('data-view="vendor-ledger"'), 'Vendor Ledger nav item must exist');
  assert.ok(!html.includes('1-Click Demo Login'), 'Demo login must be removed');
  assert.ok(!html.includes('admin@stashbook.io'), 'Hardcoded credentials must be removed');
  console.log('  [PASS] index.html structure and real auth elements verified');

  // 2. Fetch Supabase config endpoint
  const cfgRes = await fetch('http://localhost:3030/api/supabase-config');
  assert.strictEqual(cfgRes.status, 200, '/api/supabase-config must return 200 OK');
  const cfg = await cfgRes.json();
  assert.ok(typeof cfg === 'object', 'Config must return JSON object');
  console.log('  [PASS] /api/supabase-config endpoint verified');

  // 3. Static CSS check
  const cssRes = await fetch('http://localhost:3030/css/upgrade.css');
  assert.strictEqual(cssRes.status, 200, 'upgrade.css must return 200 OK');
  const css = await cssRes.text();
  assert.ok(css.includes('overflow-x: hidden'), 'Zero horizontal scroll rule must exist');
  assert.ok(css.includes('sidebar-backdrop'), 'sidebar-backdrop class must exist');
  console.log('  [PASS] upgrade.css responsive rules verified');

  // 4. Static JS check
  const jsRes = await fetch('http://localhost:3030/js/api-client.js');
  assert.strictEqual(jsRes.status, 200, 'api-client.js must return 200 OK');
  const js = await jsRes.text();
  assert.ok(js.includes('getCurrentUserBusinessId'), 'getCurrentUserBusinessId must exist');
  assert.ok(!js.includes('/api/auth/login'), 'Legacy auth endpoint call must be removed');
  console.log('  [PASS] api-client.js Supabase integrations verified');

  console.log('\nAll local server tests passed successfully!');
}

testLocalServer().catch(err => {
  console.error('Test failed:', err);
  process.exit(1);
});
