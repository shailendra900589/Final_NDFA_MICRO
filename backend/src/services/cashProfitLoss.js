'use strict';
const Decimal = require('decimal.js');
const { pool } = require('../config/db');
const { resolveCallerBranchScope, buildBranchInClause } = require('../utils/branchScope');
const { getIstNowParts } = require('../utils/dates');

const income = [
  'EMI Interest Income',
  'Processing Fee Income',
  'Late Payment Charges',
  'Bounce Charges',
  'Other Income',
];
const expense = [
  'Employee Salary',
  'Branch Rent',
  'Fuel & Travelling',
  'Office Expenses',
  'Electricity & Internet',
  'Software & IT Expenses',
  'Bank Charges',
  'Marketing Expenses',
  'Other Expenses',
];
const expenseRules = [
  /salary|salaries|payroll/i,
  /rent/i,
  /fuel|travel|petrol|diesel|conveyance/i,
  /office|stationery|sweet|tea\b|meeting|water bill|printing/i,
  /electric|internet|wi-?fi|broadband/i,
  /software|\bit expenses|hosting/i,
  /bank charges|bank fee|enach/i,
  /market|advertis|promotion/i,
];
const cents = (n) => new Decimal(n || 0).mul(100).round().toNumber();
const money = (n) => new Decimal(n).div(100).toFixed(2);
function validDate(value) {
  if (
    !/^\d{4}-\d\d-\d\d$/.test(value) ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString().slice(0, 10) !== value
  )
    throw new Error('Invalid report date');
  return value;
}

// One receipt pool per branch, loan and cash date. Summary lines describe the split,
// never a second receipt. Settlement allocations supersede legacy schedule lines.
async function collections(db, range) {
  const where = (date) => date + ' BETWEEN ? AND ?' + range.filter.clause;
  const [rows] = await db.query(
    `
    WITH receipts AS (
      SELECT Branch_ID,loan_id,payment_date d,
        SUM(CASE WHEN Remarks='SETTLE' THEN payment_amt-IFNULL(LateFees,0) ELSE 0 END) settlement,
        SUM(CASE WHEN PaymentType='Late Fees' OR Remarks='LATE FEE PAYMENT' THEN payment_amt
                 WHEN Remarks='SETTLE' THEN IFNULL(LateFees,0)
                 WHEN Remarks='INDIV' OR Remarks IS NULL THEN GREATEST(IFNULL(LateFee,0),IFNULL(LateFees,0)) ELSE 0 END) late,
        SUM(CASE WHEN PaymentType='OverDue Interest' OR Remarks='OVERDUE INTEREST' THEN payment_amt ELSE 0 END) overdue,
        SUM(CASE WHEN IFNULL(PaymentType,'')='' AND (Remarks='INDIV' OR Remarks IS NULL OR Remarks='')
          THEN payment_amt-GREATEST(IFNULL(LateFee,0),IFNULL(LateFees,0)) ELSE 0 END) regular
      FROM payment_det WHERE ${where('payment_date')} GROUP BY Branch_ID,loan_id,payment_date
    ), splits AS (
      SELECT Branch_ID COLLATE utf8mb4_general_ci bid,loan_id,paDate d,
        SUM(paid) applied,
        SUM(CASE WHEN Total>0 THEN ROUND(LEAST(paid,Total)*GREATEST(IFNULL(Interest,0),0)/Total,2) ELSE 0 END) interestAmt,
        SUM(CASE WHEN Total>0 THEN ROUND(LEAST(paid,Total)*GREATEST(IFNULL(Princepal,0),0)/Total,2) ELSE 0 END) principalAmt,
        SUM(GREATEST(IFNULL(Bouncingcharge,0),0)) bounce
      FROM loancardsummary WHERE ${where('paDate')} AND paid>0
        AND IFNULL(Remark,'') NOT IN ('Extra Payment','Late Fees','OverDue Interest')
      GROUP BY bid,loan_id,paDate
    ), closed AS (
      SELECT Branch_ID,loan_id,date d,SUM(PaidPrincipal) principalAmt,SUM(PaidIntrest) interestAmt
      FROM client_settled WHERE ${where('date')} GROUP BY Branch_ID,loan_id,date
    )
    SELECT r.Branch_ID bid,DATE_FORMAT(r.d,'%Y-%m-%d') dayKey,r.regular,r.settlement,r.late,r.overdue,
      s.applied,s.principalAmt,s.interestAmt,s.bounce,c.principalAmt closedPrincipal,c.interestAmt closedInterest
    FROM receipts r LEFT JOIN splits s ON s.bid=r.Branch_ID AND s.loan_id=r.loan_id AND s.d=r.d
    LEFT JOIN closed c ON c.Branch_ID=r.Branch_ID AND c.loan_id=r.loan_id AND c.d=r.d`,
    [...range.args, ...range.args, ...range.args],
  );
  return rows;
}

function splitCash(r) {
  const settled = cents(r.settlement);
  const explicit = cents(r.closedInterest) + cents(r.closedPrincipal);
  const hasSplit = settled > 0 && explicit > 0 && explicit <= settled;
  const available = cents(r.regular) + (hasSplit ? 0 : settled);
  const applied = cents(r.applied);
  let principal = 0,
    interest = 0,
    bounce = 0;
  // Never estimate a split for an unmatched payment or use the mandate limit.
  if (available > 0 && applied === available) {
    bounce = Math.min(available, cents(r.bounce));
    interest = Math.min(available - bounce, cents(r.interestAmt));
    const remainder = available - bounce - interest;
    principal = Math.min(remainder, cents(r.principalAmt));
    if (remainder - principal <= 1) principal = remainder;
  }
  const unresolved = available - interest - principal - bounce + (hasSplit ? settled - explicit : 0);
  if (hasSplit) {
    principal += cents(r.closedPrincipal);
    interest += cents(r.closedInterest);
  }
  return { principal, interest, bounce, unresolved };
}

function classifyVoucher(row) {
  const head = row.head.trim();
  if (/^(emi collection|loan expenses|loan charges|cash|bank|fund rec|fund tran)/i.test(head)) return null;
  if (
    /^other$/i.test(head) &&
    /^(fund\b|.*\bto\b.*bank|.*loan (close|return|repayment))/i.test(row.memo.trim())
  )
    return null;
  const isIncome = /income/i.test(row.grp);
  const isExpense = /expense|travell?ing/i.test(row.grp);
  if (!isIncome && !isExpense) return null;
  const memo = /^other$/i.test(head) ? row.memo : '';
  const index = /office rent/i.test(memo)
    ? 1
    : /debit card charges/i.test(memo)
      ? 6
      : /office|stationery|cleaning|water bottle/i.test(memo)
        ? 3
        : expenseRules.findIndex((pattern) => pattern.test(head));
  const category = isIncome
    ? /processing/i.test(head)
      ? income[1]
      : /late fee/i.test(head)
        ? income[2]
        : /bounce/i.test(head)
          ? income[3]
          : income[4]
    : expense[index] || expense[8];
  return { category, value: cents(row.amount) * (row.receipt === isIncome ? 1 : -1) };
}

async function loadSources(db, range, post) {
  const rows = await collections(db, range);
  for (const row of rows) {
    const split = splitCash(row);
    post(row, 'Principal recovery', 'EMI principal', split.principal);
    post(row, income[0], 'EMI interest', split.interest);
    post(row, income[0], 'Overdue interest', cents(row.overdue));
    post(row, income[2], 'Late fees', cents(row.late));
    post(row, income[3], 'Bounce charges', split.bounce);
    post(row, 'Review', 'Unallocated receipts', split.unresolved);
  }
  // Use only deductions actually withheld from a disbursed loan. Loan Charges
  // vouchers mirror these fees and are excluded from the voucher stream.
  const [fees] = await db.query(
    `
    SELECT p.Branch_ID bid,DATE_FORMAT(p.Disb_Date,'%Y-%m-%d') dayKey,
      SUM(LEAST(deduction,processing)) processing,
      SUM(LEAST(GREATEST(deduction-processing,0),docs)) docs
    FROM (
      SELECT a.Branch_ID,a.Disb_Date,GREATEST(m.Prod_Amo-m.DisbursmentAmt,0) deduction,
        GREATEST(IFNULL(m.procesfee,0),0) processing,GREATEST(IFNULL(m.Documentcharge,0),0) docs
      FROM purchase_details a JOIN memberdetails m ON m.ID=(SELECT MIN(x.ID) FROM memberdetails x
        WHERE x.appNo=a.appNo AND x.Member_Id=a.Member_id)
      WHERE a.Disb_Date BETWEEN ? AND ? AND m.DisbursmentAmt>0${buildBranchInClause('a.Branch_ID', range.ids).clause}
    ) p GROUP BY p.Branch_ID,p.Disb_Date`,
    range.args,
  );
  for (const row of fees) {
    post(row, income[1], 'Processing deducted', cents(row.processing));
    post(row, income[4], 'Documentation deducted', cents(row.docs));
  }
  const [heads] = await db.query(
    `SELECT DISTINCT h.Branch_ID bid,h.account_code code,TRIM(h.account_name) head,g.group_name grp
    FROM accounts_head h JOIN accounts_group g ON g.group_code=h.group_code
    WHERE g.close_to LIKE '%P/L%'${buildBranchInClause('h.Branch_ID', range.ids).clause}`,
    range.filter.params,
  );
  const key = (row) => [row.bid, row.code, row.head.trim().toLowerCase()].join('|');
  const groups = new Map(heads.map((row) => [key(row), row.grp]));
  for (const table of ['cash_receipt', 'bank_receipt', 'cash_payment', 'bank_payment']) {
    const [vouchers] = await db.query(
      `SELECT BranchID bid,DATE_FORMAT(date1,'%Y-%m-%d') dayKey,
      account_code code,TRIM(IFNULL(account_name,'')) head,
      CASE WHEN TRIM(account_name)='Other' THEN IFNULL(narration,'') ELSE '' END memo,SUM(amount) amount
      FROM ${table}_voucher WHERE date1 BETWEEN ? AND ?${buildBranchInClause('BranchID', range.ids).clause}
      AND account_name NOT IN ('Emi Collection','Loan Expenses','Loan Charges')
      GROUP BY BranchID,date1,account_code,head,memo`,
      range.args,
    );
    for (const row of vouchers) {
      const grp = groups.get(key(row));
      if (!grp) continue;
      const entry = classifyVoucher({ ...row, grp, receipt: table.endsWith('receipt') });
      if (entry) post(row, entry.category, row.head, entry.value);
    }
  }
}

function total() {
  return { income: 0, expenses: 0, principal: 0, review: 0 };
}
function finish(t) {
  const net = t.income - t.expenses;
  return {
    totalIncome: money(t.income),
    totalExpenses: money(t.expenses),
    netProfit: money(net),
    principal: money(t.principal),
    unallocated: money(t.review),
    margin: t.income > 0 ? ((100 * net) / t.income).toFixed(2) : null,
  };
}

async function getCashProfitLoss({ fromDate, toDate, branchId = 'All', username }) {
  if (!username) throw new Error('Sign in required');
  const today = getIstNowParts(new Date()).isoDate;
  const from = validDate(fromDate || today),
    to = validDate(toDate || today);
  if (from > to) throw new Error('From date must be on or before To date');
  const start = new Date(from.slice(0, 7) + '-01T00:00:00Z');
  start.setUTCDate(0);
  const previousTo = start.toISOString().slice(0, 10);
  const previousFrom = previousTo.slice(0, 7) + '-01';
  const scope = await resolveCallerBranchScope(username, branchId, { defaultToFirst: false });
  const branches = new Map(
    scope.branches
      .filter((b) => !scope.branchFilterIds || scope.branchFilterIds.includes(String(b.Branch_ID)))
      .map((b) => [String(b.Branch_ID), { name: b.Branch, ...total() }]),
  );
  if (!branches.size || (branchId !== 'All' && !branches.has(String(branchId))))
    throw new Error('Branch unavailable');
  const ids = [...branches.keys()];
  const filter = buildBranchInClause('Branch_ID', ids);
  const overall = total(),
    previous = total(),
    monthly = new Map(),
    categories = new Map(),
    ledger = new Map();
  for (
    let d = new Date(from.slice(0, 7) + '-01');
    d.toISOString().slice(0, 7) <= to.slice(0, 7);
    d.setUTCMonth(d.getUTCMonth() + 1)
  ) {
    monthly.set(d.toISOString().slice(0, 7), total());
  }
  function post(row, category, head, value) {
    if (!value) return;
    const field = income.includes(category)
      ? 'income'
      : expense.includes(category)
        ? 'expenses'
        : category === 'Review'
          ? 'review'
          : 'principal';
    const date = row.dayKey;
    if (date < from) {
      if (date <= previousTo) previous[field] += value;
      return;
    }
    const branch = branches.get(String(row.bid));
    for (const t of [overall, branch, monthly.get(date.slice(0, 7))]) t[field] += value;
    categories.set(category, (categories.get(category) || 0) + value);
    const key = [date, row.bid, category, head].join('|');
    if (!ledger.has(key)) ledger.set(key, { date, branch: branch.name, category, head, field, value: 0 });
    ledger.get(key).value += value;
  }
  const db = await pool.getConnection();
  try {
    await db.query('START TRANSACTION READ ONLY, WITH CONSISTENT SNAPSHOT');
    await loadSources(db, { ids, filter, args: [previousFrom, to, ...filter.params] }, post);
  } finally {
    try {
      await db.rollback();
    } finally {
      db.release();
    }
  }
  const details = (list) =>
    list.map((particular) => ({ particular, amount: money(categories.get(particular) || 0) }));
  return {
    from,
    to,
    previousFrom,
    previousTo,
    previous: finish(previous),
    ...finish(overall),
    isProfit: overall.income >= overall.expenses,
    incomes: details(income),
    expenses: details(expense),
    branches: [...branches].map(([id, t]) => ({ id, name: t.name, ...finish(t) })),
    months: [...monthly].map(([name, t]) => ({ name, ...finish(t) })),
    ledger: [...ledger.values()]
      .sort((a, b) => b.date.localeCompare(a.date) || a.branch.localeCompare(b.branch))
      .map(({ value, ...r }) => ({ ...r, amount: money(value) })),
  };
}
module.exports = { getCashProfitLoss, splitCash, classifyVoucher };
