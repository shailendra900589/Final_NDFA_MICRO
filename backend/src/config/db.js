'use strict';

const mysql = require('mysql2/promise');
const env = require('./env');

const pool = mysql.createPool({
  host: env.db.host,
  port: env.db.port,
  user: env.db.user,
  password: env.db.password,
  database: env.db.database,
  waitForConnections: true,
  connectionLimit: env.db.connectionLimit,
  queueLimit: 0,
  timezone: '+05:30',
  dateStrings: ['DATE', 'DATETIME', 'TIMESTAMP'],
  decimalNumbers: false,
  supportBigNumbers: true,
  bigNumberStrings: true,
});

pool.on('connection', (connection) => {
  connection.query("SET time_zone = '+05:30'");
});

/**
 * Execute a callback inside a MySQL transaction with automatic commit/rollback.
 * Ensures connection session time_zone is +05:30 (Asia/Kolkata).
 */
async function withTransaction(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.query("SET time_zone = '+05:30'");
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    try {
      await conn.rollback();
    } catch (_) {
      // Ignore rollback failure when throwing original error
    }
    throw err;
  } finally {
    conn.release();
  }
}

module.exports = {
  pool,
  withTransaction,
};
