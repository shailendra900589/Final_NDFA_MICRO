import React, { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import RapidoPanel from '../../components/RapidoPanel';
import './LoanPlan.css';

const url = '/api/masters/loan-plan-master';
const fields = {
  maxLoanAmount: 'Max Loan Amount',
  legalCharge: 'Legal Charge (Flat)',
  lateFeesPer: 'Late Fee (%)',
  lessThan500LateFees: 'EMI below â‚¹500',
  moreThan500LateFees: 'EMI above â‚¹500',
  graceDay: 'Grace Days',
  foreCloser: 'Foreclosure Charge (%)',
};
const interest = {
  annualIntrestPer: 'Annual Interest Rate (%)',
  collectionPer: 'Collection Charge (%)',
};
const fees = {
  loanProcFeesPer: 'Loan Processing Fee (%)',
  docChargePer: 'Document Charge incl. GST (%)',
  gstPer: 'GST on Document Charge (%)',
};
const dbKey = (k) => k === 'gstPer' ? 'GSTPer' : k[0].toUpperCase() + k.slice(1);
const blank = () => ({
  ...Object.fromEntries(Object.keys(fields).map((k) => [k, '0'])),
  productType: '',
  intrestMethod: '',
  interestRows: [],
  feeRows: [],
  draft: {},
});
function Table({ headers, rows }) {
  return (
    <table className="table table-bordered table-condensed">
      <thead>
        <tr>
          {headers.map((h) => (
            <th key={h}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <tr key={i}>
            {row.map((v, j) => (
              <td key={j} data-label={headers[j]}>
                {v}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
function RateEditor({ fee, plan, patch }) {
  const labels = fee ? fees : interest,
    keys = Object.keys(labels),
    key = fee ? 'feeRows' : 'interestRows',
    draft = plan.draft,
    rows = plan[key];
  function add() {
    const next = { ...draft },
      row = {};
    for (const k of keys) {
      const el = document.getElementById('rate-' + k);
      if (!el.value || !el.checkValidity()) {
        el.required = true;
        el.reportValidity();
        el.required = false;
        return;
      }
      row[k] = el.value;
      delete next[k];
    }
    patch({ draft: next, [key]: [...rows, row] });
  }
  return (
    <>
      <div className={'lp-grid ' + (fee ? 'lp-fees' : '')}>
        {keys.map((k) => (
          <label key={k}>
            {labels[k]} *
            <input
              id={'rate-' + k}
              type="number"
              min="0"
              step={fee ? '0.00001' : '0.01'}
              value={draft[k] ?? ''}
              onChange={(e) =>
                patch({ draft: { ...draft, [k]: e.target.value } })
              }
            />
          </label>
        ))}
        <button type="button" className="btn btn-primary" onClick={add}>
          Add Row
        </button>
      </div>
      {fee && <p className="help-block">GST is included in the document charge only. At 18%, ₹1,000 includes ₹847.46 in fees and ₹152.54 in GST.</p>}
      {rows.length > 0 && (
        <Table
          headers={[
            'Sr. No.',
            ...Object.values(labels),
            ...(fee ? ['Total before GST (%)', 'Total deduction incl. GST (%)'] : ['Total ROI (%)']),
            'Remove',
          ]}
          rows={rows.map((r, i) => {
            const values = keys.map((k) => r[k]),
              sum = +values[0] + +values[1];
            return [
              i + 1,
              ...values,
              fee ? (+values[0] + values[1] / (1 + values[2] / 100)).toFixed(5) : sum.toFixed(2),
              ...(fee ? [sum.toFixed(5)] : []),
              <button
                type="button"
                aria-label={'Remove ' + key + ' ' + (i + 1)}
                className="btn btn-link text-danger"
                onClick={() => patch({ [key]: rows.filter((_, j) => i !== j) })}
              >
                âœ•
              </button>,
            ];
          })}
        />
      )}
    </>
  );
}
export default function LoanPlanMasterPage() {
  const [data, setData] = useState({ rows: [], loanTypes: [], rights: {} }),
    [plan, setPlan] = useState(blank),
    [busy, setBusy] = useState(false),
    [msg, setMsg] = useState(''),
    [modal, setModal] = useState(null);
  const dialog = useRef(),
    top = useRef();
  const patch = (change) => setPlan((p) => ({ ...p, ...change }));
  const load = async () => setData(await apiFetch(url));
  useEffect(() => {
    load().catch((e) => setMsg(e.message));
  }, []);
  useEffect(() => {
    if (modal) dialog.current.showModal();
  }, [modal]);
  async function act(fn) {
    setBusy(true);
    setMsg('');
    try {
      await fn();
    } catch (e) {
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  }
  function open(r, edit) {
    act(async () => {
      const res = await apiFetch(
        url + '/' + encodeURIComponent(r.ProductID) + '/rates',
      );
      if (!edit) {
        setModal(res);
        return;
      }
      const p = {
        ...blank(),
        productId: r.ProductID,
        prodName: r.Prod_Name,
        productType: r.ProductType,
        intrestMethod: r.IntrestMethod,
      };
      for (const k of Object.keys(fields)) p[k] = r[dbKey(k)] ?? '0';
      for (const [name, labels] of [
        ['interest', interest],
        ['fee', fees],
      ]) {
        p[name + 'Rows'] = res[name + 'Rates'].map((x) => ({
          id: String(x.EntryId),
          ...Object.fromEntries(
            Object.keys(labels).map((k) => [k, x[dbKey(k)] ?? '0']),
          ),
        }));
        p[name + 'Ids'] = p[name + 'Rows'].map((x) => x.id);
      }
      setPlan(p);
      top.current.scrollIntoView({ block: 'start' });
    });
  }
  function save(e) {
    e.preventDefault();
    act(async () => {
      if (Object.values(plan.draft).some(Boolean))
        throw Error('Use Add Row or clear the unfinished rate before saving.');
      const prodName =
        plan.prodName ||
        data.loanTypes.find((t) => String(t.Lid) === plan.productType)
          ?.LoanType;
      const res = await apiFetch(url, {
        method: 'POST',
        body: JSON.stringify({ ...plan, prodName }),
      });
      setPlan(blank());
      setMsg('Saved ' + res.productId);
      await load();
    });
  }
  const number = (k) => (
    <label key={k}>
      {fields[k]} *
      <input
        required
        type="number"
        min={k === 'maxLoanAmount' ? '0.01' : '0'}
        step={k === 'graceDay' ? 1 : '0.01'}
        value={plan[k]}
        onChange={(e) => patch({ [k]: e.target.value })}
      />
    </label>
  );
  const rights = data.rights;
  return (
    <div className="loan-master" ref={top}>
      <PageHeader title="Loan Plan Master" serverTime={data.serverTime} />
      <RapidoPanel
        title={
          plan.productId
            ? 'Edit Loan Plan Â· ' + plan.productId
            : 'Loan Plan Master'
        }
      >
        <form onSubmit={save}>
          <fieldset disabled={busy}>
            <div className="lp-grid">
              <label>
                Loan Plan Type *
                <select
                  required
                  disabled={!!plan.productId}
                  value={plan.productType}
                  onChange={(e) => patch({ productType: e.target.value })}
                >
                  <option value="">Select loan type</option>
                  {data.loanTypes.map((t) => (
                    <option key={t.Lid} value={t.Lid}>
                      {t.LoanType}
                    </option>
                  ))}
                </select>
              </label>
              {number('maxLoanAmount')}
              {number('legalCharge')}
            </div>
            <RateEditor plan={plan} patch={patch} />
            <RateEditor fee plan={plan} patch={patch} />
            <div className="lp-grid lp-last">
              {Object.keys(fields).slice(2).map(number)}
              <label>
                Interest Method *
                <select
                  required
                  value={plan.intrestMethod}
                  onChange={(e) => patch({ intrestMethod: e.target.value })}
                >
                  <option value="">Select</option>
                  {['Flat', 'Reducing', 'Interest'].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
            </div>
            <button
              className="btn btn-primary"
              disabled={
                !(plan.productId ? rights.modifyRecord : rights.addRecord)
              }
            >
              Save
            </button>{' '}
            <button
              className="btn btn-default"
              type="button"
              onClick={() => {
                setPlan(blank());
                setMsg('');
              }}
            >
              {plan.productId ? 'Cancel' : 'Reset'}
            </button>
          </fieldset>
        </form>
      </RapidoPanel>
      {msg && (
        <div
          role="status"
          className={
            'alert alert-' + (msg.startsWith('Saved') ? 'success' : 'info')
          }
        >
          {msg}
        </div>
      )}
      <RapidoPanel title="Loan Plan Details" onRefresh={load}>
        <div className="lp-list">
          <Table
            headers={[
              'Sr. No.',
              'Loan Type',
              fields.maxLoanAmount,
              fields.legalCharge,
              'Interest Rate & Loan Fees',
              ...Object.values(fields).slice(2),
              'Interest Method',
              'Action',
            ]}
            rows={data.rows.map((r, i) => [
              i + 1,
              r.LoanType,
              r.MaxLoanAmount,
              r.LegalCharge,
              <button
                disabled={busy}
                className="btn btn-primary btn-xs"
                onClick={() => open(r, false)}
              >
                View Interest Rate &amp; Loan Fees
              </button>,
              ...Object.keys(fields)
                .slice(2)
                .map((k) => r[dbKey(k)]),
              r.IntrestMethod,
              <>
                {rights.modifyRecord && (
                  <button
                    disabled={busy}
                    className="btn btn-primary btn-xs"
                    onClick={() => open(r, true)}
                  >
                    Edit
                  </button>
                )}{' '}
                {rights.deleteRecord && (
                  <button
                    disabled={busy}
                    className="btn btn-danger btn-xs"
                    onClick={() => {
                      if (
                        window.confirm(
                          'Deactivate ' +
                            r.Prod_Name +
                            ' (' +
                            r.ProductID +
                            ')? Existing loans will be retained.',
                        )
                      )
                        act(async () => {
                          await apiFetch(
                            url + '/' + encodeURIComponent(r.ProductID),
                            { method: 'DELETE' },
                          );
                          if (plan.productId === r.ProductID) setPlan(blank());
                          await load();
                        });
                    }}
                  >
                    Delete
                  </button>
                )}
              </>,
            ])}
          />
        </div>
        {!data.rows.length && 'No active plans to display.'}
      </RapidoPanel>
      <dialog
        ref={dialog}
        onClose={() => setModal(null)}
        aria-label="Loan rates"
      >
        {modal && (
          <>
            <button
              className="btn btn-default pull-right"
              onClick={() => dialog.current.close()}
            >
              Close
            </button>
            {[
              ['Loan Fees Rates', modal.feeRates, fees],
              ['Loan Interest Rates', modal.interestRates, interest],
            ].map(([title, list, labels]) => (
              <section key={title}>
                <h4>{title}</h4>
                <Table
                  headers={[
                    'Sr. No.',
                    'Product ID',
                    'Product Name',
                    ...Object.values(labels),
                  ]}
                  rows={list.map((r, i) => [
                    i + 1,
                    r.ProductID,
                    r.Prod_Name,
                    ...Object.keys(labels).map((k) => r[dbKey(k)]),
                  ])}
                />
              </section>
            ))}
          </>
        )}
      </dialog>
    </div>
  );
}
