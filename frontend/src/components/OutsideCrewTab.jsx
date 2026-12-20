import { useCallback, useEffect, useMemo, useState } from "react";
import { Pencil, Plus, Trash2, Users } from "lucide-react";
import client from "../api/client";
import Modal from "./Modal";
import ConfirmDialog from "./ConfirmDialog";
import CustomDropdown from "./CustomDropdown";
import CalendarPicker from "./CalendarPicker";
import EmptyState from "./EmptyState";
import { toastError, toastSuccess } from "./ErrorToast";
import { localDateISO, localMonthISO, money } from "../utils/format";
import { errorMessage } from "../utils/errors";

const MODES = [
  { value: "", label: "—" },
  { value: "cash", label: "Cash" },
  { value: "upi", label: "UPI" },
  { value: "bank", label: "Bank transfer" },
];

const emptyEntry = () => ({ id: null, work_date: localDateISO(), house_id: "", worker_id: "", amount: "", is_paid: false, payment_mode: "", notes: "" });
const emptyWorker = () => ({ id: null, full_name: "", phone: "", is_active: true });

function fmtDate(s) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
}

// Housekeeping > Outside Crew: contract cleaners paid per house cleaned, per date.
export default function OutsideCrewTab({ houses }) {
  const [month, setMonth] = useState(() => localMonthISO());
  const [entries, setEntries] = useState([]);
  const [workers, setWorkers] = useState([]);
  const [entryForm, setEntryForm] = useState(null);
  const [workerForm, setWorkerForm] = useState(null);
  const [showWorkers, setShowWorkers] = useState(false);
  const [confirmDel, setConfirmDel] = useState(null);
  const [formErr, setFormErr] = useState("");
  const [busy, setBusy] = useState(false);

  const loadWorkers = useCallback(async () => {
    try { setWorkers((await client.get("/api/outside-housekeeping/workers")).data); }
    catch (err) { toastError(err, "Could not load workers"); }
  }, []);
  const loadEntries = useCallback(async () => {
    try { setEntries((await client.get("/api/outside-housekeeping/entries", { params: { month } })).data); }
    catch (err) { toastError(err, "Could not load entries"); }
  }, [month]);

  useEffect(() => { loadWorkers(); }, [loadWorkers]);
  useEffect(() => { loadEntries(); }, [loadEntries]);

  const totals = useMemo(() => {
    const t = { total: 0, paid: 0, pending: 0 };
    for (const e of entries) {
      t.total += e.amount;
      if (e.is_paid) t.paid += e.amount; else t.pending += e.amount;
    }
    return t;
  }, [entries]);

  const perWorker = useMemo(() => {
    const map = new Map();
    for (const e of entries) {
      const r = map.get(e.worker_id) || { name: e.worker_name, jobs: 0, total: 0, pending: 0 };
      r.jobs += 1; r.total += e.amount; if (!e.is_paid) r.pending += e.amount;
      map.set(e.worker_id, r);
    }
    return [...map.values()].sort((a, b) => b.total - a.total);
  }, [entries]);

  const houseOptions = houses.map((h) => ({ value: String(h.id), label: h.name }));
  const workerOptions = workers.filter((w) => w.is_active || String(w.id) === String(entryForm?.worker_id))
    .map((w) => ({ value: String(w.id), label: w.full_name }));

  async function saveEntry(e) {
    e.preventDefault();
    setFormErr("");
    const f = entryForm;
    if (!f.house_id) return setFormErr("Choose the house");
    if (!f.worker_id) return setFormErr("Choose the worker");
    if (f.amount === "" || Number(f.amount) < 0) return setFormErr("Enter the amount");
    const body = {
      work_date: f.work_date, house_id: Number(f.house_id), worker_id: Number(f.worker_id),
      amount: Number(f.amount), is_paid: f.is_paid, payment_mode: f.payment_mode || null, notes: f.notes.trim() || null,
    };
    setBusy(true);
    try {
      if (f.id) await client.put(`/api/outside-housekeeping/entries/${f.id}`, body);
      else await client.post("/api/outside-housekeeping/entries", body);
      toastSuccess("Entry saved");
      setEntryForm(null);
      loadEntries();
    } catch (err) { setFormErr(errorMessage(err, "Could not save entry")); }
    finally { setBusy(false); }
  }

  async function togglePaid(en) {
    try {
      await client.put(`/api/outside-housekeeping/entries/${en.id}`, {
        work_date: en.work_date, house_id: en.house_id, worker_id: en.worker_id, amount: en.amount,
        is_paid: !en.is_paid, payment_mode: en.payment_mode, notes: en.notes,
      });
      loadEntries();
    } catch (err) { toastError(err, "Could not update"); }
  }

  async function deleteEntry() {
    setBusy(true);
    try {
      await client.delete(`/api/outside-housekeeping/entries/${confirmDel.id}`);
      toastSuccess("Entry deleted");
      setConfirmDel(null);
      loadEntries();
    } catch (err) { toastError(err, "Could not delete"); }
    finally { setBusy(false); }
  }

  async function saveWorker(e) {
    e.preventDefault();
    setFormErr("");
    const f = workerForm;
    if (!f.full_name.trim()) return setFormErr("Enter the worker's name");
    const body = { full_name: f.full_name, phone: f.phone, is_active: f.is_active };
    try {
      if (f.id) await client.put(`/api/outside-housekeeping/workers/${f.id}`, body);
      else await client.post("/api/outside-housekeeping/workers", body);
      setWorkerForm(null);
      loadWorkers();
    } catch (err) { setFormErr(errorMessage(err, "Could not save worker")); }
  }

  return (
    <>
      <section className="ui-card ui-card-fill">
        <div className="ui-toolbar">
          <div className="ui-toolbar-left" style={{ gap: 8, flexWrap: "wrap" }}>
            <div className="ui-field" style={{ width: 170 }}>
              <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
            </div>
            <button type="button" className="ui-btn-ghost" onClick={() => { setFormErr(""); setShowWorkers(true); }}>
              <Users size={14} /> Workers ({workers.length})
            </button>
          </div>
          <button type="button" onClick={() => { setFormErr(""); setEntryForm(emptyEntry()); }}>
            <Plus size={14} /> Add Entry
          </button>
        </div>

        <div className="ui-card-body" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="ui-kpi-strip">
            <div className="ui-kpi"><div><div className="ui-kpi-label">Total this month</div><div className="ui-kpi-value">{money(totals.total)}</div></div></div>
            <div className="ui-kpi"><div><div className="ui-kpi-label">Paid</div><div className="ui-kpi-value">{money(totals.paid)}</div></div></div>
            <div className={`ui-kpi${totals.pending > 0 ? " alert" : ""}`}><div><div className="ui-kpi-label">Pending</div><div className="ui-kpi-value">{money(totals.pending)}</div></div></div>
            <div className="ui-kpi"><div><div className="ui-kpi-label">Houses cleaned</div><div className="ui-kpi-value">{entries.length}</div></div></div>
          </div>

          {entries.length === 0 ? (
            <EmptyState icon={Users} title="No entries this month" description="Add an entry for each house an outside worker cleaned." />
          ) : (
            <>
              <table className="ui-table">
                <thead><tr><th>Date</th><th>House</th><th>Worker</th><th className="num">Amount</th><th>Mode</th><th>Status</th><th>Notes</th><th className="actions">Actions</th></tr></thead>
                <tbody>
                  {entries.map((en) => (
                    <tr key={en.id}>
                      <td>{fmtDate(en.work_date)}</td>
                      <td style={{ fontWeight: 600 }}>{en.house_name}</td>
                      <td>{en.worker_name}{en.worker_phone ? <div className="muted" style={{ fontSize: 12 }}>{en.worker_phone}</div> : null}</td>
                      <td className="num">{money(en.amount)}</td>
                      <td>{MODES.find((m) => m.value === (en.payment_mode || ""))?.label}</td>
                      <td>
                        <button type="button" className={`status-badge ${en.is_paid ? "status-clean" : "status-dirty"}`} style={{ cursor: "pointer", border: 0 }} onClick={() => togglePaid(en)} title="Click to toggle">
                          {en.is_paid ? "Paid" : "Pending"}
                        </button>
                      </td>
                      <td className="muted" style={{ fontSize: 12.5 }}>{en.notes || "—"}</td>
                      <td className="actions">
                        <div className="ui-row-actions">
                          <button type="button" className="ui-btn-sm ui-btn-ghost" onClick={() => { setFormErr(""); setEntryForm({ ...emptyEntry(), ...en, house_id: String(en.house_id), worker_id: String(en.worker_id), amount: String(en.amount), payment_mode: en.payment_mode || "", notes: en.notes || "" }); }}>
                            <Pencil size={13} /> Edit
                          </button>
                          <button type="button" className="ui-btn-sm ui-btn-ghost" style={{ color: "var(--danger-solid)" }} onClick={() => setConfirmDel(en)}><Trash2 size={13} /></button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <h4 style={{ margin: "6px 0 0" }}>By worker</h4>
              <table className="ui-table">
                <thead><tr><th>Worker</th><th className="num">Houses</th><th className="num">Total</th><th className="num">Pending</th></tr></thead>
                <tbody>
                  {perWorker.map((r) => (
                    <tr key={r.name}><td style={{ fontWeight: 600 }}>{r.name}</td><td className="num">{r.jobs}</td><td className="num">{money(r.total)}</td><td className="num">{money(r.pending)}</td></tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
      </section>

      <Modal
        open={Boolean(entryForm)}
        onClose={() => setEntryForm(null)}
        title={entryForm?.id ? "Edit Entry" : "Add Outside Housekeeping Entry"}
        footer={<>
          <button type="button" className="ui-btn-ghost" onClick={() => setEntryForm(null)}>Cancel</button>
          <button type="submit" form="outside-entry-form" disabled={busy}>Save</button>
        </>}
      >
        {entryForm && (
          <form id="outside-entry-form" onSubmit={saveEntry} className="ui-form-grid">
            {formErr && <div className="error-box span-2">{formErr}</div>}
            <div className="ui-field"><label>Date *</label><CalendarPicker value={entryForm.work_date} onChange={(v) => setEntryForm({ ...entryForm, work_date: v })} /></div>
            <div className="ui-field"><label>House *</label><CustomDropdown allowCustom={false} placeholder="Select house" value={entryForm.house_id} options={houseOptions} onChange={(v) => setEntryForm({ ...entryForm, house_id: v || "" })} /></div>
            <div className="ui-field"><label>Worker *</label><CustomDropdown allowCustom={false} placeholder={workers.length ? "Select worker" : "Add a worker first"} value={entryForm.worker_id} options={workerOptions} onChange={(v) => setEntryForm({ ...entryForm, worker_id: v || "" })} /></div>
            <div className="ui-field"><label>Amount (₹) *</label><input type="number" min="0" step="0.01" value={entryForm.amount} onChange={(e) => setEntryForm({ ...entryForm, amount: e.target.value })} /></div>
            <div className="ui-field"><label>Payment mode</label><CustomDropdown allowCustom={false} value={entryForm.payment_mode} options={MODES} onChange={(v) => setEntryForm({ ...entryForm, payment_mode: v || "" })} /></div>
            <div className="ui-field" style={{ justifyContent: "flex-end" }}>
              <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <input type="checkbox" checked={entryForm.is_paid} onChange={(e) => setEntryForm({ ...entryForm, is_paid: e.target.checked })} /> Already paid
              </label>
            </div>
            <div className="ui-field span-2"><label>Notes</label><input value={entryForm.notes} onChange={(e) => setEntryForm({ ...entryForm, notes: e.target.value })} placeholder="Optional" /></div>
          </form>
        )}
      </Modal>

      <Modal open={showWorkers} onClose={() => { setShowWorkers(false); setWorkerForm(null); }} title="Outside Workers" footer={<button type="button" className="ui-btn-ghost" onClick={() => { setShowWorkers(false); setWorkerForm(null); }}>Close</button>}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <form onSubmit={saveWorker} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
            <div className="ui-field" style={{ flex: 1, minWidth: 140 }}><label>Name *</label><input value={(workerForm || emptyWorker()).full_name} onChange={(e) => setWorkerForm({ ...(workerForm || emptyWorker()), full_name: e.target.value })} /></div>
            <div className="ui-field" style={{ width: 140 }}><label>Phone</label><input value={(workerForm || emptyWorker()).phone || ""} onChange={(e) => setWorkerForm({ ...(workerForm || emptyWorker()), phone: e.target.value })} /></div>
            {workerForm?.id && (
              <label style={{ display: "flex", gap: 6, alignItems: "center", height: 37 }}>
                <input type="checkbox" checked={workerForm.is_active} onChange={(e) => setWorkerForm({ ...workerForm, is_active: e.target.checked })} /> Active
              </label>
            )}
            <button type="submit" style={{ height: 37 }}>{workerForm?.id ? "Update" : <><Plus size={14} /> Add</>}</button>
            {workerForm?.id && <button type="button" className="ui-btn-ghost" style={{ height: 37 }} onClick={() => setWorkerForm(null)}>Cancel</button>}
          </form>
          {formErr && <div className="error-box">{formErr}</div>}
          {workers.length === 0 ? <p className="muted" style={{ margin: 0 }}>No outside workers yet.</p> : (
            <table className="ui-table">
              <thead><tr><th>Name</th><th>Phone</th><th>Status</th><th className="actions"></th></tr></thead>
              <tbody>
                {workers.map((w) => (
                  <tr key={w.id}>
                    <td style={{ fontWeight: 600 }}>{w.full_name}</td><td>{w.phone || "—"}</td>
                    <td>{w.is_active ? "Active" : "Inactive"}</td>
                    <td className="actions"><button type="button" className="ui-btn-sm ui-btn-ghost" onClick={() => { setFormErr(""); setWorkerForm({ ...w }); }}><Pencil size={12} /> Edit</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Modal>

      <ConfirmDialog open={Boolean(confirmDel)} title="Delete Entry" message={confirmDel ? `Delete ${confirmDel.worker_name}'s entry for ${confirmDel.house_name} on ${fmtDate(confirmDel.work_date)}?` : ""} confirmLabel="Delete" danger busy={busy} onConfirm={deleteEntry} onCancel={() => setConfirmDel(null)} />
    </>
  );
}
