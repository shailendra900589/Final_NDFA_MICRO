'use strict';
const Decimal = require('decimal.js');
const split = require('./loanCardInterest');

// Reconcile only uniform flat schedules with a provable excess from rounding.
// Never infer the contract from the EMI multiplied by tenure.
module.exports = function excessRounding(rows, terms) {
  const n = rows.length;
  if (n < 2 || n !== Number(terms.NoOfInst) || terms.InterestAmt == null ||
      String(terms.IntrestMethod).trim().toLowerCase() !== 'flat' ||
      Number(terms.RoundOffAmount || 0) !== 0) return null;
  const principal = new Decimal(terms.Prod_Amo || 0);
  const expected = principal.plus(terms.InterestAmt).plus(terms.Collectioncharge || 0);
  if (!principal.gt(0) || !expected.gt(principal) ||
      (Number(terms.OriginalTotalReturn) > 0 && !expected.eq(terms.OriginalTotalReturn))) return null;
  const tolerance = new Decimal('0.005').times(n);
  const emi = new Decimal(terms.DenomAmount || 0);
  if (emi.times(n).minus(expected).abs().gt(tolerance)) return null;
  const last = rows[n-1];
  if (last.Status !== 'Unpaid' || Number(last.paid || 0) || last.paDate ||
      Number(last.arrear || 0) || Number(last.ExtraAmount || 0)) return null;
  let priorTotal = new Decimal(0), priorPrincipal = new Decimal(0);
  for (const [i,r] of rows.entries()) {
    if (Number(r.sNo) !== i+1 || !r.Total || !r.Princepal ||
        new Decimal(r.Total).minus(r.Princepal).minus(split(r).Interest).abs().gt('0.01')) return null;
    if (i === n-1) break;
    if (!emi.eq(r.Total) || new Decimal(r.Princepal).times(n).minus(principal).abs().gt(tolerance)) return null;
    priorTotal = priorTotal.plus(r.Total);
    priorPrincipal = priorPrincipal.plus(r.Princepal);
  }
  const total = expected.minus(priorTotal);
  const excess = new Decimal(last.Total).minus(total);
  const remaining = principal.minus(priorPrincipal);
  const interest = total.minus(remaining);
  if (!excess.gt(0) || excess.gt(tolerance) || !remaining.gt(0) ||
      remaining.minus(last.Princepal).abs().gt(tolerance) ||
      interest.lt(split(last).AddedCollectionCharge)) return null;
  return { excess: excess.toFixed(2), total: total.toFixed(2),
    principal: remaining.toFixed(2), interest: interest.toFixed(2), expected: expected.toFixed(2) };
};
