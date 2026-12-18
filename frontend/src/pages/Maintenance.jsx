import { useEffect, useState } from "react";
import client from "../api/client";
import CustomDropdown from "../components/CustomDropdown";
import CalendarPicker from "../components/CalendarPicker";
import StatusBadge from "../components/StatusBadge";
import PageTitle from "../components/PageTitle";
import useEscapeKey from "../hooks/useEscapeKey";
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

function emptyAssetForm() {
  return {
    space_id: "", name: "", purchase_date: "", purchase_price: "", vendor_name: "",
    warranty_until: "", warranty_number: "", serial_number: "", notes: "",
  };
}

function emptyRequestForm() {
  return { space_id: "", asset_id: "", issue: "", assigned_to: "", vendor_name: "" };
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

// "all" means every house; the list endpoints return all houses when no house_id is sent.
function houseParams(houseId) {
  return houseId === "all" ? {} : { house_id: Number(houseId) };
}

function WarrantyBadge({ asset }) {
  const ws = warrantyStatus(asset);
  return <span className={`warranty-badge warranty-${ws.kind}`}>{ws.label}</span>;
}

function AssetModal({ mode, form, setForm, areaOptions, nameOptions, error, saving, onClose, onSubmit }) {
  useEscapeKey(onClose, true);
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-box form-modal maint-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{mode === "edit" ? "Edit asset" : "Add asset"}</h3>
          <div className="modal-header-actions">
            <button type="button" className="secondary-btn" onClick={onClose}>Close</button>
          </div>
        </div>
        {error && <div className="error-box">{error}</div>}
        <form className="modal-form" onSubmit={onSubmit}>
          <label>Area / space *
            <CustomDropdown allowCustom={false} placeholder="Select room/space"
              value={form.space_id || null} options={areaOptions}
              onChange={(v) => setForm({ ...form, space_id: v })} />
          </label>
          <label>Asset name *
            <CustomDropdown placeholder="Choose or type an asset name"
              value={form.name || null} options={nameOptions}
              onChange={(v) => setForm({ ...form, name: v })} />
          </label>
          <label>Purchase date
            <CalendarPicker placeholder="Pick a date" value={form.purchase_date}
              onChange={(v) => setForm({ ...form, purchase_date: v })} />
          </label>
          <label>Purchase price (₹)
            <input type="number" min="0" step="0.01" placeholder="e.g. 25000" value={form.purchase_price}
              onChange={(e) => setForm({ ...form, purchase_price: e.target.value })} />
          </label>
          <label>Vendor / shop name
            <input placeholder="Where it was purchased" value={form.vendor_name}
              onChange={(e) => setForm({ ...form, vendor_name: e.target.value })} />
          </label>
          <label>Serial / model number
            <input placeholder="Equipment serial or model no." value={form.serial_number}
              onChange={(e) => setForm({ ...form, serial_number: e.target.value })} />
          </label>
          <label>Warranty until
            <CalendarPicker placeholder="Pick a date" value={form.warranty_until}
              onChange={(v) => setForm({ ...form, warranty_until: v })} />
          </label>
          <label>Warranty number / claim ID
            <input placeholder="For warranty claims" value={form.warranty_number}
              onChange={(e) => setForm({ ...form, warranty_number: e.target.value })} />
          </label>
          <label className="modal-form-full">Notes
            <input placeholder="Optional" value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </label>
          <div className="modal-form-full modal-actions">
            <button type="button" className="secondary-btn" onClick={onClose}>Cancel</button>
            <button type="submit" disabled={saving}>{mode === "edit" ? "Save changes" : "Add asset"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

function AssetRegisterTab({ areaOptions, assets, assetNameOptions, reloadAssets, showHouse }) {
  const [modal, setModal] = useState(null); // "add" | "edit" | null
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyAssetForm());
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
    const body = {
      space_id: Number(form.space_id),
      name: form.name.trim(),
      purchase_date: form.purchase_date || null,
      purchase_price: form.purchase_price ? Number(form.purchase_price) : null,
      vendor_name: form.vendor_name.trim() || null,
      warranty_until: form.warranty_until || null,
      warranty_number: form.warranty_number.trim() || null,
      serial_number: form.serial_number.trim() || null,
      notes: form.notes.trim() || null,
    };
    setSaving(true);
    try {
      if (editingId) {
        await client.put(`/api/maintenance/assets/${editingId}`, body);
      } else {
        await client.post("/api/maintenance/assets", body);
      }
      setModal(null);
      reloadAssets();
    } catch (err) {
      setError(errorMessage(err, "Could not save asset"));
    } finally {
      setSaving(false);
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
            <tr key={a.id}>
              <td>{showHouse ? `${a.house_name} · ${a.space_name}` : a.space_name}</td>
              <td>
                {a.name}
                {a.notes && <div className="maint-note">{a.notes}</div>}
              </td>
              <td>{a.purchase_date || "-"}</td>
              <td className="num">{a.purchase_price != null ? money(a.purchase_price) : "—"}</td>
              <td>{a.vendor_name || "-"}</td>
              <td><WarrantyBadge asset={a} /></td>
              <td>{a.serial_number || "-"}</td>
              <td className="staff-actions">
                <button type="button" className="secondary-btn row-btn" onClick={() => openEdit(a)}>Edit</button>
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

      {modal && (
        <AssetModal mode={modal} form={form} setForm={setForm} areaOptions={areaOptions}
          nameOptions={assetNameOptions} error={error} saving={saving}
          onClose={() => setModal(null)} onSubmit={saveAsset} />
      )}
    </section>
  );
}

function RequestModal({ form, setForm, areaOptions, assetOptions, employeeOptions, error, saving, onClose, onSubmit }) {
  useEscapeKey(onClose, true);
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-box form-modal maint-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Report an issue</h3>
          <div className="modal-header-actions">
            <button type="button" className="secondary-btn" onClick={onClose}>Close</button>
          </div>
        </div>
        {error && <div className="error-box">{error}</div>}
        <form className="modal-form" onSubmit={onSubmit}>
          <label>Area / space *
            <CustomDropdown allowCustom={false} placeholder="Select area"
              value={form.space_id || null} options={areaOptions}
              onChange={(v) => setForm({ ...form, space_id: v, asset_id: "" })} />
          </label>
          <label>Asset *
            <CustomDropdown allowCustom={false}
              placeholder={form.space_id ? "Select asset" : "Select an area first"}
              value={form.asset_id || null} options={assetOptions}
              onChange={(v) => setForm({ ...form, asset_id: v })} />
          </label>
          {form.space_id && assetOptions.length === 0 && (
            <p className="muted modal-form-full maint-hint">No assets registered in this area yet. Add one in the Register tab first.</p>
          )}
          <label className="modal-form-full">Issue *
            <input placeholder="e.g. AC not cooling" value={form.issue}
              onChange={(e) => setForm({ ...form, issue: e.target.value })} />
          </label>
          <label>Assign to staff
            <CustomDropdown allowCustom={false} placeholder="Unassigned"
              value={form.assigned_to || null} options={employeeOptions}
              onChange={(v) => setForm({ ...form, assigned_to: v })} />
          </label>
          <label>Or vendor name
            <input placeholder="Outside vendor, if any" value={form.vendor_name}
              onChange={(e) => setForm({ ...form, vendor_name: e.target.value })} />
          </label>
          <div className="modal-form-full modal-actions">
            <button type="button" className="secondary-btn" onClick={onClose}>Cancel</button>
            <button type="submit" disabled={saving}>Report issue</button>
          </div>
        </form>
      </div>
    </div>
  );
}

function ReportIssuesTab({ areaOptions, assets, employeeOptions, requests, reloadRequests, showHouse }) {
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState(emptyRequestForm());
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  const assetOptions = assets
    .filter((a) => String(a.space_id) === String(form.space_id))
    .map((a) => ({ value: String(a.id), label: a.name }));

  function openReport() {
    setError("");
    setForm(emptyRequestForm());
    setModal(true);
  }

  async function saveRequest(e) {
    e.preventDefault();
    setError("");
    if (!form.space_id || !form.asset_id || !form.issue.trim()) {
      setError("Choose the area and asset, and describe the issue");
      return;
    }
    setSaving(true);
    try {
      await client.post("/api/maintenance/requests", {
        space_id: Number(form.space_id),
        asset_id: Number(form.asset_id),
        issue: form.issue.trim(),
        assigned_to: form.assigned_to ? Number(form.assigned_to) : null,
        vendor_name: form.vendor_name.trim() || null,
      });
      setModal(false);
      reloadRequests();
    } catch (err) {
      setError(errorMessage(err, "Could not report the issue"));
    } finally {
      setSaving(false);
    }
  }

  async function setStatus(id, status) {
    await client.patch(`/api/maintenance/requests/${id}`, { status });
    reloadRequests();
  }

  async function assignRequest(id, employeeId) {
    await client.patch(`/api/maintenance/requests/${id}`, { assigned_to: employeeId ? Number(employeeId) : null });
    reloadRequests();
  }

  const query = search.trim().toLowerCase();
  const filtered = requests.filter((r) => {
    if (statusFilter !== "all" && r.status !== statusFilter) return false;
    if (!query) return true;
    return [r.issue, r.space_name, r.asset_name, r.vendor_name, r.assigned_name]
      .some((v) => (v || "").toLowerCase().includes(query));
  });

  return (
    <section className="card">
      <div className="inv-card-head">
        <h3>Maintenance requests <span className="muted">({filtered.length === requests.length ? requests.length : `${filtered.length} of ${requests.length}`})</span></h3>
        <button type="button" onClick={openReport}>+ Report issue</button>
      </div>

      <div className="staff-toolbar">
        <input className="staff-search" placeholder="Search issue, area, asset, staff or vendor..."
          value={search} onChange={(e) => setSearch(e.target.value)} />
        <CustomDropdown allowCustom={false} value={statusFilter} options={REQUEST_STATUS_OPTIONS}
          onChange={(v) => setStatusFilter(v)} />
      </div>

      <div className="scroll-card-body">
      <table className="staff-table">
        <thead>
          <tr>
            <th>Reported</th><th>Area</th><th>Asset</th><th>Issue</th><th>Status</th><th>Assigned to</th><th></th>
          </tr>
        </thead>
        <tbody>
          {filtered.map((r) => (
            <tr key={r.id}>
              <td>{new Date(r.created_at).toLocaleString()}</td>
              <td>{showHouse ? `${r.house_name} · ${r.space_name}` : r.space_name}</td>
              <td>{r.asset_name || "-"}</td>
              <td>{r.issue}</td>
              <td><StatusBadge status={r.status} /></td>
              <td>
                <CustomDropdown allowCustom={false} placeholder="Unassigned"
                  value={r.assigned_to ? String(r.assigned_to) : null} options={employeeOptions}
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
              </td>
            </tr>
          ))}
          {filtered.length === 0 && (
            <tr><td colSpan={7} className="muted">
              {requests.length === 0 ? "No maintenance requests yet for this house." : "No requests match your search or filter."}
            </td></tr>
          )}
        </tbody>
      </table>
      </div>

      {modal && (
        <RequestModal form={form} setForm={setForm} areaOptions={areaOptions} assetOptions={assetOptions}
          employeeOptions={employeeOptions} error={error} saving={saving}
          onClose={() => setModal(false)} onSubmit={saveRequest} />
      )}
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
    const res = await client.get("/api/maintenance/requests", { params: houseParams(id) });
    setRequests(res.data);
  }

  async function loadAssets(id) {
    const res = await client.get("/api/maintenance/assets", { params: houseParams(id) });
    setAssets(res.data);
  }

  useEffect(() => {
    loadHouses().catch((err) => setError(errorMessage(err, "Could not load houses")));
    loadEmployees().catch(() => {});
  }, []);

  useEffect(() => {
    if (houseId) {
      loadRequests(houseId).catch((err) => setError(errorMessage(err, "Could not load requests")));
      loadAssets(houseId).catch((err) => setError(errorMessage(err, "Could not load assets")));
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
  const employeeOptions = employees.map((e) => ({ value: String(e.id), label: e.full_name }));
  const assetNameOptions = [...new Set([...PRESET_ASSET_NAMES, ...assets.map((a) => a.name).filter(Boolean)])];

  return (
    <div>
      <PageTitle title="Maintenance">
        <div className="maint-house">
          <span className="muted">House</span>
          <CustomDropdown allowCustom={false} value={houseId} options={houseOptions}
            onChange={(v) => setHouseId(v)} />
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
          requests={requests} reloadRequests={() => loadRequests(houseId)} reloadAssets={() => loadAssets(houseId)} />
      )}
    </div>
  );
}
