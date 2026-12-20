import { useEffect, useState } from "react";
import {
  Briefcase,
  Download,
  Pencil,
  Percent,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import client from "../api/client";
import { useAuth } from "../context/AuthContext";
import PageTitle from "../components/PageTitle";
import StatusBadge from "../components/StatusBadge";
import CustomDropdown from "../components/CustomDropdown";
import Modal from "../components/Modal";
import ConfirmDialog from "../components/ConfirmDialog";
import EmptyState from "../components/EmptyState";
import { toastError, toastSuccess } from "../components/ErrorToast";
import { localDateISO, money } from "../utils/format";
import { errorMessage } from "../utils/errors";

const EMPTY_FORM = {
  name: "", address: "", phone: "", email: "", gstin: "",
  contact_name: "", contact_designation: "", contact_phone: "", contact_email: "",
  credit_limit: "", payment_due_days: "", default_discount_percent: "", notes: "",
};

function formFromCompany(c) {
  return {
    name: c.name || "", address: c.address || "", phone: c.phone || "", email: c.email || "",
    gstin: c.gstin || "", contact_name: c.contact_name || "", contact_designation: c.contact_designation || "",
    contact_phone: c.contact_phone || "", contact_email: c.contact_email || "",
    credit_limit: c.credit_limit ?? "", payment_due_days: c.payment_due_days ?? "",
    default_discount_percent: c.default_discount_percent ?? "", notes: c.notes || "",
  };
}

function moneyOrDash(n) {
  return n === null || n === undefined ? "—" : money(n);
}

function initialsOf(name) {
  return (name || "C").split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
}

export default function Companies() {
  const { user } = useAuth();
  const canWrite = ["admin", "manager"].includes(user?.role);
  const [companies, setCompanies] = useState([]);
  const [houses, setHouses] = useState([]);
  const [guests, setGuests] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [bills, setBills] = useState([]);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const [showAdd, setShowAdd] = useState(false);
  const [activeTile, setActiveTile] = useState(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [rateForm, setRateForm] = useState({ house_id: "", discount_percent: "" });
  const [editingRate, setEditingRate] = useState(null); // { id, house_id, house_name, discount_percent }
  const [confirmRateDelete, setConfirmRateDelete] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [modalError, setModalError] = useState("");

  async function loadCompanies() {
    try { setCompanies((await client.get("/api/companies")).data); } catch (err) { toastError(err, "Could not load companies"); }
  }
  async function loadHouses() {
    try { setHouses((await client.get("/api/houses")).data); } catch (err) { toastError(err, "Could not load houses"); }
  }
  async function loadGuests() {
    try { setGuests((await client.get("/api/guests")).data); } catch (err) { toastError(err, "Could not load guests"); }
  }
  async function loadBookings() {
    try { setBookings((await client.get("/api/bookings")).data); } catch (err) { toastError(err, "Could not load bookings"); }
  }
  async function loadBills() {
    try { setBills((await client.get("/api/bills")).data); } catch (err) { toastError(err, "Could not load bills"); }
  }

  useEffect(() => {
    loadCompanies(); loadHouses(); loadGuests(); loadBookings(); loadBills();
  }, []);

  useEffect(() => {
    if (selectedId === null && companies.length > 0) setSelectedId(companies[0].id);
  }, [companies, selectedId]);

  const billByBooking = Object.fromEntries(bills.map((b) => [b.booking_id, b]));

  function guestsOf(companyId) {
    return guests.filter((g) => g.company_id === companyId);
  }

  function statsFor(companyId) {
    const ids = new Set(guestsOf(companyId).map((g) => g.id));
    const stays = bookings.filter((b) => ids.has(b.guest_id) && b.status !== "cancelled");
    const billed = stays.reduce((sum, b) => sum + (billByBooking[b.id]?.total_amount || 0), 0);
    const due = stays.reduce((sum, b) => sum + (billByBooking[b.id]?.balance_due || 0), 0);
    return { guests: ids.size, stays: stays.length, billed, due };
  }

  const selected = companies.find((c) => c.id === selectedId) || null;
  const selectedStats = selected ? statsFor(selected.id) : null;
  const selectedGuests = selected ? guestsOf(selected.id) : [];
  const selectedStays = selected
    ? bookings.filter((b) => selectedGuests.some((g) => g.id === b.guest_id) && b.status !== "cancelled")
      .sort((a, b) => (a.check_in_date < b.check_in_date ? 1 : -1))
    : [];
  const staysToShow = activeTile === "due"
    ? selectedStays.filter((b) => (billByBooking[b.id]?.balance_due || 0) > 0)
    : activeTile === "billed"
      ? selectedStays.filter((b) => billByBooking[b.id])
      : selectedStays;

  const q = search.trim().toLowerCase();
  const filteredCompanies = companies.filter((c) => !q || [c.name, c.gstin, c.contact_name, c.phone]
    .some((v) => (v || "").toLowerCase().includes(q)));

  function buildPayload() {
    return {
      ...form,
      name: form.name.trim(),
      credit_limit: form.credit_limit === "" ? null : Number(form.credit_limit),
      payment_due_days: form.payment_due_days === "" ? null : Number(form.payment_due_days),
      default_discount_percent: Number(form.default_discount_percent) || 0,
    };
  }

  async function saveCompany(e, isEdit) {
    e.preventDefault();
    const setErr = isEdit ? setError : setModalError;
    setErr("");
    if (!form.name.trim()) return setErr("Enter the company name");
    try {
      if (isEdit) {
        await client.put(`/api/companies/${selected.id}`, buildPayload());
        setEditing(false);
        toastSuccess("Company updated");
        await loadCompanies();
      } else {
        const res = await client.post("/api/companies", buildPayload());
        setShowAdd(false);
        toastSuccess("Company created");
        await loadCompanies();
        setSelectedId(res.data.id);
      }
    } catch (err) {
      setErr(errorMessage(err, "Could not save company"));
    }
  }

  async function performDelete() {
    if (!selected) return;
    setBusy(true);
    setError("");
    try {
      await client.delete(`/api/companies/${selected.id}`);
      setConfirmDelete(false);
      setSelectedId(null);
      await loadCompanies();
    } catch (err) {
      setConfirmDelete(false);
      setError(errorMessage(err, "Could not delete company"));
    } finally {
      setBusy(false);
    }
  }

  async function saveRate(e) {
    e.preventDefault();
    if (!selected) return;
    setError("");
    if (!rateForm.house_id) return setError("Choose a property for the negotiated rate");
    const pct = Number(rateForm.discount_percent);
    if (Number.isNaN(pct) || pct < 0 || pct > 100) return setError("Discount % must be between 0 and 100");
    try {
      await client.post(`/api/companies/${selected.id}/rates`, {
        house_id: Number(rateForm.house_id),
        discount_percent: pct,
      });
      setRateForm({ house_id: "", discount_percent: "" });
      await loadCompanies();
    } catch (err) {
      setError(errorMessage(err, "Could not save property rate"));
    }
  }

  async function removeRate(rateId) {
    if (!selected) return;
    setError("");
    try {
      await client.delete(`/api/companies/${selected.id}/rates/${rateId}`);
      setConfirmRateDelete(null);
      toastSuccess("Rate removed");
      await loadCompanies();
    } catch (err) {
      setConfirmRateDelete(null);
      setError(errorMessage(err, "Could not remove rate"));
    }
  }

  async function saveEditedRate(e) {
    e.preventDefault();
    if (!selected || !editingRate) return;
    const pct = Number(editingRate.discount_percent);
    if (Number.isNaN(pct) || pct < 0 || pct > 100) return setError("Discount % must be between 0 and 100");
    try {
      await client.put(`/api/companies/${selected.id}/rates/${editingRate.id}`, {
        house_id: editingRate.house_id,
        discount_percent: pct,
      });
      setEditingRate(null);
      toastSuccess("Rate updated");
      await loadCompanies();
    } catch (err) {
      setError(errorMessage(err, "Could not update rate"));
    }
  }

  async function exportCompaniesToExcel() {
    const XLSX = await import("xlsx");
    const rows = filteredCompanies.map((c) => {
      const s = statsFor(c.id);
      return {
        Company: c.name, GSTIN: c.gstin || "", Phone: c.phone || "", Email: c.email || "",
        Address: c.address || "", "Contact person": c.contact_name || "",
        "Credit limit": c.credit_limit ?? "", "Payment due (days)": c.payment_due_days ?? "",
        "Default discount %": c.default_discount_percent || 0,
        Guests: s.guests, Stays: s.stays,
        "Total billed": Number(s.billed.toFixed(2)), "Balance due": Number(s.due.toFixed(2)),
        Notes: c.notes || "",
      };
    });
    const sheet = XLSX.utils.json_to_sheet(rows);
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, "Companies");
    XLSX.writeFile(book, `companies_${localDateISO()}.xlsx`);
  }

  function renderFormFields(formId, onSubmit, errText = error) {
    const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
    return (
      <form id={formId} onSubmit={onSubmit} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {errText && <div className="error-box">{errText}</div>}
        <div className="ui-form-grid">
          <div className="ui-field span-2"><label>Company Name *</label><input value={form.name} placeholder="Acme Corp" onChange={set("name")} /></div>
          <div className="ui-field"><label>Phone</label><input value={form.phone} placeholder="Office phone" onChange={set("phone")} /></div>
          <div className="ui-field"><label>Email</label><input value={form.email} placeholder="Billing email" onChange={set("email")} /></div>
          <div className="ui-field"><label>GSTIN / Tax ID</label><input value={form.gstin} placeholder="GSTIN" onChange={set("gstin")} /></div>
          <div className="ui-field"><label>Default Discount (%)</label><input type="number" min="0" max="100" step="0.1" value={form.default_discount_percent} onChange={set("default_discount_percent")} /></div>
          <div className="ui-field"><label>Contact Person</label><input value={form.contact_name} placeholder="Full name" onChange={set("contact_name")} /></div>
          <div className="ui-field"><label>Designation</label><input value={form.contact_designation} placeholder="HR / Admin" onChange={set("contact_designation")} /></div>
          <div className="ui-field"><label>Contact Phone</label><input value={form.contact_phone} placeholder="Mobile" onChange={set("contact_phone")} /></div>
          <div className="ui-field"><label>Contact Email</label><input value={form.contact_email} placeholder="Email" onChange={set("contact_email")} /></div>
          <div className="ui-field"><label>Credit Limit (₹)</label><input type="number" min="0" value={form.credit_limit} onChange={set("credit_limit")} /></div>
          <div className="ui-field"><label>Payment Due (Days)</label><input type="number" min="0" value={form.payment_due_days} onChange={set("payment_due_days")} /></div>
          <div className="ui-field span-2"><label>Address</label><textarea rows={2} value={form.address} onChange={set("address")} /></div>
          <div className="ui-field span-2"><label>Notes</label><textarea rows={2} value={form.notes} onChange={set("notes")} /></div>
        </div>
      </form>
    );
  }

  return (
    <div>
      <PageTitle title="Corporate Accounts">
        <button type="button" className="ui-btn-ghost" onClick={exportCompaniesToExcel} disabled={filteredCompanies.length === 0}>
          <Download size={15} /> Export Excel
        </button>
        {canWrite && (
          <button type="button" onClick={() => { setEditing(false); setForm(EMPTY_FORM); setModalError(""); setShowAdd(true); }}>
            <Plus size={15} /> Add Company
          </button>
        )}
      </PageTitle>

      <div className="guest-layout" style={{ gap: 14 }}>
        <section className="ui-card guest-list-card" style={{ marginBottom: 0 }}>
          <div className="ui-toolbar">
            <div className="ui-search-wrap" style={{ maxWidth: "none" }}>
              <span className="ui-search-icon"><Search size={15} /></span>
              <input placeholder="Search company, GSTIN, contact…" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
          </div>
          <div className="ui-card-body" style={{ padding: 8 }}>
            {filteredCompanies.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`guest-row${c.id === selectedId ? " active" : ""}`}
                style={{
                  width: "100%", display: "flex", alignItems: "center", gap: 10, textAlign: "left",
                  padding: "10px", borderRadius: 10, border: "none",
                  background: c.id === selectedId ? "var(--brand-soft)" : "transparent",
                  color: "var(--text-primary)", boxShadow: "none", marginBottom: 2,
                }}
                onClick={() => { setSelectedId(c.id); setEditing(false); setError(""); setActiveTile(null); }}
              >
                <span className="ui-avatar">{initialsOf(c.name)}</span>
                <span style={{ display: "flex", flexDirection: "column", minWidth: 0, flex: 1 }}>
                  <span style={{ fontWeight: 600, fontSize: 13.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.name}</span>
                  <span className="muted" style={{ fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {c.default_discount_percent ? `${c.default_discount_percent}% off · ` : ""}{c.gstin || c.contact_name || c.phone || "No details"}
                  </span>
                </span>
              </button>
            ))}
            {filteredCompanies.length === 0 && (
              <EmptyState icon={Briefcase} title="No companies found" description="Add corporate accounts to track negotiated rates and billing." />
            )}
          </div>
        </section>

        <section className="ui-card guest-detail-card" style={{ marginBottom: 0 }}>
          {!selected ? (
            <EmptyState icon={Briefcase} title="Select a company" description="Choose a company on the left to manage rates, guests, and dues." />
          ) : editing ? (
            <>
              <div className="ui-card-head">
                <h3 className="ui-card-title">Edit {selected.name}</h3>
                <div className="ui-row-actions">
                  <button type="button" className="ui-btn-sm ui-btn-ghost" onClick={() => { setEditing(false); setError(""); }}>Cancel</button>
                  <button type="submit" form="edit-company-form" className="ui-btn-sm">Save Changes</button>
                </div>
              </div>
              <div className="ui-card-body" style={{ padding: 20 }}>
                {renderFormFields("edit-company-form", (e) => saveCompany(e, true))}
              </div>
            </>
          ) : (
            <>
              <div className="ui-card-head">
                <div className="ui-name-cell">
                  <span className="ui-avatar" style={{ width: 38, height: 38, fontSize: 14 }}>{initialsOf(selected.name)}</span>
                  <div>
                    <h3 className="ui-card-title">{selected.name}</h3>
                    <div className="muted" style={{ fontSize: 12 }}>
                      {selected.gstin ? `GSTIN: ${selected.gstin}` : "Corporate Account"} · {selected.default_discount_percent || 0}% default discount
                    </div>
                  </div>
                </div>
                {canWrite && (
                  <div className="ui-row-actions">
                    <button type="button" className="ui-btn-sm danger-outline-btn" onClick={() => setConfirmDelete(true)}>
                      <Trash2 size={14} /> Delete
                    </button>
                    <button type="button" className="ui-btn-sm" onClick={() => { setError(""); setForm(formFromCompany(selected)); setEditing(true); }}>
                      <Pencil size={14} /> Edit
                    </button>
                  </div>
                )}
              </div>

              <div className="ui-card-body" style={{ padding: 20, display: "flex", flexDirection: "column", gap: 16 }}>
                {error && <div className="error-box">{error}</div>}

                <div className="ui-kpi-strip" style={{ gridTemplateColumns: "repeat(4, minmax(0, 1fr))" }}>
                  {[
                    ["guests", "Guests", selectedStats.guests, false],
                    ["stays", "Stays", selectedStats.stays, false],
                    ["billed", "Total Billed", money(selectedStats.billed), false],
                    ["due", "Balance Due", money(selectedStats.due), selectedStats.due > 0],
                  ].map(([key, label, val, isAlert]) => (
                    <div
                      key={key}
                      role="button"
                      tabIndex={0}
                      className={`stat-tile clickable${isAlert ? " alert" : ""}${activeTile === key ? " active" : ""}`}
                      onClick={() => setActiveTile((p) => (p === key ? null : key))}
                      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") setActiveTile((p) => (p === key ? null : key)); }}
                    >
                      <div className="stat-label">{label}</div>
                      <div className="stat-value" style={{ fontSize: 19 }}>{val}</div>
                    </div>
                  ))}
                </div>

                {activeTile === "guests" ? (
                  <div className="ui-card">
                    <div className="ui-card-head"><h4 style={{ margin: 0, fontSize: 13.5 }}>Linked Guests</h4><button type="button" className="ui-btn-sm ui-btn-ghost" onClick={() => setActiveTile(null)}>Back</button></div>
                    <table className="ui-table">
                      <thead><tr><th>Name</th><th>Phone</th><th>Email</th><th className="num">Stays</th></tr></thead>
                      <tbody>
                        {selectedGuests.map((g) => (
                          <tr key={g.id}>
                            <td style={{ fontWeight: 600 }}>{g.full_name}</td>
                            <td>{g.phone || "—"}</td>
                            <td>{g.email || "—"}</td>
                            <td className="num">{bookings.filter((b) => b.guest_id === g.id && b.status !== "cancelled").length}</td>
                          </tr>
                        ))}
                        {selectedGuests.length === 0 && <tr><td colSpan={4} className="muted" style={{ textAlign: "center", padding: 18 }}>No linked guests yet.</td></tr>}
                      </tbody>
                    </table>
                  </div>
                ) : activeTile ? (
                  <div className="ui-card">
                    <div className="ui-card-head"><h4 style={{ margin: 0, fontSize: 13.5 }}>{activeTile === "due" ? "Unsettled Stays" : "Corporate Stays"}</h4><button type="button" className="ui-btn-sm ui-btn-ghost" onClick={() => setActiveTile(null)}>Back</button></div>
                    <table className="ui-table">
                      <thead><tr><th>Guest</th><th>Code</th><th>Dates</th><th className="num">Total</th><th className="num">Balance</th><th>Status</th></tr></thead>
                      <tbody>
                        {staysToShow.map((b) => (
                          <tr key={b.id}>
                            <td>{guests.find((g) => g.id === b.guest_id)?.full_name || "—"}</td>
                            <td style={{ fontWeight: 700 }}>{b.booking_code}</td>
                            <td className="muted" style={{ fontSize: 12.5 }}>{b.check_in_date} → {b.check_out_date}</td>
                            <td className="num">{billByBooking[b.id] ? money(billByBooking[b.id].total_amount) : "—"}</td>
                            <td className="num">{billByBooking[b.id] ? money(billByBooking[b.id].balance_due) : "—"}</td>
                            <td><StatusBadge status={b.status} /></td>
                          </tr>
                        ))}
                        {staysToShow.length === 0 && <tr><td colSpan={6} className="muted" style={{ textAlign: "center", padding: 18 }}>No stays to show.</td></tr>}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <>
                    <div className="ui-info-grid">
                      <div><div className="ui-info-label">Phone</div><div className="ui-info-val">{selected.phone || "—"}</div></div>
                      <div><div className="ui-info-label">Email</div><div className="ui-info-val">{selected.email || "—"}</div></div>
                      <div><div className="ui-info-label">Contact Person</div><div className="ui-info-val">{selected.contact_name ? `${selected.contact_name}${selected.contact_designation ? ` (${selected.contact_designation})` : ""}` : "—"}</div></div>
                      <div><div className="ui-info-label">Contact Phone / Email</div><div className="ui-info-val">{[selected.contact_phone, selected.contact_email].filter(Boolean).join(" · ") || "—"}</div></div>
                      <div><div className="ui-info-label">Credit Limit</div><div className="ui-info-val">{moneyOrDash(selected.credit_limit)}</div></div>
                      <div><div className="ui-info-label">Payment Terms</div><div className="ui-info-val">{selected.payment_due_days != null ? `Net ${selected.payment_due_days} days` : "—"}</div></div>
                      <div style={{ gridColumn: "span 2" }}><div className="ui-info-label">Address</div><div className="ui-info-val">{selected.address || "—"}</div></div>
                      <div style={{ gridColumn: "span 2" }}><div className="ui-info-label">Notes</div><div className="ui-info-val">{selected.notes || "—"}</div></div>
                    </div>

                    {/* Negotiated Property Rate Cards (newly wired to backend /rates endpoints!) */}
                    <div className="ui-card">
                      <div className="ui-card-head">
                        <h4 className="ui-card-title" style={{ fontSize: 13.5 }}>
                          <Percent size={15} /> Negotiated Property Rates
                        </h4>
                        <span className="muted" style={{ fontSize: 12 }}>Overrides default {selected.default_discount_percent || 0}%</span>
                      </div>
                      {canWrite && (
                        <form className="ui-toolbar" onSubmit={saveRate} style={{ background: "var(--bg-subtle)" }}>
                          <div className="ui-toolbar-left">
                            <div style={{ width: 220 }}>
                              <CustomDropdown
                                value={rateForm.house_id || null}
                                allowCustom={false}
                                placeholder="Choose property"
                                options={houses.map((h) => ({ value: String(h.id), label: h.name }))}
                                onChange={(v) => setRateForm({ ...rateForm, house_id: v || "" })}
                              />
                            </div>
                            <input
                              type="number"
                              min="0"
                              max="100"
                              step="0.1"
                              placeholder="Discount %"
                              style={{ width: 120 }}
                              value={rateForm.discount_percent}
                              onChange={(e) => setRateForm({ ...rateForm, discount_percent: e.target.value })}
                            />
                          </div>
                          <button type="submit" className="ui-btn-sm">Save Rate</button>
                        </form>
                      )}
                      <table className="ui-table">
                        <thead><tr><th>Property</th><th className="num">Discount %</th>{canWrite && <th className="actions">Action</th>}</tr></thead>
                        <tbody>
                          {(selected.rates || []).map((r) => (
                            <tr key={r.id}>
                              <td style={{ fontWeight: 600 }}>{r.house_name}</td>
                              <td className="num" style={{ fontWeight: 700, color: "var(--brand)" }}>{r.discount_percent}%</td>
                              {canWrite && (
                                <td className="actions">
                                  <div className="ui-row-actions">
                                    <button type="button" className="ui-btn-sm ui-btn-ghost" onClick={() => setEditingRate({ ...r, discount_percent: String(r.discount_percent) })}>
                                      <Pencil size={13} /> Edit
                                    </button>
                                    <button type="button" className="ui-btn-sm ui-btn-ghost" style={{ color: "var(--danger-solid)" }} onClick={() => setConfirmRateDelete(r)}>
                                      Remove
                                    </button>
                                  </div>
                                </td>
                              )}
                            </tr>
                          ))}
                          {(!selected.rates || selected.rates.length === 0) && (
                            <tr><td colSpan={canWrite ? 3 : 2} className="muted" style={{ textAlign: "center", padding: 16 }}>No property-specific rates set yet. Default discount applies.</td></tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            </>
          )}
        </section>
      </div>

      <Modal
        open={showAdd}
        onClose={() => setShowAdd(false)}
        title="Add Corporate Account"
        footer={
          <>
            <button type="button" className="ui-btn-ghost" onClick={() => setShowAdd(false)}>Cancel</button>
            <button type="submit" form="add-company-form">Add Company</button>
          </>
        }
      >
        {renderFormFields("add-company-form", (e) => saveCompany(e, false), modalError)}
      </Modal>

      <Modal
        open={Boolean(editingRate)}
        onClose={() => setEditingRate(null)}
        title={`Edit Rate — ${editingRate?.house_name || ""}`}
        size="sm"
        footer={
          <>
            <button type="button" className="ui-btn-ghost" onClick={() => setEditingRate(null)}>Cancel</button>
            <button type="submit" form="edit-rate-form">Save Rate</button>
          </>
        }
      >
        {editingRate && (
          <form id="edit-rate-form" onSubmit={saveEditedRate} className="ui-form-grid">
            <div className="ui-field span-2">
              <label>Discount Percent (%)</label>
              <input type="number" min="0" max="100" step="0.1" value={editingRate.discount_percent} onChange={(e) => setEditingRate({ ...editingRate, discount_percent: e.target.value })} />
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmRateDelete)}
        title="Remove Negotiated Rate"
        message={`Remove the ${confirmRateDelete?.discount_percent}% rate for "${confirmRateDelete?.house_name}"?`}
        confirmLabel="Remove"
        danger
        onConfirm={() => removeRate(confirmRateDelete.id)}
        onCancel={() => setConfirmRateDelete(null)}
      />

      <ConfirmDialog
        open={confirmDelete}
        title="Delete Company"
        message={`Delete "${selected?.name}"? Companies with linked guests cannot be deleted.`}
        confirmLabel="Delete"
        danger
        busy={busy}
        onConfirm={performDelete}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  );
}
