import front from './application0.png';
import terms from './application1.png';

const esc=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const fmt=x=>String(x??'').replace(/\.00$/,'');
const date=x=>{
  if(!x)return '';
  const iso=String(x).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if(iso)return [iso[3],iso[2],iso[1]].join('/');
  const d=new Date(x);
  return Number.isNaN(d.getTime())?String(x):d.toLocaleDateString('en-GB');
};
const cents=x=>Math.round(Number(x||0)*100);

export default function applicationForm(a,{form:m}){
  for(const [key,field] of Object.entries({recordId:'ID',branchId:'Branch_ID',memberId:'Member_Id',application:'appNo'})){
    if(String(a[key])!==String(m[field]))throw Error('Application mismatch');
  }
  let content='';
  function put(x,y,w,value){
    if(value==null||!String(value).trim())return;
    content+=`<span style="left:${100*x/524}%;top:${100*(y-9)/741}%;width:${100*w/524}%"><b>${esc(value)}</b></span>`;
  }
  function photo(role,path,x,y,w,h){
    const file=String(path||'').split(/[\\/]/).pop();
    if(!/^[\w .()-]+\.(png|jpe?g|webp)$/i.test(file))return;
    content+=`<img class="photo" data-role="${role}" src="/DocumentUpload/${encodeURIComponent(file)}" style="left:${100*x/524}%;top:${100*y/741}%;width:${100*w/524}%;height:${100*h/741}%">`;
  }
  function check(x,y){put(x,y+1,7,'✓')}
  photo('photo',m.Image_Path,410,94,87,84);
  photo('gurPhoto',m.GurPhoto_Path,422,498,81,77);
  put(126,89,119,m.Branch);put(307,89,43,m.Branch_ID);
  put(131,118,144,m.Name);put(324,118,71,date(m.Mdob));
  put(173,130,106,m.f_name);
  const gender=String(m.gender).toLowerCase();
  if(['male','female','other'].includes(gender))check({male:312,female:337,other:375}[gender],130);
  if(/^married$/i.test(m.Meritalstatus))check(122,141);
  if(/^unmarried|^single$/i.test(m.Meritalstatus))check(163,141);
  put(310,141,70,m.mobile);put(117,157,77,m.AltMobile);put(272,157,79,m.AdharNo);
  put(119,170,77,m.panno);put(264,170,120,m.NewNomneeName||m.NomName);
  put(137,181,69,m.NewNomneeRelation||m.Relation);put(266,181,33,m.NewNomneeAge||m.NomAge);
  put(101,218,294,m.Presentresidencaddress||m.Address);put(110,229,136,m.PresentPostOffice);
  put(282,229,115,m.districtName);put(90,241,132,m.stateName);put(266,241,63,m.PresentPincode);
  put(128,277,259,m.BusNameofentity||m.BusTradeName);put(138,301,259,m.BusAddress);
  const business=String(m.BusNatureOfBusiness).toLowerCase();
  if(['shop','service','manufacturing','other'].includes(business))check({shop:137,service:165,manufacturing:198,other:257}[business],289);
  put(114,361,160,m.BankName);put(310,361,105,m.BankBranch);put(134,372,141,m.BankaccNo);put(325,372,83,m.BankIfscCode);
  put(117,409,52,m.Member_Id);put(211,409,74,m.LoanId);put(337,409,76,date(m.Disb_Date||m.regDate));
  put(131,422,61,fmt(m.Prod_Amo));put(253,422,39,fmt(m.FormFee));put(366,422,35,fmt(m.procesfee));
  put(111,435,33,fmt(m.GSTAmount));put(219,435,29,fmt(m.insurancefee));put(359,435,52,fmt(m.DisbursmentAmt));
  const interest=m.total!=null?(cents(m.total)-cents(m.Prod_Amo))/100:m.InterestAmt;
  put(156,448,80,fmt(interest));put(344,448,77,fmt(m.total));
  const freq=String(m.PlanMode).toLowerCase();
  if(['daily','weekly','monthly'].includes(freq))check({daily:112,weekly:145,monthly:185}[freq],459);
  if(/^cash/i.test(m.PaymentMode))check(305,459);
  if(/^bank/i.test(m.PaymentMode))check(336,459);
  put(155,473,34,fmt(m.emi??m.DenomAmount));put(239,473,35,m.installments||m.NoOfInst);
  put(132,486,43,fmt(m.ROI));put(259,486,70,date(m.closing));
  put(134,522,124,m.guarantor);put(313,522,78,date(m.guarDob));put(125,534,132,m.guarFather);
  put(305,534,74,m.guarMobile);put(133,546,112,m.guarAadhaar);put(301,546,83,m.guarPan);
  put(101,557,220,m.guarAddress);put(360,557,51,m.guarPin);
  put(183,594,102,m.RefferenceName);put(321,594,91,m.ReffMobNo);
  return `<!doctype html><meta charset="utf-8"><title>Loan Application Form - ${esc(m.appNo)}</title>
  <style>@page{size:A4;margin:0}body{margin:0}main{position:relative;width:210mm;height:296.9mm;break-after:page}
  main:last-child{break-after:auto}img{display:block;width:100%;height:100%}.photo{position:absolute;object-fit:contain}
  span{position:absolute;white-space:nowrap;font:12px/13px Arial;background:white;print-color-adjust:exact;-webkit-print-color-adjust:exact}b{display:inline-block;font-weight:500;transform-origin:left center}
  @media screen{main+main{margin-top:12px}body{background:#edf2f7}}</style>
  <main><img src="${front}">${content}</main><main><img src="${terms}"></main>`;
}
