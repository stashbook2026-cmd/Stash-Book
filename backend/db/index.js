/**
 * StashBook PostgreSQL Connection Pool & Query Interface
 * Production-ready connection pooling with transaction support and NUMERIC parsing.
 */

const { Pool, types } = require('pg');
const path = require('path');
const config = require('../config');

// Parse PostgreSQL NUMERIC / DECIMAL (type ID 1700) as float in JS for math
// (or preserves exact string if needed)
types.setTypeParser(1700, (val) => (val === null ? 0 : parseFloat(val)));
// Parse PostgreSQL DATE (type ID 1082) as exact YYYY-MM-DD string to avoid timezone drift
if (config && typeof config.reloadEnv === 'function') {
  config.reloadEnv();
}

const DEFAULT_CLOUD_DB = 'postgresql://postgres.zrpchnadazzryovzhiwe:RoyalSpares%402026@aws-0-ap-northeast-1.pooler.supabase.com:6543/postgres';

let rawConnStr = (process.env.DATABASE_URL && process.env.DATABASE_URL.trim()) || 
  (process.env.DB_HOST && process.env.DB_HOST !== 'localhost' ? 
    `postgresql://${process.env.DB_USER || 'postgres'}:${encodeURIComponent(process.env.DB_PASSWORD || '')}@${process.env.DB_HOST}:${process.env.DB_PORT || '5432'}/${process.env.DB_NAME || 'stashbook'}` : 
    DEFAULT_CLOUD_DB);

// Automatically translate IPv6-only direct Supabase host to IPv4-compatible connection pooler
if (rawConnStr.includes('db.zrpchnadazzryovzhiwe.supabase.co')) {
  rawConnStr = rawConnStr
    .replace('db.zrpchnadazzryovzhiwe.supabase.co:5432', 'aws-0-ap-northeast-1.pooler.supabase.com:6543')
    .replace('db.zrpchnadazzryovzhiwe.supabase.co', 'aws-0-ap-northeast-1.pooler.supabase.com:6543')
    .replace('postgres:RoyalSpares', 'postgres.zrpchnadazzryovzhiwe:RoyalSpares');
}

const connectionString = rawConnStr;

const isCloudDb = connectionString.includes('neon.tech') || 
                  connectionString.includes('sslmode=') || 
                  connectionString.includes('supabase.co') ||
                  connectionString.includes('pooler.supabase.com');

// Strip sslmode parameter so pg-connection-string does not override ssl.rejectUnauthorized = false
const poolConnectionString = isCloudDb ?
  connectionString.replace(/([?&])sslmode=[^&]+(&|$)/, '$1').replace(/[?&]$/, '') :
  connectionString;

const pool = new Pool({
  connectionString: poolConnectionString,
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 25000,
  ...(isCloudDb ? { ssl: { rejectUnauthorized: false } } : {})
});

pool.on('error', (err) => {
  console.error('Unexpected error on idle PostgreSQL client:', err);
});

/**
 * Execute a SQL query with parameters
 * @param {string} text 
 * @param {any[]} params 
 */
async function query(text, params = []) {
  const start = Date.now();
  try {
    const res = await pool.query(text, params);
    return res;
  } catch (err) {
    console.error(`PostgreSQL Query Error: ${err.message}`, { text, params });
    throw err;
  }
}

/**
 * Acquire a single client from the pool
 */
async function getClient() {
  const client = await pool.connect();
  return client;
}

/**
 * Execute a callback inside an ACID transaction
 * Automatically handles BEGIN, COMMIT, and ROLLBACK
 * @param {Function} callback (client) => Promise<any>
 */
async function withTransaction(callback) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Check PostgreSQL connectivity
 */
async function healthCheck() {
  try {
    const res = await query('SELECT version(), current_database() as db;');
    return {
      connected: true,
      database: res.rows[0].db,
      version: res.rows[0].version
    };
  } catch (err) {
    return {
      connected: false,
      error: err.message
    };
  }
}

module.exports = {
  pool,
  query,
  getClient,
  withTransaction,
  healthCheck
};
