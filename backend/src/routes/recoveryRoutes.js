'use strict';

const express = require('express');
const { requireAuth } = require('../middleware/auth');
const svc = require('../services/recoveryService');
const utilSvc = require('../services/recoveryUtilService');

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

// EMI Recovery
router.get('/branch-init', wrap(async (req, res) => {
  if (!req.loginBranchId || String(req.session.role_id) !== '2') {
    return res.status(403).json({ok:false,message:'Branch login required.'});
  }
  const init = await svc.getRecoveryInit(req.session.username);
  const branches = init.branches.filter(b => String(b.Branch_ID) === req.loginBranchId);
  if (!branches.length) return res.status(403).json({ok:false,message:'Branch access revoked.'});
  res.json({ok:true, ...init, branches:branches.slice(0,1), isAdmin:false,
    backDateBranchIds:(init.backDateBranchIds || []).filter(id=>String(id)===req.loginBranchId),
    backDateBranchCodes:[]});
}));
router.get('/init', wrap(async (req, res) => {
  res.json({ ok: true, ...(await svc.getRecoveryInit(req.session.username)) });
}));
router.get('/filters', wrap(async (req, res) => {
  res.json({
    ok: true,
    ...(await svc.getRecoveryDropdowns(req.query.branchId || '', req.query.centerId || '', req.query.loanId || '', req.session.username)),
  });
}));
router.get('/bind', wrap(async (req, res) => {
  res.json({
    ok: true,
    ...(await svc.bindRecoveryGrid({
      branchId: req.query.branchId || '',
      centerId: req.query.centerId || '',
      insDate: req.query.insDate || '',
      loanId: req.query.loanId || '',
      payDate: req.query.payDate || '',
      firstOnly: req.query.firstOnly === 'true',
      username: req.session.username,
    })),
  });
}));
router.post('/submit', wrap(async (req, res) => {
  const result = await svc.submitRecovery(req.body || {}, req.session.username);
  res.json({ ok: true, ...result });
}));

// Fixed Loan Recovery
router.get('/fixed/loans', wrap(async (req, res) => {
  res.json({ ok: true, rows: await svc.getFixedLoans(req.query.branchId || '', req.session.username) });
}));
router.get('/fixed/info', wrap(async (req, res) => {
  res.json({ ok: true, info: await svc.getFixedLoanInfo(req.query.loanId || '',req.session.username) });
}));
router.post('/fixed/calculate', wrap(async (req, res) => {
  res.json({ ok: true, ...await svc.previewFixed(req.body || {},req.session.username) });
}));
router.post('/fixed/submit', wrap(async (req, res) => {
  const result = await svc.submitFixedRecovery(req.body || {}, req.session.username);
  res.json({ ok: true, ...result });
}));

// Cheque Recovery
router.get('/cheques', wrap(async (req, res) => {
  res.json({ ok: true, rows: await svc.listPendingCheques(req.session.username) });
}));
router.post('/cheques/update', wrap(async (req, res) => {
  const message = await svc.updateChequeStatus(req.body || {}, req.session.username);
  res.json({ ok: true, message });
}));

// Mobile App Collection Approval
router.get('/app-collections', wrap(async (req, res) => {
  res.json({ ok: true, rows: await svc.listMobileCollections(req.query || {}, req.session.username) });
}));
router.post('/app-collections/decide', wrap(async (req, res) => {
  const message = await svc.decideMobileCollection(req.body || {}, req.session.username);
  res.json({ ok: true, message });
}));

// Extra Amount
const splitTypes = new Set(['Principal Paid','Interest Paid']);
router.get('/extra-amount/info', wrap(async (req, res) => {
  if (splitTypes.has(req.query.paymentType)) return res.json({ok:true,...await svc.fixiCollectionQuote(req.query,req.session.username)});
  res.json({
    ok: true,
    ...(await svc.getExtraAmountInfo(
      req.query.loanId || '',
      req.query.paymentType || '',
      req.query.date || '',
      req.session.username,
      req.query.branchId || ''
    )),
  });
}));
router.post('/extra-amount/submit', wrap(async (req, res) => {
  const submit = splitTypes.has(req.body?.paymentType) ? svc.submitFixiCollection : svc.submitExtraAmount;
  const result = await submit(req.body || {}, req.session.username);
  res.json({ ok: true, ...result });
}));

// Settlement & Branch Settlement
router.get('/settlement/pending-requests', wrap(async (req, res) => {
  res.json({ ok: true, rows: await svc.listPendingSettlementRequests(req.session.username) });
}));
router.get('/settlement/members', wrap(async (req, res) => {
  res.json({ ok: true, rows: await svc.getSettlementMembers(req.query.branchId || '', req.session.username) });
}));
router.get('/settlement/loans', wrap(async (req, res) => {
  res.json({ ok: true, rows: await svc.getSettlementLoans(req.query.branchId || '', req.query.memId || '') });
}));
router.get('/settlement/detail', wrap(async (req, res) => {
  res.json({ ok: true, detail: await svc.getSettlementDetail(req.query || {}) });
}));
router.post('/settlement/request', wrap(async (req, res) => {
  const message = await svc.submitBranchSettlementRequest(req.body || {}, req.session.username);
  res.json({ ok: true, message });
}));
router.post('/settlement/submit', wrap(async (req, res) => {
  const result = await svc.submitFinalSettlement(req.body || {}, req.session.username);
  res.json({ ok: true, ...result });
}));

// Utilities: Delete Disbursement, Reverse Recovery, Delete Settlement, NPA Transfer, Transfers
router.get('/utils/deletable-disbursements', wrap(async (req, res) => {
  res.json({ ok: true, rows: await utilSvc.listDeletableDisbursements(req.query.branchId || '', req.query.centerId || '', req.session.username) });
}));
router.post('/utils/delete-disbursements', wrap(async (req, res) => {
  res.json({ ok: true, message: await utilSvc.deleteDisbursements(req.body?.items || []) });
}));
router.get('/utils/reverse-dates', wrap(async (req, res) => {
  res.json({
    ok: true,
    rows: await utilSvc.getReversePaymentDates(
      req.query.branchId || '',
      req.query.loanId || '',
      req.session.username,
      { fromDate: req.query.fromDate || '', toDate: req.query.toDate || '' }
    ),
  });
}));
router.post('/utils/reverse-recovery', wrap(async (req, res) => {
  res.json({ ok: true, message: await utilSvc.reverseRecovery(req.body || {}, req.session.username) });
}));
router.get('/utils/settled-loans', wrap(async (req, res) => {
  res.json({ ok: true, rows: await utilSvc.listSettledLoans(req.query.search || '') });
}));
router.post('/utils/delete-settlement', wrap(async (req, res) => {
  res.json({ ok: true, message: await utilSvc.deleteSettlement(req.body?.loanId || '') });
}));
router.get('/utils/npa-loans', wrap(async (req, res) => {
  res.json({ ok: true, rows: await utilSvc.listNpaEligibleLoans(req.query.branchId || '', req.session.username) });
}));
router.post('/utils/npa-transfer', wrap(async (req, res) => {
  res.json({ ok: true, message: await utilSvc.transferToNpa(req.body || {}) });
}));
router.get('/utils/disb-ledger-detail', wrap(async (req, res) => {
  res.json({ ok: true, detail: await utilSvc.getDisbursementLedgerDetail(req.query.loanId || '', req.query.branchId || '') });
}));
router.post('/utils/disb-ledger-transfer', wrap(async (req, res) => {
  res.json({ ok: true, message: await utilSvc.transferDisbursementLedger(req.body || {}, req.session.username) });
}));
router.post('/utils/branch-transfer', wrap(async (req, res) => {
  res.json({ ok: true, message: await utilSvc.transferLoanBranch(req.body || {}) });
}));
router.get('/utils/start-date-loans', wrap(async (req, res) => {
  res.json({ ok: true, rows: await utilSvc.listStartDateEligibleLoans(req.query.branchId || '', req.session.username) });
}));
router.post('/utils/start-date-update', wrap(async (req, res) => {
  res.json({ ok: true, message: await utilSvc.updateLoanStartDate(req.body || {}) });
}));

module.exports = router;
