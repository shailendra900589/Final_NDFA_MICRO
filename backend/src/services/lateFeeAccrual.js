'use strict';
const Decimal = require('decimal.js');

// Both collections and the expiry report use counts grouped by date, oldest first.
module.exports = function lateFeeAccrual(schedRows, paidRows, meta) {
  const paidMap = new Map(paidRows.map((r) => [r.paDate, Number(r.cnt)]));

  const feeVal = new Decimal(Number(meta.LateFeeAmount || 0) > 0 ? meta.LateFeeAmount : (meta.LateFee || 0));
  const feeType = String(meta.LateFeeType || meta.LateFeesType || 'Flat').toLowerCase();

  let cumDue = 0;
  let cumPaid = 0;
  let pIdx = 0;
  let totalBounced = 0;
  let totalFee = new Decimal(0);

  for (const s of schedRows) {
    cumDue += Number(s.cnt);
    const paidSame = paidMap.get(s.insDate) || 0;
    while (pIdx < paidRows.length && paidRows[pIdx].paDate <= s.insDate) {
      cumPaid += Number(paidRows[pIdx].cnt);
      pIdx += 1;
    }
    if (paidSame === 0 && cumPaid < cumDue) {
      totalBounced += 1;
      if (feeVal.gt(0)) {
        if (feeType === 'percent') {
          totalFee = totalFee.plus(new Decimal(s.Total).times(feeVal).div(100).toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN));
        } else {
          totalFee = totalFee.plus(feeVal);
        }
      } else {
        totalFee = totalFee.plus(new Decimal(s.Total).lte(500) ? 290 : 390);
      }
    }
  }

  return { totalBounced, totalFee };
};
