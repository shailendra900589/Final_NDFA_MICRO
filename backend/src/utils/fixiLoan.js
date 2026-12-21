'use strict';
const Decimal = require('decimal.js');

// Calendar anniversaries are anchored to disbursement (Jan 31 -> Feb 28 -> Mar 31).
function months(start, end) {
  if (!end || end < start) throw new Error('Payment date precedes disbursement.');
  const [y,m,d] = start.split('-').map(Number);
  const [yy,mm,dd] = end.split('-').map(Number);
  return (yy-y)*12 + mm-m - Number(dd < Math.min(d,new Date(Date.UTC(yy,mm,0)).getUTCDate()));
}

function fixiInstallment(amount, annualRate, mode) {
  const periods = { Daily:365, Weekly:52, Monthly:12 }[mode];
  if (!Number.isInteger(periods)) throw new Error('Invalid Fixi Loan frequency.');
  return new Decimal(amount).times(annualRate || 0).div(100).div(periods).toDecimalPlaces(2,Decimal.ROUND_HALF_UP);
}

function quoteFixi(info, date, type, input, interestPayment, schedule) {
  let balance = new Decimal(info.originalAmount);
  let due = new Decimal(0);
  let periods = 0;
  let last = info.regDateIso;
  const rate = new Decimal(info.ROI).div(100);
  let installment;
  function accrue(day) {
    if (day < last) throw new Error('Payment date must not precede the last posted receipt.');
    const annual = info.InterestDuration === 'Annually';
    const mode = annual ? info.PlanMode : 'Monthly';
    const elapsed = mode === 'Monthly' ? months(info.regDateIso,day)
      : Math.floor((Date.parse(day)-Date.parse(info.regDateIso))/86400000/(mode === 'Weekly' ? 7 : 1));
    installment = annual ? fixiInstallment(balance,info.ROI,mode)
      : balance.times(rate).toDecimalPlaces(2,Decimal.ROUND_HALF_UP);
    if (schedule && installment.gt(0) && elapsed > periods)
      schedule.push({ first: periods + 1, count: elapsed - periods, installment });
    due = due.plus(installment.times(elapsed-periods));
    periods = elapsed;
    last = day;
  }
  for (const row of info.receipts) {
    accrue(row.day);
    const split = JSON.parse(row.split);
    const principal = new Decimal(split.fixiPrincipal);
    const interest = new Decimal(split.fixiInterest);
    if (principal.lt(0) || principal.gt(balance) || interest.lt(0) || interest.gt(due) || !principal.plus(interest).eq(row.amount))
      throw new Error('Fixi receipt requires reconciliation.');
    balance = balance.minus(principal);
    due = due.minus(interest);
  }
  accrue(date);
  if (!['Principal','PrincipalInterest','interest'].includes(type)) throw new Error('Invalid payment type.');
  const principal = new Decimal(type === 'interest' ? 0 : input || 0);
  if (!principal.isFinite() || principal.dp()>2 || principal.lt(0) || principal.gt(balance)) throw new Error('Invalid principal repayment.');
  let interest = type === 'Principal' ? new Decimal(0) : due;
  if (type === 'interest' && interestPayment !== undefined) {
    interest = new Decimal(interestPayment);
    if (!interest.isFinite() || interest.dp()>2 || interest.lte(0) || interest.gt(due))
      throw new Error('Invalid interest payment.');
  }
  return { interestAmount:installment.toFixed(2), loanAmount:balance.toFixed(2), due:due.toFixed(2), principal:principal.toFixed(2),
    interest:interest.toFixed(2), total:principal.plus(interest).toFixed(2),
    remaining:balance.minus(principal).toFixed(2), closed:balance.eq(principal) && due.eq(interest) };
}
module.exports = { quoteFixi, fixiInstallment };


// Allocate receipts oldest first, using the same accrual and rounding as collection.
function pendingFixi(info, date, fromDate) {
  const runs = [];
  const state = quoteFixi(info,date,'interest',0,undefined,runs);
  const mode = info.InterestDuration === 'Annually' ? info.PlanMode : 'Monthly';
  function dueDate(n) {
    const d = new Date(info.regDateIso);
    if (mode === 'Monthly') {
      const day = d.getUTCDate();
      d.setUTCMonth(d.getUTCMonth()+n+1,0);
      d.setUTCDate(Math.min(day,d.getUTCDate()));
    } else d.setUTCDate(d.getUTCDate()+n*(mode === 'Weekly' ? 7 : 1));
    return d.toISOString().slice(0,10);
  }
  let remaining = new Decimal(state.due);
  let amount = new Decimal(0), count = 0, first = null;
  for (const run of runs.reverse()) {
    if (remaining.isZero()) break;
    const unpaid = Decimal.min(remaining,run.installment.times(run.count));
    const n = unpaid.div(run.installment).ceil().toNumber();
    for (let i=0; i<n; i++) {
      const day = dueDate(run.first+run.count-1-i);
      if (fromDate && day < fromDate) break;
      first = day;
      count++;
      amount = amount.plus(Decimal.min(remaining,run.installment));
      remaining = remaining.minus(Decimal.min(remaining,run.installment));
    }
    if (fromDate && dueDate(run.first)<fromDate) break;
  }
  return {PendingInst:count, FirstDueDate:first, DueAmt:amount.toFixed(2),
    aggregate:{FirstTotal:state.interestAmount,TotalUnpaidAmt:new Decimal(state.loanAmount).plus(state.due).toFixed(2),
      TotalPaid:info.receipts.reduce((sum,r)=>sum.plus(r.amount),new Decimal(0)).toFixed(2)}};
}
module.exports.pendingFixi = pendingFixi;
