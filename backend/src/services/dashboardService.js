'use strict';

const { pool } = require('../config/db');
const { Decimal, safeDecimal, formatMoney, formatCommaMoney } = require('../utils/money');
const { getIstNowParts, parseFlexibleDate } = require('../utils/dates');
const { isAdminCaller, resolveCallerBranchScope, buildBranchInClause } = require('../utils/branchScope');

const ADMIN_GROUPS = new Set(['Administrator', 'Director', 'Auditor']);

/**
 * Mirrors _Default.cs Bindbranchdropdown() lines 533-587
 */
async function getUserBranches(username) {
  const scope = await resolveCallerBranchScope(username, 'All', { defaultToFirst: false });
  const list = scope.branches.map((r) => ({
    branchId: r.Branch_ID,
    branch: String(r.Branch || '').trim(),
    branchCode: r.Branch_ID,
  }));

  if (scope.isAdmin) {
    return [{ branchId: 'All', branch: 'All', branchCode: 'All' }, ...list];
  }
  return list;
}

/**
 * Mirrors _Default.cs BindPendingDisbursment() lines 222-279
 */
async function getPendingDisbursement({ home, username, groupName, userCode }) {
  const isAllAdmin = ADMIN_GROUPS.has(String(groupName || '').trim());
  const filterUserId = isAllAdmin ? '1' : String(userCode || '');

  const [rows] = await pool.query(
    `SELECT
       bb.Branch AS Branch,
       IFNULL(md.SaralCount, 0) AS SaralCount,
       IFNULL(md.CVCount, 0) AS CVCount
     FROM (
       SELECT DISTINCT Branch_ID, Branch
       FROM branch_master
       WHERE UserId = ? ${isAllAdmin ? '' : 'AND IFNULL(UsrSeleted, 1) = 1'} ${home ? 'AND Branch_ID = ?' : ''}
     ) bb
     LEFT JOIN (
       SELECT Branch_ID,
              COUNT(Member_Id) AS SaralCount,
              COUNT(CASE WHEN loantype = 'D' THEN 1 END) AS CVCount
       FROM memberdetails
       WHERE mem_status = 'Approved'
       GROUP BY Branch_ID
     ) md ON md.Branch_ID = bb.Branch_ID COLLATE utf8mb4_unicode_ci
     ORDER BY bb.Branch`,
    [filterUserId, ...(home ? [home] : [])]
  );

  let totalPending = 0;
  let totalSaral = 0;
  let totalCv = 0;

  const mapped = rows.map((r) => {
    const saral = Number(r.SaralCount || 0);
    const cv = Number(r.CVCount || 0);
    // Exact C# CTE behavior: SELECT *,(SaralCount) PendingTotalCount FROM cte
    const pending = saral;
    totalPending += pending;
    totalSaral += saral;
    totalCv += cv;
    return {
      Branch: String(r.Branch || '').trim(),
      PendingTotalCount: pending,
      SaralCount: saral,
      CVCount: cv,
    };
  });

  return {
    rows: mapped,
    totals: {
      PendingTotalCount: totalPending,
      SaralCount: totalSaral,
      CVCount: totalCv,
    },
  };
}

/**
 * Mirrors Defaultnew.cs BindPendingDisbursment() lines 94-120
 */
async function getPendingDisbursementNew({ groupName }) {
  const allowed = new Set(['Administrator', 'Director', 'Auditor', 'SuperAdministrator']);
  if (!allowed.has(String(groupName || '').trim())) {
    return { rows: [], totals: { PendingTotalCount: 0, SaralCount: 0, CVCount: 0 } };
  }

  const [rows] = await pool.query(
    `SELECT
       Branch,
       COUNT(CASE WHEN loantype = 'I' THEN 1 END) AS SaralCount,
       COUNT(CASE WHEN loantype = 'D' THEN 1 END) AS CVCount
     FROM memberdetails
     WHERE mem_status = 'Approved'
     GROUP BY Branch
     ORDER BY Branch`
  );

  let totalPending = 0;
  let totalSaral = 0;
  let totalCv = 0;

  const mapped = rows.map((r) => {
    const saral = Number(r.SaralCount || 0);
    const cv = Number(r.CVCount || 0);
    const pending = saral + cv;
    totalPending += pending;
    totalSaral += saral;
    totalCv += cv;
    return {
      Branch: String(r.Branch || '').trim(),
      PendingTotalCount: pending,
      SaralCount: saral,
      CVCount: cv,
    };
  });

  return {
    rows: mapped,
    totals: {
      PendingTotalCount: totalPending,
      SaralCount: totalSaral,
      CVCount: totalCv,
    },
  };
}

/**
 * Mirrors _Default.cs arreargridbind() lines 418-473
 */
async function getBranchWiseRecoverySummary({ home, groupName, userCode, fromDate, toDate }) {
  const todayIso = getIstNowParts().isoDate;
  const parsedFrom = parseFlexibleDate(fromDate);
  const parsedTo = parseFlexibleDate(toDate);
  const fIso = parsedFrom ? parsedFrom.isoDate : todayIso;
  const tIso = parsedTo ? parsedTo.isoDate : todayIso;

  const isAllAdmin = ADMIN_GROUPS.has(String(groupName || '').trim());
  const filterUserId = isAllAdmin ? '1' : String(userCode || '');

  const [rows] = await pool.query(
    `SELECT bb.Branch, IFNULL(due.Total, 0) AS Total, IFNULL(collected.paid, 0) AS paid
     FROM (
       SELECT DISTINCT Branch_ID, Branch FROM branch_master WHERE UserId = ? ${isAllAdmin ? '' : 'AND IFNULL(UsrSeleted, 1) = 1'} ${home ? 'AND Branch_ID = ?' : ''}
     ) bb
     LEFT JOIN (
       SELECT l.Branch_ID, SUM(l.Total) AS Total
       FROM loancarduser l
       LEFT JOIN (
         SELECT DISTINCT loan_id COLLATE utf8mb4_unicode_ci AS loan_id
         FROM client_settled WHERE loan_id IS NOT NULL
       ) cs ON cs.loan_id = l.loan_id
       WHERE l.InsDate BETWEEN ? AND ? AND cs.loan_id IS NULL
       GROUP BY l.Branch_ID
     ) due ON due.Branch_ID = bb.Branch_ID COLLATE utf8mb4_unicode_ci
     LEFT JOIN (
       SELECT Branch_ID, SUM(paid) AS paid
       FROM loancarduser
       WHERE paDate BETWEEN ? AND ? AND Status != 'Unpaid'
       GROUP BY Branch_ID
     ) collected ON collected.Branch_ID = bb.Branch_ID COLLATE utf8mb4_unicode_ci
     ORDER BY bb.Branch`,
    [filterUserId, ...(home ? [home] : []), fIso, tIso, fIso, tIso]
  );

  let sumTotal = new Decimal(0);
  let sumPaid = new Decimal(0);
  let sumDue = new Decimal(0);

  const mapped = rows.map((r) => {
    const t = safeDecimal(r.Total);
    const p = safeDecimal(r.paid);
    const due = t.minus(p);
    sumTotal = sumTotal.plus(t);
    sumPaid = sumPaid.plus(p);
    sumDue = sumDue.plus(due);
    return {
      Branch: String(r.Branch || '').trim(),
      Total: t.toFixed(2),
      paid: p.toFixed(2),
      DueAmt: due.toFixed(2),
    };
  });

  return {
    fromDate: fIso,
    toDate: tIso,
    rows: mapped,
    totals: {
      Total: sumTotal.toFixed(2),
      paid: sumPaid.toFixed(2),
      DueAmt: sumDue.toFixed(2),
    },
  };
}

/**
 * Aggregates live Dashboard KPI boxes and Cash/Bank summaries from the imported MySQL tables
 * (purchase_details, memberdetails, loancarduser, accounts_head) for Default.aspx & Defaultnew.aspx.
 * Includes spStatus metadata noting that USP_BindDashboardBoxTest / DashboardLedgerShow / USP_GetBranchBankBalance
 * were not present in the MySQL dump and are served via live table aggregation.
 */
async function getReconstructedDashboardBoxes({ username, userCode, branchId = 'All', targetDate }) {
  const parsed = parseFlexibleDate(targetDate);
  const asOfIso = parsed ? parsed.isoDate : getIstNowParts().isoDate;
  const scope = await resolveCallerBranchScope(username, branchId, { defaultToFirst: false });
  const pdBranchClause = buildBranchInClause('pd.Branch_ID', scope.branchFilterIds);
  const bmBranchClause = buildBranchInClause('Branch_ID', scope.branchFilterIds);
  const allAllowedBmClause = buildBranchInClause('Branch_ID', scope.caller.roleId === '2' ? scope.branchFilterIds : scope.isAdmin ? null : scope.allowedBranchIds);

  const loanParams = [asOfIso, ...pdBranchClause.params];
  // Completed schedules are cumulative across all payment dates in the selected branch scope.
  // Settlements may mark unpaid installments Paid without collecting the EMI.
  const [completedEmis] = await pool.query(
    `SELECT pd.LoanId AS loanId, pd.Member_id AS memberId, pd.Name AS memberName,
            pd.Branch AS branch, md.Prod_Amo AS loanAmount, final.instalments,
            final.totalPaid
       FROM (
         SELECT l.loan_id, COUNT(*) AS instalments, SUM(l.paid) AS totalPaid
           FROM loancarduser l
          GROUP BY l.loan_id
         HAVING COUNT(DISTINCT l.sNo) = COUNT(*)
            AND MIN(l.sNo) = 1 AND MAX(l.sNo) = COUNT(*)
            AND SUM(l.Princepal) > 0
            AND COUNT(CASE WHEN l.Status = 'Paid' AND l.PaymentRemark = 'Mandate' AND l.paDate IS NOT NULL
                            AND l.Total > 0 AND l.paid = l.Total
                            AND COALESCE(l.ChequeStatus,'') NOT IN ('Pending','Bounced')
                           THEN 1 END) = COUNT(*)
       ) final
       JOIN purchase_details pd ON pd.LoanId = final.loan_id
       JOIN memberdetails md ON md.appNo COLLATE utf8mb4_unicode_ci = pd.appNo
        AND md.NoOfInst = final.instalments
       -- Match receipt and Setu debit counts per mandate and amount. Posting
       -- dates can differ from execution dates. Never multiply EMI rows by retries.
       JOIN (
         SELECT receipts.loan_id, SUM(receipts.n) AS matched, SUM(receipts.amount * receipts.n) AS paise
         FROM (
           SELECT loan_id, UTRNo, payment_amt * 100 AS amount, COUNT(*) AS n
           FROM payment_det
           WHERE PaymentRemark = 'Mandate' AND UTRNo <> '' AND payment_amt > 0
           GROUP BY loan_id, UTRNo, payment_amt
         ) receipts
         JOIN (
           SELECT LoanId, umn, amount, COUNT(DISTINCT id) AS n
           FROM subsexecution
           WHERE status = 'success' AND PaymentStatus = 'success'
             AND id <> '' AND mandateId <> '' AND umn <> ''
           GROUP BY LoanId, umn, amount
         ) debits ON debits.LoanId = receipts.loan_id AND debits.umn = receipts.UTRNo
                 AND debits.amount = receipts.amount AND debits.n = receipts.n
         GROUP BY receipts.loan_id
       ) verified ON verified.loan_id = final.loan_id AND verified.matched = final.instalments
                 AND verified.paise = final.totalPaid * 100
      WHERE COALESCE(pd.Loan_Status,'') <> 'Cancelled'
        AND NOT EXISTS (SELECT 1 FROM client_settled cs WHERE cs.loan_id = pd.LoanId AND cs.SettAmount > 0)
        ${pdBranchClause.clause}
      ORDER BY pd.Branch, pd.LoanId`,
    pdBranchClause.params
  );

  const [[loanRows], [lcuRows], [branchCountRows], [cashRows], [bankRows], [adminBankRows]] = await Promise.all([
    pool.query(
      `SELECT
         IFNULL(SUM(IFNULL(md.applicationRows, 1)), 0) AS TotalMember,
         IFNULL(SUM(md.disbursedAmount), 0) AS TotalDisbursAmt,
         IFNULL(SUM(md.loanAmount), 0) AS TotalLoanAmt
       FROM purchase_details pd
       LEFT JOIN (
         SELECT appNo COLLATE utf8mb4_unicode_ci AS application,
                COUNT(*) AS applicationRows,
                SUM(IFNULL(DisbursmentAmt, 0)) AS disbursedAmount,
                SUM(IFNULL(Prod_Amo, 0)) AS loanAmount
         FROM memberdetails
         GROUP BY appNo COLLATE utf8mb4_unicode_ci
       ) md ON md.application = pd.appNo
       WHERE pd.Disb_Date <= ?${pdBranchClause.clause}`,
      loanParams
    ),

    pool.query(
      `SELECT
         IFNULL(SUM(IFNULL(lcu.Princepal, 0)), 0) AS Alloverprincipal,
         IFNULL(SUM(IFNULL(lcu.Interest, 0)), 0) AS Alloverintrest,
         IFNULL(SUM(CASE WHEN lcu.Status != 'Unpaid' THEN IFNULL(lcu.Princepal, 0) ELSE 0 END), 0) AS Totalprincipalearned,
         IFNULL(SUM(CASE WHEN lcu.Status != 'Unpaid' THEN IFNULL(lcu.Interest, 0) ELSE 0 END), 0) AS Totalintrest,
         IFNULL(SUM(CASE WHEN lcu.Status = 'Unpaid' THEN IFNULL(lcu.Princepal, 0) ELSE 0 END), 0) AS TotalDuePrincipal,
         IFNULL(SUM(CASE WHEN lcu.Status = 'Unpaid' THEN IFNULL(lcu.Interest, 0) ELSE 0 END), 0) AS TotalDueIntrest
       FROM loancarduser lcu
       INNER JOIN purchase_details pd ON pd.LoanId = lcu.loan_id
       WHERE pd.Disb_Date <= ?${pdBranchClause.clause}`,
      loanParams
    ),

    pool.query(
      `SELECT COUNT(DISTINCT Branch_ID) AS TotalBranch FROM branch_master WHERE 1=1${allAllowedBmClause.clause}`,
      allAllowedBmClause.params
    ),

    // Branch Cash in Hand accounts (group_code = 7 in accounts_head)
    pool.query(
      `SELECT bm.Branch AS branchName,
              IFNULL(SUM(CASE WHEN ah.opening_type = 'Credit' THEN -IFNULL(ah.opening_amt, 0) ELSE IFNULL(ah.opening_amt, 0) END), 0) AS Balance
       FROM (SELECT DISTINCT Branch_ID, UPPER(Branch) AS Branch FROM branch_master WHERE 1=1${allAllowedBmClause.clause}) bm
       LEFT JOIN accounts_head ah ON ah.Branch_ID = bm.Branch_ID AND ah.group_code = 7
       GROUP BY bm.Branch_ID, bm.Branch
       ORDER BY bm.Branch`,
      allAllowedBmClause.params
    ),

    // Branch Bank Balance accounts (group_code IN (2, 12) in accounts_head)
    pool.query(
      `SELECT bm.Branch AS branchName,
              IFNULL(SUM(CASE WHEN ah.opening_type = 'Credit' THEN -IFNULL(ah.opening_amt, 0) ELSE IFNULL(ah.opening_amt, 0) END), 0) AS Balance
       FROM (SELECT DISTINCT Branch_ID, UPPER(Branch) AS Branch FROM branch_master WHERE 1=1${bmBranchClause.clause}) bm
       LEFT JOIN accounts_head ah ON ah.Branch_ID = bm.Branch_ID AND ah.group_code IN (2, 12)
       GROUP BY bm.Branch_ID, bm.Branch
       ORDER BY bm.Branch`,
      bmBranchClause.params
    ),

    // Named admin bank accounts (Yes Bank=140, Union Bank=171, ESAF Bank=227) scoped to allowed branches
    pool.query(
      `SELECT ah.account_code,
              MIN(TRIM(SUBSTRING_INDEX(ah.account_name, ' (', 1))) AS bankName,
              IFNULL(SUM(CASE WHEN ah.opening_type = 'Credit' THEN -IFNULL(ah.opening_amt, 0) ELSE IFNULL(ah.opening_amt, 0) END), 0) AS Balance
       FROM accounts_head ah
       INNER JOIN (SELECT DISTINCT Branch_ID FROM branch_master WHERE 1=1${bmBranchClause.clause}) bm
         ON bm.Branch_ID = ah.Branch_ID
       WHERE ah.account_code IN (140, 171, 227)
       GROUP BY ah.account_code`,
      bmBranchClause.params
    ),
  ]);

  const bankByCode = new Map();
  const bankNames = new Map();
  for (const r of adminBankRows) {
    bankByCode.set(Number(r.account_code), safeDecimal(r.Balance));
    bankNames.set(Number(r.account_code), r.bankName);
  }

  let cashTotal = new Decimal(0);
  const cashSummary = cashRows.map((r) => {
    const b = safeDecimal(r.Balance);
    cashTotal = cashTotal.plus(b);
    return {
      branchName: String(r.branchName || '').trim(),
      Balance: formatCommaMoney(b, 2),
      rawBalance: b.toFixed(2),
    };
  });

  let bankTotal = new Decimal(0);
  const bankSummary = bankRows.map((r) => {
    const b = safeDecimal(r.Balance);
    bankTotal = bankTotal.plus(b);
    return {
      branchName: String(r.branchName || '').trim(),
      Balance: formatCommaMoney(b, 2),
      rawBalance: b.toFixed(2),
    };
  });

  const loanStat = loanRows[0] || {};
  const lcuStat = lcuRows[0] || {};

  const numDisbursed = safeDecimal(loanStat.TotalDisbursAmt);
  const numLoanAmt = safeDecimal(loanStat.TotalLoanAmt);
  const numAllPrinc = safeDecimal(lcuStat.Alloverprincipal);
  const numAllInt = safeDecimal(lcuStat.Alloverintrest);
  const numIntPaid = safeDecimal(lcuStat.Totalintrest);
  const numPrincPaid = safeDecimal(lcuStat.Totalprincipalearned);
  const numIntDue = safeDecimal(lcuStat.TotalDueIntrest);
  const numPrincDue = safeDecimal(lcuStat.TotalDuePrincipal);

  const yesBank = bankByCode.get(140) || new Decimal(0);
  const unionBank = bankByCode.get(171) || new Decimal(0);
  const esafBank = bankByCode.get(227) || new Decimal(0);

  return {
    completedEmis,
    spStatus: {
      reconstructed: true,
      missingSps: [
        'USP_BindDashboardBoxTest',
        'DashboardLedgerShow',
        'USP_GetBranchBankBalance',
        'USP_BindDashboardBoxNew',
      ],
      note: 'KPI boxes computed live from purchase_details, memberdetails, loancarduser, and accounts_head.',
    },
    cards: {
      totalDisLoanAmt: formatMoney(numDisbursed, 0),
      totalDisbursAmt: formatMoney(numLoanAmt, 0),
      totalPrincipleAmt: formatMoney(numAllPrinc, 0),
      totalInterest: formatMoney(numAllInt, 0),
      totalLoan: formatMoney(numAllPrinc.plus(numAllInt), 0),
      totalInterestPaid: formatMoney(numIntPaid, 0),
      totalPrincipalPaid: formatMoney(numPrincPaid, 0),
      totalPaid: formatMoney(numIntPaid.plus(numPrincPaid), 0),
      totalInterestDue: formatMoney(numIntDue, 0),
      totalPrincipalDue: formatMoney(numPrincDue, 0),
      totalDue: formatMoney(numIntDue.plus(numPrincDue), 0),
      totalMember: String(loanStat.TotalMember || 0),
      yesBankName: bankNames.get(140) || 'Yes Bank',
      unionBankName: bankNames.get(171) || 'Union Bank',
      esafBankName: bankNames.get(227) || 'ESAF Bank',
      yesBankBalance: formatMoney(yesBank, 0),
      unionBankBalance: formatMoney(unionBank, 0),
      esafBankBalance: formatMoney(esafBank, 0),
      branchBankBalance: formatMoney(bankTotal, 0),
      totalBranch: String(branchCountRows[0]?.TotalBranch || 0),
      totalRecovery: formatMoney(numIntPaid.plus(numPrincPaid), 0),
      totalOutstanding: formatMoney(numPrincDue, 0),
      cashBalance: formatMoney(cashTotal, 0),
      showAdminBanks: scope.isAdmin && (username === 'superadmin' || scope.caller?.roleId === '1'),
    },
    cashSummary: {
      rows: cashSummary,
      total: formatCommaMoney(cashTotal, 2),
    },
    bankSummary: {
      rows: bankSummary,
      total: formatCommaMoney(bankTotal, 2),
    },
  };
}

module.exports = {
  getUserBranches,
  getPendingDisbursement,
  getPendingDisbursementNew,
  getBranchWiseRecoverySummary,
  getReconstructedDashboardBoxes,
};
