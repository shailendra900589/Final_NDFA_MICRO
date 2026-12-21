import SanctionPage from './SanctionPage';
import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';

const TYPE_META = {
  'insu-recpt': { title: 'Loan Insurance / Fee Receipt', mode: 'member' },
  'recovery-recpt': { title: 'Center Loan Recovery Receipt', mode: 'centerDate' },
  'individual-receipt': { title: 'Individual Recovery Receipt', mode: 'receipt' },
  noc: { title: 'No Dues Certificate (NOC)', mode: 'loan' },
  'schedule-charges': { title: 'Schedule of Fees & Charges', mode: 'member' },
  'application-form': { title: 'Loan Application Form Print', mode: 'member' },
  'sanction-letter': { title: 'Business Loan Sanction Letter', mode: 'member' },
  'loan-agreement': { title: 'Loan Agreement Letter', mode: 'member', hasPlaceDate: true },
  'demand-promissory': { title: 'Demand Promissory Note', mode: 'member' },
  'deed-of-guarantee': { title: 'Deed of Guarantee', mode: 'member', hasPlaceDate: true },
  'pdc-cheque': { title: 'PDC Cheque Undertaking Letter', mode: 'member' },
  vernacular: { title: 'Vernacular Declaration', mode: 'member' },
};

export default function DocumentPrintPage({ docType = 'insu-recpt' }) {
  return ['application-form','sanction-letter'].includes(docType) ? <SanctionPage key={docType} application={docType==='application-form'} /> : <StandardPrint docType={docType} />;
}

function StandardPrint({ docType }) {
  const cfg = TYPE_META[docType] || { title: 'Document Print', mode: 'member' };
  const [lookups, setLookups] = useState({ branches: [], members: [], appNos: [], centers: [], paymentDates: [], loans: [], receipts: [] });
  const [branchName, setBranchName] = useState('');
  const [centerName, setCenterName] = useState('');
  const [payDate, setPayDate] = useState('');
  const [memberId, setMemberId] = useState('');
  const [appNo, setAppNo] = useState('');
  const [loanId, setLoanId] = useState('');
  const [receiptNo, setReceiptNo] = useState('');
  const [place, setPlace] = useState('');
  const [agreementDate, setAgreementDate] = useState('');
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  async function loadLookups(params = {}) {
    try {
      const qs = new URLSearchParams(params).toString();
      const res = await apiFetch(`/api/reports/prints/lookups${qs ? `?${qs}` : ''}`);
      setLookups((prev) => ({
        ...prev,
        ...res,
        branches: res.branches?.length ? res.branches : prev.branches,
        loans: res.loans?.length ? res.loans : prev.loans,
      }));
      return res;
    } catch (e) {
      setErr(e.message);
      return null;
    }
  }

  useEffect(() => {
    setPreview(null);
    setErr('');
    loadLookups();
  }, [docType]);

  function buildQuery() {
    const p = {};
    if (cfg.mode === 'member') {
      p.memId = memberId;
      p.appNo = appNo;
      if (cfg.hasPlaceDate) {
        if (place) p.place = place;
        if (agreementDate) p.agreementDate = agreementDate;
      }
    } else if (cfg.mode === 'loan') {
      p.loanId = loanId;
    } else if (cfg.mode === 'receipt') {
      p.loanId = loanId;
      p.receiptNo = receiptNo;
    } else if (cfg.mode === 'centerDate') {
      p.branchName = branchName;
      p.centerName = centerName;
      p.payDate = payDate;
    }
    return new URLSearchParams(p).toString();
  }

  async function handleGenerate(e) {
    e?.preventDefault();
    setLoading(true);
    setErr('');
    try {
      if (cfg.hasPlaceDate && memberId && appNo && (place || agreementDate)) {
        await apiFetch('/api/reports/prints/agreement-meta', {
          method: 'POST',
          body: JSON.stringify({ memId: memberId, appNo, placeOfAgreement: place, dateOfAgreement: agreementDate }),
        });
      }
      const res = await apiFetch(`/api/reports/prints/${docType}?${buildQuery()}`);
      setPreview(res);
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setLoading(false);
    }
  }

  function handlePrintWindow() {
    if (!preview?.html) return;
    const win = window.open('', '_blank', 'width=960,height=720');
    if (!win) return;
    win.document.open();
    win.document.write(preview.html);
    win.document.close();
    setTimeout(() => { win.focus(); win.print(); }, 250);
  }

  return (
    <div className="container-fluid">
      <div className="toolbar row">
        <div className="col-sm-12">
          <div className="page-header">
            <h3>{cfg.title}</h3>
          </div>
        </div>
      </div>

      {err && <div className="alert alert-danger">{err}</div>}

      <div className="panel panel-white">
        <div className="panel-heading border-light"><h4 className="panel-title">Document Selection</h4></div>
        <div className="panel-body">
          <form onSubmit={handleGenerate}>
            <div className="row">
              {(cfg.mode === 'member' || cfg.mode === 'centerDate') && (
                <div className="col-md-4 form-group">
                  <label>Branch *</label>
                  <select
                    className="form-control"
                    required
                    value={branchName}
                    onChange={async (e) => {
                      const val = e.target.value;
                      setBranchName(val);
                      setMemberId('');
                      setAppNo('');
                      setCenterName('');
                      setPayDate('');
                      await loadLookups({ branchName: val });
                    }}
                  >
                    <option value="">-- Select Branch --</option>
                    {(lookups.branches || []).map((b) => (
                      <option key={b.Branch_ID} value={b.Branch}>{b.Branch}</option>
                    ))}
                  </select>
                </div>
              )}

              {cfg.mode === 'member' && (
                <>
                  <div className="col-md-4 form-group">
                    <label>Member *</label>
                    <select
                      className="form-control"
                      required
                      value={memberId}
                      onChange={async (e) => {
                        const val = e.target.value;
                        setMemberId(val);
                        setAppNo('');
                        const res = await loadLookups({ branchName, memberId: val });
                        if (res?.appNos?.length === 1) {
                          setAppNo(res.appNos[0].appNo);
                          setPlace(res.appNos[0].PlaceOfAgreement || '');
                          setAgreementDate(res.appNos[0].DateOfAgreement || '');
                        }
                      }}
                    >
                      <option value="">-- Select Member --</option>
                      {(lookups.members || []).map((m) => (
                        <option key={m.Member_Id} value={m.Member_Id}>{m.MemName}</option>
                      ))}
                    </select>
                  </div>
                  <div className="col-md-4 form-group">
                    <label>Application No *</label>
                    <select
                      className="form-control"
                      required
                      value={appNo}
                      onChange={(e) => {
                        const v = e.target.value;
                        setAppNo(v);
                        const match = (lookups.appNos || []).find((a) => String(a.appNo) === v);
                        if (match) {
                          setPlace(match.PlaceOfAgreement || '');
                          setAgreementDate(match.DateOfAgreement || '');
                        }
                      }}
                    >
                      <option value="">-- Select App No --</option>
                      {(lookups.appNos || []).map((a) => (
                        <option key={a.appNo} value={a.appNo}>{a.appNo} ({a.Prod_Name} - ₹{a.Prod_Amo})</option>
                      ))}
                    </select>
                  </div>
                </>
              )}

              {cfg.hasPlaceDate && (
                <>
                  <div className="col-md-4 form-group">
                    <label>Place of Execution / Agreement</label>
                    <input className="form-control" value={place} onChange={(e) => setPlace(e.target.value)} placeholder="City / Branch" />
                  </div>
                  <div className="col-md-4 form-group">
                    <label>Date of Agreement</label>
                    <input type="date" className="form-control" value={agreementDate} onChange={(e) => setAgreementDate(e.target.value)} />
                  </div>
                </>
              )}

              {cfg.mode === 'centerDate' && (
                <>
                  <div className="col-md-4 form-group">
                    <label>Center *</label>
                    <select
                      className="form-control"
                      required
                      value={centerName}
                      onChange={async (e) => {
                        const c = e.target.value;
                        setCenterName(c);
                        setPayDate('');
                        await loadLookups({ branchName, centerName: c });
                      }}
                    >
                      <option value="">-- Select Center --</option>
                      {(lookups.centers || []).map((c) => (
                        <option key={c.Center_code} value={c.Center_Name}>{c.Center_Name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="col-md-4 form-group">
                    <label>Payment Date *</label>
                    <select className="form-control" required value={payDate} onChange={(e) => setPayDate(e.target.value)}>
                      <option value="">-- Select Date --</option>
                      {(lookups.paymentDates || []).map((d) => (
                        <option key={d.isoDate} value={d.isoDate}>{d.label}</option>
                      ))}
                    </select>
                  </div>
                </>
              )}

              {(cfg.mode === 'loan' || cfg.mode === 'receipt') && (
                <div className="col-md-5 form-group">
                  <label>Loan Account *</label>
                  <select
                    className="form-control"
                    required
                    value={loanId}
                    onChange={async (e) => {
                      const val = e.target.value;
                      setLoanId(val);
                      setReceiptNo('');
                      if (cfg.mode === 'receipt') await loadLookups({ loanId: val });
                    }}
                  >
                    <option value="">-- Select Loan ID --</option>
                    {(lookups.loans || []).map((l) => (
                      <option key={l.LoanId} value={l.LoanId}>{l.NNN}</option>
                    ))}
                  </select>
                </div>
              )}

              {cfg.mode === 'receipt' && (
                <div className="col-md-4 form-group">
                  <label>Receipt No *</label>
                  <select className="form-control" required value={receiptNo} onChange={(e) => setReceiptNo(e.target.value)}>
                    <option value="">-- Select Receipt --</option>
                    {(lookups.receipts || []).map((r) => (
                      <option key={r.RecieptNo} value={r.RecieptNo}>#{r.RecieptNo} ({r.paDateLabel} - ₹{r.Paid})</option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="btn-toolbar">
              <button type="submit" className="btn btn-primary" disabled={loading}>
                {loading ? 'Generating...' : 'View / Generate Print'}
              </button>
              {preview?.html && (
                <>
                  <button type="button" className="btn btn-success" onClick={handlePrintWindow}>Print Document</button>
                  <a
                    href={`/api/reports/prints/${docType}/pdf?${buildQuery()}`}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-info"
                  >
                    Download PDF
                  </a>
                </>
              )}
            </div>
          </form>
        </div>
      </div>

      {preview?.html && (
        <div className="panel panel-white">
          <div className="panel-heading border-light"><h4 className="panel-title">Print Preview — {preview.title}</h4></div>
          <div className="panel-body">
            <div style={{ border: '1px solid #ddd', background: '#fff', padding: 12 }} dangerouslySetInnerHTML={{ __html: preview.html }} />
          </div>
        </div>
      )}
    </div>
  );
}
