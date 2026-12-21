'use strict';

const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { uploadDoc } = require('../utils/uploads');
const { calculateLoanSummary, numberToWords } = require('../utils/loanCalc');
const svc = require('../services/membersService');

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

router.get('/lookups', wrap(async (req, res) => {
  res.json({ ok: true, ...(await svc.getLookups(req.session.username)) });
}));
router.get('/districts', wrap(async (req, res) => {
  res.json({ ok: true, rows: await svc.getDistrictsByState(req.query.stateId || '') });
}));
router.get('/post-offices', wrap(async (req, res) => {
  res.json({ ok: true, rows: await svc.getPostOfficesByPincode(req.query.pincode || '') });
}));
router.get('/account-heads', wrap(async (req, res) => {
  res.json({ ok: true, rows: await svc.getAccountHeadsByGroup(req.query.groupCode || 0, req.query.branchId || '', req.session.username) });
}));
router.post('/calculate-loan', wrap(async (req, res) => {
  const summary = calculateLoanSummary(req.body || {});
  res.json({ ok: true, summary, amountWords: numberToWords(req.body?.loanAmount || 0) });
}));

// Customer Quick Registration
router.get('/customer-reg', wrap(async (_req, res) => {
  res.json({ ok: true, rows: await svc.listCustomerReg() });
}));
router.post('/customer-reg', wrap(async (req, res) => {
  const message = await svc.saveCustomerReg(req.body || {}, req.session.username);
  res.json({ ok: true, message });
}));
router.delete('/customer-reg/:memberId', wrap(async (req, res) => {
  const message = await svc.deleteCustomerReg(req.params.memberId);
  res.json({ ok: true, message });
}));

// Form Registration
router.get('/form-reg', wrap(async (req, res) => {
  res.json({ ok: true, ...(await svc.listFormMembers(req.query.branchId || 'All')) });
}));
router.post('/form-reg', wrap(async (req, res) => {
  const message = await svc.saveFormMember(req.body || {});
  res.json({ ok: true, message });
}));
router.delete('/form-reg/:pkId', wrap(async (req, res) => {
  const message = await svc.deleteFormMember(req.params.pkId);
  res.json({ ok: true, message });
}));

// Full Loan / Member Registration & Edit
router.get('/register/init', wrap(async (req, res) => {
  const data = await svc.getRegistrationInit(req.session.username, {
    memberId: req.query.memberId || '',
    appNo: req.query.appNo || '',
  });
  res.json({ ok: true, ...data });
}));
router.get('/register/list', wrap(async (req, res) => {
  const rows = await svc.listRegistrations(req.session.username, {
    searchDate: req.query.searchDate || '',
    memberId: req.query.memberId || '',
  });
  res.json({ ok: true, rows });
}));
router.get('/register/search', wrap(async (req, res) => {
  res.json({ ok: true, rows: await svc.searchMemberAutocomplete(req.query.q || '', req.session.username) });
}));
router.get('/register/existing/:memberId', wrap(async (req, res) => {
  res.json({ ok: true, ...(await svc.checkExistingMemberLoan(req.params.memberId)) });
}));
router.get('/register/check-aadhaar', wrap(async (req, res) => {
  res.json({ ok: true, ...(await svc.checkAadhaarNumber(req.query.adharNo || '')) });
}));
router.get('/register/customer-prefill', wrap(async (req, res) => {
  res.json({
    ok: true,
    ...(await svc.getCustomerPrefill({
      id: req.query.id || '',
      mobile: req.query.mobile || '',
      adharNo: req.query.adharNo || '',
    })),
  });
}));
router.post('/register/upload-inline', uploadDoc.single('file'), wrap(async (req, res) => {
  if (!req.file) throw new Error('No file uploaded.');
  res.json({ ok: true, filename: req.file.filename, url: `/DocumentUpload/${req.file.filename}` });
}));
router.post('/register/kyc/:type', wrap(async (req, res) => {
  const result = await svc.validateWallstreetKyc(req.params.type, req.body || {});
  res.json({ ok: true, ...result });
}));
router.post('/register', wrap(async (req, res) => {
  const result = await svc.saveMemberRegistration(req.body || {}, req.session.username);
  res.json({ ok: true, ...result });
}));
router.delete('/register/:memberId/:appNo', wrap(async (req, res) => {
  const result = await svc.deleteMemberRegistration(req.params.memberId, req.params.appNo);
  if (!result.ok) return res.status(409).json(result);
  res.json(result);
}));

// Customer Bank / Vehicle Update
router.get('/bank-vehicle', wrap(async (_req, res) => {
  res.json({ ok: true, members: await svc.getApprovedMembersForBankVehicle() });
}));
router.get('/bank-vehicle/:appNo', wrap(async (req, res) => {
  res.json({ ok: true, detail: await svc.getMemberBankVehicleDetail(req.params.appNo) });
}));
router.post('/bank-vehicle', uploadDoc.single('chequeCopy'), wrap(async (req, res) => {
  const payload = { ...req.body };
  const result = await svc.saveMemberBankVehicle(payload, req.file ? req.file.filename : null);
  res.json({ ok: true, ...result });
}));

// Document Upload & Approval
router.get('/docs/members', wrap(async (_req, res) => {
  res.json({ ok: true, members: await svc.getMembersWithApps(), fields: svc.DOC_FIELD_MAP });
}));
router.get('/docs/apps', wrap(async (req, res) => {
  res.json({ ok: true, apps: await svc.getAppsForMember(req.query.memberId || '') });
}));
router.get('/docs/detail', wrap(async (req, res) => {
  res.json({ ok: true, ...(await svc.getDocumentRecord(req.query.memberId || '', req.query.appNo || '')) });
}));
router.post('/docs/upload', uploadDoc.any(), wrap(async (req, res) => {
  const uploadedPaths = {};
  for (const file of req.files || []) {
    uploadedPaths[file.fieldname] = file.filename;
  }
  const textFields = {
    mobile: req.body.mobile,
    reference: req.body.refName,
    referenceAlt: req.body.refMobNo,
    gurMob: req.body.gurMobNo,
  };
  const message = await svc.saveUploadedDocs({
    memberId: req.body.memberId,
    appNo: req.body.appNo,
    uploadedPaths,
    textFields,
    username: req.session.username,
  });
  res.json({ ok: true, message });
}));
router.post('/docs/action', wrap(async (req, res) => {
  const result = await svc.actOnDocumentField({ ...(req.body || {}), username: req.session.username });
  res.json({ ok: true, ...result });
}));

// Approvals
router.get('/approvals/customer', wrap(async (req, res) => {
  res.json({ ok: true, rows: await svc.getCustomerApprovals({ memberId: req.query.memberId || '', regDate: req.query.regDate || '' }) });
}));
router.post('/approvals/customer', wrap(async (req, res) => {
  const message = await svc.decideCustomerApprovals({ ...(req.body || {}), username: req.session.username });
  res.json({ ok: true, message });
}));
router.get('/approvals/final', wrap(async (req, res) => {
  res.json({ ok: true, rows: await svc.getMemberFinalApprovalList(req.query.branchId || '', req.session.username) });
}));
router.post('/approvals/final', wrap(async (req, res) => {
  const message = await svc.saveMemberFinalApproval(req.body || {}, req.session.username);
  res.json({ ok: true, message });
}));
router.get('/approvals/pending', wrap(async (req, res) => {
  res.json({ ok: true, ...(await svc.getPendingApplications({ branchId: req.query.branchId || 'All', appNo: req.query.appNo || '' }, req.session.username)) });
}));
router.post('/approvals/pending', wrap(async (req, res) => {
  const message = await svc.decidePendingApplications(req.body || {});
  res.json({ ok: true, message });
}));

// Dealer Master
router.get('/dealers', wrap(async (req, res) => {
  res.json({ ok: true, rows: await svc.listDealers(req.query.search || '') });
}));
router.post('/dealers', uploadDoc.fields([
  { name: 'chequeImg', maxCount: 1 },
  { name: 'ownerAadharImg', maxCount: 1 },
  { name: 'ownerPanImg', maxCount: 1 },
  { name: 'otherDocImg', maxCount: 1 },
]), wrap(async (req, res) => {
  const f = {};
  for (const k of ['chequeImg', 'ownerAadharImg', 'ownerPanImg', 'otherDocImg']) {
    if (req.files?.[k]?.[0]) f[k] = req.files[k][0].filename;
  }
  const result = await svc.saveDealer(req.body || {}, f, req.session.username);
  res.json({ ok: true, ...result });
}));
router.delete('/dealers/:pkId', wrap(async (req, res) => {
  res.json({ ok: true, message: await svc.deleteDealer(req.params.pkId) });
}));

// Agent / FO Master
router.get('/agents', wrap(async (req, res) => {
  res.json({ ok: true, rows: await svc.listAgents({ foId: req.query.foId || '', joinDate: req.query.joinDate || '' }) });
}));
router.post('/agents', wrap(async (req, res) => {
  const result = await svc.saveAgent(req.body || {}, req.session.username);
  res.json({ ok: true, ...result });
}));
router.delete('/agents/:foId', wrap(async (req, res) => {
  const result = await svc.deleteAgent(req.params.foId);
  if (!result.ok) return res.status(409).json(result);
  res.json(result);
}));

// Collector Registration & Approval
router.get('/collectors', wrap(async (req, res) => {
  const [rows, nextCollectorId] = await Promise.all([
    svc.listCollectors({ collectorId: req.query.collectorId || '', branchId: req.query.branchId || '' }),
    svc.getNextCollectorId(),
  ]);
  res.json({ ok: true, rows, nextCollectorId });
}));
router.post('/collectors', wrap(async (req, res) => {
  const message = await svc.saveCollector(req.body || {});
  res.json({ ok: true, message });
}));
router.delete('/collectors/:collectorId', wrap(async (req, res) => {
  res.json({ ok: true, message: await svc.deleteCollector(req.params.collectorId) });
}));
router.get('/collectors/pending', wrap(async (req, res) => {
  res.json({ ok: true, rows: await svc.listPendingCollectors(req.query.branchId || 'All') });
}));
router.post('/collectors/approve', wrap(async (req, res) => {
  const message = await svc.decidePendingCollectors(req.body || {});
  res.json({ ok: true, message });
}));

module.exports = router;
