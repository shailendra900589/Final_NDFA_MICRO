import React, { useState, useEffect } from "react";

import { apiFetch } from "../../api/client";
import "./PaymentDesk.css";
import "./VoucherEntry.css";

const api = "/api/accounting/";
const money = (n) =>
  "₹" +
  Number(n / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
const cents = (x) => Math.round(Number(x || 0) * 100);
export function readAttachments(files) {
      return Promise.all(files.map(file=>new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve({name:file.name,data:reader.result.split(",")[1]});
        reader.onerror=()=>reject(new Error("Cannot read "+file.name));
        reader.readAsDataURL(file);
      })));
}
export function VoucherEntry({receipt=false,register,files,setFiles,error,err,busy,balance,total,save,field,select,Select,options,modes,today,accounts,lines,update,extraFields,amountField,children}) {
  const [search, setSearch] = useState("");
  const [matches, setMatches] = useState(null);
  function addFiles(list) {
    const next = [...files,...list];
    if (next.length>10 || next.reduce((n,f)=>n+f.size,0)>5242880 ||
        next.some(f=>!f.size || !/^(application\/pdf|image\/(png|jpeg))$/.test(f.type)))
      return error("Choose up to 10 PDF, JPEG or PNG files, 5 MB total.");
    error("");
    setFiles(next);
  }
  return (
    <>
    <header className="voucher-top">
      <h1>{receipt?"Receipt":"Payment"} Voucher</h1>
      <form className="voucher-find" onSubmit={e=>{
        e.preventDefault();
        const no=search.trim().replace(/^#|^[PR]V-\d{4}-/i,"").replace(/^0+(?=\d)/,"");
        setMatches(register.filter(r=>String(r.voucher)===no));
      }}>
        <i className="fa fa-search"/>
        <input aria-label="Find voucher number" required placeholder="Find Voucher No..." value={search} onChange={e=>{setSearch(e.target.value);setMatches(null)}}/>
        <button>Find</button>
      </form>
      <button className="voucher-post" form="voucher-entry" disabled={busy || balance===null || (!receipt && total>balance) || total<=0}>
        <i className="fa fa-check-circle-o"/> {busy?"Posting…":"Submit Voucher"}
      </button>
    </header>
    {matches && <section role="status"><button style={{float:"right"}} onClick={()=>setMatches(null)}>Close</button>
      {!matches.length && "No matching voucher in this financial year."}
      {matches.map((r,i)=><div key={i}><b>#{r.voucher} · {r.day} · {r.mode} · {money(cents(r.amount))}</b>
        <p>{r.payee} · {r.ledger} · {r.details}</p><Documents row={r} receipt={receipt}/></div>)}
    </section>}
    <form id="voucher-entry" onSubmit={save}>
      <section className="voucher-info">
        <h3><i className="fa fa-file-text-o"/> {receipt?"Receipt Details":"Voucher Info"}</h3>
        <div className={amountField ? "voucher-fields with-payment-amount" : "voucher-fields"}>
          <label>Voucher Number{receipt && <i aria-hidden="true" className="fa fa-tag receipt-icon"/>}<input readOnly value="Auto on submission"/></label>
          {field("Voucher Date","date",{type:"date",max:today,required:true})}
          {select("Branch","branchId",options)}
          {select("Payment Mode","mode",[["bank","Bank"],["cash","Cash"]].filter(([key])=>!modes || modes.includes(key)))}
          {select(receipt?"Payment Type":"Paid From (Bank / Cash Account)","bankCode",accounts?.banks.length ? accounts.banks.map(b=>[String(b.account_code),b.account_name]):[["","No payment account"]])}
          <div className="voucher-balance"><i className={receipt?"fa fa-credit-card":"fa fa-line-chart"}/><span>Balance<strong>{balance===null?"—":money(balance)}</strong></span><i className="fa fa-check-circle"/></div>
          <label>Account Head<Select label="Account Head" value={lines[0].code} items={[["","Select Account Head"],...(accounts?.heads||[]).map(a=>[String(a.account_code),a.account_name])]}
            onChange={code=>update([{...lines[0],code},...lines.slice(1)])}/></label>
          {amountField}
          {field("UTR / Cheque Number","ref",{maxLength:50})}
          {field("Narration / Remarks","note",{placeholder:receipt?"Enter receipt details":"Enter payment purpose"})}
          {extraFields}
        </div>
      </section>
      <section className="voucher-docs">
        <strong>Supporting Documents &amp; Attachments</strong>
        {receipt && <span className="receipt-size" role="status">{files.length ? files.length+" selected · "+(files.reduce((n,f)=>n+f.size,0)/1048576).toFixed(2)+" / 5 MB" : "Optional"}</span>}
        <div>
          <label className="voucher-drop" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();addFiles(e.dataTransfer.files)}}>
            <input type="file" multiple accept="application/pdf,image/png,image/jpeg" onChange={e=>{addFiles(e.target.files);e.target.value=""}}/>
            <i className="fa fa-cloud-upload"/><span>Click or drag files to upload<small>PDF, JPEG, PNG · 5 MB total</small></span>
          </label>
          {files.map((file,i)=><div className="voucher-file" key={i}><i aria-hidden="true" className={receipt ? (file.type==="application/pdf" ? "fa fa-file-pdf-o" : "fa fa-file-image-o") : "fa fa-file-o"}/><span title={file.name}>{file.name}<small>{(file.size/1024).toFixed(1)} KB · Ready to upload</small></span>
            <button type="button" aria-label={"Remove "+file.name} onClick={()=>setFiles(files.filter((_,j)=>i!==j))}>×</button></div>)}
        </div>
      </section>
      {err && <section role="alert">{err}</section>}
      {children}
    </form>
    </>
  );
}
export function Documents({row,receipt=false}) {
  const url=api+(receipt?"receipts":"payments")+"/documents";
  const [docs,setDocs]=useState([]);
  const [failure,fail]=useState("");
  useEffect(()=>{
    let active=true;
    const query=new URLSearchParams({mode:row.mode,branch:row.branch,voucher:row.voucher});
    apiFetch(url+"?"+query).then(r=>active && setDocs(Array.isArray(r?.files) ? r.files : []))
      .catch(e=>active && fail(e.message));
    return ()=>{active=false};
  },[row,url]);
  return <div>{failure}{docs.map(d=><a key={d.id} style={{marginRight:16}} href={url+"/"+d.id} download>{d.name}</a>)}</div>
}
