import React,{useState,useEffect} from 'react';
import {apiFetch} from '../../api/client';
import {useAuth} from '../../context/AuthContext';
import {isAdminUser,pickInitialBranchId} from '../../utils/branchAccess';
import './AccountHead.css';

const url='/api/accounting/heads';
const empty={groupCode:'',accountName:'',openingType:'Credit',openingAmt:'0.00',active:1};
export default function AccountHeadPage(){
 const {user}=useAuth();
 const [{branches,groups},init]=useState({branches:[],groups:[]});
 const [branch,setBranch]=useState('');
 const [rows,setRows]=useState([]);
 const [form,set]=useState(empty);
 const [filter,filterBy]=useState('');
 const [busy,lock]=useState(false);
 const [message,tell]=useState('');
 const [rev,reload]=useState(0);
 const top=React.useRef(null);
 useEffect(()=>{apiFetch('/api/accounting/init').then(data=>{
  init(data);setBranch(pickInitialBranchId(user,data.branches));
 }).catch(e=>tell(e.message))},[user.username]);
 useEffect(()=>{
  if(!branch)return;
  let current=true;
  setRows([]);
  apiFetch(url+'?groupCode=All&branchId='+encodeURIComponent(branch)).then(r=>{
   if(current)setRows((r.rows||[]).sort((a,b)=>String(a.account_name).localeCompare(String(b.account_name))));
  }).catch(e=>{if(current)tell(e.message)});
  return ()=>{current=false};
 },[branch,rev]);
 const edit=r=>{
  if(!r)return;
  set({entryId:r.entryid,code:r.account_code,branchId:r.Branch_ID,accountName:r.account_name,groupCode:String(r.group_code),
   openingAmt:r.opening_amt??0,openingType:/^(dr|debit)$/i.test(String(r.opening_type).trim())?'Debit':'Credit',active:r.IsActive??undefined,
   creditLimit:r.credit_limit,creditDays:r.credit_days,shortName:r.short_name,address:r.address,pan:r.pan,mobile:r.mobile,email:r.email,city:r.city});
  tell('');top.current.scrollIntoView({block:'center'});
 };
 // Group only bank heads in the all-branch picker. Keep each editable row intact.
 const choices=new Map();
 for(const row of rows){
  if(form.groupCode && String(row.group_code)!==form.groupCode)continue;
  const bank=branch==='All' && String(row.group_code)==='2' && row.account_code!=null;
  const key=bank ? JSON.stringify([String(row.account_code),String(row.account_name).trim().toLowerCase()]) : String(row.entryid);
  if(!choices.has(key))choices.set(key,{key,bank,row,entries:[]});
  choices.get(key).entries.push(row);
 }
 const selected=choices.get(form.bankKey);
 function chooseHead(key){
  const choice=choices.get(key);
  if(choice?.entries.length===1)return edit(choice.row);
  set({...empty,groupCode:form.groupCode,bankKey:key,code:choice?.row.account_code});
  tell('');
 }
 function chooseBranch(value){
  tell('');
  if(selected){
   const match=selected.entries.find(r=>String(r.Branch_ID)===value);
   if(match)edit(match);
   else set({...empty,groupCode:form.groupCode});
  }
  setBranch(value);
 }
 const id=String(form.branchId||branch);
 const branchName=branches.find(b=>String(b.Branch_ID)===id)?.Branch;
 async function save(remove){
  if(busy)return;
  if(remove){if(!window.confirm('Delete this Account Head?'))return}
  else if(!branchName||id==='All')return tell('Select one branch before saving.');
  lock(true);
  try{
   const res=await apiFetch(remove?url+'/'+remove:url,remove?{method:'DELETE'}:{method:'POST',body:JSON.stringify({...form,branchId:id,branchName})});
   tell(res.message);set(empty);reload(x=>x+1);
  }catch(e){tell(e.message)}finally{lock(false)}
 }
 const counts=[rows.length,0,0,0,0];
 for(const r of rows){
  const group=groups.find(g=>String(g.group_code)===String(r.group_code));
  const cr=/^cr/i.test(r.opening_type);
  if(group?.close_to==='Balance Sheet')counts[cr?2:1]++;
  if(group?.close_to==='P/L Account')counts[cr?3:4]++;
 }
 const options=groups.map(g=><option key={g.group_code} value={g.group_code}>{g.group_name}</option>);
 const bind=k=>({value:form[k]??'',onChange:e=>set({...form,[k]:e.target.value})});
 return <div className="ahm" ref={top}>
 <header><strong>NMF ERP</strong><b>NIRMALDHARA MICRO FOUNDATION</b><h1>Account Head Master ({branches.find(b=>b.Branch_ID===branch)?.Branch||'All Branch'})</h1>
 {['Total','Assets (Dr)','Liabilities (Cr)','Income (Cr)','Expense (Dr)'].map((x,i)=><span key={x}>{x}: <b>{counts[i]}</b></span>)}</header>
 {message&&<div role="status" className="alert alert-info">{message}</div>}
 <form onSubmit={e=>{e.preventDefault();if(form.entryId||form.create)save()}}>
 <fieldset disabled={busy}>
 <label>1. Branch *<select disabled={!!form.entryId} value={id} onChange={e=>{chooseBranch(e.target.value)}}>
 {isAdminUser(user)&&<option value="All">All Branch</option>}
 {branches.map(b=><option key={b.Branch_ID} value={b.Branch_ID} disabled={!!selected&&!selected.entries.some(r=>String(r.Branch_ID)===String(b.Branch_ID))}>{b.Branch}</option>)}</select></label>
 <label>2. Head Code *<input readOnly value={form.code??''} placeholder="Auto on save"/></label>
 <label>3. Account Group *<select required {...bind('groupCode')} onChange={e=>set({...form,groupCode:e.target.value,bankKey:undefined,code:selected?undefined:form.code})}><option value="">Select group</option>{options}</select></label>
 <div><button className="new" type="button" onClick={()=>set({...empty,groupCode:form.groupCode,openingType:form.entryId||form.create?empty.openingType:form.openingType,create:!form.create})}>{form.create?'Select Head':'+ Create Head'}</button>
 <label htmlFor="ah-name">4. Account Head Name *</label>
 {form.entryId||form.create?<input id="ah-name" required {...bind('accountName')}/>:<select id="ah-name" value={selected?.key||''} onChange={e=>chooseHead(e.target.value)}>
 <option value="">Select Account Head (Ascending) or Create...</option>
 {[...choices.values()].map(({key,bank,row:r})=><option value={key} key={key}>{r.account_name} · {bank?'':(r.BranchName||r.Branch)+' · '}{r.account_code}</option>)}</select>}</div>
 {selected&&<div role="status" style={{gridColumn:'1 / -1',padding:'9px 12px',background:'#eaf4ff',color:'#174675',borderRadius:6}}>
 <i className="fa fa-bank" aria-hidden="true"/> <b>{selected.entries.length} branches</b> · Choose a branch in Step 1 to view or edit its balance and status.
 </div>}
 <label>5. Normal Balance (Dr/Cr)<select disabled={!!selected} {...bind('openingType')}><option value="Debit">Dr (Debit)</option><option value="Credit">Cr (Credit)</option></select></label>
 <label>6. Opening Balance (₹)<input disabled={!!selected} type="number" required step="0.01" {...bind('openingAmt')}/></label>
 <label>7. Status<select disabled={!!selected} {...bind('active')}>{form.entryId && form.active===undefined && <option value="">Unspecified</option>}<option value="1">Active</option><option value="0">Inactive</option></select></label>
 <div className="buttons"><button disabled={!form.create}>+ Save Head</button><button disabled={!form.entryId}>✓ Update</button><button type="button" onClick={()=>{set(empty);tell('');filterBy('')}}>Reset</button></div>
 </fieldset>
 <details><summary>Additional details</summary><fieldset disabled={busy||!!selected}>{Object.entries({shortName:'Short Name',pan:'PAN No',mobile:'Mobile',address:'Address'}).map(([k,v])=><label key={k}>{v}<input {...bind(k)}/></label>)}</fieldset></details>
 </form>
 <div className="panel panel-default"><div className="panel-heading">Account Heads　<select aria-label="Filter group" value={filter} onChange={e=>filterBy(e.target.value)}><option value="">All Groups</option>{options}</select></div>
 <div className="table-responsive"><table className="table table-bordered table-striped table-condensed"><thead><tr>{['Code','Account Name','Group','Branch','Opening','Type','Status','Actions'].map(x=><th key={x}>{x}</th>)}</tr></thead>
 <tbody>{rows.filter(r=>!filter||String(r.group_code)===filter).map(r=><tr key={r.entryid}><td>{r.account_code}</td><td>{r.account_name}</td><td>{r.group_name}</td><td>{r.BranchName||r.Branch}</td><td>{r.opening_amt}</td><td>{r.opening_type}</td><td>{r.IsActive==null?'Unspecified':Number(r.IsActive)?'Active':'Inactive'}</td><td><button disabled={busy} className="btn btn-xs btn-info" onClick={()=>edit(r)}>Edit</button> <button disabled={busy} className="btn btn-xs btn-danger" onClick={()=>save(r.entryid)}>Delete</button></td></tr>)}</tbody></table></div></div>
 </div>
}

