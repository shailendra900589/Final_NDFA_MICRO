'use strict';

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Return current date/time parts anchored strictly to Asia/Kolkata (+05:30).
 */
function getIstNowParts(baseDate = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const map = {};
  for (const part of fmt.formatToParts(baseDate)) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
  }
  const hour24 = Number(map.hour === '24' ? '0' : map.hour);
  const minuteNum = Number(map.minute);
  const ampm = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const monthIdx = Number(map.month) - 1;
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    yyyy: map.year,
    mm: map.month,
    dd: map.day,
    mmm: MONTHS_SHORT[monthIdx],
    hour24,
    minute: minuteNum,
    ampmTime: `${hour12}:${String(minuteNum).padStart(2, '0')}${ampm}`,
    isoDate: `${map.year}-${map.month}-${map.day}`,
    ddMmYyyyDash: `${map.day}-${map.month}-${map.year}`,
    ddMmYyyySlash: `${map.day}/${map.month}/${map.year}`,
    ddMmmYyyyDash: `${map.day}-${MONTHS_SHORT[monthIdx]}-${map.year}`,
    ddMmmYyyySpaceUpper: `${map.day} ${MONTHS_SHORT[monthIdx].toUpperCase()} ${map.year}`,
  };
}

/**
 * Matches C# UserAdministration/ChangePassword header clock: "10-Dec-2026 7:30PM"
 */
function getHeaderClockDash(baseDate = new Date()) {
  const p = getIstNowParts(baseDate);
  return `${p.ddMmmYyyyDash} ${p.ampmTime}`;
}

/**
 * Matches C# _Default.cs header clock: "10 DEC 2026 7:30PM"
 */
function getDashboardClockUpper(baseDate = new Date()) {
  const p = getIstNowParts(baseDate);
  return `${p.ddMmmYyyySpaceUpper} ${p.ampmTime}`;
}

/**
 * Parse date strings in C# _Default.cs accepted formats:
 * "dd-MM-yyyy", "dd/MMM/yyyy", "yyyy-MM-dd", "dd/MM/yyyy"
 * Returns normalized { isoDate: 'YYYY-MM-DD', sqlMmmDate: 'DD/MMM/YYYY' } or null.
 */
function parseFlexibleDate(input) {
  if (!input) return null;
  const raw = String(input).trim();
  if (!raw) return null;

  // yyyy-MM-dd
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (m) {
    const [, y, mo, d] = m;
    const mi = Number(mo) - 1;
    if (mi >= 0 && mi < 12) {
      return { isoDate: `${y}-${mo}-${d}`, ddMmYyyyDash: `${d}-${mo}-${y}`, ddMmmYyyySlash: `${d}/${MONTHS_SHORT[mi]}/${y}` };
    }
  }

  // dd-MM-yyyy or dd/MM/yyyy (accepts 1- or 2-digit day/month matching C# DateTime.Parse)
  m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(raw);
  if (m) {
    const [, rawD, rawMo, y] = m;
    const d = rawD.padStart(2, '0');
    const mo = rawMo.padStart(2, '0');
    const mi = Number(mo) - 1;
    const dn = Number(d);
    if (mi >= 0 && mi < 12 && dn >= 1 && dn <= 31) {
      return { isoDate: `${y}-${mo}-${d}`, ddMmYyyyDash: `${d}-${mo}-${y}`, ddMmmYyyySlash: `${d}/${MONTHS_SHORT[mi]}/${y}` };
    }
  }

  // dd/MMM/yyyy or dd-MMM-yyyy (accepts 1- or 2-digit day matching C# DateTime.Parse)
  m = /^(\d{1,2})[-/]([A-Za-z]{3})[-/](\d{4})$/.exec(raw);
  if (m) {
    const [, rawD, monStr, y] = m;
    const d = rawD.padStart(2, '0');
    const dn = Number(d);
    const mi = MONTHS_SHORT.findIndex((x) => x.toLowerCase() === monStr.toLowerCase());
    if (mi >= 0 && dn >= 1 && dn <= 31) {
      const mo = String(mi + 1).padStart(2, '0');
      return { isoDate: `${y}-${mo}-${d}`, ddMmYyyyDash: `${d}-${mo}-${y}`, ddMmmYyyySlash: `${d}/${MONTHS_SHORT[mi]}/${y}` };
    }
  }

  return null;
}

/**
 * Format MySQL DATETIME(3) string in IST as "YYYY-MM-DD HH:mm:ss" representing DateTime.Now.AddDays(-backDays).
 */
function computeBackAccessDateTime(backDays, baseDate = new Date()) {
  const days = Number(backDays || 0);
  const shiftedMs = baseDate.getTime() - days * 86400000;
  const p = getIstNowParts(new Date(shiftedMs));
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const timeStr = fmt.format(new Date(shiftedMs));
  return `${p.isoDate} ${timeStr}`;
}

module.exports = {
  getIstNowParts,
  getHeaderClockDash,
  getDashboardClockUpper,
  parseFlexibleDate,
  computeBackAccessDateTime,
};
