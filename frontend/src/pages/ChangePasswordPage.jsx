import React, { useRef, useState } from 'react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import RapidoPanel from '../components/RapidoPanel';
import StatusAlert from '../components/StatusAlert';

export default function ChangePasswordPage() {
  const { serverTimeDash } = useAuth();
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [status, setStatus] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const confirmRef = useRef(null);

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitted(true);
    setStatus(null);

    if (!oldPassword || !newPassword || !confirmPassword) {
      return;
    }

    if (confirmPassword !== newPassword) {
      setStatus({ type: 'danger', text: 'Confirm Password Does not Matched, Please check !' });
      confirmRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ oldPassword, newPassword, confirmPassword }),
      });
      setStatus({ type: 'success', text: res.message || 'Password Changed Successfully !' });
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSubmitted(false);
    } catch (err) {
      setStatus({ type: 'danger', text: err.message });
      confirmRef.current?.focus();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="container">
      <div className="toolbar row">
        <div className="col-sm-12 hidden-xs">
          <div className="page-header">
            <h3>
              Change Password
              <span className="pull-right">{serverTimeDash}</span>
            </h3>
          </div>
        </div>
      </div>

      <div className="row">
        <div className="col-md-12 col-lg-6 col-sm-12">
          <RapidoPanel
            title="Change Password"
            bodyClass="panel-body no-padding partition-green"
            onRefresh={() => {
              setOldPassword('');
              setNewPassword('');
              setConfirmPassword('');
              setSubmitted(false);
            }}
          >
            <div className="col-md-12 col-lg-12 no-padding partition-white">
                <div className="partition">
                  <div className="partition-body padding-15">
                    <StatusAlert status={status} onDismiss={() => setStatus(null)} />

                    <form onSubmit={handleSubmit}>
                      <div className="form-horizontal">
                        <div className="form-group">
                          <label className="col-sm-2 control-label">Old Password</label>
                          <div className="col-sm-9">
                            <input
                              type="password"
                              className="form-control"
                              value={oldPassword}
                              onChange={(e) => setOldPassword(e.target.value)}
                            />
                            {submitted && !oldPassword && (
                              <span style={{ color: 'Red' }}>* Please Fill</span>
                            )}
                          </div>
                        </div>

                        <div className="form-group">
                          <label className="col-sm-2 control-label">New Pass</label>
                          <div className="col-sm-9">
                            <input
                              type="password"
                              className="form-control"
                              value={newPassword}
                              onChange={(e) => setNewPassword(e.target.value)}
                            />
                            {submitted && !newPassword && (
                              <span style={{ color: 'Red' }}>* Please Fill</span>
                            )}
                          </div>
                        </div>

                        <div className="form-group">
                          <label className="col-sm-2 control-label">Confirm Password</label>
                          <div className="col-sm-9">
                            <input
                              ref={confirmRef}
                              type="password"
                              className="form-control"
                              value={confirmPassword}
                              onChange={(e) => setConfirmPassword(e.target.value)}
                            />
                            {submitted && !confirmPassword && (
                              <span style={{ color: 'Red' }}>* Please Fill</span>
                            )}
                          </div>
                        </div>
                      </div>

                      <hr />
                      <button
                        type="submit"
                        disabled={submitting}
                        className="btn btn-info pull-right"
                      >
                        {submitting ? 'Updating...' : 'Change Password'}
                      </button>
                      <div className="clearfix"></div>
                    </form>
                  </div>
                </div>
              </div>
          </RapidoPanel>
        </div>
      </div>
    </div>
  );
}
