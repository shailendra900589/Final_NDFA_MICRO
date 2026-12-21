'use strict';
const Decimal = require('decimal.js');

// Legacy instalments may already include the fee in Interest. The final
// instalment can also carry a nominal fee without actually billing it.
module.exports = function loanCardInterest(row) {
  const base = new Decimal(row.Interest || 0);
  const charge = new Decimal(row.CollectionCharge || 0);
  const gap = new Decimal(row.Total || 0).minus(row.Princepal || 0).minus(base);
  const difference = gap.minus(charge).abs();
  const separate = charge.gt(0) && difference.lte('0.01') && difference.lt(gap.abs());
  return {
    Interest: (separate ? base.plus(charge) : base).toFixed(2),
    RecordedInterest: base.toFixed(2),
    AddedCollectionCharge: separate ? charge.toFixed(2) : '0.00',
  };
};
