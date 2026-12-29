import { useEffect, useRef, useState } from "react";
import { Pencil, Plus, Printer, Trash2 } from "lucide-react";
import client from "../api/client";
import Modal from "./Modal";
import ConfirmDialog from "./ConfirmDialog";
import CustomDropdown from "./CustomDropdown";
import { toastError, toastSuccess } from "./ErrorToast";
import { money, localDateISO } from "../utils/format";

const MODES = ["Cash", "UPI", "Bank"].map((m) => ({ value: m, label: m }));
const TYPES = [{ value: "payment", label: "Payment" }, { value: "advance", label: "Advance" }];
const ALL = { value: "all", label: "All" };

// Older entries were typed by hand ("cash", "Bank transfer"), so match them to the fixed choices.
function normalMode(mode) {
  const text = (mode || "").trim();
  return MODES.find((m) => text.toLowerCase().startsWith(m.value.toLowerCase()))?.value || text;
}

function dateTimeInput(value) {
  if (!value) return "";
  const d = new Date(value);
  const pad = (n) => String(n).padStart(2, "0");
  return `${localDateISO(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const blankForm = (type, month) => ({
  id: null, type, amount: "", mode: "Cash", month,
  advance_deducted: "", paid_at: "", date: localDateISO(), reference: "", note: "",
});

// One employee's salary payments and advances, in a popup. `row` is their payroll line for `month`.
// `startAdding` opens the Add form straight away; `employees` fills the switcher in the header.
export default function PayrollLedger({ row, employees, month, startAdding, onSelect, onClose, onChange, onPrint }) {
  const [entries, setEntries] = useState([]);
  const [pending, setPending] = useState(0);
  const [typeFilter, setTypeFilter] = useState("all");
  const [modeFilter, setModeFilter] = useState("all");
  const [monthFilter, setMonthFilter] = useState(month);
  const [form, setForm] = useState(() => (startAdding ? blankForm("payment", month) : null));
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const employeeId = row.employee_id;
  const shownId = useRef(employeeId);
  shownId.current = employeeId;

  async function load() {
    try {
      const [payments, advances, totals] = await Promise.all([
        client.get("/api/staff/salary-payments", { params: { employee_id: employeeId } }),
        client.get("/api/staff/advances", { params: { employee_id: employeeId } }),
        client.get(`/api/staff/advances/totals/${employeeId}`),
      ]);
      // A slow reply for the previously chosen employee must not replace the current list.
      if (shownId.current !== employeeId) return;
      setEntries([
        // A payment counts towards its salary month, an advance towards the month it was given.
        ...payments.data.map((p) => ({ type: "payment", id: p.id, date: p.paid_at, month: p.month, data: p })),
        ...advances.data.map((a) => ({ type: "advance", id: a.id, date: a.given_at, month: localDateISO(new Date(a.given_at)).slice(0, 7), data: a })),
      ].sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0)));
      setPending(totals.data.pending);
    } catch (err) {
      toastError(err, "Could not load payments and advances");
    }
  }

  useEffect(() => {
    setEntries([]);
    setPending(0);
    load();
  }, [employeeId]);

  const visible = entries.filter((e) =>
    (typeFilter === "all" || e.type === typeFilter) &&
    (modeFilter === "all" || normalMode(e.data.mode) === modeFilter) &&
    (!monthFilter || e.month === monthFilter));
  const totalOf = (type) => visible.filter((e) => e.type === type).reduce((sum, e) => sum + Number(e.data.amount || 0), 0);

  function openAdd() {
    setFormError("");
    setForm(blankForm(typeFilter === "advance" ? "advance" : "payment", monthFilter || month));
  }

  function openEdit(entry) {
    const d = entry.data;
    const date = entry.type === "advance" ? localDateISO(new Date(d.given_at)) : "";
    setFormError("");
    setForm({
      id: entry.id, type: entry.type, amount: String(d.amount), mode: normalMode(d.mode),
      month: d.month || month, advance_deducted: d.advance_deducted ? String(d.advance_deducted) : "",
      paid_at: entry.type === "payment" ? dateTimeInput(d.paid_at) : "", date, origDate: date,
      reference: d.reference || "", note: (entry.type === "advance" ? d.note : d.notes) || "",
    });
  }

  async function save(ev) {
    ev.preventDefault();
    const amount = Number(form.amount) || 0;
    const deducted = Number(form.advance_deducted) || 0;
    if (form.type === "advance" && amount <= 0) return setFormError("Enter an advance amount greater than zero");
    if (amount < 0 || deducted < 0) return setFormError("Amounts cannot be negative");
    if (!amount && !deducted) return setFormError("Enter a payment amount greater than zero");

    let url = "/api/staff/advances";
    let body = { amount, mode: form.mode || null, note: form.note.trim() || null };
    if (form.type === "payment") {
      url = "/api/staff/salary-payments";
      body = {
        month: form.month, amount, advance_deducted: deducted, mode: form.mode || null,
        reference: form.reference.trim() || null, notes: form.note.trim() || null, paid_at: form.paid_at || null,
      };
    } else if (!form.id || form.date !== form.origDate) {
      // Keep the original time when only other fields are edited.
      body.given_at = form.date ? `${form.date}T12:00:00` : null;
    }

    setSaving(true);
    setFormError("");
    try {
      if (form.id) await client.put(`${url}/${form.id}`, body);
      else await client.post(url, { ...body, employee_id: employeeId });
      toastSuccess(`${form.type === "payment" ? "Payment" : "Advance"} ${form.id ? "updated" : "added"}`);
      // Show the new entry even if the filters were set to something else.
      if (typeFilter !== "all") setTypeFilter(form.type);
      if (modeFilter !== "all") setModeFilter(form.mode);
      if (monthFilter) setMonthFilter(form.type === "payment" ? form.month : (form.date || localDateISO()).slice(0, 7));
      setForm(null);
      await load();
      onChange();
    } catch (err) {
      setFormError(err?.response?.data?.detail || "Could not save the entry");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    const { type, id } = deleteTarget;
    try {
      await client.delete(`/api/staff/${type === "payment" ? "salary-payments" : "advances"}/${id}`);
      toastSuccess(type === "payment" ? "Payment deleted" : "Advance deleted");
      await load();
      onChange();
    } catch (err) {
      toastError(err, "Could not delete the entry");
    }
    setDeleteTarget(null);
  }

  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  return (
    <>
      {/* While the form or the delete question is on top, Escape must not also close this popup. */}
      <Modal open onClose={() => { if (!form && !deleteTarget) onClose(); }} title="Payments & advances" size="ledger"
        headerExtra={
          <CustomDropdown
            value={String(employeeId)}
            allowCustom={false}
            options={employees.map((e) => ({ value: String(e.employee_id), label: e.full_name }))}
            onChange={(id) => onSelect(Number(id))}
          />
        }>
        <div className="ledger-toolbar">
          <div className="ui-field">
            <label>Type</label>
            <CustomDropdown value={typeFilter} allowCustom={false} options={[ALL, ...TYPES]} onChange={setTypeFilter} />
          </div>
          <div className="ui-field">
            <label>Month</label>
            <input type="month" value={monthFilter} title="Clear to see every month" onChange={(e) => setMonthFilter(e.target.value)} />
          </div>
          <div className="ui-field">
            <label>Mode</label>
            <CustomDropdown value={modeFilter} allowCustom={false} options={[ALL, ...MODES]} onChange={setModeFilter} />
          </div>
          <button type="button" onClick={openAdd}><Plus size={14} /> Add</button>
        </div>

        <div className="staff-summary">
          <strong>Advance pending: {money(pending)}</strong>
          <span className="muted">Shown: paid {money(totalOf("payment"))} · advance {money(totalOf("advance"))}</span>
          <button type="button" className="secondary-btn" onClick={onPrint}><Printer size={13} /> Print payslip ({month})</button>
        </div>

        <div className="ledger-list">
          <table className="staff-table">
            <thead>
              <tr><th>Date</th><th>Type</th><th>Mode</th><th className="num">Amount</th><th className="num">Advance deducted</th><th>Note</th><th></th></tr>
            </thead>
            <tbody>
              {visible.map((e) => (
                <tr key={`${e.type}-${e.id}`}>
                  <td style={{ whiteSpace: "nowrap" }}>{e.date ? new Date(e.date).toLocaleDateString("en-IN") : "—"}</td>
                  <td>{e.type === "payment" ? `Payment (${e.month})` : "Advance"}</td>
                  <td>{normalMode(e.data.mode) || "—"}</td>
                  <td className="num">{money(e.data.amount)}</td>
                  <td className="num">{e.type === "payment" ? money(e.data.advance_deducted) : "—"}</td>
                  <td>{[e.data.reference, e.data.notes, e.data.note].filter(Boolean).join(" · ") || "—"}</td>
                  <td className="staff-actions">
                    <button type="button" className="secondary-btn row-btn" aria-label={`Edit ${e.type}`} onClick={() => openEdit(e)}>
                      <Pencil size={12} />
                    </button>
                    <button type="button" className="secondary-btn row-btn" aria-label={`Delete ${e.type}`} style={{ color: "var(--danger-solid)" }} onClick={() => setDeleteTarget(e)}>
                      <Trash2 size={12} />
                    </button>
                  </td>
                </tr>
              ))}
              {visible.length === 0 && <tr><td colSpan={7} className="muted">Nothing recorded for this filter.</td></tr>}
            </tbody>
          </table>
        </div>
      </Modal>

      <Modal
        open={Boolean(form)}
        onClose={() => setForm(null)}
        title={form ? `${form.id ? "Edit" : "Add"} ${form.id ? form.type : "entry"} · ${row.full_name}` : ""}
        footer={
          <>
            <button type="button" className="ui-btn-ghost" onClick={() => setForm(null)}>Cancel</button>
            <button type="submit" form="ledger-form" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
          </>
        }
      >
        {form && (
          <form id="ledger-form" onSubmit={save} className="ui-form-grid">
            {formError && <div className="error-box full">{String(formError)}</div>}
            <div className="ui-field">
              <label>Type</label>
              {form.id
                ? <input value={form.type === "payment" ? "Payment" : "Advance"} disabled />
                : <CustomDropdown value={form.type} allowCustom={false} options={TYPES} onChange={(type) => { setFormError(""); setForm({ ...form, type }); }} />}
            </div>
            <div className="ui-field">
              <label>Payment Mode</label>
              <CustomDropdown value={form.mode} allowCustom={false} placeholder="Choose mode" options={MODES} onChange={(mode) => setForm({ ...form, mode })} />
            </div>
            <div className="ui-field">
              <label>{form.type === "payment" ? "Amount Paid" : "Advance Amount"}</label>
              <input type="number" min="0" step="0.01" value={form.amount} onChange={set("amount")} autoFocus />
            </div>
            {form.type === "payment" ? (
              <>
                <div className="ui-field">
                  <label>Advance Deducted (pending {money(pending)})</label>
                  <input type="number" min="0" step="0.01" value={form.advance_deducted} onChange={set("advance_deducted")} />
                </div>
                <div className="ui-field">
                  <label>Salary Month</label>
                  <input type="month" value={form.month} onChange={set("month")} required />
                </div>
                <div className="ui-field">
                  <label>Paid Date &amp; Time (blank = now)</label>
                  <input type="datetime-local" value={form.paid_at} onChange={set("paid_at")} />
                </div>
                <div className="ui-field span-2">
                  <label>Reference</label>
                  <input value={form.reference} onChange={set("reference")} />
                </div>
              </>
            ) : (
              <div className="ui-field">
                <label>Date Given</label>
                <input type="date" value={form.date} onChange={set("date")} />
              </div>
            )}
            <div className="ui-field span-2">
              <label>Note</label>
              <input value={form.note} onChange={set("note")} />
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={deleteTarget?.type === "advance" ? "Delete Advance" : "Delete Salary Payment"}
        message={`Delete the ${deleteTarget?.type} of ${money(deleteTarget?.data.amount)}?`}
        confirmLabel="Delete"
        danger
        onConfirm={remove}
        onCancel={() => setDeleteTarget(null)}
      />
    </>
  );
}
