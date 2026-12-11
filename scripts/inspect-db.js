const { execSync } = require('child_process');

const psql = '"C:\\Program Files\\PostgreSQL\\18\\bin\\psql.exe"';
try {
  const out = execSync(`${psql} -U postgres -h localhost -p 5432 -d stashbook -c "\\dt"`, {
    env: { ...process.env, PGPASSWORD: process.env.DB_PASSWORD || process.env.PGPASSWORD || '' },
    encoding: 'utf8'
  });
  console.log('PostgreSQL Tables in stashbook:');
  console.log(out.trim());
} catch (err) {
  console.error('Error:', err.message);
}
