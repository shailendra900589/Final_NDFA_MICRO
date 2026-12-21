'use strict';

const { quoteFixi } = require('../utils/fixiLoan');
const Decimal = require('decimal.js');
const { pool, withTransaction } = require('../config/db');
const { getHeaderClockDash, getIstNowParts, parseFlexibleDate } = require('../utils/dates');
const { nextVoucherNo, nextReceiptNo } = require('../utils/series');
const { getCallerUser, getScopedBranches } = require('./membersService');
const { resolveCallerBranchScope, buildBranchInClause, isAdminCaller } = require('../utils/branchScope');
const { getUserBackDateStatus, assertBackDateAllowed } = require('../utils/backDatePermission');

function roundHalfEven(v, dp = 2) {
  return new Decimal(v || 0).toDecimalPlaces(dp, Decimal.ROUND_HALF_EVEN);
}

function isoToday() {
  return getIstNowParts(new Date()).isoDate;
}

async function computeLateFeeSummary(conn, loanId, cutoffIso = null, knownMemId = null) {
  const cutoff = cutoffIso || isoToday();
  const [schedRows] = await conn.query(
    `SELECT DATE_FORMAT(InsDate, '%Y-%m-%d') AS insDate, MAX(IFNULL(Total, 0)) AS Total, COUNT(*) AS cnt
     FROM loancarduser
     WHERE loan_id = ? AND InsDate < ?
     GROUP BY DATE_FORMAT(InsDate, '%Y-%m-%d')
     ORDER BY insDate ASC`,
    [String(loanId), cutoff]
  );
  const [paidRows] = await conn.query(
    `SELECT DATE_FORMAT(paDate, '%Y-%m-%d') AS paDate, COUNT(*) AS cnt
     FROM loancarduser
     WHERE loan_id = ? AND paDate IS NOT NULL
     GROUP BY DATE_FORMAT(paDate, '%Y-%m-%d')
     ORDER BY paDate ASC`,
    [String(loanId)]
  );
  const [metaRows] = await conn.query(
    `SELECT pd.Member_id, m.LateFeeAmount, m.LateFeeType, p.LateFee, p.LateFeesType
     FROM purchase_details pd
     LEFT JOIN memberdetails m ON m.appNo = pd.appNo
     LEFT JOIN product_master p ON p.ProductID COLLATE utf8mb4_general_ci = pd.ProductID COLLATE utf8mb4_general_ci
     WHERE pd.LoanId = ? LIMIT 1`,
    [String(loanId)]
  );
  const meta = metaRows[0] || {};
  const memId = knownMemId || meta.Member_id || '';
  const { totalBounced, totalFee } = require('./lateFeeAccrual')(schedRows, paidRows, meta);

  const [paidFeeRows] = await conn.query(
    `SELECT (
       IFNULL((SELECT SUM(IFNULL(LateFee, 0)) FROM loancarduser WHERE loan_id = ?), 0) +
       IFNULL((SELECT SUM(IFNULL(paid, 0)) FROM loancardsummary WHERE ${memId ? 'MemID = ? AND ' : ''}loan_id = ? AND Remark = 'Late Fees'), 0)
     ) AS paidFee`,
    memId ? [String(loanId), String(memId), String(loanId)] : [String(loanId), String(loanId)]
  );
  const alreadyPaid = new Decimal(paidFeeRows[0]?.paidFee || 0);
  const remaining = Decimal.max(0, totalFee.minus(alreadyPaid));

  return {
    totalBounced,
    totalFee: totalFee.toFixed(2),
    alreadyPaid: alreadyPaid.toFixed(2),
    remainingFee: remaining.toFixed(2),
  };
}

async function computeOverdueSummary(conn, loanId, asOfIso = isoToday()) {
  const empty = { overdueDays: 0, totalOverdue: '0.00', alreadyPaid: '0.00', remaining: '0.00' };
  const [rows] = await conn.query(
    `SELECT DATE_FORMAT(l.InsDate, '%Y-%m-%d') AS maturityDate,
            DATE_FORMAT(l.paDate, '%Y-%m-%d') AS paDateIso,
            IFNULL(l.Interest, 0) AS lastInterest,
            IFNULL(m.PlanMode, '') AS planMode,
            CASE WHEN IFNULL(p.Loan_Status, '') = 'Sanctioned' THEN 'Active' ELSE 'Closed' END AS loanStatus
     FROM loancarduser l
     INNER JOIN purchase_details p ON p.LoanId = l.loan_id
     LEFT JOIN memberdetails m ON m.appNo COLLATE utf8mb4_general_ci = p.appNo COLLATE utf8mb4_general_ci
     WHERE l.loan_id = ?
     ORDER BY l.InsDate DESC, l.sNo DESC LIMIT 1`,
    [String(loanId)]
  );
  const info = rows[0];
  if (!info?.maturityDate) return { ...empty, maturityDate: '' };

  const targetIso = info.loanStatus === 'Active'
    ? asOfIso
    : (info.paDateIso || asOfIso);
  const diffDays = Math.round((Date.parse(targetIso) - Date.parse(info.maturityDate)) / 86400000);
  const overdueDays = Math.max(0, Number.isFinite(diffDays) ? diffDays : 0);

  const lastInt = new Decimal(info.lastInterest || 0);
  const mode = String(info.planMode || '').trim().toLowerCase();
  const divisor = mode === 'weekly' ? 7 : mode === 'monthly' ? 30 : 1;
  const perDay = lastInt.div(divisor);
  const totalOverdue = roundHalfEven(new Decimal(overdueDays).times(perDay), 2);

  const [paidRows] = await conn.query(
    "SELECT IFNULL(SUM(payment_amt), 0) AS paid FROM payment_det WHERE loan_id = ? AND PaymentType = 'OverDue Interest'",
    [String(loanId)]
  );
  const alreadyPaid = new Decimal(paidRows[0]?.paid || 0);
  return {
    maturityDate: info.maturityDate,
    planMode: info.planMode || '',
    perDayInterest: perDay.toFixed(6),
    overdueDays,
    totalOverdue: totalOverdue.toFixed(2),
    alreadyPaid: alreadyPaid.toFixed(2),
    remaining: Decimal.max(0, totalOverdue.minus(alreadyPaid)).toFixed(2),
  };
}

async function postReceiptVoucher(conn, {
  branchId,
  paymentModeGroup,
  accountHeadCode,
  amount,
  payDateIso,
  narration = 'Emi Collection',
  userCode,
  paymentDetId = null,
  loanId = '',
  settlementCol = false,
  isMandate = false,
  requireBranchHead = false,
}) {
  const [emiHead] = await conn.query(
    "SELECT account_code, account_name FROM accounts_head WHERE account_name = 'Emi Collection' AND Branch_ID = ? LIMIT 1",
    [String(branchId || '')]
  );
  const partyCode = emiHead[0]?.account_code || 0;
  const partyName = emiHead[0]?.account_name || 'Emi Collection';

  const [grpRows] = await conn.query('SELECT group_code, group_name FROM accounts_group WHERE group_code = ? LIMIT 1', [Number(paymentModeGroup || 7)]);
  const grpName = String(grpRows[0]?.group_name || '').toLowerCase();
  const isCash = grpName.includes('cash') || Number(paymentModeGroup) === 7;

  const voucherNo = await nextVoucherNo(conn, {
    partyCode,
    partyName,
    findIn: isCash ? 'Cash Recipt' : 'Bank Receipt',
    grandTotal: new Decimal(amount).toFixed(2),
    remark: `${narration} ${loanId}`.trim(),
    branchId: branchId || '',
    dateIso: payDateIso,
  });

  if (isCash) {
    await conn.query(
      `INSERT INTO cash_receipt_voucher (voucherno, date1, account_code, account_name, narration, amount, comapanyid, userid, entrydate, BranchID)
       VALUES (?, ?, ?, ?, ?, ?, '1', ?, CURDATE(), ?)`,
      [voucherNo, payDateIso, partyCode, partyName, narration, new Decimal(amount).toFixed(2), userCode, branchId || '']
    );
  } else {
    let [bankRows] = await conn.query(
      'SELECT account_code, account_name, group_code FROM accounts_head WHERE Branch_ID = ? AND group_code = ? AND account_code = ? LIMIT 1',
      [String(branchId || ''), Number(paymentModeGroup || 2), Number(accountHeadCode || 0)]
    );
    if (!bankRows.length && branchId) {
      [bankRows] = await conn.query(
        'SELECT account_code, account_name, group_code FROM accounts_head WHERE Branch_ID = ? AND account_code = ? LIMIT 1',
        [String(branchId), Number(accountHeadCode || 0)]
      );
    }
    if (!bankRows.length && !requireBranchHead) {
      [bankRows] = await conn.query(
        'SELECT account_code, account_name, group_code FROM accounts_head WHERE account_code = ? LIMIT 1',
        [Number(accountHeadCode || 0)]
      );
    }
    const bankCode = bankRows[0]?.account_code || Number(accountHeadCode || 0);
    const bankName = bankRows[0]?.account_name || 'Bank';
    await conn.query(
      `INSERT INTO bank_receipt_voucher (voucherno, date1, account_code, account_name, narration, amount, comapanyid, userid, entrydate, bank_code, bank_name, BranchID)
       VALUES (?, ?, ?, ?, ?, ?, '1', ?, CURDATE(), ?, ?, ?)`,
      [voucherNo, payDateIso, partyCode, partyName, narration, new Decimal(amount).toFixed(2), userCode, bankCode, bankName, branchId || '']
    );
    if (!isMandate && branchId) {
      const [grp12Rows] = await conn.query(
        'SELECT account_code, account_name FROM accounts_head WHERE group_code = 12 AND Branch_ID = ? LIMIT 1',
        [String(branchId)]
      );
      if (grp12Rows.length) {
        const g12Code = Number(grp12Rows[0].account_code);
        const g12Name = grp12Rows[0].account_name || 'Bank';
        const bbrvVoucherNo = await nextVoucherNo(conn, {
          partyCode,
          partyName,
          findIn: 'Bank Receipt',
          grandTotal: new Decimal(amount).toFixed(2),
          remark: `${narration} ${loanId}`.trim(),
          branchId: branchId || '',
          dateIso: payDateIso,
        });
        await conn.query(
          `INSERT INTO branchbank_receipt_voucher (voucherno, date1, account_code, account_name, narration, amount, comapanyid, userid, entrydate, bank_code, bank_name, BranchID, Status, LoanId)
           VALUES (?, ?, ?, ?, ?, ?, '1', ?, CURDATE(), ?, ?, ?, 'Pending', ?)`,
          [bbrvVoucherNo, payDateIso, partyCode, partyName, narration, new Decimal(amount).toFixed(2), userCode, g12Code, g12Name, branchId || '', loanId || null]
        );
      }
    }
  }

  if (paymentDetId) {
    const col = settlementCol ? 'VoucherNoSettelment' : 'VoucherNos';
    await conn.query(`UPDATE payment_det SET ${col} = ? WHERE Id = ?`, [String(voucherNo), paymentDetId]);
  }
  return voucherNo;
}

async function getNextPaymentDetEntryId(conn) {
  const [rows] = await conn.query('SELECT IFNULL(MAX(ENTERY_ID), 0) + 1 AS nxt FROM payment_det FOR UPDATE');
  return Number(rows[0].nxt);
}

// ---------- 1. RecoveryIndiv / BranchRecoveryIndiv ----------
async function getRecoveryInit(username) {
  const scope = await resolveCallerBranchScope(username, 'All', { defaultToFirst: false });
  const [payModes] = await pool.query(
    "SELECT group_code, group_name FROM accounts_group WHERE group_name IN ('Bank Accounts', 'Cash Accounts') ORDER BY group_name"
  );
  const backDateStatus = await getUserBackDateStatus(username);
  const [reasons] = await pool.query('SELECT Reason FROM reason_master ORDER BY Reason');
  return {
    serverTime: getHeaderClockDash(new Date()),
    branches: scope.branches,
    payModes,
    backDays: backDateStatus.backDays,
    backDateBranchCodes: backDateStatus.backDateBranchCodes,
    backDateBranchIds: backDateStatus.backDateBranchIds,
    isAdmin: scope.isAdmin,
    reasons: reasons.map((r) => r.Reason),
  };
}

async function getRecoveryDropdowns(branchId, centerId = '', loanId = '', username = 'superadmin') {
  const scope = await resolveCallerBranchScope(username, branchId, { defaultToFirst: true });
  const reqBranch = String(branchId || '').trim();
  if (!scope.isAdmin && reqBranch && reqBranch !== 'All' && !scope.allowedBranchIds.includes(reqBranch)) {
    return { centers: [], loans: [], insDates: [] };
  }
  const effBranchId = (!scope.isAdmin && (!reqBranch || !scope.allowedBranchIds.includes(reqBranch)))
    ? (scope.allowedBranchIds[0] || '')
    : reqBranch;
  if (!effBranchId || effBranchId === 'All') return { centers: [], loans: [], insDates: [] };
  branchId = effBranchId;
  const [centers] = await pool.query(
    "SELECT DISTINCT Center_code, CONCAT(Center_code, ' / ', Center_Name) AS Center_Name FROM center_master WHERE Branch_ID = ? ORDER BY Center_Name",
    [String(branchId)]
  );
  let loanSql = `SELECT DISTINCT LoanId, CONCAT(LoanId, ' / ', Member_id, ' / ', Name) AS LoanName, Member_id, Name,
                 (Prod_Name='Fixi Loan' AND Loan_Status='Sanctioned') AS isFixi
                 FROM purchase_details
                 WHERE Branch_ID = ?
                   AND IFNULL(Loan_Status,'') <> 'Settled'
                   AND LoanId NOT IN (SELECT DISTINCT loan_id FROM client_settled)`;
  const loanParams = [String(branchId)];
  if (centerId) {
    loanSql += ' AND Center_ID = ?';
    loanParams.push(String(centerId));
  }
  loanSql += ' ORDER BY LoanId DESC';
  const [loans] = await pool.query(loanSql, loanParams);

  let insSql = `SELECT DISTINCT DATE_FORMAT(InsDate, '%Y-%m-%d') AS InsDate, DATE_FORMAT(InsDate, '%d-%b-%Y') AS InsDateFmt
                FROM loancarduser
                WHERE Branch_ID = ? AND IFNULL(ChequeStatus, '') NOT IN ('Pending', 'Clear') AND Status = 'Unpaid'`;
  const insParams = [String(branchId)];
  if (loanId) {
    insSql += ' AND loan_id = ?';
    insParams.push(String(loanId));
  } else if (centerId) {
    insSql += ' AND Center_ID = ?';
    insParams.push(String(centerId));
  }
  insSql += ' ORDER BY InsDate ASC LIMIT 120';
  const [insDates] = await pool.query(insSql, insParams);

  return { centers, loans, insDates };
}

async function bindRecoveryGrid({ branchId, centerId = '', insDate = '', loanId = '', payDate = '', firstOnly = false, username = 'superadmin' }) {
  const scope = await resolveCallerBranchScope(username, branchId, { defaultToFirst: true });
  const reqBranch = String(branchId || '').trim();
  if (!scope.isAdmin && reqBranch && reqBranch !== 'All' && !scope.allowedBranchIds.includes(reqBranch)) {
    return { rows: [] };
  }
  const effBranchId = (!scope.isAdmin && (!reqBranch || !scope.allowedBranchIds.includes(reqBranch)))
    ? (scope.allowedBranchIds[0] || '')
    : reqBranch;
  if (!effBranchId || effBranchId === 'All') return { rows: [] };
  branchId = effBranchId;
  let sql = `SELECT l.sNo, l.MemID AS mem_id, l.MemName AS mem_name, l.loan_id, l.ProductID,
                    l.Princepal AS principel, l.Interest AS interest, l.Total AS total,
                    DATE_FORMAT(l.InsDate, '%Y-%m-%d') AS InsDate, DATE_FORMAT(l.InsDate, '%d-%b-%Y') AS InsDateFmt,
                    GREATEST(COALESCE(l.Total, 0) - COALESCE(l.paid, 0), 0) AS payable_amount,
                    IFNULL(l.Bouncingcharge, 0) AS Bouncingcharge,
                    pd.Disb_Date AS DisburseDate, DATE_FORMAT(pd.Disb_Date, '%d-%b-%Y') AS DisburseDateFmt
             FROM loancarduser l
             LEFT JOIN purchase_details pd ON pd.LoanId = l.loan_id
             WHERE l.Branch_ID = ? AND l.Status = 'Unpaid' AND IFNULL(l.ChequeStatus, '') NOT IN ('Pending', 'Clear')`;
  const params = [String(branchId)];
  if (centerId) { sql += ' AND l.Center_ID = ?'; params.push(String(centerId)); }
  if (loanId) { sql += ' AND l.loan_id = ?'; params.push(String(loanId)); }
  if (insDate) {
    const pd = parseFlexibleDate(insDate)?.isoDate || insDate;
    sql += ' AND l.InsDate = ?';
    params.push(pd);
  }
  sql += ' ORDER BY l.InsDate ASC, l.sNo ASC LIMIT ?';
  params.push(firstOnly && loanId ? 1 : 50);
  const [rawRows] = await pool.query(sql, params);

  if (!rawRows.length) return { rows: [] };

  const loanIds = [...new Set(rawRows.map((row) => row.loan_id))];
  const todayParts = getIstNowParts(new Date());
  const todayIso = todayParts.isoDate;

  const [[dailyBalances], [defaultDueRows]] = await Promise.all([
    pool.query(
      `SELECT loan_id, DATE_FORMAT(InsDate, '%Y-%m-%d') AS dueDate,
              SUM(GREATEST(COALESCE(Total, 0) - COALESCE(paid, 0), 0)) AS amount
       FROM loancarduser
       WHERE loan_id IN (?) AND Status = 'Unpaid'
       GROUP BY loan_id, InsDate ORDER BY loan_id, InsDate`,
      [loanIds]
    ),
    // Exact Default Loan Accounts (Due Installments till today) formula from reportsService.js
    pool.query(
      `SELECT cu.loan_id,
              COUNT(cu.loan_id) AS PendingInst,
              DATE_FORMAT(MIN(cu.InsDate), '%d-%b-%Y') AS FirstDueFmt,
              DATE_FORMAT(MAX(cu.InsDate), '%d-%b-%Y') AS LastDueFmt,
              IFNULL(SUM(COALESCE(cu.Total, 0) - COALESCE(cu.paid, 0)), 0) AS DueAmt
       FROM loancarduser cu
       INNER JOIN purchase_details p ON p.LoanId = cu.loan_id
       WHERE cu.loan_id IN (?)
         AND cu.Status = 'Unpaid'
         AND cu.InsDate < DATE_ADD(?, INTERVAL 1 DAY)
         AND p.Loan_Status = 'Sanctioned'
         AND p.LoanId NOT IN (SELECT DISTINCT loan_id FROM client_settled)
       GROUP BY cu.loan_id`,
      [loanIds, todayIso]
    ),
  ]);

  const balances = new Map();
  for (const row of dailyBalances) {
    const key = String(row.loan_id).toUpperCase();
    let balance = balances.get(key);
    if (!balance) {
      balance = { outstanding: new Decimal(0), daily: [] };
      balances.set(key, balance);
    }
    const amount = new Decimal(row.amount || 0);
    balance.outstanding = balance.outstanding.plus(amount);
    balance.daily.push({ date: row.dueDate, amount });
  }

  const defaultDueMap = new Map(
    defaultDueRows.map((d) => [String(d.loan_id || '').toUpperCase(), d])
  );

  const pIso = parseFlexibleDate(payDate)?.isoDate || todayIso;
  const feeCache = new Map();
  const enriched = [];
  for (const r of rawRows) {
    const upperLoanId = String(r.loan_id).toUpperCase();
    const balance = balances.get(upperLoanId);
    const defInfo = defaultDueMap.get(upperLoanId);
    const arrears = (balance?.daily || []).reduce((sum, day) =>
      day.date && day.date < r.InsDate ? sum.plus(day.amount) : sum, new Decimal(0));
    let feeInfo = feeCache.get(r.loan_id);
    if (!feeInfo && pIso > r.InsDate) {
      feeInfo = await computeLateFeeSummary(pool, r.loan_id, pIso, r.mem_id);
      feeCache.set(r.loan_id, feeInfo);
    }
    const lateFee = pIso > r.InsDate ? new Decimal(feeInfo?.remainingFee || 0) : new Decimal(0);
    const payAmt = new Decimal(r.payable_amount || 0).plus(new Decimal(r.Bouncingcharge || 0)).plus(lateFee);
    enriched.push({
      ...r,
      arrear_amount: arrears.toFixed(2),
      OutStanding: (balance?.outstanding || new Decimal(0)).toFixed(2),
      LateFee: lateFee.toFixed(2),
      PaidAmo: payAmt.toFixed(2),
      default_due_amount: new Decimal(defInfo?.DueAmt || 0).toFixed(2),
      default_pending_count: Number(defInfo?.PendingInst || 0),
      default_first_due_fmt: defInfo?.FirstDueFmt || '',
      default_last_due_fmt: defInfo?.LastDueFmt || '',
      default_as_of_fmt: todayParts.ddMmmYyyyDash,
    });
  }
  return { rows: enriched };
}

async function submitRecovery(payload, username, debitId=null) {
  const caller = await getCallerUser(username);
  const ist = getIstNowParts(new Date());
  const payIso = parseFlexibleDate(payload.payDate)?.isoDate || ist.isoDate;

  const isAdmin = isAdminCaller(caller);
  await assertBackDateAllowed({
    username,
    caller,
    branchId: payload.branchId,
    targetIso: payIso,
    todayIso: ist.isoDate,
    backDateEntry: Boolean(payload.backDateEntry),
    rangeErrorMessage: 'The payment date is outside your allowed back-date range.',
  });

  const individual = payload.individualCollection === true;
  const branchScoped = payIso !== ist.isoDate || individual || payload.isBranchRecovery === true || !isAdmin;
  if (branchScoped) {
    if (individual && (!Array.isArray(payload.rows) || payload.rows.length !== 1)) {
      throw new Error('Select one loan for individual collection.');
    }
    const branches = await getScopedBranches(username);
    if (!branches.some((branch) => String(branch.Branch_ID) === String(payload.branchId))) {
      throw new Error('Select a branch you can access.');
    }
    if (!parseFlexibleDate(payload.payDate)?.isoDate || payIso > ist.isoDate || (payIso !== ist.isoDate && !payload.backDateEntry)) {
      throw new Error('Select a valid payment date.');
    }
  }

  return withTransaction(async (conn) => {
    const items = payload.rows || [];
    if (!items.length) throw new Error('No recovery rows selected.');
    if (debitId) {
      if (!await require('./setuDebit').lockDebit(conn,debitId,items))
        return {results:[],alreadyPosted:true};
    } else if (items.some(row=>String(row.payRemarks||'').trim().toLowerCase()==='mandate')) {
      throw Error('Mandate payments require a confirmed Setu execution.');
    }
    const results = [];

    for (const row of items) {
      const paidAmt = new Decimal(row.paidAmt || 0);
      const lateFeeAmt = new Decimal(row.lateFee || 0);
      if (paidAmt.lte(0) && !row.isCheque) continue;
      if (!row.paymentModeGroup) throw new Error('Please select payment mode!');

      const isCheque = String(row.paymentModeName || '').toLowerCase().includes('cheque');
      const [pdRows] = await conn.query('SELECT * FROM purchase_details WHERE LoanId = ? LIMIT 1', [String(row.loanId)]);
      const pd = pdRows[0] || {};

      if (branchScoped) {
        if (String(pd.Branch_ID) !== String(payload.branchId) || (individual && isCheque)) {
          throw new Error('Select a valid loan and payment mode for this branch.');
        }
        if (!isCheque) {
          const [[account]] = await conn.query(
            `SELECT h.account_code FROM accounts_head h JOIN accounts_group g ON g.group_code = h.group_code
             WHERE h.Branch_ID = ? AND h.group_code = ? AND h.account_code = ?
               AND g.group_name IN ('Cash Accounts', 'Bank Accounts') LIMIT 1`,
            [payload.branchId, row.paymentModeGroup, row.accountHeadCode]
          );
          if (!account) throw new Error('Select a valid account head for the payment mode.');
        }
        if (individual) {
          const [[due]] = await conn.query(
            `SELECT sNo, GREATEST(COALESCE(Total, 0) - COALESCE(paid, 0), 0) AS payable, ChequeStatus
             FROM loancarduser WHERE loan_id = ? AND Branch_ID = ? AND Status = 'Unpaid' AND sNo = ?
             LIMIT 1 FOR UPDATE`,
            [row.loanId, payload.branchId, Number(row.sNo || 0)]
          );
          if (!due || ['Pending', 'Clear'].includes(due.ChequeStatus) ||
              !new Decimal(due.payable).eq(new Decimal(row.expectedPayable ?? -1))) {
            throw new Error('The installment changed. Reload it before collecting payment.');
          }
        }
        const [[totRow]] = await conn.query(
          `SELECT IFNULL(SUM(GREATEST(COALESCE(Total, 0) - COALESCE(paid, 0), 0)), 0) AS totalOutstanding,
                  IFNULL(SUM(IFNULL(Bouncingcharge, 0)), 0) AS totalBouncing
           FROM loancarduser WHERE loan_id = ? AND Branch_ID = ? AND Status = 'Unpaid'`,
          [row.loanId, payload.branchId]
        );
        const maxEmiBalance = new Decimal(totRow?.totalOutstanding || 0).plus(new Decimal(totRow?.totalBouncing || 0));
        const emiPortion = paidAmt.minus(lateFeeAmt);
        if (paidAmt.lte(0) || lateFeeAmt.lt(0) || emiPortion.lte(0) || emiPortion.gt(maxEmiBalance)) {
          throw new Error('Enter a positive amount up to the outstanding EMI balance.');
        }
      }

      if (isCheque) {
        const chqDate = parseFlexibleDate(row.chequeDate)?.isoDate || payIso;
        await conn.query(
          `UPDATE loancarduser
           SET ChequeStatus='Pending', PaymentMode='Cheque', TempPaid=?, TempLateFee=?, UTRNo=?, ChequeDate=?, PaymentRemark=?, paDate=?
           WHERE loan_id = ? AND sNo = ?`,
          [paidAmt.toFixed(2), lateFeeAmt.toFixed(2), row.utrNo || '', chqDate, row.payRemarks || '', payIso, row.loanId, Number(row.sNo)]
        );
        results.push({ loanId: row.loanId, chequePending: true });
        continue;
      }

      if (!row.accountHeadCode || Number(row.accountHeadCode) === 0) {
        throw new Error('Please select payment mode and account head!');
      }

      const receiptNo = await nextReceiptNo(conn);
      const [unpaidRows] = await conn.query(
        "SELECT * FROM loancarduser WHERE loan_id = ? AND Status = 'Unpaid' ORDER BY sNo ASC FOR UPDATE",
        [String(row.loanId)]
      );
      if (!unpaidRows.length) throw new Error(`No unpaid installments found for ${row.loanId}`);

      let remToApply = paidAmt.minus(lateFeeAmt);
      if (remToApply.lt(0)) remToApply = new Decimal(0);
      let firstAffected = true;

      for (const emi of unpaidRows) {
        if (remToApply.lte(0)) break;
        const alreadyPaidOnEmi = new Decimal(emi.paid || 0);
        const target = Decimal.max(0, new Decimal(emi.Total || 0).minus(alreadyPaidOnEmi));
        const apply = Decimal.min(remToApply, target);
        const newPaid = alreadyPaidOnEmi.plus(apply);
        const newArrear = Decimal.max(0, new Decimal(emi.Total).minus(newPaid));
        const newStatus = newArrear.eq(0) ? 'Paid' : 'Unpaid';
        const rowLateFee = firstAffected ? lateFeeAmt : new Decimal(0);

        await conn.query(
          `UPDATE loancarduser
           SET Status = ?, paDate = ?, paid = ?, arrear = ?, Remark = ?, userId = ?,
               LateFee = IFNULL(LateFee, 0) + ?, CollectionID = ?, PaymentMode = ?, UTRNo = ?, PaymentRemark = ?, Entered_By = ?, EntryDate = NOW(3)
           WHERE loan_id = ? AND sNo = ?`,
          [
            newStatus, payIso, newPaid.toFixed(2), newArrear.toFixed(2), row.remark || 'Present',
            caller.userCode, rowLateFee.toFixed(2), receiptNo, row.paymentModeGroup, row.utrNo || '', row.payRemarks || '', username,
            row.loanId, emi.sNo,
          ]
        );

        await conn.query(
          `INSERT INTO loancardsummary (
             sNo, MemID, Prod_Name, Prod_Amo, Princepal, Interest, Total, InsDate, Status, paDate,
             centername, arrear, branchName, Agent_code, Agent_Name, paid, MemName, loan_id, Remark, userId,
             ProductID, Branch_ID, Center_ID, LateFee, actuallatefee, EntryDate, CollectionID, PaymentMode, PaymentRemark, UTRNo, Entered_By
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(3), ?, ?, ?, ?, ?)`,
          [
            emi.sNo, emi.MemID, emi.Prod_Name, emi.Prod_Amo, emi.Princepal, emi.Interest, emi.Total, emi.InsDate, newStatus, payIso,
            emi.centername, newArrear.toFixed(2), emi.branchName, emi.Agent_code, emi.Agent_Name, apply.toFixed(2), emi.MemName,
            row.loanId, row.remark || 'Present', caller.userCode, emi.ProductID, emi.Branch_ID, emi.Center_ID,
            rowLateFee.toFixed(2), new Decimal(row.actualLateFee || rowLateFee).toFixed(2),
            receiptNo, row.paymentModeGroup, row.payRemarks || '', row.utrNo || '', username,
          ]
        );
        remToApply = remToApply.minus(apply);
        firstAffected = false;
      }
      if(debitId && !remToApply.isZero())throw Error('Confirmed Setu debit exceeds allocatable balance');

      const enteryId = await getNextPaymentDetEntryId(conn);
      const [pdIns] = await conn.query(
        `INSERT INTO payment_det (
           mem_id, payment_date, payment_amt, branch, center, loan_id, username, EntryNo,
           Branch_ID, Center_ID, LateFee, LateFees, ENTERY_ID, ENTERED_BY, ENTERED_DATE, PaymentMode, UTRNo, PaymentRemark, Remarks
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'INDIVI', NOW(3), ?, ?, ?, 'INDIV')`,
        [
          (individual ? pd.Member_id : row.memId || pd.Member_id) || '', payIso, paidAmt.toFixed(2), pd.Branch || '', pd.CenterName || '',
          row.loanId, caller.userCode, receiptNo, pd.Branch_ID || payload.branchId || '', pd.Center_ID || '',
          lateFeeAmt.toFixed(2), lateFeeAmt.toFixed(2), enteryId, row.paymentModeGroup, row.utrNo || '', row.payRemarks || '',
        ]
      );

      const voucherNo = await postReceiptVoucher(conn, {
        branchId: pd.Branch_ID || payload.branchId,
        paymentModeGroup: row.paymentModeGroup,
        accountHeadCode: row.accountHeadCode,
        amount: paidAmt.toFixed(2),
        payDateIso: payIso,
        narration: 'Emi Collection',
        userCode: caller.userCode,
        paymentDetId: pdIns.insertId,
        loanId: row.loanId,
        isMandate: row.payRemarks === 'Mandate' || payload.isMandate === true,
        requireBranchHead: branchScoped,
      });

      if (debitId) {
        const [link]=await conn.query('UPDATE setu_debit_register SET payment_id=? WHERE execution_id=? AND payment_id IS NULL',[pdIns.insertId,debitId]);
        if(link.affectedRows!==1)throw Error('Payment already recorded');
      }
      results.push({ loanId: row.loanId, receiptNo, voucherNo, amount: paidAmt.toFixed(2) });
    }

    return {
      results,
      message: results[0]?.chequePending ? 'Record Saved SuccessFully' : 'Record Update Successfully !',
    };
  });
}

// ---------- 2. Fixed Loan Recovery (RecoveryIndivFixed.aspx) ----------
async function getFixedLoans(branchId, username = 'superadmin') {
  const scope = await resolveCallerBranchScope(username, branchId, { defaultToFirst: true });
  const effBranch = !scope.isAdmin
    ? (scope.allowedBranchIds.includes(String(branchId || '')) ? String(branchId) : (scope.allowedBranchIds[0] || '__NONE__'))
    : String(branchId || '');
  const [rows] = await pool.query(
    `SELECT DISTINCT LoanId, CONCAT(LoanId, ' / ', Member_id, ' / ', Name) AS LoanName
     FROM purchase_details WHERE Prod_Name IN ('NON MI','Fixi Loan') AND Branch_ID = ? AND IFNULL(Loan_Status,'') <> 'Settled' ORDER BY LoanId DESC`,
    [effBranch]
  );
  return rows;
}

async function getFixedLoanInfo(loanId, username, db = pool) {
  const [rows] = await db.query(
    `SELECT pd.LoanId, pd.Branch_ID, pd.Prod_Name, pd.Loan_Status, m.Prod_Amo AS originalAmount, pd.Member_id, pd.Name, pd.Disb_Date, DATE_FORMAT(pd.Disb_Date, '%Y-%m-%d') AS regDateIso,
            IFNULL(m.ROI, 60) AS ROI, m.InterestDuration, pd.PlanMode,
            (SELECT CASE WHEN IFNULL(MAX(ActualPrincipalAmount),0)=0 THEN MAX(Prod_Amo) ELSE MAX(ActualPrincipalAmount) END FROM loancarduser WHERE loan_id = pd.LoanId) AS loanAmount
     FROM purchase_details pd
     LEFT JOIN memberdetails m ON m.Member_Id = pd.Member_id AND m.appNo = pd.appNo
     WHERE pd.LoanId = ? LIMIT 1`,
    [String(loanId)]
  );
  const info = rows[0];
  if (info?.Prod_Name !== 'Fixi Loan') return info || null;
  const scope = await resolveCallerBranchScope(username, String(info.Branch_ID), { defaultToFirst:false });
  if (!scope.isAdmin && !scope.allowedBranchIds.includes(String(info.Branch_ID))) throw new Error('Branch access denied.');
  const [receipts] = await db.query(
    "SELECT DATE_FORMAT(payment_date,'%Y-%m-%d') AS day, payment_amt AS amount, Remarks AS split FROM payment_det WHERE loan_id=? ORDER BY payment_date,Id", [loanId]);
  Object.defineProperty(info,'receipts',{value:receipts});
  if (info.InterestDuration !== 'Annually') info.PlanMode = 'Monthly';
  const state = quoteFixi(info,isoToday(),'interest',0);
  info.loanAmount = state.loanAmount;
  info.interestDue = state.due;
  info.version = receipts.length;
  return info;
}

function calculateFixedLoanAmounts({ loanAmount, roi, planMode, regDateIso, payDateIso, paymentType, principalAmount = 0 }) {
  const amt = new Decimal(loanAmount || 0);
  const rate = new Decimal(roi || 60);
  const dReg = new Date(`${regDateIso}T00:00:00`);
  const dPay = new Date(`${payDateIso}T00:00:00`);

  let intAmt = new Decimal(0);
  if (String(planMode).toLowerCase() === 'monthly') {
    let months = (dPay.getFullYear() - dReg.getFullYear()) * 12 + dPay.getMonth() - dReg.getMonth();
    if (dPay.getDate() < dReg.getDate()) months -= 1;
    months = Math.max(0, months);
    intAmt = roundHalfEven(amt.times(rate).div(100).div(12).times(months), 0);
  } else {
    const days = Math.max(0, Math.floor((dPay.getTime() - dReg.getTime()) / 86400000));
    intAmt = roundHalfEven(amt.times(rate).div(100).div(365).times(days), 0);
  }

  const prin = paymentType === 'interest' ? new Decimal(0) : roundHalfEven(principalAmount || 0, 0);
  const finalInt = paymentType === 'Principal' ? new Decimal(0) : intAmt;
  const total = prin.plus(finalInt);
  return {
    principal: prin.toFixed(2),
    interest: finalInt.toFixed(2),
    total: total.toFixed(2),
  };
}

async function fixiCollectionQuote(input, username) {
  const info = await getFixedLoanInfo(input.loanId, username);
  const date = parseFlexibleDate(input.date)?.isoDate;
  if (!date || date > isoToday()) throw new Error('Invalid collection date.');
  if (info?.Prod_Name !== 'Fixi Loan' || info.Loan_Status !== 'Sanctioned' || String(info.Branch_ID) !== input.branchId)
    throw new Error('Select an active Fixi Loan in this branch.');
  const state = quoteFixi(info,date,'interest',0);
  return {
    loan:true, version:info.version, interestAmount:state.interestAmount,
    requiredAmt:input.paymentType === 'Principal Paid' ? state.loanAmount : state.due,
    totalOutstanding:new Decimal(state.loanAmount).plus(state.due).toFixed(2),
    summaryText:'Fixi Loan Â· Principal outstanding â‚¹'+state.loanAmount+' Â· Interest due â‚¹'+state.due
  };
}

async function submitFixiCollection(input, username) {
  const quote = await fixiCollectionQuote(input,username);
  const principal = input.paymentType === 'Principal Paid';
  const amount = new Decimal(input.extraAmount || 0);
  if (!amount.isFinite() || amount.lte(0) || amount.dp()>2 || amount.gt(quote.requiredAmt) ||
      input.version !== quote.version)
    throw new Error('Check the current Fixi Loan balance and payment amount.');
  const [[head]] = await pool.query('SELECT 1 FROM accounts_head WHERE Branch_ID=? AND group_code=? AND account_code=? LIMIT 1',
    [input.branchId,input.paymentModeGroup,input.accountHeadCode]);
  if (!head) throw new Error('Select a valid branch account.');
  return submitFixedRecovery({...input,fixiOnly:true,payDate:input.date,confirmedTotal:amount.toFixed(2),
    principalAmount:principal ? amount.toFixed(2) : '0',paymentType:principal ? 'Principal' : 'interest'},username);
}

async function submitFixedRecovery(payload, username) {
  const caller = await getCallerUser(username);
  const payIso = parseFlexibleDate(payload.payDate)?.isoDate || isoToday();
  const info = await getFixedLoanInfo(payload.loanId, username);
  if (!info) throw new Error('Loan not found.');

  const fixi = info.Prod_Name === 'Fixi Loan';
  if (payload.fixiOnly && (!fixi || info.Loan_Status !== 'Sanctioned' || String(info.Branch_ID)!==payload.branchId))
    throw new Error('Fixi Loan unavailable.');
  if (fixi) {
    if (!parseFlexibleDate(payload.payDate) || payIso > isoToday()) throw new Error('Invalid payment date.');
    await assertBackDateAllowed({ username, caller, branchId:info.Branch_ID, targetIso:payIso, todayIso:isoToday(), backDateEntry:payIso !== isoToday() });
  }
  const interestPayment = payload.fixiOnly && payload.paymentType === 'interest' ? payload.confirmedTotal : undefined;
  const calc = fixi ? quoteFixi(info,payIso,payload.paymentType,payload.principalAmount,interestPayment) : calculateFixedLoanAmounts({
    loanAmount: info.loanAmount,
    roi: info.ROI,
    planMode: payload.planMode || info.PlanMode || 'Monthly',
    regDateIso: info.regDateIso,
    payDateIso: payIso,
    paymentType: payload.paymentType,
    principalAmount: payload.principalAmount,
  });

  if (new Decimal(calc.principal).gt(new Decimal(info.loanAmount || 0))) {
    throw new Error('Please fill principal amount less than or equal to loan amount!');
  }
  const totalAmt = new Decimal(calc.total);
  if (totalAmt.lte(0)) throw new Error('Total payable amount must be greater than zero.');
  if (!payload.paymentModeGroup || !payload.accountHeadCode) throw new Error('Please select payment mode!');

  return withTransaction(async (conn) => {
    if (fixi) {
      await conn.query('SELECT LoanId FROM purchase_details WHERE LoanId=? FOR UPDATE',[payload.loanId]);
      const current = await getFixedLoanInfo(payload.loanId,username,conn);
      if (current?.Prod_Name !== 'Fixi Loan' || current.Loan_Status === 'Settled' || current.version !== payload.version ||
          JSON.stringify(quoteFixi(current,payIso,payload.paymentType,payload.principalAmount,interestPayment)) !== JSON.stringify(calc) ||
          payload.confirmedTotal !== calc.total) throw new Error('Re-select loan and calculate before saving.');
    }
    const receiptNo = await nextReceiptNo(conn);
    const isFullSettle = fixi ? calc.closed : new Decimal(calc.principal).eq(new Decimal(info.loanAmount || 0)) && new Decimal(calc.principal).gt(0);

    if (!fixi) await conn.query(
      `UPDATE loancarduser
       SET ActualPrincipalAmount = GREATEST(0, IFNULL(NULLIF(ActualPrincipalAmount,0), Prod_Amo) - ?),
           PaidPrincipalAmount = IFNULL(PaidPrincipalAmount, 0) + ?,
           Status = ?, paDate = ?, paid = IFNULL(paid, 0) + ?,
           PaymentMode = ?, UTRNo = ?
       WHERE loan_id = ? AND Status = 'Unpaid' ORDER BY sNo ASC LIMIT 1`,
      [calc.principal, calc.principal, isFullSettle ? 'Paid' : 'Unpaid', payIso, calc.total, payload.paymentModeGroup, payload.utrNo || '', payload.loanId]
    );

    if (isFullSettle) {
      await conn.query("UPDATE purchase_details SET Loan_Status = 'Settled' WHERE LoanId = ?", [payload.loanId]);
    }

    const [pdRows] = await conn.query('SELECT * FROM purchase_details WHERE LoanId = ? LIMIT 1', [payload.loanId]);
    const pd = pdRows[0] || {};
    const enteryId = await getNextPaymentDetEntryId(conn);
    const [ins] = await conn.query(
      `INSERT INTO payment_det (
         mem_id, payment_date, payment_amt, branch, center, loan_id, username, EntryNo,
         Branch_ID, Center_ID, ENTERY_ID, ENTERED_BY, ENTERED_DATE, PaymentMode, UTRNo, Remarks, PaymentType
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'NONMI', NOW(3), ?, ?, ?, ?)`,
      [
        pd.Member_id || '', payIso, calc.total, pd.Branch || '', pd.CenterName || '',
        payload.loanId, caller.userCode, receiptNo, pd.Branch_ID || '', pd.Center_ID || '',
        enteryId, payload.paymentModeGroup, payload.utrNo || '', fixi ? JSON.stringify({fixiPrincipal:calc.principal, fixiInterest:calc.interest, note:String(payload.remark || "").slice(0,60)}) : 'NON MI', payload.paymentType,
      ]
    );

    const voucherNo = await postReceiptVoucher(conn, {
      branchId: pd.Branch_ID,
      paymentModeGroup: payload.paymentModeGroup,
      accountHeadCode: payload.accountHeadCode,
      amount: calc.total,
      payDateIso: payIso,
      narration: 'Emi Collection',
      userCode: caller.userCode,
      paymentDetId: ins.insertId,
      loanId: payload.loanId,
    });

    return { receiptNo, voucherNo, message: 'Record Saved SuccessFully' };
  });
}

// ---------- 3. Cheque Recovery (Recoverycheque.aspx) ----------
async function listPendingCheques(username) {
  const scope = await resolveCallerBranchScope(username, 'All', { defaultToFirst: false });
  const branchClause = buildBranchInClause('Branch_ID', scope.isAdmin ? null : scope.allowedBranchIds);
  const sql = `SELECT sNo, MemID, MemName, loan_id, Prod_Name, Total, Princepal, Interest, branchName, Branch_ID,
                    DATE_FORMAT(InsDate, '%d-%b-%Y') AS InsDateFmt, DATE_FORMAT(paDate, '%Y-%m-%d') AS payDateIso,
                    IFNULL(TempPaid, Total) AS PaidAmt, IFNULL(TempLateFee, 0) AS LateFeeAmt,
                    PaymentMode, UTRNo, PaymentRemark, ChequeStatus
             FROM loancarduser
             WHERE PaymentMode = 'Cheque' AND ChequeStatus = 'Pending'${branchClause.clause}
             ORDER BY InsDate DESC LIMIT 200`;
  const [rows] = await pool.query(sql, branchClause.params);
  return rows;
}

async function updateChequeStatus({ loanId, sNo, decision, payDate }, username) {
  const caller = await getCallerUser(username);
  return withTransaction(async (conn) => {
    const [rows] = await conn.query('SELECT * FROM loancarduser WHERE loan_id = ? AND sNo = ? LIMIT 1', [String(loanId), Number(sNo)]);
    if (!rows.length) throw new Error('Cheque installment record not found.');
    const r = rows[0];

    if (decision === 'Bounce') {
      const [pm] = await conn.query('SELECT IFNULL(Bouncingcharge, 0) AS bc FROM product_master WHERE ProductID = ? LIMIT 1', [String(r.ProductID || '')]);
      const bc = new Decimal(pm[0]?.bc || 0);
      await conn.query(
        "UPDATE loancarduser SET ChequeStatus = 'Bounce', Status = 'Unpaid', Bouncingcharge = IFNULL(Bouncingcharge, 0) + ? WHERE loan_id = ? AND sNo = ?",
        [bc.toFixed(2), String(loanId), Number(sNo)]
      );
      return 'Updated Successfully!';
    }

    const payIso = parseFlexibleDate(payDate || r.paDate)?.isoDate || isoToday();
    const paidAmt = new Decimal(r.TempPaid || r.Total || 0);
    const lateFeeAmt = new Decimal(r.TempLateFee || 0);
    const receiptNo = await nextReceiptNo(conn);

    await conn.query(
      `UPDATE loancarduser
       SET ChequeStatus = 'Clear', Status = 'Paid', paDate = ?, paid = ?, arrear = 0, LateFee = ?, CollectionID = ?, EntryDate = NOW(3)
       WHERE loan_id = ? AND sNo = ?`,
      [payIso, paidAmt.toFixed(2), lateFeeAmt.toFixed(2), receiptNo, String(loanId), Number(sNo)]
    );

    const enteryId = await getNextPaymentDetEntryId(conn);
    await conn.query(
      `INSERT INTO payment_det (
         mem_id, payment_date, payment_amt, branch, center, loan_id, username, EntryNo,
         Branch_ID, Center_ID, LateFee, ENTERY_ID, ENTERED_BY, ENTERED_DATE, PaymentMode, UTRNo, PaymentRemark, Remarks
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'CHEQUE', NOW(3), 'Cheque', ?, ?, 'CHEQUE')`,
      [
        r.MemID || '', payIso, paidAmt.toFixed(2), r.branchName || '', r.centername || '',
        loanId, caller.userCode, receiptNo, r.Branch_ID || '', r.Center_ID || '',
        lateFeeAmt.toFixed(2), enteryId, r.UTRNo || '', r.PaymentRemark || '',
      ]
    );
    return 'Updated Successfully!';
  });
}

// ---------- 4. Mobile App Collection Approval (ApproveCollectionByApp.aspx) ----------
async function listMobileCollections({ collectorId = '', branch = '', fromDate = '', toDate = '' } = {}, username = 'superadmin') {
  const scope = await resolveCallerBranchScope(username, 'All', { defaultToFirst: false });
  let sql = `SELECT m.id, m.MemberId, m.LoanID, m.CollectorId, m.Name, m.Branch, m.PayableAmount, m.PaidAmount,
                    m.LateFee, DATE_FORMAT(m.PaymentDate, '%d-%b-%Y') AS PaymentDateFmt, DATE_FORMAT(m.PaymentDate, '%Y-%m-%d') AS PaymentDateIso,
                    m.CollectionBy, m.ApproveStatus,
                    IFNULL((SELECT SUM(IFNULL(paid, 0)) FROM loancarduser WHERE loan_id COLLATE utf8mb4_general_ci = m.LoanID COLLATE utf8mb4_general_ci), 0) AS TotalPaidSoFar
             FROM tblmobileappcollection m
             WHERE IFNULL(m.ApproveStatus, 0) = 0`;
  const params = [];
  if (collectorId) { sql += ' AND m.CollectorId = ?'; params.push(String(collectorId)); }
  if (!scope.isAdmin) {
    const allowedNames = scope.branches.map((b) => String(b.Branch || '').trim().toUpperCase()).filter(Boolean);
    const reqB = String(branch || '').trim().toUpperCase();
    if (reqB && reqB !== '--SELECT--' && reqB !== 'ALL' && allowedNames.includes(reqB)) {
      sql += ' AND UPPER(TRIM(m.Branch)) = ?';
      params.push(reqB);
    } else if (allowedNames.length) {
      sql += ` AND UPPER(TRIM(m.Branch)) IN (${allowedNames.map(() => '?').join(',')})`;
      params.push(...allowedNames);
    } else {
      sql += ' AND 1=0';
    }
  } else if (branch && branch !== '--Select--' && branch !== 'All') { sql += ' AND UPPER(TRIM(m.Branch)) = UPPER(TRIM(?))'; params.push(String(branch)); }
  const f = parseFlexibleDate(fromDate)?.isoDate;
  const t = parseFlexibleDate(toDate)?.isoDate;
  if (f) { sql += ' AND DATE(m.PaymentDate) >= ?'; params.push(f); }
  if (t) { sql += ' AND DATE(m.PaymentDate) <= ?'; params.push(t); }
  sql += ' ORDER BY m.id ASC LIMIT 300';
  const [rows] = await pool.query(sql, params);
  return rows;
}

async function decideMobileCollection({ id, collectedAmt, action }, username) {
  const caller = await getCallerUser(username);
  return withTransaction(async (conn) => {
    const [mRows] = await conn.query('SELECT * FROM tblmobileappcollection WHERE id = ? LIMIT 1', [Number(id)]);
    if (!mRows.length) throw new Error('Collection entry not found.');
    const rec = mRows[0];

    if (action === 'reject') {
      await conn.query('UPDATE tblmobileappcollection SET ApproveStatus = 2 WHERE id = ?', [Number(id)]);
      return 'Record Rejected Successfully';
    }

    const [prev] = await conn.query(
      'SELECT MIN(id) AS prevId FROM tblmobileappcollection WHERE LoanID = ? AND IFNULL(ApproveStatus, 0) = 0',
      [rec.LoanID]
    );
    if (prev[0]?.prevId && Number(prev[0].prevId) < Number(id)) {
      throw new Error('Please approve previous collection of same loan id..!!');
    }

    const amt = new Decimal(collectedAmt || rec.PaidAmount || 0);
    if (amt.lte(0)) throw new Error('Please enter the collected amt..!!');

    const [pdRows] = await conn.query('SELECT * FROM purchase_details WHERE LoanId = ? LIMIT 1', [rec.LoanID]);
    const pd = pdRows[0] || {};
    const branchId = pd.Branch_ID || '';

    const payIso = rec.PaymentDate ? new Date(rec.PaymentDate).toISOString().slice(0, 10) : isoToday();
    const receiptNo = await nextReceiptNo(conn);
    await conn.query('UPDATE tblmobileappcollection SET ApproveStatus = 1, PaidAmount = ? WHERE id = ?', [amt.toFixed(2), Number(id)]);

    const [unpaid] = await conn.query("SELECT * FROM loancarduser WHERE loan_id = ? AND Status = 'Unpaid' ORDER BY sNo ASC LIMIT 1", [rec.LoanID]);
    if (unpaid.length) {
      const emi = unpaid[0];
      const newPaid = new Decimal(emi.paid || 0).plus(amt);
      const newArrear = Decimal.max(0, new Decimal(emi.Total).minus(newPaid));
      await conn.query(
        'UPDATE loancarduser SET paid = ?, arrear = ?, Status = ?, paDate = ?, CollectionID = ?, CollectorID = ? WHERE loan_id = ? AND sNo = ?',
        [newPaid.toFixed(2), newArrear.toFixed(2), newArrear.eq(0) ? 'Paid' : 'Unpaid', payIso, receiptNo, rec.CollectorId || '', rec.LoanID, emi.sNo]
      );
    }

    const enteryId = await getNextPaymentDetEntryId(conn);
    const [ins] = await conn.query(
      `INSERT INTO payment_det (
         mem_id, payment_date, payment_amt, branch, center, loan_id, username, EntryNo,
         Branch_ID, Center_ID, ENTERY_ID, ENTERED_BY, ENTERED_DATE, PaymentMode, Remarks
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(3), '7', 'APP')`,
      [
        rec.MemberId || '', payIso, amt.toFixed(2), rec.Branch || '', pd.CenterName || '', rec.LoanID,
        caller.userCode, receiptNo, branchId, pd.Center_ID || '', enteryId, username,
      ]
    );
    await postReceiptVoucher(conn, {
      branchId,
      paymentModeGroup: '7',
      accountHeadCode: '0',
      amount: amt.toFixed(2),
      payDateIso: payIso,
      narration: 'Emi Collection (Mobile App)',
      userCode: caller.userCode,
      paymentDetId: ins.insertId,
      loanId: rec.LoanID,
    });
    return 'Data approved successfully';
  });
}

// ---------- 5. Extra Amount (ExtraAmount.aspx) ----------
async function getExtraAmountInfo(loanId, paymentType = '', asOf = '', username = '', requestedBranchId = '') {
  const [pdRows] = await pool.query(
    "SELECT LoanId, Member_id, Name, Branch, Branch_ID FROM purchase_details WHERE LoanId = ? LIMIT 1",
    [String(loanId)]
  );
  if (!pdRows.length) return null;
  const pd = pdRows[0];
  if (username) {
    const scope = await resolveCallerBranchScope(username, requestedBranchId || '', { defaultToFirst: false });
    if (!scope.isAdmin && !scope.allowedBranchIds.includes(String(pd.Branch_ID))) {
      const err = new Error('Select a loan from your allowed branch.');
      err.status = 403;
      throw err;
    }
    if (requestedBranchId && String(pd.Branch_ID) !== String(requestedBranchId)) {
      return null;
    }
  }
  let requiredAmt = '0.00';
  let summaryText = '';
  const asOfIso = parseFlexibleDate(asOf)?.isoDate || isoToday();

  if (paymentType === 'OverDue Interest') {
    const od = await computeOverdueSummary(pool, loanId, asOfIso);
    requiredAmt = od.remaining;
    summaryText = `Maturity: ${od.maturityDate || 'Unavailable'} Â· Overdue days: ${od.overdueDays} Â· Accrued: ${od.totalOverdue} Â· Paid: ${od.alreadyPaid}`;
  } else if (paymentType === 'Late Fees') {
    const lf = await computeLateFeeSummary(pool, loanId, asOfIso);
    requiredAmt = lf.remainingFee;
    summaryText = `Bounced EMIs: ${lf.totalBounced} | Total Fee: ${lf.totalFee} | Paid: ${lf.alreadyPaid}`;
  } else if (paymentType === 'Extra Paid' || paymentType === 'Extra') {
    requiredAmt = '0.00';
    summaryText = 'Enter extra principal / advance payment amount.';
  }

  const [[osRow]] = await pool.query(
    "SELECT IFNULL(SUM(GREATEST(COALESCE(Total, 0) - COALESCE(paid, 0), 0)), 0) AS totalOutstanding FROM loancarduser WHERE loan_id = ? AND Status = 'Unpaid'",
    [String(loanId)]
  );
  const totalOutstanding = new Decimal(osRow?.totalOutstanding || 0).toFixed(2);

  return { loan: pd, requiredAmt, totalOutstanding, summaryText };
}

async function submitExtraAmount(payload, username, settlementContext = null) {
  const caller = settlementContext?.caller || await getCallerUser(username);
  const amt = new Decimal(payload.extraAmount || 0);
  if (amt.lte(0)) throw new Error('Amount should be greater than zero..!');
  const payIso = parseFlexibleDate(payload.date)?.isoDate || isoToday();

  const individual = payload.individualCollection === true;
  const branchEnforced = !settlementContext;
  const isExtraType = payload.paymentType === 'Extra Paid' || payload.paymentType === 'Extra';
  if (branchEnforced) {
    if (individual && !['OverDue Interest', 'Late Fees', 'Extra Paid', 'Extra'].includes(payload.paymentType)) {
      throw new Error('Select a valid payment type.');
    }
    const scopedBranches = await getScopedBranches(username);
    const targetBranch = payload.branchId || (scopedBranches.length === 1 ? scopedBranches[0].Branch_ID : '');
    if ((individual || targetBranch) && (!targetBranch || !scopedBranches.some((branch) => String(branch.Branch_ID) === String(targetBranch)))) {
      throw new Error('Select a branch you can access.');
    }
    payload = { ...payload, branchId: targetBranch, _scopedBranches: scopedBranches };
    const today = isoToday();
    if (!parseFlexibleDate(payload.date)?.isoDate || payIso > today || (payIso !== today && !payload.backDateEntry)) {
      throw new Error('Select a valid payment date.');
    }
    await assertBackDateAllowed({
      username,
      caller,
      branchId: targetBranch,
      targetIso: payIso,
      todayIso: today,
      backDateEntry: Boolean(payload.backDateEntry),
      rangeErrorMessage: 'The payment date is outside your allowed back-date range.',
    });
  }

  const postCharge = async (conn) => {
    const [pdRows] = await conn.query('SELECT * FROM purchase_details WHERE LoanId = ? LIMIT 1 FOR UPDATE', [String(payload.loanId)]);
    if (!pdRows.length) throw new Error('Loan id does not exist !');
    const pd = pdRows[0];

    if (branchEnforced) {
      const allowedSet = new Set((payload._scopedBranches || []).map((b) => String(b.Branch_ID)));
      if (!allowedSet.has(String(pd.Branch_ID))) {
        throw new Error('Select a branch you can access.');
      }
      if (payload.branchId && String(pd.Branch_ID) !== String(payload.branchId)) {
        throw new Error('Select a loan from the selected branch.');
      }
      if (individual) {
        const [[account]] = await conn.query(
          `SELECT h.account_code FROM accounts_head h JOIN accounts_group g ON g.group_code = h.group_code
           WHERE h.Branch_ID = ? AND h.group_code = ? AND h.account_code = ?
             AND g.group_name IN ('Cash Accounts', 'Bank Accounts') LIMIT 1`,
          [payload.branchId, payload.paymentModeGroup, payload.accountHeadCode]
        );
        if (!account) throw new Error('Select a valid account head for the payment mode.');
      }
    }
    const checkQuote = (remaining) => {
      if (individual && !isExtraType && !new Decimal(remaining).eq(payload.expectedRemaining ?? -1)) {
        throw new Error('The charge balance changed. Reload it before collecting payment.');
      }
    };

    let remainingAfter = '0.00';
    if (payload.paymentType === 'OverDue Interest') {
      const od = await computeOverdueSummary(conn, payload.loanId, payIso);
      checkQuote(od.remaining);
      if (new Decimal(od.remaining).lte(0)) throw new Error('No OverDue Interest amount is remaining for this loan..!');
      if (amt.gt(new Decimal(od.remaining))) throw new Error(`Paid amount cannot be greater than remaining OverDue Interest. Remaining amount is ${od.remaining}`);
      remainingAfter = new Decimal(od.remaining).minus(amt).toFixed(2);
    } else if (payload.paymentType === 'Late Fees') {
      const lf = await computeLateFeeSummary(conn, payload.loanId, payIso);
      checkQuote(lf.remainingFee);
      if (new Decimal(lf.remainingFee).lte(0)) throw new Error('No Late Fees amount is remaining for this loan..!');
      if (amt.gt(new Decimal(lf.remainingFee))) throw new Error(`Paid amount cannot be greater than remaining Late Fees. Remaining amount is ${lf.remainingFee}`);
      remainingAfter = new Decimal(lf.remainingFee).minus(amt).toFixed(2);
    }

    const [lcSample] = await conn.query('SELECT * FROM loancarduser WHERE loan_id = ? ORDER BY sNo ASC LIMIT 1', [payload.loanId]);
    const sample = lcSample[0] || {};
    const receiptNo = await nextReceiptNo(conn);
    const dbPaymentType = isExtraType ? 'Extra Paid' : (payload.paymentType || 'Extra Paid');
    const dbLoancardRemark = isExtraType ? 'Extra Payment' : (payload.paymentType || 'ExtraAmount');
    const dbPaymentDetRemarks = isExtraType
      ? 'EXTRA'
      : payload.paymentType === 'Late Fees'
        ? 'LATE FEE PAYMENT'
        : payload.paymentType === 'OverDue Interest'
          ? 'OVERDUE INTEREST'
          : String(dbLoancardRemark).toUpperCase();

    await conn.query(
      `INSERT INTO loancardsummary (
         sNo, MemID, Prod_Name, Prod_Amo, Princepal, Interest, Total, InsDate, Status, paDate,
         centername, arrear, branchName, paid, MemName, loan_id, Remark, userId, ProductID, Branch_ID, Center_ID,
         ExtraAmount, LateFee, EntryDate, CollectionID, PaymentMode, PaymentRemark, Entered_By
       ) VALUES (?, ?, ?, ?, 0, 0, ?, ?, 'Paid', ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(3), ?, ?, ?, ?)`,
      [
        sample.sNo || 1, pd.Member_id, pd.Prod_Name, sample.Prod_Amo || 0, amt.toFixed(2), sample.InsDate || payIso, payIso,
        pd.CenterName || '', pd.Branch || '', amt.toFixed(2), pd.Name || '', payload.loanId, dbLoancardRemark,
        caller.userCode, pd.ProductID || '', pd.Branch_ID || '', pd.Center_ID || '',
        isExtraType ? amt.toFixed(2) : 0,
        payload.paymentType === 'Late Fees' ? amt.toFixed(2) : 0,
        receiptNo, payload.paymentModeGroup || '7', payload.remark || '', username,
      ]
    );

    const enteryId = await getNextPaymentDetEntryId(conn);
    const [ins] = await conn.query(
      `INSERT INTO payment_det (
         mem_id, payment_date, payment_amt, branch, center, loan_id, username, EntryNo,
         Branch_ID, Center_ID, ENTERY_ID, ENTERED_BY, ENTERED_DATE, PaymentMode, Remarks, PaymentType, PaymentRemarkRemark
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(3), ?, ?, ?, ?)`,
      [
        pd.Member_id, payIso, amt.toFixed(2), pd.Branch || '', pd.CenterName || '', payload.loanId, caller.userCode, receiptNo,
        pd.Branch_ID || '', pd.Center_ID || '', enteryId, username, payload.paymentModeGroup || '7',
        dbPaymentDetRemarks, dbPaymentType, payload.remark || '',
      ]
    );

    await postReceiptVoucher(conn, {
      branchId: pd.Branch_ID,
      paymentModeGroup: payload.paymentModeGroup || '7',
      accountHeadCode: payload.accountHeadCode || '0',
      amount: amt.toFixed(2),
      payDateIso: payIso,
      narration: dbLoancardRemark,
      userCode: caller.userCode,
      paymentDetId: ins.insertId,
      loanId: payload.loanId,
      requireBranchHead: individual,
    });

    const msg = (payload.paymentType === 'OverDue Interest' || payload.paymentType === 'Late Fees')
      ? `Amount paid successfully. Remaining amount: ${remainingAfter}`
      : 'Amount paid successfully..';
    return { receiptNo, remainingAmount: remainingAfter, message: msg };
  };
  return settlementContext ? postCharge(settlementContext.conn) : withTransaction(postCharge);
}

// ---------- 6. Settlement & Branch Settlement ----------
async function listPendingSettlementRequests(username = 'superadmin') {
  const scope = await resolveCallerBranchScope(username, 'All', { defaultToFirst: false });
  const bClause = buildBranchInClause('A.BranchId', scope.isAdmin ? null : scope.allowedBranchIds);
  const [rows] = await pool.query(
    `SELECT A.RequestId, A.LoanId, A.MemberId, A.BranchId, A.CenterId, A.AppNo, A.MemName, A.SettAmount,
            DATE_FORMAT(A.PayDate, '%Y-%m-%d') AS PayDate, A.PaidPrincipal, A.PaidInterest, A.LateFee,
            A.BounceChargePaid, A.OverDueInterestPaid, A.StatusRemark, A.PaymentRemark, A.PaymentMode, A.AccountHead,
            CONCAT(IFNULL(b.username,''), ' (', IFNULL(A.RequestedBy,''), ')') AS RequestedBy,
            DATE_FORMAT(A.RequestedDate, '%d-%b-%Y %H:%i') AS RequestedDate
     FROM settlement_requests A
     LEFT JOIN user_administration b ON CAST(A.RequestedBy AS CHAR) COLLATE utf8mb4_general_ci = CAST(b.user_code AS CHAR) COLLATE utf8mb4_general_ci
     WHERE A.RequestStatus = 'Pending'${bClause.clause}
     ORDER BY A.RequestId DESC`,
    bClause.params
  );
  return rows;
}

async function getSettlementMembers(branchId, username = 'superadmin') {
  const scope = await resolveCallerBranchScope(username, branchId, { defaultToFirst: true });
  const effBranch = !scope.isAdmin
    ? (scope.allowedBranchIds.includes(String(branchId || '')) ? String(branchId) : (scope.allowedBranchIds[0] || '__NONE__'))
    : String(branchId || '');
  const [rows] = await pool.query(
    "SELECT DISTINCT Member_id AS MemID, CONCAT(Member_id, '; ', Name) AS MemLabel FROM purchase_details WHERE IFNULL(Loan_Status,'') <> 'Settled' AND Branch_ID = ? ORDER BY Name",
    [effBranch]
  );
  return rows;
}

async function getSettlementLoans(branchId, memId) {
  const [rows] = await pool.query(
    "SELECT DISTINCT LoanId AS loan_id FROM purchase_details WHERE Member_id = ? AND Branch_ID = ? AND IFNULL(Loan_Status,'') <> 'Settled'",
    [String(memId || ''), String(branchId || '')]
  );
  return rows;
}

async function getSettlementDetail({ branchId, memId, loanId, payDate = '' }) {
  const payIso = parseFlexibleDate(payDate)?.isoDate || isoToday();
  const [pdRows] = await pool.query(
    'SELECT LoanId, Member_id, appNo, Disb_Date, Prod_Name FROM purchase_details WHERE Member_id = ? AND Branch_ID = ? AND LoanId = ? LIMIT 1',
    [String(memId), String(branchId), String(loanId)]
  );
  const pd = pdRows[0] || {};
  const [fcRows] = await pool.query(
    `SELECT IFNULL(p.ForeCloser, 0) AS ForeCloser FROM product_master p
     INNER JOIN memberdetails m ON p.ProductID COLLATE utf8mb4_general_ci = m.ProductId COLLATE utf8mb4_general_ci
     WHERE m.Member_Id = ? LIMIT 1`,
    [String(memId)]
  );
  const forePct = new Decimal(fcRows[0]?.ForeCloser || 0);

  const [sumRows] = await pool.query(
    `SELECT IFNULL(SUM(IFNULL(Princepal, 0) - IFNULL(paid, 0)), 0) AS TotalUnpaid,
            IFNULL(SUM(CASE WHEN Status='Unpaid' THEN IFNULL(Interest, 0) ELSE 0 END), 0) AS UnpaidInt,
            IFNULL(SUM(CASE WHEN Status = 'Unpaid' AND InsDate <= ? THEN IFNULL(Interest, 0) ELSE 0 END), 0) AS InterestDueThroughDate,
            IFNULL((SELECT SUM(IFNULL(Interest, 0)) FROM loancarduser WHERE loan_id = ? AND InsDate = ? AND Status = 'Unpaid'), 0) AS PayDateInt,
            IFNULL(SUM(paid), 0) AS TotalPaidAmt,
            COUNT(CASE WHEN Status='Paid' THEN 1 END) AS InsPaidCount,
            COUNT(CASE WHEN Status='Unpaid' THEN 1 END) AS InsUnpaidCount,
            MAX(Prod_Name) AS ProdName, MAX(Prod_Amo) AS ProdAmo, MAX(MemName) AS MemName,
            IFNULL(SUM(Princepal) + SUM(Interest), 0) AS TotalPayable,
            MAX(paDate) AS LastPaidDate
     FROM loancarduser WHERE MemID = ? AND Branch_ID = ? AND loan_id = ?`,
    [payIso, String(loanId), payIso, String(memId), String(branchId), String(loanId)]
  );
  const s = sumRows[0] || {};
  const [dueRows] = await pool.query(
    'SELECT IFNULL(SUM(Princepal) + SUM(Interest) - SUM(IFNULL(paid, 0)), 0) AS due FROM loancarduser WHERE loan_id = ?',
    [String(loanId)]
  );
  const dueAmt = Decimal.max(0, new Decimal(dueRows[0]?.due || 0));
  const totalBase = new Decimal(s.TotalUnpaid || 0);
  const foreCharge = roundHalfEven(totalBase.times(forePct).div(100), 2);
  const dueWithFore = totalBase.plus(foreCharge);
  const prinDueWoI = Decimal.max(0, totalBase.minus(new Decimal(s.UnpaidInt || 0)));

  const lateFee = await computeLateFeeSummary(pool, loanId, payIso);
  const overdue = await computeOverdueSummary(pool, loanId, payIso);

  const [mandates] = await pool.query("SELECT COUNT(1) AS cnt FROM subcriptionreq WHERE Status = 'live' AND LoanId = ?", [String(loanId)]);

  return {
    appNo: pd.appNo || '',
    memName: s.MemName || '',
    planName: s.ProdName || '',
    planAmount: new Decimal(s.ProdAmo || 0).toFixed(2),
    totalPayable: new Decimal(s.TotalPayable || 0).toFixed(2),
    totalPaidAmt: new Decimal(s.TotalPaidAmt || 0).toFixed(2),
    insPaidCount: Number(s.InsPaidCount || 0),
    insUnpaidCount: Number(s.InsUnpaidCount || 0),
    dueAmt: dueAmt.toFixed(2),
    dueInsAmount: dueWithFore.toFixed(2),
    prinDueWoI: prinDueWoI.toFixed(2),
    interestDueThroughDate: new Decimal(s.InterestDueThroughDate || 0).toFixed(2),
    interestOnPayDate: new Decimal(s.PayDateInt || 0).toFixed(2),
    foreCharge: foreCharge.toFixed(2),
    allInterestAmt: Decimal.max(0, dueAmt.minus(dueWithFore)).toFixed(2),
    lastPaidDate: s.LastPaidDate ? new Date(s.LastPaidDate).toISOString().slice(0, 10) : '',
    hasLiveMandate: Number(mandates[0]?.cnt || 0) > 0,
    lateFee,
    overdue,
  };
}

async function submitBranchSettlementRequest(payload, username) {
  const caller = await getCallerUser(username);
  const payIso = parseFlexibleDate(payload.payDate)?.isoDate;
  if (!payIso) throw new Error('Please Enter Payment Date!');
  if (payIso > isoToday()) throw new Error('Settlement date cannot be in the future.');
  const scope = await resolveCallerBranchScope(username, payload.branchId, { defaultToFirst: false });
  const branchId = String(payload.branchId || '').trim();
  if (!branchId || (!scope.isAdmin && !scope.allowedBranchIds.includes(branchId))) {
    throw new Error('Select a branch you can access.');
  }
  await assertBackDateAllowed({ username, caller, branchId, targetIso: payIso, backDateEntry: payload.backDateEntry === true });


  const [pending] = await pool.query("SELECT COUNT(1) AS cnt FROM settlement_requests WHERE LoanId = ? AND RequestStatus = 'Pending'", [String(payload.loanId)]);
  if (Number(pending[0]?.cnt || 0) > 0) throw new Error('A settlement request for this loan is already pending Admin approval!');

  const [mandates] = await pool.query("SELECT COUNT(1) AS cnt FROM subcriptionreq WHERE Status = 'live' AND LoanId = ?", [String(payload.loanId)]);
  if (Number(mandates[0]?.cnt || 0) > 0) throw new Error('Loan settlement not possible: Active mandates found!');

  const prin = new Decimal(payload.paidPrincipal || 0);
  const intr = new Decimal(payload.paidInterest || 0);
  const bounce = new Decimal(payload.bounceChargePaid || 0);
  const overdue = new Decimal(payload.overdueInterestPaid || 0);
  const settAmount = prin.plus(intr).plus(bounce).plus(overdue);

  await pool.query(
    `INSERT INTO settlement_requests (
       LoanId, MemberId, BranchId, CenterId, AppNo, MemName, PlanAmount, DuePrincipal, DueInterest,
       PaidPrincipal, PaidInterest, LateFee, SettAmount, PayDate, PaymentMode, AccountHead,
       StatusRemark, PaymentRemark, TotalTax, RequestedBy, RequestStatus,
       TotalBounceCharge, BounceChargeAlreadyPaid, BounceChargeDue, BounceChargePaid,
       TotalOverDueInterest, OverDueInterestAlreadyPaid, OverdueInterestDue, OverdueInterestPaid
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      payload.loanId, payload.memberId, payload.branchId, payload.centerId || '0', payload.appNo || '', payload.memName || '',
      new Decimal(payload.planAmount || 0).toFixed(2), new Decimal(payload.duePrincipal || 0).toFixed(2), new Decimal(payload.dueInterest || 0).toFixed(2),
      prin.toFixed(2), intr.toFixed(2), bounce.toFixed(2), settAmount.toFixed(2), payIso,
      payload.paymentModeGroup || '', payload.accountHeadCode || '', payload.statusRemark || 'Forecloser', payload.paymentRemark || '',
      new Decimal(payload.totalTax || 0).toFixed(2), caller.userCode,
      new Decimal(payload.totalBounceCharge || 0).toFixed(2), new Decimal(payload.bounceChargeAlreadyPaid || 0).toFixed(2),
      new Decimal(payload.bounceChargeDue || 0).toFixed(2), bounce.toFixed(2),
      new Decimal(payload.totalOverDueInterest || 0).toFixed(2), new Decimal(payload.overDueInterestAlreadyPaid || 0).toFixed(2),
      new Decimal(payload.overDueInterestDue || 0).toFixed(2), overdue.toFixed(2),
    ]
  );
  return 'Settlement request submitted successfully and sent to Admin for approval!';
}

async function submitFinalSettlement(payload, username) {
  const caller = await getCallerUser(username);
  const payIso = parseFlexibleDate(payload.payDate)?.isoDate;
  if (!payIso) throw new Error('Please Enter Payment Date!');
  if (payIso > isoToday()) throw new Error('Settlement date cannot be in the future.');
  const scope = await resolveCallerBranchScope(username, payload.branchId, { defaultToFirst: false });
  const branchId = String(payload.branchId || '').trim();
  if (!branchId || (!scope.isAdmin && !scope.allowedBranchIds.includes(branchId))) {
    throw new Error('Select a branch you can access.');
  }
  await assertBackDateAllowed({ username, caller, branchId, targetIso: payIso, backDateEntry: payload.backDateEntry === true });


  return withTransaction(async (conn) => {
    const [[pd]] = await conn.query('SELECT * FROM purchase_details WHERE LoanId = ? LIMIT 1 FOR UPDATE', [String(payload.loanId)]);
    if (!pd || String(pd.Branch_ID) !== branchId || String(pd.Member_id) !== String(payload.memberId)) {
      throw new Error('The selected loan does not match the member and branch.');
    }
    if (String(pd.Loan_Status || '').toLowerCase() === 'settled') {
      throw new Error('This loan is already settled.');
    }
    const [mandates] = await conn.query("SELECT COUNT(1) AS cnt FROM subcriptionreq WHERE Status = 'live' AND LoanId = ?", [String(payload.loanId)]);
    if (Number(mandates[0]?.cnt || 0) > 0) throw new Error('Loan settlement is not possible because active mandates exist for this loan!');

    const [lastPaidRows] = await conn.query("SELECT DATE_FORMAT(paDate, '%Y-%m-%d') AS lp FROM loancarduser WHERE loan_id = ? AND paDate IS NOT NULL ORDER BY sNo DESC LIMIT 1", [String(payload.loanId)]);
    if (lastPaidRows[0]?.lp && payIso < lastPaidRows[0].lp) {
      throw new Error(`Payment Date cannot be earlier than last paid date (${lastPaidRows[0].lp})!`);
    }

    const prin = new Decimal(payload.paidPrincipal || 0);
    const intr = new Decimal(payload.paidInterest || 0);
    const bounce = new Decimal(payload.bounceChargePaid || 0);
    const overdue = new Decimal(payload.overdueInterestPaid || 0);
    const settlePrincipalPlusInt = prin.plus(intr);
    const grandTotal = settlePrincipalPlusInt.plus(bounce).plus(overdue);

    const remarkType = payload.statusRemark || 'Forecloser';

    // 1. Optional Late Fees & OverDue Interest components
    if (bounce.gt(0)) {
      await submitExtraAmount({
        loanId: payload.loanId,
        extraAmount: bounce.toFixed(2),
        date: payIso,
        paymentModeGroup: payload.paymentModeGroup,
        accountHeadCode: payload.accountHeadCode,
        remark: `Settlement Late Fee - ${payload.paymentRemark || ''}`,
        paymentType: 'Late Fees',
      }, username, { conn, caller });
    }
    if (overdue.gt(0)) {
      await submitExtraAmount({
        loanId: payload.loanId,
        extraAmount: overdue.toFixed(2),
        date: payIso,
        paymentModeGroup: payload.paymentModeGroup,
        accountHeadCode: payload.accountHeadCode,
        remark: `Settlement OverDue Interest - ${payload.paymentRemark || ''}`,
        paymentType: 'OverDue Interest',
      }, username, { conn, caller });
    }

    let settPaymentDetId = null;
    if (settlePrincipalPlusInt.gt(0)) {
      const enteryId = await getNextPaymentDetEntryId(conn);
      const [ins] = await conn.query(
        `INSERT INTO payment_det (
           mem_id, payment_date, payment_amt, branch, center, loan_id, username, Branch_ID, Center_ID,
           ENTERY_ID, ENTERED_DATE, ENTERED_BY, PaymentMode, Remarks, LateFees, PaymentRemarkRemark
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(3), 'INDIVI', ?, 'SETTLE', 0, ?)`,
        [
          payload.memberId, payIso, settlePrincipalPlusInt.toFixed(2), pd.Branch || '', pd.CenterName || '',
          payload.loanId, caller.userCode, payload.branchId || pd.Branch_ID || '', payload.centerId || pd.Center_ID || '0',
          enteryId, payload.paymentModeGroup || '7', payload.paymentRemark || '',
        ]
      );
      settPaymentDetId = ins.insertId;
    }

    // 2. Mark unpaid LoanCardUser rows settled + insert summary
    await conn.query(
      `UPDATE loancarduser SET Status = 'Paid', paDate = ?, arrear = 0, Remark = ?, userId = ?, PaymentMode = ?
       WHERE loan_id = ? AND Status = 'Unpaid'`,
      [payIso, remarkType, caller.userCode, payload.paymentModeGroup || '7', String(payload.loanId)]
    );

    await conn.query(
      `INSERT INTO client_settled (
         memid, status, loan_id, date, branch, center, userid, appNo, Name, ProdAmo, SettAmount, remarkFin,
         Branch_ID, Center_Id, TotalTax, LATE_FEE, DuePrincipal, PaidPrincipal, DueIntrest, PaidIntrest, PayableAmount, PaymentRemark,
         TotalBounceCharge, BounceChargeAlreadyPaid, BounceChargeDue, BounceChargePaid,
         TotalOverDueInterest, OverDueInterestAlreadyPaid, OverDueInterestDue, OverDueInterestPaid
       ) VALUES (?, 'Settled', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        payload.memberId, payload.loanId, payIso, pd.Branch || '', pd.CenterName || '', caller.userCode,
        payload.appNo || pd.appNo || '', payload.memName || pd.Name || '',
        new Decimal(payload.planAmount || 0).toFixed(2), grandTotal.toFixed(2), remarkType,
        payload.branchId || pd.Branch_ID || '', payload.centerId || pd.Center_ID || '',
        Math.round(Number(payload.totalTax || 0)), bounce.toFixed(2),
        new Decimal(payload.duePrincipal || 0).toFixed(2), prin.toFixed(2),
        new Decimal(payload.dueInterest || 0).toFixed(2), intr.toFixed(2),
        new Decimal(payload.duePrincipal || 0).toFixed(2), payload.paymentRemark || '',
        new Decimal(payload.totalBounceCharge || 0).toFixed(2), new Decimal(payload.bounceChargeAlreadyPaid || 0).toFixed(2),
        new Decimal(payload.bounceChargeDue || 0).toFixed(2), bounce.toFixed(2),
        new Decimal(payload.totalOverDueInterest || 0).toFixed(2), new Decimal(payload.overDueInterestAlreadyPaid || 0).toFixed(2),
        new Decimal(payload.overDueInterestDue || 0).toFixed(2), overdue.toFixed(2),
      ]
    );

    await conn.query("UPDATE purchase_details SET Loan_Status = 'Settled' WHERE LoanId = ?", [String(payload.loanId)]);

    if (payload.requestId && Number(payload.requestId) > 0) {
      await conn.query("UPDATE settlement_requests SET RequestStatus = 'Approved', ApprovedBy = ?, ApprovedDate = NOW(3) WHERE RequestId = ?", [username, Number(payload.requestId)]);
    }

    if (settlePrincipalPlusInt.gt(0)) {
      await postReceiptVoucher(conn, {
        branchId: payload.branchId || pd.Branch_ID,
        paymentModeGroup: payload.paymentModeGroup || '7',
        accountHeadCode: payload.accountHeadCode || '0',
        amount: settlePrincipalPlusInt.toFixed(2),
        payDateIso: payIso,
        narration: 'Emi Collection Settelment',
        userCode: caller.userCode,
        paymentDetId: settPaymentDetId,
        loanId: payload.loanId,
        settlementCol: true,
      });
    }

    return { message: `Loan Settled & Final Closed Successfully! Total Amount Collected: â‚¹${grandTotal.toFixed(2)}` };
  });
}

module.exports = {
  computeOverdueSummary,
  getRecoveryInit,
  getRecoveryDropdowns,
  bindRecoveryGrid,
  submitRecovery,
  fixiCollectionQuote, submitFixiCollection,
  getFixedLoans,
  getFixedLoanInfo,
  async previewFixed(payload,username) {
    if (payload.loanId) {
      const info = await getFixedLoanInfo(payload.loanId,username);
      if (info?.Prod_Name === 'Fixi Loan') {
        const date = parseFlexibleDate(payload.payDateIso)?.isoDate;
        if (!date || date > isoToday()) throw new Error('Invalid payment date.');
        return quoteFixi(info,date,payload.paymentType,payload.principalAmount);
      }
    }
    return calculateFixedLoanAmounts(payload);
  },
  calculateFixedLoanAmounts,
  submitFixedRecovery,
  listPendingCheques,
  updateChequeStatus,
  listMobileCollections,
  decideMobileCollection,
  getExtraAmountInfo,
  submitExtraAmount,
  listPendingSettlementRequests,
  getSettlementMembers,
  getSettlementLoans,
  getSettlementDetail,
  submitBranchSettlementRequest,
  submitFinalSettlement,
};
