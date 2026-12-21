import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import { toDocUrl } from '../../utils/routes';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';

export default function UploadDocumentsPage() {
  const [members, setMembers] = useState([]);
  const [fields, setFields] = useState([]);
  const [memberId, setMemberId] = useState('');
  const [apps, setApps] = useState([]);
  const [appNo, setAppNo] = useState('');
  const [doc, setDoc] = useState(null);
  const [memberInfo, setMemberInfo] = useState(null);
  const [textFields, setTextFields] = useState({ mobile: '', refName: '', refMobNo: '', gurMobNo: '' });
  const [pickedFiles, setPickedFiles] = useState({});
  const [status, setStatus] = useState({ type: '', message: '' });
  const [busy, setBusy] = useState(false);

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
    setTextFields({
      mobile: res.doc?.MobileNo || res.member?.mobile || '',
      refName: res.doc?.RefferenceName || '',
      refMobNo: res.doc?.ReffMobNo || '',
      gurMobNo: res.doc?.GurMobileNo || res.member?.GurMobileNo || '',
    });
    setPickedFiles({});
  }

  async function handleSave(e) {
    e.preventDefault();
    if (!memberId || !appNo) return setStatus({ type: 'warning', message: 'Select Member ID and Application No first.' });
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('memberId', memberId);
      fd.append('appNo', appNo);
      Object.entries(textFields).forEach(([k, v]) => fd.append(k, v ?? ''));
      Object.entries(pickedFiles).forEach(([k, f]) => {
        if (f) fd.append(k, f);
      });
      const res = await apiFetch('/api/members/docs/upload', { method: 'POST', body: fd });
      setStatus({ type: 'success', message: res.message });
      await onSelectApp(memberId, appNo);
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    } finally {
      setBusy(false);
    }
  }

  function statusLabel(val) {
    if (Number(val) === 1) return <span className="label label-success">Approved</span>;
    if (Number(val) === 2) return <span className="label label-danger">Rejected</span>;
    if (Number(val) === 3) return <span className="label label-warning">Review</span>;
    return <span className="label label-default">Pending</span>;
  }

  return (
    <div>
      <PageHeader title="Upload KYC & Loan Documents" subtitle="Entry / Upload Documents" />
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

      {appNo && (
        <form onSubmit={handleSave}>
          <div className="panel panel-default">
            <div className="panel-heading"><h4 className="panel-title">Contact & Reference Verification Fields</h4></div>
            <div className="panel-body">
              <div className="row">
                <div className="col-md-3 form-group"><label>Customer Mobile</label><input className="form-control input-sm" value={textFields.mobile} onChange={(e) => setTextFields({ ...textFields, mobile: e.target.value })} /></div>
                <div className="col-md-3 form-group"><label>Reference Name</label><input className="form-control input-sm" value={textFields.refName} onChange={(e) => setTextFields({ ...textFields, refName: e.target.value })} /></div>
                <div className="col-md-3 form-group"><label>Reference Mobile</label><input className="form-control input-sm" value={textFields.refMobNo} onChange={(e) => setTextFields({ ...textFields, refMobNo: e.target.value })} /></div>
                <div className="col-md-3 form-group"><label>Guarantor Mobile</label><input className="form-control input-sm" value={textFields.gurMobNo} onChange={(e) => setTextFields({ ...textFields, gurMobNo: e.target.value })} /></div>
              </div>
            </div>
          </div>

          <div className="panel panel-default">
            <div className="panel-heading"><h4 className="panel-title">Document Uploads ({fields.filter((f) => f.pathCol).length} Document Slots)</h4></div>
            <div className="panel-body table-responsive">
              <table className="table table-bordered table-striped table-condensed">
                <thead>
                  <tr>
                    <th>Document Name</th>
                    <th>Existing File</th>
                    <th>Status</th>
                    <th>Remark</th>
                    <th>Upload New File</th>
                  </tr>
                </thead>
                <tbody>
                  {fields.filter((f) => f.pathCol).map((f) => {
                    const currentPath = doc?.[f.pathCol];
                    return (
                      <tr key={f.key}>
                        <td><strong>{f.label}</strong></td>
                        <td>
                          {currentPath ? (
                            <a href={toDocUrl(currentPath)} target="_blank" rel="noreferrer">{String(currentPath).split('/').pop()}</a>
                          ) : <span className="text-muted">Not uploaded</span>}
                        </td>
                        <td>{statusLabel(doc?.[f.statusCol])}</td>
                        <td>{doc?.[f.remarkCol] || ''}</td>
                        <td>
                          <input
                            type="file"
                            className="form-control input-sm"
                            onChange={(e) => setPickedFiles({ ...pickedFiles, [f.key]: e.target.files?.[0] || null })}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="panel-footer">
              <button className="btn btn-primary btn-sm" type="submit" disabled={busy}>
                {busy ? 'Uploading...' : 'Save / Upload Documents'}
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}
