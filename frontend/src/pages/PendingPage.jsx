import React from 'react';
import { Link, useLocation } from 'react-router-dom';

export default function PendingPage() {
  const location = useLocation();
  const pageName = `${location.pathname}${location.search}`;

  return (
    <div className="container" style={{ marginTop: '20px' }}>
      <div className="panel panel-white">
        <div className="panel-heading border-light">
          <h4 className="panel-title">Page Not Found</h4>
        </div>
        <div className="panel-body padding-15">
          <div className="alert alert-warning">
            <strong>{pageName}</strong> could not be found or is not enabled for this workspace.
          </div>
          <Link to="/dashboard" className="btn btn-info btn-sm">
            Back to Dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
