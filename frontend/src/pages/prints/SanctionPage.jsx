import React, { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../../api/client';
import { SearchableSelect } from '../members/MemberWizardComponents';
import {useAuth} from '../../context/AuthContext';
import applicationForm from './applicationForm';
import logo from './sanction-logo.jpg';

const same = (a,b) => String(a).trim().toUpperCase() === String(b).trim().toUpperCase();
const escape = value => String(value ?? '—').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const amount = x => x == null || x === '' ? '—' : String(x).replace(/\.00$/, '');

function letter(a, report) {
  const c = report.meta?.card;
  const rows = report.rows;
  if (!c || !same(c.appNo,a.application) || !same(c.customerCode,a.memberId) ||
      !same(c.loanId,a.loan) || !same(report.meta.Branch_ID,a.branchId))
    throw Error('The selected application could not be verified.');
  if (!rows?.length || !rows[0].InsDate || !rows.at(-1).InsDate || !c.name || !a.approved || c.isFixedCard)
    throw Error('A dated EMI schedule is required for this business loan letter.');
  const [year,month,day] = rows.at(-1).InsDate.split('-');
  const first = new Date(rows[0].InsDate+'T00:00:00Z').toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'}).replaceAll(' ','-');
  const address = [c.address?.split(' | PERMANENT:')[0], c.district, c.stateAndPin].filter(Boolean).join(' ');
  const fees = report.meta.loanInfoRows;
  const interest = (Math.round(c.totalLoanAmount*100)-Math.round(c.loanAmount*100))/100;
  const table = [
    ['Customer Name',c.name,'Loan Id',a.loan],
    ['Loan Tenure',rows.length,'Interest Rate',amount(a.rate)],
    ['EMI Amount',amount(c.emiAmount),'EMI Frequency',c.recoveryMode],
    ['Loan Amt.',amount(c.loanAmount),'Processing Fee',amount(fees[0][5])],
    ['Doc./Gst Charges',amount(fees[1][1]),'Disbursement Amt',amount(c.disbursedAmount)],
    ['Int.Amt./Coll.Chg.',interest,'Total Loan Amt',amount(c.totalLoanAmount)],
    ['First EMI Date',first,'Loan Close Date',[day,month,year].join('/')]
  ];
  return `<!doctype html><html><head><meta charset="utf-8"><title>Business Loan Sanction Letter - ${escape(a.application)}</title>
  <style>
  @page{size:A4;margin:0}
  *{box-sizing:border-box}body{margin:0;font:11.4pt/1.45 Arial,sans-serif;color:black}
  main{margin:9mm;width:192mm;min-height:279mm;border:5pt double black;outline:1pt solid black;outline-offset:1pt}
  header{display:flex;align-items:center;border-bottom:1.4pt solid;height:100pt;padding:0 5pt;gap:8pt}
  img{width:110pt;height:96pt;border:1pt solid #122d43}
  h1{font-size:20pt;margin:0 0 11pt}header p{font:bold 9.4pt Arial;margin:0 0 11pt 16pt}
  article{margin:0 40pt;overflow-wrap:anywhere}
  h2{font-size:11pt;margin:0 0 8pt;text-align:center;width:82%}
  p{margin:0 0 8pt}.pair{display:flex;justify-content:space-between}.pair.top{width:77%}
  table{width:100%;border-collapse:collapse;table-layout:fixed;font:11pt/1.1 Arial;margin-top:3pt}
  td,th{border:.65pt solid #888;text-align:left;padding:1.25pt 5pt}
  ol{padding-left:32pt;margin:23pt 0 9pt}li{padding-left:4pt;margin-bottom:8pt}
  footer{margin-top:34pt;font-weight:bold}section{break-inside:avoid}
  </style></head><body><main><header><img src="${logo}" alt="Nirmaldhara">
  <div><h1>NIRMALDHARA MICRO FOUNDATION</h1>
  <p>Head Office:- Shatrudhanpur Tarkulaha Mod Sardar Nagar Gorakhpur</p>
  <p class="pair"><span>CIN:- U85300UP2022NPL161488</span><span>LICENSE NO. 133827</span></p></div></header>
  <article><h2>LOAN SANCTION LETTER</h2>
  <p class="pair top"><span><b>Form No.:</b> ${escape(a.application)}</span><span><b>Date:</b> ${escape(a.approved)}</span></p>
  <p><b>To,<br>Customer Name:</b> ${escape(c.name)}<br><b>Member Id:</b> ${escape(c.customerCode)}<br><b>Address:</b> ${escape(address)}</p>
  <p><b>Subject: Loan Sanction Approval Letter</b></p>
  <p>Dear Customer,<br>We are pleased to inform you that NIRMALDHARA MICRO FOUNDATION has approved your loan application subject to the terms and conditions mentioned below.</p>
  <p><b>Loan Details</b></p><b>Terms &amp; Conditions</b>
  <table><colgroup><col style="width:26%"><col style="width:30%"><col style="width:26%"><col></colgroup>
  ${table.map(([l,x,r,y])=>`<tr><th>${l}</th><td>${escape(x)}</td><th>${r}</th><td>${escape(y)}</td></tr>`).join('')}</table>
  <ol><li>Loan disbursement shall be subject to completion and verification of required documents.</li>
  <li>The customer must repay installments as per the agreed repayment schedule.</li>
  <li>The customer must maintain sufficient balance for EMI/mandate payments.</li>
  <li>Any applicable charges shall be communicated to the customer.</li>
  <li>The Foundation reserves the right to cancel the sanction if material information is found incorrect.</li></ol>
  <section><div class="pair"><b>For NIRMALDHARA MICRO FOUNDATION</b><b style="font-size:13pt">Customer Signature</b></div>
  <footer>Authorized Signatory</footer></section></article></main></body></html>`;
}

export default function SanctionPage({application=false}){
  const title=application?'Loan Application Form Print':'Business Loan Sanction Letter';
  const formUrl='/api/reports/prints/application-form?preview=1';
  const [list,setList]=useState([]);
  const [selected,select]=useState(null);
  const [html,setHtml]=useState('');
  const [error,setError]=useState('');
  const frame=useRef(null);
  const {user,menu}=useAuth();
  const canUpload=(Number(user?.roleId)===1 && user?.username?.toLowerCase()==='superadmin') ||
    menu?.some(group=>group.children?.some(item=>Number(item.urlId)===5));
  const [photos,setPhotos]=useState({});
  const [saving,setSaving]=useState(false);
  const [notice,setNotice]=useState('');
  async function uploadPhoto(event,key){
    const file=event.target.files?.[0];
    event.target.value='';
    if(!file||saving)return;
    setNotice('');
    if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>15*1024*1024){
      setNotice('Choose a JPEG, PNG or WebP image up to 15 MB.');return;
    }
    setSaving(true);
    try{
      const image=await createImageBitmap(file);
      image.close();
      const body=new FormData();
      body.append('memberId',selected.memberId);
      body.append('appNo',selected.application);
      body.append(key,file,key+'.'+file.type.split('/')[1]);
      await apiFetch('/api/members/docs/upload',{method:'POST',body});
      setReady(false);setHtml('');setError('');
      select({...selected});
    }catch{
      setNotice('Photo could not be saved. Check the image and your upload permission.');
    }finally{setSaving(false)}
  }
  const [ready,setReady]=useState(false);
  useEffect(()=>{
    let active=true;
    apiFetch(application?formUrl:'/api/reports/prints/lookups?documentType=sanction-letter').then(({branches,applications})=>{
      if(!active)return;
      const names=new Map(branches.map(b=>[String(b.Branch_ID),b.Branch]));
      const items=applications.filter(a=>names.has(String(a.branchId))).map(a=>({...a,branch:names.get(String(a.branchId))}));
      setList(items);
      if(items.length)select(items[0]);
      else setError('No loan applications available.');
    }).catch(()=>active && setError('Unable to load applications. Please reload the page.'));
    return ()=>{active=false};
  },[]);
  useEffect(()=>{
    if(!selected)return;
    let active=true;
    const q=new URLSearchParams({loanId:selected.loan,memberId:selected.memberId});
    apiFetch(application?formUrl+'&id='+encodeURIComponent(selected.recordId):'/api/reports/data/loan-card?'+q).then(r=>{
      if(active)setHtml(application?applicationForm(selected,r):letter(selected,r));
    }).catch(()=>active && setError(application?'Unable to verify the selected application.':'Unable to verify this loan and its EMI schedule. Please select another application.'));
    return ()=>{active=false};
  },[selected]);
  const members=list.filter(a=>a.branchId===selected?.branchId);
  const apps=members.filter(a=>a.memberId===selected?.memberId);
  function field(label,items,key,display){
    const options=new Map(items.map(a=>[String(a[key]),display(a)]));
    return <div style={{minWidth:0}}>
      <label>{label}</label>
      <SearchableSelect floating label={label} disabled={saving||!items.length}
        value={String(selected?.[key] ?? '')}
        options={Array.from(options,([value,name])=>({value,label:String(name)}))}
        onChange={id=>{
          if(saving||String(selected?.[key])===id)return;
          const next=items.find(a=>String(a[key])===id);
          if(!next)return;
          setNotice('');setReady(false);setHtml('');setError('');select(next);
        }}/>
    </div>;
  }
  return <div className="container-fluid">
    <div className="page-header"><h3>{title}</h3></div>
    <div className="panel panel-white"><div className="panel-body">
      <style>{`
        .sanction-controls{display:grid;grid-template-columns:1fr 1.35fr 1fr auto;align-items:end;gap:16px}
        .sanction-controls .btn{height:42px;justify-self:end}
        @media(max-width:900px){.sanction-controls{grid-template-columns:1fr 1fr}}
        @media(max-width:560px){.sanction-controls{grid-template-columns:1fr}}
      `}</style>
      <div className="sanction-controls">
        {field('Branch',list,'branchId',a=>a.branch)}
        {field('Member',members,'memberId',a=>a.memberId+' / '+a.name)}
        {field('Application No',apps,application?'recordId':'loan',a=>a.application)}
        <button className="btn btn-primary" disabled={saving||!ready} onClick={()=>frame.current?.contentWindow.print()}><i className="fa fa-print" aria-hidden="true"/> Print / Save PDF</button>
      </div>
      {application && ready && <div style={{display:'flex',gap:14,flexWrap:'wrap',alignItems:'center',marginTop:14}}>
        {[['photo','Customer'],['gurPhoto','Guarantor']].map(([key,name])=>
          photos[key] ? <span key={key} style={{color:'#116449'}}>✓ {name} photo loaded</span> :
          canUpload ? <button type="button" key={key} className="btn btn-default" disabled={saving}
            onClick={()=>document.getElementById('pick-'+key).click()}>
            <i className="fa fa-upload"/> Upload {name} Photo
          </button> : <span key={key}>{name} photo unavailable</span>)}
        {canUpload && ['photo','gurPhoto'].map(key=><input key={key} id={'pick-'+key} type="file" hidden
          style={{display:'none'}} accept="image/png,image/jpeg,image/webp" onChange={e=>uploadPhoto(e,key)}/>)}
        {saving && <span role="status">Saving photo…</span>}
        {notice && <span role="alert">{notice}</span>}
      </div>}
      {error ? <div role="alert" className="alert alert-warning">{error}</div> : !html && <span role="status"> Preparing preview…</span>}
    </div></div>
    {html && <div style={{overflowX:'auto'}}><iframe ref={frame} title={title} srcDoc={html}
      style={{display:'block',margin:'auto',border:0,background:'white',width:'210mm',height:application?'calc(594mm + 14px)':'298mm'}}
      onLoad={e=>{
        const win=e.currentTarget.contentWindow;
        const page=win.document.querySelector('main');
        if(!page)return;
        if(application){
          const images=win.document.images;
          if(!images[0]?.naturalWidth||!images[images.length-1]?.naturalWidth){
            setError('Form template unavailable. Please reload.');return;
          }
          const loaded={};
          for(const img of win.document.querySelectorAll('.photo')){
            if(img.naturalWidth)loaded[img.dataset.role]=true;
            else img.remove();
          }
          setPhotos(loaded);
          for(const text of page.querySelectorAll('b')){
            const ratio=text.parentElement.clientWidth/text.offsetWidth;
            if(ratio<1)text.style.transform='scaleX('+ratio+')';
          }
          setReady(true);return;
        }
        const body=page.querySelector('article');
        for(let size=99;page.offsetHeight>1056 && size>=75;size--)body.style.zoom=size+'%';
        setReady(true);
      }}/></div>}
  </div>;
}
