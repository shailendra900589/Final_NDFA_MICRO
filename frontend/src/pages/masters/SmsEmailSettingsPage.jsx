import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import RapidoPanel from '../../components/RapidoPanel';
import StatusAlert from '../../components/StatusAlert';

export default function SmsEmailSettingsPage() {
  const [options, setOptions] = useState([]);
  const [smsEnabled, setSmsEnabled] = useState([]);
  const [smsApi, setSmsApi] = useState({ username: '', password: '', senderId: '', domianname: '', priority: '', stype: '' });
  const [emailEnabled, setEmailEnabled] = useState([]);
  const [emails, setEmails] = useState(['', '', '', '', '']);
  const [serverTime, setServerTime] = useState('');
  const [status, setStatus] = useState(null);

  const loadData = useCallback(async () => {
    const res = await apiFetch('/api/masters/sms-email');
    setOptions(res.options || []);
    setSmsEnabled(res.smsEnabledList || []);
    setSmsApi(res.smsApi || { username: '', password: '', senderId: '', domianname: '', priority: '', stype: '' });
    setEmailEnabled(res.emailEnabledList || []);
    setEmails(res.emails || ['', '', '', '', '']);
    if (res.serverTime) setServerTime(res.serverTime);
  }, []);

  useEffect(() => {
    loadData().catch((err) => setStatus({ type: 'danger', text: err.message }));
  }, [loadData]);

  function toggle(list, setList, item) {
    setList(list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
  }

  async function saveSms(e) {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/masters/sms-email/sms', {
        method: 'POST',
        body: JSON.stringify({ enabledList: smsEnabled, ...smsApi }),
      });
      setStatus({ type: 'success', text: res.message });
    } catch (err) {
      setStatus({ type: 'danger', text: err.message });
    }
  }

  async function saveEmail(e) {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/masters/sms-email/email', {
        method: 'POST',
        body: JSON.stringify({ enabledList: emailEnabled, emails }),
      });
      setStatus({ type: 'success', text: res.message });
    } catch (err) {
      setStatus({ type: 'danger', text: err.message });
    }
  }

  return (
    <div className="container">
      <PageHeader title="SMS & Email Settings" serverTime={serverTime} />
      <StatusAlert status={status} onDismiss={() => setStatus(null)} />
      <div className="row">
        <div className="col-md-6">
          <RapidoPanel title="SMS Settings & API Credentials" bodyClass="panel-body padding-15" onRefresh={loadData}>
            <form onSubmit={saveSms}>
              <div className="form-group">
                <label>Enabled SMS Events</label>
                <div className="row">
                  {options.map((opt) => (
                    <div className="col-sm-6" key={opt}>
                      <label style={{ fontWeight: 'normal' }}>
                        <input type="checkbox" checked={smsEnabled.includes(opt)} onChange={() => toggle(smsEnabled, setSmsEnabled, opt)} /> {opt}
                      </label>
                    </div>
                  ))}
                </div>
              </div>
              <div className="form-group"><label>API Username</label><input className="form-control" value={smsApi.username || ''} onChange={(e) => setSmsApi((p) => ({ ...p, username: e.target.value }))} /></div>
              <div className="form-group"><label>API Password</label><input className="form-control" value={smsApi.password || ''} onChange={(e) => setSmsApi((p) => ({ ...p, password: e.target.value }))} /></div>
              <div className="form-group"><label>Sender ID</label><input className="form-control" value={smsApi.senderId || ''} onChange={(e) => setSmsApi((p) => ({ ...p, senderId: e.target.value }))} /></div>
              <div className="form-group"><label>Domain Name</label><input className="form-control" value={smsApi.domianname || ''} readOnly /></div>
              <div className="row">
                <div className="col-sm-6 form-group"><label>Priority</label><input className="form-control" value={smsApi.priority || ''} readOnly /></div>
                <div className="col-sm-6 form-group"><label>Type</label><input className="form-control" value={smsApi.stype || ''} readOnly /></div>
              </div>
              <button type="submit" className="btn btn-info pull-right">Save SMS Settings</button>
              <div className="clearfix"></div>
            </form>
          </RapidoPanel>
        </div>

        <div className="col-md-6">
          <RapidoPanel title="Email Settings & Recipients" bodyClass="panel-body padding-15" onRefresh={loadData}>
            <form onSubmit={saveEmail}>
              <div className="form-group">
                <label>Enabled Email Events</label>
                <div className="row">
                  {options.map((opt) => (
                    <div className="col-sm-6" key={opt}>
                      <label style={{ fontWeight: 'normal' }}>
                        <input type="checkbox" checked={emailEnabled.includes(opt)} onChange={() => toggle(emailEnabled, setEmailEnabled, opt)} /> {opt}
                      </label>
                    </div>
                  ))}
                </div>
              </div>
              <table className="table table-bordered table-condensed">
                <thead><tr><th>S.No</th><th>E-Mail ID</th></tr></thead>
                <tbody>
                  {emails.map((em, i) => (
                    <tr key={i}>
                      <td>{i + 1}</td>
                      <td><input className="form-control input-sm" value={em || ''} onChange={(e) => setEmails((prev) => prev.map((v, idx) => (idx === i ? e.target.value : v)))} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <button type="submit" className="btn btn-info pull-right">Save Email Settings</button>
              <div className="clearfix"></div>
            </form>
          </RapidoPanel>
        </div>
      </div>
    </div>
  );
}
