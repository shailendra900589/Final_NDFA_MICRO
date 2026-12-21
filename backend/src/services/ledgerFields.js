'use strict';
const Decimal = require('decimal.js');
const clean = value => String(value ?? '').trim();
const key = (...values) => JSON.stringify(values.map(clean));
function unique(map, id, value) {
  map.set(id, map.has(id) ? null : value);
}

// A legacy voucher number alone can point at a different day's collection.
async function receiptDetails(pool, from, to, scope) {
  const [payments] = await pool.query(
    `SELECT Branch_ID,VoucherNos,VoucherNoSettelment,DATE_FORMAT(p.payment_date,'%Y-%m-%d') day,
            payment_amt,PaymentMode,PaymentRemark,PaymentRemarkRemark,Remarks,UTRNo,p.loan_id,
            d.actual_day AS debitDay,d.rrn AS confirmedRRN
       FROM payment_det p LEFT JOIN setu_debit_register d ON d.payment_id=p.Id
       AND BINARY d.loan_id=BINARY p.loan_id AND d.paise=ROUND(p.payment_amt*100)
       WHERE (p.payment_date BETWEEN ? AND ? OR d.actual_day BETWEEN ? AND ?) ${scope.clause}`,
    [from,to,from,to,...scope.params]);
  const refs = new Map(), details = new Map();
  const mandates = payments.filter(p=>/^mandate$/i.test(clean(p.PaymentRemark)));
  if (mandates.length) {
    const [executions] = await pool.query(
      `SELECT LoanId,umn,amount,executionDate,Rrn FROM subsexecution
       WHERE status='success' AND LoanId IN (?)
       AND STR_TO_DATE(executionDate,'%d%m%Y') BETWEEN ? AND ?`,
      [[...new Set(mandates.map(p=>p.loan_id))],from,to]);
    for (const e of executions) {
      const id=key(e.LoanId,e.umn,e.executionDate,e.amount);
      unique(refs,id,clean(e.Rrn));
    }
  }
  const used = new Map();
  for (const p of mandates) {
    p.execution=key(p.loan_id,p.UTRNo,p.day.split('-').reverse().join(''),new Decimal(p.payment_amt).times(100).toFixed(0));
    unique(used,p.execution,p);
  }
  for (const p of payments) {
    const mode = {'7':'Cash Receipt','2':'Bank Receipt','12':'Bank Receipt'}[p.PaymentMode];
    if (!mode || !p.payment_amt) continue;
    let note=clean(p.PaymentRemark) || clean(p.PaymentRemarkRemark);
    if (!note && clean(p.Remarks).startsWith('{"fixiPrincipal"')) {
      try { note=clean(JSON.parse(p.Remarks).note); } catch { /* malformed legacy note */ }
    }
    const reference=p.confirmedRRN || (p.execution
      ? (clean(p.UTRNo) && used.get(p.execution)===p && refs.get(p.execution)) || ''
      : clean(p.UTRNo));
    for (const no of new Set([p.VoucherNos,p.VoucherNoSettelment].filter(Boolean))) {
      for(const day of new Set([p.day,p.debitDay].filter(Boolean)))unique(details,key(p.Branch_ID,no,day,mode,new Decimal(p.payment_amt).toFixed(2)),{note,reference,loan:p.loan_id,autopay:Boolean(p.execution)});
    }
  }
  return details;
}

function ledgerFields(t, details, fallback) {
  const head=clean(t.entryHead) || clean(t.head) || clean(fallback);
  const text=clean(t.narration);
  const parts=text.split('|');
  const structured=parts.length===9 && ['PV','RV'].includes(parts[0]);
  const payment=details.get(key(t.branch,t.voucherno,t.date1,t.vtype,new Decimal(t.dr || 0).plus(t.cr || 0).toFixed(2)));
  const classified=t.vtype==='Bank Receipt' && /^(Setu Mandate|Unverified) \| PRD[0-9]+$/.test(text);
  const note=classified ? text : payment?.autopay && t.vtype==='Bank Receipt' ? 'Setu Mandate | '+payment.loan : structured ? clean(parts[6]) || clean(parts[7]) : payment?.note || text;
  return {
    head,
    particular: t.entryHead ? t.sourceHead : t.party || '',
    narration: note || head,
    reference: classified && text.startsWith('Unverified') ? '' : clean(t.reference) || (structured ? clean(parts[5]) : payment?.reference) || ''
  };
}
module.exports={receiptDetails,ledgerFields};
