'use strict';

const Decimal = require('decimal.js');
const { pool, withTransaction } = require('../config/db');
const { parseFlexibleDate } = require('../utils/dates');
const { nextVoucherNo } = require('../utils/series');
const { getCallerUser } = require('./membersService');
const { resolveCallerBranchScope, buildBranchInClause } = require('../utils/branchScope');

// ---------- 1. Delete Disbursement (DeleteDisbursement.aspx) ----------
async function listDeletableDisbursements(branchId, centerId = '', username = 'superadmin') {
  const scope = await resolveCallerBranchScope(username, branchId, { defaultToFirst: true });
  const effBranch = !scope.isAdmin
    ? (scope.allowedBranchIds.includes(String(branchId || '')) ? String(branchId) : (scope.allowedBranchIds[0] || ''))
    : String(branchId || '');
  if (!effBranch) return [];
  let sql = `SELECT LoanId, Member_id, appNo, Name, Branch, CenterName, Prod_Name,
                    DATE_FORMAT(Disb_Date, '%d-%b-%Y') AS DisbDateFmt, VoucherNos, PaymentMode
             FROM purchase_details
             WHERE Loan_Status = 'Sanctioned' AND Branch_ID = ?
               AND LoanId NOT IN (SELECT DISTINCT loan_id FROM payment_det WHERE IFNULL(loan_id,'') <> '')`;
  const params = [effBranch];
  if (centerId) { sql += ' AND Center_ID = ?'; params.push(String(centerId)); }
  sql += ' ORDER BY entryid DESC LIMIT 200';
  const [rows] = await pool.query(sql, params);
  return rows;
}

async function deleteDisbursements(items = []) {
  if (!items.length) throw new Error('Select at least one loan to delete.');
  return withTransaction(async (conn) => {
    for (const it of items) {
      const [rows] = await conn.query(
        'SELECT PaymentMode, Branch_ID, VoucherNos, VoucherNoLoan FROM purchase_details WHERE LoanId = ? AND Member_id = ? LIMIT 1',
        [String(it.loanId), String(it.memberId)]
      );
      if (!rows.length) continue;
      const r = rows[0];
      if (r.VoucherNoLoan) {
        await conn.query('DELETE FROM cash_receipt_voucher WHERE voucherno = ?', [String(r.VoucherNoLoan)]);
        await conn.query('DELETE FROM vouchernos WHERE VoucherNo = ?', [String(r.VoucherNoLoan)]);
      }
      if (r.VoucherNos) {
        await conn.query('DELETE FROM cash_payment_voucher WHERE voucherno = ?', [String(r.VoucherNos)]);
        await conn.query('DELETE FROM bank_payment_voucher WHERE voucherno = ?', [String(r.VoucherNos)]);
        await conn.query('DELETE FROM branchbank_payment_voucher WHERE voucherno = ?', [String(r.VoucherNos)]);
        await conn.query('DELETE FROM vouchernos WHERE VoucherNo = ?', [String(r.VoucherNos)]);
      }
      await conn.query('DELETE FROM loancarduser WHERE loan_id = ? AND MemID = ?', [String(it.loanId), String(it.memberId)]);
      await conn.query('DELETE FROM tbl_enachmandate_loan WHERE loan_id = ?', [String(it.loanId)]);
      await conn.query('DELETE FROM purchase_details WHERE LoanId = ? AND Member_id = ?', [String(it.loanId), String(it.memberId)]);
      await conn.query("UPDATE memberdetails SET mem_status = 'Approved' WHERE Member_Id = ? AND appNo = ?", [String(it.memberId), String(it.appNo)]);
    }
    return 'Disbursement Deleted Successfully !';
  });
}

// ---------- 2. Recovery Reverse / Recovery Delete (RecoveryReverse.aspx / RECOVERY DELETE) ----------
const NON_EMI_SUMMARY_REMARKS = new Set(['late fees', 'overdue interest', 'extra payment', 'extraamount']);

function formatVoucherDisplayId(row) {
  const v = String(row.VoucherNos || row.VoucherNoSettelment || '').trim();
  if (v && v !== '0') return `RC-${v}`;
  const e = Number(row.EntryNo || 0);
  if (e > 0) return `RC-${e}`;
  return `ID-${row.Id}`;
}

async function getReversePaymentDates(branchId, loanId, username = '', { fromDate = '', toDate = '' } = {}) {
  const cleanBranch = String(branchId || '').trim();
  const cleanLoan = String(loanId || '').trim();
  const scope = username
    ? await resolveCallerBranchScope(username, cleanBranch || 'All', { defaultToFirst: false })
    : null;

  if (scope && !scope.isAdmin && cleanBranch && cleanBranch !== 'All' && !scope.allowedBranchIds.includes(cleanBranch)) {
    return [];
  }

  const branchScopeClause = scope && !scope.isAdmin
    ? (() => {
        const pdIn = buildBranchInClause('pd.Branch_ID COLLATE utf8mb4_general_ci', scope.allowedBranchIds);
        const pIn = buildBranchInClause('p.Branch_ID', scope.allowedBranchIds);
        return {
          clause: ` AND (${pdIn.clause.replace(/^ AND /, '')} OR ${pIn.clause.replace(/^ AND /, '')})`,
          params: [...pdIn.params, ...pIn.params],
        };
      })()
    : { clause: '', params: [] };

  const conds = ['1=1'];
  const params = [];

  if (cleanLoan && cleanLoan.toUpperCase() !== 'ALL') {
    conds.push('p.loan_id = ?');
    params.push(cleanLoan);
    if (cleanBranch && cleanBranch !== 'All') {
      conds.push('(p.Branch_ID = ? OR pd.Branch_ID COLLATE utf8mb4_general_ci = ?)');
      params.push(cleanBranch, cleanBranch);
    }
  } else {
    const fIso = parseFlexibleDate(fromDate)?.isoDate;
    const tIso = parseFlexibleDate(toDate)?.isoDate;
    if (fIso) {
      conds.push('p.payment_date >= ?');
      params.push(fIso);
    } else {
      const [[maxRow]] = await pool.query('SELECT MAX(payment_date) AS maxDt FROM payment_det');
      if (maxRow?.maxDt) {
        conds.push('p.payment_date >= DATE_SUB(?, INTERVAL 14 DAY)');
        params.push(maxRow.maxDt);
      }
    }
    if (tIso) { conds.push('p.payment_date <= ?'); params.push(tIso); }
    if (cleanBranch && cleanBranch !== 'All') {
      conds.push("(pd.Branch_ID COLLATE utf8mb4_general_ci = ? OR (IFNULL(pd.Branch_ID, '') = '' AND p.Branch_ID = ?))");
      params.push(cleanBranch, cleanBranch);
    }
  }

  const limitSql = cleanLoan && cleanLoan.toUpperCase() !== 'ALL' ? '' : ' LIMIT 500';
  const sql = `SELECT p.Id, p.mem_id, p.loan_id, p.Branch_ID,
                      DATE_FORMAT(p.payment_date, '%Y-%m-%d') AS InsDate,
                      UPPER(DATE_FORMAT(p.payment_date, '%d-%b-%Y')) AS InsDate1,
                      IFNULL(p.payment_amt, 0) AS payment_amt,
                      IFNULL(p.LateFees, IFNULL(p.LateFee, 0)) AS LateFee,
                      IFNULL(p.VoucherNos, '') AS VoucherNos,
                      IFNULL(p.VoucherNoSettelment, '') AS VoucherNoSettelment,
                      IFNULL(p.EntryNo, 0) AS EntryNo,
                      IFNULL(p.PaymentMode, '') AS PaymentMode,
                      IFNULL(p.Remarks, '') AS Remarks,
                      IFNULL(p.PaymentType, '') AS PaymentType,
                      UPPER(TRIM(COALESCE(NULLIF(TRIM(pd.Name), ''), ''))) AS CustomerName,
                      COALESCE(NULLIF(TRIM(p.mem_id COLLATE utf8mb4_general_ci), ''), pd.Member_id COLLATE utf8mb4_general_ci, '') AS CustomerId
               FROM payment_det p
               LEFT JOIN purchase_details pd ON pd.LoanId COLLATE utf8mb4_general_ci = p.loan_id COLLATE utf8mb4_general_ci
               WHERE ${conds.join(' AND ')}${branchScopeClause.clause}
               ORDER BY p.payment_date DESC, p.Id DESC${limitSql}`;

  const [rows] = await pool.query(sql, [...params, ...branchScopeClause.params]);
  return rows.map((r) => ({
    id: Number(r.Id),
    customerId: String(r.CustomerId || ''),
    loanId: String(r.loan_id || ''),
    customerName: String(r.CustomerName || ''),
    InsDate: r.InsDate,
    InsDate1: r.InsDate1,
    paymentDate: r.InsDate,
    paymentDateDisplay: r.InsDate1,
    totalPaid: new Decimal(r.payment_amt || 0).toFixed(2),
    lateFee: new Decimal(r.LateFee || 0).toFixed(2),
    voucherNo: String(r.VoucherNos || r.VoucherNoSettelment || ''),
    voucherId: formatVoucherDisplayId(r),
    entryNo: Number(r.EntryNo || 0),
    paymentMode: String(r.PaymentMode || ''),
    remarks: String(r.Remarks || ''),
    paymentType: String(r.PaymentType || ''),
  }));
}

async function reverseRecovery({ branchId, loanId, payDate, paymentDetId = null }, username) {
  const cleanLoan = String(loanId || '').trim();
  const targetId = paymentDetId ? Number(paymentDetId) : 0;
  const d = parseFlexibleDate(payDate)?.isoDate || String(payDate || '').trim();
  if (!cleanLoan || (!targetId && !d)) {
    throw new Error('Loan ID and Payment Date (or receipt row) are required.');
  }

  const scope = username
    ? await resolveCallerBranchScope(username, branchId || 'All', { defaultToFirst: false })
    : null;

  return withTransaction(async (conn) => {
    const [pdInfoRows] = await conn.query(
      'SELECT Branch_ID FROM purchase_details WHERE LoanId = ? LIMIT 1',
      [cleanLoan]
    );
    const loanBranchId = String(pdInfoRows[0]?.Branch_ID || branchId || '').trim();
    if (scope && !scope.isAdmin && loanBranchId && !scope.allowedBranchIds.includes(loanBranchId)) {
      const err = new Error('Access denied: you do not have permission for this branch.');
      err.status = 403;
      throw err;
    }

    const [pRows] = targetId
      ? await conn.query(
          `SELECT Id, Branch_ID, IFNULL(PaymentMode, '7') AS pay, VoucherNos, VoucherNoSettelment, VoucherNosReducing,
                  payment_amt, DATE_FORMAT(payment_date, '%Y-%m-%d') AS payDateIso, EntryNo, ENTERY_ID, Remarks
           FROM payment_det
           WHERE Id = ? AND loan_id = ? FOR UPDATE`,
          [targetId, cleanLoan]
        )
      : await conn.query(
          `SELECT Id, Branch_ID, IFNULL(PaymentMode, '7') AS pay, VoucherNos, VoucherNoSettelment, VoucherNosReducing,
                  payment_amt, DATE_FORMAT(payment_date, '%Y-%m-%d') AS payDateIso, EntryNo, ENTERY_ID, Remarks
           FROM payment_det
           WHERE loan_id = ? AND payment_date = ? FOR UPDATE`,
          [cleanLoan, d]
        );
    if (!pRows.length) throw new Error('No recovery record found for selected entry.');

    const affectedDates = [...new Set(pRows.map((p) => p.payDateIso).filter(Boolean))];
    const affectedEmiSnos = new Set();

    for (const p of pRows) {
      const [sameDtRows] = await conn.query(
        'SELECT Id FROM payment_det WHERE loan_id = ? AND payment_date = ?',
        [cleanLoan, p.payDateIso]
      );
      const collIds = [...new Set([p.EntryNo, p.ENTERY_ID].map(Number).filter((n) => Number.isInteger(n) && n > 0))];
      let matchedLcs = [];

      if (targetId && collIds.length) {
        const [byColl] = await conn.query(
          `SELECT SSNo, sNo, IFNULL(Remark, '') AS Remark FROM loancardsummary
           WHERE loan_id = ? AND CollectionID IN (${collIds.map(() => '?').join(',')})`,
          [cleanLoan, ...collIds]
        );
        matchedLcs = byColl;
      }

      if (!matchedLcs.length) {
        if (!targetId || sameDtRows.length <= 1) {
          const [byDate] = await conn.query(
            "SELECT SSNo, sNo, IFNULL(Remark, '') AS Remark FROM loancardsummary WHERE loan_id = ? AND paDate = ?",
            [cleanLoan, p.payDateIso]
          );
          matchedLcs = byDate;
        } else {
          const rmkUp = String(p.Remarks || '').toUpperCase();
          const targetSummaryRemarks = rmkUp === 'EXTRA'
            ? ['Extra Payment', 'ExtraAmount']
            : rmkUp === 'LATE FEE PAYMENT'
              ? ['Late Fees']
              : rmkUp === 'OVERDUE INTEREST'
                ? ['OverDue Interest']
                : null;
          if (targetSummaryRemarks) {
            const [byRmk] = await conn.query(
              `SELECT SSNo, sNo, IFNULL(Remark, '') AS Remark FROM loancardsummary
               WHERE loan_id = ? AND paDate = ? AND Remark IN (${targetSummaryRemarks.map(() => '?').join(',')})`,
              [cleanLoan, p.payDateIso, ...targetSummaryRemarks]
            );
            matchedLcs = byRmk;
          } else {
            const [byEmi] = await conn.query(
              `SELECT SSNo, sNo, IFNULL(Remark, '') AS Remark FROM loancardsummary
               WHERE loan_id = ? AND paDate = ? AND IFNULL(Remark, '') NOT IN ('Late Fees', 'OverDue Interest', 'Extra Payment', 'ExtraAmount')`,
              [cleanLoan, p.payDateIso]
            );
            matchedLcs = byEmi;
          }
        }
      }

      if (matchedLcs.length) {
        const ssNos = matchedLcs.map((x) => x.SSNo).filter(Boolean);
        matchedLcs.forEach((x) => {
          if (!NON_EMI_SUMMARY_REMARKS.has(String(x.Remark || '').trim().toLowerCase())) {
            affectedEmiSnos.add(Number(x.sNo));
          }
        });
        if (ssNos.length) {
          await conn.query(
            `DELETE FROM loancardsummary WHERE SSNo IN (${ssNos.map(() => '?').join(',')})`,
            ssNos
          );
        }
      }
    }

    const deletedIds = pRows.map((p) => Number(p.Id));
    await conn.query(
      `DELETE FROM payment_det WHERE Id IN (${deletedIds.map(() => '?').join(',')})`,
      deletedIds
    );

    for (const sNo of affectedEmiSnos) {
      const [agg] = await conn.query(
        `SELECT IFNULL(SUM(paid), 0) AS totPaid,
                IFNULL(SUM(LateFee), 0) AS totLateFee,
                MAX(paDate) AS lastDt
         FROM loancardsummary
         WHERE loan_id = ? AND sNo = ?
           AND IFNULL(Remark, '') NOT IN ('Late Fees', 'OverDue Interest', 'Extra Payment', 'ExtraAmount')`,
        [cleanLoan, sNo]
      );
      const totPaid = new Decimal(agg[0]?.totPaid || 0);
      const totLateFee = new Decimal(agg[0]?.totLateFee || 0);
      if (totPaid.lte(0) && totLateFee.lte(0)) {
        await conn.query(
          `UPDATE loancarduser
           SET Status = 'Unpaid',
               paid = NULL,
               arrear = NULL,
               paDate = NULL,
               LateFee = 0.00,
               CollectionID = NULL,
               PaymentMode = NULL,
               UTRNo = NULL,
               PaymentRemark = NULL,
               Entered_By = ?,
               EntryDate = NULL
           WHERE loan_id = ? AND sNo = ?`,
          [username || '', cleanLoan, sNo]
        );
      } else {
        await conn.query(
          `UPDATE loancarduser
           SET Status = IF(Total <= ?, 'Paid', 'Unpaid'),
               paid = ?,
               arrear = GREATEST(0, Total - ?),
               paDate = ?,
               LateFee = ?,
               Entered_By = ?
           WHERE loan_id = ? AND sNo = ?`,
          [
            totPaid.toFixed(2),
            totPaid.toFixed(2),
            totPaid.toFixed(2),
            agg[0]?.lastDt || null,
            totLateFee.toFixed(2),
            username || '',
            cleanLoan,
            sNo,
          ]
        );
      }
    }

    for (const p of pRows) {
      const voucherCandidates = [
        ...new Set(
          [p.VoucherNos, p.VoucherNosReducing, p.VoucherNoSettelment]
            .map((v) => String(v || '').trim())
            .filter(Boolean)
        ),
      ];
      for (const vNo of voucherCandidates) {
        await conn.query('DELETE FROM cash_receipt_voucher WHERE voucherno = ?', [vNo]);
        await conn.query('DELETE FROM cash_receipt_voucher_reducing WHERE voucherno = ?', [vNo]);
        await conn.query('DELETE FROM bank_receipt_voucher WHERE voucherno = ?', [vNo]);
        await conn.query('DELETE FROM bank_receipt_voucher_reducing WHERE voucherno = ?', [vNo]);
        await conn.query('DELETE FROM branchbank_receipt_voucher WHERE voucherno = ?', [vNo]);
        await conn.query('DELETE FROM vouchernos WHERE VoucherNo = ?', [vNo]);
      }

      if (String(p.pay) !== '7') {
        const refBranch = String(p.Branch_ID || loanBranchId || branchId || '').trim();
        const [bbRows] = await conn.query(
          `SELECT voucherno FROM branchbank_receipt_voucher
           WHERE BranchID = ? AND (LoanId = ? OR date1 = ?) AND amount = ?
           LIMIT 5`,
          [refBranch, cleanLoan, p.payDateIso, new Decimal(p.payment_amt || 0).toFixed(2)]
        );
        for (const bb of bbRows) {
          if (!bb.voucherno) continue;
          await conn.query('DELETE FROM branchbank_receipt_voucher WHERE voucherno = ?', [String(bb.voucherno)]);
          await conn.query('DELETE FROM vouchernos WHERE VoucherNo = ?', [String(bb.voucherno)]);
        }
      }
    }

    return affectedDates.length ? 'Sucessfully Reversed..' : 'Sucessfully Reversed..';
  });
}

// ---------- 3. Delete Loan Settlement (DelLoanSettlement.aspx) ----------
async function listSettledLoans(search = '') {
  let sql = `SELECT memid, loan_id, DATE_FORMAT(date, '%d-%b-%Y') AS dateFmt, branch, center, appNo, Name, ProdAmo, SettAmount, remarkFin
             FROM client_settled WHERE status = 'Settled'`;
  const params = [];
  if (search) {
    sql += ' AND (loan_id LIKE ? OR memid LIKE ? OR appNo LIKE ? OR Name LIKE ?)';
    params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
  }
  sql += ' ORDER BY date DESC LIMIT 300';
  const [rows] = await pool.query(sql, params);
  return rows;
}

async function deleteSettlement(loanId) {
  return withTransaction(async (conn) => {
    const [csRows] = await conn.query('SELECT Branch_ID, date, SettAmount FROM client_settled WHERE loan_id = ? LIMIT 1', [String(loanId)]);
    const settDate = csRows[0]?.date || null;

    const [pRows] = await conn.query(
      "SELECT VoucherNoSettelment FROM payment_det WHERE loan_id = ? AND (Remarks = 'SETTLE' OR payment_date = ?) ORDER BY Id DESC LIMIT 1",
      [String(loanId), settDate]
    );
    const vNo = pRows[0]?.VoucherNoSettelment || '';

    const [lastEm] = await conn.query(
      "SELECT sNo, IFNULL(arrear, 0) AS arrear FROM loancardsummary WHERE Remark NOT IN ('Forecloser', 'PrePayment', 'Death') AND loan_id = ? ORDER BY SSNo DESC LIMIT 1",
      [String(loanId)]
    );

    await conn.query(
      `DELETE FROM payment_det WHERE loan_id = ? AND (
         EntryNo IS NULL OR Remarks IN ('SETTLE', 'SETTLE BOUNCE', 'SETTLE OVERDUE')
         OR PaymentType IN ('Late Fees', 'OverDue Interest', 'Bounce Charge')
         OR Remarks LIKE '%Settlement%' OR PaymentRemarkRemark LIKE '%Settlement%' OR payment_date = ?
       )`,
      [String(loanId), settDate]
    );

    await conn.query(
      `UPDATE loancarduser SET Status='Unpaid', paDate=NULL, arrear=NULL, paid=NULL, Remark=NULL, userId=NULL, ChequeStatus=NULL, Bouncingcharge=0, TempPaid=0, TempLateFee=0
       WHERE loan_id = ? AND (paDate = ? OR Status = 'Setteled' OR Remark IN ('Forecloser','PrePayment','Death','Setteled','Repayment Late-Settelment'))`,
      [String(loanId), settDate]
    );

    await conn.query('DELETE FROM client_settled WHERE loan_id = ?', [String(loanId)]);
    await conn.query(
      "DELETE FROM loancardsummary WHERE loan_id = ? AND Remark IN ('Forecloser','PrePayment','Death','Setteled','Repayment Late-Settelment','Bounce Charge','OverDue Interest','Late Fees')",
      [String(loanId)]
    );
    await conn.query("UPDATE settlement_requests SET RequestStatus = 'Pending', ApprovedBy = NULL, ApprovedDate = NULL WHERE LoanId = ? AND RequestStatus = 'Approved'", [String(loanId)]);

    if (lastEm.length && Number(lastEm[0].arrear) !== 0) {
      const sNo = Number(lastEm[0].sNo);
      const [agg] = await conn.query('SELECT IFNULL(SUM(paid), 0) AS p, MAX(paDate) AS d FROM loancardsummary WHERE loan_id = ? AND sNo = ?', [String(loanId), sNo]);
      await conn.query(
        "UPDATE loancarduser SET Status='Unpaid', paDate=?, arrear=(Total - ?), paid=? WHERE loan_id=? AND sNo=?",
        [agg[0]?.d || null, agg[0]?.p || 0, agg[0]?.p || 0, String(loanId), sNo]
      );
    }

    if (vNo) {
      await conn.query('DELETE FROM cash_receipt_voucher WHERE voucherno = ?', [String(vNo)]);
      await conn.query('DELETE FROM bank_receipt_voucher WHERE voucherno = ?', [String(vNo)]);
      await conn.query('DELETE FROM branchbank_receipt_voucher WHERE voucherno = ?', [String(vNo)]);
      await conn.query('DELETE FROM vouchernos WHERE VoucherNo = ?', [String(vNo)]);
    }

    await conn.query("UPDATE purchase_details SET Loan_Status = 'Sanctioned' WHERE LoanId = ?", [String(loanId)]);
    return 'Settlement Deleted Successfully !';
  });
}

// ---------- 4. NPA Transfer (NPA_Transfer.aspx) ----------
async function listNpaEligibleLoans(branchId, username = 'superadmin') {
  const scope = await resolveCallerBranchScope(username, branchId, { defaultToFirst: true });
  const effBranch = !scope.isAdmin
    ? (scope.allowedBranchIds.includes(String(branchId || '')) ? String(branchId) : (scope.allowedBranchIds[0] || '__NONE__'))
    : String(branchId || '');
  const [rows] = await pool.query(
    `SELECT DISTINCT LoanId, CONCAT(LoanId, ' / ', Member_id, ' / ', Name) AS LoanName
     FROM purchase_details
     WHERE Branch_ID = ? AND IFNULL(NPAStatus, 'No') <> 'Yes' AND IFNULL(Loan_Status,'') <> 'Settled'
     ORDER BY LoanId DESC`,
    [effBranch]
  );
  return rows;
}

async function transferToNpa({ loanId }) {
  if (!loanId) throw new Error('Select a loan ID.');
  await pool.query("UPDATE purchase_details SET NPAStatus = 'Yes' WHERE LoanId = ?", [String(loanId)]);
  return 'Transfer Sucessfully ..';
}

// ---------- 5. Disbursement Ledger Transfer (DisbursementLedger.aspx) ----------
async function getDisbursementLedgerDetail(loanId, branchId) {
  const [rows] = await pool.query(
    'SELECT PaymentMode, AccountGroupCode, AccountHeadCode, VoucherNos, Disb_Date FROM purchase_details WHERE LoanId = ? LIMIT 1',
    [String(loanId)]
  );
  if (!rows.length) return null;
  const r = rows[0];
  let oldAccountName = r.PaymentMode || '';
  if (Number(r.AccountGroupCode) === 7) {
    const [ah] = await pool.query('SELECT account_name FROM accounts_head WHERE group_code = 7 AND Branch_ID = ? LIMIT 1', [String(branchId || '')]);
    if (ah[0]) oldAccountName = ah[0].account_name;
  } else if (r.VoucherNos) {
    const [bp] = await pool.query('SELECT bank_name FROM bank_payment_voucher WHERE voucherno = ? LIMIT 1', [String(r.VoucherNos)]);
    if (bp[0]) oldAccountName = bp[0].bank_name;
  }
  return { ...r, oldAccountName };
}

async function transferDisbursementLedger({ branchId, loanId, newGroupCode, newAccountCode, newAccountName }, username) {
  const caller = await getCallerUser(username);
  return withTransaction(async (conn) => {
    const [pdRows] = await conn.query(
      'SELECT pd.*, m.DisbursmentAmt FROM purchase_details pd LEFT JOIN memberdetails m ON m.Member_Id = pd.Member_id AND m.appNo = pd.appNo WHERE pd.LoanId = ? LIMIT 1',
      [String(loanId)]
    );
    if (!pdRows.length) throw new Error('Loan not found.');
    const pd = pdRows[0];
    if (String(pd.AccountGroupCode) === String(newGroupCode)) {
      throw new Error('Transfer is not allowed because both payment modes are the same. Please select a different payment mode.');
    }

    const oldVNo = pd.VoucherNos;
    if (oldVNo) {
      await conn.query('DELETE FROM cash_payment_voucher WHERE voucherno = ?', [String(oldVNo)]);
      await conn.query('DELETE FROM bank_payment_voucher WHERE voucherno = ?', [String(oldVNo)]);
      await conn.query('DELETE FROM branchbank_payment_voucher WHERE voucherno = ?', [String(oldVNo)]);
      await conn.query('DELETE FROM vouchernos WHERE VoucherNo = ?', [String(oldVNo)]);
    }

    const isCash = Number(newGroupCode) === 7;
    const [expHead] = await conn.query(
      "SELECT account_code FROM accounts_head WHERE account_name = 'Loan Expenses' AND Branch_ID = ? LIMIT 1",
      [String(branchId)]
    );
    const expCode = expHead[0]?.account_code || 0;
    const disbDateIso = pd.Disb_Date ? new Date(pd.Disb_Date).toISOString().slice(0, 10) : null;
    const disbAmt = new Decimal(pd.DisbursmentAmt || 0).toFixed(2);

    const newVNo = await nextVoucherNo(conn, {
      partyCode: expCode,
      partyName: 'Loan Expenses',
      findIn: isCash ? 'Cash Payment' : 'Bank Payment',
      grandTotal: disbAmt,
      remark: `Loan Disbursment ${loanId}`,
      branchId,
      dateIso: disbDateIso,
    });

    if (isCash) {
      await conn.query(
        `INSERT INTO cash_payment_voucher (voucherno, date1, account_code, account_name, narration, amount, comapanyid, userid, entrydate, BranchID)
         VALUES (?, ?, ?, 'Loan Expenses', 'Loan Disbursment', ?, '1', ?, CURDATE(), ?)`,
        [newVNo, disbDateIso, expCode, disbAmt, caller.userCode, branchId]
      );
    } else {
      await conn.query(
        `INSERT INTO bank_payment_voucher (voucherno, date1, bank_code, bank_name, account_code, account_name, narration, amount, comapanyid, userid, entrydate, BranchID)
         VALUES (?, ?, ?, ?, ?, 'Loan Expenses', 'Loan Disbursment', ?, '1', ?, CURDATE(), ?)`,
        [newVNo, disbDateIso, Number(newAccountCode || 0), newAccountName || '', expCode, disbAmt, caller.userCode, branchId]
      );
    }

    await conn.query(
      'UPDATE purchase_details SET AccountGroupCode = ?, PaymentMode = ?, AccountHeadCode = ?, VoucherNos = ? WHERE LoanId = ?',
      [String(newGroupCode), isCash ? 'Cash Accounts' : 'Bank Accounts', String(newAccountCode || '0'), String(newVNo), String(loanId)]
    );
    return 'Transfer Sucessfully ..';
  });
}

// ---------- 6. Loan Branch Transfer & Start Date Update (LoanBranchTransfer.aspx) ----------
async function transferLoanBranch({ oldBranchId, loanId, newBranchId, newBranchName }) {
  if (!loanId) throw new Error('Select any one Loan ');
  if (oldBranchId === newBranchId) {
    throw new Error('Transfer is not allowed because both Branch are the same. Please select a different Branch.');
  }
  return withTransaction(async (conn) => {
    await conn.query('UPDATE purchase_details SET OldBranchId = Branch_ID, Branch_ID = ?, Branch = ? WHERE LoanId = ?', [newBranchId, newBranchName, loanId]);
    await conn.query('UPDATE loancarduser SET Branch_ID = ?, branchName = ? WHERE loan_id = ?', [newBranchId, newBranchName, loanId]);
    await conn.query('UPDATE loancardsummary SET Branch_ID = ?, branchName = ? WHERE loan_id = ?', [newBranchId, newBranchName, loanId]);
    await conn.query('UPDATE payment_det SET Branch_ID = ?, branch = ? WHERE loan_id = ?', [newBranchId, newBranchName, loanId]);
    return 'Transfer Sucessfully ..';
  });
}

async function listStartDateEligibleLoans(branchId, username = 'superadmin') {
  const scope = await resolveCallerBranchScope(username, branchId, { defaultToFirst: true });
  const effBranch = !scope.isAdmin
    ? (scope.allowedBranchIds.includes(String(branchId || '')) ? String(branchId) : (scope.allowedBranchIds[0] || '__NONE__'))
    : String(branchId || '');
  const [rows] = await pool.query(
    `SELECT DISTINCT p.LoanId, CONCAT(p.LoanId, ' / ', p.Member_id, ' / ', p.Name) AS LoanName,
            DATE_FORMAT(p.loan_Start_Date, '%Y-%m-%d') AS loanStartDate
     FROM purchase_details p
     INNER JOIN loancarduser l ON l.loan_id = p.LoanId AND l.sNo = 2 AND l.Status = 'Unpaid'
     WHERE p.Branch_ID = ?
     ORDER BY p.LoanId DESC LIMIT 300`,
    [effBranch]
  );
  return rows;
}

async function updateLoanStartDate({ branchId, loanId, newStartDate }) {
  const newIso = parseFlexibleDate(newStartDate)?.isoDate;
  if (!loanId || !newIso) throw new Error('Select loan and valid start date.');
  return withTransaction(async (conn) => {
    const [pdRows] = await conn.query('SELECT loan_Start_Date, PlanMode FROM purchase_details WHERE LoanId = ? AND Branch_ID = ? LIMIT 1', [loanId, branchId]);
    if (!pdRows.length) throw new Error('Loan not found in branch.');
    const oldIso = pdRows[0].loan_Start_Date ? new Date(pdRows[0].loan_Start_Date).toISOString().slice(0, 10) : '';
    if (oldIso && newIso <= oldIso) {
      throw new Error('Update is not allowed because new Start Date must be after existing Start Date.');
    }

    const mode = String(pdRows[0].PlanMode || 'Monthly').toLowerCase();
    const [emis] = await conn.query("SELECT sNo FROM loancarduser WHERE loan_id = ? AND Status = 'Unpaid' ORDER BY sNo ASC", [loanId]);

    let d = new Date(`${newIso}T00:00:00`);
    for (const em of emis) {
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      await conn.query('UPDATE loancarduser SET OldInstDate = InsDate, InsDate = ? WHERE loan_id = ? AND sNo = ?', [iso, loanId, em.sNo]);
      if (mode === 'daily') d = new Date(d.getTime() + 86400000);
      else if (mode === 'weekly') d = new Date(d.getTime() + 7 * 86400000);
      else if (mode === 'semi-monthly') d = new Date(d.getTime() + 15 * 86400000);
      else if (mode === 'biweekly') d = new Date(d.getTime() + 14 * 86400000);
      else {
        const origDay = d.getDate();
        d.setMonth(d.getMonth() + 1);
        if (d.getDate() < origDay) d.setDate(0);
      }
    }

    await conn.query('UPDATE purchase_details SET Oldloan_Start_Date = loan_Start_Date, loan_Start_Date = ? WHERE LoanId = ?', [newIso, loanId]);
    return 'Update Sucessfully ..';
  });
}

module.exports = {
  listDeletableDisbursements,
  deleteDisbursements,
  getReversePaymentDates,
  reverseRecovery,
  listSettledLoans,
  deleteSettlement,
  listNpaEligibleLoans,
  transferToNpa,
  getDisbursementLedgerDetail,
  transferDisbursementLedger,
  transferLoanBranch,
  listStartDateEligibleLoans,
  updateLoanStartDate,
};
