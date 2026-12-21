import React, { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { apiFetch } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { isAdminUser, pickInitialBranchId } from '../../utils/branchAccess';
import './ProfitLoss.css';

const currency = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
});
const money = (n) => currency.format(Number(n));
const dateLabel = (d) =>
  new Date(d).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
const periodLabel = (a, b) => dateLabel(a) + ' – ' + dateLabel(b);
const tone = (n) => (Number(n) < 0 ? 'red' : Number(n) > 0 ? 'green' : 'blue');
const paths = {
  income: 'M12 3v13m-5-5 5 5 5-5M4 16v5h16v-5',
  expense: 'M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5',
  profit: 'M3 18 10 11l4 4 7-10m-6 0h6v6',
  loss: 'M3 6l7 7 4-4 7 10m-6 0h6v-6',
  margin: 'M5 19 19 5M9 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M19 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  compare: 'M4 20V10m8 10V4m8 16v-7',
  branch: 'M4 21V4h12v17M16 10h5v11H2M8 9h4m-4 5h4',
  ledger: 'M5 3h15v18H5zM9 3v18m3-13h5m-5 5h5',
};
function Icon({ name }) {
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      stroke="currentColor"
      fill="none"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
function preset(period, branchId, end) {
  const toDate = end || new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const month = Number(toDate.slice(5, 7));
  const start = period === 'Yearly' ? 1 : period === 'Quarterly' ? month - ((month - 1) % 3) : month;
  return { period, branchId, toDate, fromDate: toDate.slice(0, 5) + String(start).padStart(2, '0') + '-01' };
}
function Tile({ label, value, icon, color }) {
  return (
    <article className={'pl-tile ' + color}>
      <div>
        {icon && <Icon name={icon} />}
        <span title={label}>{label}</span>
      </div>
      <strong title={value}>{value}</strong>
      
    </article>
  );
}
function Box({ title, icon, color = 'blue', children, side }) {
  return (
    <section className={'pl-box ' + color}>
      <header>
        {icon && <Icon name={icon} />}
        <h3>{title}</h3>
        {side}
      </header>
      {children}
    </section>
  );
}
const metrics = ['totalIncome', 'totalExpenses', 'netProfit', 'principal', 'unallocated', 'margin'];
const names = ['Income', 'Expenses', 'Net P&L', 'Principal recovered', 'Review', 'Margin'];
const metric = (r, k) => (k === 'margin' ? (r[k] == null ? '—' : r[k] + '%') : money(r[k]));
function Breakdown({ rows, first, data }) {
  return (
    <table>
      <thead>
        <tr>
          <th>{first}</th>
          {names.map((n) => (
            <th key={n}>{n}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {[...rows, { ...data, name: rows.length > 1 ? 'Consolidated' : 'Total' }].map((r, i) => (
          <tr key={r.id || i + '-' + r.name} className={i === rows.length ? 'pl-total' : ''}>
            <th>{r.name}</th>
            {metrics.map((k, j) => (
              <td key={k} data-label={names[j]} className={k === 'netProfit' ? 'pl-net ' + tone(r[k]) : ''}>
                {metric(r, k)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
const ledgerNames = ['Date', 'Branch', 'Category', 'Ledger head', 'Amount'];
const ledgerValues = (r) => [r.date, r.branch, r.category, r.head, Number(r.amount)];
function Ledger({ rows }) {
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(75);
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const before = () => flushSync(() => setPrinting(true));
    const after = () => setPrinting(false);
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, []);
  const filtered = printing
    ? rows
    : rows.filter((r) => ledgerValues(r).join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <Box
      title="Income & Expense Ledger"
      icon="ledger"
      side={
        <input
          aria-label="Filter ledger"
          placeholder="Find date, branch or head"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setLimit(75);
          }}
        />
      }
    >
      <p>
        Daily totals by branch and ledger head · {filtered.length} lines · Principal and review lines are
        excluded from P&L.
      </p>
      <table className="pl-ledger">
        <thead>
          <tr>
            {ledgerNames.map((n) => (
              <th key={n}>{n}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {filtered.slice(0, printing ? rows.length : limit).map((r, i) => (
            <tr key={i}>
              {ledgerValues(r).map((v, j) => (
                <td key={j} data-label={ledgerNames[j]}>
                  {j === 4 ? money(v) : v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {filtered.length > limit && (
        <button type="button" onClick={() => setLimit(filtered.length)}>
          Show all {filtered.length} lines
        </button>
      )}
    </Box>
  );
}
function reports(d) {
  const fields = (r) => metrics.map((k) => (r[k] == null ? '—' : Number(r[k])));
  const breakdown = (label, rows) => [
    label,
    [label, ...names.slice(0, -1), 'Margin %'],
    [...rows.map((r) => [r.name, ...fields(r)]), ['Total', ...fields(d)]],
  ];
  return [
    [
      'Summary',
      ['Period', 'Income', 'Expenses', 'Net P&L', 'Principal', 'Review', 'Margin %'],
      [
        [d.from + ' to ' + d.to, ...fields(d)],
        [d.previousFrom + ' to ' + d.previousTo, ...fields(d.previous)],
      ],
    ],
    [
      'Details',
      ['Category', 'INR'],
      [...d.incomes, ...d.expenses]
        .map((r) => [r.particular, Number(r.amount)])
        .concat([
          ['Net profit', Math.max(0, +d.netProfit)],
          ['Net loss', Math.max(0, -d.netProfit)],
          ['Change vs previous month', Number((d.netProfit - d.previous.netProfit).toFixed(2))],
        ]),
    ],
    breakdown('Branch', d.branches),
    breakdown('Month', d.months),
    ['Ledger', ledgerNames, d.ledger.map(ledgerValues)],
  ];
}
async function download(d, format) {
  const title =
    'Cash P&L | ' +
    (d.branches.length === 1 ? d.branches[0].name : 'All branches') +
    ' | ' +
    d.from +
    ' to ' +
    d.to +
    ' | INR';
  const filename = 'Profit-Loss-' + d.from + '-' + d.to;
  const sections = reports(d);
  if (format === 'Excel') {
    const { default: write } = await import('write-excel-file/browser');
    const sheets = sections.map(([sheet, headers, rows]) => ({
      sheet,
      columns: headers.map((h, i) => ({ width: i === 0 ? 32 : 24 })),
      data: [
        [{ value: title, fontWeight: 'bold', span: headers.length }],
        headers.map((value) => ({ value, fontWeight: 'bold', backgroundColor: '#174971', color: '#ffffff' })),
        ...rows.map((row) =>
          row.map((value) =>
            typeof value === 'number'
              ? { value, type: Number, format: '#,##0.00' }
              : { value: String(value), type: String },
          ),
        ),
      ],
    }));
    await write(sheets, { worker: false }).toFile(filename + '.xlsx');
  } else {
    const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
    const pdf = new jsPDF({ orientation: 'landscape' });
    for (const [name, headers, rows] of sections) {
      let y = pdf.lastAutoTable ? pdf.lastAutoTable.finalY + 10 : 20;
      if (y > 175) {
        pdf.addPage();
        y = 20;
      }
      pdf.setFontSize(11).text(name, 12, y);
      autoTable(pdf, {
        startY: y + 3,
        margin: { top: 17, left: 12, right: 12 },
        head: [headers],
        body: rows.map((r) => r.map((v) => (typeof v === 'number' ? v.toFixed(2) : v))),
        headStyles: { fillColor: [20, 68, 108] },
        styles: { fontSize: 8, cellPadding: 1.5 },
        rowPageBreak: 'avoid',
      });
    }
    const pages = pdf.getNumberOfPages();
    for (let i = 1; i <= pages; i++) {
      pdf.setPage(i);
      pdf
        .setFontSize(10)
        .text(title, 12, 10)
        .text(i + ' / ' + pages, 267, 10);
    }
    pdf.save(filename + '.pdf');
  }
}
export default function ProfitLossPage() {
  const { user } = useAuth();
  const [branches, setBranches] = useState([]);
  const [filters, setFilters] = useState(() => preset('Monthly', 'All'));
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [history,setHistory]=useState([]); const [hidden,hide]=useState(false); const [view,setView]=useState("Consolidated"); const request = useRef(0);
  const pending = useRef(null);
  function changeCriteria(next) {
    setFilters(next);
    clearTimeout(pending.current);
    request.current++;
    setData(null);
    setBusy(false);
    if (next.fromDate && next.toDate && next.fromDate <= next.toDate) {
      pending.current = setTimeout(() => run(next), 250);
    }
  }
  async function run(f) {
    clearTimeout(pending.current);
    const token = ++request.current;
    setBusy(true);
    setError('');
    setData(null);
    try {
      const result = await apiFetch('/api/accounting/profit-loss?' + new URLSearchParams(f));
      if (token === request.current) {setData(result); setHistory(h=>[[new Date().toLocaleString("en-IN"),user?.username, result.totalIncome,result.totalExpenses,result.netProfit, result.from,result.to,result.branches.map(b=>b.name).join(", ")],...h]);}
    } catch (e) {
      if (token === request.current) setError(e.message);
    } finally {
      if (token === request.current) setBusy(false);
    }
  }
  useEffect(() => {
    let active = true;
    apiFetch('/api/accounting/init')
      .then(({ branches: list }) => {
        if (!active) return;
        const f = preset('Monthly', pickInitialBranchId(user, list));
        setBranches(list);
        setFilters(f);
        run(f);
      })
      .catch((e) => {
        if (active) {
          setError(e.message);
          setBusy(false);
        }
      });
    return () => {
      active = false;
      clearTimeout(pending.current);
      request.current++;
    };
  }, [user]);
  async function save(format) {
    setBusy(true);
    setError('');
    try {
      await download(data, format);
    } catch (e) {
      setError('Export failed. ' + e.message);
    } finally {
      setBusy(false);
    }
  }

const d=data
function quick(label,end=preset('Monthly').toDate){
 const f=preset(label==='Current Quarter'?'Quarterly':'Monthly',filters.branchId,end)
 const year=+end.slice(0,4),month=+end.slice(5,7),fy=year-(month<4)
 if(label==='Today') f.fromDate=end
 if(label==='Last Month'){
 f.toDate=new Date(Date.UTC(year,month-1,0)).toISOString().slice(0,10)
 f.fromDate=f.toDate.slice(0,8)+'01'
 }
 if(label==='Current FY') f.fromDate=fy+'-04-01'
 if(label==='Previous FY'){f.fromDate=(fy-1)+'-04-01';f.toDate=fy+'-03-31'}
 f.period=label
 setFilters(f); run(f)
}
function jump(id){
 const el=document.getElementById('pl-'+id)
 if(el.tagName==='DETAILS') el.open=true
 el.scrollIntoView({behavior:'smooth'})
}
const diff=d?Number((d.netProfit-d.previous.netProfit).toFixed(2)):0
return <main className="cash-pl">
<div className="pl-nav pl-box"><a href="/accounting/dashboard">← Back to Accounts</a> Home › Accounts › Profit &amp; Loss <a href="/dashboard">Dashboard</a></div>
<div className="pl-title"><div><h2>Profit &amp; Loss Statement</h2><small>Cash basis · Loan interest, fees, penalties, EMI collections, salary &amp; office expenses</small></div>
<div className="pl-actions">{['PDF','Excel'].map(type=><button key={type} disabled={!d||busy} onClick={()=>save(type)}>⇩　Export {type}</button>)}
<button disabled={!d||busy} onClick={()=>window.print()}>Print</button>
<button disabled={!d||busy} onClick={()=>{window.location.href='mailto:?subject=Profit%20%26%20Loss&body='+encodeURIComponent([periodLabel(d.from,d.to),d.branches.length===1?d.branches[0].name:'Consolidated',...names.slice(0,3).map((n,i)=>n+' '+metric(d,metrics[i]))].join('\n'))}}>✉　Email</button></div></div>
<div className="pl-tools"><button disabled={busy} form="pl-filter">⟳　Refresh Report</button>
{[['Compare Period','compare','compare'],['View Ledger Details','ledger','ledger'],['Branch Performance','branch','branch'],['Auditor View','audit','margin']].map(([label,id,icon])=><button key={id} disabled={!d} onClick={()=>jump(id)}><Icon name={icon}/>{label}</button>)}</div>
{d&&<Summary d={d}/>}
<form id="pl-filter" onSubmit={e=>{e.preventDefault();run(filters)}}>
<div className="pl-tools"><b>▽　Filters</b><button style={{marginLeft:'auto'}} type="button" onClick={()=>hide(!hidden)}>{hidden?'Show':'Hide'}</button></div>
<div className={hidden?'pl-hidden':'pl-fields'}>
<div className="pl-tools">{['Today','This Month','Last Month','Current Quarter','Current FY','Previous FY'].map(label=><button type="button" key={label} disabled={busy} className={(filters.period==='Monthly'?'This Month':filters.period)===label?'pl-search':''} onClick={()=>quick(label)}>{label}</button>)}</div>
<label>As On Date<input type="date" value={filters.toDate} disabled={busy} onChange={e=>{if(e.target.value)quick('This Month',e.target.value)}}/></label>
{['fromDate','toDate'].map((key,i)=><label key={key}>{i?'To':'From'} Date<input type="date" required min={i?filters.fromDate:undefined} value={filters[key]} onChange={e=>changeCriteria({...filters,[key]:e.target.value,period:'Custom'})}/></label>)}
<label>Branch<select required value={filters.branchId} onChange={e=>changeCriteria({...filters,branchId:e.target.value})}>
{isAdminUser(user)&&<option value="All">Consolidated</option>}{branches.map(b=><option key={b.Branch_ID} value={b.Branch_ID}>{b.Branch}</option>)}</select></label>
<label>Branch View<select value={view} onChange={e=>setView(e.target.value)}><option>Consolidated</option><option>Branch-wise</option></select></label>
<div className="pl-tools"><button disabled={busy} className="pl-search">Apply Filters</button><button type="button" disabled={busy} onClick={()=>{const f=preset('Monthly',pickInitialBranchId(user,branches));setFilters(f);setView('Consolidated');run(f)}}>Reset</button></div>
</div></form>
{busy&&<p role="status">{d?'Preparing export…':'Loading cash ledger…'}</p>}{error&&<p role="alert">{error}</p>}
{d&&<>
<div className="pl-period">{d.branches.length===1?d.branches[0].name:'Consolidated · '+d.branches.length+' branches'} · {periodLabel(d.from,d.to)} · Principal recovery excluded {money(d.principal)}</div>
{(+d.unallocated!==0||+d.previous.unallocated!==0)&&<aside>Review required · Unallocated receipts excluded — selected period {money(d.unallocated)}, previous month {money(d.previous.unallocated)}. Check splits before closing.</aside>}
{view==='Branch-wise'&&<Box title="Branch Details"><Breakdown rows={d.branches} first="Branch" data={d}/></Box>}
<div className="pl-pair"><Statement d={d}/><Statement d={d} expense/></div>
<div className="pl-box pl-strip">{[['Gross Profit',gross(d),'Income − Direct Expenses'],['Operating Profit',operating(d),'Gross − Operating Expenses'],['Net Profit',d.netProfit,'Income − Total Expenses']].map(([name,value,note])=><div key={name}>{name}<strong className={'pl-net '+(name==='Net Profit'?tone(value):'')}>{value==null?'—':money(value)}</strong><small>{note}</small></div>)}</div>
<details><summary>Calculation basis · Cash ledger</summary><p>Direct expenses use explicitly named direct expense heads. Other costs are operating expenses except Interest and Income Tax ({money(profits(d).other)}). Net P&amp;L includes all three. Service charges include document fees. Principal is excluded.</p></details>
<div className="pl-pair"><Analysis d={d}/><Analysis d={d} expense/></div>
<div id="pl-branch"><Box title="Branch-Wise Profitability"><ReportTable headers={['Branch','Income','Expenses','Profit','Profit %']} rows={d.branches.map(b=>[b.name,money(b.totalIncome),money(b.totalExpenses),money(b.netProfit),metric(b,'margin')])}/></Box></div>
<div className="pl-pair">{[['Monthly Income Trend','totalIncome'],['Monthly Expense Trend','totalExpenses'],['Profit Trend','netProfit'],['Branch Profit Comparison','branches'],['Income Distribution','incomes'],['Expense Distribution','expenses']].map(([title,k])=><Box key={k} title={title}><Plot d={d} field={k}/></Box>)}</div>
<Box title="Year-End Processing"><div className="pl-tags">{['Financial Year Closing','Profit Transfer','Reserve Fund Transfer','Retained Earnings Posting'].map(x=><span key={x}>{x}</span>)}</div><p>Net profit for period <b>{money(d.netProfit)}</b> — review before year-end closing. No postings made.</p></Box>
<div id="pl-audit"><Box title="Audit Trail" side={<button onClick={()=>csv(history)}>⇩　CSV</button>}><p>Current page session only · CSV includes dates and branch scope.</p><ReportTable headers={auditHeaders.slice(0,5)} rows={history.map(row=>row.slice(0,5).map((x,i)=>i<2?x:money(x)))}/></Box></div>
<details id="pl-compare"><summary>Compare Period · Previous Month</summary><Box title={periodLabel(d.previousFrom,d.previousTo)}><div className="pl-compare">{names.slice(0,3).map((n,i)=><span key={n}>{n} <b>{metric(d.previous,metrics[i])}</b></span>)}<strong>Change {money(diff)}</strong></div></Box><Box title="Monthly P&L"><Breakdown rows={d.months} first="Month" data={d}/></Box></details>
<details id="pl-ledger"><summary>View Ledger Details</summary><Ledger key={request.current} rows={d.ledger}/></details>
</>}
</main>
}
import Chart from 'chart.js/auto'
import {statement,profits} from './plGroups.mjs'
const gross=d=>profits(d).gross
const operating=d=>profits(d).op
function Summary({d}){
 const tiles=[['Total Income',money(d.totalIncome),'profit','green'],['Total Expenses',money(d.totalExpenses),'loss','red'],['Gross Profit',gross(d)==null?'—':money(gross(d)),'ledger','blue'],['Operating Profit',operating(d)==null?'—':money(operating(d)),'compare','purple'],[+d.netProfit<0?'Net Loss':'Net Profit',money(Math.abs(d.netProfit)),'profit',tone(d.netProfit)],['Interest Income',money(d.incomes[0].amount),'branch','navy'],['Expense Ratio',+d.totalIncome>0?(100*d.totalExpenses/d.totalIncome).toFixed(1)+'%':'—','margin','amber'],['Current Margin',metric(d,'margin'),'profit','blue']]
 return <><div className="pl-tiles">{tiles.map(([label,value,icon,color])=><Tile key={label} {...{label,value,icon,color}}/>)}</div>
<div className="pl-box pl-hero"><div>NET PROFIT / LOSS<strong className={'pl-net '+tone(d.netProfit)}>● {+d.netProfit<0?'Loss':'Profit'} — {money(Math.abs(d.netProfit))}</strong>{gross(d)==null?'Direct and operating expenses are not split in this ledger.':'Gross Profit '+money(gross(d))+' · Operating '+money(operating(d))}</div>{['Direct','Operating'].map(x=><div key={x}>{x} Expenses<br/><b>{money(x==='Direct'?profits(d).direct:profits(d).operating)}</b></div>)}</div></>
}
function Statement({d,expense}){
const groups=statement(d,expense)
const title=expense?'Expenses':'Income'
return <Box title={title} color={expense?'red':'green'}>{Object.entries(groups).map(([name,ids])=>{
const rows=ids
return <React.Fragment key={name}><div className="pl-group">{name}</div>{rows.map(r=><div className="pl-line" key={r.particular}><span>{r.particular}</span>{money(r.amount)}</div>)}<div className="pl-line pl-total">Total {name}<b>{money(rows.reduce((s,r)=>s+Math.round(+r.amount*100),0)/100)}</b></div></React.Fragment>})}
<div className="pl-line pl-total">TOTAL {title.toUpperCase()}<b>{money(expense?d.totalExpenses:d.totalIncome)}</b></div></Box>
}
function ReportTable({headers,rows}){
return <table><thead><tr>{headers.map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{rows.map((r,i)=><tr key={i}>{r.map((x,j)=><td key={j} data-label={headers[j]}>{x}</td>)}</tr>)}</tbody></table>
}
const ranked=rows=>rows.filter(r=>+r.amount!==0).sort((a,b)=>b.amount-a.amount)
function Analysis({d,expense}){
 const total=expense?d.totalExpenses:d.totalIncome
 return <Box title={(expense?'Expense':'Income')+' Analysis'}><ReportTable headers={[expense?'Expense Head':'Income Source','Amount','%']} rows={ranked(Object.values(statement(d,expense)).flat()).map(r=>[r.particular,money(r.amount),+total?(100*r.amount/total).toFixed(1)+'%':'—'])}/></Box>
}
function Plot({d,field}){
const ref=useRef()
const pie=['incomes','expenses'].includes(field),bar=field==='branches'
const rows=pie?ranked(Object.values(statement(d,field==="expenses")).flat()):bar?d.branches:d.months
const values=rows.map(r=>Number(r[pie?'amount':bar?'netProfit':field]))
const labels=rows.map(r=>r.particular||r.name)
const empty=!rows.length||(pie&&values.some(x=>x<0))
useEffect(()=>{
if(empty)return
const color=field==='totalExpenses'?'#d63650':field==='netProfit'?'#142f52':'#05966d'
const chart=new Chart(ref.current,{type:pie?'pie':bar?'bar':'line',data:{labels,datasets:[{label:bar?'Profit':field,data:values,backgroundColor:pie?['#069669','#183967','#3c80db','#eda536','#8267cb','#cf4050','#38abae','#67778f','#a48156']:bar?values.map(x=>x<0?'#ce354e':color):color+'20',borderColor:pie?'white':color,borderWidth:bar?0:1.6,tension:.35,fill:!pie&&!bar&&field!=='netProfit',pointRadius:field==='netProfit'?3:values.length===1?4:0}]},options:{responsive:true,maintainAspectRatio:false,animation:false,plugins:{legend:{display:pie||bar,position:'bottom',labels:{boxWidth:12}},tooltip:{callbacks:{label:c=>money(c.raw)}}},scales:pie?{}:{x:{grid:{display:false}},y:{beginAtZero:true,ticks:{maxTicksLimit:6,callback:v=>'₹'+new Intl.NumberFormat('en-IN',{notation:'compact'}).format(v)}}}}})
return ()=>chart.destroy()
},[d,field])
return <div className="pl-plot">{empty?<p>{rows.length?'Negative entries · See analysis above':'No entries in this period'}</p>:<canvas ref={ref} role="img" aria-label={labels.map((l,i)=>l+' '+money(values[i])).join(', ')}/>}</div>
}
const auditHeaders=['Generated At','Generated By','Income','Expenses','Net Profit','From','To','Branches']
function csv(rows){
const body=[auditHeaders,...rows].map(row=>row.map((v,i)=>{
const s=String(v??'')
return '"'+((i===1||i===7)&&/^\s*[=+@-]/.test(s)?"'":"")+s.replaceAll('"','""')+'"'
}).join(',')).join('\r\n')
const a=document.createElement('a')
a.href=URL.createObjectURL(new Blob(['\uFEFF',body],{type:'text/csv'}))
a.download='profit-loss-session.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
