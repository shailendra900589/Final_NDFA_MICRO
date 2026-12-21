'use strict';

function toBool(val) {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val === 1;
  if (val === null || val === undefined) return false;
  const s = String(val).trim().toLowerCase();
  return s === '1' || s === 'true' || s === 'y' || s === 'yes';
}

function requireAuth(req, res, next) {
  if (!req.session || !req.session.username) {
    return res.status(401).json({
      ok: false,
      message: 'Session expired or not authenticated',
      redirectTo: '/login',
    });
  }
  return next();
}

module.exports = {
  toBool,
  requireAuth,
};
