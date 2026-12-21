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
const kinds = ["Office Expense", "Salary", "Vendor Payment", "Refund", "Other"];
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
  const known = tag === "PV" && tax;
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
export default function PaymentDesk({ type, legacy }) {
  const [data, setData] = useState(null),
    [form, setForm] = useState(true),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const [period, setPeriod] = useState("This Month"),
    [f, setF] = useState({}),
    [detail, setDetail] = useState(null);
  function reload() {
    apiFetch(api + "payments")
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
    return <div className="pv">{error || "Loading payment vouchers…"}</div>;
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
  const stats = [
    [
      "Today's Payments",
      scoped.filter((r) => r.day === today).length,
      "credit-card",
    ],
    ["Total Payment Amount", money(sum(shown)), "money"],
    ["Pending Approval", "—", "warning"],
    ["Approved Payments", "—", "check-circle-o"],
    ["Bank Payments", shown.filter((r) => r.mode === "bank").length, "bank"],
    ["Cash Payments", shown.filter((r) => r.mode === "cash").length, "money"],
    [
      "Monthly Amount",
      money(sum(scoped.filter((r) => r.day >= month))),
      "credit-card",
    ],
    ["High Value Payments", "—", "warning"],
  ];
  const headers = [
    "Voucher",
    "Date",
    "Payee",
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
    r.mode === "bank" ? "Bank Transfer" : "Cash",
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
    a.download = "Payments-" + from + ".csv";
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
    <main className={form ? "pv voucher-new" : "pv"}>
      <nav>
        <Link to="/accounting/dashboard">←　Back to Accounts</Link>
        <span>
          Home　›　Accounts　›　<b>Payment Voucher</b>{form && "　/　New"}
        </span>
        {form && <><button onClick={()=>setForm(false)}>View Register</button><button onClick={legacy}>Classic Entry</button></>}
        <Link to="/dashboard">⊞　Dashboard</Link>
      </nav>
      {!form && <header>
        <div>
          <h1>Payment Voucher Management</h1>
          All outgoing payments — expenses, salary, vendor, refunds & more
        </div>
            <button
              className="blue"
              onClick={() => {
                setForm(true);
                setMessage("");
              }}
            >
              ＋　Create Payment Voucher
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
                    ? "Not configured in the existing payment ledger"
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
                placeholder="Voucher, payee, reference…"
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
            <h3>Payment Voucher Register ({shown.length})</h3>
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
                  {shown.map((r, i) => (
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
                            {r.ledger} · {r.details || "No narration"}<Documents row={r}/>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
            {!shown.length && (
              <center>No payment vouchers match filters.</center>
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
    category: "Vendor",
    bankCode: "",
  });
  const [lines, update] = useState([line()]),
    [accounts, load] = useState(null),
    [balance, show] = useState(null),
    [err, error] = useState(""),
    [busy, lock] = useState(false);
  const [files, setFiles] = useState([]);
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
      <Select
        label={label}
        items={items}
        value={p[k]}
        onChange={(v) => {
          if (["branchId", "mode", "bankCode"].includes(k)) show(null);
          if (k === "branchId") update(lines.map((l) => ({ ...l, code: "" })));
          patch({
            ...(["branchId", "mode"].includes(k) ? { bankCode: "" } : {}),
            [k]: v,
          });
        }}
      />
    </label>
  );
  const sum = (k) => lines.reduce((a, b) => a + cents(b[k]), 0);
  const total = sum("amount") + sum("tax");
  const compact = mode === "cash";
  function startPayment(e) {
    e.preventDefault();
    if (!lines[0].code) return error("Please select an account head.");
    error("");
    document.getElementById("cash-payment-confirm").showModal();
  }
  async function save(e) {
    e.preventDefault();
    if (
      busy ||
      balance === null ||
      total > balance ||
      !total ||
      !confirm(
        "Post " +
          lines.length +
          " payment voucher(s) for " +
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
      const r = await apiFetch(api + "payments", {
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
    <>
    <VoucherEntry amountField={compact && (
          <label>Payment Amount (₹)
            <input type="number" required min="0.01" step="0.01" placeholder="0.00"
              max={balance === null ? undefined : balance / 100}
              value={lines[0].amount} onChange={e => update([{...lines[0],amount:e.target.value}, ...lines.slice(1)])} />
          </label>
    )} {...{register,files,setFiles,error,err,busy,balance,total,save: compact ? startPayment : save,field,select,Select,options,modes,today,accounts,lines,update}}>
      {mode !== "cash" && <>
      <div>
        <section>
          <h3>Payee Details</h3>
          <div className="pv-details">
            {select("Payment Type", "kind", kinds)}
            {field("Payee Name", "payee", {
              placeholder: "Recipient name",
              required: true,
            })}
            {field("Payee Mobile", "mobile", {
              placeholder: "10-digit mobile",
              pattern: "[0-9]{10}",
              maxLength: 10,
            })}
            {select("Payee Category", "category", [
              "Vendor",
              "Employee",
              "Customer",
              "Other",
            ])}
          </div>
        </section>
        <section className="pv-table">
          <h3>
            Expense Lines (Debit)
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
                    {k === "tax" ? "Tax/GST (₹)" : k}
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
      </div>
      <section>
        <h3>Payment Summary</h3>
        {[
          ["Account Balance", balance],
          ["Expense Amount", sum("amount")],
          ["Tax/GST", sum("tax")],
          ["Total Payment", total],
        ].map(([name, v]) => (
          <p key={name}>
            {name}
            <b>{v === null ? "—" : money(v)}</b>
          </p>
        ))}
        {balance !== null && balance < total && (
          <p role="alert">Insufficient Balance</p>
        )}
        {lines.length > 1 && (
          <p>Each line posts as a separate voucher in one transaction.</p>
        )}
        <p>Tax is included in each expense ledger amount.</p>
        {err && <p role="alert">{err}</p>}
        <button
          className="blue"
          disabled={busy || balance === null || total > balance || total <= 0}
        >
          {busy ? "Posting…" : "Post Payment"}
        </button>
      </section>
      </>}
    </VoucherEntry>
    {compact && (
      <dialog id="cash-payment-confirm" aria-labelledby="payment-title"
        style={{border:0,borderRadius:14,padding:24,width:"min(420px,90vw)",margin:"auto",color:"#17365a"}}>
        <form onSubmit={save} style={{display:"grid",gap:16}}>
          <strong id="payment-title">Confirm Payment</strong>
          {field("Payee Name", "payee", {required:true, pattern:".*\\S.*", placeholder:"Recipient name"})}
          <strong>Payment Amount {money(total)}</strong>
          <small>Available balance {money(balance)} · {p.kind} · {p.category}</small>
          {err && <span role="alert">{err}</span>}
          <div style={{display:"flex",justifyContent:"flex-end",gap:10}}>
            <button type="button" disabled={busy} onClick={e => e.currentTarget.closest("dialog").close()}>Cancel</button>
            <button type="submit" disabled={busy || balance === null || total > balance || total <= 0}>Continue</button>
          </div>
        </form>
      </dialog>
    )}
    </>
  );
}

