import { useEffect, useState } from "react";
import { Pencil, RotateCcw, Trash2 } from "lucide-react";
import client from "../api/client";
import CustomDropdown from "../components/CustomDropdown";
import CalendarPicker from "../components/CalendarPicker";
import StatusBadge from "../components/StatusBadge";
import PageTitle from "../components/PageTitle";
import Modal from "../components/Modal";
import ConfirmDialog from "../components/ConfirmDialog";
import { toastError, toastSuccess } from "../components/ErrorToast";
import { errorMessage } from "../utils/errors";
import { localDateISO, money } from "../utils/format";

const PRESET_ASSET_NAMES = [
  "AC Unit", "Geyser / Water Heater", "Refrigerator", "Television",
  "Washing Machine", "Generator", "Water Pump", "Inverter / UPS",
  "Ceiling Fan", "Furniture",
];

const TABS = [
  { key: "register", label: "Register" },
  { key: "report", label: "Report Issues" },
];

const REQUEST_STATUS_OPTIONS = [
  { value: "all", label: "All statuses" },
  { value: "reported", label: "Reported" },
  { value: "in_progress", label: "In progress" },
  { value: "resolved", label: "Resolved" },
];

const PRIORITY_OPTIONS = [
  { value: "low", label: "Low" },
  { value: "normal", label: "Normal" },
  { value: "high", label: "High" },
  { value: "urgent", label: "Urgent" },
];

function emptyAssetForm() {
  return {
    space_id: "", name: "", purchase_date: "", purchase_price: "", vendor_name: "",
    warranty_until: "", warranty_number: "", serial_number: "", notes: "", is_active: true,
  };
}

const PRESET_ISSUE_CATEGORIES = [
  "General", "Plumbing", "Electrical", "AC / Cooling",
  "Carpentry / Furniture", "Painting / Civil", "Pest Control",
  "Internet / TV", "Appliance",
];

function emptyRequestForm() {
  return {
    space_id: "", asset_id: "", category: "General", issue: "", assigned_to: "", vendor_name: "",
    priority: "normal", status: "reported", repair_cost: "", resolution_notes: "",
  };
}

function warrantyStatus(asset) {
  if (!asset.warranty_until) return { label: "No warranty info", kind: "none" };
  const today = localDateISO();
  if (asset.warranty_until >= today) {
    return {
      label: `Under warranty until ${asset.warranty_until}${asset.warranty_number ? ` (claim #: ${asset.warranty_number})` : ""}`,
      kind: "active",
    };
  }
  return { label: `Warranty expired ${asset.warranty_until}`, kind: "expired" };
}

function houseParams(houseId) {
  return houseId === "all" ? {} : { house_id: Number(houseId) };
}

function WarrantyBadge({ asset }) {
  const ws = warrantyStatus(asset);
  return <span className={`warranty-badge warranty-${ws.kind}`}>{ws.label}</span>;
}

function AssetRegisterTab({ areaOptions, assets, assetNameOptions, reloadAssets, showHouse }) {
  const [modal, setModal] = useState(null); // "add" | "edit" | null
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyAssetForm());
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [areaFilter, setAreaFilter] = useState("");

  function openAdd() {
    setError("");
    setEditingId(null);
    setForm(emptyAssetForm());
    setModal("add");
  }

  function openEdit(a) {
    setError("");
    setEditingId(a.id);
    setForm({
      space_id: String(a.space_id),
      name: a.name,
      purchase_date: a.purchase_date || "",
      purchase_price: a.purchase_price != null ? String(a.purchase_price) : "",
      vendor_name: a.vendor_name || "",
      warranty_until: a.warranty_until || "",
      warranty_number: a.warranty_number || "",
      serial_number: a.serial_number || "",
      notes: a.notes || "",
      is_active: a.is_active !== false,
    });
    setModal("edit");
  }

  async function saveAsset(e) {
    e.preventDefault();
    setError("");
    if (!form.space_id || !form.name.trim()) {
      setError("Choose the area and enter the asset name");
      return;
    }
    if (form.purchase_date && form.warranty_until && form.warranty_until < form.purchase_date) {
      setError("Warranty end date cannot be before purchase date");
      return;
    }
    const body = {
      space_id: Number(form.space_id),
      name: form.name.trim(),
      purchase_date: form.purchase_date || null,
      purchase_price: form.purchase_price !== "" ? Number(form.purchase_price) : null,
      vendor_name: form.vendor_name.trim() || null,
      warranty_until: form.warranty_until || null,
      warranty_number: form.warranty_number.trim() || null,
      serial_number: form.serial_number.trim() || null,
      notes: form.notes.trim() || null,
      is_active: Boolean(form.is_active),
    };
    setSaving(true);
    try {
      if (editingId) {
        await client.put(`/api/maintenance/assets/${editingId}`, body);
        toastSuccess("Asset updated");
      } else {
        await client.post("/api/maintenance/assets", body);
        toastSuccess("Asset added");
      }
      setModal(null);
      await reloadAssets();
    } catch (err) {
      setError(errorMessage(err, "Could not save asset"));
    } finally {
      setSaving(false);
    }
  }

  async function confirmDeleteAsset() {
    if (!deleteTarget) return;
    try {
      const res = await client.delete(`/api/maintenance/assets/${deleteTarget.id}`);
      toastSuccess(res.data?.archived ? res.data.detail : "Asset deleted");
      setDeleteTarget(null);
      await reloadAssets();
    } catch (err) {
      toastError(err, "Could not delete asset");
      setDeleteTarget(null);
    }
  }

  const query = search.trim().toLowerCase();
  const filtered = assets.filter((a) => {
    if (areaFilter && String(a.space_id) !== areaFilter) return false;
    if (!query) return true;
    return [a.name, a.space_name, a.vendor_name, a.serial_number].some((v) => (v || "").toLowerCase().includes(query));
  });

  return (
    <section className="card">
      <div className="inv-card-head">
        <h3>Asset / equipment register <span className="muted">({filtered.length === assets.length ? assets.length : `${filtered.length} of ${assets.length}`})</span></h3>
        <button type="button" onClick={openAdd}>+ Add asset</button>
      </div>

      <div className="staff-toolbar">
        <input className="staff-search" placeholder="Search asset, area, vendor or serial..."
          value={search} onChange={(e) => setSearch(e.target.value)} />
        <CustomDropdown allowCustom={false} placeholder="All areas"
          value={areaFilter || null} options={[{ value: "", label: "All areas" }, ...areaOptions]}
          onChange={(v) => setAreaFilter(v || "")} />
      </div>

      <div className="scroll-card-body">
        <table className="staff-table">
          <thead>
            <tr>
              <th>Area</th><th>Asset</th><th>Purchased</th><th className="num">Price</th><th>Vendor</th>
              <th>Warranty</th><th>Serial #</th><th></th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((a) => (
              <tr key={a.id} style={a.is_active === false ? { opacity: 0.55 } : undefined}>
                <td>{showHouse ? `${a.house_name} · ${a.space_name}` : a.space_name}</td>
                <td>
                  {a.name}{a.is_active === false ? " (retired)" : ""}
                  {a.notes && <div className="maint-note">{a.notes}</div>}
                </td>
                <td>{a.purchase_date || "-"}</td>
                <td className="num">{a.purchase_price != null ? money(a.purchase_price) : "—"}</td>
                <td>{a.vendor_name || "-"}</td>
                <td><WarrantyBadge asset={a} /></td>
                <td>{a.serial_number || "-"}</td>
                <td className="staff-actions">
                  <button type="button" className="secondary-btn row-btn" onClick={() => openEdit(a)}>
                    <Pencil size={12} /> Edit
                  </button>
                  <button type="button" className="secondary-btn row-btn" style={{ color: "var(--danger-solid)" }} onClick={() => setDeleteTarget(a)} title="Delete / retire">
                    <Trash2 size={12} />
                  </button>
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr><td colSpan={8} className="muted">
                {assets.length === 0 ? "No assets registered yet. Click “+ Add asset” to add one." : "No assets match your search or filter."}
              </td></tr>
            )}
          </tbody>
        </table>
      </div>

      <Modal
        open={Boolean(modal)}
        onClose={() => setModal(null)}
        title={modal === "edit" ? "Edit Asset" : "Add Asset"}
        size="wide"
        footer={
          <>
            <button type="button" className="ui-btn-ghost" onClick={() => setModal(null)}>Cancel</button>
            <button type="submit" form="asset-modal-form" disabled={saving}>{modal === "edit" ? "Save Changes" : "Add Asset"}</button>
          </>
        }
      >
        <form id="asset-modal-form" onSubmit={saveAsset} className="ui-form-grid">
          {error && <div className="error-box full">{error}</div>}
          <div className="ui-field">
            <label>Area / Space *</label>
            <CustomDropdown allowCustom={false} placeholder="Select room/space" value={form.space_id || null} options={areaOptions} onChange={(v) => setForm({ ...form, space_id: v })} />
          </div>
          <div className="ui-field">
            <label>Asset Name *</label>
            <CustomDropdown placeholder="Choose or type an asset name" value={form.name || null} options={assetNameOptions} onChange={(v) => setForm({ ...form, name: v })} />
          </div>
          <div className="ui-field">
            <label>Purchase Date</label>
            <CalendarPicker placeholder="Pick a date" value={form.purchase_date} onChange={(v) => setForm({ ...form, purchase_date: v })} />
          </div>
          <div className="ui-field">
            <label>Purchase Price (₹)</label>
            <input type="number" min="0" step="0.01" placeholder="e.g. 25000" value={form.purchase_price} onChange={(e) => setForm({ ...form, purchase_price: e.target.value })} />
          </div>
          <div className="ui-field">
            <label>Vendor / Shop Name</label>
            <input placeholder="Where it was purchased" value={form.vendor_name} onChange={(e) => setForm({ ...form, vendor_name: e.target.value })} />
          </div>
          <div className="ui-field">
            <label>Serial / Model Number</label>
            <input placeholder="Equipment serial or model no." value={form.serial_number} onChange={(e) => setForm({ ...form, serial_number: e.target.value })} />
          </div>
          <div className="ui-field">
            <label>Warranty Until</label>
            <CalendarPicker placeholder="Pick a date" value={form.warranty_until} onChange={(v) => setForm({ ...form, warranty_until: v })} />
          </div>
          <div className="ui-field">
            <label>Warranty Number / Claim ID</label>
            <input placeholder="For warranty claims" value={form.warranty_number} onChange={(e) => setForm({ ...form, warranty_number: e.target.value })} />
          </div>
          <div className="ui-field span-2">
            <label>Notes</label>
            <input placeholder="Optional" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </div>
          {modal === "edit" && (
            <div className="ui-field span-2">
              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                <input type="checkbox" checked={form.is_active !== false} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} style={{ width: "auto" }} />
                Active in register
              </label>
            </div>
          )}
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete / Retire Asset"
        message={`Delete "${deleteTarget?.name}"? Assets with linked maintenance history will be retired instead.`}
        confirmLabel="Delete"
        danger
        onConfirm={confirmDeleteAsset}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}

function ReportIssuesTab({ areaOptions, assets, employeeOptions, requests, reloadRequests, showHouse }) {
  const [modal, setModal] = useState(null); // "add" | "edit" | null
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyRequestForm());
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");

  const categoryOptions = [...new Set([...PRESET_ISSUE_CATEGORIES, ...requests.map((r) => r.category).filter(Boolean)])];

  const assetOptions = [
    { value: "", label: "None — non-asset issue (Plumbing, Electrical, etc.)" },
    ...assets
      .filter((a) => String(a.space_id) === String(form.space_id))
      .map((a) => ({ value: String(a.id), label: a.name })),
  ];

  function openReport() {
    setError("");
    setEditingId(null);
    setForm(emptyRequestForm());
    setModal("add");
  }

  function openEdit(r) {
    setError("");
    setEditingId(r.id);
    setForm({
      space_id: String(r.space_id),
      asset_id: r.asset_id ? String(r.asset_id) : "",
      category: r.category || "General",
      issue: r.issue,
      assigned_to: r.assigned_to ? String(r.assigned_to) : "",
      vendor_name: r.vendor_name || "",
      priority: r.priority || "normal",
      status: r.status,
      repair_cost: r.repair_cost != null ? String(r.repair_cost) : "",
      resolution_notes: r.resolution_notes || "",
    });
    setModal("edit");
  }

  async function saveRequest(e) {
    e.preventDefault();
    setError("");
    if (!form.space_id || !form.issue.trim()) {
      setError("Choose the area and describe the issue");
      return;
    }
    if (form.repair_cost !== "" && Number(form.repair_cost) < 0) {
      setError("Repair / issue cost cannot be negative");
      return;
    }
    setSaving(true);
    try {
      if (editingId) {
        await client.patch(`/api/maintenance/requests/${editingId}`, {
          space_id: Number(form.space_id),
          asset_id: form.asset_id ? Number(form.asset_id) : null,
          category: (form.category || "General").trim() || "General",
          issue: form.issue.trim(),
          assigned_to: form.assigned_to ? Number(form.assigned_to) : null,
          vendor_name: form.vendor_name.trim() || null,
          priority: form.priority || "normal",
          status: form.status,
          repair_cost: form.repair_cost !== "" ? Number(form.repair_cost) : null,
          resolution_notes: form.resolution_notes.trim() || null,
        });
        toastSuccess("Request updated");
      } else {
        await client.post("/api/maintenance/requests", {
          space_id: Number(form.space_id),
          asset_id: form.asset_id ? Number(form.asset_id) : null,
          category: (form.category || "General").trim() || "General",
          issue: form.issue.trim(),
          assigned_to: form.assigned_to ? Number(form.assigned_to) : null,
          vendor_name: form.vendor_name.trim() || null,
          priority: form.priority || "normal",
          repair_cost: form.repair_cost !== "" ? Number(form.repair_cost) : null,
        });
        toastSuccess("Issue reported");
      }
      setModal(null);
      await reloadRequests();
    } catch (err) {
      setError(errorMessage(err, "Could not save the issue"));
    } finally {
      setSaving(false);
    }
  }

  async function setStatus(id, status) {
    try {
      await client.patch(`/api/maintenance/requests/${id}`, { status });
      await reloadRequests();
    } catch (err) {
      toastError(err, "Could not update status");
    }
  }

  async function assignRequest(id, employeeId) {
    try {
      await client.patch(`/api/maintenance/requests/${id}`, { assigned_to: employeeId ? Number(employeeId) : null });
      await reloadRequests();
    } catch (err) {
      toastError(err, "Could not assign request");
    }
  }

  async function confirmDeleteRequest() {
    if (!deleteTarget) return;
    try {
      await client.delete(`/api/maintenance/requests/${deleteTarget.id}`);
      toastSuccess("Request deleted");
      setDeleteTarget(null);
      await reloadRequests();
    } catch (err) {
      toastError(err, "Could not delete request");
      setDeleteTarget(null);
    }
  }

  const query = search.trim().toLowerCase();
  const filtered = requests.filter((r) => {
    if (statusFilter !== "all" && r.status !== statusFilter) return false;
    if (categoryFilter !== "all" && (r.category || "General") !== categoryFilter) return false;
    if (!query) return true;
    return [r.issue, r.category, r.space_name, r.asset_name, r.vendor_name, r.assigned_name, r.priority]
      .some((v) => (v || "").toLowerCase().includes(query));
  });

  return (
    <section className="card">
      <div className="inv-card-head">
        <h3>Maintenance requests <span className="muted">({filtered.length === requests.length ? requests.length : `${filtered.length} of ${requests.length}`})</span></h3>
        <button type="button" onClick={openReport}>+ Report issue</button>
      </div>

      <div className="staff-toolbar">
        <input className="staff-search" placeholder="Search issue, category, area, asset, staff or vendor..."
          value={search} onChange={(e) => setSearch(e.target.value)} />
        <CustomDropdown allowCustom={false} value={categoryFilter}
          options={[{ value: "all", label: "All categories" }, ...categoryOptions.map((c) => ({ value: c, label: c }))]}
          onChange={(v) => setCategoryFilter(v || "all")} />
        <CustomDropdown allowCustom={false} value={statusFilter} options={REQUEST_STATUS_OPTIONS}
          onChange={(v) => setStatusFilter(v)} />
      </div>

      <div className="scroll-card-body">
        <table className="staff-table">
          <thead>
            <tr>
              <th>Date &amp; Time</th><th>Area</th><th>Category / Asset</th><th>Issue</th><th className="num">Cost</th><th>Status</th><th>Assigned to</th><th></th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((r) => (
              <tr key={r.id}>
                <td className="muted" style={{ fontSize: 12.5, whiteSpace: "nowrap" }}>
                  {new Date(r.created_at).toLocaleString("en-IN")}
                  {r.resolved_at && <div style={{ fontSize: 11, color: "var(--success-fg)" }}>Done: {new Date(r.resolved_at).toLocaleString("en-IN")}</div>}
                </td>
                <td>{showHouse ? `${r.house_name} · ${r.space_name}` : r.space_name}</td>
                <td>
                  <span className="role-chip">{r.category || "General"}</span>
                  <div className="maint-note">{r.asset_name || "Non-asset issue"}</div>
                </td>
                <td>
                  {r.issue}
                  {r.priority && r.priority !== "normal" && <span className="status-badge status-pending" style={{ marginLeft: 6, fontSize: 10 }}>{r.priority}</span>}
                  {r.resolution_notes && <div className="maint-note">{r.resolution_notes}</div>}
                </td>
                <td className="num" style={{ fontWeight: 600 }}>{r.repair_cost != null ? money(r.repair_cost) : "—"}</td>
                <td><StatusBadge status={r.status} /></td>
                <td>
                  <CustomDropdown allowCustom={false} placeholder="Unassigned"
                    value={r.assigned_to ? String(r.assigned_to) : ""} options={employeeOptions}
                    onChange={(v) => assignRequest(r.id, v)} />
                  {r.vendor_name && <div className="maint-note">Vendor: {r.vendor_name}</div>}
                </td>
                <td className="staff-actions">
                  {r.status === "reported" && (
                    <button type="button" className="secondary-btn row-btn" onClick={() => setStatus(r.id, "in_progress")}>Start</button>
                  )}
                  {r.status === "in_progress" && (
                    <button type="button" className="secondary-btn row-btn" onClick={() => setStatus(r.id, "resolved")}>Resolve</button>
                  )}
                  {r.status === "resolved" && (
                    <button type="button" className="secondary-btn row-btn" onClick={() => setStatus(r.id, "reported")} title="Reopen">
                      <RotateCcw size={12} /> Reopen
                    </button>
                  )}
                  <button type="button" className="secondary-btn row-btn" onClick={() => openEdit(r)} title="Edit">
                    <Pencil size={12} />
                  </button>
                  <button type="button" className="secondary-btn row-btn" style={{ color: "var(--danger-solid)" }} onClick={() => setDeleteTarget(r)} title="Delete">
                    <Trash2 size={12} />
                  </button>
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr><td colSpan={8} className="muted">
                {requests.length === 0 ? "No maintenance requests yet for this house." : "No requests match your search or filter."}
              </td></tr>
            )}
          </tbody>
        </table>
      </div>

      <Modal
        open={Boolean(modal)}
        onClose={() => setModal(null)}
        title={modal === "edit" ? "Edit Maintenance Request" : "Report an Issue"}
        size="wide"
        footer={
          <>
            <button type="button" className="ui-btn-ghost" onClick={() => setModal(null)}>Cancel</button>
            <button type="submit" form="maint-req-form" disabled={saving}>{modal === "edit" ? "Save Changes" : "Report Issue"}</button>
          </>
        }
      >
        <form id="maint-req-form" onSubmit={saveRequest} className="ui-form-grid">
          {error && <div className="error-box full">{error}</div>}
          <div className="ui-field">
            <label>Area / Space *</label>
            <CustomDropdown allowCustom={false} placeholder="Select area" value={form.space_id || null} options={areaOptions} onChange={(v) => setForm({ ...form, space_id: v, asset_id: "" })} />
          </div>
          <div className="ui-field">
            <label>Issue Category</label>
            <CustomDropdown allowCustom placeholder="Select or type category (e.g. Plumbing)" value={form.category || "General"} options={categoryOptions} onChange={(v) => setForm({ ...form, category: v || "General" })} />
          </div>
          <div className="ui-field span-2">
            <label>Linked Asset (Optional — leave blank for Plumbing, Electrical, Painting, etc.)</label>
            <CustomDropdown allowCustom={false} placeholder={form.space_id ? "None — non-asset issue" : "Select an area first (optional)"} value={form.asset_id} options={assetOptions} onChange={(v) => setForm({ ...form, asset_id: v || "" })} />
          </div>
          <div className="ui-field span-2">
            <label>Issue Description *</label>
            <input placeholder="e.g. Bathroom pipe leaking, switchboard sparked, AC not cooling" value={form.issue} onChange={(e) => setForm({ ...form, issue: e.target.value })} />
          </div>
          <div className="ui-field">
            <label>Priority</label>
            <CustomDropdown allowCustom={false} value={form.priority} options={PRIORITY_OPTIONS} onChange={(v) => setForm({ ...form, priority: v })} />
          </div>
          <div className="ui-field">
            <label>Repair / Issue Cost (₹)</label>
            <input type="number" min="0" step="0.01" placeholder="Optional amount" value={form.repair_cost} onChange={(e) => setForm({ ...form, repair_cost: e.target.value })} />
          </div>
          <div className="ui-field">
            <label>Assign to Staff</label>
            <CustomDropdown allowCustom={false} placeholder="Unassigned" value={form.assigned_to} options={employeeOptions} onChange={(v) => setForm({ ...form, assigned_to: v || "" })} />
          </div>
          <div className="ui-field">
            <label>Vendor Name (optional)</label>
            <input placeholder="Plumber / Electrician / Vendor" value={form.vendor_name} onChange={(e) => setForm({ ...form, vendor_name: e.target.value })} />
          </div>
          {modal === "edit" && (
            <>
              <div className="ui-field">
                <label>Status</label>
                <CustomDropdown allowCustom={false} value={form.status} options={REQUEST_STATUS_OPTIONS.filter((o) => o.value !== "all")} onChange={(v) => setForm({ ...form, status: v })} />
              </div>
              <div className="ui-field span-2">
                <label>Resolution Notes</label>
                <textarea rows={2} value={form.resolution_notes} onChange={(e) => setForm({ ...form, resolution_notes: e.target.value })} />
              </div>
            </>
          )}
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Maintenance Request"
        message={`Delete request "${deleteTarget?.issue}"?`}
        confirmLabel="Delete"
        danger
        onConfirm={confirmDeleteRequest}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}

export default function Maintenance() {
  const [houses, setHouses] = useState([]);
  const [houseId, setHouseId] = useState("all");
  const [employees, setEmployees] = useState([]);
  const [requests, setRequests] = useState([]);
  const [assets, setAssets] = useState([]);
  const [tab, setTab] = useState("register");
  const [error, setError] = useState("");

  async function loadHouses() {
    const res = await client.get("/api/houses");
    setHouses(res.data);
  }
  async function loadEmployees() {
    const res = await client.get("/api/employees");
    setEmployees(res.data);
  }
  async function loadRequests(id) {
    try {
      const res = await client.get("/api/maintenance/requests", { params: houseParams(id) });
      setRequests(res.data);
    } catch (err) {
      setError(errorMessage(err, "Could not load requests"));
    }
  }
  async function loadAssets(id) {
    try {
      const res = await client.get("/api/maintenance/assets", { params: houseParams(id) });
      setAssets(res.data);
    } catch (err) {
      setError(errorMessage(err, "Could not load assets"));
    }
  }

  useEffect(() => {
    loadHouses().catch((err) => setError(errorMessage(err, "Could not load houses")));
    loadEmployees().catch(() => {});
  }, []);

  useEffect(() => {
    if (houseId) {
      loadRequests(houseId);
      loadAssets(houseId);
    }
  }, [houseId]);

  const isAll = houseId === "all";
  const currentHouse = isAll ? null : houses.find((h) => String(h.id) === String(houseId));
  const areaOptions = isAll
    ? houses.flatMap((h) => h.spaces.map((s) => ({ value: String(s.id), label: `${h.name} · ${s.name}` })))
    : (currentHouse?.spaces || []).map((s) => ({ value: String(s.id), label: s.name }));
  const houseOptions = [
    { value: "all", label: "All houses" },
    ...houses.map((h) => ({ value: String(h.id), label: h.name })),
  ];
  const employeeOptions = [{ value: "", label: "Unassigned" }, ...employees.map((e) => ({ value: String(e.id), label: e.full_name }))];
  const assetNameOptions = [...new Set([...PRESET_ASSET_NAMES, ...assets.map((a) => a.name).filter(Boolean)])];

  return (
    <div>
      <PageTitle title="Maintenance">
        <div className="maint-house">
          <span className="muted">House</span>
          <CustomDropdown allowCustom={false} value={houseId} options={houseOptions} onChange={(v) => setHouseId(v)} />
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

      {tab === "register" && (
        <AssetRegisterTab areaOptions={areaOptions} assets={assets} assetNameOptions={assetNameOptions} showHouse={isAll}
          reloadAssets={() => loadAssets(houseId)} />
      )}
      {tab === "report" && (
        <ReportIssuesTab areaOptions={areaOptions} assets={assets} employeeOptions={employeeOptions} showHouse={isAll}
          requests={requests} reloadRequests={() => loadRequests(houseId)} />
      )}
    </div>
  );
}
