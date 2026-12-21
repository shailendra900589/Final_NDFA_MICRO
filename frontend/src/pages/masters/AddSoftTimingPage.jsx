import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import RapidoPanel from '../../components/RapidoPanel';
import StatusAlert from '../../components/StatusAlert';

const HOURS_IN = Array.from({ length: 25 }, (_, i) => String(i).padStart(2, '0'));
const HOURS_OUT = Array.from({ length: 24 }, (_, i) => String(i + 1).padStart(2, '0'));

export default function AddSoftTimingPage() {
  const [timeIn, setTimeIn] = useState('09');
  const [timeOut, setTimeOut] = useState('19');
  const [activeTime, setActiveTime] = useState(false);
  const [serverTime, setServerTime] = useState('');
  const [status, setStatus] = useState(null);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    const res = await apiFetch('/api/masters/soft-timing');
    if (res.current) {
      setTimeIn(String(res.current.timeIn || '09'));
      setTimeOut(String(res.current.timeOut || '19'));
      setActiveTime(Boolean(res.current.activeTime));
    }
    if (res.serverTime) setServerTime(res.serverTime);
  }, []);

  useEffect(() => {
    loadData().catch((err) => setStatus({ type: 'danger', text: err.message }));
  }, [loadData]);

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch('/api/masters/soft-timing', {
        method: 'POST',
        body: JSON.stringify({ timeIn, timeOut, activeTime }),
      });
      setStatus({ type: 'success', text: res.message });
    } catch (err) {
      setStatus({ type: 'danger', text: err.message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="container">
      <PageHeader title="Software Timings" serverTime={serverTime} />
      <StatusAlert status={status} onDismiss={() => setStatus(null)} />
      <div className="row">
        <div className="col-md-6">
          <RapidoPanel title="Software Active Timing" bodyClass="panel-body padding-15" onRefresh={loadData}>
            <form onSubmit={handleSave} className="form-horizontal">
              <div className="form-group">
                <label className="col-sm-4 control-label">Time In (Hour)</label>
                <div className="col-sm-8">
                  <select className="form-control" value={timeIn} onChange={(e) => setTimeIn(e.target.value)}>
                    {HOURS_IN.map((h) => <option key={h} value={h}>{h}</option>)}
                  </select>
                </div>
              </div>
              <div className="form-group">
                <label className="col-sm-4 control-label">Time Out (Hour)</label>
                <div className="col-sm-8">
                  <select className="form-control" value={timeOut} onChange={(e) => setTimeOut(e.target.value)}>
                    {HOURS_OUT.map((h) => <option key={h} value={h}>{h}</option>)}
                  </select>
                </div>
              </div>
              <div className="form-group">
                <div className="col-sm-offset-4 col-sm-8">
                  <div className="checkbox">
                    <label><input type="checkbox" checked={activeTime} onChange={(e) => setActiveTime(e.target.checked)} /> Active</label>
                  </div>
                </div>
              </div>
              <hr />
              <button type="submit" disabled={saving} className="btn btn-info pull-right">{saving ? 'Saving...' : 'Save'}</button>
              <div className="clearfix"></div>
            </form>
          </RapidoPanel>
        </div>
      </div>
    </div>
  );
}
