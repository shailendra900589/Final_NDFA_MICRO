import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../api/client';
import RapidoPanel from '../components/RapidoPanel';

export default function DashboardNewPage() {
  const [data, setData] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  const loadSummary = useCallback(() => {
    setErrorMsg('');
    apiFetch('/api/dashboard/superadmin-summary')
      .then(setData)
      .catch((err) => setErrorMsg(err.message));
  }, []);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  const cards = data?.cards || {};
  const pending = data?.pendingDisbursement?.rows || [];
  const totals = data?.pendingDisbursement?.totals || {};

  return (
    <div className="container">
      <div className="toolbar row">
        <div className="col-sm-12 hidden-xs">
          <div className="page-header">
            <h3>
              Dashboard
              <span className="pull-right" style={{ fontSize: '14px' }}>
                {data?.serverClockDash || ''}
              </span>
            </h3>
          </div>
        </div>
      </div>

      {errorMsg && <div className="alert alert-danger">{errorMsg}</div>}

      <div className="row">
        <div className="col-md-12">
          <RapidoPanel
            title="DASBOARD"
            bodyClass="panel-body padding-15"
            onRefresh={loadSummary}
          >
            <div className="row">
              <div className="col-md-3">
                <div className="mini-stat B1 clearfix texture-box blue">
                  <span className="mini-stat-icon tar">
                    <i className="fa fa-users"></i>
                  </span>
                  <div className="mini-stat-info">
                    <span>
                      <strong style={{ fontSize: '10px' }}>{cards.totalMember ?? 0}</strong>
                    </span>
                    <h6>Total Member</h6>
                  </div>
                </div>
              </div>
              <div className="col-md-3">
                <div className="mini-stat B2 clearfix texture-box gray">
                  <span className="mini-stat-icon">
                    <i className="fa fa-money"></i>
                  </span>
                  <div className="mini-stat-info">
                    <span>{cards.totalDisbursAmt ?? 0}</span>
                    <h6>Total Disburse Amt</h6>
                  </div>
                </div>
              </div>
            </div>
          </RapidoPanel>
        </div>
      </div>

      <div className="row">
        <div className="col-md-12 col-lg-6 col-sm-12">
          <RapidoPanel
            title="Pending Disbursement Application"
            bodyClass="panel-body padding-15"
            onRefresh={loadSummary}
          >
            <table className="table table-bordered table-condensed">
                <thead>
                  <tr>
                    <th>Branch</th>
                    <th>Pending Application</th>
                    <th>Count</th>
                    <th>CV Count</th>
                  </tr>
                </thead>
                <tbody>
                  {pending.length === 0 ? (
                    <tr>
                      <td colSpan={4}>No records Found</td>
                    </tr>
                  ) : (
                    pending.map((r) => (
                      <tr key={r.Branch}>
                        <td>{r.Branch}</td>
                        <td>{r.PendingTotalCount}</td>
                        <td>{r.SaralCount}</td>
                        <td>{r.CVCount}</td>
                      </tr>
                    ))
                  )}
                </tbody>
                {pending.length > 0 && (
                  <tfoot>
                    <tr style={{ backgroundColor: '#e6e8e8', fontWeight: 'bold' }}>
                      <td>TOTAL</td>
                      <td>{totals.PendingTotalCount}</td>
                      <td>{totals.SaralCount}</td>
                      <td>{totals.CVCount}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
          </RapidoPanel>
        </div>
      </div>
    </div>
  );
}
