import { Fragment, useEffect, useState } from "react";
import {
  CheckCircle2,
  ClipboardList,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Shirt,
  Trash2,
  Users,
} from "lucide-react";
import client from "../api/client";
import { useAuth } from "../context/AuthContext";
import StatusBadge from "../components/StatusBadge";
import CustomDropdown from "../components/CustomDropdown";
import PageTitle from "../components/PageTitle";
import Modal from "../components/Modal";
import ConfirmDialog from "../components/ConfirmDialog";
import EmptyState from "../components/EmptyState";
import OutsideCrewTab from "../components/OutsideCrewTab";
import { toastError, toastSuccess } from "../components/ErrorToast";
import { localDateISO, statusLabel } from "../utils/format";
import { errorMessage } from "../utils/errors";
import { isStaffApp } from "../utils/appMode";

const TABS = [
  { key: "rooms", label: "Room Board" },
  { key: "work", label: "Work List" },
  { key: "linen", label: "Linen & Laundry" },
  { key: "staff", label: "Staff" },
  { key: "outside", label: "Outside Crew", adminOnly: true },
];

const TYPE_OPTIONS = [
  { value: "all", label: "All work" },
  { value: "task", label: "Room cleaning" },
  { value: "daily", label: "Daily services" },
  { value: "laundry", label: "Laundry" },
];

const STATE_OPTIONS = [
  { value: "all", label: "All statuses" },
  { value: "open", label: "Open" },
  { value: "done", label: "Done" },
];

const PRIORITY_OPTIONS = [
  { value: "low", label: "Low" },
  { value: "normal", label: "Normal" },
  { value: "high", label: "High" },
  { value: "urgent", label: "Urgent" },
];

const TYPE_LABEL = { task: "Room cleaning", daily: "Daily service", laundry: "Laundry" };

function roomTaskStatus(tasks, spaceId) {
  const roomTasks = tasks.filter((t) => t.space_id === spaceId);
  if (!roomTasks.length) return "clean";
  const active = roomTasks.find((t) => t.status !== "done");
  return active ? active.status : "clean";
}

function RoomsTab({ houses, tasks, onCreateTask }) {
  const [filter, setFilter] = useState("all");
  const allRooms = houses.flatMap((h) =>
    h.spaces.filter((s) => s.kind === "room").map((r) => ({ ...r, house_name: h.name, state: roomTaskStatus(tasks, r.id) }))
  );
  const visible = allRooms.filter((r) => filter === "all" || r.state === filter);
  const counts = {
    all: allRooms.length,
    clean: allRooms.filter((r) => r.state === "clean").length,
    pending: allRooms.filter((r) => r.state === "pending").length,
    in_progress: allRooms.filter((r) => r.state === "in_progress").length,
  };

  return (
    <section className="ui-card ui-card-fill">
      <div className="ui-toolbar">
        <div className="ui-toolbar-left">
          <div className="ui-chips" role="tablist">
            {[
              ["all", `All (${counts.all})`],
              ["clean", `Clean (${counts.clean})`],
              ["pending", `Pending (${counts.pending})`],
              ["in_progress", `In Progress (${counts.in_progress})`],
            ].map(([k, lbl]) => (
              <button key={k} type="button" className={`ui-chip${filter === k ? " active" : ""}`} onClick={() => setFilter(k)}>
                {lbl}
              </button>
            ))}
          </div>
        </div>
        <span className="muted" style={{ fontSize: 12 }}>Tap a clean room to queue a cleaning task</span>
      </div>

      <div className="ui-card-body">
        {visible.length === 0 ? (
          <EmptyState icon={Sparkles} title="No rooms to show" description="Adjust the status filter or add rooms in Houses & Rooms." />
        ) : (
          <div className="hk-grid">
            {visible.map((r) => (
              <div key={r.id} className={`hk-room-card state-${r.state}`}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                  <div>
                    <div style={{ fontFamily: "var(--font-display)", fontSize: 16, fontWeight: 800 }}>{r.name}</div>
                    <div className="muted" style={{ fontSize: 12 }}>{r.house_name}{r.room_type ? ` · ${r.room_type}` : ""}</div>
                  </div>
                  <StatusBadge status={r.state} />
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 4 }}>
                  <span className="muted" style={{ fontSize: 11.5 }}>{statusLabel(r.state)}</span>
                  {r.state === "clean" && (
                    <button type="button" className="ui-btn-sm ui-btn-ghost" onClick={() => onCreateTask(r.id)}>
                      <Plus size={13} /> Queue Clean
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function WorkTab({ rows, employees, isHousekeepingUser, unlinkedEmployee, serviceDate, setServiceDate, onAssign, onStatus, onChecklist, onToggleDaily, onOpenReturn, onEditTask, onDeleteTask, onEditLinen, onDeleteLinen }) {
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [stateFilter, setStateFilter] = useState("all");
  const [openTaskId, setOpenTaskId] = useState(null);

  const employeeOptions = [{ value: "", label: "Unassigned" }, ...employees.map((e) => ({ value: String(e.id), label: e.full_name }))];
  const query = search.trim().toLowerCase();
  const filtered = rows.filter((r) => {
    if (typeFilter !== "all" && r.type !== typeFilter) return false;
    if (stateFilter === "open" && !r.open) return false;
    if (stateFilter === "done" && r.open) return false;
    if (!query) return true;
    return [r.house, r.room, r.work, r.sub, r.assigned_name].some((v) => (v || "").toLowerCase().includes(query));
  });
  const openCount = rows.filter((r) => r.open).length;

  return (
    <section className="ui-card ui-card-fill">
      <div className="ui-toolbar">
        <div className="ui-toolbar-left">
          <div className="ui-search-wrap">
            <span className="ui-search-icon"><Search size={15} /></span>
            <input placeholder="Search room, task, or staff…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div style={{ width: 150 }}>
            <CustomDropdown allowCustom={false} value={typeFilter} options={TYPE_OPTIONS} onChange={(v) => setTypeFilter(v || "all")} />
          </div>
          <div style={{ width: 135 }}>
            <CustomDropdown allowCustom={false} value={stateFilter} options={STATE_OPTIONS} onChange={(v) => setStateFilter(v || "all")} />
          </div>
          <input type="date" value={serviceDate} onChange={(e) => setServiceDate(e.target.value)} title="Daily services date" style={{ maxWidth: 150 }} />
        </div>
        <div className="ui-toolbar-right">
          <span className="ui-card-count">{openCount} open · {rows.length - openCount} done</span>
        </div>
      </div>

      <div className="ui-card-body">
        {unlinkedEmployee && (
          <div className="error-box" style={{ margin: 12 }}>
            Your login account is not linked to an employee profile yet. Ask an admin to link your account in Staff Management so your assigned work appears here.
          </div>
        )}
        {filtered.length === 0 ? (
          <EmptyState icon={ClipboardList} title="No housekeeping work" description="Queue cleaning tasks in Room Board or send linen to laundry." />
        ) : (
          <table className="ui-table work-table">
            <thead>
              <tr><th>Date &amp; Time</th><th>Room</th><th>Task</th><th>Assigned To</th><th>Status</th><th className="actions">Actions</th></tr>
            </thead>
            <tbody>
              {filtered.map((r) => {
                const isTask = r.type === "task";
                const expanded = isTask && openTaskId === r.id;
                return (
                  <Fragment key={r.key}>
                    <tr>
                      <td className="muted" style={{ fontSize: 12, whiteSpace: "nowrap" }}>
                        {r.created_at ? new Date(r.created_at).toLocaleString("en-IN") : (r.date_label || "—")}
                        {r.completed_at && (
                          <div style={{ fontSize: 11, color: "var(--success-fg)" }}>Done: {new Date(r.completed_at).toLocaleString("en-IN")}</div>
                        )}
                      </td>
                      <td>
                        <strong>{r.room}</strong>
                        <div className="muted" style={{ fontSize: 12 }}>{r.house}</div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 500 }}>
                          {r.work}
                          {isTask && r.raw.priority && r.raw.priority !== "normal" && (
                            <span className="status-badge status-pending" style={{ marginLeft: 6, fontSize: 10 }}>{r.raw.priority}</span>
                          )}
                        </div>
                        <div className="muted" style={{ fontSize: 12 }}>{TYPE_LABEL[r.type]}{r.sub ? ` · ${r.sub}` : ""}{isTask && r.raw.notes ? ` · ${r.raw.notes}` : ""}</div>
                      </td>
                      <td style={{ width: 195 }}>
                        {isHousekeepingUser ? (
                          <span style={{ fontWeight: 600 }}>{r.assigned_name || "Unassigned"}</span>
                        ) : (
                          <CustomDropdown
                            allowCustom={false}
                            placeholder="Unassigned"
                            value={r.assigned_to ? String(r.assigned_to) : ""}
                            options={employeeOptions}
                            onChange={(v) => onAssign(r, v ? Number(v) : null)}
                          />
                        )}
                      </td>
                      <td><StatusBadge status={r.status} /></td>
                      <td className="actions">
                        <div className="ui-row-actions">
                          {isTask && r.status === "pending" && (
                            <button type="button" className="ui-btn-sm ui-btn-ghost" onClick={() => onStatus(r, "in_progress")}>Start</button>
                          )}
                          {isTask && r.status === "in_progress" && (
                            <button type="button" className="ui-btn-sm ui-btn-success" onClick={() => onStatus(r, "done")}>
                              <CheckCircle2 size={13} /> Done
                            </button>
                          )}
                          {isTask && r.status === "done" && (
                            <button type="button" className="ui-btn-sm ui-btn-ghost" onClick={() => onStatus(r, "pending")} title="Reopen task">
                              <RotateCcw size={12} /> Reopen
                            </button>
                          )}
                          {isTask && (
                            <>
                              <button type="button" className="ui-btn-sm ui-btn-ghost" onClick={() => setOpenTaskId(expanded ? null : r.id)}>
                                {expanded ? "Hide" : "Checklist"}
                              </button>
                              {!isHousekeepingUser && (
                                <>
                                  <button type="button" className="ui-btn-sm ui-btn-ghost" onClick={() => onEditTask(r.raw)} title="Edit task">
                                    <Pencil size={12} />
                                  </button>
                                  <button type="button" className="ui-btn-sm ui-btn-ghost" style={{ color: "var(--danger-solid)" }} onClick={() => onDeleteTask(r.raw)} title="Delete task">
                                    <Trash2 size={12} />
                                  </button>
                                </>
                              )}
                            </>
                          )}
                          {r.type === "daily" && (
                            <button type="button" className="ui-btn-sm ui-btn-ghost" onClick={() => onToggleDaily(r)}>
                              {r.raw.done ? "Undo" : "Mark done"}
                            </button>
                          )}
                          {r.type === "laundry" && (
                            <>
                              {r.open && <button type="button" className="ui-btn-sm" onClick={() => onOpenReturn(r.raw)}>Return</button>}
                              {!isHousekeepingUser && (
                                <>
                                  <button type="button" className="ui-btn-sm ui-btn-ghost" onClick={() => onEditLinen(r.raw)} title="Edit linen log">
                                    <Pencil size={12} />
                                  </button>
                                  <button type="button" className="ui-btn-sm ui-btn-ghost" style={{ color: "var(--danger-solid)" }} onClick={() => onDeleteLinen(r.raw)} title="Delete linen log">
                                    <Trash2 size={12} />
                                  </button>
                                </>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                    {expanded && (
                      <tr>
                        <td colSpan={6} style={{ background: "var(--bg-subtle)", padding: "12px 16px" }}>
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 16 }}>
                            {r.raw.checklist.map((c, i) => (
                              <label key={i} style={{ display: "inline-flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                                <input type="checkbox" checked={c.done} onChange={() => onChecklist(r, i)} />
                                <span style={{ textDecoration: c.done ? "line-through" : "none", color: c.done ? "var(--text-muted)" : "var(--text-primary)" }}>{c.label}</span>
                              </label>
                            ))}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}

function LinenTab({ houses, employees, linen, onSend, onAssignLinen, onOpenReturn, onEditLinen, onDeleteLinen, error }) {
  const [form, setForm] = useState({ space_id: "", item: "", qty_sent: "", vendor_name: "", cost: "", notes: "" });
  const [formErr, setFormErr] = useState("");
  const [search, setSearch] = useState("");
  const roomOptions = houses.flatMap((h) =>
    h.spaces.filter((s) => s.kind === "room").map((s) => ({ value: String(s.id), label: `${h.name} · ${s.name}` }))
  );
  const employeeOptions = [{ value: "", label: "Unassigned" }, ...employees.map((e) => ({ value: String(e.id), label: e.full_name }))];
  const query = search.trim().toLowerCase();
  const filtered = linen.filter((l) => !query || [l.house_name, l.space_name, l.item, l.vendor_name].some((v) => (v || "").toLowerCase().includes(query)));

  async function send(e) {
    e.preventDefault();
    setFormErr("");
    if (!form.space_id) return setFormErr("Select a room");
    if (!form.item.trim()) return setFormErr("Enter linen item name");
    if (!form.qty_sent || Number(form.qty_sent) <= 0) return setFormErr("Quantity sent must be greater than zero");
    const ok = await onSend({
      space_id: Number(form.space_id),
      item: form.item.trim(),
      qty_sent: Number(form.qty_sent),
      vendor_name: form.vendor_name.trim() || null,
      cost: form.cost !== "" ? Number(form.cost) : null,
      notes: form.notes.trim() || null,
    });
    if (ok) setForm({ space_id: "", item: "", qty_sent: "", vendor_name: "", cost: "", notes: "" });
  }

  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: 12, overflow: "hidden" }}>
      <section className="ui-card" style={{ flexShrink: 0, padding: 14 }}>
        <form onSubmit={send} style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
          <div className="ui-field" style={{ width: 200 }}>
            <label>Room</label>
            <CustomDropdown allowCustom={false} placeholder="Select room" value={form.space_id || null} options={roomOptions} onChange={(v) => setForm({ ...form, space_id: v || "" })} />
          </div>
          <div className="ui-field" style={{ flex: 1, minWidth: 140 }}>
            <label>Linen Item</label>
            <input placeholder="e.g. Bedsheet, Towel" value={form.item} onChange={(e) => setForm({ ...form, item: e.target.value })} />
          </div>
          <div className="ui-field" style={{ width: 85 }}>
            <label>Qty</label>
            <input placeholder="Qty" type="number" min="1" value={form.qty_sent} onChange={(e) => setForm({ ...form, qty_sent: e.target.value })} />
          </div>
          <div className="ui-field" style={{ width: 140 }}>
            <label>Vendor</label>
            <input placeholder="Optional" value={form.vendor_name} onChange={(e) => setForm({ ...form, vendor_name: e.target.value })} />
          </div>
          <div className="ui-field" style={{ width: 100 }}>
            <label>Cost</label>
            <input type="number" min="0" step="0.01" placeholder="Optional" value={form.cost} onChange={(e) => setForm({ ...form, cost: e.target.value })} />
          </div>
          <button type="submit" style={{ height: 37 }}>Send to Laundry</button>
        </form>
        {(formErr || error) && <div className="error-box" style={{ marginTop: 10 }}>{formErr || error}</div>}
      </section>

      <section className="ui-card ui-card-fill">
        <div className="ui-toolbar">
          <div className="ui-toolbar-left">
            <div className="ui-search-wrap">
              <span className="ui-search-icon"><Search size={15} /></span>
              <input placeholder="Search room, item, or vendor…" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
          </div>
          <span className="ui-card-count">{filtered.length} records</span>
        </div>
        <div className="ui-card-body">
          {filtered.length === 0 ? (
            <EmptyState icon={Shirt} title="No laundry logs" description="Log sent bedsheets and towels above to track returns." />
          ) : (
            <table className="ui-table">
              <thead>
                <tr><th>Room</th><th>Item</th><th className="num">Sent</th><th className="num">Returned</th><th>Sent / Returned</th><th>Assigned</th><th className="actions">Actions</th></tr>
              </thead>
              <tbody>
                {filtered.map((l) => (
                  <tr key={l.id}>
                    <td><strong>{l.space_name || "—"}</strong><div className="muted" style={{ fontSize: 12 }}>{l.house_name}</div></td>
                    <td>{l.item}{(l.vendor_name || l.notes) && <div className="muted" style={{ fontSize: 11.5 }}>{[l.vendor_name, l.notes].filter(Boolean).join(" · ")}</div>}</td>
                    <td className="num">{l.qty_sent}</td>
                    <td className="num" style={{ fontWeight: 700, color: l.qty_returned < l.qty_sent ? "var(--warning-fg)" : "var(--success-fg)" }}>{l.qty_returned}</td>
                    <td className="muted" style={{ fontSize: 12, whiteSpace: "nowrap" }}>
                      {new Date(l.sent_at).toLocaleString("en-IN")}
                      {l.returned_at && <div>Ret: {new Date(l.returned_at).toLocaleString("en-IN")}</div>}
                    </td>
                    <td style={{ width: 170 }}>
                      <CustomDropdown
                        allowCustom={false}
                        placeholder="Unassigned"
                        value={l.assigned_to ? String(l.assigned_to) : ""}
                        options={employeeOptions}
                        onChange={(v) => onAssignLinen(l.id, v ? Number(v) : null)}
                      />
                    </td>
                    <td className="actions">
                      <div className="ui-row-actions">
                        {l.qty_returned < l.qty_sent && (
                          <button type="button" className="ui-btn-sm" onClick={() => onOpenReturn(l)}>Return</button>
                        )}
                        <button type="button" className="ui-btn-sm ui-btn-ghost" onClick={() => onEditLinen(l)} title="Edit">
                          <Pencil size={12} />
                        </button>
                        <button type="button" className="ui-btn-sm ui-btn-ghost" style={{ color: "var(--danger-solid)" }} onClick={() => onDeleteLinen(l)} title="Delete">
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}

function StaffTab({ employees, canManageStaff, onAdd, onEdit }) {
  const [form, setForm] = useState({ full_name: "", role: "housekeeping", phone: "" });
  const [formErr, setFormErr] = useState("");
  async function add(e) {
    e.preventDefault();
    setFormErr("");
    if (!form.full_name.trim()) return setFormErr("Enter staff full name");
    if (await onAdd(form)) setForm({ full_name: "", role: "housekeeping", phone: "" });
  }
  return (
    <section className="ui-card ui-card-fill">
      {canManageStaff && (
        <div className="ui-toolbar" style={{ flexDirection: "column", alignItems: "stretch", gap: 8 }}>
          <form onSubmit={add} style={{ display: "flex", gap: 10, flexWrap: "wrap", width: "100%", alignItems: "flex-end" }}>
            <div className="ui-field" style={{ flex: 1, minWidth: 180 }}><label>Full Name</label><input placeholder="Staff name" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} /></div>
            <div className="ui-field" style={{ width: 180 }}><label>Role</label><input value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} /></div>
            <div className="ui-field" style={{ width: 180 }}><label>Phone</label><input placeholder="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
            <button type="submit" style={{ height: 37 }}><Plus size={14} /> Add Staff</button>
          </form>
          {formErr && <div className="error-box">{formErr}</div>}
        </div>
      )}
      <div className="ui-card-body">
        {employees.length === 0 ? (
          <EmptyState icon={Users} title="No staff yet" description="Add housekeeping team members above to assign tasks." />
        ) : (
          <table className="ui-table">
            <thead><tr><th>Name</th><th>Role</th><th>Phone</th>{canManageStaff && <th className="actions">Action</th>}</tr></thead>
            <tbody>
              {employees.map((e) => (
                <tr key={e.id}>
                  <td style={{ fontWeight: 600 }}>{e.full_name}</td>
                  <td><span className="status-badge status-none">{e.role}</span></td>
                  <td>{e.phone || "—"}</td>
                  {canManageStaff && (
                    <td className="actions">
                      <button type="button" className="ui-btn-sm ui-btn-ghost" onClick={() => onEdit(e)}>
                        <Pencil size={12} /> Edit
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}

export default function Housekeeping() {
  const { user } = useAuth();
  const canManageStaff = ["admin", "manager"].includes(user?.role);
  const isHousekeepingUser = user?.role === "housekeeping";
  const [tab, setTab] = useState(() => (user?.role === "housekeeping" ? "work" : "rooms"));
  const [autoAssignBusy, setAutoAssignBusy] = useState(false);
  const [houseId, setHouseId] = useState("all");
  const [serviceDate, setServiceDate] = useState(() => localDateISO());
  const [houses, setHouses] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [daily, setDaily] = useState({ date: "", counts: {}, items: [] });
  const [linen, setLinen] = useState([]);
  const [error, setError] = useState("");
  const [linenError, setLinenError] = useState("");
  const [returnModal, setReturnModal] = useState(null); // { log, qty }
  const [taskModal, setTaskModal] = useState(null); // { id, space_id, assigned_to, notes, priority, due_date, status, checklistText }
  const [linenModal, setLinenModal] = useState(null);
  const [staffModal, setStaffModal] = useState(null);
  const [deleteConfirm, setDeleteConfirm] = useState(null); // { kind: "task"|"linen", item }

  async function loadHouses() { try { setHouses((await client.get("/api/houses")).data); } catch (err) { toastError(err, "Could not load houses"); } }
  async function loadEmployees() { try { setEmployees((await client.get("/api/employees")).data); } catch (err) { toastError(err, "Could not load staff"); } }
  async function loadTasks(hid) {
    try { setTasks((await client.get("/api/housekeeping/tasks", { params: hid === "all" ? {} : { house_id: Number(hid) } })).data); } catch (err) { toastError(err, "Could not load tasks"); }
  }
  async function loadDaily(dt = serviceDate) { try { setDaily((await client.get("/api/services/daily", { params: { on_date: dt } })).data); } catch (err) { toastError(err, "Could not load daily services"); } }
  async function loadLinen() { try { setLinen((await client.get("/api/housekeeping/linen")).data); } catch (err) { toastError(err, "Could not load linen logs"); } }

  function refreshWork() { loadTasks(houseId); loadDaily(serviceDate); loadLinen(); }

  async function runAutoAssignNow() {
    setAutoAssignBusy(true);
    setError("");
    try {
      const res = await client.post("/api/housekeeping/auto-assign", null, { params: { on_date: serviceDate } });
      const d = res.data;
      if (!d.ran) {
        toastError(d.message || "Auto-assign did not run");
      } else {
        const total = (d.assigned_tasks || 0) + (d.assigned_services || 0);
        const breakdown = (d.employee_counts || []).map((c) => `${c.name} (${c.count})`).join(", ");
        toastSuccess(total > 0 ? `Assigned ${total} item(s): ${breakdown}` : "All open work is already assigned.");
      }
      refreshWork();
    } catch (err) {
      toastError(err, "Could not run auto-assign");
    } finally {
      setAutoAssignBusy(false);
    }
  }

  useEffect(() => { loadHouses(); loadEmployees(); loadLinen(); }, []);
  useEffect(() => { loadDaily(serviceDate); }, [serviceDate]);
  useEffect(() => { loadTasks(houseId); }, [houseId]);

  async function run(action, fallback) {
    setError("");
    try {
      await action();
      refreshWork();
      return true;
    } catch (err) {
      setError(errorMessage(err, fallback));
      return false;
    }
  }

  const houseOptions = [{ value: "all", label: "All properties" }, ...houses.map((h) => ({ value: String(h.id), label: h.name }))];
  const allSpaceOptions = houses.flatMap((h) => h.spaces.map((s) => ({ value: String(s.id), label: `${h.name} · ${s.name}` })));
  const employeeOptions = [{ value: "", label: "Unassigned" }, ...employees.map((e) => ({ value: String(e.id), label: e.full_name }))];
  const visibleHouses = houseId === "all" ? houses : houses.filter((h) => h.id === Number(houseId));
  const inHouse = (hid) => houseId === "all" || hid === Number(houseId);

  const unlinkedEmployee = isHousekeepingUser && employees.length > 0 && !employees.some((e) => e.user_id === user?.id);

  const rows = [
    ...tasks.map((t) => ({
      key: `task-${t.id}`, type: "task", id: t.id, house: t.house_name, room: t.space_name,
      work: (t.notes || "").includes("Daily common-area cleaning") ? "Common area cleaning" : "Room cleaning",
      sub: `Checklist ${t.checklist.filter((c) => c.done).length}/${t.checklist.length}`,
      created_at: t.created_at, completed_at: t.completed_at,
      assigned_to: t.assigned_to, assigned_name: t.assigned_name, status: t.status, open: t.status !== "done", raw: t,
    })),
    ...daily.items.filter((i) => inHouse(i.house_id)).map((i) => ({
      key: `daily-${i.id}`, type: "daily", id: i.id, house: i.house_name, room: i.space_name,
      work: i.service_type, sub: i.guest_name, date_label: i.service_date,
      assigned_to: i.assigned_to, assigned_name: i.assigned_name,
      status: i.done ? "done" : "pending", open: !i.done, raw: i,
    })),
    ...linen.filter((l) => inHouse(l.house_id)).map((l) => ({
      key: `laundry-${l.id}`, type: "laundry", id: l.id, house: l.house_name, room: l.space_name,
      work: `${l.item} × ${l.qty_sent}`, sub: l.qty_returned ? `Returned ${l.qty_returned}` : "Sent to laundry",
      created_at: l.sent_at, completed_at: l.returned_at,
      assigned_to: l.assigned_to, assigned_name: l.assigned_name,
      status: l.qty_returned >= l.qty_sent && l.qty_sent > 0 ? "done" : "pending",
      open: l.qty_returned < l.qty_sent, raw: l,
    })),
  ].sort((a, b) => Number(b.open) - Number(a.open));

  async function submitReturn(e) {
    e.preventDefault();
    if (!returnModal) return;
    const ok = await run(
      () => client.patch(`/api/housekeeping/linen/${returnModal.log.id}/return`, { qty_returned: Number(returnModal.qty) }),
      "Could not log linen return"
    );
    if (ok) {
      toastSuccess("Linen return saved");
      setReturnModal(null);
    }
  }

  async function saveTaskModal(e) {
    e.preventDefault();
    if (!taskModal) return;
    const checklist = taskModal.checklistText
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((label) => {
        const prev = (taskModal.origChecklist || []).find((c) => c.label === label);
        return { label, done: prev ? prev.done : false };
      });
    const ok = await run(
      () => client.patch(`/api/housekeeping/tasks/${taskModal.id}`, {
        space_id: Number(taskModal.space_id),
        assigned_to: taskModal.assigned_to ? Number(taskModal.assigned_to) : null,
        notes: taskModal.notes.trim() || null,
        priority: taskModal.priority || "normal",
        due_date: taskModal.due_date || null,
        status: taskModal.status,
        checklist,
      }),
      "Could not update task"
    );
    if (ok) {
      toastSuccess("Task updated");
      setTaskModal(null);
    }
  }

  async function saveLinenModal(e) {
    e.preventDefault();
    if (!linenModal) return;
    const ok = await run(
      () => client.put(`/api/housekeeping/linen/${linenModal.id}`, {
        space_id: Number(linenModal.space_id),
        item: linenModal.item.trim(),
        qty_sent: Number(linenModal.qty_sent),
        qty_returned: Number(linenModal.qty_returned || 0),
        assigned_to: linenModal.assigned_to ? Number(linenModal.assigned_to) : null,
        vendor_name: linenModal.vendor_name.trim() || null,
        cost: linenModal.cost !== "" ? Number(linenModal.cost) : null,
        notes: linenModal.notes.trim() || null,
      }),
      "Could not update linen log"
    );
    if (ok) {
      toastSuccess("Linen log updated");
      setLinenModal(null);
    }
  }

  async function saveStaffModal(e) {
    e.preventDefault();
    if (!staffModal) return;
    try {
      await client.put(`/api/employees/${staffModal.id}`, {
        full_name: staffModal.full_name.trim(),
        role: staffModal.role.trim(),
        phone: staffModal.phone.trim() || null,
      });
      setStaffModal(null);
      toastSuccess("Staff updated");
      loadEmployees();
    } catch (err) {
      setError(errorMessage(err, "Could not update staff"));
    }
  }

  async function confirmDelete() {
    if (!deleteConfirm) return;
    const { kind, item } = deleteConfirm;
    const ok = await run(
      () => client.delete(kind === "task" ? `/api/housekeeping/tasks/${item.id}` : `/api/housekeeping/linen/${item.id}`),
      "Could not delete record"
    );
    if (ok) toastSuccess(kind === "task" ? "Task deleted" : "Linen log deleted");
    setDeleteConfirm(null);
  }

  return (
    <div>
      <PageTitle title="Housekeeping">
        {canManageStaff && (
          <button type="button" className="ui-btn-ghost" disabled={autoAssignBusy} onClick={runAutoAssignNow}>
            <Users size={15} /> {autoAssignBusy ? "Assigning…" : "Auto-Assign Today"}
          </button>
        )}
        <div style={{ width: 200 }}>
          <CustomDropdown allowCustom={false} value={houseId} options={houseOptions} onChange={(v) => setHouseId(v || "all")} />
        </div>
      </PageTitle>

      <div className="tabs" role="tablist">
        {TABS.filter((t) => (isStaffApp(user?.role) ? t.key === "work" : !t.adminOnly || canManageStaff)).map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={`tab-btn${tab === t.key ? " active" : ""}`} onClick={() => setTab(t.key)}>
            {t.label}
          </button>
        ))}
      </div>

      {error && <div className="error-box">{error}</div>}

      {tab === "rooms" && (
        <RoomsTab houses={visibleHouses} tasks={tasks} onCreateTask={(spaceId) => run(() => client.post("/api/housekeeping/tasks", { space_id: spaceId }), "Could not create task")} />
      )}
      {tab === "work" && (
        <WorkTab
          rows={rows}
          employees={employees}
          isHousekeepingUser={isHousekeepingUser}
          unlinkedEmployee={unlinkedEmployee}
          serviceDate={serviceDate}
          setServiceDate={setServiceDate}
          onAssign={(row, empId) => run(async () => {
            if (row.type === "task") await client.patch(`/api/housekeeping/tasks/${row.id}`, { assigned_to: empId });
            else if (row.type === "daily") await client.patch(`/api/services/daily/${row.id}`, { assigned_to: empId });
            else await client.patch(`/api/housekeeping/linen/${row.id}/assign`, { assigned_to: empId });
          }, "Could not assign work")}
          onStatus={(row, status) => run(() => client.patch(`/api/housekeeping/tasks/${row.id}`, { status }), "Could not update task")}
          onChecklist={(row, idx) => run(() => client.patch(`/api/housekeeping/tasks/${row.id}`, { checklist: row.raw.checklist.map((c, i) => (i === idx ? { ...c, done: !c.done } : c)) }), "Could not update checklist")}
          onToggleDaily={(row) => run(() => client.patch(`/api/services/daily/${row.id}`, { done: !row.raw.done }), "Could not update service")}
          onOpenReturn={(log) => setReturnModal({ log, qty: String(Math.max(log.qty_sent - log.qty_returned, 0)) })}
          onEditTask={(t) => setTaskModal({
            id: t.id,
            space_id: String(t.space_id),
            assigned_to: t.assigned_to ? String(t.assigned_to) : "",
            notes: t.notes || "",
            priority: t.priority || "normal",
            due_date: t.due_date || "",
            status: t.status,
            origChecklist: t.checklist || [],
            checklistText: (t.checklist || []).map((c) => c.label).join("\n"),
          })}
          onDeleteTask={(t) => setDeleteConfirm({ kind: "task", item: t })}
          onEditLinen={(l) => setLinenModal({
            id: l.id,
            space_id: String(l.space_id),
            item: l.item,
            qty_sent: String(l.qty_sent),
            qty_returned: String(l.qty_returned || 0),
            assigned_to: l.assigned_to ? String(l.assigned_to) : "",
            vendor_name: l.vendor_name || "",
            cost: l.cost ?? "",
            notes: l.notes || "",
          })}
          onDeleteLinen={(l) => setDeleteConfirm({ kind: "linen", item: l })}
        />
      )}
      {tab === "linen" && (
        <LinenTab
          houses={visibleHouses}
          employees={employees}
          linen={linen.filter((l) => inHouse(l.house_id))}
          error={linenError}
          onAssignLinen={(id, empId) => run(() => client.patch(`/api/housekeeping/linen/${id}/assign`, { assigned_to: empId }), "Could not assign laundry")}
          onOpenReturn={(log) => setReturnModal({ log, qty: String(Math.max(log.qty_sent - log.qty_returned, 0)) })}
          onEditLinen={(l) => setLinenModal({
            id: l.id,
            space_id: String(l.space_id),
            item: l.item,
            qty_sent: String(l.qty_sent),
            qty_returned: String(l.qty_returned || 0),
            assigned_to: l.assigned_to ? String(l.assigned_to) : "",
            vendor_name: l.vendor_name || "",
            cost: l.cost ?? "",
            notes: l.notes || "",
          })}
          onDeleteLinen={(l) => setDeleteConfirm({ kind: "linen", item: l })}
          onSend={async (body) => {
            setLinenError("");
            try { await client.post("/api/housekeeping/linen", body); toastSuccess("Linen sent to laundry"); refreshWork(); return true; }
            catch (err) { setLinenError(errorMessage(err, "Could not send to laundry")); return false; }
          }}
        />
      )}
      {tab === "outside" && canManageStaff && <OutsideCrewTab houses={houses} />}

      {tab === "staff" && (
        <StaffTab
          employees={employees}
          canManageStaff={canManageStaff}
          onAdd={async (f) => {
            try { await client.post("/api/employees", f); toastSuccess("Staff added"); loadEmployees(); return true; }
            catch (err) { setError(errorMessage(err, "Could not add staff")); return false; }
          }}
          onEdit={(e) => setStaffModal({ id: e.id, full_name: e.full_name, role: e.role, phone: e.phone || "" })}
        />
      )}

      <Modal
        open={Boolean(returnModal)}
        onClose={() => setReturnModal(null)}
        title="Log Linen Return"
        size="narrow"
        footer={
          <>
            <button type="button" className="ui-btn-ghost" onClick={() => setReturnModal(null)}>Cancel</button>
            <button type="submit" form="linen-return-form">Save Return</button>
          </>
        }
      >
        {returnModal && (
          <form id="linen-return-form" onSubmit={submitReturn} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <p className="muted" style={{ margin: 0 }}>
              <strong>{returnModal.log.item}</strong> from {returnModal.log.space_name} ({returnModal.log.qty_sent} sent, {returnModal.log.qty_returned} already returned)
            </p>
            <div className="ui-field">
              <label>Total Quantity Returned (0 – {returnModal.log.qty_sent})</label>
              <input type="number" min="0" max={returnModal.log.qty_sent} value={returnModal.qty} onChange={(e) => setReturnModal({ ...returnModal, qty: e.target.value })} autoFocus />
            </div>
          </form>
        )}
      </Modal>

      <Modal
        open={Boolean(taskModal)}
        onClose={() => setTaskModal(null)}
        title="Edit Housekeeping Task"
        footer={
          <>
            <button type="button" className="ui-btn-ghost" onClick={() => setTaskModal(null)}>Cancel</button>
            <button type="submit" form="hk-task-form">Save Changes</button>
          </>
        }
      >
        {taskModal && (
          <form id="hk-task-form" onSubmit={saveTaskModal} className="ui-form-grid">
            <div className="ui-field">
              <label>Room / Space</label>
              <CustomDropdown allowCustom={false} value={taskModal.space_id} options={allSpaceOptions} onChange={(v) => setTaskModal({ ...taskModal, space_id: v })} />
            </div>
            <div className="ui-field">
              <label>Assigned To</label>
              <CustomDropdown allowCustom={false} value={taskModal.assigned_to} options={employeeOptions} onChange={(v) => setTaskModal({ ...taskModal, assigned_to: v || "" })} />
            </div>
            <div className="ui-field">
              <label>Status</label>
              <CustomDropdown allowCustom={false} value={taskModal.status} options={[{ value: "pending", label: "Pending" }, { value: "in_progress", label: "In Progress" }, { value: "done", label: "Done" }]} onChange={(v) => setTaskModal({ ...taskModal, status: v })} />
            </div>
            <div className="ui-field">
              <label>Priority</label>
              <CustomDropdown allowCustom={false} value={taskModal.priority} options={PRIORITY_OPTIONS} onChange={(v) => setTaskModal({ ...taskModal, priority: v })} />
            </div>
            <div className="ui-field span-2">
              <label>Due Date (optional)</label>
              <input type="date" value={taskModal.due_date} onChange={(e) => setTaskModal({ ...taskModal, due_date: e.target.value })} />
            </div>
            <div className="ui-field span-2">
              <label>Notes (leave blank to clear)</label>
              <textarea rows={2} value={taskModal.notes} onChange={(e) => setTaskModal({ ...taskModal, notes: e.target.value })} />
            </div>
            <div className="ui-field span-2">
              <label>Checklist Items (one per line)</label>
              <textarea rows={3} value={taskModal.checklistText} onChange={(e) => setTaskModal({ ...taskModal, checklistText: e.target.value })} />
            </div>
          </form>
        )}
      </Modal>

      <Modal
        open={Boolean(linenModal)}
        onClose={() => setLinenModal(null)}
        title="Edit Linen Log"
        footer={
          <>
            <button type="button" className="ui-btn-ghost" onClick={() => setLinenModal(null)}>Cancel</button>
            <button type="submit" form="hk-linen-edit-form">Save Changes</button>
          </>
        }
      >
        {linenModal && (
          <form id="hk-linen-edit-form" onSubmit={saveLinenModal} className="ui-form-grid">
            <div className="ui-field">
              <label>Room / Space</label>
              <CustomDropdown allowCustom={false} value={linenModal.space_id} options={allSpaceOptions} onChange={(v) => setLinenModal({ ...linenModal, space_id: v })} />
            </div>
            <div className="ui-field">
              <label>Item *</label>
              <input value={linenModal.item} onChange={(e) => setLinenModal({ ...linenModal, item: e.target.value })} required />
            </div>
            <div className="ui-field">
              <label>Qty Sent</label>
              <input type="number" min="1" value={linenModal.qty_sent} onChange={(e) => setLinenModal({ ...linenModal, qty_sent: e.target.value })} required />
            </div>
            <div className="ui-field">
              <label>Qty Returned</label>
              <input type="number" min="0" value={linenModal.qty_returned} onChange={(e) => setLinenModal({ ...linenModal, qty_returned: e.target.value })} />
            </div>
            <div className="ui-field">
              <label>Assigned To</label>
              <CustomDropdown allowCustom={false} value={linenModal.assigned_to} options={employeeOptions} onChange={(v) => setLinenModal({ ...linenModal, assigned_to: v || "" })} />
            </div>
            <div className="ui-field">
              <label>Vendor</label>
              <input value={linenModal.vendor_name} onChange={(e) => setLinenModal({ ...linenModal, vendor_name: e.target.value })} />
            </div>
            <div className="ui-field">
              <label>Cost</label>
              <input type="number" min="0" step="0.01" value={linenModal.cost} onChange={(e) => setLinenModal({ ...linenModal, cost: e.target.value })} />
            </div>
            <div className="ui-field">
              <label>Notes</label>
              <input value={linenModal.notes} onChange={(e) => setLinenModal({ ...linenModal, notes: e.target.value })} />
            </div>
          </form>
        )}
      </Modal>

      <Modal
        open={Boolean(staffModal)}
        onClose={() => setStaffModal(null)}
        title="Edit Staff Member"
        size="sm"
        footer={
          <>
            <button type="button" className="ui-btn-ghost" onClick={() => setStaffModal(null)}>Cancel</button>
            <button type="submit" form="hk-staff-edit-form">Save Changes</button>
          </>
        }
      >
        {staffModal && (
          <form id="hk-staff-edit-form" onSubmit={saveStaffModal} className="ui-form-grid">
            <div className="ui-field span-2">
              <label>Full Name</label>
              <input value={staffModal.full_name} onChange={(e) => setStaffModal({ ...staffModal, full_name: e.target.value })} required />
            </div>
            <div className="ui-field">
              <label>Role</label>
              <input value={staffModal.role} onChange={(e) => setStaffModal({ ...staffModal, role: e.target.value })} required />
            </div>
            <div className="ui-field">
              <label>Phone</label>
              <input value={staffModal.phone} onChange={(e) => setStaffModal({ ...staffModal, phone: e.target.value })} />
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteConfirm)}
        title={deleteConfirm?.kind === "task" ? "Delete Task" : "Delete Linen Log"}
        message={deleteConfirm?.kind === "task"
          ? `Delete cleaning task for "${deleteConfirm.item.space_name}"?`
          : `Delete linen record for "${deleteConfirm?.item?.item}"?`}
        confirmLabel="Delete"
        danger
        onConfirm={confirmDelete}
        onCancel={() => setDeleteConfirm(null)}
      />
    </div>
  );
}
