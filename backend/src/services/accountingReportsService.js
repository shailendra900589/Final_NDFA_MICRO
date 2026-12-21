'use strict';

const Decimal = require('decimal.js');
const ExcelJS = require('exceljs');
const { pool } = require('../config/db');
const { getIstNowParts, parseFlexibleDate } = require('../utils/dates');
const { resolveCallerBranchScope, buildBranchInClause } = require('../utils/branchScope');

function resolveRange(fromDate, toDate) {
  const today = getIstNowParts(new Date()).isoDate;
  const f = parseFlexibleDate(fromDate)?.isoDate || today;
  const t = parseFlexibleDate(toDate)?.isoDate || today;
  return { fromIso: f, toIso: t };
}

// Match once per voucher without multiplying ledger rows on ambiguous payment links.
async function receiptDetails(rows, type, from, to) {
  if (!rows.length || !type.endsWith('-receipt')) return;
  const branches = [...new Set(rows.map(r=>r.BranchID))];
  const details = await require('./ledgerFields').receiptDetails(pool,from,to,{clause:' AND Branch_ID IN (?)',params:[branches]});
  const loans = [...new Set([...details.values()].map(d=>d?.loan).filter(Boolean))];
  const people = new Map();
  if (loans.length) {
    const [customers] = await pool.query('SELECT LoanId,Branch_ID,Name FROM purchase_details WHERE LoanId IN (?) AND Branch_ID IN (?)', [loans,branches]);
    for (const c of customers) people.set(c.Branch_ID+'|'+c.LoanId,c.Name);
  }
  const mode = type==='cash-receipt'?'Cash Receipt':'Bank Receipt';
  const [users] = await pool.query('SELECT user_code, username FROM user_administration WHERE Role_Id IS NOT NULL');
  const names = new Map(users.map(u=>[String(u.user_code),u.username]));
  for (const r of rows) {
    r.collector = names.get(String(r.userid)) || r.userid;
    if (String(r.narration).startsWith('RV|')) continue;
    const d = details.get(JSON.stringify([r.BranchID,r.voucherno,r.dateFmt.split('/').reverse().join('-'),mode,new Decimal(r.amount).toFixed(2)].map(String)));
    if (d) Object.assign(r,{loan:d.loan,receivedFrom:people.get(r.BranchID+'|'+d.loan),reference:d.reference,autopay:d.autopay});
  }
}

async function paymentDetails(rows, type, from, to) {
  if (!rows.length || !type.endsWith('-payment')) return;
  const branches = [...new Set(rows.map(r=>r.BranchID))];
  const [users] = await pool.query('SELECT user_code, username FROM user_administration WHERE Role_Id IS NOT NULL');
  const names = new Map(users.map(u=>[String(u.user_code),u.username]));
  const [loans] = await pool.query(
    "SELECT Branch_ID, VoucherNos, DATE_FORMAT(Disb_Date,'%d/%m/%Y') AS day, LoanId, Name, UTRDetails FROM purchase_details " +
    "WHERE Branch_ID IN (?) AND Disb_Date BETWEEN ? AND ? AND PaymentMode=? AND VoucherNos IS NOT NULL",
    [branches,from,to,type==='cash-payment'?'Cash Accounts':'Bank Accounts']);
  const links = new Map();
  for (const loan of loans) {
    const key = [loan.Branch_ID,loan.VoucherNos,loan.day].join('|');
    links.set(key,links.has(key)?null:loan);
  }
  for (const r of rows) {
    r.paidBy = names.get(String(r.userid)) || r.userid;
    if (!/^loan disburse?ment$/i.test(String(r.narration).trim())) continue;
    const loan = links.get([r.BranchID,r.voucherno,r.dateFmt].join('|'));
    if (loan) Object.assign(r,{loan:loan.LoanId,paidTo:loan.Name,reference:loan.UTRDetails});
  }
}

async function getVoucherCheckList({ type, fromDate, toDate, branchId = 'All', accountCode = '', cashierCode = '', username = 'superadmin' }) {
  const { fromIso, toIso } = resolveRange(fromDate, toDate);
  const scope = await resolveCallerBranchScope(username, branchId, { defaultToFirst: false });
  const vClause = buildBranchInClause('v.BranchID', scope.branchFilterIds);
  const jClause = buildBranchInClause('v.Branch_ID', scope.branchFilterIds);

  if (type === 'cash-receipt' || type === 'cash-payment') {
    const tbl = type === 'cash-receipt' ? 'cash_receipt_voucher' : 'cash_payment_voucher';
    let sql = `SELECT v.entryid, v.voucherno, DATE_FORMAT(v.date1, '%d/%m/%Y') AS dateFmt, v.date1,
                      v.account_code, v.account_name, v.narration, v.amount, v.BranchID,
                      UPPER(IFNULL(b.Branch, '')) AS BranchName, v.userid
               FROM ${tbl} v
               LEFT JOIN (SELECT DISTINCT Branch_ID, Branch FROM branch_master) b
                 ON b.Branch_ID COLLATE utf8mb4_general_ci = v.BranchID COLLATE utf8mb4_general_ci
               WHERE v.date1 BETWEEN ? AND ?${vClause.clause}`;
    const params = [fromIso, toIso, ...vClause.params];
    if (accountCode && accountCode !== 'All') { sql += ' AND v.account_code = ?'; params.push(Number(accountCode)); }
    if (cashierCode && cashierCode !== 'All') { sql += ' AND v.userid = ?'; params.push(String(cashierCode)); }
    sql += ' ORDER BY v.date1 DESC, v.voucherno DESC' + ' LIMIT 50001';
    const [rows] = await pool.query(sql, params);
    if (type.endsWith('-payment')) await paymentDetails(rows,type,fromIso,toIso);
    else await receiptDetails(rows,type,fromIso,toIso);
    const totalAmount = rows.reduce((a, r) => a.plus(new Decimal(r.amount || 0)), new Decimal(0)).toFixed(2);
    return { rows, totalAmount };
  }

  if (type === 'bank-receipt' || type === 'bank-payment') {
    const tbl = type === 'bank-receipt' ? 'bank_receipt_voucher' : 'bank_payment_voucher';
    let sql = `SELECT v.entryid, v.voucherno, DATE_FORMAT(v.date1, '%d/%m/%Y') AS dateFmt, v.date1,
                      v.bank_code, v.bank_name, v.account_code, v.account_name, v.narration, v.chequeno,
                      DATE_FORMAT(v.chequedate, '%d/%m/%Y') AS chequeDateFmt, v.amount, v.BranchID,
                      UPPER(IFNULL(b.Branch, '')) AS BranchName, v.userid
               FROM ${tbl} v
               LEFT JOIN (SELECT DISTINCT Branch_ID, Branch FROM branch_master) b
                 ON b.Branch_ID COLLATE utf8mb4_general_ci = v.BranchID COLLATE utf8mb4_general_ci
               WHERE v.date1 BETWEEN ? AND ?${vClause.clause}`;
    const params = [fromIso, toIso, ...vClause.params];
    if (accountCode && accountCode !== 'All') {
      sql += ' AND (v.account_code = ? OR v.bank_code = ?)';
      params.push(String(accountCode), Number(accountCode));
    }
    if (cashierCode && cashierCode !== 'All') { sql += ' AND v.userid = ?'; params.push(String(cashierCode)); }
    sql += ' ORDER BY v.date1 DESC, v.voucherno DESC' + ' LIMIT 50001';
    const [rows] = await pool.query(sql, params);
    if (type.endsWith('-payment')) await paymentDetails(rows,type,fromIso,toIso);
    else await receiptDetails(rows,type,fromIso,toIso);
    const totalAmount = rows.reduce((a, r) => a.plus(new Decimal(r.amount || 0)), new Decimal(0)).toFixed(2);
    return { rows, totalAmount };
  }

  if (type === 'journal') {
    let sql = `SELECT v.voucherno, v.jounralid, DATE_FORMAT(v.date1, '%d/%m/%Y') AS dateFmt,
                      v.account_Code, v.acount, v.narration, v.debit_amount, v.credit_amount, v.DrCr, v.FromAccount, v.Branch_ID
               FROM journal_voucher v WHERE v.date1 BETWEEN ? AND ?${jClause.clause}`;
    const params = [fromIso, toIso, ...jClause.params];
    sql += ' ORDER BY v.date1 DESC, v.voucherno DESC LIMIT 50000';
    const [rows] = await pool.query(sql, params);
    const totalDr = rows.reduce((a, r) => a.plus(new Decimal(r.debit_amount || 0)), new Decimal(0)).toFixed(2);
    const totalCr = rows.reduce((a, r) => a.plus(new Decimal(r.credit_amount || 0)), new Decimal(0)).toFixed(2);
    return { rows, totalDr, totalCr };
  }

  if (type === 'contra' || type === 'branch-to-branch') {
    const statusCond = type === 'branch-to-branch' ? " AND c.Status = 'Branch'" : '';
    const cFilterList = scope.branchFilterIds ? (scope.branchFilterIds.length ? scope.branchFilterIds : ['__NONE__']) : null;
    const cClauseSql = cFilterList
      ? ` AND (c.Branch_ID IN (${cFilterList.map(() => '?').join(',')}) OR cc.Branch_ID IN (${cFilterList.map(() => '?').join(',')}))`
      : '';
    const cClauseParams = cFilterList ? [...cFilterList, ...cFilterList] : [];
    let sql = `SELECT c.Contraid, c.voucherno, DATE_FORMAT(c.date1, '%d/%m/%Y') AS VoucherDate,
                      CONCAT(c.account_Code, ' & ', IFNULL(c.acount,'')) AS creditAccount,
                      CONCAT(IFNULL(cc.account_Code,''), ' & ', IFNULL(cc.acount,'')) AS debitAccount,
                      c.narration, c.credit_amount, cc.debit_amount,
                      UPPER(IFNULL(b.Branch,'')) AS CreditBranch,
                      UPPER(IFNULL(b2.Branch,'')) AS DebitBranch
               FROM contra_voucher c
               LEFT JOIN contra_voucher cc ON cc.voucherno = c.voucherno AND cc.DrCr = 'Dr'
               LEFT JOIN (SELECT DISTINCT Branch_ID, Branch FROM branch_master) b ON b.Branch_ID COLLATE utf8mb4_general_ci = c.Branch_ID COLLATE utf8mb4_general_ci
               LEFT JOIN (SELECT DISTINCT Branch_ID, Branch FROM branch_master) b2 ON b2.Branch_ID COLLATE utf8mb4_general_ci = cc.Branch_ID COLLATE utf8mb4_general_ci
               WHERE c.DrCr = 'Cr' AND c.date1 BETWEEN ? AND ?${statusCond}${cClauseSql}`;
    const params = [fromIso, toIso, ...cClauseParams];
    sql += ' ORDER BY c.date1 DESC, c.voucherno DESC LIMIT 50000';
    const [rows] = await pool.query(sql, params);
    const totalDr = rows.reduce((a, r) => a.plus(new Decimal(r.debit_amount || 0)), new Decimal(0)).toFixed(2);
    const totalCr = rows.reduce((a, r) => a.plus(new Decimal(r.credit_amount || 0)), new Decimal(0)).toFixed(2);
    return { rows, totalDr, totalCr };
  }

  return { rows: [] };
}

async function getReceiptsAndPayments({ fromDate, toDate, branchId = 'All', accountCode = 'All', mode = 'all', username = 'superadmin' }) {
  const { fromIso, toIso } = resolveRange(fromDate, toDate);
  const scope = await resolveCallerBranchScope(username, branchId, { defaultToFirst: false });
  const bClause = buildBranchInClause('BranchID', scope.branchFilterIds);
  const aCond = accountCode && accountCode !== 'All';

  const receipts = [];
  const payments = [];

  if (mode === 'all' || mode === 'cash') {
    let sqlCr = `SELECT DATE_FORMAT(date1, '%d/%m/%Y') AS date1, voucherno, account_name AS ByAccount_Name, narration, amount AS AmountDr, 'Cash Receipt' AS FromTable FROM cash_receipt_voucher WHERE date1 BETWEEN ? AND ?${bClause.clause}`;
    let sqlCp = `SELECT DATE_FORMAT(date1, '%d/%m/%Y') AS date1, voucherno, account_name AS ByAccount_Name, narration, amount AS AmountCr, 'Cash Payment' AS FromTable FROM cash_payment_voucher WHERE date1 BETWEEN ? AND ?${bClause.clause}`;
    const p1 = [fromIso, toIso, ...bClause.params];
    const p2 = [fromIso, toIso, ...bClause.params];
    if (aCond && mode === 'all') { sqlCr += ' AND account_code = ?'; sqlCp += ' AND account_code = ?'; p1.push(Number(accountCode)); p2.push(Number(accountCode)); }
    const [[rRows], [pRows]] = await Promise.all([pool.query(`${sqlCr} LIMIT 50000`, p1), pool.query(`${sqlCp} LIMIT 50000`, p2)]);
    receipts.push(...rRows);
    payments.push(...pRows);
  }

  if (mode === 'all' || mode === 'bank') {
    let sqlBr = `SELECT DATE_FORMAT(date1, '%d/%m/%Y') AS date1, voucherno, CONCAT(account_name, ' [', IFNULL(bank_name,''), ']') AS ByAccount_Name, narration, amount AS AmountDr, 'Bank Receipt' AS FromTable FROM bank_receipt_voucher WHERE date1 BETWEEN ? AND ?${bClause.clause}`;
    let sqlBp = `SELECT DATE_FORMAT(date1, '%d/%m/%Y') AS date1, voucherno, CONCAT(account_name, ' [', IFNULL(bank_name,''), ']') AS ByAccount_Name, narration, amount AS AmountCr, 'Bank Payment' AS FromTable FROM bank_payment_voucher WHERE date1 BETWEEN ? AND ?${bClause.clause}`;
    const p1 = [fromIso, toIso, ...bClause.params];
    const p2 = [fromIso, toIso, ...bClause.params];
    if (aCond) {
      const col = mode === 'bank' ? 'bank_code' : 'account_code';
      sqlBr += ` AND ${col} = ?`;
      sqlBp += ` AND ${col} = ?`;
      p1.push(Number(accountCode));
      p2.push(Number(accountCode));
    }
    const [[rRows], [pRows]] = await Promise.all([pool.query(`${sqlBr} LIMIT 50000`, p1), pool.query(`${sqlBp} LIMIT 50000`, p2)]);
    receipts.push(...rRows);
    payments.push(...pRows);
  }

  const totR = receipts.reduce((a, r) => a.plus(new Decimal(r.AmountDr || 0)), new Decimal(0));
  const totP = payments.reduce((a, r) => a.plus(new Decimal(r.AmountCr || 0)), new Decimal(0));
  const diff = totR.minus(totP);

  return {
    receipts,
    payments,
    totalReceipt: totR.toFixed(2),
    totalPayment: totP.toFixed(2),
    closingBalance: diff.toFixed(2),
  };
}

/**
 * Single-pass SQL aggregation across all voucher tables returning exact
 * Opening Dr/Cr, Period Dr/Cr, Closing Dr/Cr for all accounts_head rows.
 */
async function computeTrialBalanceCore({ fromDate, toDate, branchId = 'All', groupCode = 'All', accountCode = 'All', username = 'superadmin' }) {
  const { fromIso, toIso } = resolveRange(fromDate, toDate);
  const scope = await resolveCallerBranchScope(username, branchId, { defaultToFirst: false });
  const hClause = buildBranchInClause('h.Branch_ID', scope.branchFilterIds);
  const bClause1 = buildBranchInClause('BranchID', scope.branchFilterIds);
  const bClause2 = buildBranchInClause('Branch_ID', scope.branchFilterIds);

  let headSql = `SELECT h.account_code, h.account_name, h.group_code, g.group_name, g.close_to,
                        h.Branch_ID, IFNULL(h.opening_amt, 0) AS opening_amt, h.opening_type
                 FROM accounts_head h
                 LEFT JOIN accounts_group g ON g.group_code = h.group_code
                 WHERE 1=1${hClause.clause}`;
  const hParams = [...hClause.params];
  if (groupCode && groupCode !== 'All') { headSql += ' AND h.group_code = ?'; hParams.push(Number(groupCode)); }
  if (accountCode && accountCode !== 'All') { headSql += ' AND h.account_code = ?'; hParams.push(Number(accountCode)); }
  headSql += ' ORDER BY g.group_name, h.account_name';
  const [heads] = await pool.query(headSql, hParams);

  const bFilter = bClause1.clause;
  const bFilter2 = bClause2.clause;
  const bArg = bClause1.params;

  // Run 6 fast GROUP BY queries for Opening (< fromIso) + Period (fromIso..toIso) simultaneously
  const [
    [crRows],
    [cpRows],
    [brRows],
    [bpRows],
    [jvRows],
    [cvRows],
  ] = await Promise.all([
    pool.query(
      `SELECT BranchID, account_code,
              SUM(CASE WHEN date1 < ? THEN amount ELSE 0 END) AS op,
              SUM(CASE WHEN date1 BETWEEN ? AND ? THEN amount ELSE 0 END) AS pd
       FROM cash_receipt_voucher WHERE date1 <= ?${bFilter} GROUP BY BranchID, account_code`,
      [fromIso, fromIso, toIso, toIso, ...bArg]
    ),
    pool.query(
      `SELECT BranchID, account_code,
              SUM(CASE WHEN date1 < ? THEN amount ELSE 0 END) AS op,
              SUM(CASE WHEN date1 BETWEEN ? AND ? THEN amount ELSE 0 END) AS pd
       FROM cash_payment_voucher WHERE date1 <= ?${bFilter} GROUP BY BranchID, account_code`,
      [fromIso, fromIso, toIso, toIso, ...bArg]
    ),
    pool.query(
      `SELECT BranchID, bank_code, account_code,
              SUM(CASE WHEN date1 < ? THEN amount ELSE 0 END) AS op,
              SUM(CASE WHEN date1 BETWEEN ? AND ? THEN amount ELSE 0 END) AS pd
       FROM bank_receipt_voucher WHERE date1 <= ?${bFilter} GROUP BY BranchID, bank_code, account_code`,
      [fromIso, fromIso, toIso, toIso, ...bArg]
    ),
    pool.query(
      `SELECT BranchID, bank_code, account_code,
              SUM(CASE WHEN date1 < ? THEN amount ELSE 0 END) AS op,
              SUM(CASE WHEN date1 BETWEEN ? AND ? THEN amount ELSE 0 END) AS pd
       FROM bank_payment_voucher WHERE date1 <= ?${bFilter} GROUP BY BranchID, bank_code, account_code`,
      [fromIso, fromIso, toIso, toIso, ...bArg]
    ),
    pool.query(
      `SELECT Branch_ID, account_Code,
              SUM(CASE WHEN date1 < ? THEN debit_amount ELSE 0 END) AS opDr,
              SUM(CASE WHEN date1 < ? THEN credit_amount ELSE 0 END) AS opCr,
              SUM(CASE WHEN date1 BETWEEN ? AND ? THEN debit_amount ELSE 0 END) AS pdDr,
              SUM(CASE WHEN date1 BETWEEN ? AND ? THEN credit_amount ELSE 0 END) AS pdCr
       FROM journal_voucher WHERE date1 <= ?${bFilter2} GROUP BY Branch_ID, account_Code`,
      [fromIso, fromIso, fromIso, toIso, fromIso, toIso, toIso, ...bArg]
    ),
    pool.query(
      `SELECT Branch_ID, account_Code,
              SUM(CASE WHEN date1 < ? THEN debit_amount ELSE 0 END) AS opDr,
              SUM(CASE WHEN date1 < ? THEN credit_amount ELSE 0 END) AS opCr,
              SUM(CASE WHEN date1 BETWEEN ? AND ? THEN debit_amount ELSE 0 END) AS pdDr,
              SUM(CASE WHEN date1 BETWEEN ? AND ? THEN credit_amount ELSE 0 END) AS pdCr
       FROM contra_voucher WHERE date1 <= ?${bFilter2} GROUP BY Branch_ID, account_Code`,
      [fromIso, fromIso, fromIso, toIso, fromIso, toIso, toIso, ...bArg]
    ),
  ]);

  const bucketMap = new Map();
  const addAmt = (bId, actCode, field, val) => {
    const k = `${String(bId || '')}__${Number(actCode || 0)}`;
    if (!bucketMap.has(k)) bucketMap.set(k, { opDr: new Decimal(0), opCr: new Decimal(0), pdDr: new Decimal(0), pdCr: new Decimal(0) });
    const entry = bucketMap.get(k);
    entry[field] = entry[field].plus(new Decimal(val || 0));
  };

  // Identify Cash account_code per branch (group_code=7) so Cash receipts/payments debit/credit Cash
  const cashCodeByBranch = new Map();
  for (const h of heads) {
    if (Number(h.group_code) === 7) cashCodeByBranch.set(String(h.Branch_ID || ''), Number(h.account_code));
  }

  for (const r of crRows) {
    addAmt(r.BranchID, r.account_code, 'opCr', r.op);
    addAmt(r.BranchID, r.account_code, 'pdCr', r.pd);
    const cCode = cashCodeByBranch.get(String(r.BranchID || ''));
    if (cCode) { addAmt(r.BranchID, cCode, 'opDr', r.op); addAmt(r.BranchID, cCode, 'pdDr', r.pd); }
  }
  for (const r of cpRows) {
    addAmt(r.BranchID, r.account_code, 'opDr', r.op);
    addAmt(r.BranchID, r.account_code, 'pdDr', r.pd);
    const cCode = cashCodeByBranch.get(String(r.BranchID || ''));
    if (cCode) { addAmt(r.BranchID, cCode, 'opCr', r.op); addAmt(r.BranchID, cCode, 'pdCr', r.pd); }
  }
  for (const r of brRows) {
    addAmt(r.BranchID, r.account_code, 'opCr', r.op);
    addAmt(r.BranchID, r.account_code, 'pdCr', r.pd);
    if (r.bank_code) { addAmt(r.BranchID, r.bank_code, 'opDr', r.op); addAmt(r.BranchID, r.bank_code, 'pdDr', r.pd); }
  }
  for (const r of bpRows) {
    addAmt(r.BranchID, r.account_code, 'opDr', r.op);
    addAmt(r.BranchID, r.account_code, 'pdDr', r.pd);
    if (r.bank_code) { addAmt(r.BranchID, r.bank_code, 'opCr', r.op); addAmt(r.BranchID, r.bank_code, 'pdCr', r.pd); }
  }
  for (const r of jvRows) {
    addAmt(r.Branch_ID, r.account_Code, 'opDr', r.opDr);
    addAmt(r.Branch_ID, r.account_Code, 'opCr', r.opCr);
    addAmt(r.Branch_ID, r.account_Code, 'pdDr', r.pdDr);
    addAmt(r.Branch_ID, r.account_Code, 'pdCr', r.pdCr);
  }
  for (const r of cvRows) {
    addAmt(r.Branch_ID, r.account_Code, 'opDr', r.opDr);
    addAmt(r.Branch_ID, r.account_Code, 'opCr', r.opCr);
    addAmt(r.Branch_ID, r.account_Code, 'pdDr', r.pdDr);
    addAmt(r.Branch_ID, r.account_Code, 'pdCr', r.pdCr);
  }

  const rows = [];
  for (const h of heads) {
    const k = `${String(h.Branch_ID || '')}__${Number(h.account_code)}`;
    const mov = bucketMap.get(k) || { opDr: new Decimal(0), opCr: new Decimal(0), pdDr: new Decimal(0), pdCr: new Decimal(0) };

    const isOpDr = String(h.opening_type || 'Debit').toLowerCase() !== 'credit';
    const baseOpDr = isOpDr ? new Decimal(h.opening_amt || 0) : new Decimal(0);
    const baseOpCr = !isOpDr ? new Decimal(h.opening_amt || 0) : new Decimal(0);

    const netOp = baseOpDr.plus(mov.opDr).minus(baseOpCr.plus(mov.opCr));
    const openingDr = netOp.gt(0) ? netOp : new Decimal(0);
    const openingCr = netOp.lt(0) ? netOp.abs() : new Decimal(0);

    const netClose = netOp.plus(mov.pdDr).minus(mov.pdCr);
    const closingDr = netClose.gt(0) ? netClose : new Decimal(0);
    const closingCr = netClose.lt(0) ? netClose.abs() : new Decimal(0);

    rows.push({
      account_code: h.account_code,
      account_name: h.account_name,
      group_code: h.group_code,
      group_name: h.group_name,
      close_to: h.close_to || 'Balance Sheet',
      branchId: h.Branch_ID,
      openingDr: openingDr.toFixed(2),
      openingCr: openingCr.toFixed(2),
      periodDr: mov.pdDr.toFixed(2),
      periodCr: mov.pdCr.toFixed(2),
      closingDr: closingDr.toFixed(2),
      closingCr: closingCr.toFixed(2),
    });
  }
  return rows;
}

async function getTrialBalance(opts) {
  const rows = await computeTrialBalanceCore(opts);
  const totals = rows.reduce((acc, r) => ({
    openingDr: acc.openingDr.plus(r.openingDr),
    openingCr: acc.openingCr.plus(r.openingCr),
    periodDr: acc.periodDr.plus(r.periodDr),
    periodCr: acc.periodCr.plus(r.periodCr),
    closingDr: acc.closingDr.plus(r.closingDr),
    closingCr: acc.closingCr.plus(r.closingCr),
  }), {
    openingDr: new Decimal(0), openingCr: new Decimal(0),
    periodDr: new Decimal(0), periodCr: new Decimal(0),
    closingDr: new Decimal(0), closingCr: new Decimal(0),
  });

  return {
    rows,
    totals: Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, v.toFixed(2)])),
  };
}

async function getProfitAndLoss(opts) {
  const all = await computeTrialBalanceCore(opts);
  const plRows = all.filter((r) => String(r.close_to || '').toLowerCase().includes('p/l'));

  const expensesMap = new Map();
  const incomeMap = new Map();

  for (const r of plRows) {
    const net = new Decimal(r.periodDr).minus(new Decimal(r.periodCr));
    if (net.gt(0)) {
      const prev = expensesMap.get(r.account_name) || new Decimal(0);
      expensesMap.set(r.account_name, prev.plus(net));
    } else if (net.lt(0)) {
      const prev = incomeMap.get(r.account_name) || new Decimal(0);
      incomeMap.set(r.account_name, prev.plus(net.abs()));
    }
  }

  const expenses = Array.from(expensesMap.entries()).map(([particular, amt]) => ({ particular, amount: amt.toFixed(2) }));
  const incomes = Array.from(incomeMap.entries()).map(([particular, amt]) => ({ particular, amount: amt.toFixed(2) }));

  const totalExp = expenses.reduce((a, r) => a.plus(r.amount), new Decimal(0));
  const totalInc = incomes.reduce((a, r) => a.plus(r.amount), new Decimal(0));
  const netProfit = totalInc.minus(totalExp);

  return {
    expenses,
    incomes,
    totalExpenses: totalExp.toFixed(2),
    totalIncome: totalInc.toFixed(2),
    netProfit: netProfit.toFixed(2),
    isProfit: netProfit.gte(0),
  };
}

async function getBalanceSheet(opts) {
  const [all, pl] = await Promise.all([computeTrialBalanceCore(opts), getProfitAndLoss(opts)]);
  const bsRows = all.filter((r) => !String(r.close_to || '').toLowerCase().includes('p/l'));

  const liabMap = new Map();
  const assetMap = new Map();

  for (const r of bsRows) {
    const cr = new Decimal(r.closingCr);
    const dr = new Decimal(r.closingDr);
    if (cr.gt(0)) {
      const g = r.group_name || r.account_name;
      liabMap.set(g, (liabMap.get(g) || new Decimal(0)).plus(cr));
    }
    if (dr.gt(0)) {
      const g = r.group_name || r.account_name;
      assetMap.set(g, (assetMap.get(g) || new Decimal(0)).plus(dr));
    }
  }

  const liabilities = Array.from(liabMap.entries()).map(([particular, amt]) => ({ particular, amount: amt.toFixed(2) }));
  const assets = Array.from(assetMap.entries()).map(([particular, amt]) => ({ particular, amount: amt.toFixed(2) }));

  const net = new Decimal(pl.netProfit);
  if (net.gt(0)) liabilities.push({ particular: 'Net Profit (P/L A/c)', amount: net.toFixed(2) });
  else if (net.lt(0)) assets.push({ particular: 'Net Loss (P/L A/c)', amount: net.abs().toFixed(2) });

  const totL = liabilities.reduce((a, r) => a.plus(r.amount), new Decimal(0));
  const totA = assets.reduce((a, r) => a.plus(r.amount), new Decimal(0));

  return {
    liabilities,
    assets,
    totalLiabilities: totL.toFixed(2),
    totalAssets: totA.toFixed(2),
    difference: totA.minus(totL).toFixed(2),
  };
}

async function getAccountLedger({ basis, totalsOnly, fromDate, toDate, branchId = 'All', accountCode, username = 'superadmin' }) {
  if (basis === 'setu') return require('./setuLedger')({username,branchId,fromDate,toDate});
  const all = accountCode === 'All';
  if (!accountCode) throw new Error('Select a specific Account Head for Ledger Statement.');
  const { fromIso, toIso } = resolveRange(fromDate, toDate);
  const scope = await resolveCallerBranchScope(username, branchId, { defaultToFirst: false });
  const bClause1 = buildBranchInClause('BranchID', scope.branchFilterIds);
  const bClause2 = buildBranchInClause('Branch_ID', scope.branchFilterIds);
  const bFilter = bClause1.clause;
  const bFilter2 = bClause2.clause;
  const bArg = bClause1.params;

  const tbBefore = await computeTrialBalanceCore({ fromDate, toDate, branchId, accountCode, username });
  let runBal = tbBefore.reduce((a, r) => a.plus(r.openingDr).minus(r.openingCr), new Decimal(0));
  const openingBal = runBal.toFixed(2);
  const isCash = tbBefore.some((r) => Number(r.group_code) === 7);
  const isBank = tbBefore.some((r) => Number(r.group_code) === 2 || Number(r.group_code) === 12);

  const txns = [];
  if (all) {
    // Show both postings of cash/bank vouchers, without re-querying every head.
    for (const mode of ['Cash','Bank']) {
      for (const kind of ['Receipt','Payment']) {
        const table = mode.toLowerCase() + '_' + kind.toLowerCase() + '_voucher';
        const [records] = await pool.query(
          `SELECT DATE_FORMAT(date1,'%d/%m/%Y') AS dt,date1,BranchID AS branch,voucherno,account_name AS party,narration,amount,
            ${mode === 'Bank' ? "bank_name AS head, chequeno AS reference" : "'Cash' AS head, NULL AS reference"}
           FROM ${table} WHERE date1 BETWEEN ? AND ?${bFilter} ORDER BY date1,entryid`,
          [fromIso,toIso,...bArg]);
        for (const r of records) {
          const dr = kind === 'Receipt' ? r.amount : 0;
          const cr = kind === 'Payment' ? r.amount : 0;
          const vtype = mode + ' ' + kind;
          r.entryHead = r.party;
          r.sourceHead = r.head;
          txns.push({...r,dr,cr,vtype},{...r,head:r.party,party:r.head,dr:cr,cr:dr,vtype});
        }
      }
    }
  } else if (isCash) {
    const [cr] = await pool.query(`SELECT DATE_FORMAT(date1,'%d/%m/%Y') AS dt, date1, BranchID AS branch, account_name AS entryHead, voucherno, account_name AS party, narration, amount AS dr, 0 AS cr, 'Cash Receipt' AS vtype FROM cash_receipt_voucher WHERE date1 BETWEEN ? AND ?${bFilter}`, [fromIso, toIso, ...bArg]);
    const [cp] = await pool.query(`SELECT DATE_FORMAT(date1,'%d/%m/%Y') AS dt, date1, BranchID AS branch, account_name AS entryHead, voucherno, account_name AS party, narration, 0 AS dr, amount AS cr, 'Cash Payment' AS vtype FROM cash_payment_voucher WHERE date1 BETWEEN ? AND ?${bFilter}`, [fromIso, toIso, ...bArg]);
    txns.push(...cr, ...cp);
  } else if (isBank) {
    const [br] = await pool.query(`SELECT DATE_FORMAT(date1,'%d/%m/%Y') AS dt, date1, BranchID AS branch, account_name AS entryHead, voucherno, chequeno AS reference, account_name AS party, narration, amount AS dr, 0 AS cr, 'Bank Receipt' AS vtype FROM bank_receipt_voucher WHERE bank_code = ? AND date1 BETWEEN ? AND ?${bFilter}`, [Number(accountCode), fromIso, toIso, ...bArg]);
    const [bp] = await pool.query(`SELECT DATE_FORMAT(date1,'%d/%m/%Y') AS dt, date1, BranchID AS branch, account_name AS entryHead, voucherno, chequeno AS reference, account_name AS party, narration, 0 AS dr, amount AS cr, 'Bank Payment' AS vtype FROM bank_payment_voucher WHERE bank_code = ? AND date1 BETWEEN ? AND ?${bFilter}`, [Number(accountCode), fromIso, toIso, ...bArg]);
    txns.push(...br, ...bp);
  } else {
    const [cr] = await pool.query(`SELECT DATE_FORMAT(date1,'%d/%m/%Y') AS dt, date1, BranchID AS branch, account_name AS entryHead, voucherno, 'Cash' AS party, narration, 0 AS dr, amount AS cr, 'Cash Receipt' AS vtype FROM cash_receipt_voucher WHERE account_code = ? AND date1 BETWEEN ? AND ?${bFilter}`, [Number(accountCode), fromIso, toIso, ...bArg]);
    const [cp] = await pool.query(`SELECT DATE_FORMAT(date1,'%d/%m/%Y') AS dt, date1, BranchID AS branch, account_name AS entryHead, voucherno, 'Cash' AS party, narration, amount AS dr, 0 AS cr, 'Cash Payment' AS vtype FROM cash_payment_voucher WHERE account_code = ? AND date1 BETWEEN ? AND ?${bFilter}`, [Number(accountCode), fromIso, toIso, ...bArg]);
    const [br] = await pool.query(`SELECT DATE_FORMAT(date1,'%d/%m/%Y') AS dt, date1, BranchID AS branch, account_name AS entryHead, voucherno, chequeno AS reference, IFNULL(bank_name,'Bank') AS party, narration, 0 AS dr, amount AS cr, 'Bank Receipt' AS vtype FROM bank_receipt_voucher WHERE account_code = ? AND date1 BETWEEN ? AND ?${bFilter}`, [String(accountCode), fromIso, toIso, ...bArg]);
    const [bp] = await pool.query(`SELECT DATE_FORMAT(date1,'%d/%m/%Y') AS dt, date1, BranchID AS branch, account_name AS entryHead, voucherno, chequeno AS reference, IFNULL(bank_name,'Bank') AS party, narration, amount AS dr, 0 AS cr, 'Bank Payment' AS vtype FROM bank_payment_voucher WHERE account_code = ? AND date1 BETWEEN ? AND ?${bFilter}`, [Number(accountCode), fromIso, toIso, ...bArg]);
    txns.push(...cr, ...cp, ...br, ...bp);
  }

  const [jv] = await pool.query(`SELECT DATE_FORMAT(date1,'%d/%m/%Y') AS dt, date1, voucherno, acount AS head, FromAccount AS party, narration, debit_amount AS dr, credit_amount AS cr, 'Journal' AS vtype FROM journal_voucher WHERE ${all ? "" : "account_Code = ? AND "}date1 BETWEEN ? AND ?${bFilter2}`, [...(all ? [] : [Number(accountCode)]), fromIso, toIso, ...bClause2.params]);
  const [cv] = await pool.query(`SELECT DATE_FORMAT(date1,'%d/%m/%Y') AS dt, date1, voucherno, acount AS head, FromAccount AS party, narration, debit_amount AS dr, credit_amount AS cr, 'Contra' AS vtype FROM contra_voucher WHERE ${all ? "" : "account_Code = ? AND "}date1 BETWEEN ? AND ?${bFilter2}`, [...(all ? [] : [Number(accountCode)]), fromIso, toIso, ...bClause2.params]);
  txns.push(...jv, ...cv);

  if (totalsOnly === '1') {
    const total = key => txns.reduce((n,t) => n.plus(t[key] || 0),new Decimal(0)).toFixed(2);
    return { debitTotal:total('dr'), creditTotal:total('cr') };
  }

  txns.sort((a, b) => {
    const da = new Date(a.date1).getTime();
    const db = new Date(b.date1).getTime();
    if (da !== db) return da - db;
    return Number(a.voucherno || 0) - Number(b.voucherno || 0);
  });

  const {receiptDetails,ledgerFields} = require('./ledgerFields');
  const details = await receiptDetails(pool,fromIso,toIso,bClause2);
  const rows = txns.map((t) => {
    if (!all && t.entryHead) t.sourceHead = isCash || isBank ? tbBefore[0]?.account_name : t.party;
    runBal = runBal.plus(new Decimal(t.dr || 0)).minus(new Decimal(t.cr || 0));
    return {
      ...ledgerFields(t,details,tbBefore[0]?.account_name || accountCode),
      date: t.dt,
      voucherNo: t.voucherno,
      type: t.vtype,
      debit: new Decimal(t.dr || 0).toFixed(2),
      credit: new Decimal(t.cr || 0).toFixed(2),
      balance: `${runBal.abs().toFixed(2)} ${runBal.gte(0) ? 'Dr' : 'Cr'}`,
    };
  });

  return {
    openingBalance: `${new Decimal(openingBal).abs().toFixed(2)} ${new Decimal(openingBal).gte(0) ? 'Dr' : 'Cr'}`,
    closingBalance: `${runBal.abs().toFixed(2)} ${runBal.gte(0) ? 'Dr' : 'Cr'}`,
    rows,
  };
}

async function getAccountingDashboardSummary() {
  const today = getIstNowParts(new Date()).isoDate;
  const [[crT], [cpT], [brT], [bpT], [pendLedger], [pendContra]] = await Promise.all([
    pool.query('SELECT COUNT(*) AS cnt, IFNULL(SUM(amount),0) AS tot FROM cash_receipt_voucher WHERE date1 = ?', [today]),
    pool.query('SELECT COUNT(*) AS cnt, IFNULL(SUM(amount),0) AS tot FROM cash_payment_voucher WHERE date1 = ?', [today]),
    pool.query('SELECT COUNT(*) AS cnt, IFNULL(SUM(amount),0) AS tot FROM bank_receipt_voucher WHERE date1 = ?', [today]),
    pool.query('SELECT COUNT(*) AS cnt, IFNULL(SUM(amount),0) AS tot FROM bank_payment_voucher WHERE date1 = ?', [today]),
    pool.query("SELECT COUNT(*) AS cnt FROM branchbank_receipt_voucher WHERE IFNULL(Status,'Pending')='Pending'"),
    pool.query("SELECT COUNT(DISTINCT Contraid) AS cnt FROM branchcontra_voucher WHERE IFNULL(ApproveStatus,'Pending')='Pending'"),
  ]);
  return {
    date: today,
    cashReceiptToday: crT[0],
    cashPaymentToday: cpT[0],
    bankReceiptToday: brT[0],
    bankPaymentToday: bpT[0],
    pendingBranchLedgers: Number(pendLedger[0].cnt || 0),
    pendingBranchContra: Number(pendContra[0].cnt || 0),
  };
}

async function exportRowsToExcelBuffer(title, columns, rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(title.slice(0, 31));
  ws.addRow(columns.map((c) => c.header));
  ws.getRow(1).font = { bold: true };
  for (const r of rows) {
    ws.addRow(columns.map((c) => r[c.key] ?? ''));
  }
  return wb.xlsx.writeBuffer();
}

module.exports = {
  getVoucherCheckList,
  getReceiptsAndPayments,
  getTrialBalance,
  getProfitAndLoss,
  getBalanceSheet,
  getAccountLedger,
  getAccountingDashboardSummary,
  exportRowsToExcelBuffer,
};
