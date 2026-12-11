const { execSync } = require('child_process');

const psql = '"C:\\Program Files\\PostgreSQL\\18\\bin\\psql.exe"';
try {
  const out = execSync(`${psql} -U postgres -h localhost -p 5432 -d postgres -c "SELECT version();"`, {
    env: { ...process.env, PGPASSWORD: process.env.DB_PASSWORD || process.env.PGPASSWORD || '' },
    encoding: 'utf8'
  });
  console.log('SUCCESS: Connected to PostgreSQL!');
  console.log(out.trim());

  // Check if database stashbook exists or create it
  try {
    const dbs = execSync(`${psql} -U postgres -h localhost -p 5432 -d postgres -t -A -c "SELECT 1 FROM pg_database WHERE datname = 'stashbook';"`, {
      env: { ...process.env, PGPASSWORD: process.env.DB_PASSWORD || process.env.PGPASSWORD || '' },
      encoding: 'utf8'
    });
    if (!dbs.trim()) {
      console.log('Database stashbook does not exist. Creating stashbook database...');
      execSync(`${psql} -U postgres -h localhost -p 5432 -d postgres -c "CREATE DATABASE stashbook;"`, {
        env: { ...process.env, PGPASSWORD: process.env.DB_PASSWORD || process.env.PGPASSWORD || '' },
        encoding: 'utf8'
      });
      console.log('Database stashbook created successfully.');
    } else {
      console.log('Database stashbook already exists.');
    }
  } catch (e) {
    console.error('Error checking/creating database stashbook:', e.message);
  }

} catch (err) {
  console.error('FAILED TO CONNECT TO POSTGRESQL:', err.message);
}
