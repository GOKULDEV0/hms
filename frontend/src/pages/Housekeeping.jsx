import { Fragment, useEffect, useState } from "react";
import {
  CheckCircle2,
  ClipboardList,
  Plus,
  Search,
  Sparkles,
  Shirt,
  Users,
} from "lucide-react";
import client from "../api/client";
import StatusBadge from "../components/StatusBadge";
import CustomDropdown from "../components/CustomDropdown";
import PageTitle from "../components/PageTitle";
import Modal from "../components/Modal";
import EmptyState from "../components/EmptyState";
import { statusLabel } from "../utils/format";
import { errorMessage } from "../utils/errors";

const TABS = [
  { key: "rooms", label: "Room Board" },
  { key: "work", label: "Work List" },
  { key: "linen", label: "Linen & Laundry" },
  { key: "staff", label: "Staff" },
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

function WorkTab({ rows, employees, onAssign, onStatus, onChecklist, onToggleDaily, onOpenReturn }) {
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [stateFilter, setStateFilter] = useState("all");
  const [openTaskId, setOpenTaskId] = useState(null);

  const employeeOptions = employees.map((e) => ({ value: String(e.id), label: e.full_name }));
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
          <div style={{ width: 160 }}>
            <CustomDropdown allowCustom={false} value={typeFilter} options={TYPE_OPTIONS} onChange={(v) => setTypeFilter(v || "all")} />
          </div>
          <div style={{ width: 145 }}>
            <CustomDropdown allowCustom={false} value={stateFilter} options={STATE_OPTIONS} onChange={(v) => setStateFilter(v || "all")} />
          </div>
        </div>
        <div className="ui-toolbar-right">
          <span className="ui-card-count">{openCount} open · {rows.length - openCount} done</span>
        </div>
      </div>

      <div className="ui-card-body">
        {filtered.length === 0 ? (
          <EmptyState icon={ClipboardList} title="No housekeeping work" description="Queue cleaning tasks in Room Board or send linen to laundry." />
        ) : (
          <table className="ui-table">
            <thead>
              <tr><th>Room</th><th>Task</th><th>Assigned To</th><th>Status</th><th className="actions">Actions</th></tr>
            </thead>
            <tbody>
              {filtered.map((r) => {
                const isTask = r.type === "task";
                const expanded = isTask && openTaskId === r.id;
                return (
                  <Fragment key={r.key}>
                    <tr>
                      <td>
                        <strong>{r.room}</strong>
                        <div className="muted" style={{ fontSize: 12 }}>{r.house}</div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 500 }}>{r.work}</div>
                        <div className="muted" style={{ fontSize: 12 }}>{TYPE_LABEL[r.type]}{r.sub ? ` · ${r.sub}` : ""}</div>
                      </td>
                      <td style={{ width: 210 }}>
                        <CustomDropdown
                          allowCustom={false}
                          placeholder="Unassigned"
                          value={r.assigned_to ? String(r.assigned_to) : null}
                          options={employeeOptions}
                          onChange={(v) => onAssign(r, v ? Number(v) : null)}
                        />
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
                          {isTask && (
                            <button type="button" className="ui-btn-sm ui-btn-ghost" onClick={() => setOpenTaskId(expanded ? null : r.id)}>
                              {expanded ? "Hide" : "Checklist"}
                            </button>
                          )}
                          {r.type === "daily" && (
                            <button type="button" className="ui-btn-sm ui-btn-ghost" onClick={() => onToggleDaily(r)}>
                              {r.raw.done ? "Undo" : "Mark done"}
                            </button>
                          )}
                          {r.type === "laundry" && r.open && (
                            <button type="button" className="ui-btn-sm" onClick={() => onOpenReturn(r.raw)}>Return</button>
                          )}
                        </div>
                      </td>
                    </tr>
                    {expanded && (
                      <tr>
                        <td colSpan={5} style={{ background: "var(--bg-subtle)", padding: "12px 16px" }}>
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

function LinenTab({ houses, linen, onSend, onOpenReturn, error }) {
  const [form, setForm] = useState({ space_id: "", item: "", qty_sent: "" });
  const [search, setSearch] = useState("");
  const roomOptions = houses.flatMap((h) =>
    h.spaces.filter((s) => s.kind === "room").map((s) => ({ value: String(s.id), label: `${h.name} · ${s.name}` }))
  );
  const query = search.trim().toLowerCase();
  const filtered = linen.filter((l) => !query || [l.house_name, l.space_name, l.item].some((v) => (v || "").toLowerCase().includes(query)));

  async function send(e) {
    e.preventDefault();
    if (!form.space_id || !form.item.trim() || !form.qty_sent) return;
    const ok = await onSend({ space_id: Number(form.space_id), item: form.item.trim(), qty_sent: Number(form.qty_sent) });
    if (ok) setForm({ space_id: "", item: "", qty_sent: "" });
  }

  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: 12, overflow: "hidden" }}>
      <section className="ui-card" style={{ flexShrink: 0, padding: 14 }}>
        <form onSubmit={send} style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
          <div className="ui-field" style={{ width: 220 }}>
            <label>Room</label>
            <CustomDropdown allowCustom={false} placeholder="Select room" value={form.space_id || null} options={roomOptions} onChange={(v) => setForm({ ...form, space_id: v || "" })} />
          </div>
          <div className="ui-field" style={{ flex: 1, minWidth: 160 }}>
            <label>Linen Item</label>
            <input placeholder="e.g. Bedsheet, Towel" value={form.item} onChange={(e) => setForm({ ...form, item: e.target.value })} />
          </div>
          <div className="ui-field" style={{ width: 110 }}>
            <label>Qty Sent</label>
            <input placeholder="Qty" type="number" min="1" value={form.qty_sent} onChange={(e) => setForm({ ...form, qty_sent: e.target.value })} />
          </div>
          <button type="submit" style={{ height: 37 }}>Send to Laundry</button>
        </form>
        {error && <div className="error-box" style={{ marginTop: 10 }}>{error}</div>}
      </section>

      <section className="ui-card ui-card-fill">
        <div className="ui-toolbar">
          <div className="ui-toolbar-left">
            <div className="ui-search-wrap">
              <span className="ui-search-icon"><Search size={15} /></span>
              <input placeholder="Search room or linen item…" value={search} onChange={(e) => setSearch(e.target.value)} />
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
                <tr><th>Room</th><th>Item</th><th className="num">Sent</th><th className="num">Returned</th><th>Sent On</th><th>Assigned</th><th className="actions">Action</th></tr>
              </thead>
              <tbody>
                {filtered.map((l) => (
                  <tr key={l.id}>
                    <td><strong>{l.space_name || "—"}</strong><div className="muted" style={{ fontSize: 12 }}>{l.house_name}</div></td>
                    <td>{l.item}</td>
                    <td className="num">{l.qty_sent}</td>
                    <td className="num" style={{ fontWeight: 700, color: l.qty_returned < l.qty_sent ? "var(--warning-fg)" : "var(--success-fg)" }}>{l.qty_returned}</td>
                    <td className="muted" style={{ fontSize: 12.5 }}>{new Date(l.sent_at).toLocaleDateString()}</td>
                    <td>{l.assigned_name || "Unassigned"}</td>
                    <td className="actions">
                      {l.qty_returned < l.qty_sent ? (
                        <button type="button" className="ui-btn-sm" onClick={() => onOpenReturn(l)}>Log Return</button>
                      ) : (
                        <StatusBadge status="done" />
                      )}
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

function StaffTab({ employees, onAdd }) {
  const [form, setForm] = useState({ full_name: "", role: "housekeeping", phone: "" });
  async function add(e) {
    e.preventDefault();
    if (!form.full_name.trim()) return;
    if (await onAdd(form)) setForm({ full_name: "", role: "housekeeping", phone: "" });
  }
  return (
    <section className="ui-card ui-card-fill">
      <div className="ui-toolbar">
        <form onSubmit={add} style={{ display: "flex", gap: 10, flexWrap: "wrap", width: "100%", alignItems: "flex-end" }}>
          <div className="ui-field" style={{ flex: 1, minWidth: 180 }}><label>Full Name</label><input placeholder="Staff name" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} /></div>
          <div className="ui-field" style={{ width: 180 }}><label>Role</label><input value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} /></div>
          <div className="ui-field" style={{ width: 180 }}><label>Phone</label><input placeholder="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
          <button type="submit" style={{ height: 37 }}><Plus size={14} /> Add Staff</button>
        </form>
      </div>
      <div className="ui-card-body">
        {employees.length === 0 ? (
          <EmptyState icon={Users} title="No staff yet" description="Add housekeeping team members above to assign tasks." />
        ) : (
          <table className="ui-table">
            <thead><tr><th>Name</th><th>Role</th><th>Phone</th></tr></thead>
            <tbody>
              {employees.map((e) => (
                <tr key={e.id}><td style={{ fontWeight: 600 }}>{e.full_name}</td><td><span className="status-badge status-none">{e.role}</span></td><td>{e.phone || "—"}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}

export default function Housekeeping() {
  const [tab, setTab] = useState("rooms");
  const [houseId, setHouseId] = useState("all");
  const [houses, setHouses] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [daily, setDaily] = useState({ date: "", counts: {}, items: [] });
  const [linen, setLinen] = useState([]);
  const [error, setError] = useState("");
  const [linenError, setLinenError] = useState("");
  const [returnModal, setReturnModal] = useState(null); // { log, qty }

  async function loadHouses() { try { setHouses((await client.get("/api/houses")).data); } catch { /* toast */ } }
  async function loadEmployees() { try { setEmployees((await client.get("/api/employees")).data); } catch { /* toast */ } }
  async function loadTasks(hid) {
    try { setTasks((await client.get("/api/housekeeping/tasks", { params: hid === "all" ? {} : { house_id: Number(hid) } })).data); } catch { /* toast */ }
  }
  async function loadDaily() { try { setDaily((await client.get("/api/services/daily")).data); } catch { /* toast */ } }
  async function loadLinen() { try { setLinen((await client.get("/api/housekeeping/linen")).data); } catch { /* toast */ } }

  function refreshWork() { loadTasks(houseId); loadDaily(); loadLinen(); }

  useEffect(() => { loadHouses(); loadEmployees(); loadDaily(); loadLinen(); }, []);
  useEffect(() => { loadTasks(houseId); }, [houseId]);

  async function run(action, fallback) {
    setError("");
    try { await action(); } catch (err) { setError(errorMessage(err, fallback)); }
    refreshWork();
  }

  const houseOptions = [{ value: "all", label: "All properties" }, ...houses.map((h) => ({ value: String(h.id), label: h.name }))];
  const visibleHouses = houseId === "all" ? houses : houses.filter((h) => h.id === Number(houseId));
  const inHouse = (hid) => houseId === "all" || hid === Number(houseId);

  const rows = [
    ...tasks.map((t) => ({
      key: `task-${t.id}`, type: "task", id: t.id, house: t.house_name, room: t.space_name,
      work: "Room cleaning", sub: `Checklist ${t.checklist.filter((c) => c.done).length}/${t.checklist.length}`,
      assigned_to: t.assigned_to, assigned_name: t.assigned_name, status: t.status, open: t.status !== "done", raw: t,
    })),
    ...daily.items.filter((i) => inHouse(i.house_id)).map((i) => ({
      key: `daily-${i.id}`, type: "daily", id: i.id, house: i.house_name, room: i.space_name,
      work: i.service_type, sub: i.guest_name, assigned_to: i.assigned_to, assigned_name: i.assigned_name,
      status: i.done ? "done" : "pending", open: !i.done, raw: i,
    })),
    ...linen.filter((l) => inHouse(l.house_id)).map((l) => ({
      key: `laundry-${l.id}`, type: "laundry", id: l.id, house: l.house_name, room: l.space_name,
      work: `${l.item} × ${l.qty_sent}`, sub: l.qty_returned ? `Returned ${l.qty_returned}` : "Sent to laundry",
      assigned_to: l.assigned_to, assigned_name: l.assigned_name,
      status: l.qty_returned >= l.qty_sent && l.qty_sent > 0 ? "done" : "pending",
      open: l.qty_returned < l.qty_sent, raw: l,
    })),
  ].sort((a, b) => Number(b.open) - Number(a.open));

  async function submitReturn(e) {
    e.preventDefault();
    if (!returnModal) return;
    await run(
      () => client.patch(`/api/housekeeping/linen/${returnModal.log.id}/return`, { qty_returned: Number(returnModal.qty) }),
      "Could not log linen return"
    );
    setReturnModal(null);
  }

  return (
    <div>
      <PageTitle title="Housekeeping">
        <div style={{ width: 200 }}>
          <CustomDropdown allowCustom={false} value={houseId} options={houseOptions} onChange={(v) => setHouseId(v || "all")} />
        </div>
      </PageTitle>

      <div className="tabs" role="tablist">
        {TABS.map((t) => (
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
          onAssign={(row, empId) => run(async () => {
            if (row.type === "task") await client.patch(`/api/housekeeping/tasks/${row.id}`, { assigned_to: empId });
            else if (row.type === "daily") await client.patch(`/api/services/daily/${row.id}`, { assigned_to: empId });
            else await client.patch(`/api/housekeeping/linen/${row.id}/assign`, { assigned_to: empId });
          }, "Could not assign work")}
          onStatus={(row, status) => run(() => client.patch(`/api/housekeeping/tasks/${row.id}`, { status }), "Could not update task")}
          onChecklist={(row, idx) => run(() => client.patch(`/api/housekeeping/tasks/${row.id}`, { checklist: row.raw.checklist.map((c, i) => (i === idx ? { ...c, done: !c.done } : c)) }), "Could not update checklist")}
          onToggleDaily={(row) => run(() => client.patch(`/api/services/daily/${row.id}`, { done: !row.raw.done }), "Could not update service")}
          onOpenReturn={(log) => setReturnModal({ log, qty: String(log.qty_sent) })}
        />
      )}
      {tab === "linen" && (
        <LinenTab
          houses={visibleHouses}
          linen={linen.filter((l) => inHouse(l.house_id))}
          error={linenError}
          onOpenReturn={(log) => setReturnModal({ log, qty: String(log.qty_sent) })}
          onSend={async (body) => {
            setLinenError("");
            try { await client.post("/api/housekeeping/linen", body); refreshWork(); return true; }
            catch (err) { setLinenError(errorMessage(err, "Could not send to laundry")); return false; }
          }}
        />
      )}
      {tab === "staff" && (
        <StaffTab
          employees={employees}
          onAdd={async (f) => {
            try { await client.post("/api/employees", f); loadEmployees(); return true; }
            catch (err) { setError(errorMessage(err, "Could not add staff")); return false; }
          }}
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
              <strong>{returnModal.log.item}</strong> from {returnModal.log.space_name} ({returnModal.log.qty_sent} sent)
            </p>
            <div className="ui-field">
              <label>Quantity Returned (0 – {returnModal.log.qty_sent})</label>
              <input
                type="number"
                min="0"
                max={returnModal.log.qty_sent}
                value={returnModal.qty}
                onChange={(e) => setReturnModal({ ...returnModal, qty: e.target.value })}
                autoFocus
              />
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
