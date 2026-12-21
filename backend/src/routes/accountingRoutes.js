'use strict';

const express = require('express');
const { requireAuth } = require('../middleware/auth');
const svc = require('../services/accountingService');
const repSvc = require('../services/accountingReportsService');

const { getCashProfitLoss } = require('../services/cashProfitLoss');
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
  res.json({ ok: true, ...(await svc.getAccountingInit(req.session.username)) });
}));
router.get('/dashboard', wrap(async (_req, res) => {
  res.json({ ok: true, ...(await repSvc.getAccountingDashboardSummary()) });
}));

router.get('/dashboard-banks', wrap(async (req, res) => {
  res.json({ ok: true, rows: await svc.listDashboardBanks(req.session.username) });
}));
router.patch('/dashboard-banks/:accountCode', wrap(async (req, res) => {
  await svc.updateDashboardBank(req.session.username, req.params.accountCode, req.body || {});
  res.json({ ok: true, message: 'Bank name updated across branches.' });
}));

// Groups & Heads
router.get('/groups', wrap(async (_req, res) => {
  res.json({ ok: true, rows: await svc.listAccountGroups() });
}));
router.post('/groups', wrap(async (req, res) => {
  res.json({ ok: true, ...(await svc.saveAccountGroup(req.body || {}, req.session.username)) });
}));
router.delete('/groups/:groupCode', wrap(async (req, res) => {
  res.json({ ok: true, message: await svc.deleteAccountGroup(req.params.groupCode) });
}));

router.get('/heads', wrap(async (req, res) => {
  res.json({ ok: true, rows: await svc.listAccountHeads(req.query || {}, req.session.username) });
}));
router.post('/heads', wrap(async (req, res) => {
  res.json({ ok: true, ...(await svc.saveAccountHead(req.body || {}, req.session.username)) });
}));
router.delete('/heads/:entryId', wrap(async (req, res) => {
  res.json({ ok: true, message: await svc.deleteAccountHead(req.params.entryId) });
}));

// Account Balance & Branch Voucher Accounts
router.get('/branch-accounts', wrap(async (req, res) => {
  res.json({ ok: true, ...(await svc.getBranchAccountsForVouchers(req.query.branchId || '', req.query.all === '1')) });
}));
router.get('/account-balance', wrap(async (req, res) => {
  res.json({ ok: true, ...(await svc.getAccountClosingBalance(req.query.branchId || '', req.query.accountCode || 0)) });
}));

const documents = require('../services/paymentDocuments');
router.get('/payments/documents', wrap(async (req,res) => {
  res.json({ok:true,files:await documents.read(req)});
}));
router.get('/payments/documents/:id', wrap(async (req,res) => {
  const [file]=await documents.read(req);
  if (!file) return res.sendStatus(404);
  res.attachment(file.name).set('Cache-Control','private, no-store').set('X-Content-Type-Options','nosniff').type('application/octet-stream').send(file.content);
}));

router.get('/receipts/documents', wrap(async (req,res) => {
  res.json({ok:true,files:await documents.read(req,true)});
}));
router.get('/receipts/documents/:id', wrap(async (req,res) => {
  const [file]=await documents.read(req,true);
  if (!file) return res.sendStatus(404);
  res.attachment(file.name).set('Cache-Control','private, no-store').set('X-Content-Type-Options','nosniff').type('application/octet-stream').send(file.content);
}));

router.get('/payments', wrap(async (req,res) => {
  const register = await svc.paymentRegister(req.session.username);
  const modes = req.paymentModes || ['cash','bank'];
  res.json({ok:true,...register,modes,rows:register.rows.filter(row=>modes.includes(row.mode))});
}));
router.post('/payments', wrap(async (req,res) => {
  res.json({ok:true,numbers:await svc.postPayments(req.body,req.session.username)});
}));

router.get('/receipts', wrap(async (req,res) => {
  const register = await svc.paymentRegister(req.session.username,true);
  const modes = req.paymentModes || ['cash','bank'];
  res.json({ok:true,...register,modes,rows:register.rows.filter(row=>modes.includes(row.mode))});
}));
router.post('/receipts', wrap(async (req,res) => {
  res.json({ok:true,numbers:await svc.postPayments(req.body,req.session.username,true)});
}));

// Vouchers CRUD
router.get('/vouchers', wrap(async (req, res) => {
  res.json({ ok: true, rows: await svc.listVouchersByType(req.query.type || 'cash-receipt', req.query.branchId || 'All', req.query.date || '', req.session.username) });
}));
router.post('/vouchers/:type', wrap(async (req, res) => {
  const { type } = req.params;
  let result;
  if (type === 'journal') result = await svc.saveJournalVoucher(req.body || {}, req.session.username);
  else if (type === 'contra' || type === 'branch-contra' || type === 'branch-login') {
    result = await svc.saveContraVoucher({ ...(req.body || {}), isBranchContra: type === 'branch-contra', isBranchLogin: type === 'branch-login' }, req.session.username);
  } else {
    result = await svc.saveSingleVoucher(type, req.body || {}, req.session.username);
  }
  res.json({ ok: true, ...result });
}));
router.delete('/vouchers/:type/:entryId', wrap(async (req, res) => {
  res.json({ ok: true, message: await svc.deleteSingleVoucher(req.params.type, req.params.entryId) });
}));

router.get('/branch-contra/pending', wrap(async (_req, res) => {
  res.json({ ok: true, rows: await svc.listPendingBranchContra() });
}));
router.post('/branch-contra/decide', wrap(async (req, res) => {
  res.json({ ok: true, message: await svc.decideBranchContra(req.body || {}, req.session.username) });
}));

// New Ledger Approval
router.get('/ledger-approvals', wrap(async (req, res) => {
  res.json({ ok: true, rows: await svc.listPendingBranchLedgers({ branchId: req.query.branchId || 'All' }, req.session.username) });
}));
router.post('/ledger-approvals', wrap(async (req, res) => {
  res.json({ ok: true, message: await svc.approveBranchLedgers(req.body || {}, req.session.username) });
}));

// Checklists & Financial Statements
router.get('/checklist', wrap(async (req, res) => {
  res.json({ ok: true, ...(await repSvc.getVoucherCheckList({ ...(req.query || {}), username: req.session.username })) });
}));
router.get('/rp-report', wrap(async (req, res) => {
  res.json({ ok: true, ...(await repSvc.getReceiptsAndPayments({ ...(req.query || {}), username: req.session.username })) });
}));
router.get('/trial-balance', wrap(async (req, res) => {
  res.json({ ok: true, ...(await repSvc.getTrialBalance({ ...(req.query || {}), username: req.session.username })) });
}));
router.get('/profit-loss', wrap(async (req, res) => {
  res.json({ ok: true, ...(await getCashProfitLoss({ ...(req.query || {}), username: req.session.username })) });
}));
router.get('/balance-sheet', wrap(async (req, res) => {
  res.json({ ok: true, ...(await repSvc.getBalanceSheet({ ...(req.query || {}), username: req.session.username })) });
}));
router.get('/ledger-report', wrap(async (req, res) => {
  res.json({ ok: true, ...(await repSvc.getAccountLedger({ ...(req.query || {}), username: req.session.username })) });
}));

module.exports = router;
