'use strict';

const Decimal = require('decimal.js');

function roundHalfEven(val, dp = 2) {
  return new Decimal(val || 0).toDecimalPlaces(dp, Decimal.ROUND_HALF_EVEN);
}

function addMonthsCSharp(dateObj, months) {
  const d = new Date(dateObj.getTime());
  const day = d.getDate();
  d.setMonth(d.getMonth() + months);
  if (d.getDate() < day) {
    d.setDate(0);
  }
  return d;
}

function toIsoDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Replicates MemberRegistration.cs L1340-1578, L4470-4555, L4720-4962, L7086-7175 exact loan fee & EMI formulas.
 */
function calculateLoanSummary({
  fixi = false,
  loanAmount = 0,
  intrestMethod = 'Flat',
  insMode = 'Monthly',
  timePeriod = 12,
  tpDuration = 'Monthly',
  rateOfInt = 0,
  procRate = 0,
  gstRate = 0,
  docRate = 0,
  insuranceAmt = 0,
  legalCharge = 0,
  collectionPer = 0,
  annualIntRate = null,
  procFeeOverride = null,
  docChargeOverride = null,
  gstOverride = null,
  interestOverride = null,
  roundOffAmount = null,
}) {
  const amt = new Decimal(loanAmount || 0);
  const pf = procFeeOverride !== null && procFeeOverride !== undefined && procFeeOverride !== ''
    ? new Decimal(procFeeOverride)
    : amt.times(new Decimal(procRate || 0).div(100));
  // Plan document rates are gross. Manual disbursement overrides are separate net fields.
  const rate = new Decimal(gstRate || 0);
  if (!rate.isFinite() || rate.isNegative()) throw new Error('Invalid document GST rate.');
  const grossDoc = roundHalfEven(amt.times(docRate || 0).div(100));
  const manualDoc = docChargeOverride != null && docChargeOverride !== '';
  const doc = manualDoc ? roundHalfEven(docChargeOverride)
    : roundHalfEven(grossDoc.times(100).div(rate.plus(100)));
  const gst = gstOverride != null && gstOverride !== '' ? roundHalfEven(gstOverride)
    : manualDoc ? roundHalfEven(doc.times(rate).div(100)) : grossDoc.minus(doc);
  const ins = new Decimal(insuranceAmt || 0);
  const legal = new Decimal(legalCharge || 0);
  const disbAmt = amt.minus(roundHalfEven(pf).plus(ins).plus(doc).plus(legal).plus(gst));

  const ten = Number(timePeriod || 0);
  const methodLower = String(intrestMethod || 'Flat').toLowerCase();
  const modeLower = String(insMode || 'Monthly').toLowerCase();
  const roi = new Decimal(rateOfInt || 0);
  const collRate = new Decimal(collectionPer || 0);
  const baseAnnRate = annualIntRate !== null && annualIntRate !== undefined
    ? new Decimal(annualIntRate)
    : roi.minus(collRate);

  let noOfIns = 0;
  let periodsPerYear = 12;
  if (modeLower === 'weekly') {
    periodsPerYear = methodLower === 'flat' ? 48 : 52;
    if (tpDuration === 'Annually') noOfIns = ten * 52;
    else if (tpDuration === 'Weekly') noOfIns = Math.round(ten);
    else noOfIns = Math.round(ten * 4);
  } else if (modeLower === 'semi-monthly') {
    periodsPerYear = 24;
    noOfIns = tpDuration === 'Annually' ? ten * 24 : ten * 2;
  } else if (modeLower === 'monthly') {
    periodsPerYear = 12;
    noOfIns = tpDuration === 'Annually' ? ten * 12 : ten;
  } else if (modeLower === 'daily') {
    periodsPerYear = methodLower === 'interest' ? 365 : 360;
    if (tpDuration === 'Annually') noOfIns = ten * periodsPerYear;
    else if (tpDuration === 'Monthly') noOfIns = ten * 30;
    else if (tpDuration === 'Weekly') noOfIns = ten * 7;
    else noOfIns = ten;
  } else if (modeLower === 'biweekly') {
    periodsPerYear = 30;
    noOfIns = tpDuration === 'Annually' ? ten * 30 : ten * 2;
  }

  let interestAmt = new Decimal(0);
  let collectionCharge = new Decimal(0);
  let totalReturn = new Decimal(0);
  let denomAmount = new Decimal(0);

  if (methodLower === 'reducing' && noOfIns > 0) {
    const r = roi.div(periodsPerYear).div(100).toNumber();
    const p = amt.toNumber();
    const emiRaw = r === 0 ? p / noOfIns : p * ((r * Math.pow(1 + r, noOfIns)) / (Math.pow(1 + r, noOfIns) - 1));
    const emiRounded0 = roundHalfEven(emiRaw, 0);
    const totalRet = emiRounded0.times(noOfIns);
    interestAmt = roundHalfEven(totalRet.minus(amt), 0);
    totalReturn = totalRet;
    denomAmount = roundHalfEven(emiRaw, 2);
  } else if (methodLower === 'interest') {
    // Fixed Loan / CalculateEMIInrest: EMI covers (interest + collectionCharge); principal separate
    interestAmt = amt.times(roi).div(100).div(periodsPerYear).times(noOfIns);
    collectionCharge = amt.times(collRate).div(100).div(periodsPerYear).times(noOfIns);
    const intOnlySum = interestAmt.plus(collectionCharge);
    totalReturn = amt.plus(interestAmt).plus(collectionCharge);
    const divisor = noOfIns > 0 ? noOfIns : 1;
    denomAmount = roundHalfEven(intOnlySum.div(divisor), 2);
  } else {
    // Flat mode (CalculateEMI)
    interestAmt = amt.times(baseAnnRate).div(100).div(periodsPerYear).times(noOfIns);
    collectionCharge = amt.times(collRate).div(100).div(periodsPerYear).times(noOfIns);
    totalReturn = amt.plus(interestAmt).plus(collectionCharge);
    const divisor = noOfIns > 0 ? noOfIns : 1;
    denomAmount = roundHalfEven(totalReturn.div(divisor), 2);
  }

  if (interestOverride !== null && interestOverride !== undefined && interestOverride !== '' && noOfIns > 0) {
    interestAmt = new Decimal(interestOverride);
    totalReturn = methodLower === 'interest'
      ? amt.plus(interestAmt).plus(collectionCharge)
      : amt.plus(interestAmt).plus(collectionCharge);
    const divisor = noOfIns > 0 ? noOfIns : 1;
    denomAmount = methodLower === 'interest'
      ? roundHalfEven(interestAmt.plus(collectionCharge).div(divisor), 2)
      : roundHalfEven(totalReturn.div(divisor), 2);
  }

  const originalEMI = denomAmount.toFixed(2);
  const originalInterest = roundHalfEven(interestAmt, 2).toFixed(2);
  const originalTotalReturn = roundHalfEven(totalReturn, 2).toFixed(2);
  const originalNoOfInstallments = noOfIns;

  // Replicate txtRoundOff_TextChanged (MemberRegistration.cs L7121-7169)
  const roundVal = roundOffAmount !== null && roundOffAmount !== undefined && roundOffAmount !== ''
    ? new Decimal(roundOffAmount)
    : null;
  if (roundVal && roundVal.gt(0) && noOfIns > 0 && roundVal.gte(denomAmount)) {
    const extraTotal = roundVal.minus(denomAmount).times(noOfIns);
    interestAmt = roundHalfEven(interestAmt, 2).plus(extraTotal);
    totalReturn = roundHalfEven(totalReturn, 2).plus(extraTotal);
    denomAmount = roundVal;
  }

  if (fixi) denomAmount = require('./fixiLoan').fixiInstallment(amt,roi,insMode);
  const loanPlanPeriod = tpDuration === 'Annually' ? ten * 12 : ten;

  return {
    processFee: roundHalfEven(pf, 2).toFixed(2),
    documentationCharge: roundHalfEven(doc, 2).toFixed(2),
    gstAmount: roundHalfEven(gst, 2).toFixed(2),
    insuranceFee: roundHalfEven(ins, 2).toFixed(2),
    legalCharge: roundHalfEven(legal, 2).toFixed(2),
    disbursementAmt: roundHalfEven(disbAmt, 2).toFixed(2),
    interestAmt: roundHalfEven(interestAmt, 2).toFixed(2),
    collectionCharge: roundHalfEven(collectionCharge, 2).toFixed(2),
    totalReturn: roundHalfEven(totalReturn, 2).toFixed(2),
    noOfIns: String(noOfIns),
    denomAmount: roundHalfEven(denomAmount, 2).toFixed(2),
    loanPlanPeriod: String(loanPlanPeriod),
    originalEMI,
    originalInterest,
    originalNoOfInstallments: String(originalNoOfInstallments),
    originalTotalReturn,
  };
}

/**
 * Exact C# Flat & Reducing schedule builder (PlanPurchase.cs L735-827 & L1885-1969).
 */
function generateLoanCardRows({
  prodAmo,
  interestAmt,
  collectionCharge = 0,
  interestCharge = 0,
  denomAmount,
  rateOfInt = 0,
  noOfIns,
  insMode = 'Monthly',
  intrestMethod = 'Flat',
  loanStartDateIso,
}) {
  const totalPrincipal = roundHalfEven(prodAmo, 2);
  const totalInt = roundHalfEven(interestAmt, 2);
  const totalColl = roundHalfEven(collectionCharge, 2);
  const totalIntChg = roundHalfEven(interestCharge, 2);
  const emi = roundHalfEven(denomAmount, 2);
  const n = Math.max(1, Number(noOfIns || 1));

  let curDate = loanStartDateIso ? new Date(`${loanStartDateIso}T00:00:00`) : new Date();
  if (Number.isNaN(curDate.getTime())) curDate = new Date();

  const advanceDate = (d) => {
    const mode = String(insMode || '').toLowerCase();
    if (mode === 'daily') return new Date(d.getTime() + 86400000);
    if (mode === 'weekly') return new Date(d.getTime() + 7 * 86400000);
    if (mode === 'monthly') return addMonthsCSharp(d, 1);
    if (mode === 'semi-monthly') return new Date(d.getTime() + 15 * 86400000);
    if (mode === 'biweekly') return new Date(d.getTime() + 14 * 86400000);
    return addMonthsCSharp(d, 1);
  };

  const rows = [];

  if (String(intrestMethod).toLowerCase() === 'reducing') {
    let perYear = 12;
    const modeLower = String(insMode || '').toLowerCase();
    if (modeLower === 'daily') perYear = 360;
    else if (modeLower === 'semi-monthly') perYear = 24;
    else if (modeLower === 'weekly') perYear = 52;
    else if (modeLower === 'biweekly') perYear = 30;

    const ratePerInst = new Decimal(rateOfInt || 0).div(perYear).div(100);
    let begBal = totalPrincipal;
    let accumPrin = new Decimal(0);

    for (let i = 1; i <= n; i += 1) {
      let intPart = roundHalfEven(begBal.times(ratePerInst), 2);
      let prinPart;
      let totalPart;
      let outBal;

      if (i === n) {
        prinPart = totalPrincipal.minus(accumPrin);
        intPart = roundHalfEven(begBal.times(ratePerInst), 2);
        outBal = new Decimal(0);
        totalPart = prinPart.plus(intPart);
      } else {
        prinPart = roundHalfEven(emi.minus(intPart), 2);
        if (n === 1) {
          prinPart = begBal;
          intPart = emi.minus(prinPart);
        }
        outBal = roundHalfEven(begBal.minus(prinPart), 2);
        accumPrin = accumPrin.plus(prinPart);
        totalPart = emi;
      }

      rows.push({
        sNo: i,
        princepal: prinPart.toFixed(2),
        interest: intPart.toFixed(2),
        total: totalPart.toFixed(2),
        insDate: toIsoDate(curDate),
        collectionCharge: '0.00',
        intrestCharge: '0.00',
        pricipalBegining: begBal.toFixed(2),
        pricipalOutstanding: outBal.toFixed(2),
      });

      begBal = outBal;
      curDate = advanceDate(curDate);
    }
    return rows;
  }

  // Flat / Interest schedule (PlanPurchase.cs L756-813)
  const avgPrin = roundHalfEven(totalPrincipal.div(n), 2);
  const avgInt = roundHalfEven(totalInt.div(n), 2);
  const avgColl = roundHalfEven(totalColl.div(n), 2);
  const avgIntChg = roundHalfEven(totalIntChg.div(n), 2);

  // A flat EMI already contains its collection fee. Reconcile the final
  // instalment to the signed amounts, carrying paise from earlier EMIs.
  const flatFee = String(intrestMethod).toLowerCase() === 'flat' && totalColl.gt(0);
  const scheduledReturn = totalPrincipal.plus(totalInt).plus(totalColl);
  const finalTotal = scheduledReturn.minus(emi.times(n - 1));
  if (flatFee && finalTotal.lte(0)) throw new Error('Invalid EMI for flat loan total');

  let sumPrin = new Decimal(0);
  let sumInt = new Decimal(0);

  for (let i = 1; i <= n; i += 1) {
    let prinPart = i === 1 && n === 1 ? totalPrincipal : avgPrin;
    let intPart = i === 1 && n === 1 ? totalInt : avgInt;
    let totalPart = i === 1 && n === 1 ? prinPart.plus(intPart) : emi;

    if (i > 1 && i === n) {
      prinPart = totalPrincipal.minus(sumPrin);
      intPart = totalInt.minus(sumInt);
      totalPart = prinPart.plus(intPart);
    } else {
      sumPrin = sumPrin.plus(prinPart);
      sumInt = sumInt.plus(intPart);
    }

    if (flatFee && i === n) totalPart = finalTotal;
    const feePart = flatFee ? totalPart.minus(prinPart).minus(intPart) : avgColl;
    if (flatFee && feePart.lt(0)) throw new Error('EMI does not cover principal and interest');

    rows.push({
      sNo: i,
      princepal: prinPart.toFixed(2),
      interest: intPart.toFixed(2),
      total: totalPart.toFixed(2),
      insDate: toIsoDate(curDate),
      collectionCharge: feePart.toFixed(2),
      intrestCharge: avgIntChg.toFixed(2),
      pricipalBegining: '0.00',
      pricipalOutstanding: '0.00',
    });
    curDate = advanceDate(curDate);
  }

  return rows;
}

function numberToWords(num) {
  const n = Math.floor(Math.abs(Number(num || 0)));
  if (n === 0) return 'Zero';
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
    'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const below1000 = (x) => {
    if (x === 0) return '';
    if (x < 20) return `${ones[x]} `;
    if (x < 100) return `${tens[Math.floor(x / 10)]} ${ones[x % 10]} `;
    return `${ones[Math.floor(x / 100)]} Hundred ${below1000(x % 100)}`;
  };

  let out = '';
  const crore = Math.floor(n / 10000000);
  const lakh = Math.floor((n % 10000000) / 100000);
  const thousand = Math.floor((n % 100000) / 1000);
  const rem = n % 1000;
  if (crore) out += `${below1000(crore)}Crore `;
  if (lakh) out += `${below1000(lakh)}Lakh `;
  if (thousand) out += `${below1000(thousand)}Thousand `;
  if (rem) out += below1000(rem);
  return `${out.replace(/\s+/g, ' ').trim()} Only`;
}

module.exports = {
  calculateLoanSummary,
  generateLoanCardRows,
  numberToWords,
};
