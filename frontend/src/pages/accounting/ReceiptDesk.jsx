import Chart from "chart.js/auto";
import React, { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { apiFetch } from "../../api/client";
import "./PaymentDesk.css";
import { VoucherEntry, Documents, readAttachments } from "./VoucherEntry";

const api = "/api/accounting/";
const money = (n) =>
  "₹" +
  Number(n / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
const cents = (x) => Math.round(Number(x || 0) * 100);
const line = () => ({ code: "", description: "", amount: "", tax: "" });
const kinds = ["Fees", "Savings", "Penalty", "Income", "Other"];
function Select({ items, value, onChange, label }) {
  return (
    <select
      aria-label={label}
      required
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {items.map((x) => {
        const [v, l] = Array.isArray(x) ? x : [x, x];
        return (
          <option key={v} value={v}>
            {l}
          </option>
        );
      })}
    </select>
  );
}
function unpack(row) {
  const [
    tag,
    payee,
    kind,
    category,
    mobile,
    reference,
    note,
    description,
    tax,
  ] = String(row.narration || "").split("|");
  const known = tag === "RV" && tax;
  return {
    ...row,
    payee: known ? payee : row.ledger,
    kind: known ? kind : row.ledger,
    reference: reference || row.ref,
    details: known
      ? [category, mobile, reference, note, description, tax]
          .filter(Boolean)
          .join(" · ")
      : row.narration,
  };
}
export default function ReceiptDesk({ type, legacy }) {
  const [data, setData] = useState(null),
    [form, setForm] = useState(true),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const [period, setPeriod] = useState("This Month"),
    [f, setF] = useState({}),
    [detail, setDetail] = useState(null);
  const [page,setPage]=useState(0);
  useEffect(()=>setPage(0),[period,f,data]);
  function reload() {
    apiFetch(api + "receipts")
      .then((d) =>
        setData({
          ...d,
          rows: d.rows
            .map(unpack)
            .sort(
              (a, b) => b.day.localeCompare(a.day) || b.voucher - a.voucher,
            ),
        }),
      )
      .catch((e) => setError(e.message));
  }
  useEffect(() => {
    reload();
  }, []);
  if (!data)
    return <div className="pv">{error || "Loading receipt vouchers…"}</div>;
  const { today, start, branches, rows } = data;
  const week = new Date(today + "T00:00:00Z");
  week.setUTCDate(week.getUTCDate() - ((week.getUTCDay() + 6) % 7));
  const month = today.slice(0, 7) + "-01";
  const from = {
    "This Month": month,
    Today: today,
    "This Week": week.toISOString().slice(0, 10),
    "Financial Year": start,
  }[period];
  const opts = branches.map((b) => [String(b.Branch_ID), b.Branch]);
  const names = Object.fromEntries(opts);
  const scoped = rows.filter(
    (r) =>
      (!f.branch || r.branch === f.branch) &&
      (!f.kind || r.kind === f.kind) &&
      (!f.user || String(r.creator) === f.user) &&
      [r.voucher, r.payee, r.reference, r.ledger, r.details]
        .join(" ")
        .toLowerCase()
        .includes((f.search || "").trim().toLowerCase()),
  );
  const shown = scoped.filter((r) => r.day >= from);
  const sum = (a) => a.reduce((s, r) => s + cents(r.amount), 0);
  const monthly=scoped.filter(r=>r.day>=month);
  const byMode=r=>r.mode==='cash'?'Cash':/\bupi\b/i.test(r.narration)?'UPI':'Bank';
  const modes=['Cash','Bank','UPI'].map(m=>sum(shown.filter(r=>byMode(r)===m)));
  const stats=[
    ["Today's Receipts",money(sum(scoped.filter(r=>r.day===today))),'money'],
    ['Monthly Receipts',money(sum(monthly)),'calendar'],
    ['Cash Receipts',money(modes[0]),'money'],['Bank Receipts',money(modes[1]),'bank'],
    ['UPI Receipts',money(modes[2]),'mobile'],['Pending Approvals','—','bell-o'],
    ['Posted Receipts',shown.length,'check-circle-o'],
    ['Avg Daily Collection',money(Math.round(sum(monthly)/Number(today.slice(8)))),'line-chart']
  ];
  const days={};
  for(const r of shown) days[r.day]=(days[r.day]||0)+cents(r.amount);
  const dates=Object.keys(days).sort();
  const headers = [
    "Voucher",
    "Date",
    "Received From",
    "Type",
    "Mode",
    "Amount",
    "Branch",
    "Status",
    "Created By",
  ];
  const cells = (r) => [
    r.voucher,
    r.day.split("-").reverse().join("/"),
    r.payee,
    r.kind,
    byMode(r),
    money(cents(r.amount)),
    names[r.branch] || r.branch,
    "Posted",
    r.creator,
  ];
  function download() {
    const csv = [headers, ...shown.map(cells)]
      .map((row) =>
        row
          .map(
            (x) =>
              '"' +
              String(x ?? "")
                .replace(/^([=+@-])/, "'$1")
                .replaceAll('"', '""') +
              '"',
          )
          .join(","),
      )
      .join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob(["\uFEFF", csv], { type: "text/csv" }),
    );
    a.download = "Receipts-" + from + ".csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  const filter = (key, label, items) => (
    <Select
      label={label}
      items={[["", label], ...items]}
      value={f[key] || ""}
      onChange={(v) => setF({ ...f, [key]: v })}
    />
  );
  return (
    <main className={form ? "pv voucher-new receipt-new" : "pv"}>
      <nav>
        <Link to="/accounts">←　Back to Accounts</Link>
        <span>
          <i className="fa fa-home"/> Home　/　<i className="fa fa-book"/> Accounts　/　<i className="fa fa-file-text-o"/> <b>Receipt Voucher</b>{form && "　/　New"}
        </span>
        {form && <><button onClick={()=>setForm(false)}>View Register</button><button onClick={legacy}>Classic Entry</button></>}
        <Link to="/dashboard">⊞　Dashboard</Link>
      </nav>
      {!form && <header>
        <div>
          <h1>Receipt Voucher Management</h1>
          All incoming receipts — EMI, savings, fees, penalties & income
        </div>
            <button
              className="blue"
              onClick={() => {
                setForm(true);
                setMessage("");
              }}
            >
              ＋　Create Receipt Voucher
            </button>
            <button onClick={download}>
              <i className="fa fa-download" />
              　Export
            </button>
      </header>}
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {form ? (
        <Entry
          register={rows}
          modes={data.modes}
          mode={type.split("-")[0]}
          today={today}
          options={opts}
          branch={f.branch || opts[0]?.[0]}
          done={(numbers) => {
            setMessage("Posted voucher " + numbers.join(", "));
            setForm(false);
            setF({});
            setPeriod("Financial Year");
            reload();
          }}
        />
      ) : (
        <>
          <div className="pv-stats">
            {stats.map(([name, value, icon]) => (
              <section
                key={name}
                title={
                  value === "—"
                    ? "Not configured in the existing receipt ledger"
                    : name
                }
              >
                <div>
                  <small>{name}</small>
                  <strong>{value}</strong>
                </div>
                <i className={"fa fa-" + icon} />
              </section>
            ))}
          </div>
          <div className="rvcharts">
            <Graph title="Daily Collection Trend" labels={dates} values={dates.map(d=>days[d])}/>
            <Graph title="Cash vs Bank vs UPI" labels={['Cash','Bank','UPI']} values={modes} pie/>
          </div>
          <section>
            <h3>
              <i className="fa fa-filter" />
              　Search & Filters
            </h3>
            <div className="pv-tabs">
              {["Today", "This Week", "This Month", "Financial Year"].map(
                (x) => (
                  <button
                    key={x}
                    className={period === x ? "blue" : ""}
                    onClick={() => setPeriod(x)}
                  >
                    {x}
                  </button>
                ),
              )}
            </div>
            <div className="pv-filters">
              <input
                type="search"
                placeholder="Voucher, payer, reference…"
                value={f.search || ""}
                onChange={(e) => setF({ ...f, search: e.target.value })}
              />
              {filter("branch", "All Branches", opts)}
              {filter(
                "kind",
                "All Types",
                [...new Set(rows.map((r) => r.kind).filter(Boolean))].sort(),
              )}
              {filter("status", "All Status", ["Posted"])}
              {filter("user", "All Users", [
                ...new Set(rows.map((r) => r.creator).filter(Boolean)),
              ])}
            </div>
          </section>
          <section className="pv-table">
            <h3>Receipt Voucher Register ({shown.length})</h3>
            <div>
              <table>
                <thead>
                  <tr>
                    {headers.map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {shown.slice(page*100,page*100+100).map((r, i) => (
                    <React.Fragment key={i}>
                      <tr>
                        {cells(r).map((x, j) => (
                          <td key={j}>
                            {j ? (
                              x
                            ) : (
                              <button
                                onClick={() =>
                                  setDetail(detail === r ? null : r)
                                }
                              >
                                #{x}
                              </button>
                            )}
                          </td>
                        ))}
                      </tr>
                      {detail === r && (
                        <tr>
                          <td colSpan="9">
                            {r.ledger} · {r.details || "No narration"}<Documents receipt row={r}/>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
            {shown.length>100 && <div className="pv-tabs">
             <button disabled={!page} onClick={()=>setPage(page-1)}>Previous</button>
             <span>Page {page+1} of {Math.ceil(shown.length/100)}</span>
             <button disabled={(page+1)*100>=shown.length} onClick={()=>setPage(page+1)}>Next</button>
            </div>}
            {!shown.length && (
              <center>No receipt vouchers match filters.</center>
            )}
          </section>
        </>
      )}
    </main>
  );
}
function Entry({ register, modes, mode, today, options, branch, done }) {
  const [p, set] = useState({
    branchId: branch,
    mode,
    date: today,
    kind: kinds[0],
    category: "Counter",
    bankCode: "",
  });
  const [lines, update] = useState([line()]),
    [accounts, load] = useState(null),
    [balance, show] = useState(null),
    [err, error] = useState(""),
    [busy, lock] = useState(false);
  const [files,setFiles] = useState([]);
  const patch = (o) => set((old) => ({ ...old, ...o }));
  useEffect(() => {
    let active = true;
    load(null);
    error("");
    apiFetch(api + "branch-accounts?branchId=" + encodeURIComponent(p.branchId))
      .then((a) => {
        if (!active) return;
        const banks = a.banks.filter(
          (b) => (Number(b.group_code) === 7) === (p.mode === "cash"),
        );
        load({
          banks,
          heads: a.parties.filter(
            (a) => ![2, 7, 12].includes(Number(a.group_code)),
          ),
        });
        patch({ bankCode: String(banks[0]?.account_code ?? "") });
      })
      .catch((e) => active && error(e.message));
    return () => {
      active = false;
    };
  }, [p.branchId, p.mode]);
  useEffect(() => {
    let active = true;
    show(null);
    if (p.bankCode)
      apiFetch(
        api +
          "account-balance?" +
          new URLSearchParams({
            branchId: p.branchId,
            accountCode: p.bankCode,
          }),
      )
        .then((b) => active && show(cents(b.balance)))
        .catch((e) => active && error(e.message));
    return () => {
      active = false;
    };
  }, [p.bankCode, p.branchId]);
  const field = (label, k, attrs = {}) => (
    <label>
      {label}
      <input
        {...attrs}
        value={p[k] || ""}
        onChange={(e) => patch({ [k]: e.target.value })}
      />
    </label>
  );
  const select = (label, k, items) => (
    <label>
      {label}
      {k === "mode" && <i aria-hidden="true" className={"receipt-icon fa " + (p.mode==="cash"?"fa-money":"fa-bank")} />}
      <Select
        label={label}
        items={items}
        value={p[k]}
        onChange={(v) => {
          if (["branchId", "mode", "bankCode"].includes(k)) show(null);
          if (k === "branchId") update(lines.map((l) => ({ ...l, code: "" })));
          patch({
            ...(k==="mode"?{category:"Counter"}:{}),
            ...(["branchId", "mode"].includes(k) ? { bankCode: "" } : {}),
            [k]: v,
          });
        }}
      />
    </label>
  );
  const sum = (k) => lines.reduce((a, b) => a + cents(b[k]), 0);
  const total = sum("amount") + sum("tax");
  async function save(e) {
    e.preventDefault();
    if (
      busy ||
      balance === null ||
      
      !total ||
      !confirm(
        "Post " +
          lines.length +
          " receipt voucher(s) for " +
          money(total) +
          " to " +
          p.payee +
          "?",
      )
    )
      return;
    lock(true);
    error("");
    try {
      const attachments = await readAttachments(files);
      const r = await apiFetch(api + "receipts", {
        method: "POST",
        body: JSON.stringify({ ...p, lines, attachments }),
      });
      done(r.numbers);
    } catch (e) {
      error(e.message);
      lock(false);
    }
  }
  return (
    <VoucherEntry receipt extraFields={mode === "cash" && <>
      {field("Received From Name", "payee", {required: true, placeholder: "Payer name"})}
      <label>Receipt Amount (₹)
        <input type="number" required min="0.01" step="0.01" placeholder="0.00"
          value={lines[0].amount ?? ""}
          onChange={e => update([{...lines[0], amount: e.target.value}])} />
      </label>
    </>} {...{register,files,setFiles,error,err,busy,balance,total,save,field,select,Select,options,modes,today,accounts,lines,update}}>
      {mode !== "cash" && <>
      <div>
        <section>
          <h3>Payer Details</h3>
          <div className="pv-details">
            {select("Receipt Type", "kind", kinds)}
            {field("Received From Name", "payee", {
              placeholder: "Payer name",
              required: true,
            })}
            {field("Received From Mobile", "mobile", {
              placeholder: "10-digit mobile",
              pattern: "[0-9]{10}",
              maxLength: 10,
            })}
            {select("Collection Source", "category", [
              "Counter", ...(p.mode==="bank"?["UPI"]:[]),
              "Employee",
              "Customer",
              "Other",
            ])}
          </div>
        </section>
        <section className="pv-table">
          <h3>
            Receipt Lines (Credit)
            <button
              type="button"
              disabled={lines.length >= 25}
              onClick={() => update([...lines, line()])}
            >
              ＋ Add Line
            </button>
          </h3>
          {lines.map((l, i) => {
            const change = (key, v) =>
              update(lines.map((a, j) => (i === j ? { ...a, [key]: v } : a)));
            return (
              <div className="pv-line" key={i}>
                <label>
                  Ledger
                  <Select
                    label="Ledger"
                    value={l.code}
                    items={[
                      ["", "Select ledger"],
                      ...(accounts?.heads || []).map((a) => [
                        String(a.account_code),
                        a.account_name,
                      ]),
                    ]}
                    onChange={(v) => change("code", v)}
                  />
                </label>
                {["description", "amount", "tax"].map((k) => (
                  <label key={k}>
                    {k === "tax" ? "Late Penalty (₹)" : k}
                    <input
                      {...(k === "description"
                        ? {}
                        : {
                            type: "number",
                            step: ".01",
                            min: k === "amount" ? ".01" : 0,
                            required: k === "amount",
                          })}
                      value={l[k]}
                      onChange={(e) => change(k, e.target.value)}
                    />
                  </label>
                ))}
                <label>
                  Total<strong>{money(cents(l.amount) + cents(l.tax))}</strong>
                </label>
                <button
                  type="button"
                  aria-label="Remove line"
                  disabled={lines.length === 1}
                  onClick={() => update(lines.filter((_, j) => j !== i))}
                >
                  ×
                </button>
              </div>
            );
          })}
        </section>
        <section><h3>Accounting Impact</h3>
          <p>Dr. {accounts?.banks.find(b=>String(b.account_code)===p.bankCode)?.account_name || 'Receipt account'} · {money(total)}</p>
          {lines.map((l,i)=><p key={i}>Cr. {accounts?.heads.find(a=>String(a.account_code)===l.code)?.account_name||'Select ledger'} · {money(cents(l.amount)+cents(l.tax))}</p>)}
          <strong>Grand Total　{money(total)}</strong>
          <p>Ledger receipt only. Use EMI Collection to apply a loan instalment.</p></section>
      </div>
      <section>
        <h3>Receipt Summary</h3>
        {[
          ["Account Balance", balance],
          ["Receipt Amount", sum("amount")],
          ["Late Penalty", sum("tax")],
          ["Total Receipt", total],
        ].map(([name, v]) => (
          <p key={name}>
            {name}
            <b>{v === null ? "—" : money(v)}</b>
          </p>
        ))}
        {lines.length > 1 && (
          <p>Each line posts as a separate voucher in one transaction.</p>
        )}
        <p>Penalty is included in the selected ledger credit.</p>
        {err && <p role="alert">{err}</p>}
        <button
          className="blue"
          disabled={busy || balance === null ||  total <= 0}
        >
          {busy ? "Posting…" : "Post Receipt"}
        </button>
      </section>
      </>}
    </VoucherEntry>
  );
}

function Graph({title,labels,values,pie}){
 const [canvas,setCanvas]=useState(null);
 useEffect(()=>{
  if(!canvas)return;
  const chart=new Chart(canvas,{type:pie?'pie':'line',data:{labels,datasets:[{label:'Receipts (INR)',data:values.map(v=>v/100),borderColor:pie?'white':'#059669',backgroundColor:pie?['#059669','#2563eb','#9333ea']:'#059669',tension:.28}]},options:{maintainAspectRatio:false,plugins:{legend:{display:!!pie,position:'bottom'}}}});
  return ()=>chart.destroy();
 },[canvas,labels,values,pie]);
 return <section><h3>{title}</h3><div style={{height:190}}><canvas aria-label={title} ref={setCanvas}/></div></section>
}
