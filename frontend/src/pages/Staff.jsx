import { Fragment, useEffect, useState } from "react";
import client from "../api/client";
import useEscapeKey from "../hooks/useEscapeKey";
import StatusBadge from "../components/StatusBadge";
import CustomDropdown from "../components/CustomDropdown";
import CalendarPicker from "../components/CalendarPicker";
import PageTitle from "../components/PageTitle";
import { money, escapeHtml } from "../utils/format";
import { errorMessage } from "../utils/errors";

const ATT_OPTIONS = [
  { value: "present", label: "Present" },
  { value: "absent", label: "Absent" },
  { value: "half_day", label: "Half day" },
  { value: "hourly", label: "Hourly" },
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

const EMPTY_EMP_FORM = { full_name: "", role: "", phone: "", salary: "", joining_date: "" };

// Local-date helpers (toISOString would shift the date near midnight in IST).
function isoOf(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function todayStr() {
  return isoOf(new Date());
}

function currentMonthStr() {
  return todayStr().slice(0, 7);
}

function initials(name) {
  return (name || "?").split(" ").filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("");
}

const TABS = [
  { key: "employees", label: "Employees" },
  { key: "attendance", label: "Daily Attendance" },
  { key: "payroll", label: "Payroll" },
  { key: "worklog", label: "Work Log" },
];

export default function Staff() {
  const [tab, setTab] = useState("employees");
  const [employees, setEmployees] = useState([]);
  const [error, setError] = useState("");

  useEffect(() => { loadEmployees(); }, []);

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

      {tab === "employees" && <EmployeesTab employees={employees} reload={loadEmployees} />}
      {tab === "attendance" && <AttendanceTab employees={employees} />}
      {tab === "payroll" && <PayrollTab employees={employees} />}
      {tab === "worklog" && <WorkLogTab employees={employees} />}
    </div>
  );
}

// ---------- Employees ----------

function EmployeesTab({ employees, reload }) {
  const [modalOpen, setModalOpen] = useState(false);
  useEscapeKey(() => setModalOpen(false), modalOpen);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_EMP_FORM);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [error, setError] = useState("");

  const roles = [...new Set(employees.map((e) => e.role).filter(Boolean))].sort();
  const roleOptions = [{ value: "all", label: "All roles" }, ...roles.map((r) => ({ value: r, label: r }))];
  const monthlyTotal = employees.reduce((sum, e) => sum + (e.salary || 0), 0);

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
      ...form,
      full_name: form.full_name.trim(),
      role: form.role.trim(),
      salary: form.salary === "" ? null : Number(form.salary),
      joining_date: form.joining_date || null,
    };
    try {
      if (editingId) {
        await client.put(`/api/employees/${editingId}`, payload);
      } else {
        await client.post("/api/employees", payload);
      }
      setModalOpen(false);
      reload();
    } catch (err) {
      setError(errorMessage(err, "Could not save employee"));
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
        <div className="stat-tile"><div className="stat-value">{employees.length}</div><div className="stat-label">Employees</div></div>
        <div className="stat-tile"><div className="stat-value">{roles.length}</div><div className="stat-label">Roles</div></div>
        <div className="stat-tile"><div className="stat-value">{money(monthlyTotal)}</div><div className="stat-label">Monthly salary total</div></div>
      </div>

      <div className="staff-toolbar">
        <input className="staff-search" placeholder="Search name, role or phone..."
          value={search} onChange={(e) => setSearch(e.target.value)} />
        <CustomDropdown value={roleFilter} allowCustom={false} options={roleOptions} onChange={setRoleFilter} />
        <button type="button" onClick={openAdd}>+ Add employee</button>
      </div>

      <section className="card">
        <div className="scroll-card-body">
          <table className="staff-table">
            <thead>
              <tr><th>Name</th><th>Role</th><th>Phone</th><th className="num">Monthly salary</th><th>Joined</th><th></th></tr>
            </thead>
            <tbody>
              {filtered.map((e) => (
                <tr key={e.id}>
                  <td>
                    <div className="staff-name">
                      <span className="staff-avatar">{initials(e.full_name)}</span>
                      {e.full_name}
                    </div>
                  </td>
                  <td><span className="role-chip">{e.role}</span></td>
                  <td>{e.phone || "-"}</td>
                  <td className="num">{e.salary != null ? money(e.salary) : "-"}</td>
                  <td>{e.joining_date || "-"}</td>
                  <td className="staff-actions">
                    <button type="button" className="secondary-btn row-btn" onClick={() => openEdit(e)}>Edit</button>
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

      {modalOpen && (
        <div className="modal-overlay" onClick={() => setModalOpen(false)}>
          <div className="modal-box form-modal staff-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>{editingId ? "Edit employee" : "Add employee"}</h3>
              <div className="modal-header-actions">
                <button type="button" className="secondary-btn" onClick={() => setModalOpen(false)}>Close</button>
              </div>
            </div>
            {error && <div className="error-box">{error}</div>}
            <form className="modal-form" onSubmit={save}>
              <label>Full name *
                <input value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
              </label>
              <label>Role *
                <input placeholder="e.g. receptionist" list="staff-role-options" value={form.role}
                  onChange={(e) => setForm({ ...form, role: e.target.value })} />
                <datalist id="staff-role-options">
                  {roles.map((r) => <option key={r} value={r} />)}
                </datalist>
              </label>
              <label>Phone
                <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              </label>
              <label>Monthly salary (₹)
                <input type="number" min="0" step="0.01" value={form.salary}
                  onChange={(e) => setForm({ ...form, salary: e.target.value })} />
              </label>
              <label className="modal-form-full">Joining date
                <CalendarPicker placeholder="Pick a date" value={form.joining_date}
                  onChange={(v) => setForm({ ...form, joining_date: v })} />
              </label>
              <div className="modal-form-full modal-actions">
                <button type="button" className="secondary-btn" onClick={() => setModalOpen(false)}>Cancel</button>
                <button type="submit">{editingId ? "Save changes" : "Add employee"}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- Attendance ----------

function AttendanceTab({ employees }) {
  const [attDate, setAttDate] = useState(todayStr());
  const [attendance, setAttendance] = useState({}); // employee_id -> status
  const [hours, setHours] = useState({}); // employee_id -> hours
  const [savedCount, setSavedCount] = useState(0);
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function loadAttendance(d) {
    try {
      const res = await client.get("/api/staff/attendance", { params: { on_date: d } });
      const byEmployee = {};
      const hoursByEmployee = {};
      res.data.forEach((a) => {
        byEmployee[a.employee_id] = a.status;
        if (a.hours_worked != null) hoursByEmployee[a.employee_id] = a.hours_worked;
      });
      setSavedCount(Object.keys(byEmployee).length);
      setAttendance(byEmployee);
      setHours(hoursByEmployee);
    } catch (err) {
      setError(errorMessage(err, "Could not load attendance"));
    }
  }

  useEffect(() => { loadAttendance(attDate); }, [attDate]);

  function setStatus(employeeId, status) {
    setAttendance((prev) => ({ ...prev, [employeeId]: status }));
  }

  function markAll(status) {
    setAttendance(Object.fromEntries(employees.map((e) => [e.id, status])));
  }

  async function saveAttendance() {
    setError("");
    setMessage("");
    const entries = Object.entries(attendance).map(([employee_id, status]) => ({
      employee_id: Number(employee_id),
      status,
      hours_worked: status === "hourly" ? Number(hours[employee_id]) || 0 : null,
    }));
    if (!entries.length) {
      setError("Mark at least one employee before saving");
      return;
    }
    try {
      await client.post("/api/staff/attendance", { date: attDate, entries });
      setMessage("Attendance saved");
      loadAttendance(attDate);
    } catch (err) {
      setError(errorMessage(err, "Could not save attendance"));
    }
  }

  const query = search.trim().toLowerCase();
  const filtered = employees.filter((e) => !query || (e.full_name || "").toLowerCase().includes(query));
  const counts = ATT_OPTIONS.reduce((acc, o) => {
    acc[o.value] = Object.values(attendance).filter((s) => s === o.value).length;
    return acc;
  }, {});

  return (
    <div>
      <div className="staff-toolbar">
        <div className="staff-date">
          <CalendarPicker placeholder="Pick a date" value={attDate} onChange={setAttDate} />
        </div>
        <input className="staff-search" placeholder="Search employee..."
          value={search} onChange={(e) => setSearch(e.target.value)} />
        <button type="button" className="secondary-btn" onClick={() => markAll("present")}
          disabled={employees.length === 0}>Mark all present</button>
        <button type="button" onClick={saveAttendance}>Save attendance</button>
      </div>

      {error && <div className="error-box">{error}</div>}
      {message && <div className="success-box">{message}</div>}

      <div className="staff-summary">
        {ATT_OPTIONS.map((o) => (
          <span key={o.value} className={`att-chip att-${o.value}`}>{o.label}: <strong>{counts[o.value]}</strong></span>
        ))}
        <span className="muted">
          {savedCount > 0
            ? `${savedCount} saved for this date — change and save again as needed.`
            : "Nothing saved for this date yet."}
        </span>
      </div>

      <section className="card">
        <div className="scroll-card-body">
          <table className="staff-table">
            <thead>
              <tr><th>Employee</th><th>Status</th><th>Hours (if hourly)</th></tr>
            </thead>
            <tbody>
              {filtered.map((e) => (
                <tr key={e.id}>
                  <td>
                    <div className="staff-name">
                      <span className="staff-avatar">{initials(e.full_name)}</span>
                      {e.full_name}
                    </div>
                  </td>
                  <td>
                    <div className="att-pills">
                      {ATT_OPTIONS.map((o) => (
                        <button key={o.value} type="button"
                          className={`att-pill att-${o.value}${attendance[e.id] === o.value ? " active" : ""}`}
                          onClick={() => setStatus(e.id, o.value)}>{o.label}</button>
                      ))}
                    </div>
                  </td>
                  <td>
                    <input type="number" min="0" step="0.5" className="staff-hours"
                      disabled={attendance[e.id] !== "hourly"}
                      value={hours[e.id] ?? ""}
                      onChange={(ev) => setHours((h) => ({ ...h, [e.id]: ev.target.value }))} />
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr><td colSpan={3} className="muted">
                  {employees.length === 0 ? "No employees added yet." : "No employees match your search."}
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

// ---------- Payroll ----------

function PayrollTab({ employees }) {
  const [month, setMonth] = useState(currentMonthStr());
  const [rows, setRows] = useState([]);
  const [search, setSearch] = useState("");
  const [expandedId, setExpandedId] = useState(null);
  const [payments, setPayments] = useState([]);
  const [payForm, setPayForm] = useState({ amount: "", advance_deducted: "" });
  const [error, setError] = useState("");

  async function loadPayroll(m) {
    try {
      const res = await client.get("/api/reports/payroll", { params: { month: m } });
      setRows(res.data.employees);
    } catch (err) {
      setError(errorMessage(err, "Could not load payroll"));
    }
  }

  useEffect(() => { loadPayroll(month); }, [month]);

  async function toggleExpand(employeeId) {
    if (expandedId === employeeId) {
      setExpandedId(null);
      return;
    }
    setExpandedId(employeeId);
    setPayForm({ amount: "", advance_deducted: "" });
    setError("");
    try {
      const res = await client.get("/api/staff/salary-payments", { params: { employee_id: employeeId } });
      setPayments(res.data);
    } catch (err) {
      setError(errorMessage(err, "Could not load payment history"));
    }
  }

  async function recordPayment(employeeId) {
    if (!payForm.amount) return;
    setError("");
    try {
      await client.post("/api/staff/salary-payments", {
        employee_id: employeeId,
        month,
        amount: Number(payForm.amount),
        advance_deducted: Number(payForm.advance_deducted) || 0,
      });
      setPayForm({ amount: "", advance_deducted: "" });
      const res = await client.get("/api/staff/salary-payments", { params: { employee_id: employeeId } });
      setPayments(res.data);
      loadPayroll(month);
    } catch (err) {
      setError(errorMessage(err, "Could not record payment"));
    }
  }

  function printPayslip(row) {
    const emp = employees.find((e) => e.id === row.employee_id);
    const win = window.open("", "_blank", "width=480,height=640");
    if (!win) {
      setError("Allow pop-ups to print the payslip");
      return;
    }
    const safeName = escapeHtml(row.full_name);
    const safeRole = escapeHtml(row.role);
    const safeMonth = escapeHtml(month);
    const safePhone = escapeHtml(emp?.phone || "-");
    const safeSalary = row.salary != null ? escapeHtml(money(row.salary)) : "not set";
    win.document.write(`
      <html><head><title>Payslip - ${safeName} - ${safeMonth}</title></head>
      <body style="font-family: system-ui, sans-serif; padding: 24px;">
        <h2>Payslip &mdash; ${safeMonth}</h2>
        <p><strong>${safeName}</strong> (${safeRole})</p>
        <hr/>
        <p>Monthly salary on file: ${safeSalary}</p>
        <p>Present: ${Number(row.days_present || 0)} &nbsp; Half-day: ${Number(row.days_half_day || 0)} &nbsp; Hourly: ${Number(row.days_hourly || 0)} (${Number(row.hours_worked_total || 0)} hrs) &nbsp; Absent: ${Number(row.days_absent || 0)}</p>
        <p>Calculated payable: <strong>${escapeHtml(money(row.calculated_amount))}</strong></p>
        <p>Paid this month: ${escapeHtml(money(row.paid_this_month))}</p>
        <p>Balance: <strong>${escapeHtml(money(row.balance))}</strong></p>
        <p style="color:#888;font-size:12px;">Phone: ${safePhone}</p>
      </body></html>
    `);
    win.document.close();
    win.print();
  }

  const query = search.trim().toLowerCase();
  const filtered = rows.filter((r) => !query || (r.full_name || "").toLowerCase().includes(query));

  return (
    <div>
      <div className="staff-toolbar">
        <input className="staff-month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
        <input className="staff-search" placeholder="Search employee..."
          value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      {error && <div className="error-box">{error}</div>}

      <section className="card">
        <div className="scroll-card-body">
          <table className="staff-table payroll-table">
            <thead>
              <tr>
                <th>Employee</th><th className="num">Salary</th><th className="num">Present</th><th className="num">Half-day</th>
                <th className="num">Hourly</th><th className="num">Absent</th><th className="num">Calculated</th>
                <th className="num">Paid</th><th className="num">Balance</th><th></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <Fragment key={r.employee_id}>
                  <tr>
                    <td>
                      <div className="staff-name">
                        <span className="staff-avatar">{initials(r.full_name)}</span>
                        {r.full_name}
                      </div>
                    </td>
                    <td className="num">{r.salary != null ? money(r.salary) : "-"}</td>
                    <td className="num">{r.days_present}</td>
                    <td className="num">{r.days_half_day}</td>
                    <td className="num">{r.days_hourly} ({r.hours_worked_total}h)</td>
                    <td className="num">{r.days_absent}</td>
                    <td className="num">{money(r.calculated_amount)}</td>
                    <td className="num">{money(r.paid_this_month)}</td>
                    <td className="num">{money(r.balance)}</td>
                    <td className="staff-actions">
                      <button type="button"
                        className={`secondary-btn row-btn${expandedId === r.employee_id ? " is-open" : ""}`}
                        onClick={() => toggleExpand(r.employee_id)}>
                        {expandedId === r.employee_id ? "Close" : "Pay / History"}
                      </button>
                    </td>
                  </tr>
                  {expandedId === r.employee_id && (
                    <tr className="staff-detail-row">
                      <td colSpan={10}>
                        <div className="bill-detail">
                          <div className="staff-summary">
                            <strong>{r.full_name}: this month</strong>
                            <button type="button" className="secondary-btn" onClick={() => printPayslip(r)}>Print payslip</button>
                          </div>
                          <div className="bill-pay-row">
                            <input placeholder="Amount paid" type="number" min="0" step="0.01" value={payForm.amount}
                              onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} />
                            <input placeholder="Advance deducted" type="number" min="0" step="0.01" value={payForm.advance_deducted}
                              onChange={(e) => setPayForm({ ...payForm, advance_deducted: e.target.value })} />
                            <button type="button" onClick={() => recordPayment(r.employee_id)}>Record payment</button>
                          </div>
                          <table className="staff-table staff-history">
                            <thead><tr><th>Month</th><th className="num">Amount</th><th className="num">Advance deducted</th><th>Paid on</th></tr></thead>
                            <tbody>
                              {payments.map((p) => (
                                <tr key={p.id}>
                                  <td>{p.month}</td>
                                  <td className="num">{money(p.amount)}</td>
                                  <td className="num">{money(p.advance_deducted)}</td>
                                  <td>{new Date(p.paid_at).toLocaleDateString()}</td>
                                </tr>
                              ))}
                              {payments.length === 0 && (
                                <tr><td colSpan={4} className="muted">No payments recorded yet.</td></tr>
                              )}
                            </tbody>
                          </table>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
              {filtered.length === 0 && (
                <tr><td colSpan={10} className="muted">
                  {rows.length === 0 ? "No employees added yet." : "No employees match your search."}
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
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
    if (period === "date") {
      return { from_date: specificDate, to_date: specificDate };
    }
    if (period === "range") {
      return { from_date: fromDate, to_date: toDate };
    }
    return {};
  }

  async function load() {
    setError("");
    try {
      const res = await client.get("/api/staff/work-log", {
        params: {
          employee_id: employeeId !== "all" ? employeeId : undefined,
          work_type: workType !== "all" ? workType : undefined,
          ...computeRange(),
        },
      });
      setEntries(res.data);
    } catch (err) {
      setError(errorMessage(err, "Could not load the work log"));
    }
  }

  useEffect(() => { load(); }, [employeeId, workType, period, specificDate, fromDate, toDate]);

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
        {period === "date" && (
          <CalendarPicker placeholder="Pick a date" value={specificDate} onChange={setSpecificDate} />
        )}
        {period === "range" && (
          <>
            <CalendarPicker placeholder="From" value={fromDate} onChange={setFromDate} />
            <CalendarPicker placeholder="To" value={toDate} minDate={fromDate} onChange={setToDate} />
          </>
        )}
        <input className="staff-search" placeholder="Search description, employee, status..."
          value={search} onChange={(e) => setSearch(e.target.value)} />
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
              {filtered.length === 0 && (
                <tr><td colSpan={5} className="muted">No matching work records.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
