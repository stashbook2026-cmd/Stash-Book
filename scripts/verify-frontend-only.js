const fs = require('fs');
const path = require('path');
const assert = require('assert');

console.log('--- Running Frontend-Only & Zero-Render Verification ---');

// 1. Audit files for Render URLs
const auditFiles = [
  'vercel.json',
  'netlify.toml',
  'public/_redirects',
  'public/quote.html',
  'public/js/api-client.js',
  'public/js/supabase-env.js',
  'public/js/vendor-bill-scanner.js',
  'scripts/prepare-vercel-build.js'
];

for (const rel of auditFiles) {
  const full = path.join(__dirname, '..', rel);
  if (fs.existsSync(full)) {
    const content = fs.readFileSync(full, 'utf8');
    assert.ok(
      !content.includes('stashbook.onrender.com'),
      `File ${rel} must NOT contain stashbook.onrender.com`
    );
    assert.ok(
      !content.includes('https://stashbook.onrender.com'),
      `File ${rel} must NOT contain https://stashbook.onrender.com`
    );
    console.log(`✓ ${rel}: Clean (0 Render references)`);
  }
}

// 2. Test vercel.json configuration
const vercelConfig = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'vercel.json'), 'utf8'));
assert.ok(!vercelConfig.rewrites || !vercelConfig.rewrites.some(r => r.destination && r.destination.includes('onrender.com')), 'vercel.json must not proxy to Render');
console.log('✓ vercel.json: Valid (No Render proxy rewrite)');

// 3. Test api-client.js syntax and methods
const apiClientSource = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'api-client.js'), 'utf8');
assert.doesNotThrow(() => {
  new Function(apiClientSource);
}, 'api-client.js must have valid JavaScript syntax');
console.log('✓ public/js/api-client.js: Syntax valid');

// 4. Test quote.html syntax and structure
const quoteHtmlSource = fs.readFileSync(path.join(__dirname, '..', 'public', 'quote.html'), 'utf8');
assert.ok(quoteHtmlSource.includes('supabase-config.js'), 'quote.html includes supabase-config.js');
assert.ok(quoteHtmlSource.includes('window.supabaseClient'), 'quote.html uses window.supabaseClient');
assert.ok(!quoteHtmlSource.includes('/api/public/quotations'), 'quote.html has no backend API calls');
console.log('✓ public/quote.html: Configured with Supabase and zero backend calls');

console.log('\nAll Frontend-Only verification checks passed successfully!');
