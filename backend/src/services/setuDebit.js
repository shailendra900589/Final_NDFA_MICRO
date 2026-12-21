'use strict';
const {pool}=require('../config/db');
const Decimal=require('decimal.js');

function debitDateIST(ts) {
  if (typeof ts !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(ts) ||
      !Number.isFinite(Date.parse(ts))) throw Error('Missing or invalid Setu transaction timestamp');
  return new Date(Date.parse(ts) + 330 * 60000).toISOString().slice(0,10);
}

function validateResult(r,n,loan,mandate) {
  const pay=r.payment||r.Payment||{};
  const id=String(r.id||r.Id||'').trim();
  const rrn=String(pay.rrn||pay.Rrn||'').trim();
  const paise=Number(r.amount??r.Amount);
  const seq=Number(r.sequenceNumber??r.SequenceNumber??r.seqNum);
  if (!n || !/^[A-Za-z0-9_-]{8,64}$/.test(id) || !/^\d{12}$/.test(rrn) ||
      String(r.status||r.Status).toLowerCase()!=='success' ||
      String(pay.paymentStatus||pay.PaymentStatus).toLowerCase()!=='success' ||
      !Number.isSafeInteger(paise) || paise<=0 || !Number.isSafeInteger(seq) || seq<1 ||
      !loan || loan!==n.LoanId || !mandate || mandate!==n.mandateId ||
      (r.mandateId||r.MandateId)!==mandate || seq!==Number(n.sequenceNumber) ||
      (n.umn && r.umn && n.umn.toLowerCase()!==r.umn.toLowerCase()))
    throw Error('Setu debit could not be verified. No payment posted.');
  return {id,rrn,paise,seq,loan,mandate,actualDay:debitDateIST(pay.txnTs||pay.TxnTs)};
}

async function registerDebit(e,day,db=pool){
  if(!/^\d{4}-\d\d-\d\d$/.test(day))throw Error('Missing debit date');
  try{
    await db.query(`INSERT INTO setu_debit_register
      (execution_id,mandate_id,seq,debit_day,actual_day,paise,rrn,loan_id,origin)
      VALUES (?,?,?,?,?,?,?,?,'live')`,[e.id,e.mandate,e.seq,day,e.actualDay,e.paise,e.rrn,e.loan]);
  }catch(err){
    if(err.code!=='ER_DUP_ENTRY')throw err;
  }
  const [[row]]=await db.query('SELECT * FROM setu_debit_register WHERE execution_id=?',[e.id]);
  if(!row||(row.actual_day && row.actual_day!==e.actualDay)||row.rrn!==e.rrn||row.mandate_id!==e.mandate||Number(row.seq)!==e.seq||
     Number(row.paise)!==e.paise||row.loan_id!==e.loan)
    throw Error('Conflicting Setu transaction. Review required.');
  return row.origin==='live' && !row.payment_id;
}

// Called only within the same transaction as installment, receipt and voucher writes.
async function lockDebit(conn,id,items){
  const [[d]]=await conn.query('SELECT * FROM setu_debit_register WHERE execution_id=? FOR UPDATE',[id]);
  if(!d || d.origin!=='live' || items.length!==1 || d.loan_id!==items[0].loanId ||
    !new Decimal(items[0].paidAmt).times(100).eq(d.paise))throw Error('Invalid debit posting');
  return !d.payment_id;
}
module.exports={debitDateIST,validateResult,registerDebit,lockDebit};
