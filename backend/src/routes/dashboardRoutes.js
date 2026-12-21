'use strict';

const express = require('express');
const { requireAuth } = require('../middleware/auth');
const authService = require('../services/authService');
const dashboardService = require('../services/dashboardService');
const { getIstNowParts, getDashboardClockUpper, getHeaderClockDash, parseFlexibleDate } = require('../utils/dates');

const router = express.Router();
router.use(requireAuth);

router.get('/summary', async (req, res, next) => {
  try {
    const username = req.session.username;
    const user = await authService.getUserByUsername(username);
    const groupName = user ? user.groupName : req.session.GroupName;
    const userCode = user ? user.userCode : req.session.UserCode;

    const nowParts = getIstNowParts();
    const parsedTarget = parseFlexibleDate(req.query.date);
    const effectiveIso = parsedTarget ? parsedTarget.isoDate : nowParts.isoDate;
    const displayDate = parsedTarget ? parsedTarget.ddMmYyyyDash : nowParts.ddMmYyyyDash;

    const fromDate = req.query.fromDate || effectiveIso;
    const toDate = req.query.toDate || effectiveIso;
    const rawBranchId = req.query.branchId || '';

    const branchLogin = String(user?.roleId || req.session.role_id) === '2';
    const branches = await dashboardService.getUserBranches(username);
    const hasAll = !branchLogin && branches.some(b => b.branchId === 'All');
    const assigned = id => id && id !== 'All' && branches.some(b => String(b.branchId) === id);
    const first = branches.find(b => b.branchId !== 'All')?.branchId || '';
    const defaultId = branchLogin && assigned(req.session.loginBranchId)
      ? req.session.loginBranchId : (hasAll ? 'All' : first);
    if (branchLogin && (!defaultId || (rawBranchId && !assigned(rawBranchId)))) {
      return res.status(403).json({ ok: false, message: 'Branch is not assigned to your login.' });
    }
    const branchId = rawBranchId && (hasAll || assigned(rawBranchId)) ? rawBranchId : defaultId;
    const home = branchLogin ? branchId : null;

    const [pendingDisbursement, recoverySummary, boxSummary] = await Promise.all([
      dashboardService.getPendingDisbursement({ home, username, groupName, userCode }),
      dashboardService.getBranchWiseRecoverySummary({ home,
        groupName,
        userCode,
        fromDate,
        toDate,
      }),
      dashboardService.getReconstructedDashboardBoxes({
        username,
        userCode,
        branchId,
        targetDate: effectiveIso,
      }),
    ]);

    return res.json({
      ok: true,
      serverClockUpper: getDashboardClockUpper(),
      serverClockDash: getHeaderClockDash(),
      selectedDate: displayDate,
      fromDate: recoverySummary.fromDate,
      toDate: recoverySummary.toDate,
      branches,
      selectedBranch: branchId,
      pendingDisbursement,
      recoverySummary,
      ...boxSummary,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/superadmin-summary', async (req, res, next) => {
  if (String(req.session.role_id) === '2') return res.sendStatus(403);
  try {
    const username = req.session.username;
    const user = await authService.getUserByUsername(username);
    const groupName = user ? user.groupName : req.session.GroupName;

    const nowParts = getIstNowParts();
    const parsedTarget = parseFlexibleDate(req.query.date);
    const effectiveIso = parsedTarget ? parsedTarget.isoDate : nowParts.isoDate;
    const displayDate = parsedTarget ? parsedTarget.ddMmmYyyySlash : nowParts.ddMmmYyyyDash;

    const [pendingDisbursement, boxSummary] = await Promise.all([
      dashboardService.getPendingDisbursementNew({ groupName }),
      dashboardService.getReconstructedDashboardBoxes({
        username,
        userCode: user ? user.userCode : '1',
        branchId: 'All',
        targetDate: effectiveIso,
      }),
    ]);

    return res.json({
      ok: true,
      serverClockDash: getHeaderClockDash(),
      selectedDate: displayDate,
      pendingDisbursement,
      ...boxSummary,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
