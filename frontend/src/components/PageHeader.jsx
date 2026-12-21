import React from 'react';
import { useAuth } from '../context/AuthContext';

export default function PageHeader({ title, serverTime }) {
  const { serverTimeDash } = useAuth();
  return (
    <div className="toolbar row">
      <div className="col-sm-12 hidden-xs">
        <div className="page-header">
          <h3>
            {title}
            <span className="pull-right" style={{ fontSize: '14px' }}>
              {serverTime || serverTimeDash || ''}
            </span>
          </h3>
        </div>
      </div>
    </div>
  );
}
