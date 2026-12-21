import React, { useState } from 'react';
import PanelHeadingTools from './PanelHeadingTools';

export default function RapidoPanel({
  title,
  panelClass = 'panel panel-white',
  headingClass = 'panel-heading border-light',
  bodyClass = 'panel-body',
  bodyStyle,
  onRefresh,
  children,
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [closed, setClosed] = useState(false);

  if (closed) {
    return null;
  }

  return (
    <div className={`${panelClass}${fullscreen ? ' panel-fullscreen-active' : ''}`}>
      <div className={headingClass}>
        <h4 className="panel-title">{title}</h4>
        <PanelHeadingTools
          onRefresh={onRefresh}
          collapsed={collapsed}
          onToggleCollapse={() => setCollapsed((v) => !v)}
          fullscreen={fullscreen}
          onToggleFullscreen={() => setFullscreen((v) => !v)}
          onClose={() => setClosed(true)}
        />
      </div>
      {!collapsed && (
        <div className={bodyClass} style={bodyStyle}>
          {children}
        </div>
      )}
    </div>
  );
}
