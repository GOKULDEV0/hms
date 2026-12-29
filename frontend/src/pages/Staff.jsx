import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Eye, Pencil, Plus, Trash2, X } from "lucide-react";
import client from "../api/client";
import StatusBadge from "../components/StatusBadge";
import CustomDropdown from "../components/CustomDropdown";
import CalendarPicker from "../components/CalendarPicker";
import PageTitle from "../components/PageTitle";
import PayrollLedger from "../components/PayrollLedger";
import Modal from "../components/Modal";
import ConfirmDialog from "../components/ConfirmDialog";
import { toastError, toastSuccess } from "../components/ErrorToast";
import { money, escapeHtml } from "../utils/format";
import { errorMessage } from "../utils/errors";

const ATT_OPTIONS = [
  { value: "present", label: "Present", short: "P" },
  { value: "absent", label: "Absent", short: "A" },
  { value: "half_day", label: "Half", short: "H" },
  { value: "off", label: "Off", short: "O" },
];

const WORK_TYPE_OPTIONS = [
  { value: "all", label: "All work types" },
  { value: "housekeeping", label: "Housekeeping" },
  { value: "maintenance", label: "Maintenance" },
  { value: "restaurant", label: "Restaurant" },
];

const PERIOD_OPTIONS = [
  { value: "all", label: "All time" },
  { value: "today", label: "Today" },
  { value: "month", label: "This month" },
  { value: "date", label: "Specific date" },
  { value: "range", label: "Date range" },
];

const EMPTY_EMP_FORM = {
  full_name: "", role: "", phone: "", salary: "", joining_date: "", user_id: "",
  is_active: true, is_housekeeping_duty: false,
};

function isoOf(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function todayStr() { return isoOf(new Date()); }
function currentMonthStr() { return todayStr().slice(0, 7); }
function initials(name) {
  return (name || "?").split(" ").filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("");
}

const TABS = [
  { key: "employees", label: "Employees" },
  { key: "attendance", label: "Attendance" },
  { key: "payroll", label: "Payroll" },
  { key: "worklog", label: "Work Log" },
];

export default function Staff() {
  const [tab, setTab] = useState("employees");
  const [employees, setEmployees] = useState([]);
  const [users, setUsers] = useState([]);
  const [settings, setSettings] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    loadEmployees();
    client.get("/api/settings").then((r) => setSettings(r.data)).catch(() => {});
    client.get("/api/auth/users").then((r) => setUsers(r.data)).catch(() => {});
  }, []);

  async function loadEmployees() {
    try {
      const res = await client.get("/api/employees");
      setEmployees(res.data);
    } catch (err) {
      setError(errorMessage(err, "Could not load employees"));
    }
  }

  return (
    <div>
      <PageTitle title="Staff Management" />

      <div className="tab-bar" role="tablist">
        {TABS.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key}
            className={`tab-btn${tab === t.key ? " active" : ""}`}
            onClick={() => setTab(t.key)}>{t.label}</button>
        ))}
      </div>

      {error && <div className="error-box">{error}</div>}

      {tab === "employees" && <EmployeesTab employees={employees} users={users} reload={loadEmployees} />}
      {tab === "attendance" && <AttendanceTab employees={employees.filter((e) => e.is_active !== false)} />}
      {tab === "payroll" && <PayrollTab employees={employees} settings={settings} />}
      {tab === "worklog" && <WorkLogTab employees={employees} />}
    </div>
  );
}

// ---------- Employees ----------

function EmployeesTab({ employees, users, reload }) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_EMP_FORM);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [error, setError] = useState("");

  const roles = [...new Set(employees.map((e) => e.role).filter(Boolean))].sort();
  const roleOptions = [{ value: "all", label: "All roles" }, ...roles.map((r) => ({ value: r, label: r }))];

  function openAdd() {
    setEditingId(null);
    setForm(EMPTY_EMP_FORM);
    setError("");
    setModalOpen(true);
  }

  function openEdit(e) {
    setEditingId(e.id);
    setForm({
      full_name: e.full_name || "",
      role: e.role || "",
      phone: e.phone || "",
      salary: e.salary ?? "",
      joining_date: e.joining_date || "",
      user_id: e.user_id ? String(e.user_id) : "",
      is_active: e.is_active !== false,
      is_housekeeping_duty: Boolean(e.is_housekeeping_duty),
    });
    setError("");
    setModalOpen(true);
  }

  async function save(ev) {
    ev.preventDefault();
    if (!form.full_name.trim() || !form.role.trim()) {
      setError("Enter the employee's name and role");
      return;
    }
    setError("");
    const payload = {
      full_name: form.full_name.trim(),
      role: form.role.trim(),
      phone: form.phone.trim() || null,
      salary: form.salary === "" ? null : Number(form.salary),
      joining_date: form.joining_date || null,
      user_id: form.user_id ? Number(form.user_id) : null,
      is_active: Boolean(form.is_active),
      is_housekeeping_duty: Boolean(form.is_housekeeping_duty),
    };
    try {
      if (editingId) {
        await client.put(`/api/employees/${editingId}`, payload);
        toastSuccess("Employee updated");
      } else {
        await client.post("/api/employees", payload);
        toastSuccess("Employee added");
      }
      setModalOpen(false);
      await reload();
    } catch (err) {
      setError(errorMessage(err, "Could not save employee"));
    }
  }

  async function confirmDeleteEmployee() {
    if (!deleteTarget) return;
    try {
      const res = await client.delete(`/api/employees/${deleteTarget.id}`);
      toastSuccess(res.data?.archived ? res.data.detail : "Employee deleted");
      setDeleteTarget(null);
      await reload();
    } catch (err) {
      toastError(err, "Could not delete employee");
      setDeleteTarget(null);
    }
  }

  const query = search.trim().toLowerCase();
  const filtered = employees.filter((e) => {
    if (roleFilter !== "all" && e.role !== roleFilter) return false;
    if (!query) return true;
    return [e.full_name, e.role, e.phone].some((v) => (v || "").toLowerCase().includes(query));
  });

  return (
    <div>
      <div className="stat-grid staff-stats">
        <div className="stat-tile"><div className="stat-value">{employees.filter((e) => e.is_active !== false).length}</div><div className="stat-label">Active employees</div></div>
        <div className="stat-tile"><div className="stat-value">{roles.length}</div><div className="stat-label">Roles</div></div>
      </div>

      <div className="staff-toolbar">
        <input className="staff-search" placeholder="Search name, role or phone..." value={search} onChange={(e) => setSearch(e.target.value)} />
        <CustomDropdown value={roleFilter} allowCustom={false} options={roleOptions} onChange={setRoleFilter} />
        <button type="button" onClick={openAdd}>+ Add employee</button>
      </div>

      <section className="card">
        <div className="scroll-card-body">
          <table className="staff-table">
            <thead>
              <tr><th>Name</th><th>Role</th><th>Phone</th><th>Joined</th><th>Status</th><th></th></tr>
            </thead>
            <tbody>
              {filtered.map((e) => (
                <tr key={e.id} style={e.is_active === false ? { opacity: 0.55 } : undefined}>
                  <td>
                    <div className="staff-name">
                      <span className="staff-avatar">{initials(e.full_name)}</span>
                      {e.full_name}
                    </div>
                  </td>
                  <td>
                    <span className="role-chip">{e.role}</span>
                    {e.is_housekeeping_duty && (
                      <span className="status-badge status-checked_in" style={{ marginLeft: 6, fontSize: 10 }}>HK Duty</span>
                    )}
                  </td>
                  <td>{e.phone || "-"}</td>
                  <td>{e.joining_date || "-"}</td>
                  <td><StatusBadge status={e.is_active === false ? "inactive" : "active"} /></td>
                  <td className="staff-actions">
                    <button type="button" className="secondary-btn row-btn" onClick={() => openEdit(e)}>
                      <Pencil size={12} /> Edit
                    </button>
                    <button type="button" className="secondary-btn row-btn" style={{ color: "var(--danger-solid)" }} onClick={() => setDeleteTarget(e)} title="Delete / deactivate">
                      <Trash2 size={12} />
                    </button>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr><td colSpan={6} className="muted">
                  {employees.length === 0 ? "No employees added yet." : "No employees match your search."}
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingId ? "Edit Employee" : "Add Employee"}
        footer={
          <>
            <button type="button" className="ui-btn-ghost" onClick={() => setModalOpen(false)}>Cancel</button>
            <button type="submit" form="emp-modal-form">{editingId ? "Save Changes" : "Add Employee"}</button>
          </>
        }
      >
        <form id="emp-modal-form" onSubmit={save} className="ui-form-grid">
          {error && <div className="error-box full">{error}</div>}
          <div className="ui-field">
            <label>Full Name *</label>
            <input value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
          </div>
          <div className="ui-field">
            <label>Role *</label>
            <input placeholder="e.g. receptionist" list="staff-role-options" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} />
            <datalist id="staff-role-options">{roles.map((r) => <option key={r} value={r} />)}</datalist>
          </div>
          <div className="ui-field">
            <label>Phone</label>
            <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </div>
          <div className="ui-field">
            <label>Monthly Salary (₹)</label>
            <input type="number" min="0" step="0.01" value={form.salary} onChange={(e) => setForm({ ...form, salary: e.target.value })} />
          </div>
          <div className="ui-field">
            <label>Joining Date</label>
            <CalendarPicker placeholder="Pick a date" value={form.joining_date} onChange={(v) => setForm({ ...form, joining_date: v })} />
          </div>
          {users.length > 0 && (
            <div className="ui-field">
              <label>Linked Login Account (optional)</label>
              <CustomDropdown
                allowCustom={false}
                placeholder="No linked login"
                value={form.user_id || ""}
                options={[
                  { value: "", label: "No linked login" },
                  ...users.map((u) => ({ value: String(u.id), label: `${u.full_name} (@${u.username} · ${u.role})` })),
                ]}
                onChange={(v) => setForm({ ...form, user_id: v || "" })}
              />
            </div>
          )}
          <div className="ui-field span-2">
            <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={Boolean(form.is_housekeeping_duty)}
                onChange={(e) => setForm({ ...form, is_housekeeping_duty: e.target.checked })}
                style={{ width: "auto" }}
              />
              Housekeeping Duty — include in daily automatic equal work split
            </label>
          </div>
          {editingId && (
            <div className="ui-field span-2">
              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                <input type="checkbox" checked={form.is_active !== false} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} style={{ width: "auto" }} />
                Active employee
              </label>
            </div>
          )}
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete / Deactivate Employee"
        message={`Delete "${deleteTarget?.full_name}"? Employees with attendance or payroll history will be deactivated instead.`}
        confirmLabel="Delete"
        danger
        onConfirm={confirmDeleteEmployee}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

// ---------- Attendance ----------

function AttendanceTab({ employees }) {
  const today = todayStr();
  const [viewMonth, setViewMonth] = useState(() => currentMonthStr()); // "YYYY-MM"
  const [selectedDate, setSelectedDate] = useState(today);
  // monthData: { "YYYY-MM-DD": { [employee_id]: { id, status } } }
  const [monthData, setMonthData] = useState({});
  // pending: unsaved edits across ANY dates { "YYYY-MM-DD": { [employee_id]: status } }
  const [pending, setPending] = useState({});
  const [search, setSearch] = useState("");
  const [loadingMonth, setLoadingMonth] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function loadMonth(m) {
    setError("");
    setLoadingMonth(true);
    try {
      const res = await client.get("/api/staff/attendance", { params: { month: m } });
      const grouped = {};
      res.data.forEach((a) => {
        if (!grouped[a.date]) grouped[a.date] = {};
        grouped[a.date][a.employee_id] = { id: a.id, status: a.status };
      });
      setMonthData((prev) => ({ ...prev, ...grouped }));
      return grouped;
    } catch (err) {
      setError(errorMessage(err, "Could not load attendance"));
      return null;
    } finally {
      setLoadingMonth(false);
    }
  }

  useEffect(() => {
    loadMonth(viewMonth);
  }, [viewMonth]);

  // Combined effective statuses for any date (saved overlaid with unsaved pending edits)
  function effectiveDayMap(iso) {
    const out = {};
    const saved = monthData[iso] || {};
    for (const [eid, rec] of Object.entries(saved)) {
      out[Number(eid)] = rec.status;
    }
    const edits = pending[iso] || {};
    for (const [eid, st] of Object.entries(edits)) {
      out[Number(eid)] = st;
    }
    return out;
  }

  function selectDay(iso) {
    setSelectedDate(iso);
    setError("");
  }

  function shiftMonth(delta) {
    const [y, m] = viewMonth.split("-").map(Number);
    const next = new Date(y, m - 1 + delta, 1);
    const nextMonth = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}`;
    setViewMonth(nextMonth);
    setSelectedDate(`${nextMonth}-01`);
  }

  function goToday() {
    const curMonth = today.slice(0, 7);
    if (viewMonth !== curMonth) {
      setViewMonth(curMonth);
    }
    selectDay(today);
  }

  function setStatus(employeeId, status) {
    setPending((prev) => ({
      ...prev,
      [selectedDate]: { ...(prev[selectedDate] || {}), [employeeId]: status },
    }));
  }

  async function clearEmployeeAttendance(employeeId) {
    const savedRec = monthData[selectedDate]?.[employeeId];
    if (savedRec?.id) {
      try {
        await client.delete(`/api/staff/attendance/${savedRec.id}`);
        toastSuccess("Attendance cleared");
        setMonthData((prev) => {
          const dayMap = { ...(prev[selectedDate] || {}) };
          delete dayMap[employeeId];
          return { ...prev, [selectedDate]: dayMap };
        });
      } catch (err) {
        toastError(err, "Could not clear attendance");
        return;
      }
    }
    setPending((prev) => {
      if (!prev[selectedDate]) return prev;
      const dayEdits = { ...prev[selectedDate] };
      delete dayEdits[employeeId];
      const next = { ...prev };
      if (Object.keys(dayEdits).length === 0) delete next[selectedDate];
      else next[selectedDate] = dayEdits;
      return next;
    });
  }

  function markAll(status) {
    const edits = Object.fromEntries(employees.map((e) => [e.id, status]));
    setPending((prev) => ({
      ...prev,
      [selectedDate]: { ...(prev[selectedDate] || {}), ...edits },
    }));
  }

  function discardAll() {
    setPending({});
    setError("");
  }

  async function saveAttendance() {
    setError("");
    const dirtyDates = Object.keys(pending).filter((d) => Object.keys(pending[d] || {}).length > 0);
    if (dirtyDates.length === 0) {
      setError("No unsaved changes to save");
      return;
    }
    setSaving(true);
    try {
      const results = await Promise.all(
        dirtyDates.map(async (iso) => {
          const entries = Object.entries(pending[iso]).map(([employee_id, status]) => ({
            employee_id: Number(employee_id),
            status,
            hours_worked: null,
          }));
          const res = await client.post("/api/staff/attendance", { date: iso, entries });
          return { iso, saved: res.data };
        })
      );
      setMonthData((prev) => {
        const next = { ...prev };
        for (const { iso, saved } of results) {
          const dayMap = { ...(next[iso] || {}) };
          saved.forEach((a) => { dayMap[a.employee_id] = { id: a.id, status: a.status }; });
          next[iso] = dayMap;
        }
        return next;
      });
      setPending({});
      toastSuccess(
        dirtyDates.length === 1
          ? `Attendance saved for ${dirtyDates[0]}`
          : `Saved attendance for ${dirtyDates.length} days`
      );
    } catch (err) {
      setError(errorMessage(err, "Could not save attendance"));
    } finally {
      setSaving(false);
    }
  }

  const dirtyDatesList = Object.keys(pending).filter((d) => Object.keys(pending[d] || {}).length > 0);
  const dirtyDaysCount = dirtyDatesList.length;
  const draft = effectiveDayMap(selectedDate);
  const dayIsDirty = dirtyDatesList.includes(selectedDate);

  const [calYear, calMon] = viewMonth.split("-").map(Number);
  const monthLabel = useMemo(
    () => new Date(calYear, calMon - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" }),
    [calYear, calMon]
  );
  const firstDayOffset = new Date(calYear, calMon - 1, 1).getDay();
  const daysInMonth = new Date(calYear, calMon, 0).getDate();
  const calendarCells = [
    ...Array(firstDayOffset).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  const selectedDateLabel = useMemo(() => {
    const [y, m, d] = selectedDate.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("en-GB", {
      weekday: "short", day: "2-digit", month: "short", year: "numeric",
    });
  }, [selectedDate]);

  const query = search.trim().toLowerCase();
  const filtered = employees.filter((e) => !query || (e.full_name || "").toLowerCase().includes(query));
  const counts = ATT_OPTIONS.reduce((acc, o) => {
    acc[o.value] = Object.values(draft).filter((s) => s === o.value).length;
    return acc;
  }, {});
  const savedCount = Object.keys(monthData[selectedDate] || {}).length;

  return (
    <div className="att-page">
      {error && <div className="error-box">{error}</div>}

      <div className="att-cal-layout">
        {/* LEFT: Monthly Calendar */}
        <section className="att-cal-card" aria-label="Monthly attendance calendar">
          <div className="att-cal-head">
            <div className="att-cal-nav">
              <button type="button" className="icon-btn" aria-label="Previous month" onClick={() => shiftMonth(-1)}>
                <ChevronLeft size={16} />
              </button>
              <span className="att-cal-month">{monthLabel}</span>
              <button type="button" className="icon-btn" aria-label="Next month" onClick={() => shiftMonth(1)}>
                <ChevronRight size={16} />
              </button>
              <button type="button" className="ui-btn-sm ui-btn-ghost" onClick={goToday}>Today</button>
            </div>
            <div className="att-cal-legend">
              <span><span className="att-dot present" />P</span>
              <span><span className="att-dot absent" />A</span>
              <span><span className="att-dot half_day" />H</span>
              <span><span className="att-dot off" />O (Paid)</span>
            </div>
          </div>

          <div className="att-cal-weekdays">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((w) => (
              <span key={w}>{w}</span>
            ))}
          </div>

          <div className="att-cal-grid">
            {calendarCells.map((day, idx) => {
              if (!day) return <div key={`blank-${idx}`} className="att-cal-blank" />;
              const iso = `${viewMonth}-${String(day).padStart(2, "0")}`;
              const dayStatuses = Object.values(effectiveDayMap(iso));
              const cP = dayStatuses.filter((s) => s === "present").length;
              const cA = dayStatuses.filter((s) => s === "absent").length;
              const cH = dayStatuses.filter((s) => s === "half_day").length;
              const cO = dayStatuses.filter((s) => s === "off").length;
              const isToday = iso === today;
              const isSelected = iso === selectedDate;
              const isDirty = dirtyDatesList.includes(iso);
              return (
                <button
                  key={iso}
                  type="button"
                  title={isDirty ? "Unsaved changes on this date" : undefined}
                  className={`att-cal-cell${isToday ? " is-today" : ""}${isDirty ? " is-dirty" : ""}${isSelected ? " is-selected" : ""}`}
                  onClick={() => selectDay(iso)}
                >
                  <span style={{ display: "flex", width: "100%", justifyContent: "space-between", alignItems: "center" }}>
                    <span className="att-cal-daynum">{day}</span>
                    {isDirty && <span className="att-cal-dirty-dot" aria-label="Unsaved" />}
                  </span>
                  <div className="att-cal-badges">
                    {cP > 0 && <span className="att-mini-badge present">{cP}P</span>}
                    {cA > 0 && <span className="att-mini-badge absent">{cA}A</span>}
                    {cH > 0 && <span className="att-mini-badge half_day">{cH}H</span>}
                    {cO > 0 && <span className="att-mini-badge off">{cO}O</span>}
                  </div>
                </button>
              );
            })}
          </div>
          {loadingMonth && (
            <div className="muted" style={{ padding: "0 14px 12px", fontSize: 12 }}>Loading month…</div>
          )}
        </section>

        {/* RIGHT: Selected Day Staff Panel */}
        <section className="att-day-card" aria-label="Selected day attendance">
          <div className="att-day-head">
            <div className="att-day-title-row">
              <div>
                <h3 className="att-day-title">{selectedDateLabel}</h3>
                <div className="muted" style={{ fontSize: 12 }}>
                  {dirtyDaysCount > 0
                    ? `${dirtyDaysCount} day${dirtyDaysCount > 1 ? "s" : ""} with unsaved changes${dayIsDirty ? " (including this date)" : ""} — click Save to apply all.`
                    : savedCount > 0
                      ? `${savedCount} saved for this date`
                      : "Nothing saved yet for this date."}
                </div>
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="ui-btn-sm ui-btn-ghost"
                  disabled={employees.length === 0}
                  onClick={() => markAll("present")}
                >
                  All Present
                </button>
                {dirtyDaysCount > 0 && (
                  <button
                    type="button"
                    className="ui-btn-sm ui-btn-ghost"
                    disabled={saving}
                    onClick={discardAll}
                  >
                    Discard
                  </button>
                )}
                <button type="button" className="ui-btn-sm" disabled={saving || dirtyDaysCount === 0} onClick={saveAttendance}>
                  {saving ? "Saving…" : dirtyDaysCount > 1 ? `Save All (${dirtyDaysCount} days)` : "Save"}
                </button>
              </div>
            </div>

            <div className="staff-summary" style={{ margin: 0 }}>
              {ATT_OPTIONS.map((o) => (
                <span key={o.value} className={`att-chip att-${o.value}`}>
                  {o.label}: <strong>{counts[o.value]}</strong>
                </span>
              ))}
            </div>

            <input
              placeholder="Search employee…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="att-day-list">
            {filtered.map((e) => (
              <div key={e.id} className="att-emp-row">
                <div className="staff-name">
                  <span className="staff-avatar">{initials(e.full_name)}</span>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 13.5 }}>{e.full_name}</div>
                    <div className="muted" style={{ fontSize: 11.5 }}>{e.role}</div>
                  </div>
                </div>
                <div className="att-emp-actions">
                  <div className="att-pills">
                    {ATT_OPTIONS.map((o) => (
                      <button
                        key={o.value}
                        type="button"
                        title={o.value === "off" ? "Off (Paid Leave)" : o.label}
                        className={`att-pill att-${o.value}${draft[e.id] === o.value ? " active" : ""}`}
                        onClick={() => setStatus(e.id, o.value)}
                      >
                        {o.label}
                      </button>
                    ))}
                  </div>
                  {draft[e.id] && (
                    <button
                      type="button"
                      className="att-clear-btn"
                      title="Clear"
                      aria-label={`Clear attendance for ${e.full_name}`}
                      onClick={() => clearEmployeeAttendance(e.id)}
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
              </div>
            ))}
            {filtered.length === 0 && (
              <p className="muted" style={{ margin: 12 }}>
                {employees.length === 0 ? "No active employees." : "No employees match your search."}
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

// ---------- Payroll ----------

function PayrollTab({ employees, settings }) {
  const [month, setMonth] = useState(currentMonthStr());
  const [rows, setRows] = useState([]);
  const [search, setSearch] = useState("");
  const [ledger, setLedger] = useState(null); // { id, adding } while the popup is open
  const [error, setError] = useState("");

  async function loadPayroll(m) {
    setError("");
    try {
      const res = await client.get("/api/reports/payroll", { params: { month: m } });
      setRows(res.data.employees);
    } catch (err) {
      setError(errorMessage(err, "Could not load payroll"));
    }
  }

  useEffect(() => {
    loadPayroll(month);
  }, [month]);

  function printPayslip(row) {
    const emp = employees.find((e) => e.id === row.employee_id);
    const win = window.open("", "_blank", "width=520,height=680");
    if (!win) {
      setError("Allow pop-ups to print the payslip");
      return;
    }
    const hotel = escapeHtml(settings?.hotel_name || "Rockfort HMS");
    const addr = settings?.address ? `<p style="color:#666;margin:2px 0;font-size:12px;">${escapeHtml(settings.address)}</p>` : "";
    const safeName = escapeHtml(row.full_name);
    const safeRole = escapeHtml(row.role);
    const safeMonth = escapeHtml(month);
    const safePhone = escapeHtml(emp?.phone || "-");
    const safeSalary = row.salary != null ? escapeHtml(money(row.salary)) : "not set";
    win.document.write(`
      <html><head><title>Payslip - ${safeName} - ${safeMonth}</title></head>
      <body style="font-family: system-ui, sans-serif; padding: 28px;">
        <h2 style="margin:0;">${hotel}</h2>${addr}
        <h3 style="margin:12px 0 4px;">Payslip &mdash; ${safeMonth}</h3>
        <p><strong>${safeName}</strong> (${safeRole}) · Issued ${escapeHtml(new Date().toLocaleDateString("en-IN"))}</p>
        <hr/>
        <p>Monthly salary on file: ${safeSalary}</p>
        <p>Present: ${Number(row.days_present || 0)} &nbsp; Off (Paid): ${Number(row.days_off || 0)} &nbsp; Half-day: ${Number(row.days_half_day || 0)} &nbsp; Absent: ${Number(row.days_absent || 0)}</p>
        <p>Calculated payable: <strong>${escapeHtml(money(row.calculated_amount))}</strong></p>
        <p>Paid / adjusted this month: ${escapeHtml(money(row.paid_this_month))}</p>
        <p>Balance: <strong>${escapeHtml(money(row.balance))}</strong></p>
        <p style="color:#888;font-size:12px;">Phone: ${safePhone}</p>
        <div style="margin-top:48px;display:flex;justify-content:space-between;font-size:12px;color:#555;">
          <span>Employee Signature</span><span>Authorized Signatory</span>
        </div>
      </body></html>
    `);
    win.document.close();
    win.print();
  }

  const viewRow = rows.find((r) => r.employee_id === ledger?.id);
  const query = search.trim().toLowerCase();
  const filtered = rows.filter((r) => !query || (r.full_name || "").toLowerCase().includes(query));

  return (
    <div>
      <div className="staff-toolbar">
        <input className="staff-month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
        <input className="staff-search" placeholder="Search employee..." value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      {error && <div className="error-box">{error}</div>}

      <section className="card">
        <div className="scroll-card-body payroll-scroll">
          <table className="staff-table payroll-table">
            <thead>
              <tr>
                <th>Employee</th><th className="num">Salary</th><th className="num">Present</th><th className="num">Half</th>
                <th className="num">Off (Paid)</th><th className="num">Absent</th><th className="num">Calculated</th>
                <th className="num">Paid</th><th className="num">Balance</th><th className="num">Advance pending</th><th></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.employee_id}>
                    <td>
                      <div className="staff-name">
                        <span className="staff-avatar">{initials(r.full_name)}</span>
                        {r.full_name}
                      </div>
                    </td>
                    <td className="num">{r.salary != null ? money(r.salary) : "-"}</td>
                    <td className="num">{r.days_present}</td>
                    <td className="num">{r.days_half_day}</td>
                    <td className="num">{r.days_off || 0}</td>
                    <td className="num">{r.days_absent}</td>
                    <td className="num">{money(r.calculated_amount)}</td>
                    <td className="num">{money(r.paid_this_month)}</td>
                    <td className="num">{money(r.balance)}</td>
                    <td className="num">{money(r.advance_pending)}</td>
                    <td className="staff-actions">
                      <button type="button" className="secondary-btn row-btn" title="View payments and advances"
                        aria-label={`View payments and advances of ${r.full_name}`} onClick={() => setLedger({ id: r.employee_id, adding: false })}>
                        <Eye size={14} /> View
                      </button>
                      <button type="button" className="row-btn" title="Add a payment or advance"
                        aria-label={`Add payment or advance for ${r.full_name}`} onClick={() => setLedger({ id: r.employee_id, adding: true })}>
                        <Plus size={14} /> Add
                      </button>
                    </td>
                  </tr>
              ))}
              {filtered.length === 0 && (
                <tr><td colSpan={11} className="muted">
                  {rows.length === 0 ? "No employees added yet." : "No employees match your search."}
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {viewRow && (
        <PayrollLedger row={viewRow} employees={rows} month={month} startAdding={ledger.adding}
          onSelect={(id) => setLedger({ id, adding: false })} onClose={() => setLedger(null)}
          onChange={() => loadPayroll(month)} onPrint={() => printPayslip(viewRow)} />
      )}
    </div>
  );
}

// ---------- Work Log ----------

function WorkLogTab({ employees }) {
  const [employeeId, setEmployeeId] = useState("all");
  const [workType, setWorkType] = useState("all");
  const [period, setPeriod] = useState("all");
  const [specificDate, setSpecificDate] = useState(todayStr());
  const [fromDate, setFromDate] = useState(todayStr());
  const [toDate, setToDate] = useState(todayStr());
  const [search, setSearch] = useState("");
  const [entries, setEntries] = useState([]);
  const [error, setError] = useState("");

  function computeRange() {
    const today = new Date();
    if (period === "today") {
      const d = todayStr();
      return { from_date: d, to_date: d };
    }
    if (period === "month") {
      const y = today.getFullYear();
      const m = today.getMonth();
      return { from_date: isoOf(new Date(y, m, 1)), to_date: isoOf(new Date(y, m + 1, 0)) };
    }
    if (period === "date") return { from_date: specificDate, to_date: specificDate };
    if (period === "range") return { from_date: fromDate, to_date: toDate };
    return {};
  }

  useEffect(() => {
    let cancelled = false;
    setError("");
    client.get("/api/staff/work-log", {
      params: {
        employee_id: employeeId !== "all" ? employeeId : undefined,
        work_type: workType !== "all" ? workType : undefined,
        ...computeRange(),
      },
    })
      .then((res) => { if (!cancelled) setEntries(res.data); })
      .catch((err) => { if (!cancelled) setError(errorMessage(err, "Could not load the work log")); });
    return () => { cancelled = true; };
  }, [employeeId, workType, period, specificDate, fromDate, toDate]);

  const employeeOptions = [
    { value: "all", label: "All employees" },
    ...employees.map((e) => ({ value: String(e.id), label: e.full_name })),
  ];

  const query = search.trim().toLowerCase();
  const filtered = entries.filter((e) => {
    if (!query) return true;
    return [e.description, e.employee_name, e.status].some((v) => (v || "").toLowerCase().includes(query));
  });

  return (
    <div>
      <div className="staff-toolbar staff-toolbar-wrap">
        <CustomDropdown value={employeeId} allowCustom={false} options={employeeOptions} onChange={setEmployeeId} />
        <CustomDropdown value={workType} allowCustom={false} options={WORK_TYPE_OPTIONS} onChange={setWorkType} />
        <CustomDropdown value={period} allowCustom={false} options={PERIOD_OPTIONS} onChange={setPeriod} />
        {period === "date" && <CalendarPicker placeholder="Pick a date" value={specificDate} onChange={setSpecificDate} />}
        {period === "range" && (
          <>
            <CalendarPicker placeholder="From" value={fromDate} onChange={setFromDate} />
            <CalendarPicker placeholder="To" value={toDate} minDate={fromDate} onChange={setToDate} />
          </>
        )}
        <input className="staff-search" placeholder="Search description, employee, status..." value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      {error && <div className="error-box">{error}</div>}

      <section className="card">
        <div className="scroll-card-body">
          <table className="staff-table">
            <thead><tr><th>Date</th><th>Type</th><th>Description</th><th>Employee</th><th>Status</th></tr></thead>
            <tbody>
              {filtered.map((e) => (
                <tr key={`${e.type}-${e.id}`}>
                  <td>{new Date(e.date).toLocaleString()}</td>
                  <td><span className="role-chip">{e.type}</span></td>
                  <td>{e.description}</td>
                  <td>{e.employee_name || "-"}</td>
                  <td><StatusBadge status={e.status} /></td>
                </tr>
              ))}
              {filtered.length === 0 && <tr><td colSpan={5} className="muted">No matching work records.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
