import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import StatusAlert from '../../components/StatusAlert';

const EMPTY = {
  id: null,
  name: '',
  loanAmount: '',
  noOfInst: '',
  loanDuration: '',
  guarantorName: '',
  guarantorRel: '',
  mobileNo: '',
};

export default function CallingEntryPage() {
  const [form, setForm] = useState(EMPTY);
  const [items, setItems] = useState([]);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  async function load() {
    try {
      const res = await apiFetch('/api/mandates/calling-entry');
      setItems(res.items || []);
    } catch (e) {
      setErr(e.message);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleSave(e) {
    e.preventDefault();
    setMsg('');
    setErr('');
    try {
      if (form.id) {
        const res = await apiFetch(`/api/mandates/calling-entry/${form.id}`, {
          method: 'PUT',
          body: JSON.stringify(form),
        });
        setMsg(res.message);
      } else {
        const res = await apiFetch('/api/mandates/calling-entry', {
          method: 'POST',
          body: JSON.stringify(form),
        });
        setMsg(res.message);
      }
      setForm(EMPTY);
      await load();
    } catch (e2) {
      setErr(e2.message);
    }
  }

  async function handleDelete(id) {
    if (!window.confirm('Delete this enquiry record?')) return;
    setMsg('');
    setErr('');
    try {
      const res = await apiFetch(`/api/mandates/calling-entry/${id}`, { method: 'DELETE' });
      setMsg(res.message);
      await load();
    } catch (e) {
      setErr(e.message);
    }
  }

  return (
    <div className="container-fluid">
      <div className="toolbar row">
        <div className="col-sm-12">
          <div className="page-header">
            <h3>Enquiry / Calling Entry</h3>
          </div>
        </div>
      </div>

      <StatusAlert type="success" message={msg} onClose={() => setMsg('')} />
      {err && <div className="alert alert-danger">{err}</div>}

      <div className="panel panel-white">
        <div className="panel-heading border-light"><h4 className="panel-title">Enquiry Entry Details</h4></div>
        <div className="panel-body">
          <form onSubmit={handleSave}>
            <div className="row">
              <div className="col-md-3 form-group">
                <label>Customer Name *</label>
                <input required className="form-control" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </div>
              <div className="col-md-3 form-group">
                <label>Loan Amount *</label>
                <input required type="number" className="form-control" value={form.loanAmount} onChange={(e) => setForm({ ...form, loanAmount: e.target.value })} />
              </div>
              <div className="col-md-3 form-group">
                <label>No. Of Installments *</label>
                <input required type="number" className="form-control" value={form.noOfInst} onChange={(e) => setForm({ ...form, noOfInst: e.target.value })} />
              </div>
              <div className="col-md-3 form-group">
                <label>Loan Duration (Days/Months) *</label>
                <input required type="number" className="form-control" value={form.loanDuration} onChange={(e) => setForm({ ...form, loanDuration: e.target.value })} />
              </div>
            </div>
            <div className="row">
              <div className="col-md-4 form-group">
                <label>Guarantor Name *</label>
                <input required className="form-control" value={form.guarantorName} onChange={(e) => setForm({ ...form, guarantorName: e.target.value })} />
              </div>
              <div className="col-md-4 form-group">
                <label>Guarantor Relation *</label>
                <input required className="form-control" value={form.guarantorRel} onChange={(e) => setForm({ ...form, guarantorRel: e.target.value })} />
              </div>
              <div className="col-md-4 form-group">
                <label>Mobile No *</label>
                <input required className="form-control" value={form.mobileNo} onChange={(e) => setForm({ ...form, mobileNo: e.target.value })} />
              </div>
            </div>
            <div className="btn-toolbar">
              <button type="submit" className="btn btn-primary">{form.id ? 'Modify' : 'Save'}</button>
              {form.id && <button type="button" className="btn btn-default" onClick={() => setForm(EMPTY)}>Cancel</button>}
            </div>
          </form>
        </div>
      </div>

      <div className="panel panel-white">
        <div className="panel-heading border-light"><h4 className="panel-title">Calling Enquiry List</h4></div>
        <div className="panel-body table-responsive">
          <table className="table table-bordered table-striped">
            <thead>
              <tr style={{ background: '#DE3E07', color: '#FFFFCC' }}>
                <th>Name</th>
                <th>Loan Amount</th>
                <th>No Of Inst</th>
                <th>Duration</th>
                <th>Guarantor Name</th>
                <th>Guarantor Rel</th>
                <th>Mobile No</th>
                <th>Entry User</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {items.map((r) => (
                <tr key={r.Id}>
                  <td>{r.Name}</td>
                  <td>{r.LoanAmount}</td>
                  <td>{r.NoOfInst}</td>
                  <td>{r.LoanDuration}</td>
                  <td>{r.GuarantorName}</td>
                  <td>{r.GuarantorRel}</td>
                  <td>{r.MobileNo}</td>
                  <td>{r.EntryUser}</td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-xs btn-info"
                      style={{ marginRight: 6 }}
                      onClick={() => setForm({
                        id: r.Id,
                        name: r.Name || '',
                        loanAmount: r.LoanAmount || '',
                        noOfInst: r.NoOfInst || '',
                        loanDuration: r.LoanDuration || '',
                        guarantorName: r.GuarantorName || '',
                        guarantorRel: r.GuarantorRel || '',
                        mobileNo: r.MobileNo || '',
                      })}
                    >
                      Edit
                    </button>
                    <button type="button" className="btn btn-xs btn-danger" onClick={() => handleDelete(r.Id)}>Delete</button>
                  </td>
                </tr>
              ))}
              {!items.length && <tr><td colSpan={9} className="text-center">No records Found</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
