import { useEffect, useState } from "react";
import client from "../api/client";
import PageTitle from "../components/PageTitle";
import useEscapeKey from "../hooks/useEscapeKey";
import StatusBadge from "../components/StatusBadge";
import { money } from "../utils/format";
import { errorMessage } from "../utils/errors";

const EMPTY_FORM = {
  name: "",
  address: "",
  phone: "",
  email: "",
  gstin: "",
  contact_name: "",
  contact_designation: "",
  contact_phone: "",
  contact_email: "",
  credit_limit: "",
  payment_due_days: "",
  default_discount_percent: "",
  notes: "",
};

function formFromCompany(c) {
  return {
    name: c.name || "",
    address: c.address || "",
    phone: c.phone || "",
    email: c.email || "",
    gstin: c.gstin || "",
    contact_name: c.contact_name || "",
    contact_designation: c.contact_designation || "",
    contact_phone: c.contact_phone || "",
    contact_email: c.contact_email || "",
    credit_limit: c.credit_limit ?? "",
    payment_due_days: c.payment_due_days ?? "",
    default_discount_percent: c.default_discount_percent ?? "",
    notes: c.notes || "",
  };
}

function moneyOrDash(n) {
  return n === null || n === undefined ? "-" : money(n);
}

export default function Companies() {
  const [companies, setCompanies] = useState([]);
  const [guests, setGuests] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [bills, setBills] = useState([]);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const [showAdd, setShowAdd] = useState(false);
  const [activeTile, setActiveTile] = useState(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [error, setError] = useState("");

  useEscapeKey(() => setShowAdd(false), showAdd);

  async function loadCompanies() {
    const res = await client.get("/api/companies");
    setCompanies(res.data);
  }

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

  useEffect(() => {
    loadCompanies();
    loadGuests();
    loadBookings();
    loadBills();
  }, []);

  // Open the first company by default so the detail panel is never empty.
  useEffect(() => {
    if (selectedId === null && companies.length > 0) setSelectedId(companies[0].id);
  }, [companies, selectedId]);

  const billByBooking = Object.fromEntries(bills.map((b) => [b.booking_id, b]));

  function guestsOf(companyId) {
    return guests.filter((g) => g.company_id === companyId);
  }

  // Guest count, stays and money for one company, from the guests linked to it.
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
    ? bookings
      .filter((b) => selectedGuests.some((g) => g.id === b.guest_id) && b.status !== "cancelled")
      .sort((a, b) => (a.check_in_date < b.check_in_date ? 1 : -1))
    : [];
  const staysToShow = activeTile === "due"
    ? selectedStays.filter((b) => (billByBooking[b.id]?.balance_due || 0) > 0)
    : activeTile === "billed"
      ? selectedStays.filter((b) => billByBooking[b.id])
      : selectedStays;

  function guestName(id) {
    return guests.find((g) => g.id === id)?.full_name || "-";
  }

  function stayCount(guestId) {
    return bookings.filter((b) => b.guest_id === guestId && b.status !== "cancelled").length;
  }

  function toggleTile(key) {
    setActiveTile((prev) => (prev === key ? null : key));
  }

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

  function openAddCompany() {
    setEditing(false);
    setForm(EMPTY_FORM);
    setError("");
    setShowAdd(true);
  }

  function closeAddCompany() {
    setShowAdd(false);
    setError("");
  }

  function startEdit() {
    setError("");
    setForm(formFromCompany(selected));
    setEditing(true);
  }

  async function saveNewCompany(e) {
    e.preventDefault();
    setError("");
    if (!form.name.trim()) {
      setError("Enter the company name");
      return;
    }
    try {
      const res = await client.post("/api/companies", buildPayload());
      setShowAdd(false);
      await loadCompanies();
      setSelectedId(res.data.id);
    } catch (err) {
      setError(errorMessage(err, "Could not add company"));
    }
  }

  async function saveEditedCompany(e) {
    e.preventDefault();
    setError("");
    if (!form.name.trim()) {
      setError("Enter the company name");
      return;
    }
    try {
      await client.put(`/api/companies/${selected.id}`, buildPayload());
      setEditing(false);
      await loadCompanies();
    } catch (err) {
      setError(errorMessage(err, "Could not save company"));
    }
  }

  async function deleteCompany() {
    if (!selected) return;
    if (!window.confirm(`Delete ${selected.name}? This cannot be undone.`)) return;
    setError("");
    try {
      await client.delete(`/api/companies/${selected.id}`);
      setSelectedId(null);
      await loadCompanies();
    } catch (err) {
      setError(errorMessage(err, "Could not delete company"));
    }
  }

  // All companies (not just the filtered list), one row each.
  async function exportCompaniesToExcel() {
    const XLSX = await import("xlsx");
    const rows = companies.map((c) => {
      const s = statsFor(c.id);
      return {
        "Company": c.name,
        "GSTIN": c.gstin || "",
        "Phone": c.phone || "",
        "Email": c.email || "",
        "Address": c.address || "",
        "Contact person": c.contact_name || "",
        "Contact designation": c.contact_designation || "",
        "Contact phone": c.contact_phone || "",
        "Contact email": c.contact_email || "",
        "Credit limit": c.credit_limit ?? "",
        "Payment due (days)": c.payment_due_days ?? "",
        "Default discount %": c.default_discount_percent || 0,
        "Guests": s.guests,
        "Stays": s.stays,
        "Total billed": Number(s.billed.toFixed(2)),
        "Balance due": Number(s.due.toFixed(2)),
        "Notes": c.notes || "",
      };
    });
    const sheet = XLSX.utils.json_to_sheet(rows);
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, "Companies");
    XLSX.writeFile(book, `companies_${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  function companyFormFields(onSubmit, submitLabel, onCancel) {
    const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
    return (
      <form className="booking-form" onSubmit={onSubmit}>
        {error && <div className="error-box">{error}</div>}
        <div className="booking-grid2">
          <input className="span-2" placeholder="Company name" value={form.name} onChange={set("name")} />
          <input className="span-2" placeholder="Address" value={form.address} onChange={set("address")} />
          <input placeholder="Phone" value={form.phone} onChange={set("phone")} />
          <input placeholder="Email" value={form.email} onChange={set("email")} />
          <input placeholder="GSTIN / Tax ID" value={form.gstin} onChange={set("gstin")} />
          <input placeholder="Contact person name" value={form.contact_name} onChange={set("contact_name")} />
          <input placeholder="Contact designation" value={form.contact_designation} onChange={set("contact_designation")} />
          <input placeholder="Contact phone" value={form.contact_phone} onChange={set("contact_phone")} />
          <input placeholder="Contact email" value={form.contact_email} onChange={set("contact_email")} />
          <input type="number" placeholder="Credit limit" value={form.credit_limit} onChange={set("credit_limit")} />
          <input type="number" placeholder="Payment due (days)" value={form.payment_due_days} onChange={set("payment_due_days")} />
          <input type="number" placeholder="Default discount %" value={form.default_discount_percent} onChange={set("default_discount_percent")} />
          <input className="span-2" placeholder="Notes" value={form.notes} onChange={set("notes")} />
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
      <PageTitle title="Companies">
        <button type="button" className="secondary-btn" onClick={exportCompaniesToExcel} disabled={companies.length === 0}>
          Export Excel
        </button>
        <button type="button" onClick={openAddCompany}>+ Add company</button>
      </PageTitle>

      {showAdd && (
        <div className="modal-overlay" onClick={closeAddCompany}>
          <div className="modal-box form-modal" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>Add company</h3>
            {companyFormFields(saveNewCompany, "Add company", closeAddCompany)}
          </div>
        </div>
      )}

      <div className="guest-layout">
        <section className="card guest-list-card">
          <div className="guest-list-head">
            <input className="house-search" placeholder="Search name, GSTIN, contact, phone..."
              value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div className="guest-list">
            {filteredCompanies.map((c) => (
              <button key={c.id} type="button"
                className={`guest-row${c.id === selectedId ? " active" : ""}`}
                onClick={() => { setSelectedId(c.id); setEditing(false); setError(""); setActiveTile(null); }}>
                <span className="guest-row-name">{c.name}</span>
                <span className="muted">{c.gstin || c.phone || c.contact_name || "No details yet"}</span>
              </button>
            ))}
            {filteredCompanies.length === 0 && (
              <p className="muted">
                {companies.length === 0 ? "No companies added yet." : "No companies match your search."}
              </p>
            )}
          </div>
        </section>

        <section className="card guest-detail-card">
          {!selected && <p className="muted">Select a company to see its details.</p>}

          {selected && !editing && (
            <>
              <div className="guest-detail-head">
                <h3 style={{ margin: 0 }}>{selected.name}</h3>
                <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                  <button type="button" className="danger-outline-btn" onClick={deleteCompany}>Delete</button>
                  <button type="button" className="secondary-btn" style={{ marginTop: 0 }} onClick={startEdit}>Edit</button>
                </div>
              </div>

              <div className="guest-detail-body">
                {error && <div className="error-box">{error}</div>}

                <div className="stat-grid">
                  <div role="button" tabIndex={0} className={`stat-tile clickable${activeTile === "guests" ? " active" : ""}`}
                    onClick={() => toggleTile("guests")}>
                    <div className="stat-value">{selectedStats.guests}</div>
                    <div className="stat-label">Guests</div>
                  </div>
                  <div role="button" tabIndex={0} className={`stat-tile clickable${activeTile === "stays" ? " active" : ""}`}
                    onClick={() => toggleTile("stays")}>
                    <div className="stat-value">{selectedStats.stays}</div>
                    <div className="stat-label">Stays</div>
                  </div>
                  <div role="button" tabIndex={0} className={`stat-tile clickable${activeTile === "billed" ? " active" : ""}`}
                    onClick={() => toggleTile("billed")}>
                    <div className="stat-value">{money(selectedStats.billed)}</div>
                    <div className="stat-label">Total billed</div>
                  </div>
                  <div role="button" tabIndex={0}
                    className={`stat-tile clickable${selectedStats.due > 0 ? " alert" : ""}${activeTile === "due" ? " active" : ""}`}
                    onClick={() => toggleTile("due")}>
                    <div className="stat-value">{money(selectedStats.due)}</div>
                    <div className="stat-label">Balance due</div>
                  </div>
                </div>

                {activeTile === "guests" && (
                  <div className="stat-panel">
                    <h4>Guests of this company</h4>
                    <div className="scroll-card-body">
                    <table className="simple-table">
                      <thead><tr><th>Name</th><th>Phone</th><th>Email</th><th>Stays</th></tr></thead>
                      <tbody>
                        {selectedGuests.map((g) => (
                          <tr key={g.id}>
                            <td>{g.full_name}</td>
                            <td>{g.phone || "-"}</td>
                            <td>{g.email || "-"}</td>
                            <td>{stayCount(g.id)}</td>
                          </tr>
                        ))}
                        {selectedGuests.length === 0 && (
                          <tr><td colSpan={4} className="muted">No guests linked to this company yet. Set it on the guest's record.</td></tr>
                        )}
                      </tbody>
                    </table>
                    </div>
                  </div>
                )}

                {(activeTile === "stays" || activeTile === "billed" || activeTile === "due") && (
                  <div className="stat-panel">
                    <h4>{activeTile === "due" ? "Stays with balance due" : activeTile === "billed" ? "Billed stays" : "Stays"}</h4>
                    <div className="scroll-card-body">
                    <table className="simple-table">
                      <thead><tr><th>Guest</th><th>Code</th><th>Dates</th><th>Total</th><th>Balance</th><th>Status</th></tr></thead>
                      <tbody>
                        {staysToShow.map((b) => (
                          <tr key={b.id}>
                            <td>{guestName(b.guest_id)}</td>
                            <td>{b.booking_code}</td>
                            <td>{b.check_in_date} to {b.check_out_date}</td>
                            <td>{billByBooking[b.id] ? money(billByBooking[b.id].total_amount) : "-"}</td>
                            <td>{billByBooking[b.id] ? money(billByBooking[b.id].balance_due) : "-"}</td>
                            <td><StatusBadge status={b.status} /></td>
                          </tr>
                        ))}
                        {staysToShow.length === 0 && (
                          <tr><td colSpan={6} className="muted">No stays to show.</td></tr>
                        )}
                      </tbody>
                    </table>
                    </div>
                  </div>
                )}

                {!activeTile && (
                <div className="guest-facts">
                  <div><span className="muted">Phone</span><div>{selected.phone || "-"}</div></div>
                  <div><span className="muted">Email</span><div>{selected.email || "-"}</div></div>
                  <div><span className="muted">GSTIN / Tax ID</span><div>{selected.gstin || "-"}</div></div>
                  <div>
                    <span className="muted">Contact person</span>
                    <div>{selected.contact_name ? `${selected.contact_name}${selected.contact_designation ? ` (${selected.contact_designation})` : ""}` : "-"}</div>
                  </div>
                  <div><span className="muted">Contact phone</span><div>{selected.contact_phone || "-"}</div></div>
                  <div><span className="muted">Contact email</span><div>{selected.contact_email || "-"}</div></div>
                  <div><span className="muted">Credit limit</span><div>{moneyOrDash(selected.credit_limit)}</div></div>
                  <div><span className="muted">Payment due</span><div>{selected.payment_due_days != null ? `${selected.payment_due_days} days` : "-"}</div></div>
                  <div><span className="muted">Default discount</span><div>{selected.default_discount_percent || 0}%</div></div>
                  <div><span className="muted">Address</span><div>{selected.address || "-"}</div></div>
                  <div className="guest-notes"><span className="muted">Notes</span><div>{selected.notes || "-"}</div></div>
                </div>
                )}
              </div>
            </>
          )}

          {selected && editing && (
            <>
              <div className="guest-detail-head">
                <h3 style={{ margin: 0 }}>Edit {selected.name}</h3>
              </div>
              <div className="guest-detail-body guest-edit-body">
                {companyFormFields(saveEditedCompany, "Save changes", () => { setEditing(false); setError(""); })}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
