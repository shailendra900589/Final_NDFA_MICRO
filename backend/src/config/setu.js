'use strict';

const crypto = require('crypto');

const VALID_MODES = new Set(['test', 'sandbox', 'live']);

/**
 * Resolve the Setu integration mode cleanly from environment variables.
 * Guarantees that real Setu production (`umap.setu.co`) can NEVER be called
 * accidentally unless BOTH `SETU_MODE=live` and `SETU_ALLOW_LIVE=true` are set.
 */
function getSetuRuntimeConfig() {
  const rawMode = String(process.env.SETU_MODE || (process.env.NODE_ENV === 'production' ? 'live' : 'test')).trim().toLowerCase();
  const mode = VALID_MODES.has(rawMode) ? rawMode : 'test';
  const allowLive = String(process.env.SETU_ALLOW_LIVE || '').trim().toLowerCase() === 'true';

  if (mode === 'live') {
    return {
      mode: 'live',
      allowLive,
      loginUrl: process.env.SETU_LOGIN_URL || 'https://accountservice.setu.co/v1/users/login',
      baseUrl: process.env.SETU_BASE_URL || 'https://umap.setu.co/api/v1/merchants/mandates',
      clientId: process.env.SETU_CLIENT_ID || '',
      secret: process.env.SETU_SECRET || '',
      merchantId: process.env.SETU_MERCHANT_ID || '',
      merchantVpa: process.env.SETU_MERCHANT_VPA || '',
    };
  }

  if (mode === 'sandbox') {
    return {
      mode: 'sandbox',
      allowLive: false,
      loginUrl: process.env.SETU_SANDBOX_LOGIN_URL || 'https://accountservice-uat.setu.co/v1/users/login',
      baseUrl: process.env.SETU_SANDBOX_BASE_URL || 'https://umap-uat.setu.co/api/v1/merchants/mandates',
      clientId: process.env.SETU_SANDBOX_CLIENT_ID || '',
      secret: process.env.SETU_SANDBOX_SECRET || '',
      merchantId: process.env.SETU_SANDBOX_MERCHANT_ID || '',
      merchantVpa: process.env.SETU_SANDBOX_MERCHANT_VPA || 'sandbox.mandates@setu',
    };
  }

  return {
    mode: 'test',
    allowLive: false,
    loginUrl: 'mock://setu/v1/users/login',
    baseUrl: 'mock://setu/api/v1/merchants/mandates',
    clientId: process.env.SETU_TEST_CLIENT_ID || 'TEST_SETU_CLIENT',
    secret: process.env.SETU_TEST_SECRET || 'TEST_SETU_SECRET',
    merchantId: process.env.SETU_TEST_MERCHANT_ID || 'TEST_MERCHANT_001',
    merchantVpa: process.env.SETU_TEST_MERCHANT_VPA || 'nirmaldhara.test@upi',
  };
}

function assertSetuCallAllowed(cfg) {
  if (cfg.mode === 'live') {
    if (!cfg.allowLive) {
      throw new Error('Blocked live Setu API call: SETU_ALLOW_LIVE=true is required when SETU_MODE=live.');
    }
    if (!cfg.clientId || !cfg.secret || !cfg.merchantId) {
      throw new Error('Missing SETU_CLIENT_ID, SETU_SECRET, or SETU_MERCHANT_ID in backend/.env for live Setu mode.');
    }
  } else if (cfg.mode === 'sandbox') {
    if (/umap\.setu\.co/i.test(cfg.baseUrl) && !/uat|sandbox/i.test(cfg.baseUrl)) {
      throw new Error('Safety block: sandbox mode cannot target production umap.setu.co URL.');
    }
    if (!cfg.clientId || !cfg.secret || !cfg.merchantId) {
      throw new Error('Missing SETU_SANDBOX_* credentials in backend/.env for sandbox Setu mode.');
    }
  }
}

function makeTestId(prefix = '01TST') {
  return `${prefix}${crypto.randomBytes(10).toString('hex').toUpperCase()}`.slice(0, 26);
}

/**
 * Built-in local Setu UMAP v1 Simulator for `SETU_MODE=test`.
 * Produces exact Setu response contracts without ever calling real customer UPI / bank APIs.
 */
function simulateSetuResponse(action, context = {}) {
  const cfg = getSetuRuntimeConfig();
  const nowIso = new Date().toISOString();

  if (action === 'login') {
    return {
      ok: true,
      status: 200,
      data: {
        access_token: `test_jwt_${crypto.randomBytes(12).toString('hex')}`,
        client_id: cfg.clientId,
        expires_in: 3600,
        token_type: 'Bearer',
      },
    };
  }

  if (action === 'create_mandate') {
    const req = context.body || {};
    const subId = makeTestId('01TMND');
    const code = crypto.randomBytes(5).toString('hex').toUpperCase();
    return {
      ok: true,
      status: 200,
      data: {
        id: subId,
        amount: req.amount,
        amountRule: req.amountRule || 'max',
        allowMultipleDebit: Boolean(req.allowMultipleDebit),
        autoExecute: Boolean(req.autoExecute),
        autoPreNotify: Boolean(req.autoPreNotify),
        autoRefundFirstExecutionAmount: Boolean(req.autoRefundFirstExecutionAmount),
        blockFunds: false,
        creationMode: req.creationMode || 'intent',
        currency: req.currency || 'INR',
        customerRevocable: Boolean(req.customerRevocable),
        customerVpa: '',
        startDate: req.startDate || '',
        endDate: req.endDate || '',
        expireAfter: req.expireAfter || 6000,
        firstExecutionAmount: req.firstExecutionAmount || 100,
        frequency: req.frequency || 'as presented',
        initiationMode: req.initiationMode || '04',
        merchantId: cfg.merchantId,
        merchantVpa: req.merchantVpa || cfg.merchantVpa,
        purpose: req.purpose || '14',
        recurrenceRule: req.recurrenceRule || 'on',
        recurrenceValue: req.recurrenceValue ?? 0,
        referenceId: req.merchantReferenceId || '',
        shareToPayee: true,
        showFirstExecutionAmountToPayer: true,
        shortCode: `TST${code}`,
        shortLink: `https://sandbox.test.local/upi-mandate/${code}`,
        status: 'initiated',
        transactionNote: req.transactionNote || 'Transaction note',
        txnId: `TSTTXN${code}`,
        umn: '',
      },
    };
  }

  if (action === 'get_mandate') {
    const sub = context.existingSubscription || {};
    const currentStatus = String(sub.Status || 'initiated').toLowerCase();
    const override = String(context.desiredStatus || process.env.SETU_TEST_MANDATE_STATUS || '').trim().toLowerCase();
    const nextStatus = override || (currentStatus === 'initiated' || currentStatus === 'pending' ? 'live' : currentStatus);
    const umn = sub.umn || (nextStatus === 'live' ? `test_${String(sub.LoanId || 'loan').toLowerCase()}@okicici` : '');
    return {
      ok: true,
      status: 200,
      data: {
        id: context.subscriptionId || sub.subscription_id,
        status: nextStatus,
        umn,
        txnId: sub.txnId || `TSTTXN${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      },
    };
  }

  if (action === 'revoke_mandate') {
    const sub = context.existingSubscription || {};
    return {
      ok: true,
      status: 200,
      data: {
        id: makeTestId('01TRVK'),
        mandateId: context.subscriptionId || sub.subscription_id,
        merchantId: cfg.merchantId,
        referenceId: context.body?.merchantReferenceId || sub.UnreferenceId || '',
        status: 'revoked',
        txnId: sub.txnId || '',
        umn: sub.umn || '',
        mode: 'merchant',
        createdAt: nowIso,
      },
    };
  }

  if (action === 'notify') {
    const req = context.body || {};
    const seqNum = Number(req.sequenceNumber || 0);
    if (seqNum < 2) {
      return {
        ok: false,
        status: 400,
        data: {
          code: 'invalid-sequence-number',
          detail: 'sequence number must be 2',
        },
      };
    }
    const testDupUsedSeq = Number(process.env.SETU_TEST_DUP_USED_SEQ || 0);
    if (testDupUsedSeq > 0 && seqNum <= testDupUsedSeq) {
      return {
        ok: false,
        status: 400,
        data: {
          code: 'invalid-sequence-number',
          detail: `mandate pre debit notification for requested sequence number has already succeeded: ${testDupUsedSeq}`,
        },
      };
    }
    return {
      ok: true,
      status: 200,
      data: {
        id: makeTestId('01TNTF'),
        mandateId: context.subscriptionId,
        merchantId: cfg.merchantId,
        referenceId: req.referenceId || '',
        sequenceNumber: Number(req.sequenceNumber || 2),
        amount: Number(req.amount || 0),
        executionDate: req.executionDate || '',
        status: 'pending',
        txnId: `TSTNTF${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
        umn: req.umn || '',
        createdAt: nowIso,
      },
    };
  }

  if (action === 'get_notify_status') {
    const notif = context.notification || {};
    const override = String(context.desiredStatus || process.env.SETU_TEST_NOTIFY_STATUS || 'success').trim().toLowerCase();
    return {
      ok: true,
      status: 200,
      data: {
        id: notif.id,
        mandateId: notif.mandateId,
        merchantId: cfg.merchantId,
        referenceId: notif.referenceId || '',
        sequenceNumber: Number(notif.sequenceNumber || 2),
        amount: Number(notif.amount || 0),
        executionDate: notif.executionDate || '',
        status: override,
        txnId: notif.txnId || '',
        umn: notif.umn || '',
        createdAt: notif.createdAt || nowIso,
      },
    };
  }

  if (action === 'execute') {
    const req = context.body || {};
    return {
      ok: true,
      status: 200,
      data: {
        id: makeTestId('01TEXE'),
        mandateId: context.subscriptionId,
        merchantId: cfg.merchantId,
        referenceId: req.referenceId || '',
        sequenceNumber: Number(req.sequenceNumber || 1),
        amount: Number(req.amount || 0),
        executionDate: req.executionDate || '',
        status: 'initiated',
        txnId: `TSTEXE${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
        umn: req.umn || '',
        createdAt: nowIso,
      },
    };
  }

  if (action === 'get_execute_status') {
    const notif = context.notification || {};
    const execRow = context.execution || {};
    const outcome = String(context.desiredOutcome || process.env.SETU_MOCK_EXEC_RESULT || 'success').trim().toLowerCase();
    const isSuccess = outcome === 'success';
    const isPending = outcome === 'pending';
    const rrn = String(Date.now()).slice(-12);

    return {
      ok: true,
      status: 200,
      data: {
        id: execRow.id || makeTestId('01TEXE'),
        merchantId: cfg.merchantId,
        referenceId: notif.id || '',
        mandateId: notif.mandateId || '',
        txnId: execRow.txnId || notif.txnId || '',
        status: outcome,
        amount: Number(execRow.amount || notif.amount || 0),
        remark: execRow.Remark || 'Collect EMI',
        sequenceNumber: Number(notif.sequenceNumber || 2),
        umn: notif.umn || '',
        createdAt: nowIso,
        reason: isSuccess
          ? {
              code: 'mandate-execution-success',
              desc: '',
              npciErrCode: '',
              npciErrDesc: '',
              npciErrCategory: '',
              npciRespCode: '',
              npciRespDesc: '',
              setuDescription: '',
              suggestedAction: '',
            }
          : isPending
          ? { code: 'pending', desc: 'Awaiting NPCI settlement' }
          : {
              code: 'mandate-execution-failed',
              desc: 'TEST_SIMULATED_INSUFFICIENT_FUNDS',
              npciErrCode: 'ZM',
              npciErrDesc: 'RESPONSE NOT RECEIVED WITHIN TAT / TEST FAILURE',
              npciErrCategory: 'TEMPORARY',
              npciRespCode: 'ZM',
              npciRespDesc: 'Transaction Failed (Test Mode)',
              setuDescription: 'Simulated test debit failure',
              suggestedAction: 'Retry execution',
            },
        payment: {
          txnId: execRow.txnId || notif.txnId || '',
          paymentId: makeTestId('01TPAY'),
          rrn,
          customerVpa: 'testcustomer@okicici',
          paymentStatus: outcome,
          customerAccountType: 'SAVINGS',
          txnTs: nowIso,
        },
      },
    };
  }

  throw new Error(`Unknown Setu simulator action: ${action}`);
}

module.exports = {
  getSetuRuntimeConfig,
  assertSetuCallAllowed,
  simulateSetuResponse,
};
