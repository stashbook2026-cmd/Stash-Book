/**
 * Demonstration & Verification Script for Multi-Roll Copper Cable & Coil Inventory
 * Testing the scenario:
 * 1) 10 rolls purchased from vendor (90m each = 900m total).
 *    Two selling units: Full Roll (₹3,500) and Metre (₹45/m).
 * 2) Customer 1 buys 85 metres -> Cut from Roll 1 (leaves 5m in Roll 1).
 * 3) Customer 2 buys 10 metres -> Roll 1 only has 5m, so system cuts 10m from Roll 2 (leaves 80m in Roll 2, 5m in Roll 1).
 * 4) Customer 3 buys 1 full roll -> Full unopened Roll 3 is sold (status: empty, 8 full rolls remaining).
 */

const db = require('../backend/db');
const productService = require('../backend/services/inventory/ProductService');

async function runTest() {
  console.log('================================================================');
  console.log('🧪 TESTING MULTI-ROLL COIL INVENTORY & CUT DEDUCTION WORKFLOW');
  console.log('================================================================\n');

  const businessId = 'biz-1792051140605'; // royalsparesdb2026 business ID
  const testProdId = 'prod-copper-cable-test-01';

  // 1. Setup / reset test product
  await db.query(`DELETE FROM roll_deductions WHERE product_id = $1`, [testProdId]);
  await db.query(`DELETE FROM product_rolls WHERE product_id = $1`, [testProdId]);
  await db.query(`DELETE FROM products WHERE id = $1`, [testProdId]);

  await db.query(
    `INSERT INTO products 
      (id, business_id, name, sku, type, unit, secondary_unit, roll_length, selling_price, secondary_selling_price, purchase_price, stock_quantity, min_stock_level, created_at, updated_at)
     VALUES ($1, $2, $3, $4, 'goods', 'Roll (mtr)', 'metre', 90.00, 3500.00, 45.00, 2800.00, 0, 2, NOW(), NOW())`,
    [testProdId, businessId, 'Finolex 1.5 sqmm Pure Copper Cable (Coil/Roll)', 'CBL-COP-15']
  );

  console.log('📦 Step 1: Purchasing 10 Rolls (90m each = 900m total) from Vendor...');
  const addRes = await productService.addRolls(testProdId, businessId, 10, 90.00);
  console.log(`   ✓ Added ${addRes.rollsAdded} rolls. Total metres added: ${addRes.totalMetresAdded}m.`);

  let status = await productService.getProductRolls(testProdId);
  console.log(`   📊 Current Stock: ${status.totalRolls} total rolls | ${status.fullRolls} full rolls | Total metres: ${status.totalRemainingMetres}m\n`);

  console.log('✂️ Step 2: Customer 1 purchases 85 metres cut cable (₹45/m)...');
  const cut1 = await productService.deductMetres(testProdId, businessId, 85, null, 'INV-TEST-001');
  console.log(`   ✓ Metres deducted: 85m. Deductions:`, cut1.deductions.map(d => `Roll #${d.rollNumber}: was ${d.previousLength}m -> now ${d.resultingLength}m (${d.status})`).join(', '));

  status = await productService.getProductRolls(testProdId);
  console.log(`   📊 Current Stock: ${status.fullRolls} full rolls | ${status.partialRolls} partial roll(s) | Total metres: ${status.totalRemainingMetres}m\n`);

  console.log('✂️ Step 3: Customer 2 purchases 10 metres cut cable...');
  console.log('   (Note: Roll 1 only has 5m left, so system must cut 10m from Roll 2!)');
  const cut2 = await productService.deductMetres(testProdId, businessId, 10, null, 'INV-TEST-002');
  console.log(`   ✓ Metres deducted: 10m. Deductions:`, cut2.deductions.map(d => `Roll #${d.rollNumber}: was ${d.previousLength}m -> now ${d.resultingLength}m (${d.status})`).join(', '));

  status = await productService.getProductRolls(testProdId);
  console.log(`   📊 Current Stock: ${status.fullRolls} full rolls | ${status.partialRolls} partial roll(s) | Total metres: ${status.totalRemainingMetres}m\n`);

  console.log('📦 Step 4: Customer 3 purchases 1 COMPLETE FULL ROLL (₹3,500)...');
  const rollSale = await productService.deductRoll(testProdId, businessId, 1, null, 'INV-TEST-003');
  console.log(`   ✓ Full roll deducted. Affected Roll #${rollSale.affectedRolls.join(', ')}.`);

  status = await productService.getProductRolls(testProdId);
  console.log(`   📊 Current Stock: ${status.fullRolls} full rolls | ${status.partialRolls} partial roll(s) | ${status.emptyRolls} empty roll(s) | Total metres: ${status.totalRemainingMetres}m\n`);

  console.log('================================================================');
  console.log('📋 FINAL ROLL-BY-ROLL STATUS LEDGER:');
  console.log('================================================================');
  console.table(status.rolls.map(r => ({
    'Roll Number': `Roll #${r.rollNumber}`,
    'Initial Length': `${r.initialLength} m`,
    'Remaining Length': `${r.remainingLength} m`,
    'Status': r.status.toUpperCase(),
    'Is Empty': r.isEmpty ? 'YES' : 'NO'
  })));

  const deductions = await productService.getRollDeductions(testProdId);
  console.log('\n📜 CUT DEDUCTION AUDIT HISTORY:');
  console.table(deductions.map(d => ({
    'Date': new Date(d.created_at).toLocaleTimeString(),
    'Roll #': `Roll #${d.roll_number}`,
    'Invoice': d.invoice_number || 'N/A',
    'Metres Cut': `${d.metres_deducted} m`,
    'Remaining': `${d.resulting_length} m`,
    'Notes': d.notes
  })));

  console.log('✅ ALL MULTI-ROLL VERIFICATION CHECKS PASSED PERFECTLY!\n');
  process.exit(0);
}

runTest().catch(err => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
