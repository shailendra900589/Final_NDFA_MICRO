'use strict';

const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { getSetuRuntimeConfig } = require('../config/setu');
const svc = require('../services/mandateService');

const router = express.Router();
router.use(requireAuth);

router.get('/subscription/init', async (req, res, next) => {
  try {
    const init = await svc.getSubscriptionInit(req.session.username, req.emiBranch || req.query.branchId);
    if (req.emiBranch) {
      if (String(init.selectedBranchId) !== req.emiBranch) return res.sendStatus(403);
      init.branches = init.branches.filter(b => String(b.Branch_ID) === req.emiBranch);
      init.loans = init.loans.filter(l => String(l.Branch_ID) === req.emiBranch);
      const [banks] = await require('../config/db').pool.query('SELECT account_code, account_name FROM accounts_head WHERE group_code=2 AND Branch_ID=? ORDER BY account_name',[req.emiBranch]);
      init.bankHeads = banks;
      if (!banks.some(b=>String(b.account_code)===init.defaultBankAccountCode)) init.defaultBankAccountCode = String(banks[0]?.account_code || '');
    }
    res.json({ok:true,...init});
  } catch (err) { next(err); }
});

router.get('/subscription/loan', async (req, res, next) => {
  try {
    res.json({ ok: true, ...(await svc.getSubscriptionLoanDetails(req.query.branchId, req.query.loanId, req.session.username)) });
  } catch (err) { next(err); }
});

router.post('/subscription/create', async (req, res, next) => {
  try {
    res.json({ ok: true, ...(await svc.createMandateSubscription({ ...(req.body || {}), username: req.session.username })) });
  } catch (err) { next(err); }
});

router.post('/subscription/sync', async (req, res, next) => {
  try {
    res.json({ ok: true, ...(await svc.syncMandateStatus({ ...(req.body || {}), username: req.session.username })) });
  } catch (err) { next(err); }
});

router.post('/subscription/delete', async (req, res, next) => {
  try {
    res.json({ ok: true, ...(await svc.deleteMandate({ ...(req.body || {}), username: req.session.username })) });
  } catch (err) { next(err); }
});

router.post('/subscription/revoke', async (req, res, next) => {
  try {
    res.json({ ok: true, ...(await svc.revokeMandate({ ...(req.body || {}), username: req.session.username })) });
  } catch (err) { next(err); }
});

router.get('/predebit/filters', async (req, res, next) => {
  try {
    res.json({ ok: true, ...(await svc.getPredebitFilters(req.session.username, req.query.branchId)) });
  } catch (err) { next(err); }
});

async function listReportedExecutionActivity(query, username) {
  const { runReport } = require('../services/reportsService');
  const { parseFlexibleDate } = require('../utils/dates');
  const date = parseFlexibleDate(query.execDate)?.isoDate;
  if (!date) return [];

  const limit = String(query.limit).toLowerCase() === 'all'
    ? 5000 : Math.min(5000, Math.max(20, Number(query.limit) || 1000));
  const scheduledHistory = query.activityDateBasis === 'scheduledHistory';
  const report = await runReport('mandates-on-date-report', {
    fromDate: date,
    toDate: date,
    dateBasis: scheduledHistory ? 'notification' : query.activityDateBasis,
    scheduledDate: scheduledHistory ? date : '',
    branchId: query.branchId,
    loanId: query.loanId,
    syncPending: 'false',
    limit: 50000,
  }, username);
  const frequency = String(query.frequency || 'All').toLowerCase();
  const status = String(query.execStatus || 'All').toLowerCase();
  return report.rows.filter((row) => {
    if (frequency !== 'all' && String(row.frequency || '').toLowerCase() !== frequency) return false;
    const executionStatus = String(row.ExecutionStatus || 'unrecorded').toLowerCase();
    if (status === 'pending_or_initiated') return ['pending', 'initiated'].includes(executionStatus);
    return status === 'all' || status === executionStatus;
  }).slice(0, limit).map((row) => ({
    ActivityDate: date,
    readOnlyActivity: true,
    LoanId: row.loan_id,
    Member_id: row.MemID,
    name: row.Name,
    subscription_id: row.MandatesId,
    MandateStatus: row.MandateStatus,
    sequenceNumber: row.sequenceNumber,
    EmiAmount: row.payment_amt,
    frequency: row.frequency,
    notifStatus: row.NotificationStatus,
    ExecutionStatus: row.ExecutionStatus || 'Unrecorded',
    NotificationDate: scheduledHistory ? row.ScheduledExecutionDate : row.ExecutionDate,
    lastExecAt: scheduledHistory && row.HasExecution ? row.ExecutionDate : '',
    lastExecStatus: scheduledHistory && row.HasExecution ? row.ExecutionStatus : '',
    lastNotifSentAt: row.NotificationDate,
    lastExecDesc: row.Description,
    execDueReady: false,
  }));
}

router.get('/predebit/list', async (req, res, next) => {
  try {
    const mode = String(req.query.mode || 'notify');
    const history = mode === 'execute' && ['scheduledHistory', 'notification', 'execution', 'all'].includes(req.query.activityDateBasis);
    const items = history
      ? await listReportedExecutionActivity(req.query, req.session.username)
      : await svc.listPredebitItems(mode, req.query, req.session.username);
    res.json({ ok: true, mode, items });
  } catch (err) { next(err); }
});

router.get('/predebit/notification-log', async (req, res, next) => {
  try {
    res.json({ ok: true, ...(await svc.listPredebitNotificationsLog(req.query, req.session.username)) });
  } catch (err) { next(err); }
});

router.post('/predebit/send-notification', async (req, res, next) => {
  try {
    res.json({ ok: true, ...(await svc.sendPredebitNotificationBatch(req.body?.items || [])) });
  } catch (err) { next(err); }
});

router.post('/predebit/refresh-notification-status', async (req, res, next) => {
  try {
    res.json({
      ok: true,
      ...(await svc.refreshPredebitNotificationStatus(req.body?.items || [], {
        simulateStatus: req.body?.simulateStatus,
      })),
    });
  } catch (err) { next(err); }
});

router.post('/predebit/sync-notification-ids', async (req, res, next) => {
  try {
    res.json({
      ok: true,
      ...(await svc.syncNotificationsByIds({
        items: req.body?.items,
        rawText: req.body?.rawText,
        simulateStatus: req.body?.simulateStatus,
      })),
    });
  } catch (err) { next(err); }
});

router.post('/predebit/refresh-mandate-status', async (req, res, next) => {
  try {
    res.json({ ok: true, ...(await svc.refreshMandateStatusBatch(req.body?.items || [])) });
  } catch (err) { next(err); }
});

router.post('/predebit/update-bank', async (req, res, next) => {
  try {
    res.json({
      ok: true,
      ...(await svc.updateMandateBankBatch({
        items: req.body?.items || [],
        branchId: req.body?.branchId,
        bankAccountCode: req.body?.bankAccountCode,
      })),
    });
  } catch (err) { next(err); }
});

router.post('/predebit/execute', async (req, res, next) => {
  try {
    res.json({
      ok: true,
      ...(await svc.executePredebitBatch(req.body?.items || [], {
        bankAccountCode: req.body?.bankAccountCode,
        username: req.session.username,
      })),
    });
  } catch (err) { next(err); }
});

router.post('/predebit/sync-execution-status', async (req, res, next) => {
  try {
    res.json({
      ok: true,
      ...(await svc.syncExecutionStatusBatch({
        items: req.body?.items || [],
        bankAccountCode: req.body?.bankAccountCode,
        username: req.session.username,
        simulateOutcome: req.body?.simulateOutcome,
      })),
    });
  } catch (err) { next(err); }
});

router.post('/test/simulate-webhook', async (req, res, next) => {
  try {
    const cfg = getSetuRuntimeConfig();
    if (cfg.mode === 'live') {
      return res.status(403).json({ ok: false, message: 'Test webhook simulator is disabled in SETU_MODE=live.' });
    }
    const result = await svc.handleSetuWebhook(req.body || {});
    return res.json({ ok: true, ...result });
  } catch (err) { next(err); }
});

router.get('/calling-entry', async (req, res, next) => {
  try {
    res.json({ ok: true, items: await svc.listCallingEntries() });
  } catch (err) { next(err); }
});

router.post('/calling-entry', async (req, res, next) => {
  try {
    res.json({ ok: true, ...(await svc.createCallingEntry(req.body, req.session.username)) });
  } catch (err) { next(err); }
});

router.put('/calling-entry/:id', async (req, res, next) => {
  try {
    res.json({ ok: true, ...(await svc.updateCallingEntry(req.params.id, req.body)) });
  } catch (err) { next(err); }
});

router.delete('/calling-entry/:id', async (req, res, next) => {
  try {
    res.json({ ok: true, ...(await svc.deleteCallingEntry(req.params.id)) });
  } catch (err) { next(err); }
});

module.exports = router;
