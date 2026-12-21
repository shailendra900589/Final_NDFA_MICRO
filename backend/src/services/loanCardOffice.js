'use strict';
const clean = v => String(v ?? '').trim().toUpperCase();
const words = s => clean(s).replace(/[^\p{L}\p{M}\d]+/gu,' ').trim();

async function resolveOffice(member, lookup) {
  const saved = clean(member.PresentPostOffice);
  if (saved) return saved;
  const pin = clean(member.PresentPincode);
  if (!/^\d{6}$/.test(pin)) return '';
  if (pin === clean(member.PermanantPincode) && clean(member.PermanentPostOffice) &&
      words(member.Presentresidencaddress) &&
      words(member.Presentresidencaddress) === words(member.Permanantresidencaddress)) {
    return clean(member.PermanentPostOffice);
  }
  // Only the PIN is passed to the existing registration lookup.
  const offices = [...new Set((await lookup(pin)).map(clean).filter(Boolean))];
  if (offices.length === 1) return offices[0];
  const address = ' ' + words(member.Presentresidencaddress || member.Address) + ' ';
  const matches = offices.filter(name => {
    const key = words(name.replace(/\s+(B|S|H)\.?\s*O\.?$/i,''));
    return key && address.includes(' ' + key + ' ');
  });
  return matches.length === 1 ? matches[0] : '';
}
module.exports = resolveOffice;
