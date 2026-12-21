const IST_DATE_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function formatDateIst(dateInput = new Date()) {
  if (!dateInput) return '';
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  return IST_DATE_FMT.format(d);
}

export function istToday() {
  return formatDateIst(new Date());
}

export function addCalendarDaysToIso(isoDate, deltaDays) {
  const [y, m, d] = String(isoDate || istToday()).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + Number(deltaDays || 0))).toISOString().slice(0, 10);
}

export function addCalendarMonthsToIso(isoDate, monthsToAdd = 1) {
  const [y, m, d] = String(isoDate || istToday()).split('-').map(Number);
  const target = new Date(Date.UTC(y, (m - 1) + Number(monthsToAdd || 0), d));
  const expectedMonth = (((m - 1) + Number(monthsToAdd || 0)) % 12 + 12) % 12;
  if (target.getUTCMonth() !== expectedMonth) {
    target.setUTCDate(0);
  }
  return target.toISOString().slice(0, 10);
}
