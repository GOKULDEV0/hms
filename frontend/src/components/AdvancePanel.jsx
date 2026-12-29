import { useEffect, useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import client from "../api/client";
import ConfirmDialog from "./ConfirmDialog";
import { toastError, toastSuccess } from "./ErrorToast";
import { money, localDateISO } from "../utils/format";

const EMPTY = () => ({ id: null, amount: "", date: localDateISO(), mode: "", note: "" });

// Advances given to one employee. `version` bumps when a salary payment changes the pending amount.
export default function AdvancePanel({ employeeId, version, onChange }) {
  const [advances, setAdvances] = useState([]);
  const [totals, setTotals] = useState({ given: 0, deducted: 0, pending: 0 });
  const [form, setForm] = useState(EMPTY);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [saving, setSaving] = useState(false);

  async function load() {
    try {
      const [list, sum] = await Promise.all([
        client.get("/api/staff/advances", { params: { employee_id: employeeId } }),
        client.get(`/api/staff/advances/totals/${employeeId}`),
      ]);
      setAdvances(list.data);
      setTotals(sum.data);
    } catch (err) {
      toastError(err, "Could not load advances");
    }
  }

  useEffect(() => { load(); }, [employeeId, version]);

  async function save() {
    const amount = Number(form.amount);
    if (!amount || amount <= 0) return toastError("Enter an advance amount greater than zero");
    const body = {
      amount,
      mode: form.mode.trim() || null,
      note: form.note.trim() || null,
    };
    // Keep the original time when only other fields are edited.
    if (!form.id || form.date !== form.origDate) body.given_at = form.date ? `${form.date}T12:00:00` : null;
    setSaving(true);
    try {
      if (form.id) await client.put(`/api/staff/advances/${form.id}`, body);
      else await client.post("/api/staff/advances", { ...body, employee_id: employeeId });
      toastSuccess(form.id ? "Advance updated" : "Advance recorded");
      setForm(EMPTY());
      await load();
      onChange();
    } catch (err) {
      toastError(err, "Could not save advance");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    try {
      await client.delete(`/api/staff/advances/${deleteTarget.id}`);
      toastSuccess("Advance deleted");
      await load();
      onChange();
    } catch (err) {
      toastError(err, "Could not delete advance");
    }
    setDeleteTarget(null);
  }

  return (
    <div style={{ marginBottom: 16 }}>
      <div className="staff-summary">
        <strong>Advance pending: {money(totals.pending)}</strong>
        <span className="muted">Given {money(totals.given)} · Deducted {money(totals.deducted)}</span>
      </div>
      <div className="bill-pay-row">
        <input type="number" min="0" step="0.01" placeholder="Advance amount" value={form.amount}
          onChange={(e) => setForm({ ...form, amount: e.target.value })} />
        <input type="date" title="Date given" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
        <input placeholder="Mode (Cash/UPI/Bank)" value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })} />
        <input placeholder="Note" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
        <button type="button" disabled={saving} onClick={save}>{form.id ? "Save advance" : "Give advance"}</button>
        {form.id && <button type="button" className="secondary-btn" onClick={() => setForm(EMPTY())}>Cancel</button>}
      </div>
      <table className="staff-table staff-history">
        <thead><tr><th>Date given</th><th className="num">Advance</th><th>Mode / Note</th><th></th></tr></thead>
        <tbody>
          {advances.map((a) => (
            <tr key={a.id}>
              <td className="muted">{new Date(a.given_at).toLocaleDateString("en-IN")}</td>
              <td className="num">{money(a.amount)}</td>
              <td>{[a.mode, a.note].filter(Boolean).join(" · ") || "—"}</td>
              <td className="staff-actions">
                <button type="button" className="secondary-btn row-btn" aria-label="Edit advance"
                  onClick={() => {
                    const date = localDateISO(new Date(a.given_at));
                    setForm({ id: a.id, amount: String(a.amount), date, origDate: date, mode: a.mode || "", note: a.note || "" });
                  }}>
                  <Pencil size={12} />
                </button>
                <button type="button" className="secondary-btn row-btn" aria-label="Delete advance" style={{ color: "var(--danger-solid)" }} onClick={() => setDeleteTarget(a)}>
                  <Trash2 size={12} />
                </button>
              </td>
            </tr>
          ))}
          {advances.length === 0 && <tr><td colSpan={4} className="muted">No advances recorded.</td></tr>}
        </tbody>
      </table>
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Advance"
        message={`Delete the advance of ${money(deleteTarget?.amount)}?`}
        confirmLabel="Delete"
        danger
        onConfirm={remove}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
