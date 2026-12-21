'use strict';
const Decimal = require('decimal.js');
const { quoteFixi } = require('../utils/fixiLoan');

module.exports = function fixiCard(info, today, format) {
  const mode = info.InterestDuration === 'Annually' ? info.PlanMode : 'Monthly';
  const end = new Date(today);
  end.setUTCMonth(end.getUTCMonth()+2,0);
  const runs = [];
  quoteFixi(info,end.toISOString().slice(0,10),'interest',0,undefined,runs);
  function date(n) {
    const d = new Date(info.regDateIso);
    if (mode === 'Monthly') {
      const day = d.getUTCDate();
      d.setUTCMonth(d.getUTCMonth()+n+1,0);
      d.setUTCDate(Math.min(day,d.getUTCDate()));
    } else d.setUTCDate(d.getUTCDate()+n*(mode === 'Weekly'?7:1));
    return d.toISOString().slice(0,10);
  }
  const payments = info.receipts.map(r=>({day:r.day, amount:new Decimal(JSON.parse(r.split).fixiInterest)}))
    .filter(r=>r.amount.gt(0));
  let cursor=0, total=new Decimal(0);
  const rows=[];
  for (const {first,count,installment} of runs) {
    for (let n=first;n<first+count;n++) {
      const day=date(n), future=day>today;
      let paid=new Decimal(0), last='';
      while (!future && cursor<payments.length && paid.lt(installment)) {
        const receipt=payments[cursor];
        const part=Decimal.min(receipt.amount,installment.minus(paid));
        paid=paid.plus(part);
        last=receipt.day;
        receipt.amount=receipt.amount.minus(part);
        if (receipt.amount.isZero()) cursor++;
      }
      total=total.plus(installment);
      const amount=installment.toFixed(2);
      rows.push({sNo:n, Instalment_no:n+' to '+n, InsDate:day,recieptDate:format(day),NextDate:format(date(n+1)),
        Princepal:'0.00',Interest:amount,Total:amount,paid:paid.toFixed(2),
        arrear:future?'0.00':installment.minus(paid).toFixed(2),payment_date:last?format(last):'',
        FinalTotal:total.toFixed(2),LateFee:'0.00',ExpectLateFe:'0.00',
        Status:future?'Upcoming':paid.eq(installment)?'Paid':paid.gt(0)?'Partially Paid':'Unpaid',
        Remark:future?'Estimated interest · Not yet due':'Fixi interest'});
    }
  }
  return rows;
};
