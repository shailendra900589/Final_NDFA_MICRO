import {flushSync} from 'react-dom';
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {useSearchParams} from 'react-router-dom';
import {apiFetch} from '../../api/client';
import {istToday} from '../../utils/dateIst';
import './LedgerReport.css';

const fields=['Date','Voucher No.','Voucher Type','Payment Type','Account Head','Particulars / Description','UTR No./Cheque No.','Debit','Credit','Closing Balance'];
const money=new Intl.NumberFormat('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const fmt=n=>money.format(n);
const signed=v=>Number(v.split(' ')[0])*(v.endsWith('Cr')?-1:1);
const balance=v=>fmt(Math.abs(v))+(v<0?' Cr':' Dr');
const day=d=>new Date(d+'T00:00:00').toLocaleDateString('en-US',{month:'short',day:'2-digit',year:'numeric'});
const cells=r=>[r.date,r.voucherNo,r.kind,r.particular,r.head,r.narration,r.reference,r.dr,r.cr,balance(r.bal)];
const sum=(a,k)=>a.reduce((n,r)=>n+Math.round(r[k]*100),0)/100;
const icons={
 pulse:'M2 12h5l3-9 4 18 3-9h5',eye:'M2 12Q12 -3 22 12Q12 27 2 12 M15 12a3 3 0 1 1-6 0a3 3 0 1 1 6 0',
 down:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',print:'M6 9V3h12v6M6 17H3V9h18v8h-3M6 14h12v7H6Z',
 arrows:'M3 7h17l-4-4M21 17H4l4 4',graph:'M4 20V9h3v11zm7 0V5h3v15zm7 0V2h3v18z',
 file:'M5 2h10l4 4v16H5zM14 2v6h5M8 12h8m-8 4h6',search:'M16 16l5 5M18 10a8 8 0 1 1-16 0a8 8 0 1 1 16 0'};
function Icon({name}){return <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={icons[name]}/></svg>}
function Select({label,value,set,items,all='All'}){
 return <label>{label}<select value={value} onChange={e=>set(e.target.value)}>{all&&<option value="All">{all}</option>}{items.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
}
function Card({title,value,note,icon,points}){
 const min=Math.min(...points),range=Math.max(...points)-min;
 const line=points.map((v,i)=>[i*96/(points.length-1),34-(range?30*(v-min)/range:0)].join(',')).join(' ');
 return <article><span>{title}</span><strong>{value}</strong><small>{note}</small><i>{icon?<Icon name={icon}/>:'₹'}</i>
 {range>0&&<svg className="lr-trend" viewBox="0 0 96 38" aria-hidden="true"><polygon points={'0,38 '+line+' 96,38'} fill="#ffffff25"/><polyline points={line} stroke="#ffffffbf" strokeWidth="1.6" fill="none"/></svg>}</article>
}
function SetuLedger({sp}){
 const today=istToday();
 const [from,setFrom]=useState(sp.get('fromDate')||today.slice(0,8)+'01'),[to,setTo]=useState(sp.get('toDate')||today);
 const [branch,setBranch]=useState('All'),[branches,setBranches]=useState([]),[rows,setRows]=useState(null),[err,setErr]=useState('');
 const [term,setTerm]=useState(''),[filter,setFilter]=useState('All'),[page,setPage]=useState(1);
 useEffect(()=>{apiFetch('/api/accounting/init').then(r=>setBranches(r.branches.filter(x=>x.Branch_ID!=='All').map(x=>[x.Branch_ID,x.Branch]))).catch(e=>setErr(e.message))},[]);
 useEffect(()=>{
  const c=new AbortController();setRows(null);setErr('');
  apiFetch('/api/accounting/ledger-report?'+new URLSearchParams({basis:'setu',branchId:branch,fromDate:from,toDate:to}),{signal:c.signal})
    .then(r=>{if(!c.signal.aborted){if(!Array.isArray(r.rows))throw Error('Ledger unavailable');setRows(r.rows)}})
    .catch(e=>{if(!c.signal.aborted)setErr(e.message)});
  return ()=>c.abort()
 },[from,to,branch]);
 useEffect(()=>setPage(1),[from,to,branch,term,filter]);
 const review=r=>r.initial>0||r.credits.some(x=>x.review||x.held);
 const view=useMemo(()=>(rows||[]).filter(r=>(filter==='All'||(filter==='books'?r.posted+r.unverified!==r.actual:filter==='held'?r.unverified>0:filter==='initial'?r.initial>0:filter==='gap'?r.actual-r.initial!==r.posted:review(r)))&&
  [r.loan,r.day,r.branch,...r.debits.map(x=>x.rrn),...r.credits.map(x=>x.voucher)].join(' ').toLowerCase().includes(term.trim().toLowerCase())),[rows,term,filter]);
 const total=k=>view.reduce((s,r)=>s+r[k],0),rs=n=>'₹'+fmt(n/100),a=total('actual'),b=total('posted'),first=total('initial'),held=total('unverified');
 const daily=useMemo(()=>{
  const days=new Map();
  for(const r of view){
   const d=days.get(r.day)||{day:r.day,actual:0,initial:0,held:0,posted:0,n:0};
   d.actual+=r.actual;d.initial+=r.initial;d.held+=r.unverified;d.posted+=r.posted;d.n+=r.debits.length;days.set(r.day,d);
  }
  return Array.from(days.values());
 },[view]);
 const headers=['Date (IST)','Branch','Loan ID','Setu RRN','Setu debit','Posted (excl. held)','EMI gap','Initial review','Unverified','Ledger credits','Ledger minus Setu','Voucher','Voucher date','Voucher amount','Review'];
 const values=r=>[r.day,r.branch,r.loan,r.debits.map(x=>x.rrn).join(', '),r.actual/100,r.posted/100,(r.posted-r.actual+r.initial)/100,r.initial/100,r.unverified/100,(r.posted+r.unverified)/100,(r.posted+r.unverified-r.actual)/100,r.credits.map(x=>x.voucher+(x.held?" (Unverified)":"")).join(', '),r.credits.map(x=>x.voucherDate||'Unknown').join(', '),r.credits.map(x=>x.book==null?'Unknown':fmt(x.book/100)).join(' + '),
  [r.debits.some(x=>x.first)?'Initial debit':'',r.unverified?'Unverified':'',r.credits.some(x=>x.review)?'Check voucher':'',r.actual-r.initial!==r.posted?'Check posting':''].filter(Boolean).join(' · ')||'Totals agree'];
 async function download(){
  try{const {default:write}=await import('write-excel-file/browser');
  await write([{sheet:'Setu ledger',columns:headers.map(()=>({width:22})),data:[headers.map(value=>({value,fontWeight:'bold'})),...view.map(r=>values(r).map(value=>typeof value==='number'?{type:Number,value,format:'#,##0.00'}:{type:String,value}))]}],{worker:false}).toFile('Setu-ledger-'+from+'-'+to+'.xlsx')
  }catch(e){setErr(e.message)}
 }
 return <div className="lr19"><header><h2>Setu Mandate Ledger</h2><a href={'?fromDate='+from+'&toDate='+to}>Voucher ledger</a>
 <Select label="Branch" items={branches} value={branch} set={setBranch}/></header>
 <div className="lr-tools" style={{display:'flex',flexWrap:'wrap'}}><label>From Date<input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>To Date<input type="date" value={to} onChange={e=>setTo(e.target.value)}/></label>
 <Select label="Review" items={[['books','Ledger differences'],['held','Unverified credits'],['initial','Initial debits'],['gap','EMI differences'],['voucher','Review items']]} value={filter} set={setFilter}/>
 <div className="lr-find" style={{flex:1}}><Icon name="search"/><input type="search" aria-label="Search Setu ledger" placeholder="Loan ID, RRN, voucher or date" value={term} onChange={e=>setTerm(e.target.value)}/></div>
 <button disabled={!view.length} onClick={download}>Export Excel</button></div>
 {err&&<p role="alert">{err}</p>}{!rows&&!err&&<p>Loading ledger…</p>}
 {rows&&<><div className="lr-cards">
 <Card title="Setu debits" value={rs(a)} note="Actual debit date · IST" points={[0,0]}/>
 <Card title="Mandate credits" value={rs(b)} note="Voucher date · excludes Unverified" points={[0,0]}/>
 <Card title="EMI gap" value={rs(b-a+first)} note="Posted − (Setu − initial)" points={[0,0]}/>
 <Card title="Unverified credits" value={rs(held)} note={"Initial debits in review · "+rs(first)} points={[0,0]}/>
 </div><p><strong>Ledger minus Setu: {rs(b+held-a)}</strong> ({rs(b+held)} in linked vouchers including Unverified less {rs(a)} in debits including initial debits). Only the EMI comparison excludes these review items.  Debits without verified timestamps are excluded.</p>
 <details style={{background:'white',padding:12,marginBottom:12,borderRadius:10}}><summary style={{cursor:'pointer',fontWeight:700}}>Daily totals · {daily.length} days</summary>
 <div style={{overflowX:'auto'}}><table><thead><tr>{['Date (IST)','Debits','Setu amount','Initial review','Unverified','Posted excl. held','EMI gap','Ledger credits','Ledger minus Setu'].map(v=><th key={v}>{v}</th>)}</tr></thead><tbody>{daily.map(d=><tr key={d.day}><td>{d.day}</td><td>{d.n}</td><td>{rs(d.actual)}</td><td>{rs(d.initial)}</td><td>{rs(d.held)}</td><td>{rs(d.posted)}</td><td>{rs(d.posted-d.actual+d.initial)}</td><td>{rs(d.posted+d.held)}</td><td style={{fontWeight:700,color:d.posted+d.held!==d.actual?'#a43814':'#11644c'}}>{rs(d.posted+d.held-d.actual)}</td></tr>)}</tbody></table></div></details>
 <section><div className="lr-scroll" style={{overflowX:'auto'}}><table style={{minWidth:1180}}><thead><tr>{headers.map(h=><th key={h}>{h}</th>)}</tr></thead>
 <tbody>{view.slice((page-1)*50,page*50).map(r=><tr key={r.day+r.loan+r.branch}>{values(r).map((v,i)=><td key={i} style={{color:(i===6||i===10)&&v?'#b73219':undefined,fontWeight:i===4?700:undefined,whiteSpace:'nowrap'}}>{typeof v==='number'?fmt(v):v||'—'}</td>)}</tr>)}</tbody></table></div>
 <footer>{view.length} loan-day rows <button disabled={page===1} onClick={()=>setPage(page-1)}>Previous</button> {page} / {Math.max(1,Math.ceil(view.length/50))} <button disabled={page*50>=view.length} onClick={()=>setPage(page+1)}>Next</button></footer></section></>}</div>
}
export default function LedgerReportPage(){
 const [sp]=useSearchParams();
 return sp.get('basis')==='setu'?<SetuLedger sp={sp}/>:<VoucherLedger/>
}

function VoucherLedger(){
 const [sp]=useSearchParams(),today=istToday();
 const [from,setFrom]=useState(sp.get('fromDate')||today.slice(0,8)+'01'),[to,setTo]=useState(sp.get('toDate')||today);
 const [branches,setBranches]=useState([]),[branch,setBranch]=useState(''),[heads,setHeads]=useState([]),[head,setHead]=useState(sp.get('accountCode')||'All');
 const [kind,setKind]=useState('All'),[mode,setMode]=useState('All'),[party,setParty]=useState('All'),[query,setQuery]=useState('');
 const [data,setData]=useState(null),[error,setError]=useState(''),[page,setPage]=useState(1),[size,setSize]=useState(10),[detail,setDetail]=useState(null);
 const [previous,setPrevious]=useState(null);
 const dialog=useRef();
 const [printing,setPrinting]=useState(false);
 useEffect(()=>{
  const before=()=>flushSync(()=>setPrinting(true)),after=()=>setPrinting(false);
  window.addEventListener('beforeprint',before);window.addEventListener('afterprint',after);
  return ()=>{window.removeEventListener('beforeprint',before);window.removeEventListener('afterprint',after)};
 },[]);
 useEffect(()=>{apiFetch('/api/accounting/init').then(r=>{
  const list=r.branches.map(b=>[String(b.Branch_ID),b.Branch]).filter(b=>b[0]!=='All');
  setBranches(list);setBranch(list.find(b=>b[0]===sp.get('branchId'))?.[0]||list[0]?.[0]||'');
  if(!list.length)setError('No accessible branches.');
 }).catch(e=>setError(e.message))},[]);
 useEffect(()=>{
  if(!branch)return;
  const c=new AbortController();setHeads([]);
  apiFetch('/api/accounting/branch-accounts?branchId='+encodeURIComponent(branch)+'&all=1',{signal:c.signal})
   .then(r=>{if(!c.signal.aborted)setHeads(r.parties.map(a=>[String(a.account_code),a.account_name+' ('+a.account_code+')']))})
   .catch(e=>{if(!c.signal.aborted)setError(e.message)});
  return ()=>c.abort();
 },[branch]);
 useEffect(()=>{
  setPrevious(null);setData(null);setError('');setKind('All');setMode('All');setParty('All');setQuery('');
  if(!branch)return;
  if(!from||!to||from>to){setError('Choose a valid date range.');return}
  const c=new AbortController();
  const timer=setTimeout(()=>apiFetch('/api/accounting/ledger-report?'+new URLSearchParams({branchId:branch,fromDate:from,toDate:to,accountCode:head}),{signal:c.signal})
    .then(async r=>{
      if(c.signal.aborted)return;
      setData(r);
      const last=Date.parse(from)-86400000;
      const iso=ms=>new Date(ms).toISOString().slice(0,10);
      const params=new URLSearchParams({branchId:branch,accountCode:head,fromDate:iso(last-(Date.parse(to)-Date.parse(from))),toDate:iso(last),totalsOnly:'1'});
      try{
       const prev=await apiFetch('/api/accounting/ledger-report?'+params,{signal:c.signal});
       if(!c.signal.aborted&&prev.debitTotal!=null)setPrevious(prev);
      }catch{ /* Keep current balances available if comparison is unavailable. */ }
    }).catch(e=>{if(!c.signal.aborted)setError(e.message)}),200);
  return ()=>{clearTimeout(timer);c.abort()};
 },[branch,head,from,to]);
 const rows=useMemo(()=>data?.rows.map(r=>{
  const parts=r.type.split(' ');
  return {...r,date:day(r.date.split('/').reverse().join('-')),kind:parts.at(-1),mode:parts.length>1?parts[0]:'Transfer',dr:+r.debit,cr:+r.credit,bal:signed(r.balance)};
 })||[],[data]);
 // Keep the full ledger for balances and comparisons. Only credit postings are listed.
 const credits=useMemo(()=>rows.filter(r=>r.cr!==0 && Number.isFinite(r.cr) && !r.dr),[rows]);
 const matches=useMemo(()=>credits.filter(r=>(kind==='All'||kind===r.kind)&&(mode==='All'||mode===r.mode)&&(party==='All'||party===r.particular)&&
 (!query.trim()||[r.voucherNo,r.narration,r.particular,r.reference,r.head].join(' ').toLowerCase().includes(query.trim().toLowerCase()))),[credits,kind,mode,party,query]);
 useEffect(()=>setPage(1),[matches,size]);
 const choices=k=>[...new Set(credits.map(r=>r[k]).filter(Boolean))].sort().map(v=>[v,v]);
 const start=data?signed(data.openingBalance):0,end=data?signed(data.closingBalance):0;
 const pages=Math.max(1,Math.ceil(matches.length/size)),current=Math.min(page,pages),offset=(current-1)*size;
 const title=[branches.find(b=>b[0]===branch)?.[1],heads.find(h=>h[0]===head)?.[1]||'All Accounts',from,to].join(' • ');
 const trend=useMemo(()=>{
  const buckets=Array.from({length:12},()=>[0,0,null]);
  rows.forEach((r,i)=>{const b=buckets[Math.floor(i*12/rows.length)];b[0]+=r.dr;b[1]+=r.cr;b[2]=r.bal});
  return buckets.filter(b=>b[2]!=null);
 },[rows]);
 function comparison(field,prior,label){
  if(!Number(prior))return rows.filter(r=>r[field]).length+' '+label+' entries';
  const change=(sum(rows,field)/Number(prior)-1)*100;
  return (change>0?'+':'')+change.toFixed(1)+'% vs last period';
 }
 const dr=sum(matches,'dr'),cr=sum(matches,'cr');
 async function download(format,one){
  try{
   const list=one?[one]:matches;
   const body=list.map(cells);
   if(!one)body.push(['','','','','','Total','',dr,cr,matches.length===credits.length?balance(end):'']);
   const name='Ledger-'+(one?one.voucherNo:to);
   const context=title+' | Credit entries | INR | Opening '+balance(start)+' | Closing '+balance(end);
   if(format==='excel'){
    const {default:write}=await import('write-excel-file/browser');
    await write([{sheet:'Ledger',columns:[17,20,17,28,28,48,24,18,18,22].map(width=>({width})),data:[
     [{value:context,span:10,fontWeight:'bold'}],fields.map(value=>({value,fontWeight:'bold',backgroundColor:'#3754bb',color:'#ffffff'})),
     ...body.map(row=>row.map(v=>typeof v==='number'?{type:Number,value:v,format:'#,##0.00'}:{type:String,value:String(v??'')}))
    ]}],{worker:false}).toFile(name+'.xlsx');
   }else{
    const [{jsPDF},{autoTable}]=await Promise.all([import('jspdf'),import('jspdf-autotable')]);
    const doc=new jsPDF('landscape','mm','a4');doc.setFontSize(14);doc.text('Ledger Report',10,12);
    doc.setFontSize(8);doc.text(context.replaceAll('•','|'),10,19,{maxWidth:274});
    autoTable(doc,{startY:26,margin:9,head:[fields],body:body.map(r=>r.map(v=>typeof v==='number'?fmt(v):v)),styles:{fontSize:7},headStyles:{fillColor:[57,81,181]}});
    doc.save(name+'.pdf');
   }
  }catch(e){setError(e.message)}
 }
 return <div className="lr19">
 <header><h2>Ledger Report</h2><button onClick={()=>setQuery('Setu Mandate |')}>Setu Mandate</button><button onClick={()=>setQuery('Unverified |')}>Unverified</button><a style={{fontWeight:700}} href={"?basis=setu&fromDate="+from+"&toDate="+to}>Setu Mandate Ledger →</a><b><Icon name="pulse"/></b>
 <Select label="Branch" value={branch} items={branches} all="" set={v=>{setHead('All');setBranch(v)}}/></header>
 <div className="lr-tools">
 <label>From Date<input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label>
 <label>To Date<input type="date" value={to} onChange={e=>setTo(e.target.value)}/></label>
 <Select label="Voucher Type" items={choices('kind')} value={kind} set={setKind}/>
 <Select label="Payment Mode" items={choices('mode')} value={mode} set={setMode}/>
 <Select label="Payment Type" items={choices('particular')} value={party} set={setParty}/>
 <Select label="Account Head" items={heads} value={head} all="All Accounts" set={setHead}/>
 <div className="lr-find"><Icon name="search"/><input type="search" aria-label="Search ledger" placeholder="Search voucher, description..." value={query} onChange={e=>setQuery(e.target.value)}/></div>
 <button className="lr-pdf" disabled={!data} onClick={()=>download('pdf')}><Icon name="file"/>Export PDF</button>
 <button className="lr-xls" disabled={!data} onClick={()=>download('excel')}><Icon name="file"/>Export Excel</button>
 <button disabled={!data} onClick={()=>window.print()}><Icon name="print"/>Print</button></div>
 {error&&<p role="alert">{error}</p>}
 {!data&&!error&&<p role="status">Loading ledger...</p>}
 {data&&<>
 <div className="lr-cards">
 <Card title="Opening Balance" value={'₹'+balance(start)} note={'As of '+day(from)} points={trend.map(b=>b[2])}/>
 <Card title="Total Debit" value={'₹'+fmt(sum(rows,'dr'))} note={comparison('dr',previous?.debitTotal,'debit')} icon="arrows" points={trend.map(b=>b[0])}/>
 <Card title="Total Credit" value={'₹'+fmt(sum(rows,'cr'))} note={comparison('cr',previous?.creditTotal,'credit')} icon="arrows" points={trend.map(b=>b[1])}/>
 <Card title="Closing Balance" value={'₹'+balance(end)} note={'Net change '+(end>=start?'+':'−')+'₹'+fmt(Math.abs(end-start))} icon="graph" points={[start,...trend.map(b=>b[2])]}/>
 </div>
 <p>Showing {matches.length} of {credits.length} credit entries. Cards and running balances include all postings.</p>
 <div className="lr-print">{title}</div>
 <section><div className="lr-scroll"><table><thead><tr>{fields.map((f,i)=><th key={f}>{f}{i>=7?' (₹)':''}</th>)}<th>Action</th></tr></thead>
 <tbody>{(printing?matches:matches.slice(offset,offset+size)).map((r,i)=><tr key={i}>
 {cells(r).map((v,j)=><td key={j}>{j===2?<span className={'lr-tag '+v}>{v}</span>:typeof v==='number'?v?fmt(v):'—':v||'—'}</td>)}
 <td><button className="lr-view" onClick={()=>{setDetail(r);dialog.current.showModal()}}><Icon name="eye"/>View</button> <button aria-label={'Download voucher '+r.voucherNo} onClick={()=>download('pdf',r)}><Icon name="down"/></button></td></tr>)}
 {!matches.length&&<tr><td colSpan="11">No matching transactions.</td></tr>}</tbody>
 <tfoot><tr><td colSpan="7">Total</td><td>{fmt(dr)}</td><td>{fmt(cr)}</td><td>{matches.length===credits.length?balance(end):''}</td><td/></tr></tfoot></table></div>
 <footer><span>Showing {matches.length?offset+1:0} to {Math.min(offset+size,matches.length)} of {matches.length} entries</span>
 <button disabled={current===1} onClick={()=>setPage(current-1)}>‹ Previous</button>
 {Array.from(new Set([1,current-2,current-1,current,current+1,current+2,pages])).filter(n=>n>0&&n<=pages).map((n,i,a)=><React.Fragment key={n}>{n-a[i-1]>1?'…':null}<button className={n===current?'':'lr-plain'} onClick={()=>setPage(n)}>{n}</button></React.Fragment>)}
 <button disabled={current===pages} onClick={()=>setPage(current+1)}>Next ›</button>
 Rows per page <select aria-label="Rows per page" value={size} onChange={e=>setSize(+e.target.value)}>{[10,25,50,100].map(n=><option key={n}>{n}</option>)}</select></footer></section>
 </>}
 <dialog ref={dialog}><button style={{float:'right'}} onClick={()=>dialog.current.close()}>Close</button><h3>Voucher details</h3>{detail&&cells(detail).map((v,i)=><p key={i}><b>{fields[i]}</b> {typeof v==='number'?fmt(v):v||'—'}</p>)}</dialog>
 </div>
}
