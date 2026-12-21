'use strict';

const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../../.env'), quiet: true });

if (!process.env.TZ) {
  process.env.TZ = 'Asia/Kolkata';
}

const env = {
  port: Number(process.env.PORT || 3000),
  nodeEnv: process.env.NODE_ENV || 'development',
  tz: process.env.TZ || 'Asia/Kolkata',
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'nirmaldharadb_dev',
    connectionLimit: Number(process.env.DB_CONNECTION_LIMIT || 10),
  },
  session: {
    secret: process.env.SESSION_SECRET || require('crypto').randomBytes(32).toString('hex'),
    maxAgeMinutes: Number(process.env.SESSION_MAX_AGE_MINUTES || 30000),
    cookieSecure:
      process.env.COOKIE_SECURE === 'auto'
        ? 'auto'
        : process.env.COOKIE_SECURE === 'true',
  },
  frontendOrigin: process.env.FRONTEND_ORIGIN || 'http://localhost:5173',
};

module.exports = env;
