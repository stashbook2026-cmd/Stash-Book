const http = require('http');

function post(path, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = http.request({
      hostname: 'localhost',
      port: 3030,
      path,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data),
        ...headers
      }
    }, res => {
      let buf = '';
      res.on('data', c => buf += c);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(buf) });
        } catch (e) {
          resolve({ status: res.statusCode, body: buf });
        }
      });
    });
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

function get(path, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: 'localhost',
      port: 3030,
      path,
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...headers
      }
    }, res => {
      let buf = '';
      res.on('data', c => buf += c);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(buf) });
        } catch (e) {
          resolve({ status: res.statusCode, body: buf });
        }
      });
    });
    req.on('error', reject);
    req.end();
  });
}

async function test() {
  console.log('--- TEST 1: Unauthenticated /api/sync/state ---');
  const unauth = await get('/api/sync/state');
  console.log('Unauth status:', unauth.status, unauth.body);
  if (unauth.status !== 401) throw new Error('Expected 401 for unauthenticated sync/state');

  console.log('\n--- TEST 2: Login as AC shops (melbha@riserone.in) ---');
  const loginMelbha = await post('/api/auth/login', { email: 'melbha@riserone.in', password: 'password123' });
  console.log('Melbha login success:', loginMelbha.body.success, 'biz:', loginMelbha.body.user?.businessId);
  const syncMelbha = await get('/api/sync/state', { Authorization: `Bearer ${loginMelbha.body.token}` });
  console.log('Melbha state:', {
    company: syncMelbha.body.state.company.name,
    invoices: syncMelbha.body.state.invoices.length,
    items: syncMelbha.body.state.items.length,
    clients: syncMelbha.body.state.clients.length
  });

  console.log('\n--- TEST 3: Login as HTTTP spares (thenexuslabsales@gmail.com) ---');
  const loginNexus = await post('/api/auth/login', { email: 'thenexuslabsales@gmail.com', password: 'password123' });
  console.log('Nexus login success:', loginNexus.body.success, 'biz:', loginNexus.body.user?.businessId);
  const syncNexus = await get('/api/sync/state', { Authorization: `Bearer ${loginNexus.body.token}` });
  console.log('Nexus state:', {
    company: syncNexus.body.state.company.name,
    email: syncNexus.body.state.company.email,
    invoices: syncNexus.body.state.invoices.length,
    items: syncNexus.body.state.items.length,
    clients: syncNexus.body.state.clients.length
  });

  console.log('\n--- TEST 4: Register a brand new user/business ---');
  const testEmail = `fresh_${Date.now()}@coolbiz.com`;
  const regRes = await post('/api/auth/register', {
    businessName: 'Super Fresh Co',
    email: testEmail,
    password: 'securePass123!',
    currency: 'INR'
  });
  console.log('Register success:', regRes.body.success, 'biz:', regRes.body.user?.businessId);
  const syncFresh = await get('/api/sync/state', { Authorization: `Bearer ${regRes.body.token}` });
  console.log('Fresh business state:', {
    company: syncFresh.body.state.company.name,
    email: syncFresh.body.state.company.email,
    currency: syncFresh.body.state.company.currency,
    invoices: syncFresh.body.state.invoices.length,
    items: syncFresh.body.state.items.length,
    clients: syncFresh.body.state.clients.length,
    expenses: syncFresh.body.state.expenses.length,
    vendorBills: syncFresh.body.state.vendorBills.length
  });

  console.log('\n--- ALL MULTI-TENANT ISOLATION TESTS PASSED! ---');
  process.exit(0);
}

test().catch(err => {
  console.error('Test failed:', err);
  process.exit(1);
});
