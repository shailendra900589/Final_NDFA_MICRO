import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import StatusAlert from '../../components/StatusAlert';

export default function DisbursementMandateCard({ appNo, branchId }) {
  const [detail, setDetail] = useState(null);
  const [busy, setBusy] = useState(true);
  const [alert, setAlert] = useState(null);
  const loanKey = 'APP' + appNo;
  const detailUrl = '/api/mandates/subscription/loan?' + new URLSearchParams({ loanId: loanKey, branchId: branchId || '' });
  const sub = detail?.subscription;
  const canRevoke = sub && !['completed', 'revoked', 'failed', 'expired'].includes(String(sub.Status).toLowerCase());

  useEffect(() => {
    const controller = new AbortController();
    apiFetch(detailUrl, { signal: controller.signal })
      .then(setDetail)
      .catch((error) => { if (!controller.signal.aborted) setAlert({ type: 'danger', message: error.message }); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [detailUrl]);

  async function run(action, confirmText) {
    if (busy || !sub?.subscription_id || (confirmText && !window.confirm(confirmText))) return;
    setBusy(true);
    setAlert(null);
    try {
      const result = await apiFetch('/api/mandates/subscription/' + action, {
        method: 'POST',
        body: JSON.stringify({ loanId: detail.loanInfo?.LoanId || loanKey, subscriptionId: sub.subscription_id }),
      });
      setDetail(await apiFetch(detailUrl));
      setAlert({ type: 'success', message: result.message || 'Mandate details refreshed.' });
    } catch (error) {
      setAlert({ type: 'danger', message: error.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel panel-default" aria-label="Mandate Management">
      <style>{`
        .nd-disb-mandate { display:grid; gap:12px; }
        .nd-disb-mandate-fields, .nd-disb-mandate-actions { display:grid; gap:12px; }
        .nd-disb-mandate-fields { grid-template-columns:repeat(2,minmax(0,1fr)); }
        .nd-disb-mandate-actions { grid-template-columns:repeat(3,minmax(0,1fr)); }
        .nd-disb-mandate-actions button { white-space:normal; }
        @media(max-width:640px) { .nd-disb-mandate-fields,.nd-disb-mandate-actions { grid-template-columns:1fr; } }
      `}</style>
      <div className="panel-body nd-disb-mandate">
        <h3 style={{ margin: 0, fontSize: 18 }}>Mandate Management</h3>
        {alert && <StatusAlert type={alert.type} message={alert.message} onClose={() => setAlert(null)} />}
        <div className="nd-disb-mandate-fields">
          <label>Mandate Status<input className="form-control" readOnly value={sub?.Status || ''} /></label>
          <label>Mandate ID<input className="form-control" readOnly value={sub?.subscription_id || ''} /></label>
        </div>
        <div className="nd-disb-mandate-actions">
          <button type="button" className="btn btn-danger" disabled={busy || !canRevoke}
            onClick={() => run('revoke', 'Revoke this application’s mandate?')}>Revoke Mandate</button>
          <button type="button" className="btn btn-primary" disabled={busy || !sub}
            onClick={() => run('sync')}>Update Mandate Status</button>
          <button type="button" className="btn btn-danger" disabled={busy || !detail?.canDeleteMandate}
            onClick={() => run('delete', 'Delete this application’s mandate?')}>Delete Mandate</button>
        </div>
        {busy && <small role="status">Loading mandate…</small>}
        {!busy && detail && !sub && <small>No mandate found for this application.</small>}
      </div>
    </section>
  );
}
