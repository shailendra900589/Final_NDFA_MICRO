import React,{useState,useEffect,useMemo,useRef} from 'react';
import {Link} from 'react-router-dom';
import {apiFetch} from '../../api/client';
import {useAuth} from '../../context/AuthContext';
import {toReactRoute} from '../../utils/routes';
import {istToday} from '../../utils/dateIst';
import './ReceiptReport.css';

const money=n=>'₹'+(n/100).toLocaleString('en-IN',{minimumFractionDigits:2});
const sum=list=>list.reduce((n,r)=>n+r.cents,0);
const receiptHeaders=['St.','Receipt No.','Date','Account Head','Loan A/C','Received From','Mode','Bank / Ledger','UTR / Ref No.','Amount (INR)','Collected By'];
const values=(r,i)=>[i+1,r.no,r.dateFmt,r.account_name,r.loan,r.person,r.mode,r.ledger,r.ref,r.cents/100,r.paidBy||r.collector||r.userid];
const defaults=()=>({fromDate:istToday().slice(0,8)+'01',toDate:istToday(),branchId:'All',mode:'',ledger:'',head:'',search:''});
function normalize(r,cash){
 const parts=String(r.narration||'').split('|'),manual=parts[0]==='RV';
 const mode=cash?'Cash':r.autopay?'UPI AutoPay':manual&&parts[3]==='UPI'?'UPI':'Bank';
 return {...r,mode,cash,person:manual?parts[1]:r.receivedFrom,ledger:cash?'Cash in Hand':r.bank_name,
 no:String(r.voucherno),ref:(manual&&parts[5])||r.reference||r.chequeno||'',note:manual?[parts[6],parts[7]].filter(Boolean).join(' · '):r.narration,
 cents:Math.round(Number(r.amount)*100),day:r.dateFmt.split('/').reverse().join('-')};
}
function normalizePayment(r,cash){
 const parts=String(r.narration||'').split('|');
 const manual=parts[0]==='PV';
 const ref=(manual&&parts[5])||r.reference||r.chequeno||'';
 const mode=cash?'Cash':/^UPI/i.test(ref)?'UPI':/^(NEFT|IMPS|RTGS)/i.test(ref)?ref.match(/^[a-z]+/i)[0].toUpperCase():'Bank Transfer';
 return {...r,mode,cash,person:manual?parts[1]:r.paidTo,ledger:cash?'Cash in Hand':r.bank_name,
   no:String(r.voucherno),ref,note:manual?[parts[2],parts[6],parts[7],parts[8]].filter(Boolean).join(' · '):r.narration,
   cents:Math.round(Number(r.amount)*100),day:r.dateFmt.split('/').reverse().join('-')};
}
export default function VoucherReport({type}){
 const payment=type==='cash-payment';
 const noun=payment?'Payment':'Receipt';
 const headers=payment?['Sr.','Payment No.','Date','Account Head','Loan A/C / Ref.','Paid To','Mode','Bank / Ledger','UTR / Ref No.','Amount (INR)','Paid By']:receiptHeaders;
 const {user,menu}=useAuth(),[q,set]=useState(defaults),[branches,branchesSet]=useState([]),[data,load]=useState([]),[busy,wait]=useState(true),[error,fail]=useState(''),[page,go]=useState(1),[selected,view]=useState(null),[revision,reload]=useState(0);
 const dialog=useRef(null);
 const [heads,setHeads]=useState([]),[headError,setHeadError]=useState('');
 useEffect(()=>{
  const controller=new AbortController();
  setHeads([]);
  setHeadError('');
  const params=new URLSearchParams({branchId:q.branchId,groupCode:'All'});
  apiFetch('/api/accounting/heads?'+params,{signal:controller.signal})
   .then(res=>{if(!controller.signal.aborted)setHeads(res.rows||[])})
   .catch(e=>{if(!controller.signal.aborted && !payment)setHeadError('Account heads unavailable. Click Apply to retry. '+e.message)});
  return ()=>controller.abort();
 },[q.branchId,revision]);
 const {headOptions,headByBranch}=useMemo(()=>{
  const names=new Map(),headByBranch=new Map();
  for(const h of (payment && !heads.length ? data : heads)){
   const name=String(h.account_name||'').trim();
   if(!name)continue;
   const id=JSON.stringify([String(h.account_code),name.toLowerCase()]);
   names.set(id,name+' · '+h.account_code);
   headByBranch.set((h.Branch_ID??h.BranchID)+'|'+h.account_code,id);
  }
  const headOptions=[['','All Heads'],...[...names].sort((a,b)=>a[1].localeCompare(b[1],'en',{numeric:true}))];
  return {headOptions,headByBranch};
 },[heads,payment,data]);
 const root=user.roleId==1&&user.username.toLowerCase()==='superadmin';
 const suffix=payment?'-payment':'-receipt';
 const allowed=kind=>root||type===kind+suffix||menu.some(m=>m.children?.some(c=>toReactRoute(c.url).startsWith('/'+kind+(payment?'-pay':'-rec'))&&toReactRoute(c.url).includes('check-list')));
 const cash=allowed('cash'),bank=allowed('bank');
 useEffect(()=>{apiFetch('/api/accounting/init').then(d=>branchesSet(d.branches||[])).catch(e=>fail(e.message))},[]);
 useEffect(()=>{
  const controller=new AbortController(),signal=controller.signal;
  load([]);wait(true);fail('');go(1);
  if(!q.fromDate||!q.toDate||q.fromDate>q.toDate){wait(false);fail('Choose a valid date range.');return}
  const timer=setTimeout(()=>Promise.all([cash&&'cash',bank&&'bank'].filter(Boolean).map(async kind=>{
   const params=new URLSearchParams({type:kind+suffix,fromDate:q.fromDate,toDate:q.toDate,branchId:q.branchId});
   const res=await apiFetch('/api/accounting/checklist?'+params,{signal});
   if(res.rows.length>50000) throw Error('Select a shorter date range to see all vouchers.');
   return res.rows.map(r=>(payment?normalizePayment:normalize)(r,kind==='cash'));
  })).then(groups=>{if(!signal.aborted)load(groups.flat().sort((a,b)=>b.day.localeCompare(a.day)||Number(b.no)-Number(a.no)))})
  .catch(e=>{if(!signal.aborted)fail(e.message)}).finally(()=>{if(!signal.aborted)wait(false)}),220);
  return ()=>{clearTimeout(timer);controller.abort()};
 },[payment,cash,bank,q.fromDate,q.toDate,q.branchId,revision]);
 const rows=useMemo(()=>data.filter(r=>(!q.mode||r.mode===q.mode)&&(!q.ledger||r.ledger===q.ledger)&&(!q.head||headByBranch.get(r.BranchID+'|'+r.account_code)===q.head)&&(!q.search||[...values(r,0),r.note,r.BranchName,r.chequeno].join(' ').toLowerCase().includes(q.search.trim().toLowerCase()))),[data,q,headByBranch]);
 const total=sum(rows),physical=sum(rows.filter(r=>r.cash)),pages=Math.max(1,Math.ceil(rows.length/9)),start=(page-1)*9,shown=rows.slice(start,start+9);
 const context=q.fromDate+' – '+q.toDate+' · '+(branches.find(b=>String(b.Branch_ID)===q.branchId)?.Branch||'All assigned branches');
 function field(title,key,options){
 const props={value:q[key],onChange:e=>{go(1);set({...q,...(['branchId','fromDate','toDate'].includes(key)?{head:key==='branchId'?'':q.head,ledger:'',mode:''}:{}),[key]:e.target.value})}};
 return <label>{title}{options?<select {...props}>{options.map(([v,t])=><option key={v} value={v}>{t}</option>)}</select>:<input {...props} type={key==='search'?'search':'date'} placeholder={payment?"Payee, voucher #, loan…":"Member, loan, voucher…"}/>}</label>
 }
 const choices=(key,label)=>[['',label],...[...new Set(data.map(r=>r[key]).filter(Boolean))].sort().map(v=>[v,v])];
 async function output(format,row){
 const preview=format==="print"?window.open("","_blank"):null;
 if(format==="print"&&!preview){fail("Allow pop-ups to print the voucher report.");return}
 try{
 const list=row?[row]:rows,cols=[...headers,'Branch','Narration'],body=list.map((r,i)=>[...values(r,i),r.BranchName,r.note].map(x=>x??'—'));
 const title=noun+' Voucher Report | '+context.replace(' – ',' to ').replace(' · ',' | ');
 if(format==='xlsx'){
 const {default:write}=await import('write-excel-file/browser');
 const table=[cols,...body,['Total','','','','','','','','',sum(list)/100]];
 await write([{sheet:noun+'s',columns:cols.map(()=>({width:22})),data:[[{value:title,span:cols.length}],...table.map((line,i)=>line.map((v,k)=>({value:v,type:typeof v==='number'?Number:String,...(i&&k===9?{format:'#,##0.00'}:{}),...(!i||i===table.length-1?{fontWeight:'bold'}:{})}))) ]}],{worker:false}).toFile(noun+'s-'+q.toDate+'.xlsx');
 }else{
 const [{jsPDF},{autoTable}]=await Promise.all([import('jspdf'),import('jspdf-autotable')]);
 const doc=new jsPDF('landscape','mm','a4');
 doc.setFontSize(12);doc.text('Nirmaldhara Micro Foundation',9,10);doc.setFontSize(9);doc.text(title,9,16);
 autoTable(doc,{startY:21,margin:9,head:[cols],body:body.map(line=>line.map((v,i)=>i===9?v.toFixed(2):String(v))),foot:[[{content:'Total (INR)',colSpan:9},(sum(list)/100).toFixed(2),{content:'',colSpan:3}]],showFoot:'lastPage',styles:{fontSize:7},headStyles:{fillColor:[27,46,77]}});
 if(format==='print'){doc.autoPrint();const url=URL.createObjectURL(doc.output('blob'));preview.location.href=url;setTimeout(()=>URL.revokeObjectURL(url),120000)}else doc.save(noun+'-'+row.no+'.pdf');
 }
 }catch(e){preview?.close();fail('Could not prepare the file. '+e.message)}
 }
 const icon=name=><i aria-hidden="true" className={'fa fa-'+name}/>;
 const ready=!busy&&rows.length>0;
 return <main className={payment?"rvreport pvreport":"rvreport"}>
 <header><div><h1>{noun} Voucher Report</h1>{payment?"Daily Payments, Disbursements & Expenses Ledger":"Daily Receipts & Collection Ledger"}</div>
 <Link to="/accounts">← Accounts</Link>
 <button disabled={!ready} onClick={()=>output('print')}>{icon('print')} Print PDF</button>
 <button disabled={!ready} onClick={()=>output('xlsx')}>{icon('file-excel-o')} Export Excel</button></header>
 <div className="rvstats">{[
 ['Total '+noun+'s',money(total),rows.length+(payment?' Vouchers · Outflow tracking':' transactions'),'money'],
 [payment?'Cash Payments':'Cash Collection',cash?money(physical):'—',cash?(total?100*physical/total:0).toFixed(1)+'% of total':'Unavailable','credit-card'],
 [payment?'Bank / UPI Payments':'Bank / UPI Collection',bank?money(total-physical):'—',bank?(total?100*(total-physical)/total:0).toFixed(1)+'% of total':'Unavailable','bank'],
 ['Voucher Count',rows.length.toLocaleString('en-IN')+(payment?' Payment Vouchers':' Vouchers'),'Avg. '+money(rows.length?Math.round(total/rows.length):0)+(payment?' / voucher':' / receipt'),'ticket']
 ].map(([t,v,h,i])=><section key={t}>{icon(i)}{t}<strong>{busy?'…':v}</strong><small>{h}</small></section>)}</div>
 <form onSubmit={e=>{e.preventDefault();reload(n=>n+1)}}>
 {field('From Date','fromDate')}{field('To Date','toDate')}{field('Branch','branchId',[['All','All Branches'],...branches.map(b=>[b.Branch_ID,b.Branch])])}
 {field('Payment Mode','mode',choices('mode','All Modes'))}{field('Bank / Cash Ledger','ledger',choices('ledger','All Ledgers'))}{field('Account Head','head',headOptions)}{field('Search','search')}
 <button>Apply</button><button type="button" onClick={()=>{set(defaults());go(1);reload(n=>n+1)}}>Reset</button></form>
 {headError&&<p role="alert">{headError}</p>}
 {error&&<p role="alert">{error}</p>}
 <div className="rvbox"><div style={{overflowX:'auto'}}><table><thead><tr>{headers.map(h=><th key={h}>{h}</th>)}<th>Action</th></tr></thead>
 <tbody>{shown.map((r,i)=><tr key={r.mode+r.entryid}>{values(r,start+i).map((v,j)=><td key={j}>{j===6?<span data-mode={v}>{v}</span>:j===9?<b>{money(r.cents)}</b>:v||'—'}</td>)}
 <td>{[['eye','View'],['print','Print'],['download','Download']].map(([ic,t])=><button key={ic} title={t} aria-label={t+' '+noun+' '+r.no} onClick={()=>{if(t==='View'){view(r);dialog.current.showModal()}else output(t==='Print'?'print':'pdf',r)}}>{icon(ic)}</button>)}</td></tr>)}</tbody></table></div>
 {!ready&&<p role="status">{busy?'Loading '+noun.toLowerCase()+'s…':error?'Report unavailable':'No matching '+noun.toLowerCase()+'s'}</p>}
 <div className="rvfoot"><span>Showing {rows.length?start+1:0}–{start+shown.length} of {rows.length} {noun.toLowerCase()} vouchers</span>
 <button disabled={page===1} onClick={()=>go(page-1)}>Previous</button>
 {Array.from({length:Math.min(5,pages)},(_,i)=>Math.max(1,Math.min(page-2,pages-4))+i).map(n=><button key={n} aria-current={n===page?'page':undefined} onClick={()=>go(n)}>{n}</button>)}
 <button disabled={page>=pages} onClick={()=>go(page+1)}>Next</button></div>
 <div className="rvtot">Total Page Amount <b>{money(sum(shown))}</b> | Total Report Amount <b>{money(total)}</b></div></div>
 <dialog ref={dialog} aria-label={noun+" details"}><button style={{float:'right'}} onClick={()=>dialog.current.close()}>Close</button><h3>{noun} #{selected?.no}</h3>
 {selected&&<dl>{[...headers,'Branch','Narration','Cheque Date'].slice(2).map((h,i)=><div key={h}><dt>{h}</dt><dd>{i===7?money(selected.cents):[...values(selected,0),selected.BranchName,selected.note,selected.chequeDateFmt][i+2]||'—'}</dd></div>)}</dl>}</dialog>
 </main>
}
