/**
 * StashBook Web-to-Mobile Conversion Verification Script
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
let pass = 0;
let fail = 0;

function assert(condition, name) {
  if (condition) {
    console.log(`  ✓ ${name}`);
    pass++;
  } else {
    console.error(`  ✕ FAILED: ${name}`);
    fail++;
  }
}

console.log('📱 Verifying StashBook Mobile Conversion Setup...\n');

// 1. Capacitor Config
console.log('[Check 1] Capacitor Configuration:');
const capConfigPath = path.join(ROOT, 'capacitor.config.json');
assert(fs.existsSync(capConfigPath), 'capacitor.config.json exists');
const capConfig = JSON.parse(fs.readFileSync(capConfigPath, 'utf8'));
assert(capConfig.appName === 'StashBook', 'App Name is set to "StashBook"');
assert(capConfig.server && capConfig.server.androidScheme === 'https', 'Android WebView scheme is https');
assert(capConfig.server && capConfig.server.cleartext === true, 'Cleartext network traffic enabled');

// 2. Android Manifest & Strings
console.log('\n[Check 2] Native Android Configuration:');
const manifestPath = path.join(ROOT, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
const manifest = fs.readFileSync(manifestPath, 'utf8');
assert(manifest.includes('android.permission.CAMERA'), 'Camera permission included in AndroidManifest.xml');
assert(manifest.includes('android.permission.INTERNET'), 'Internet permission included in AndroidManifest.xml');

const stringsPath = path.join(ROOT, 'android', 'app', 'src', 'main', 'res', 'values', 'strings.xml');
const strings = fs.readFileSync(stringsPath, 'utf8');
assert(strings.includes('<string name="app_name">StashBook</string>'), 'App name is "StashBook" in strings.xml');

// 3. Android Assets Sync
console.log('\n[Check 3] Android Assets Synchronization:');
const androidIndex = path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'public', 'index.html');
const androidEnv = path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'public', 'js', 'supabase-env.js');
const androidCapConfig = path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'capacitor.config.json');
assert(fs.existsSync(androidIndex), 'index.html synced to android assets');
assert(fs.existsSync(androidEnv), 'supabase-env.js synced to android assets');
assert(fs.existsSync(androidCapConfig), 'capacitor.config.json synced to android assets');

// 4. API Client Mobile Routing
console.log('\n[Check 4] API Client Mobile Routing:');
const apiClientCode = fs.readFileSync(path.join(ROOT, 'public', 'js', 'api-client.js'), 'utf8');
assert(apiClientCode.includes('isCapacitor'), 'ApiClient detects isCapacitor environment');
assert(apiClientCode.includes('window.STASHBOOK_SUPABASE_URL'), 'ApiClient routes Capacitor to Supabase URL');

// 5. CSS Safe Areas
console.log('\n[Check 5] UI Safe-Area Notch Insets:');
const layoutCss = fs.readFileSync(path.join(ROOT, 'public', 'css', 'layout.css'), 'utf8');
assert(layoutCss.includes('safe-area-inset-top'), 'layout.css includes safe-area-inset-top');
assert(layoutCss.includes('safe-area-inset-bottom'), 'layout.css includes safe-area-inset-bottom');

// 6. Package.json scripts
console.log('\n[Check 6] Package.json Mobile Scripts:');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
assert(Boolean(pkg.scripts['mobile:build']), 'mobile:build script exists');
assert(Boolean(pkg.scripts['mobile:sync']), 'mobile:sync script exists');
assert(Boolean(pkg.scripts['mobile:android']), 'mobile:android script exists');

console.log(`\n=============================================`);
console.log(`Results: ${pass} Passed, ${fail} Failed`);
if (fail === 0) {
  console.log('🎉 ALL MOBILE INTEGRATION CHECKS PASSED!');
} else {
  process.exit(1);
}
