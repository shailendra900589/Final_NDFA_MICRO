'use strict';

const express = require('express');
const { requireAuth } = require('../middleware/auth');
const svc = require('../services/disbursementService');

const router = express.Router();
router.use(requireAuth);

function wrap(fn) {
  return async (req, res, next) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (!res.headersSent) res.status(err.status || 400).json({ ok: false, message: err.message });
      else next(err);
    }
  };
}

router.get('/queue', wrap(async (req, res) => {
  res.json({
    ok: true,
    ...(await svc.getDisbursementQueue(req.session.username, {
      branchId: req.query.branchId || '',
      mode: req.query.mode || 'disburse',
      stage: req.query.stage || 'approved',
      single: req.query.single === '1' || req.query.single === 'true',
    })),
  });
}));

router.get('/member/:appNo', wrap(async (req, res) => {
  const detail = await svc.getMemberForDisbursement(req.params.appNo, req.session.username);
  if (!detail) return res.status(404).json({ ok: false, message: 'Application not found' });
  res.json({ ok: true, detail });
}));

router.post('/submit', wrap(async (req, res) => {
  const result = await svc.submitDisbursement(req.body || {}, req.session.username);
  res.json({ ok: true, ...result });
}));

router.post('/request', wrap(async (req, res) => {
  const message = await svc.sendDisbursementRequest(req.body || {}, req.session.username);
  res.json({ ok: true, message });
}));

router.get('/account-balance', wrap(async (req, res) => {
  const bal = await svc.getDisbursementAccountBalance(
    req.query.branchId || '',
    req.query.accountCode || '',
    req.session.username
  );
  res.json({ ok: true, ...bal });
}));

module.exports = router;
