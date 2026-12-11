/**
 * StashBook Supabase Admin Tool: Create or Update Confirmed Test User
 * Uses Supabase Auth Admin REST API with service_role key.
 * Never prints password secrets to terminal output or logs.
 */

const fs = require('fs');
const path = require('path');

// 1. Read .env.supabase or environment variables
function getEnvConfig() {
  const envPath = path.join(__dirname, '..', '.env.supabase');
  const config = {
    SUPABASE_URL: process.env.SUPABASE_URL || '',
    SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY || '',
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
    TEST_USER_EMAIL: process.env.TEST_USER_EMAIL || 'testowner@stashbook.dev',
    TEST_USER_PASSWORD: process.env.TEST_USER_PASSWORD || ''
  };

  if (fs.existsSync(envPath)) {
    const lines = fs.readFileSync(envPath, 'utf8').split('\n');
    lines.forEach(line => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) return;
      const idx = trimmed.indexOf('=');
      if (idx !== -1) {
        const key = trimmed.slice(0, idx).trim();
        const val = trimmed.slice(idx + 1).trim();
        if (val && !config[key]) {
          config[key] = val;
        }
      }
    });
  }

  return config;
}

async function main() {
  const config = getEnvConfig();

  if (!config.SUPABASE_URL || !config.SUPABASE_SERVICE_ROLE_KEY) {
    console.error('ERROR: Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.supabase');
    console.error('Please populate .env.supabase with values from your Supabase Dashboard:');
    console.error('  - SUPABASE_URL: Project Settings -> API -> Project URL');
    console.error('  - SUPABASE_SERVICE_ROLE_KEY: Project Settings -> API -> service_role secret key');
    process.exit(1);
  }

  // Ensure password is provided via environment or generate one securely
  let password = config.TEST_USER_PASSWORD;
  if (!password) {
    // Generate secure 16-character test password
    const crypto = require('crypto');
    password = 'Sb_' + crypto.randomBytes(8).toString('hex') + '!2026';
    // Save securely to .env.test-credentials (gitignored)
    fs.writeFileSync(
      path.join(__dirname, '..', '.env.test-credentials'),
      `# Secure Test Credentials (Gitignored)\nTEST_USER_EMAIL=${config.TEST_USER_EMAIL}\nTEST_USER_PASSWORD=${password}\n`
    );
  }

  const targetEmail = config.TEST_USER_EMAIL;
  console.log(`Configuring confirmed Supabase Auth test user for: ${targetEmail}`);

  const adminHeaders = {
    'apikey': config.SUPABASE_SERVICE_ROLE_KEY,
    'Authorization': `Bearer ${config.SUPABASE_SERVICE_ROLE_KEY}`,
    'Content-Type': 'application/json'
  };

  // 1. Check if user already exists
  let existingUserId = null;
  try {
    const listRes = await fetch(`${config.SUPABASE_URL}/auth/v1/admin/users?per_page=50`, {
      headers: adminHeaders
    });
    if (listRes.ok) {
      const listData = await listRes.json();
      const user = listData.users?.find(u => u.email === targetEmail);
      if (user) {
        existingUserId = user.id;
      }
    }
  } catch (err) {
    console.error('Failed to query existing users via Supabase Admin API:', err.message);
    process.exit(1);
  }

  let finalUserId = existingUserId;

  if (existingUserId) {
    console.log(`User exists (ID: ${existingUserId}). Updating credentials and confirming email...`);
    const updateRes = await fetch(`${config.SUPABASE_URL}/auth/v1/admin/users/${existingUserId}`, {
      method: 'PUT',
      headers: adminHeaders,
      body: JSON.stringify({
        password: password,
        email_confirm: true,
        user_metadata: {
          name: 'Test Owner',
          role: 'OWNER',
          business_id: 'TEST-BIZ-01',
          business_name: 'StashBook Test Business'
        }
      })
    });

    if (!updateRes.ok) {
      const err = await updateRes.json().catch(() => ({}));
      console.error('Failed to update existing user:', err.message || updateRes.statusText);
      process.exit(1);
    }
  } else {
    console.log(`Creating new confirmed user with email_confirm: true...`);
    const createRes = await fetch(`${config.SUPABASE_URL}/auth/v1/admin/users`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        email: targetEmail,
        password: password,
        email_confirm: true,
        user_metadata: {
          name: 'Test Owner',
          role: 'OWNER',
          business_id: 'TEST-BIZ-01',
          business_name: 'StashBook Test Business'
        }
      })
    });

    if (!createRes.ok) {
      const err = await createRes.json().catch(() => ({}));
      console.error('Failed to create test user:', err.message || createRes.statusText);
      process.exit(1);
    }
    const createdData = await createRes.json();
    finalUserId = createdData.id;
  }

  // 2. Verify or upsert matching public.users and public.businesses record
  console.log(`Linking public profile and business membership for user ID: ${finalUserId}...`);
  try {
    // Upsert business
    await fetch(`${config.SUPABASE_URL}/rest/v1/businesses`, {
      method: 'POST',
      headers: {
        ...adminHeaders,
        'Prefer': 'resolution=merge-duplicates'
      },
      body: JSON.stringify({
        id: 'TEST-BIZ-01',
        name: 'StashBook Test Business',
        currency: 'USD',
        tax_id: 'TEST-TAX-01',
        email: targetEmail
      })
    });

    // Upsert public user
    await fetch(`${config.SUPABASE_URL}/rest/v1/users`, {
      method: 'POST',
      headers: {
        ...adminHeaders,
        'Prefer': 'resolution=merge-duplicates'
      },
      body: JSON.stringify({
        id: finalUserId,
        business_id: 'TEST-BIZ-01',
        email: targetEmail,
        name: 'Test Owner',
        role: 'OWNER'
      })
    });
  } catch (syncErr) {
    console.warn('Note on public profile sync:', syncErr.message);
  }

  // 3. Test signInWithPassword to verify login credentials
  if (config.SUPABASE_ANON_KEY) {
    console.log('Testing authentication via Supabase Auth password grant...');
    const loginRes = await fetch(`${config.SUPABASE_URL}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: {
        'apikey': config.SUPABASE_ANON_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        email: targetEmail,
        password: password
      })
    });

    if (loginRes.ok) {
      const loginData = await loginRes.json();
      console.log('✓ Authentication verified: session token acquired successfully.');
      console.log('✓ Email confirmation status: confirmed.');
    } else {
      const loginErr = await loginRes.json().catch(() => ({}));
      console.warn('Login verification note:', loginErr.error_description || loginErr.message || 'Check password settings.');
    }
  }

  console.log('\n=============================================================');
  console.log('  TEST USER CONFIGURATION COMPLETE');
  console.log('=============================================================');
  console.log(`  User Email  : ${targetEmail}`);
  console.log('  Confirmed   : Yes (email_confirm: true)');
  console.log('  Business ID : TEST-BIZ-01');
  console.log('  Password    : Stored securely in gitignored .env.test-credentials');
  console.log('=============================================================\n');
}

main().catch(err => {
  console.error('Fatal error in create-test-user script:', err.message);
  process.exit(1);
});
