'use strict';
const Decimal = require('decimal.js');

// Reconcile the displayed amortisation only. Original receipts and charges
// remain historical facts, including for closed and settled loans.
module.exports = function reconcileCardPrincipal(rows, terms) {
  const n = rows.length;
  if (n < 2 || n !== Number(terms.NoOfInst) ||
      String(terms.IntrestMethod).trim().toLowerCase() !== 'flat') return null;
  const principal = new Decimal(terms.Prod_Amo || 0);
  const regular = new Decimal(rows[0].Princepal);
  // Restrict this to old schedules that repeated a rounded share all the
  // way through. Skip irregular, incomplete and already reconciled plans.
  if (!principal.gt(0) || !regular.gt(0) ||
      regular.times(n).minus(principal).abs().gt(new Decimal('0.005').times(n)) ||
      !rows.every((r,i) => Number(r.sNo) === i+1 && regular.eq(r.Princepal))) return null;

  const last = rows[n-1];
  const remaining = principal.minus(regular.times(n-1));
  const delta = remaining.minus(regular);
  if (delta.isZero() || remaining.lt(0)) return null;

  // Only adjust a balanced instalment. Never infer fees from an unexplained gap.
  if (!regular.plus(last.Interest).eq(last.Total)) return null;
  const interest = new Decimal(last.Total).minus(remaining);
  const recorded = interest.minus(last.AddedCollectionCharge || 0);
  if (recorded.lt(0)) return null;
  last.Princepal = remaining.toFixed(2);
  last.Interest = interest.toFixed(2);
  last.RecordedInterest = recorded.toFixed(2);
  last.PrincipalRounding = delta.toFixed(2);
  return [ 'FINAL EMI PRINCIPAL', last.Princepal, 'ROUNDING INCLUDED',
    (delta.gt(0) ? '+' : '') + last.PrincipalRounding, 'FINAL EMI TOTAL', last.Total ];
};
