import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import RapidoPanel from '../components/RapidoPanel';
import StatusAlert from '../components/StatusAlert';

const EMPTY_FORM = {
  username: '',
  password: '',
  roleId: '',
  backDays: '0',
  readRecord: false,
  removeUser: false,
  addRecord: false,
  updateUser: false,
  modifyRecord: false,
  createUser: false,
  deleteRecord: false,
  viewUser: false,
  loanTypeSaral: false,
  loanTypeCv: false,
};

export default function UserAdministrationPage() {
  const { serverTimeDash } = useAuth();
  const initialDays = React.useRef("0");
  const [form, setForm] = useState(EMPTY_FORM);
  const [mode, setMode] = useState('Save'); // 'Save' | 'Modify'
  const [oldUsername, setOldUsername] = useState('');
  const [showRightsPanel, setShowRightsPanel] = useState(true);
  const [groups, setGroups] = useState([]);
  const [users, setUsers] = useState([]);
  const [callerRights, setCallerRights] = useState(null);
  const showBackDays = String(callerRights?.roleId) === '1' && callerRights?.updateUser;
  const [clockText, setClockText] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [statusMsg, setStatusMsg] = useState(null);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async (filterUser = null) => {
    const q = filterUser ? `?username=${encodeURIComponent(filterUser)}` : '';
    const data = await apiFetch(`/api/users${q}`);
    setGroups(data.groups || []);
    setUsers(data.users || []);
    setCallerRights(data.callerRights || null);
    if (data.serverTime) setClockText(data.serverTime);
  }, []);

  useEffect(() => {
    loadData().catch((err) => {
      setStatusMsg({ type: 'danger', text: err.message });
    });
  }, [loadData]);

  function resetForm() {
    setForm(EMPTY_FORM);
    setMode('Save');
    setOldUsername('');
    setSubmitted(false);
  }

  function handleUsernameKeyPress(e) {
    // Mirrors isAlphabetNunericKey from ASP.NET MasterPage
    const ch = e.key;
    if (ch.length === 1 && !/^[a-zA-Z0-9 .]$/.test(ch)) {
      e.preventDefault();
    }
  }

  async function handleUsernameChange(val) {
    setForm((prev) => ({ ...prev, username: val }));
    if (val.trim().length >= 1) {
      try {
        const res = await apiFetch(`/api/users/search?prefix=${encodeURIComponent(val)}`);
        setSuggestions(res.usernames || []);
        setShowSuggestions((res.usernames || []).length > 0);
      } catch {
        setSuggestions([]);
      }
    } else {
      setSuggestions([]);
      setShowSuggestions(false);
    }
  }

  function handleGroupChange(roleIdVal) {
    setForm((prev) => ({ ...prev, roleId: roleIdVal }));
    // Mirrors ddlgroup_SelectedIndexChanged: ddlgroup.SelectedIndex == 2 -> 'User'
    setShowRightsPanel(roleIdVal === '2');
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitted(true);
    setStatusMsg(null);

    if (!form.username.trim() || !form.password || !form.roleId) {
      return;
    }

    const selectedGroup = groups.find((g) => g.value === form.roleId);
    const payload = {
      ...form,
      groupName: selectedGroup ? selectedGroup.label : '',
    };

    if (!showBackDays || (mode === "Modify" && form.backDays === initialDays.current)) delete payload.backDays;
    setSaving(true);
    try {
      if (mode === 'Save') {
        const res = await apiFetch('/api/users', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setStatusMsg({ type: 'success', text: res.message || 'Record Saved Successfully !' });
        resetForm();
        await loadData();
      } else {
        const res = await apiFetch(`/api/users/${encodeURIComponent(oldUsername)}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setStatusMsg({ type: 'success', text: res.message || 'Record Updated Successfully !' });
        resetForm();
        await loadData();
      }
    } catch (err) {
      setStatusMsg({ type: 'danger', text: err.message });
    } finally {
      setSaving(false);
    }
  }

  async function handleEdit(userCode) {
    setStatusMsg(null);
    try {
      const res = await apiFetch(`/api/users/${encodeURIComponent(userCode)}`);
      const u = res.user;
      initialDays.current = String(u.backDays ?? 0);
      setMode('Modify');
      setOldUsername(u.username);
      setShowRightsPanel(true);
      setForm({
        username: u.username,
        password: u.password,
        roleId: u.roleId,
        backDays: u.backDays || '0',
        readRecord: Boolean(u.readRecord),
        removeUser: Boolean(u.removeUser),
        addRecord: Boolean(u.addRecord),
        updateUser: Boolean(u.updateUser),
        modifyRecord: Boolean(u.modifyRecord),
        createUser: Boolean(u.createUser),
        deleteRecord: Boolean(u.deleteRecord),
        viewUser: Boolean(u.viewUser),
        loanTypeSaral: Boolean(u.loanTypeSaral),
        loanTypeCv: Boolean(u.loanTypeCv),
      });
    } catch (err) {
      setStatusMsg({ type: 'danger', text: err.message });
    }
  }

  async function handleDelete(userCode) {
    if (!window.confirm('Are you sure you want to Remove this Record!')) {
      return;
    }
    setStatusMsg(null);
    try {
      const res = await apiFetch(`/api/users/${encodeURIComponent(userCode)}`, {
        method: 'DELETE',
      });
      setStatusMsg({ type: 'success', text: res.message || 'Record Deleted Successfully !' });
      resetForm();
      await loadData();
    } catch (err) {
      setStatusMsg({ type: 'danger', text: err.message });
    }
  }

  const canSaveOrModify = mode === 'Modify' ? true : callerRights ? callerRights.addRecord : true;
  const canEditRows = callerRights ? callerRights.modifyRecord : true;
  const canDeleteRows = callerRights ? callerRights.deleteRecord : true;

  return (
    <div className="container">
      <div className="toolbar row">
        <div className="col-sm-12 hidden-xs">
          <div className="page-header">
            <h3>
              User Administration
              <span className="pull-right">{clockText || serverTimeDash}</span>
            </h3>
          </div>
        </div>
      </div>

      <StatusAlert status={statusMsg} onDismiss={() => setStatusMsg(null)} />

      <div className="row">
        <div className="col-md-12 col-lg-6 col-sm-12">
          <RapidoPanel
            title="User Administration Details"
            bodyClass="panel-body no-padding partition-green"
            onRefresh={() => loadData()}
          >
              <div className="col-md-12 col-lg-12 no-padding partition-white">
                <div className="partition">
                  <div className="partition-body padding-15">
                    <form onSubmit={handleSubmit}>
                      <div className="form-horizontal">
                        <div className="form-group">
                          <label className="col-sm-2 control-label">Username</label>
                          <div className="col-sm-10 nd-autocomplete-wrap">
                            <input
                              type="text"
                              className="form-control"
                              value={form.username}
                              onKeyPress={handleUsernameKeyPress}
                              onChange={(e) => handleUsernameChange(e.target.value)}
                              onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
                            />
                            {showSuggestions && suggestions.length > 0 && (
                              <ul className="nd-autocomplete-list">
                                {suggestions.map((name) => (
                                  <li
                                    key={name}
                                    onMouseDown={() => {
                                      setForm((prev) => ({ ...prev, username: name }));
                                      setShowSuggestions(false);
                                    }}
                                  >
                                    {name}
                                  </li>
                                ))}
                              </ul>
                            )}
                            {submitted && !form.username.trim() && (
                              <span style={{ color: 'Red' }}>* Please Fill</span>
                            )}
                          </div>
                        </div>

                        <div className="form-group">
                          <label className="col-sm-2 control-label">Password</label>
                          <div className="col-sm-10">
                            <input
                              type={mode === 'Modify' ? 'text' : 'password'}
                              className="form-control"
                              value={form.password}
                              onChange={(e) => setForm((prev) => ({ ...prev, password: e.target.value }))}
                            />
                            {submitted && !form.password && (
                              <span style={{ color: 'Red' }}>* Please Fill</span>
                            )}
                          </div>
                        </div>

                        <div className="form-group">
                          <label className="col-sm-2 control-label">Group</label>
                          <div className="col-sm-10">
                            <select
                              className="form-control"
                              value={form.roleId}
                              onChange={(e) => handleGroupChange(e.target.value)}
                            >
                              {groups.map((g) => (
                                <option key={g.value || 'empty'} value={g.value}>
                                  {g.label}
                                </option>
                              ))}
                            </select>
                            {submitted && !form.roleId && (
                              <span style={{ color: 'Red' }}>* Please Select</span>
                            )}
                          </div>
                        </div>

                        {showBackDays && (
                          <div className="form-group">
                            <label className="col-sm-2 control-label">Back Days</label>
                            <div className="col-sm-10">
                              <input
                                type="number" min="0" max="3650" step="1" required
                                className="form-control" value={form.backDays}
                                onChange={(e) => setForm((prev) => ({ ...prev, backDays: e.target.value }))}
                              />
                            </div>
                          </div>
                        )}

                        {showRightsPanel && (
                          <div className="form-group">
                            <div className="col-sm-12">
                              <table className="table table-bordered table-condensed table-responsive">
                                <tbody>
                                  <tr>
                                    <td colSpan={2}>
                                      <label className="control-label">Rights</label>
                                    </td>
                                  </tr>
                                  <tr>
                                    <td>
                                      <label style={{ fontWeight: 'normal' }}>
                                        <input
                                          type="checkbox"
                                          checked={form.readRecord}
                                          onChange={(e) =>
                                            setForm((p) => ({ ...p, readRecord: e.target.checked }))
                                          }
                                        />{' '}
                                        Read Record
                                      </label>
                                    </td>
                                    <td>
                                      <label style={{ fontWeight: 'normal' }}>
                                        <input
                                          type="checkbox"
                                          checked={form.removeUser}
                                          onChange={(e) =>
                                            setForm((p) => ({ ...p, removeUser: e.target.checked }))
                                          }
                                        />{' '}
                                        Remove User
                                      </label>
                                    </td>
                                  </tr>
                                  <tr>
                                    <td>
                                      <label style={{ fontWeight: 'normal' }}>
                                        <input
                                          type="checkbox"
                                          checked={form.addRecord}
                                          onChange={(e) =>
                                            setForm((p) => ({ ...p, addRecord: e.target.checked }))
                                          }
                                        />{' '}
                                        Add Record
                                      </label>
                                    </td>
                                    <td>
                                      <label style={{ fontWeight: 'normal' }}>
                                        <input
                                          type="checkbox"
                                          checked={form.updateUser}
                                          onChange={(e) =>
                                            setForm((p) => ({ ...p, updateUser: e.target.checked }))
                                          }
                                        />{' '}
                                        Update User
                                      </label>
                                    </td>
                                  </tr>
                                  <tr>
                                    <td>
                                      <label style={{ fontWeight: 'normal' }}>
                                        <input
                                          type="checkbox"
                                          checked={form.modifyRecord}
                                          onChange={(e) =>
                                            setForm((p) => ({ ...p, modifyRecord: e.target.checked }))
                                          }
                                        />{' '}
                                        Modify Record
                                      </label>
                                    </td>
                                    <td>
                                      <label style={{ fontWeight: 'normal' }}>
                                        <input
                                          type="checkbox"
                                          checked={form.createUser}
                                          onChange={(e) =>
                                            setForm((p) => ({ ...p, createUser: e.target.checked }))
                                          }
                                        />{' '}
                                        Create User
                                      </label>
                                    </td>
                                  </tr>
                                  <tr>
                                    <td>
                                      <label style={{ fontWeight: 'normal' }}>
                                        <input
                                          type="checkbox"
                                          checked={form.deleteRecord}
                                          onChange={(e) =>
                                            setForm((p) => ({ ...p, deleteRecord: e.target.checked }))
                                          }
                                        />{' '}
                                        Delete Record
                                      </label>
                                    </td>
                                    <td>
                                      <label style={{ fontWeight: 'normal' }}>
                                        <input
                                          type="checkbox"
                                          checked={form.viewUser}
                                          onChange={(e) =>
                                            setForm((p) => ({ ...p, viewUser: e.target.checked }))
                                          }
                                        />{' '}
                                        View User
                                      </label>
                                    </td>
                                  </tr>
                                </tbody>
                              </table>
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="panel-footer">
                        {canSaveOrModify && (
                          <button type="submit" disabled={saving} className="btn btn-info">
                            {saving ? 'Please wait...' : mode}
                          </button>
                        )}
                        {mode === 'Modify' && (
                          <button
                            type="button"
                            className="btn btn-default"
                            style={{ marginLeft: '8px' }}
                            onClick={resetForm}
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </form>
                  </div>
                </div>
              </div>
          </RapidoPanel>
        </div>

        <div className="col-md-12 col-lg-6 col-sm-12">
          <RapidoPanel
            title="User Administration Details"
            bodyClass="panel-body no-padding partition-green"
            onRefresh={() => loadData()}
          >
              <div className="col-md-12 col-lg-12 no-padding partition-white">
                <div className="partition">
                  <div className="partition-body padding-15">
                    <div className="table-responsive">
                      <table
                        className="table table-bordered table-condensed"
                        style={{
                          backgroundColor: 'White',
                          borderColor: '#CC9966',
                          borderWidth: '1px',
                          textTransform: 'none',
                        }}
                      >
                        <thead>
                          <tr style={{ backgroundColor: '#DE3E07', color: '#FFFFCC', fontWeight: 'bold' }}>
                            <th>User Code</th>
                            <th>User Name</th>
                            <th>Password</th>
                            <th>Group</th>
                            {canEditRows && <th>Edit</th>}
                            {canDeleteRows && <th>Delete</th>}
                          </tr>
                        </thead>
                        <tbody>
                          {users.length === 0 ? (
                            <tr>
                              <td colSpan={6} style={{ color: '#330099' }}>
                                No records Found
                              </td>
                            </tr>
                          ) : (
                            users.map((u) => (
                              <tr key={u.userCode} style={{ backgroundColor: 'White', color: '#330099' }}>
                                <td>{u.userCode}</td>
                                <td>{u.username}</td>
                                <td>{u.password}</td>
                                <td>{u.groupName}</td>
                                {canEditRows && (
                                  <td>
                                    <button
                                      type="button"
                                      onClick={() => handleEdit(u.userCode)}
                                      style={{ border: 'none', background: 'transparent', padding: 0 }}
                                      title="Edit"
                                    >
                                      <img src="/img/edit.png" alt="Edit" />
                                    </button>
                                  </td>
                                )}
                                {canDeleteRows && (
                                  <td>
                                    <button
                                      type="button"
                                      onClick={() => handleDelete(u.userCode)}
                                      style={{ border: 'none', background: 'transparent', padding: 0 }}
                                      title="Delete"
                                    >
                                      <img src="/img/delete.png" alt="Delete" />
                                    </button>
                                  </td>
                                )}
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </div>
          </RapidoPanel>
        </div>
      </div>
    </div>
  );
}
