export function statement(d,expenses){
 const groups=expenses?{
 'Staff Expenses':['Salary'],
 'Administrative Expenses':['Rent','Electricity','Internet','Office Expenses','Software & IT Expenses'],
 'Operational Expenses':['Travel Expenses','Marketing Expenses'],
 'Financial Expenses':['Bank Charges','Finance Interest'],
 'Other Expenses':['Miscellaneous Expenses']
 }:{
 'Interest Income':['Loan Interest Income','Penal Interest Income'],
 'Fee Income':['Processing Fee','Service Charges','Late Payment Charges','Bounce Charges'],
 'Membership Income':['Membership Fees'],
 'Other Income':['Miscellaneous Income']
 };
 const sums=new Map();
 for(const r of d.ledger){
 if(r.field!==(expenses?'expenses':'income'))continue;
 const h=r.head;
 const key=expenses?({
 'Employee Salary':'Salary','Branch Rent':'Rent','Fuel & Travelling':'Travel Expenses',
 'Electricity & Internet':/internet|wifi|wi-fi|broadband/i.test(h)?'Internet':'Electricity',
 'Other Expenses':/^interest$/i.test(h)?'Finance Interest':'Miscellaneous Expenses'
 }[r.category]||r.category):({
 'EMI Interest Income':h==='Overdue interest'?'Penal Interest Income':'Loan Interest Income',
 'Processing Fee Income':'Processing Fee',
 'Other Income':/membership|registration fee/i.test(h)?'Membership Fees':/documentation|service charge/i.test(h)?'Service Charges':'Miscellaneous Income'
 }[r.category]||r.category);
 sums.set(key,(sums.get(key)||0)+Math.round(Number(r.amount)*100))
 }
 return Object.fromEntries(Object.entries(groups).map(([group,keys])=>[group,keys.map(particular=>({particular,amount:(sums.get(particular)||0)/100}))]))
}
export function profits(d){
 let direct=0,operating=0,other=0;
 for(const r of d.ledger){
 if(r.field!=='expenses')continue;
 const n=Math.round(r.amount*100);
 if(/^direct expenses?\b/i.test(r.head))direct+=n;
 else if(/^(interest|income tax)$/i.test(r.head))other+=n;
 else operating+=n;
 }
 const gross=Math.round(d.totalIncome*100)-direct;
 return {direct:direct/100,operating:operating/100,other:other/100,gross:gross/100,op:(gross-operating)/100}
}
