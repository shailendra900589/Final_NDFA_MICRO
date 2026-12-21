import React, { useEffect, useState } from 'react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import RapidoPanel from '../components/RapidoPanel';
import StatusAlert from '../components/StatusAlert';

export default function AssignPermissionPage() {
  const { serverTimeDash, refreshShell } = useAuth();
  const [roles, setRoles] = useState([]);
  const [selectedRoleId, setSelectedRoleId] = useState('Select');
  const [roleUsers, setRoleUsers] = useState([]);
  const [selectedUser, setSelectedUser] = useState('');
  const [tree, setTree] = useState([]);
  const requestId = React.useRef(0);
  const visibleTree = tree;
  const [expandedNodes, setExpandedNodes] = useState({});
  const [clockText, setClockText] = useState('');
  const [statusMsg, setStatusMsg] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiFetch('/api/permissions/roles')
      .then((res) => {
        setRoles(res.roles || []);
        if (res.serverTime) setClockText(res.serverTime);
      })
      .catch((err) => setStatusMsg({ type: 'danger', text: err.message }));
  }, []);

  async function handleRoleChange(roleId) {
    const id = ++requestId.current;
    setRoleUsers([]);
    setSelectedRoleId(roleId);
    setSelectedUser('');
    setTree([]);
    setStatusMsg(null);
    if (!roleId || roleId === 'Select') {
      setRoleUsers([]);
      return;
    }
    try {
      const res = await apiFetch(`/api/permissions/users?roleId=${encodeURIComponent(roleId)}`);
      if (id !== requestId.current) return;
      setRoleUsers(res.users || []);
    } catch (err) {
      if (id !== requestId.current) return;
      setStatusMsg({ type: 'danger', text: err.message });
    }
  }

  async function handleUserSelect(username) {
    const id = ++requestId.current;
    setTree([]);
    setSelectedUser(username);
    setStatusMsg(null);
    try {
      const res = await apiFetch(
        `/api/permissions/tree?roleId=${encodeURIComponent(selectedRoleId)}&userid=${encodeURIComponent(username)}`
      );
      if (id !== requestId.current) return;
      const nodes = res.tree || [];
      setTree(nodes);
      const expanded = {};
      for (const n of nodes) {
        expanded[n.mId] = true;
      }
      setExpandedNodes(expanded);
    } catch (err) {
      if (id !== requestId.current) return;
      setStatusMsg({ type: 'danger', text: err.message });
    }
  }

  function toggleParent(mId, checked) {
    setTree(prev =>
      prev.map(node => node.mId === mId ? { ...node, checked,
        children: node.children.map(c => ({...c,checked: checked ? c.checked : false})) } : node)
    );
  }

  function toggleChild(mId, urlId, checked) {
    setTree((prev) =>
      prev.map((node) =>
        node.mId === mId
          ? {
              ...node,
              checked: checked || node.checked,
              children: node.children.map((c) =>
                c.urlId === urlId ? { ...c, checked } : c
              ),
            }
          : node
      )
    );
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const id = requestId.current;
    if (saving || !visibleTree.length) return;
    if (!selectedRoleId || selectedRoleId === 'Select' || !selectedUser) {
      setStatusMsg({ type: 'warning', text: 'Please select a Role and a User first.' });
      return;
    }

    const mainMenuIds = visibleTree.filter((n) => n.checked).map((n) => n.mId);
    const subUrlIds = [];
    for (const node of visibleTree.filter(n => n.checked)) {
      for (const child of node.children || []) {
        if (child.checked) subUrlIds.push(child.urlId);
      }
    }

    setSaving(true);
    setStatusMsg(null);
    try {
      const res = await apiFetch('/api/permissions/save', {
        method: 'POST',
        body: JSON.stringify({
          roleId: selectedRoleId,
          userid: selectedUser,
          mainMenuIds,
          subUrlIds,
        }),
      });
      if (id !== requestId.current) return;
      setStatusMsg({ type: 'success', text: res.message || 'Permission updated successfully.....' });
      await refreshShell();
    } catch (err) {
      if (id !== requestId.current) return;
      setStatusMsg({ type: 'danger', text: err.message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="container">
      <div className="toolbar row">
        <div className="col-sm-12 hidden-xs">
          <div className="page-header">
            <h3>
              Assign Permission
              <span className="pull-right">{clockText || serverTimeDash}</span>
            </h3>
          </div>
        </div>
      </div>

      <StatusAlert status={statusMsg} onDismiss={() => setStatusMsg(null)} />

      <div className="row">
        <div className="col-md-12 col-lg-6 col-sm-12">
          <RapidoPanel
            title="Operator Details"
            bodyClass="panel-body no-padding partition-green"
            onRefresh={() => handleRoleChange(selectedRoleId)}
          >
              <div className="col-md-12 col-lg-12 no-padding partition-white">
                <div className="partition">
                  <div className="partition-body padding-15">
                    <div className="form-horizontal">
                      <div className="form-group">
                        <label className="col-sm-2 control-label">Role</label>
                        <div className="col-sm-9">
                          <select
                            className="form-control"
                            value={selectedRoleId}
                            onChange={(e) => handleRoleChange(e.target.value)}
                          >
                            <option value="Select">Select</option>
                            {roles.map((r) => (
                              <option key={`${r.roleId}-${r.groupName}`} value={r.roleId}>
                                {r.groupName}
                              </option>
                            ))}
                          </select>
                          <br />
                        </div>
                      </div>

                      <div className="form-group">
                        <div className="col-sm-12">
                          {roleUsers.length > 0 && (
                            <table style={{ width: '100%' }}>
                              <tbody>
                                {Array.from({ length: Math.ceil(roleUsers.length / 5) }).map((_, rowIdx) => (
                                  <tr key={rowIdx}>
                                    {roleUsers.slice(rowIdx * 5, rowIdx * 5 + 5).map((u) => (
                                      <td key={u} style={{ padding: '4px 6px' }}>
                                        <label style={{ fontWeight: 'normal', cursor: 'pointer' }}>
                                          <input
                                            type="radio"
                                            name="operatorUser"
                                            value={u}
                                            checked={selectedUser === u}
                                            onChange={() => handleUserSelect(u)}
                                          />{' '}
                                          {u}
                                        </label>
                                      </td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          )}
                          <br />
                        </div>
                      </div>
                    </div>
                    <hr />
                  </div>
                </div>
              </div>
          </RapidoPanel>
        </div>

        <div className="col-md-12 col-lg-6 col-sm-12">
          <RapidoPanel
            title="Permission Details"
            bodyClass="panel-body no-padding partition-green"
            onRefresh={() => (selectedUser ? handleUserSelect(selectedUser) : undefined)}
          >
              <div className="col-md-12 col-lg-12 no-padding partition-white">
                <div className="partition">
                  <div className="partition-body padding-15">
                    <form onSubmit={handleSubmit}>
                      <div className="table-responsive nd-treeview">
                        {visibleTree.length > 0 && (
                          <ul>
                            {visibleTree.map((node) => {
                              const isExpanded = Boolean(expandedNodes[node.mId]);
                              return (
                                <li key={node.mId} className="nd-treeview-node">
                                  <div>
                                    {node.children && node.children.length > 0 ? (
                                      <span
                                        className="nd-treeview-toggle"
                                        onClick={() =>
                                          setExpandedNodes((prev) => ({
                                            ...prev,
                                            [node.mId]: !isExpanded,
                                          }))
                                        }
                                      >
                                        <i className={`fa fa-${isExpanded ? 'minus' : 'plus'}-square-o`}></i>
                                      </span>
                                    ) : (
                                      <span className="nd-treeview-toggle"></span>
                                    )}
                                    <label style={{ fontWeight: 600, cursor: 'pointer', marginBottom: 0 }}>
                                      <input
                                        type="checkbox"
                                        checked={node.checked}
                                        onChange={(e) => toggleParent(node.mId, e.target.checked)}
                                      />{' '}
                                      {node.menu}
                                    </label>
                                  </div>

                                  {isExpanded && node.children && node.children.length > 0 && (
                                    <ul>
                                      {node.children.map((child) => (
                                        <li key={child.urlId} className="nd-treeview-node">
                                          <label style={{ fontWeight: 'normal', cursor: 'pointer', marginBottom: 0 }}>
                                            <input
                                              type="checkbox"
                                              checked={child.checked}
                                              onChange={(e) =>
                                                toggleChild(node.mId, child.urlId, e.target.checked)
                                              }
                                            />{' '}
                                            {child.menu}
                                          </label>
                                        </li>
                                      ))}
                                    </ul>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        )}

                        <div style={{ marginTop: '12px' }}>
                          <button type="submit" disabled={saving || !visibleTree.length} className="btn btn-sm btn-info">
                            {saving ? 'Submitting...' : 'Submit'}
                          </button>
                        </div>
                      </div>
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
