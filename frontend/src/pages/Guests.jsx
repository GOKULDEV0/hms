import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  CalendarPlus,
  Download,
  Pencil,
  Plus,
  Search,
  Users,
} from "lucide-react";
import client from "../api/client";
import PageTitle from "../components/PageTitle";
import CustomDropdown from "../components/CustomDropdown";
import StatusBadge from "../components/StatusBadge";
import Modal from "../components/Modal";
import EmptyState from "../components/EmptyState";
import { PRESET_PROOF_TYPES } from "../constants";
import { localDateISO, money } from "../utils/format";
import { errorMessage } from "../utils/errors";

function emptyForm() {
  return {
    full_name: "", phone: "", email: "", id_proof_type: "", id_proof_number: "",
    address: "", preferences: "", company_id: "",
  };
}

function formatDate(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

function initialsOf(name) {
  return (name || "G").split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
}

export default function Guests() {
  const navigate = useNavigate();
  const [guests, setGuests] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [bills, setBills] = useState([]);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const [showAdd, setShowAdd] = useState(false);
  const [companyFilter, setCompanyFilter] = useState("all");
  const [editing, setEditing] = useState(false);
  const [historyView, setHistoryView] = useState(null); // null | "all" | "spend" | "due"
  const [form, setForm] = useState(emptyForm());
  const [error, setError] = useState("");

  async function loadGuests() {
    try { setGuests((await client.get("/api/guests")).data); } catch { /* toast */ }
  }
  async function loadBookings() {
    try { setBookings((await client.get("/api/bookings")).data); } catch { /* toast */ }
  }
  async function loadBills() {
    try { setBills((await client.get("/api/bills")).data); } catch { /* toast */ }
  }
  async function loadCompanies() {
    try { setCompanies((await client.get("/api/companies")).data); } catch { /* toast */ }
  }

  useEffect(() => {
    loadGuests(); loadBookings(); loadBills(); loadCompanies();
  }, []);

  useEffect(() => {
    if (selectedId === null && guests.length > 0) setSelectedId(guests[0].id);
  }, [guests, selectedId]);

  const proofTypeOptions = [...new Set([...PRESET_PROOF_TYPES, ...guests.map((g) => g.id_proof_type).filter(Boolean)])];
  const companyOptions = companies.map((c) => ({ value: String(c.id), label: c.name }));
  const companyFilterOptions = [
    { value: "all", label: "All companies" },
    { value: "none", label: "No company" },
    ...companyOptions,
  ];

  const q = search.trim().toLowerCase();
  const filteredGuests = guests.filter((g) => {
    const matchesSearch = !q || g.full_name.toLowerCase().includes(q)
      || (g.phone || "").includes(q)
      || (g.id_proof_number || "").toLowerCase().includes(q);
    const matchesCompany = companyFilter === "all"
      || (companyFilter === "none" ? !g.company_id : String(g.company_id) === companyFilter);
    return matchesSearch && matchesCompany;
  });

  const selected = guests.find((g) => g.id === selectedId) || null;
  const billByBooking = Object.fromEntries(bills.map((b) => [b.booking_id, b]));
  const stays = selected
    ? bookings.filter((b) => b.guest_id === selected.id && b.status !== "cancelled")
      .sort((a, b) => (a.check_in_date < b.check_in_date ? 1 : -1))
    : [];
  const totalSpend = stays.reduce((sum, b) => sum + (billByBooking[b.id]?.total_amount || 0), 0);
  const balanceDue = stays.reduce((sum, b) => sum + (billByBooking[b.id]?.balance_due || 0), 0);
  const historyRows = historyView === "due"
    ? stays.filter((b) => (billByBooking[b.id]?.balance_due || 0) > 0)
    : historyView === "spend"
      ? stays.filter((b) => billByBooking[b.id])
      : stays;

  async function exportGuestsToExcel() {
    const XLSX = await import("xlsx");
    const rows = guests.map((g) => {
      const guestStays = bookings.filter((b) => b.guest_id === g.id && b.status !== "cancelled");
      const spend = guestStays.reduce((sum, b) => sum + (billByBooking[b.id]?.total_amount || 0), 0);
      const due = guestStays.reduce((sum, b) => sum + (billByBooking[b.id]?.balance_due || 0), 0);
      return {
        Name: g.full_name,
        Phone: g.phone || "",
        Email: g.email || "",
        "ID proof type": g.id_proof_type || "",
        "ID proof number": g.id_proof_number || "",
        Company: g.company_name || "",
        Address: g.address || "",
        Preferences: g.preferences || "",
        Stays: guestStays.length,
        "Total spend": Number(spend.toFixed(2)),
        "Balance due": Number(due.toFixed(2)),
      };
    });
    const sheet = XLSX.utils.json_to_sheet(rows);
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, "Guests");
    XLSX.writeFile(book, `guests_${localDateISO()}.xlsx`);
  }

  function openAdd() {
    setError(""); setForm(emptyForm()); setShowAdd(true);
  }

  function startEdit() {
    setError("");
    setForm({
      full_name: selected.full_name,
      phone: selected.phone || "",
      email: selected.email || "",
      id_proof_type: selected.id_proof_type || "",
      id_proof_number: selected.id_proof_number || "",
      address: selected.address || "",
      preferences: selected.preferences || "",
      company_id: selected.company_id ? String(selected.company_id) : "",
    });
    setEditing(true);
  }

  async function saveGuest(e, isEdit) {
    e.preventDefault();
    setError("");
    if (!form.full_name.trim()) return setError("Enter the guest's name");
    const payload = { ...form, company_id: form.company_id ? Number(form.company_id) : null };
    try {
      if (isEdit) {
        await client.put(`/api/guests/${selected.id}`, payload);
        setEditing(false);
        loadGuests();
      } else {
        const res = await client.post("/api/guests", payload);
        setShowAdd(false);
        await loadGuests();
        setSelectedId(res.data.id);
      }
    } catch (err) {
      setError(errorMessage(err, isEdit ? "Could not save guest" : "Could not add guest"));
    }
  }

  function toggleView(view) {
    setHistoryView((v) => (v === view ? null : view));
  }

  function renderFormFields(formId, onSubmit) {
    return (
      <form id={formId} onSubmit={onSubmit} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {error && <div className="error-box">{error}</div>}
        <div className="ui-form-grid">
          <div className="ui-field span-2">
            <label>Full Name *</label>
            <input value={form.full_name} placeholder="Guest full name" onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
          </div>
          <div className="ui-field">
            <label>Phone</label>
            <input value={form.phone} placeholder="Phone number" onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </div>
          <div className="ui-field">
            <label>Email</label>
            <input value={form.email} placeholder="Email address" onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </div>
          <div className="ui-field">
            <label>ID Proof Type</label>
            <CustomDropdown
              value={form.id_proof_type || null}
              placeholder="Select ID type"
              options={proofTypeOptions}
              onChange={(v) => setForm({ ...form, id_proof_type: v || "" })}
            />
          </div>
          <div className="ui-field">
            <label>ID Proof Number</label>
            <input value={form.id_proof_number} placeholder="Document number" onChange={(e) => setForm({ ...form, id_proof_number: e.target.value })} />
          </div>
          <div className="ui-field span-2">
            <label>Company</label>
            <CustomDropdown
              value={form.company_id || ""}
              onChange={(v) => setForm({ ...form, company_id: v || "" })}
              options={[{ value: "", label: "No company" }, ...companyOptions]}
              allowCustom={false}
              placeholder="No company"
            />
          </div>
          <div className="ui-field span-2">
            <label>Address</label>
            <textarea rows={2} value={form.address} placeholder="Full address" onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </div>
          <div className="ui-field span-2">
            <label>Preferences / Notes</label>
            <textarea rows={2} value={form.preferences} placeholder="Room preferences, dietary notes, etc." onChange={(e) => setForm({ ...form, preferences: e.target.value })} />
          </div>
        </div>
      </form>
    );
  }

  return (
    <div>
      <PageTitle title="Guests">
        <button type="button" className="ui-btn-ghost" onClick={exportGuestsToExcel} disabled={guests.length === 0}>
          <Download size={15} /> Export Excel
        </button>
        <button type="button" onClick={openAdd}>
          <Plus size={15} /> Add Guest
        </button>
      </PageTitle>

      <div className="guest-layout" style={{ gap: 14 }}>
        {/* Left List Card */}
        <section className="ui-card guest-list-card" style={{ marginBottom: 0 }}>
          <div className="ui-toolbar" style={{ flexDirection: "column", alignItems: "stretch", gap: 8 }}>
            <div className="ui-search-wrap" style={{ maxWidth: "none" }}>
              <span className="ui-search-icon"><Search size={15} /></span>
              <input placeholder="Search name, phone, or ID…" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <CustomDropdown
              value={companyFilter}
              onChange={setCompanyFilter}
              options={companyFilterOptions}
              allowCustom={false}
              placeholder="All companies"
            />
          </div>
          <div className="ui-card-body" style={{ padding: 8 }}>
            {filteredGuests.map((g) => (
              <button
                key={g.id}
                type="button"
                className={`guest-row${g.id === selectedId ? " active" : ""}`}
                style={{
                  width: "100%",
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  textAlign: "left",
                  padding: "10px 10px",
                  borderRadius: 10,
                  border: "none",
                  background: g.id === selectedId ? "var(--brand-soft)" : "transparent",
                  color: "var(--text-primary)",
                  boxShadow: "none",
                  marginBottom: 2,
                }}
                onClick={() => { setSelectedId(g.id); setEditing(false); setError(""); setHistoryView(null); }}
              >
                <span className="ui-avatar">{initialsOf(g.full_name)}</span>
                <span style={{ display: "flex", flexDirection: "column", minWidth: 0, flex: 1 }}>
                  <span style={{ fontWeight: 600, fontSize: 13.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{g.full_name}</span>
                  <span className="muted" style={{ fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {g.phone || "No phone"}{g.company_name ? ` · ${g.company_name}` : ""}
                  </span>
                </span>
              </button>
            ))}
            {filteredGuests.length === 0 && (
              <EmptyState icon={Users} title="No guests found" description="Add a guest or adjust your search filter." />
            )}
          </div>
        </section>

        {/* Right Detail Card */}
        <section className="ui-card guest-detail-card" style={{ marginBottom: 0 }}>
          {!selected ? (
            <EmptyState icon={Users} title="Select a guest" description="Choose a guest from the list to view their profile and stay history." />
          ) : editing ? (
            <>
              <div className="ui-card-head">
                <h3 className="ui-card-title">Edit {selected.full_name}</h3>
                <div className="ui-row-actions">
                  <button type="button" className="ui-btn-sm ui-btn-ghost" onClick={() => { setEditing(false); setError(""); }}>Cancel</button>
                  <button type="submit" form="edit-guest-form" className="ui-btn-sm">Save Changes</button>
                </div>
              </div>
              <div className="ui-card-body" style={{ padding: 20 }}>
                {renderFormFields("edit-guest-form", (e) => saveGuest(e, true))}
              </div>
            </>
          ) : (
            <>
              <div className="ui-card-head">
                <div className="ui-name-cell">
                  <span className="ui-avatar" style={{ width: 38, height: 38, fontSize: 14 }}>{initialsOf(selected.full_name)}</span>
                  <div>
                    <h3 className="ui-card-title">{selected.full_name}</h3>
                    <div className="muted" style={{ fontSize: 12 }}>
                      {selected.company_name || "Individual Guest"}{selected.phone ? ` · ${selected.phone}` : ""}
                    </div>
                  </div>
                </div>
                <div className="ui-row-actions">
                  <button type="button" className="ui-btn-sm ui-btn-ghost" onClick={() => navigate("/front-desk")}>
                    <CalendarPlus size={14} /> Book Stay
                  </button>
                  <button type="button" className="ui-btn-sm" onClick={startEdit}>
                    <Pencil size={14} /> Edit
                  </button>
                </div>
              </div>

              <div className="ui-card-body" style={{ padding: 20, display: "flex", flexDirection: "column", gap: 16 }}>
                <div className="ui-kpi-strip" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
                  <div
                    role="button"
                    tabIndex={0}
                    className={`stat-tile clickable${historyView === "all" ? " active" : ""}`}
                    onClick={() => toggleView("all")}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") toggleView("all"); }}
                  >
                    <div className="stat-label">Total Stays</div>
                    <div className="stat-value">{stays.length}</div>
                  </div>
                  <div
                    role="button"
                    tabIndex={0}
                    className={`stat-tile clickable${historyView === "spend" ? " active" : ""}`}
                    onClick={() => toggleView("spend")}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") toggleView("spend"); }}
                  >
                    <div className="stat-label">Total Spend</div>
                    <div className="stat-value">{money(totalSpend)}</div>
                  </div>
                  <div
                    role="button"
                    tabIndex={0}
                    className={`stat-tile clickable${balanceDue > 0 ? " alert" : ""}${historyView === "due" ? " active" : ""}`}
                    onClick={() => toggleView("due")}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") toggleView("due"); }}
                  >
                    <div className="stat-label">Balance Due</div>
                    <div className="stat-value">{money(balanceDue)}</div>
                  </div>
                </div>

                {!historyView ? (
                  <div className="ui-info-grid">
                    <div><div className="ui-info-label">Phone</div><div className="ui-info-val">{selected.phone || "—"}</div></div>
                    <div><div className="ui-info-label">Email</div><div className="ui-info-val">{selected.email || "—"}</div></div>
                    <div>
                      <div className="ui-info-label">ID Proof</div>
                      <div className="ui-info-val">{selected.id_proof_type ? `${selected.id_proof_type}: ${selected.id_proof_number || "—"}` : "—"}</div>
                    </div>
                    <div><div className="ui-info-label">Company</div><div className="ui-info-val">{selected.company_name || "—"}</div></div>
                    <div style={{ gridColumn: "span 2" }}><div className="ui-info-label">Address</div><div className="ui-info-val">{selected.address || "—"}</div></div>
                    <div style={{ gridColumn: "span 2" }}><div className="ui-info-label">Preferences &amp; Notes</div><div className="ui-info-val">{selected.preferences || "—"}</div></div>
                  </div>
                ) : (
                  <div className="ui-card" style={{ flex: 1 }}>
                    <div className="ui-card-head">
                      <h4 style={{ margin: 0, fontSize: 13.5 }}>
                        {historyView === "due" ? "Stays with balance due" : historyView === "spend" ? "Billed stays" : "All stay history"}
                      </h4>
                      <button type="button" className="ui-btn-sm ui-btn-ghost" onClick={() => setHistoryView(null)}>Back to profile</button>
                    </div>
                    <div className="ui-card-body">
                      <table className="ui-table">
                        <thead>
                          <tr><th>Code</th><th>Dates</th><th>Rooms</th><th className="num">Total</th><th className="num">Balance</th><th>Status</th></tr>
                        </thead>
                        <tbody>
                          {historyRows.map((b) => (
                            <tr key={b.id}>
                              <td style={{ fontWeight: 700 }}>{b.booking_code}</td>
                              <td className="muted" style={{ fontSize: 12.5 }}>{formatDate(b.check_in_date)} → {formatDate(b.check_out_date)}</td>
                              <td>{b.booking_type === "whole_house" ? "All rooms" : (b.room_names.join(", ") || "—")}</td>
                              <td className="num">{billByBooking[b.id] ? money(billByBooking[b.id].total_amount) : "—"}</td>
                              <td className="num">{billByBooking[b.id] ? money(billByBooking[b.id].balance_due) : "—"}</td>
                              <td><StatusBadge status={b.status} /></td>
                            </tr>
                          ))}
                          {historyRows.length === 0 && (
                            <tr><td colSpan={6} className="muted" style={{ textAlign: "center", padding: 20 }}>No stays to show.</td></tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </div>

      <Modal
        open={showAdd}
        onClose={() => setShowAdd(false)}
        title="Add New Guest"
        footer={
          <>
            <button type="button" className="ui-btn-ghost" onClick={() => setShowAdd(false)}>Cancel</button>
            <button type="submit" form="add-guest-form">Add Guest</button>
          </>
        }
      >
        {renderFormFields("add-guest-form", (e) => saveGuest(e, false))}
      </Modal>
    </div>
  );
}
