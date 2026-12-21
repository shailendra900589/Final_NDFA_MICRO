import React, { useState } from 'react';

export default function PanelHeadingTools({ onRefresh, collapsed, onToggleCollapse, fullscreen, onToggleFullscreen, onClose }) {
  const [open, setOpen] = useState(false);

  return (
    <ul className="panel-heading-tabs border-light">
      <li className="panel-tools">
        <div className={`dropdown ${open ? 'open' : ''}`}>
          <a
            href="#tools"
            className="btn btn-xs dropdown-toggle btn-transparent-grey"
            onClick={(e) => {
              e.preventDefault();
              setOpen((v) => !v);
            }}
          >
            <i className="fa fa-cog"></i>
          </a>
          <ul className="dropdown-menu dropdown-light pull-right" role="menu">
            <li>
              <a
                className="panel-collapse collapses"
                href="#collapse"
                onClick={(e) => {
                  e.preventDefault();
                  setOpen(false);
                  onToggleCollapse?.();
                }}
              >
                <i className={`fa fa-angle-${collapsed ? 'down' : 'up'}`}></i>{' '}
                <span>{collapsed ? 'Expand' : 'Collapse'}</span>
              </a>
            </li>
            <li>
              <a
                className="panel-refresh"
                href="#refresh"
                onClick={(e) => {
                  e.preventDefault();
                  setOpen(false);
                  onRefresh?.();
                }}
              >
                <i className="fa fa-refresh"></i> <span>Refresh</span>
              </a>
            </li>
            <li>
              <a
                className="panel-expand"
                href="#fullscreen"
                onClick={(e) => {
                  e.preventDefault();
                  setOpen(false);
                  onToggleFullscreen?.();
                }}
              >
                <i className={`fa fa-${fullscreen ? 'compress' : 'expand'}`}></i>{' '}
                <span>{fullscreen ? 'Exit Fullscreen' : 'Fullscreen'}</span>
              </a>
            </li>
          </ul>
        </div>
        <a
          className="btn btn-xs btn-link panel-close"
          href="#close"
          onClick={(e) => {
            e.preventDefault();
            onClose?.();
          }}
        >
          <i className="fa fa-times"></i>
        </a>
      </li>
    </ul>
  );
}
