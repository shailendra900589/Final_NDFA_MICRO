'use strict';

const express = require('express');
const { requireAuth } = require('../middleware/auth');
const svc = require('../services/mastersService');

const router = express.Router();
router.use(requireAuth);

function wrap(fn) {
  return async (req, res, next) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (!res.headersSent) {
        res.status(err.status || 400).json({ ok: false, message: err.message });
      } else {
        next(err);
      }
    }
  };
}

// Company
router.get('/company', wrap(async (req, res) => {
  res.json({ ok: true, ...(await svc.getCompanyData(req.session.username)) });
}));
router.post('/company', wrap(async (req, res) => {
  const message = await svc.saveCompany(req.body || {});
  res.json({ ok: true, message });
}));
router.delete('/company', wrap(async (req, res) => {
  const message = await svc.deleteCompany();
  res.json({ ok: true, message });
}));

// Branch
router.get('/branches', wrap(async (req, res) => {
  res.json({ ok: true, ...(await svc.getBranchesData(req.session.username)) });
}));
router.get('/branches/:branchCode', wrap(async (req, res) => {
  const detail = await svc.getBranchDetail(req.params.branchCode);
  if (!detail) return res.status(404).json({ ok: false, message: 'Branch not found' });
  res.json({ ok: true, detail });
}));
router.post('/branches', wrap(async (req, res) => {
  const result = await svc.saveBranch(req.body || {});
  res.json({ ok: true, ...result });
}));
router.delete('/branches/:branchCode', wrap(async (req, res) => {
  const message = await svc.deleteBranch(req.params.branchCode);
  res.json({ ok: true, message });
}));

// Center
router.get('/centers', wrap(async (req, res) => {
  res.json({ ok: true, ...(await svc.getCentersData(req.session.username, req.query.branchId || '')) });
}));
router.post('/centers', wrap(async (req, res) => {
  const result = await svc.saveCenter(req.body || {});
  res.json({ ok: true, ...result });
}));
router.delete('/centers/:branchId/:centerCode', wrap(async (req, res) => {
  const result = await svc.deleteCenter(req.params.branchId, req.params.centerCode);
  if (!result.ok) return res.status(409).json(result);
  res.json(result);
}));

// Designation
router.get('/designations', wrap(async (req, res) => {
  res.json({ ok: true, ...(await svc.getDesignationsData(req.session.username)) });
}));
router.post('/designations', wrap(async (req, res) => {
  const message = await svc.saveDesignation(req.body || {});
  res.json({ ok: true, message });
}));
router.delete('/designations/:desRank', wrap(async (req, res) => {
  const result = await svc.deleteDesignation(req.params.desRank);
  if (!result.ok) return res.status(409).json(result);
  res.json(result);
}));

// Loan Types
router.get('/loan-types', wrap(async (req, res) => {
  res.json({ ok: true, ...(await svc.getLoanTypesData(req.session.username)) });
}));
router.post('/loan-types', wrap(async (req, res) => {
  const message = await svc.saveLoanType(req.body || {});
  res.json({ ok: true, message });
}));
router.delete('/loan-types/:tid', wrap(async (req, res) => {
  const result = await svc.deleteLoanType(req.params.tid);
  if (!result.ok) return res.status(409).json(result);
  res.json(result);
}));

// Loan Plan Master (LoanPlanMaster.aspx)
router.get('/loan-plan-master', wrap(async (req, res) => {
  res.json({ ok: true, ...(await svc.getLoanPlanMasterData(req.session.username)) });
}));
router.get('/loan-plan-master/:productId/rates', wrap(async (req, res) => {
  res.json({ ok: true, ...(await svc.getLoanPlanRates(req.params.productId, req.session.username)) });
}));
router.delete('/loan-plan-master/:productId', wrap(async (req,res)=>{
  await svc.archiveLoanPlan(req.params.productId,req.session.username);
  res.json({ok:true});
}));
router.post('/loan-plan-master', wrap(async (req, res) => {
  const result = await svc.saveLoanPlanMaster(req.body || {}, req.session.username);
  res.json({ ok: true, ...result });
}));

// Plan Charges (AddPlanLoan.aspx)
router.get('/plan-charges', wrap(async (req, res) => {
  res.json({ ok: true, ...(await svc.getPlanChargesData(req.session.username)) });
}));
router.post('/plan-charges', wrap(async (req, res) => {
  const message = await svc.savePlanCharge(req.body || {}, req.session.username);
  res.json({ ok: true, message });
}));
router.post('/plan-charges/:productId/toggle', wrap(async (req, res) => {
  const message = await svc.togglePlanStatus(req.params.productId, req.body?.status);
  res.json({ ok: true, message });
}));
router.post('/plan-charges/calculate-emi', wrap(async (req, res) => {
  const result = svc.calculatePlanLoanEmi(req.body || {});
  res.json({ ok: true, ...result });
}));

// EMI Amortization Plans (AddPlan.aspx / Addplanloanemi)
router.post('/emi-plans/calculate', wrap(async (req, res) => {
  const rows = svc.calculateAmortizationSchedule(req.body || {});
  res.json({ ok: true, rows });
}));
router.post('/emi-plans', wrap(async (req, res) => {
  const message = await svc.saveEmiPlan(req.body || {});
  res.json({ ok: true, message });
}));

// Fees Master
router.get('/fees', wrap(async (req, res) => {
  res.json({ ok: true, ...(await svc.getFeesData(req.session.username)) });
}));
router.post('/fees', wrap(async (req, res) => {
  const message = await svc.saveFee(req.body?.kind, req.body?.value, req.body?.inclusive);
  res.json({ ok: true, message });
}));
router.delete('/fees', wrap(async (req, res) => {
  const result = await svc.deleteFee(req.body?.kind, req.body?.value);
  if (!result.ok) return res.status(409).json(result);
  res.json(result);
}));

// Other Master
router.get('/others', wrap(async (req, res) => {
  res.json({ ok: true, ...(await svc.getOthersData(req.session.username)) });
}));
router.post('/others', wrap(async (req, res) => {
  const message = await svc.saveOther(req.body?.kind, req.body?.value);
  res.json({ ok: true, message });
}));
router.delete('/others', wrap(async (req, res) => {
  const result = await svc.deleteOther(req.body?.kind, req.body?.value);
  if (!result.ok) return res.status(409).json(result);
  res.json(result);
}));

// Software Timings
router.get('/soft-timing', wrap(async (req, res) => {
  res.json({ ok: true, ...(await svc.getSoftTimingData(req.session.username)) });
}));
router.post('/soft-timing', wrap(async (req, res) => {
  const message = await svc.saveSoftTiming(req.body || {});
  res.json({ ok: true, message });
}));

// Back Date Entries
const { canManageBackDates } = require('../utils/backDatePermission');
router.use('/back-date', async (req, res, next) => {
  if (req.method === 'GET') return next();
  try {
    if (!await canManageBackDates(req.session.username)) {
      return res.status(403).json({ ok: false, message: 'Administrator with user update rights required.' });
    }
    next();
  } catch (err) { next(err); }
});
router.get('/back-date', wrap(async (req, res) => {
  res.json({ ok: true, ...(await svc.getBackDateData(req.session.username)) });
}));
router.post('/back-date/user/save', wrap(async (req, res) => {
  const message = await svc.saveUserBackDatePermission(req.body || {});
  res.json({ ok: true, message });
}));
router.post('/back-date/user/remove', wrap(async (req, res) => {
  const message = await svc.removeUserBackDatePermission(req.body || {});
  res.json({ ok: true, message });
}));
router.post('/back-date/branches', wrap(async (req, res) => {
  const message = await svc.saveBackDateBranches(req.body || {});
  res.json({ ok: true, message });
}));
router.post('/back-date/enable', wrap(async (req, res) => {
  const message = await svc.enableBackDate(req.body || {});
  res.json({ ok: true, message });
}));
router.post('/back-date/disable', wrap(async (req, res) => {
  const message = await svc.disableBackDate(req.body || {});
  res.json({ ok: true, message });
}));

// Allot Loan To Collector
router.get('/allot-collector/init', wrap(async (req, res) => {
  res.json({ ok: true, ...(await svc.getAllotCollectorInit(req.session.username)) });
}));
router.get('/allot-collector/loans', wrap(async (req, res) => {
  const rows = await svc.getLoansByBranchForAllot(req.query.branchId || 'All', req.session.username);
  res.json({ ok: true, rows });
}));
router.get('/allot-collector/lookup', wrap(async (req, res) => {
  res.json({ ok: true, ...(await svc.lookupCollector(req.query.collectorId || '')) });
}));
router.post('/allot-collector/save', wrap(async (req, res) => {
  const message = await svc.saveAllotCollector(req.body || {});
  res.json({ ok: true, message });
}));

// SMS & Email Settings
router.get('/sms-email', wrap(async (req, res) => {
  res.json({ ok: true, ...(await svc.getSmsEmailSettingsData(req.session.username)) });
}));
router.post('/sms-email/sms', wrap(async (req, res) => {
  const message = await svc.saveSmsSettings(req.body || {});
  res.json({ ok: true, message });
}));
router.post('/sms-email/email', wrap(async (req, res) => {
  const message = await svc.saveEmailSettings(req.body || {});
  res.json({ ok: true, message });
}));

module.exports = router;
