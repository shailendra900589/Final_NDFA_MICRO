'use strict';

const session = require('express-session');
const MySQLStore = require('express-mysql-session')(session);
const env = require('./env');
const { pool } = require('./db');

function createSessionMiddleware() {
  const sessionStore = new MySQLStore(
    {
      expiration: env.session.maxAgeMinutes * 60 * 1000,
      createDatabaseTable: true,
      schema: {
        tableName: 'sessions',
        columnNames: {
          session_id: 'session_id',
          expires: 'expires',
          data: 'data',
        },
      },
    },
    pool
  );

  const middleware = session({
    key: 'nirmaldhara.sid',
    secret: env.session.secret,
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: env.session.cookieSecure,
      maxAge: env.session.maxAgeMinutes * 60 * 1000,
    },
  });

  middleware.sessionStore = sessionStore;
  return middleware;
}

module.exports = {
  createSessionMiddleware,
};
