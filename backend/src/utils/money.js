'use strict';

const Decimal = require('decimal.js');

// Default C# Math.Round(decimal, digits) uses MidpointRounding.ToEven (banker's rounding)
Decimal.set({
  precision: 28,
  rounding: Decimal.ROUND_HALF_EVEN,
});

/**
 * Safely parse string/Decimal/null/DB value into Decimal without floating-point coercion.
 * Matches C# SafeDecimal behavior (blank/null/invalid -> 0).
 */
function safeDecimal(val) {
  if (val === null || val === undefined) {
    return new Decimal(0);
  }
  const str = String(val).trim();
  if (!str) {
    return new Decimal(0);
  }
  try {
    return new Decimal(str);
  } catch {
    return new Decimal(0);
  }
}

/**
 * Round with C# default MidpointRounding.ToEven (ROUND_HALF_EVEN).
 */
function roundToEven(val, decimals = 2) {
  return safeDecimal(val).toDecimalPlaces(decimals, Decimal.ROUND_HALF_EVEN);
}

/**
 * Round with C# MidpointRounding.AwayFromZero (ROUND_HALF_UP).
 */
function roundAwayFromZero(val, decimals = 2) {
  return safeDecimal(val).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP);
}

/**
 * Format Decimal to fixed decimal places string using banker's rounding unless specified.
 */
function formatMoney(val, decimals = 2, awayFromZero = false) {
  const rounded = awayFromZero ? roundAwayFromZero(val, decimals) : roundToEven(val, decimals);
  return rounded.toFixed(decimals);
}

/**
 * Format with commas like C# .ToString("N2").
 */
function formatCommaMoney(val, decimals = 2) {
  const fixed = formatMoney(val, decimals);
  const [intPart, fracPart] = fixed.split('.');
  const withCommas = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return fracPart !== undefined ? `${withCommas}.${fracPart}` : withCommas;
}

function sumDecimals(values) {
  return values.reduce((acc, item) => acc.plus(safeDecimal(item)), new Decimal(0));
}

module.exports = {
  Decimal,
  safeDecimal,
  roundToEven,
  roundAwayFromZero,
  formatMoney,
  formatCommaMoney,
  sumDecimals,
};
