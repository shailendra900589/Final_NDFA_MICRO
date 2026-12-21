'use strict';

const env = require('./config/env');
const { pool } = require('./config/db');
const { createApp } = require('./app');

async function start() {
  await pool.query("SET time_zone = '+05:30'");
  const app = createApp();
  const server = app.listen(env.port, () => {
    console.log(`NirmalDhara backend listening on http://localhost:${env.port} (DB: ${env.db.database}, TZ: ${env.tz})`);
  });
  server.requestTimeout = 300000;
  server.headersTimeout = 65000;
}

start().catch((err) => {
  console.error('Failed to start backend server:', err);
  process.exit(1);
});
