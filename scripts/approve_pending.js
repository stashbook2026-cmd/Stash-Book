const db = require('../backend/db');
(async () => {
  try {
    const res = await db.query("UPDATE businesses SET approval_status = 'approved' WHERE approval_status = 'pending' RETURNING id, name, email, approval_status;");
    console.log('✅ Approved pending businesses:', res.rows);
    process.exit(0);
  } catch(e) {
    console.error(e);
    process.exit(1);
  }
})();
