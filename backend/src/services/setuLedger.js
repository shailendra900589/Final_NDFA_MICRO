'use strict';
const {pool}=require('../config/db');
const {resolveCallerBranchScope,buildBranchInClause}=require('../utils/branchScope');

module.exports=async function setuLedger({username,branchId='All',fromDate,toDate}){
  const valid=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
  if(!valid(fromDate)||!valid(toDate)||fromDate>toDate||Date.parse(toDate)-Date.parse(fromDate)>366*86400000)throw Error('Select a valid period up to one year.');
  const scope=await resolveCallerBranchScope(username,branchId,{defaultToFirst:false});
  if(branchId!=='All'&&!scope.allowedBranchIds.includes(branchId))throw Object.assign(Error('Branch unavailable'),{status:403});
  const pc=buildBranchInClause('Branch_ID',scope.branchFilterIds);
  const bc=buildBranchInClause('BranchID',scope.branchFilterIds);
  const conn=await pool.getConnection();
  try{
    await conn.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    await conn.query('START TRANSACTION READ ONLY');
    const query=async(sql,args=[])=>(await conn.query(sql,args))[0];
    // The receipt's entry timestamp remains available for audit. Linked historical
    // payments can have a different accounting date from their original posting.
    const payments=await query(`SELECT p.Id,p.loan_id loan,p.Branch_ID branch,p.payment_date postedDay,
      COALESCE(d.actual_day,p.payment_date) day,p.VoucherNos voucher,ROUND(p.payment_amt*100) amount
      FROM payment_det p LEFT JOIN setu_debit_register d ON d.payment_id=p.Id
      AND BINARY d.loan_id=BINARY p.loan_id AND d.paise=ROUND(p.payment_amt*100)
      WHERE (p.payment_date BETWEEN ? AND ? OR d.actual_day BETWEEN ? AND ?)
      AND (p.PaymentRemark='Mandate' OR d.execution_id IS NOT NULL) ${pc.clause}`,[fromDate,toDate,fromDate,toDate,...pc.params]);
    const debits=await query(`SELECT execution_id id,actual_day day,loan_id loan,rrn,paise amount,seq,payment_id pid
      FROM setu_debit_register WHERE actual_day BETWEEN ? AND ?`,[fromDate,toDate]);
    const branches=new Map((await query('SELECT LoanId,Branch_ID FROM purchase_details')).map(r=>[r.LoanId,r.Branch_ID]));
    const vouchers=new Map();
    const ids=[...new Set(payments.map(r=>r.voucher).filter(Boolean))];
    if(ids.length){
      for(const v of await query(`SELECT voucherno,BranchID,date1,narration,ROUND(amount*100) amount FROM bank_receipt_voucher WHERE voucherno IN (?) ${bc.clause}`,[ids,...bc.params])){
        const key=v.BranchID+'|'+v.voucherno;
        vouchers.set(key,vouchers.has(key)?null:v);
      }
    }
    const names=new Map(scope.branches.map(b=>[b.Branch_ID,b.Branch]));
    const groups=new Map();
    function group(day,branch,loan){
      const key=[day,branch,loan].join('|');
      if(!groups.has(key))groups.set(key,{day,branch:names.get(branch)||branch||'Unassigned',loan:loan||'Unassigned',debits:[],credits:[],actual:0,posted:0,unverified:0,initial:0});
      return groups.get(key);
    }
    for(const d of debits){
      const b=branches.get(d.loan);
      if(scope.branchFilterIds&&!scope.branchFilterIds.includes(b))continue;
      const row=group(d.day,b,d.loan);
      row.actual+=Number(d.amount);
      if(+d.seq===1&&+d.amount===100)row.initial+=100;
      row.debits.push({rrn:d.rrn,seq:d.seq,amount:Number(d.amount),first:+d.seq===1&&+d.amount===100,paymentId:d.pid});
    }
    for(const p of payments){
      const v=vouchers.get(p.branch+'|'+p.voucher);
      const day=v?.date1||p.day;
      if(day<fromDate||day>toDate)continue;
      const row=group(day,p.branch,p.loan);
      const held=v?.narration==='Unverified | '+p.loan;
      if(held)row.unverified+=Number(v.amount);
      else if(v)row.posted+=Number(v.amount);
      row.credits.push({id:p.Id,voucher:p.voucher,amount:Number(p.amount),paymentDate:p.postedDay,held,
        voucherDate:v?.date1,book:v?Number(v.amount):null,
        review:!v||v.date1!==p.day||Number(v.amount)!==Number(p.amount)});
    }
    await conn.commit();
    return {rows:[...groups.values()].sort((a,b)=>b.day.localeCompare(a.day)||a.loan.localeCompare(b.loan))};
  }catch(e){await conn.rollback();throw e}finally{conn.release()}
};

