import { Fragment, useEffect, useState } from "react";
import client from "../api/client";
import StatusBadge from "../components/StatusBadge";
import CustomDropdown from "../components/CustomDropdown";
import PageTitle from "../components/PageTitle";
import { errorMessage } from "../utils/errors";

const TABS = [
  { key: "work", label: "Work list" },
  { key: "rooms", label: "Rooms" },
  { key: "linen", label: "Linen & laundry" },
  { key: "staff", label: "Staff" },
];

const TYPE_OPTIONS = [
  { value: "all", label: "All work" },
  { value: "task", label: "Room cleaning" },
  { value: "daily", label: "Daily services" },
  { value: "laundry", label: "Laundry" },
];

const STATE_OPTIONS = [
  { value: "all", label: "All" },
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

function WorkTab({ rows, employees, onAssign, onStatus, onChecklist, onToggleDaily, onReturn }) {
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
    <section className="card">
      <div className="inv-card-head">
        <h3>All work <span className="muted">({openCount} open · {rows.length - openCount} done)</span></h3>
      </div>

      <div className="staff-toolbar">
        <input className="staff-search" placeholder="Search house, room, work or staff..."
          value={search} onChange={(e) => setSearch(e.target.value)} />
        <CustomDropdown allowCustom={false} value={typeFilter} options={TYPE_OPTIONS}
          onChange={(v) => setTypeFilter(v || "all")} />
        <CustomDropdown allowCustom={false} value={stateFilter} options={STATE_OPTIONS}
          onChange={(v) => setStateFilter(v || "all")} />
      </div>

      <div className="scroll-card-body">
        <table className="staff-table">
          <thead>
            <tr><th>Room</th><th>Work</th><th>Assigned to</th><th>Status</th><th></th></tr>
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
                      <div className="muted">{r.house}</div>
                    </td>
                    <td>
                      {r.work}
                      <div className="muted">{TYPE_LABEL[r.type]}{r.sub ? ` · ${r.sub}` : ""}</div>
                    </td>
                    <td>
                      <CustomDropdown allowCustom={false} placeholder="Unassigned"
                        value={r.assigned_to ? String(r.assigned_to) : null} options={employeeOptions}
                        onChange={(v) => onAssign(r, v ? Number(v) : null)} />
                    </td>
                    <td><StatusBadge status={r.status} /></td>
                    <td className="staff-actions">
                      {isTask && r.status === "pending" && (
                        <button type="button" className="secondary-btn row-btn" onClick={() => onStatus(r, "in_progress")}>Start</button>
                      )}
                      {isTask && r.status === "in_progress" && (
                        <button type="button" className="secondary-btn row-btn" onClick={() => onStatus(r, "done")}>Mark done</button>
                      )}
                      {isTask && (
                        <button type="button" className={`secondary-btn row-btn${expanded ? " is-open" : ""}`}
                          onClick={() => setOpenTaskId(expanded ? null : r.id)}>
                          Checklist {expanded ? "▴" : "▾"}
                        </button>
                      )}
                      {r.type === "daily" && (
                        <button type="button" className="secondary-btn row-btn" onClick={() => onToggleDaily(r)}>
                          {r.raw.done ? "Undo" : "Mark done"}
                        </button>
                      )}
                      {r.type === "laundry" && r.open && (
                        <button type="button" className="secondary-btn row-btn" onClick={() => onReturn(r)}>Mark returned</button>
                      )}
                    </td>
                  </tr>
                  {expanded && (
                    <tr key={`${r.key}-checklist`} className="staff-detail-row">
                      <td colSpan={5}>
                        <div className="hk-checklist">
                          {r.raw.checklist.map((c, i) => (
                            <label key={i} className="room-check">
                              <input type="checkbox" checked={c.done} onChange={() => onChecklist(r, i)} />
                              {c.label}
                            </label>
                          ))}
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {filtered.length === 0 && (
              <tr><td colSpan={5} className="muted">
                {rows.length === 0 ? "No work yet. Create room tasks in the Rooms tab, or send linen to laundry." : "No work matches your search or filter."}
              </td></tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function RoomsTab({ houses, tasks, onCreateTask }) {
  return (
    <>
      {houses.map((h) => {
        const rooms = h.spaces.filter((s) => s.kind === "room");
        return (
          <section className="card" key={h.id}>
            <h3>{h.name} <span className="muted">({rooms.length} rooms)</span></h3>
            <div className="room-board">
              {rooms.map((r) => {
                const status = roomTaskStatus(tasks, r.id);
                return (
                  <div key={r.id} className={`room-tile hk-${status}`}>
                    {r.name}<br /><small>{status}</small><br />
                    {status === "clean" && (
                      <button className="link-btn" onClick={() => onCreateTask(r.id)}>Create task</button>
                    )}
                  </div>
                );
              })}
              {rooms.length === 0 && <p className="muted">No rooms in this house.</p>}
            </div>
          </section>
        );
      })}
      {houses.length === 0 && <section className="card"><p className="muted">No houses yet.</p></section>}
    </>
  );
}

function LinenTab({ houses, linen, onSend, onReturn, error }) {
  const [form, setForm] = useState({ space_id: "", item: "", qty_sent: "" });
  const [search, setSearch] = useState("");

  const roomOptions = houses.flatMap((h) =>
    h.spaces.filter((s) => s.kind === "room").map((s) => ({ value: String(s.id), label: `${h.name} · ${s.name}` })));
  const query = search.trim().toLowerCase();
  const filtered = linen.filter((l) => {
    if (!query) return true;
    return [l.house_name, l.space_name, l.item].some((v) => (v || "").toLowerCase().includes(query));
  });

  async function send(e) {
    e.preventDefault();
    if (!form.space_id || !form.item.trim() || !form.qty_sent) return;
    const ok = await onSend({ space_id: Number(form.space_id), item: form.item.trim(), qty_sent: Number(form.qty_sent) });
    if (ok) setForm({ space_id: "", item: "", qty_sent: "" });
  }

  return (
    <>
      <section className="card">
        <div className="inv-card-head">
          <h3>Send linen to laundry</h3>
        </div>
        <form className="inline-form" onSubmit={send}>
          <CustomDropdown allowCustom={false} placeholder="Select room" value={form.space_id || null}
            options={roomOptions} onChange={(v) => setForm({ ...form, space_id: v || "" })} />
          <input placeholder="Item (e.g. bedsheet)" value={form.item}
            onChange={(e) => setForm({ ...form, item: e.target.value })} />
          <input placeholder="Qty sent" type="number" min="1" value={form.qty_sent}
            onChange={(e) => setForm({ ...form, qty_sent: e.target.value })} />
          <button type="submit">Send to laundry</button>
        </form>
        {error && <div className="error-box">{error}</div>}
      </section>

      <section className="card">
        <div className="inv-card-head">
          <h3>Laundry log <span className="muted">({filtered.length === linen.length ? linen.length : `${filtered.length} of ${linen.length}`})</span></h3>
        </div>
        <div className="staff-toolbar">
          <input className="staff-search" placeholder="Search house, room or item..."
            value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div className="scroll-card-body">
          <table className="staff-table">
            <thead>
              <tr><th>Room</th><th>Item</th><th className="num">Sent</th><th className="num">Returned</th><th>Sent on</th><th>Assigned to</th><th></th></tr>
            </thead>
            <tbody>
              {filtered.map((l) => (
                <tr key={l.id}>
                  <td><strong>{l.space_name || "-"}</strong><div className="muted">{l.house_name}</div></td>
                  <td>{l.item}</td>
                  <td className="num">{l.qty_sent}</td>
                  <td className="num">{l.qty_returned}</td>
                  <td>{new Date(l.sent_at).toLocaleDateString()}</td>
                  <td>{l.assigned_name || "Unassigned"}</td>
                  <td className="staff-actions">
                    {!l.returned_at && (
                      <button type="button" className="secondary-btn row-btn" onClick={() => onReturn(l)}>Mark returned</button>
                    )}
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr><td colSpan={7} className="muted">
                  {linen.length === 0 ? "Nothing sent to laundry yet." : "No laundry matches your search."}
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function StaffTab({ employees, onAdd }) {
  const [form, setForm] = useState({ full_name: "", role: "housekeeping", phone: "" });

  async function add(e) {
    e.preventDefault();
    if (!form.full_name.trim()) return;
    const ok = await onAdd(form);
    if (ok) setForm({ full_name: "", role: "housekeeping", phone: "" });
  }

  return (
    <section className="card">
      <div className="inv-card-head">
        <h3>Add staff (for task assignment)</h3>
      </div>
      <form className="inline-form" onSubmit={add}>
        <input placeholder="Full name" value={form.full_name}
          onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
        <input placeholder="Role (e.g. housekeeping)" value={form.role}
          onChange={(e) => setForm({ ...form, role: e.target.value })} />
        <input placeholder="Phone" value={form.phone}
          onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        <button type="submit">Add</button>
      </form>
      <div className="muted">{employees.length} staff on file: {employees.map((e) => e.full_name).join(", ") || "none yet"}</div>
    </section>
  );
}

export default function Housekeeping() {
  const [tab, setTab] = useState("work");
  const [houseId, setHouseId] = useState("all");
  const [houses, setHouses] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [daily, setDaily] = useState({ date: "", counts: {}, items: [] });
  const [linen, setLinen] = useState([]);
  const [error, setError] = useState("");
  const [linenError, setLinenError] = useState("");

  async function loadHouses() {
    const res = await client.get("/api/houses");
    setHouses(res.data);
  }

  async function loadEmployees() {
    const res = await client.get("/api/employees");
    setEmployees(res.data);
  }

  async function loadTasks(hid) {
    const res = await client.get("/api/housekeeping/tasks", {
      params: hid === "all" ? {} : { house_id: Number(hid) },
    });
    setTasks(res.data);
  }

  async function loadDaily() {
    const res = await client.get("/api/services/daily");
    setDaily(res.data);
  }

  async function loadLinen() {
    const res = await client.get("/api/housekeeping/linen");
    setLinen(res.data);
  }

  function refreshWork() {
    loadTasks(houseId);
    loadDaily();
    loadLinen();
  }

  useEffect(() => { loadHouses(); loadEmployees(); loadDaily(); loadLinen(); }, []);
  useEffect(() => { loadTasks(houseId); }, [houseId]);

  // Runs one change, shows any error, then reloads the lists.
  async function run(action, fallback) {
    setError("");
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err, fallback));
    }
    refreshWork();
  }

  const houseOptions = [{ value: "all", label: "All houses" }, ...houses.map((h) => ({ value: String(h.id), label: h.name }))];
  const visibleHouses = houseId === "all" ? houses : houses.filter((h) => h.id === Number(houseId));
  const inHouse = (hid) => houseId === "all" || hid === Number(houseId);

  const rows = [
    ...tasks.map((t) => ({
      key: `task-${t.id}`, type: "task", id: t.id,
      house: t.house_name, room: t.space_name, work: "Room cleaning",
      sub: `Checklist ${t.checklist.filter((c) => c.done).length}/${t.checklist.length}`,
      assigned_to: t.assigned_to, assigned_name: t.assigned_name,
      status: t.status, open: t.status !== "done", raw: t,
    })),
    ...daily.items.filter((i) => inHouse(i.house_id)).map((i) => ({
      key: `daily-${i.id}`, type: "daily", id: i.id,
      house: i.house_name, room: i.space_name, work: i.service_type,
      sub: i.guest_name,
      assigned_to: i.assigned_to, assigned_name: i.assigned_name,
      status: i.done ? "done" : "pending", open: !i.done, raw: i,
    })),
    ...linen.filter((l) => inHouse(l.house_id)).map((l) => ({
      key: `laundry-${l.id}`, type: "laundry", id: l.id,
      house: l.house_name, room: l.space_name, work: `${l.item} × ${l.qty_sent}`,
      sub: l.qty_returned ? `Returned ${l.qty_returned}` : "Sent to laundry",
      assigned_to: l.assigned_to, assigned_name: l.assigned_name,
      status: l.returned_at ? "done" : "pending", open: !l.returned_at, raw: l,
    })),
  ].sort((a, b) => Number(b.open) - Number(a.open));

  function assignWork(row, empId) {
    const body = { assigned_to: empId };
    return run(async () => {
      if (row.type === "task") await client.patch(`/api/housekeeping/tasks/${row.id}`, body);
      else if (row.type === "daily") await client.patch(`/api/services/daily/${row.id}`, body);
      else await client.patch(`/api/housekeeping/linen/${row.id}/assign`, body);
    }, "Could not assign this work");
  }

  function setTaskStatus(row, status) {
    return run(() => client.patch(`/api/housekeeping/tasks/${row.id}`, { status }), "Could not update the task");
  }

  function toggleChecklist(row, index) {
    const checklist = row.raw.checklist.map((c, i) => (i === index ? { ...c, done: !c.done } : c));
    return run(() => client.patch(`/api/housekeeping/tasks/${row.id}`, { checklist }), "Could not update the checklist");
  }

  function toggleDaily(row) {
    return run(() => client.patch(`/api/services/daily/${row.id}`, { done: !row.raw.done }), "Could not update the service");
  }

  function returnLinen(row) {
    return run(() => client.patch(`/api/housekeeping/linen/${row.id}/return`, { qty_returned: row.raw.qty_sent }), "Could not mark as returned");
  }

  function createTask(spaceId) {
    return run(() => client.post("/api/housekeeping/tasks", { space_id: spaceId }), "Could not create the task");
  }

  async function sendLinen(body) {
    setLinenError("");
    try {
      await client.post("/api/housekeeping/linen", body);
      refreshWork();
      return true;
    } catch (err) {
      setLinenError(errorMessage(err, "Could not send to laundry"));
      return false;
    }
  }

  async function addStaff(form) {
    setError("");
    try {
      await client.post("/api/employees", form);
      loadEmployees();
      return true;
    } catch (err) {
      setError(errorMessage(err, "Could not add staff"));
      return false;
    }
  }

  return (
    <div>
      <PageTitle title="Housekeeping">
        <div className="maint-house">
          <span className="muted">House</span>
          <CustomDropdown allowCustom={false} value={houseId} options={houseOptions}
            onChange={(v) => setHouseId(v || "all")} />
        </div>
      </PageTitle>

      <div className="tab-bar" role="tablist">
        {TABS.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key}
            className={`tab-btn${tab === t.key ? " active" : ""}`} onClick={() => setTab(t.key)}>
            {t.label}
          </button>
        ))}
      </div>

      {error && <div className="error-box">{error}</div>}

      {tab === "work" && (
        <WorkTab rows={rows} employees={employees} onAssign={assignWork} onStatus={setTaskStatus}
          onChecklist={toggleChecklist} onToggleDaily={toggleDaily} onReturn={returnLinen} />
      )}
      {tab === "rooms" && (
        <RoomsTab houses={visibleHouses} tasks={tasks} onCreateTask={createTask} />
      )}
      {tab === "linen" && (
        <LinenTab houses={visibleHouses} linen={linen.filter((l) => inHouse(l.house_id))}
          onSend={sendLinen} onReturn={returnLinen} error={linenError} />
      )}
      {tab === "staff" && <StaffTab employees={employees} onAdd={addStaff} />}
    </div>
  );
}
