import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import { toDocUrl } from '../../utils/routes';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';

export default function DocumentUploadApprovalPage() {
  const [members, setMembers] = useState([]);
  const [fields, setFields] = useState([]);
  const [memberId, setMemberId] = useState('');
  const [apps, setApps] = useState([]);
  const [appNo, setAppNo] = useState('');
  const [doc, setDoc] = useState(null);
  const [memberInfo, setMemberInfo] = useState(null);
  const [remarks, setRemarks] = useState({});
  const [status, setStatus] = useState({ type: '', message: '' });

  useEffect(() => {
    apiFetch('/api/members/docs/members')
      .then((res) => {
        setMembers(res.members || []);
        setFields(res.fields || []);
      })
      .catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, []);

  async function onSelectMember(mId) {
    setMemberId(mId);
    setAppNo('');
    setDoc(null);
    if (!mId) return setApps([]);
    const res = await apiFetch(`/api/members/docs/apps?memberId=${encodeURIComponent(mId)}`);
    setApps(res.apps || []);
    if (res.apps?.length === 1) {
      await onSelectApp(mId, res.apps[0].appNo);
    }
  }

  async function onSelectApp(mId, aNo) {
    setAppNo(aNo);
    if (!aNo) return setDoc(null);
    const res = await apiFetch(`/api/members/docs/detail?memberId=${encodeURIComponent(mId)}&appNo=${encodeURIComponent(aNo)}`);
    setDoc(res.doc || {});
    setMemberInfo(res.member || null);
    const initRem = {};
    (fields || []).forEach((f) => {
      initRem[f.key] = res.doc?.[f.remarkCol] || '';
    });
    setRemarks(initRem);
  }

  async function act(fieldKey, action) {
    try {
      const res = await apiFetch('/api/members/docs/action', {
        method: 'POST',
        body: JSON.stringify({
          memberId,
          appNo,
          fieldKey,
          action,
          remark: remarks[fieldKey] || '',
        }),
      });
      setStatus({ type: 'success', message: `${fieldKey}: marked ${res.label}` });
      await onSelectApp(memberId, appNo);
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  function statusBadge(val) {
    if (Number(val) === 1) return <span className="label label-success">Approved</span>;
    if (Number(val) === 2) return <span className="label label-danger">Rejected</span>;
    if (Number(val) === 3) return <span className="label label-warning">Review</span>;
    return <span className="label label-default">Pending</span>;
  }

  return (
    <div>
      <PageHeader title="Upload Documents Approval" subtitle="Approval / Document Verification" />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-heading"><h4 className="panel-title">Select Customer & Application</h4></div>
        <div className="panel-body">
          <div className="row">
            <div className="col-md-5 form-group">
              <label>Customer</label>
              <select className="form-control input-sm" value={memberId} onChange={(e) => onSelectMember(e.target.value)}>
                <option value="">-- Select Customer --</option>
                {members.map((m) => <option key={m.Member_Id} value={m.Member_Id}>{m.LoanName}</option>)}
              </select>
            </div>
            <div className="col-md-4 form-group">
              <label>Application No</label>
              <select className="form-control input-sm" value={appNo} onChange={(e) => onSelectApp(memberId, e.target.value)}>
                <option value="">-- Select Application --</option>
                {apps.map((a) => <option key={a.appNo} value={a.appNo}>{a.appNo} - {a.Branch} (Rs. {a.Prod_Amo})</option>)}
              </select>
            </div>
            <div className="col-md-3 form-group">
              <label>Applicant Name</label>
              <input className="form-control input-sm" value={memberInfo?.Name || ''} readOnly />
            </div>
          </div>
        </div>
      </div>

      {appNo && doc && (
        <div className="panel panel-default">
          <div className="panel-heading"><h4 className="panel-title">Document Approval Checklist ({fields.length} Items)</h4></div>
          <div className="panel-body table-responsive">
            <table className="table table-bordered table-striped table-condensed">
              <thead>
                <tr>
                  <th>Document / Field</th>
                  <th>Value / Uploaded File</th>
                  <th>Status</th>
                  <th>Verified By</th>
                  <th>Remark</th>
                  <th style={{ width: 210 }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {fields.map((f) => {
                  const filePath = f.pathCol ? doc[f.pathCol] : null;
                  const txtVal = f.textCol ? `${doc[f.textCol] || ''} ${f.altTextCol && doc[f.altTextCol] ? `(${doc[f.altTextCol]})` : ''}` : '';
                  return (
                    <tr key={f.key}>
                      <td><strong>{f.label}</strong></td>
                      <td>
                        {filePath ? (
                          <a href={toDocUrl(filePath)} target="_blank" rel="noreferrer">{String(filePath).split('/').pop()}</a>
                        ) : txtVal.trim() ? (
                          <span>{txtVal}</span>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                      <td>{statusBadge(doc[f.statusCol])}</td>
                      <td><small>{doc[f.byCol] || ''}</small></td>
                      <td>
                        <input
                          className="form-control input-sm"
                          value={remarks[f.key] || ''}
                          placeholder="Remark..."
                          onChange={(e) => setRemarks({ ...remarks, [f.key]: e.target.value })}
                        />
                      </td>
                      <td>
                        <button className="btn btn-xs btn-success" onClick={() => act(f.key, 'approve')}>Approve</button>{' '}
                        <button className="btn btn-xs btn-warning" onClick={() => act(f.key, 'review')}>Review</button>{' '}
                        <button className="btn btn-xs btn-danger" onClick={() => act(f.key, 'reject')}>Reject</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
