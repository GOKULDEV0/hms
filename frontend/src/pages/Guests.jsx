import { useEffect, useState } from "react";
import client from "../api/client";
import PageTitle from "../components/PageTitle";
import useEscapeKey from "../hooks/useEscapeKey";
import CustomDropdown from "../components/CustomDropdown";
import { PRESET_PROOF_TYPES } from "../constants";
import StatusBadge from "../components/StatusBadge";
import { money } from "../utils/format";

function emptyForm() {
  return {
    full_name: "", phone: "", email: "", id_proof_type: "", id_proof_number: "",
    address: "", preferences: "", company_id: "",
  };
}

function formatMoney(n) {
  return money(n);
}

function formatDate(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

export default function Guests() {
  const [guests, setGuests] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [bills, setBills] = useState([]);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const [showAdd, setShowAdd] = useState(false);
  const [companyFilter, setCompanyFilter] = useState("all");
  useEscapeKey(() => setShowAdd(false), showAdd);
  const [editing, setEditing] = useState(false);
  // Which stays the history table shows: all, billed (total spend) or unpaid (balance due).
  const [historyView, setHistoryView] = useState(null); // null | "all" | "spend" | "due"
  const [form, setForm] = useState(emptyForm());
  const [error, setError] = useState("");

  async function loadGuests() {
    const res = await client.get("/api/guests");
    setGuests(res.data);
  }

  async function loadBookings() {
    const res = await client.get("/api/bookings");
    setBookings(res.data);
  }

  async function loadBills() {
    const res = await client.get("/api/bills");
    setBills(res.data);
  }

  async function loadCompanies() {
    const res = await client.get("/api/companies");
    setCompanies(res.data);
  }

  useEffect(() => {
    loadGuests();
    loadBookings();
    loadBills();
    loadCompanies();
  }, []);

  // Open the first guest by default so the detail panel is never empty.
  useEffect(() => {
    if (selectedId === null && guests.length > 0) setSelectedId(guests[0].id);
  }, [guests, selectedId]);

  const proofTypeOptions = [...new Set([...PRESET_PROOF_TYPES, ...guests.map((g) => g.id_proof_type).filter(Boolean)])];
  const companyOptions = companies.map((c) => ({ value: c.id, label: c.name }));
  const companyFilterOptions = [
    { value: "all", label: "All companies" },
    { value: "none", label: "No company" },
    ...companies.map((c) => ({ value: String(c.id), label: c.name })),
  ];

  const q = search.trim().toLowerCase();
  const filteredGuests = guests.filter((g) => {
    const matchesSearch = !q || g.full_name.toLowerCase().includes(q) || (g.phone || "").includes(q)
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

  // One row per guest, with stay totals from the bookings and bills already loaded.
  async function exportGuestsToExcel() {
    const XLSX = await import("xlsx");
    const rows = guests.map((g) => {
      const guestStays = bookings.filter((b) => b.guest_id === g.id && b.status !== "cancelled");
      const spend = guestStays.reduce((sum, b) => sum + (billByBooking[b.id]?.total_amount || 0), 0);
      const due = guestStays.reduce((sum, b) => sum + (billByBooking[b.id]?.balance_due || 0), 0);
      return {
        "Name": g.full_name,
        "Phone": g.phone || "",
        "Email": g.email || "",
        "ID proof type": g.id_proof_type || "",
        "ID proof number": g.id_proof_number || "",
        "Company": g.company_name || "",
        "Address": g.address || "",
        "Preferences": g.preferences || "",
        "Stays": guestStays.length,
        "Total spend": Number(spend.toFixed(2)),
        "Balance due": Number(due.toFixed(2)),
      };
    });
    const sheet = XLSX.utils.json_to_sheet(rows);
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, "Guests");
    XLSX.writeFile(book, `guests_${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  function openAddGuest() {
    setError("");
    setForm(emptyForm());
    setShowAdd(true);
  }

  function closeAddGuest() {
    setShowAdd(false);
    setError("");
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

  async function saveEdit(e) {
    e.preventDefault();
    setError("");
    if (!form.full_name.trim()) {
      setError("Enter the guest's name");
      return;
    }
    try {
      await client.put(`/api/guests/${selected.id}`, {
        ...form,
        company_id: form.company_id ? Number(form.company_id) : null,
      });
      setEditing(false);
      loadGuests();
    } catch (err) {
      setError(err.response?.data?.detail || "Could not save guest");
    }
  }

  async function createGuest(e) {
    e.preventDefault();
    setError("");
    if (!form.full_name.trim()) {
      setError("Enter the guest's name");
      return;
    }
    try {
      const res = await client.post("/api/guests", {
        ...form,
        company_id: form.company_id ? Number(form.company_id) : null,
      });
      setForm(emptyForm());
      setShowAdd(false);
      await loadGuests();
      setSelectedId(res.data.id);
    } catch (err) {
      setError(err.response?.data?.detail || "Could not add guest");
    }
  }

  function guestFormFields(onSubmit, submitLabel, onCancel) {
    return (
      <form className="booking-form" onSubmit={onSubmit}>
        {error && <div className="error-box">{error}</div>}
        <div className="booking-grid2">
          <input className="span-2" placeholder="Full name" value={form.full_name}
            onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
          <input placeholder="Phone" value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          <input placeholder="Email" value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <CustomDropdown value={form.id_proof_type || null} placeholder="ID proof type"
            options={proofTypeOptions} onChange={(v) => setForm({ ...form, id_proof_type: v || "" })} />
          <input placeholder="ID proof number" value={form.id_proof_number}
            onChange={(e) => setForm({ ...form, id_proof_number: e.target.value })} />
          <input className="span-2" placeholder="Address" value={form.address}
            onChange={(e) => setForm({ ...form, address: e.target.value })} />
          <input className="span-2" placeholder="Preferences / notes" value={form.preferences}
            onChange={(e) => setForm({ ...form, preferences: e.target.value })} />
          <div className="span-2">
            <CustomDropdown value={form.company_id ? Number(form.company_id) : null}
              onChange={(v) => setForm({ ...form, company_id: v ? String(v) : "" })}
              options={[{ value: "", label: "No company" }, ...companyOptions]}
              allowCustom={false} placeholder="No company" />
          </div>
        </div>
        <div className="modal-actions">
          <button type="button" className="secondary-btn" onClick={onCancel}>Cancel</button>
          <button type="submit">{submitLabel}</button>
        </div>
      </form>
    );
  }

  return (
    <div>
      <PageTitle title="Guests">
        <button type="button" className="secondary-btn" onClick={exportGuestsToExcel} disabled={guests.length === 0}>
          Export Excel
        </button>
        <button type="button" onClick={openAddGuest}>+ Add guest</button>
      </PageTitle>

      {showAdd && (
        <div className="modal-overlay" onClick={closeAddGuest}>
          <div className="modal-box form-modal" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>Add guest</h3>
            {guestFormFields(createGuest, "Add guest", closeAddGuest)}
          </div>
        </div>
      )}

      <div className="guest-layout">
        <section className="card guest-list-card">
          <div className="guest-list-head">
            <input className="house-search" placeholder="Search name, phone or ID number..."
              value={search} onChange={(e) => setSearch(e.target.value)} />
            <CustomDropdown value={companyFilter} onChange={setCompanyFilter}
              options={companyFilterOptions} allowCustom={false} placeholder="All companies" />
          </div>
          <div className="guest-list">
            {filteredGuests.map((g) => (
              <button key={g.id} type="button"
                className={`guest-row${g.id === selectedId ? " active" : ""}`}
                onClick={() => { setSelectedId(g.id); setEditing(false); setError(""); setHistoryView(null); }}>
                <span className="guest-row-name">{g.full_name}</span>
                <span className="muted">{g.phone || "No phone"}{g.company_name ? ` · ${g.company_name}` : ""}</span>
              </button>
            ))}
            {filteredGuests.length === 0 && <p className="muted">No guests match.</p>}
          </div>
        </section>

        <section className="card guest-detail-card">
          {!selected && <p className="muted">Select a guest to see their details and stays.</p>}

          {selected && !editing && (
            <>
              <div className="guest-detail-head">
                <h3 style={{ margin: 0 }}>{selected.full_name}</h3>
                <button type="button" className="secondary-btn" onClick={startEdit}>Edit</button>
              </div>

              <div className="guest-detail-body">
              <div className="stat-grid">
                <div role="button" tabIndex={0} className={`stat-tile clickable${historyView === "all" ? " active" : ""}`}
                  onClick={() => setHistoryView(historyView === "all" ? null : "all")}>
                  <div className="stat-value">{stays.length}</div>
                  <div className="stat-label">Stays</div>
                </div>
                <div role="button" tabIndex={0} className={`stat-tile clickable${historyView === "spend" ? " active" : ""}`}
                  onClick={() => setHistoryView(historyView === "spend" ? null : "spend")}>
                  <div className="stat-value">{formatMoney(totalSpend)}</div>
                  <div className="stat-label">Total spend</div>
                </div>
                <div role="button" tabIndex={0}
                  className={`stat-tile clickable${balanceDue > 0 ? " alert" : ""}${historyView === "due" ? " active" : ""}`}
                  onClick={() => setHistoryView(historyView === "due" ? null : "due")}>
                  <div className="stat-value">{formatMoney(balanceDue)}</div>
                  <div className="stat-label">Balance due</div>
                </div>
              </div>

              {!historyView && (
              <div className="guest-facts">
                <div><span className="muted">Phone</span><div>{selected.phone || "-"}</div></div>
                <div><span className="muted">Email</span><div>{selected.email || "-"}</div></div>
                <div><span className="muted">ID proof</span>
                  <div>{selected.id_proof_type ? `${selected.id_proof_type}: ${selected.id_proof_number || "-"}` : "-"}</div></div>
                <div><span className="muted">Company</span><div>{selected.company_name || "-"}</div></div>
                <div className="guest-address"><span className="muted">Address</span><div>{selected.address || "-"}</div></div>
                <div className="guest-wide"><span className="muted">Preferences</span><div>{selected.preferences || "-"}</div></div>
              </div>
              )}

              {historyView && (
              <>
              <h4 style={{ margin: "16px 0 8px" }}>
                {historyView === "due" ? "Stays with balance due" : historyView === "spend" ? "Billed stays" : "Stay history"}
              </h4>
              <div className="scroll-card-body">
              <table className="simple-table">
                <thead>
                  <tr><th>Code</th><th>Dates</th><th>Rooms</th><th>Total</th><th>Balance</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {historyRows.map((b) => (
                    <tr key={b.id}>
                      <td>{b.booking_code}</td>
                      <td>{formatDate(b.check_in_date)} to {formatDate(b.check_out_date)}</td>
                      <td>{b.booking_type === "whole_house" ? "All rooms" : (b.room_names.join(", ") || "-")}</td>
                      <td>{billByBooking[b.id] ? formatMoney(billByBooking[b.id].total_amount) : "-"}</td>
                      <td>{billByBooking[b.id] ? formatMoney(billByBooking[b.id].balance_due) : "-"}</td>
                      <td><StatusBadge status={b.status} /></td>
                    </tr>
                  ))}
                  {historyRows.length === 0 && <tr><td colSpan={6} className="muted">No stays to show.</td></tr>}
                </tbody>
              </table>
              </div>
              </>
              )}
              </div>
            </>
          )}

          {selected && editing && (
            <>
              <div className="guest-detail-head">
                <h3 style={{ margin: 0 }}>Edit {selected.full_name}</h3>
              </div>
              <div className="guest-detail-body guest-edit-body">
                {guestFormFields(saveEdit, "Save changes", () => { setEditing(false); setError(""); })}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
