'use strict';

const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { uploadEmployeePhoto } = require('../utils/uploads');
const svc = require('../services/hrmService');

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

router.get('/init', wrap(async (req, res) => {
  res.json({ ok: true, ...(await svc.getHrmInit(req.session.username)) });
}));

router.get('/designations', wrap(async (_req, res) => {
  res.json({ ok: true, rows: await svc.listDesignations() });
}));
router.post('/designations', wrap(async (req, res) => {
  res.json({ ok: true, message: await svc.saveDesignation(req.body || {}) });
}));
router.delete('/designations/:id', wrap(async (req, res) => {
  res.json({ ok: true, message: await svc.deleteDesignation(req.params.id) });
}));

router.get('/employees/next-code', wrap(async (_req, res) => {
  res.json({ ok: true, nextCode: await svc.getNextEmpCode() });
}));
router.post('/employees', uploadEmployeePhoto.single('photo'), wrap(async (req, res) => {
  const result = await svc.saveEmployee(req.body || {}, req.file ? req.file.filename : null);
  res.json({ ok: true, ...result });
}));
router.delete('/employees/:srNo', wrap(async (req, res) => {
  res.json({ ok: true, message: await svc.deleteEmployee(req.params.srNo) });
}));

router.get('/transfers', wrap(async (_req, res) => {
  res.json({ ok: true, rows: await svc.listEmployeeTransfers() });
}));
router.post('/transfers', wrap(async (req, res) => {
  res.json({ ok: true, message: await svc.transferEmployee(req.body || {}, req.session.username) });
}));

router.get('/attendance', wrap(async (req, res) => {
  res.json({ ok: true, rows: await svc.listAttendanceLeaves(req.query || {}) });
}));
router.post('/attendance', wrap(async (req, res) => {
  res.json({ ok: true, message: await svc.markAttendanceOrLeave(req.body || {}) });
}));

router.post('/salary-heads', wrap(async (req, res) => {
  res.json({ ok: true, message: await svc.saveSalaryHead(req.body || {}) });
}));
router.delete('/salary-heads/:id', wrap(async (req, res) => {
  res.json({ ok: true, message: await svc.deleteSalaryHead(req.params.id) });
}));

router.post('/deduction-heads', wrap(async (req, res) => {
  res.json({ ok: true, message: await svc.saveDeductionHead(req.body || {}) });
}));
router.delete('/deduction-heads/:deduc', wrap(async (req, res) => {
  res.json({ ok: true, message: await svc.deleteDeductionHead(req.params.deduc) });
}));

router.post('/salary/calculate', wrap(async (req, res) => {
  res.json({ ok: true, ...svc.calculateMonthlySalary(req.body || {}) });
}));
router.post('/salary/save', wrap(async (req, res) => {
  res.json({ ok: true, ...(await svc.saveSalaryCalculation(req.body || {})) });
}));
router.get('/salary/report', wrap(async (req, res) => {
  res.json({ ok: true, ...(await svc.getSalaryReport(req.query || {}, req.session.username)) });
}));

module.exports = router;
