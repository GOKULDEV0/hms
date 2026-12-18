import { useEffect, useState } from "react";
import client from "../api/client";
import PageTitle from "../components/PageTitle";
import SmartSelect from "../components/SmartSelect";
import CustomDropdown from "../components/CustomDropdown";
import CalendarPicker from "../components/CalendarPicker";
import useEscapeKey from "../hooks/useEscapeKey";
import StatusBadge from "../components/StatusBadge";
import { money } from "../utils/format";
import { errorMessage } from "../utils/errors";
import { PRESET_PROOF_TYPES } from "../constants";

const BOOKING_TYPE_OPTIONS = [
  { value: "rooms", label: "Individual room(s)" },
  { value: "whole_house", label: "Whole house" },
];

function emptyGuestForm() {
  return {
    full_name: "", phone: "", email: "", id_proof_type: "", id_proof_number: "",
    address: "", preferences: "", company_id: "",
  };
}

function emptyBooking() {
  return {
    booking_type: "rooms", space_ids: [], check_in_date: "", check_out_date: "", stay_amount: "",
    bill_mode: "separate", billed_to: "guest",
  };
}

// Guest details for one room of a whole-house booking.
function emptyRoomGuest() {
  return {
    full_name: "", phone: "", email: "", id_proof_type: "", id_proof_number: "",
    company_id: "", stay_amount: "", guest_id: null,
  };
}

function isoPlusOneDay(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  const next = new Date(y, m - 1, d + 1);
  return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}-${String(next.getDate()).padStart(2, "0")}`;
}

function formatShort(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
}

function isoOf(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function parseIso(s) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function addDays(iso, n) {
  const d = parseIso(iso);
  d.setDate(d.getDate() + n);
  return isoOf(d);
}

function dayDiff(from, to) {
  return Math.round((parseIso(to) - parseIso(from)) / 86400000);
}

const TIMELINE_DAYS = 14;

export default function FrontDesk() {
  const [houses, setHouses] = useState([]);
  const [houseId, setHouseId] = useState(null);
  const [bookings, setBookings] = useState([]);
  const [guests, setGuests] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [error, setError] = useState("");

  const [showBookingModal, setShowBookingModal] = useState(false);
  const [form, setForm] = useState(emptyBooking());
  const [availability, setAvailability] = useState(null);

  const [guestForm, setGuestForm] = useState(emptyGuestForm());
  const [selectedGuestId, setSelectedGuestId] = useState(null);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [showGuestModal, setShowGuestModal] = useState(false);
  // Escape closes the guest master first (it sits on top), then the booking popup.
  useEscapeKey(() => setShowGuestModal(false), showGuestModal);
  useEscapeKey(() => closeBookingModal(), showBookingModal && !showGuestModal);
  const [guestModalSearch, setGuestModalSearch] = useState("");
  const [guestModalCompany, setGuestModalCompany] = useState("");
  const [timelineStart, setTimelineStart] = useState(() => isoOf(new Date()));
  const [roomGuests, setRoomGuests] = useState({}); // space_id -> guest details (whole-house bookings)

  async function loadHouses() {
    const res = await client.get("/api/houses");
    setHouses(res.data);
    if (res.data.length) setHouseId((current) => current || res.data[0].id);
  }

  async function loadGuests() {
    const res = await client.get("/api/guests");
    setGuests(res.data);
  }

  async function loadCompanies() {
    const res = await client.get("/api/companies");
    setCompanies(res.data);
  }

  async function loadBookings(id) {
    const res = await client.get(`/api/bookings`, { params: { house_id: id } });
    setBookings(res.data);
  }

  useEffect(() => { loadHouses(); loadGuests(); loadCompanies(); }, []);
  useEffect(() => {
    if (houseId) loadBookings(houseId);
  }, [houseId]);

  // Free rooms for the chosen dates; re-runs whenever the popup's house or dates change.
  useEffect(() => {
    const validDates = form.check_in_date && form.check_out_date && form.check_out_date > form.check_in_date;
    if (!showBookingModal || !houseId || !validDates) {
      setAvailability(null);
      return;
    }
    let cancelled = false;
    client.get("/api/bookings/availability", {
      params: { house_id: houseId, check_in: form.check_in_date, check_out: form.check_out_date },
    })
      .then((res) => {
        if (cancelled) return;
        setAvailability(res.data);
        const free = new Set(res.data.rooms.filter((r) => r.available).map((r) => r.space_id));
        setForm((f) => ({ ...f, space_ids: f.space_ids.filter((id) => free.has(id)) }));
      })
      .catch((err) => {
        if (cancelled) return;
        setAvailability(null);
        setError(errorMessage(err, "Could not check room availability for these dates"));
      });
    return () => { cancelled = true; };
  }, [showBookingModal, houseId, form.check_in_date, form.check_out_date]);

  const proofTypeOptions = [...new Set([...PRESET_PROOF_TYPES, ...guests.map((g) => g.id_proof_type).filter(Boolean)])];

  const nameQuery = guestForm.full_name.trim().toLowerCase();
  const nameSuggestions = nameQuery
    ? guests.filter((g) => g.full_name.toLowerCase().includes(nameQuery)).slice(0, 8)
    : [];

  const filteredModalGuests = guests.filter((g) => {
    const q = guestModalSearch.trim().toLowerCase();
    const matchesSearch = !q || g.full_name.toLowerCase().includes(q) || (g.phone || "").includes(q);
    const matchesCompany = !guestModalCompany || String(g.company_id) === guestModalCompany;
    return matchesSearch && matchesCompany;
  });

  function openBookingModal(preset = {}) {
    setError("");
    setForm({ ...emptyBooking(), ...preset });
    setRoomGuests({});
    setGuestForm(emptyGuestForm());
    setSelectedGuestId(null);
    setAvailability(null);
    setShowBookingModal(true);
  }

  function closeBookingModal() {
    setShowBookingModal(false);
    setShowSuggestions(false);
  }

  // One room per booking: picking a room replaces the previous pick.
  function toggleRoom(id) {
    setForm((f) => ({
      ...f,
      space_ids: f.space_ids.includes(id) ? [] : [id],
    }));
  }

  function selectGuest(g) {
    setGuestForm({
      full_name: g.full_name,
      phone: g.phone || "",
      email: g.email || "",
      id_proof_type: g.id_proof_type || "",
      id_proof_number: g.id_proof_number || "",
      address: g.address || "",
      preferences: g.preferences || "",
      company_id: g.company_id ? String(g.company_id) : "",
    });
    setSelectedGuestId(g.id);
    setShowSuggestions(false);
    setShowGuestModal(false);
  }

  function clearGuest() {
    setGuestForm(emptyGuestForm());
    setSelectedGuestId(null);
  }

  function setRoomGuest(spaceId, patch) {
    setRoomGuests((prev) => ({ ...prev, [spaceId]: { ...emptyRoomGuest(), ...prev[spaceId], ...patch } }));
  }

  // Typing an existing guest's full name fills that room's details from the guest master.
  function pickRoomGuestName(spaceId, value) {
    const match = guests.find((g) => g.full_name.toLowerCase() === value.trim().toLowerCase());
    setRoomGuest(spaceId, match
      ? {
        full_name: match.full_name,
        phone: match.phone || "",
        email: match.email || "",
        id_proof_type: match.id_proof_type || "",
        id_proof_number: match.id_proof_number || "",
        company_id: match.company_id ? String(match.company_id) : "",
        guest_id: match.id,
      }
      : { full_name: value, guest_id: null });
  }

  async function createWholeHouseBooking() {
    if (!datesChosen) {
      setError("Pick check-in and check-out dates first");
      return;
    }
    if (timelineRooms.length === 0) {
      setError("This house has no rooms yet");
      return;
    }
    const missing = timelineRooms.find((r) => !(roomGuests[r.id]?.full_name || "").trim());
    if (missing) {
      setError(`Enter the guest name for room ${missing.name}`);
      return;
    }
    try {
      const rooms = [];
      for (const r of timelineRooms) {
        const rg = roomGuests[r.id];
        const guestPayload = {
          ...emptyGuestForm(),
          full_name: rg.full_name.trim(),
          phone: rg.phone,
          email: rg.email,
          id_proof_type: rg.id_proof_type,
          id_proof_number: rg.id_proof_number,
          company_id: rg.company_id ? Number(rg.company_id) : null,
        };
        let guestId = rg.guest_id;
        if (guestId) {
          await client.put(`/api/guests/${guestId}`, guestPayload);
        } else {
          const res = await client.post("/api/guests", guestPayload);
          guestId = res.data.id;
        }
        rooms.push({
          space_id: r.id,
          guest_id: guestId,
          stay_amount: rg.stay_amount !== "" ? Number(rg.stay_amount) : null,
        });
      }
      await client.post("/api/bookings/group", {
        house_id: houseId,
        check_in_date: form.check_in_date,
        check_out_date: form.check_out_date,
        bill_mode: form.bill_mode,
        billed_to: form.billed_to,
        rooms,
      });
      setShowBookingModal(false);
      loadGuests();
      loadBookings(houseId);
    } catch (err) {
      setError(errorMessage(err, "Could not create the bookings"));
    }
  }

  function renderRoomGuestsCol() {
    return (
      <div className="booking-col">
        <div className="booking-col-title">Guest for each room</div>
        <datalist id="room-guest-names">
          {guests.map((g) => <option key={g.id} value={g.full_name} />)}
        </datalist>
        {timelineRooms.length === 0 && <p className="muted">This house has no rooms yet.</p>}
        <div className="room-guest-list">
          {timelineRooms.map((r) => {
            const rg = roomGuests[r.id] || emptyRoomGuest();
            return (
              <div key={r.id} className="room-guest-card">
                <div className="room-guest-head">{r.name}</div>
                <div className="booking-grid2">
                  <input className="span-2" list="room-guest-names" placeholder="Guest name" value={rg.full_name}
                    onChange={(e) => pickRoomGuestName(r.id, e.target.value)} />
                  <input placeholder="Phone" value={rg.phone}
                    onChange={(e) => setRoomGuest(r.id, { phone: e.target.value })} />
                  <input placeholder="Email" value={rg.email}
                    onChange={(e) => setRoomGuest(r.id, { email: e.target.value })} />
                  <CustomDropdown placeholder="ID proof type" value={rg.id_proof_type || null} allowCustom={false}
                    options={proofTypeOptions}
                    onChange={(v) => setRoomGuest(r.id, { id_proof_type: v })} />
                  <input placeholder="ID proof number" value={rg.id_proof_number}
                    onChange={(e) => setRoomGuest(r.id, { id_proof_number: e.target.value })} />
                  <div className="span-2">
                    <CustomDropdown placeholder="No company" value={rg.company_id || null} allowCustom={false}
                      options={companies.map((c) => ({ value: String(c.id), label: c.name }))}
                      onChange={(v) => setRoomGuest(r.id, { company_id: v })} />
                  </div>
                  <input className="span-2" type="number" min="0" step="0.01" placeholder="Stay amount for this room (₹)"
                    value={rg.stay_amount}
                    onChange={(e) => setRoomGuest(r.id, { stay_amount: e.target.value })} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  async function createBooking(e) {
    e.preventDefault();
    setError("");
    if (isWhole) {
      await createWholeHouseBooking();
      return;
    }
    if (!guestForm.full_name.trim()) {
      setError("Enter the guest's name");
      return;
    }
    if (!form.check_in_date || !form.check_out_date || form.check_out_date <= form.check_in_date) {
      setError("Choose a check-out date after check-in");
      return;
    }
    if (form.space_ids.length === 0) {
      setError("Select at least one room");
      return;
    }
    try {
      const guestPayload = {
        ...guestForm,
        company_id: guestForm.company_id ? Number(guestForm.company_id) : null,
      };
      let guestId = selectedGuestId;
      if (guestId) {
        await client.put(`/api/guests/${guestId}`, guestPayload);
      } else {
        const res = await client.post("/api/guests", guestPayload);
        guestId = res.data.id;
      }

      await client.post("/api/bookings", {
        ...form,
        house_id: houseId,
        guest_id: guestId,
        space_ids: form.space_ids.map(Number),
        stay_amount: form.stay_amount !== "" ? Number(form.stay_amount) : null,
      });
      setShowBookingModal(false);
      loadGuests();
      loadBookings(houseId);
    } catch (err) {
      setError(err.response?.data?.detail || "Could not create booking");
    }
  }

  async function doAction(bookingId, action) {
    await client.post(`/api/bookings/${bookingId}/${action}`);
    loadBookings(houseId);
  }

  const datesChosen = form.check_in_date && form.check_out_date && form.check_out_date > form.check_in_date;
  const isWhole = form.booking_type === "whole_house";

  const todayIso = isoOf(new Date());
  const timelineDays = Array.from({ length: TIMELINE_DAYS }, (_, i) => addDays(timelineStart, i));
  const currentHouse = houses.find((h) => h.id === houseId);
  const timelineRooms = currentHouse ? currentHouse.spaces.filter((s) => s.kind === "room") : [];
  const liveBookings = bookings.filter((b) => b.status !== "cancelled");

  function bookingsForRoom(room) {
    return liveBookings.filter((b) => b.booking_type === "whole_house" || (b.room_ids || []).includes(room.id));
  }

  function roomBusyOn(room, day) {
    return bookingsForRoom(room).some((b) => b.check_in_date <= day && day < b.check_out_date);
  }

  // One bar per booking for this room, clipped to the visible window (start/end are day indexes).
  function barsFor(room) {
    return bookingsForRoom(room)
      .map((b) => ({
        b,
        start: Math.max(0, dayDiff(timelineStart, b.check_in_date)),
        end: Math.min(TIMELINE_DAYS, dayDiff(timelineStart, b.check_out_date)),
      }))
      .filter((x) => x.end > x.start);
  }
  return (
    <div>
      <PageTitle title="Front Desk">
        <button type="button" onClick={() => openBookingModal()}>+ New booking</button>
      </PageTitle>

      <section className="card">
        <div className="tl-toolbar">
          <div className="tl-nav">
            <button type="button" className="secondary-btn" aria-label="Previous week"
              onClick={() => setTimelineStart(addDays(timelineStart, -7))}>&lsaquo;</button>
            <strong className="tl-range">{formatShort(timelineStart)} to {formatShort(addDays(timelineStart, TIMELINE_DAYS - 1))}</strong>
            <button type="button" className="secondary-btn" aria-label="Next week"
              onClick={() => setTimelineStart(addDays(timelineStart, 7))}>&rsaquo;</button>
            <button type="button" className="link-btn" onClick={() => setTimelineStart(isoOf(new Date()))}>Today</button>
            <div className="tl-house">
              <CustomDropdown value={houseId ? String(houseId) : null} allowCustom={false}
                placeholder="Select house"
                options={houses.map((h) => ({ value: String(h.id), label: h.name }))}
                onChange={(v) => setHouseId(Number(v))} />
            </div>
          </div>
          <div className="tl-legend">
            <span><i className="tl-swatch booked" />Booked</span>
            <span><i className="tl-swatch checked_in" />Checked in</span>
            <span><i className="tl-swatch checked_out" />Checked out</span>
            <span className="muted">Click an empty day to book that room</span>
          </div>
        </div>

        <div className="tl-wrap">
          <div className="tl-grid">
            <div className="tl-head" style={{ gridRow: 1, gridColumn: 1 }}>Room</div>
            {timelineDays.map((d, i) => (
              <div key={d} className={`tl-head${d === todayIso ? " today" : ""}`} style={{ gridRow: 1, gridColumn: i + 2 }}>
                {parseIso(d).toLocaleDateString("en-GB", { weekday: "short" })}
                <br />
                {parseIso(d).getDate()}
              </div>
            ))}

            {timelineRooms.map((room, ri) => {
              const row = ri + 2;
              return (
                <div key={room.id} style={{ display: "contents" }}>
                  <div className="tl-room" style={{ gridRow: row, gridColumn: 1 }}>{room.name}</div>
                  {timelineDays.map((d, i) => {
                    const busy = roomBusyOn(room, d);
                    return (
                      <button key={d} type="button" className="tl-cell" disabled={busy}
                        title={busy ? "Booked" : "Book this room"}
                        style={{ gridRow: row, gridColumn: i + 2 }}
                        onClick={() => openBookingModal({
                          booking_type: "rooms",
                          space_ids: [room.id],
                          check_in_date: d,
                          check_out_date: addDays(d, 1),
                        })} />
                    );
                  })}
                  {barsFor(room).map(({ b, start, end }) => (
                    <div key={`${room.id}-${b.id}`} className={`tl-bar ${b.status}`}
                      style={{ gridRow: row, gridColumn: `${start + 2} / ${end + 2}` }}>
                      {b.guest_name || "Booking"}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
        {timelineRooms.length === 0 && <p className="muted">This house has no rooms yet.</p>}
      </section>

      <section className="card">
        <h3>Bookings for this house</h3>
        <div className="scroll-card-body">
        <table className="simple-table">
          <thead>
            <tr>
              <th>Code</th><th>Guest</th><th>Rooms</th><th>Check-in</th><th>Check-out</th>
              <th>Type</th><th>Stay amount</th><th>Status</th><th></th>
            </tr>
          </thead>
          <tbody>
            {bookings.map((b) => (
              <tr key={b.id}>
                <td>{b.booking_code}</td>
                <td>{b.guest_name || "-"}</td>
                <td>{b.booking_type === "whole_house" ? "All rooms" : (b.room_names.join(", ") || "-")}</td>
                <td>{b.check_in_date}</td>
                <td>{b.check_out_date}</td>
                <td>{b.booking_type === "whole_house" ? "Whole house" : "Rooms"}</td>
                <td>
                  {b.stay_amount != null ? money(b.stay_amount)
                    : b.price_per_night != null ? `${money(b.price_per_night)} / night` : "-"}
                </td>
                <td><StatusBadge status={b.status} /></td>
                <td>
                  {b.status === "booked" && <button className="link-btn" onClick={() => doAction(b.id, "check-in")}>Check-in</button>}
                  {b.status === "checked_in" && <button className="link-btn" onClick={() => doAction(b.id, "check-out")}>Check-out</button>}
                  {b.status === "booked" && <button className="link-btn danger" onClick={() => doAction(b.id, "cancel")}>Cancel</button>}
                </td>
              </tr>
            ))}
            {bookings.length === 0 && (
              <tr><td colSpan={9} className="muted">No bookings for this house yet.</td></tr>
            )}
          </tbody>
        </table>
        </div>
      </section>

      {showBookingModal && (
        <div className="modal-overlay" onClick={closeBookingModal}>
          <div className="modal-box booking-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>New booking</h3>
              <div className="modal-header-actions">
                <button type="button" className="secondary-btn" onClick={() => setShowGuestModal(true)}>Guest master</button>
                <button type="button" className="secondary-btn" onClick={closeBookingModal}>Close</button>
              </div>
            </div>

            {selectedGuestId && (
              <div className="booking-guest-strip">
                <span>
                  <span className="muted">Guest:</span> {guestForm.full_name}{guestForm.phone ? ` · ${guestForm.phone}` : ""}
                </span>
                <button type="button" className="link-btn" onClick={clearGuest}>Clear guest</button>
              </div>
            )}

            {error && <div className="error-box">{error}</div>}

            <form className="booking-form" onSubmit={createBooking}>
              {!isWhole && (
              <div className="booking-name-row">
                <div className="guest-typeahead">
                  <input
                    placeholder="Guest name"
                    value={guestForm.full_name}
                    onChange={(e) => {
                      const v = e.target.value;
                      setGuestForm({ ...guestForm, full_name: v });
                      if (!v) setSelectedGuestId(null);
                      setShowSuggestions(true);
                    }}
                    onFocus={() => setShowSuggestions(true)}
                    onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
                  />
                  {showSuggestions && nameSuggestions.length > 0 && (
                    <div className="typeahead-suggestions">
                      {nameSuggestions.map((g) => (
                        <div key={g.id} className="typeahead-item" onMouseDown={() => selectGuest(g)}>
                          {g.full_name}{g.company_name ? ` (${g.company_name})` : ""}
                          {g.phone ? <span className="muted"> &middot; {g.phone}</span> : null}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              )}

              <div className="booking-cols">
                {isWhole ? renderRoomGuestsCol() : (
                <div className="booking-col">
                  <div className="booking-col-title">Guest details</div>
                  <div className="booking-grid2">
                    <input placeholder="Phone" value={guestForm.phone}
                      onChange={(e) => setGuestForm({ ...guestForm, phone: e.target.value })} />
                    <input placeholder="Email" value={guestForm.email}
                      onChange={(e) => setGuestForm({ ...guestForm, email: e.target.value })} />
                    <SmartSelect placeholder="ID proof type" value={guestForm.id_proof_type} options={proofTypeOptions}
                      onChange={(v) => setGuestForm({ ...guestForm, id_proof_type: v })} />
                    <input placeholder="ID proof number" value={guestForm.id_proof_number}
                      onChange={(e) => setGuestForm({ ...guestForm, id_proof_number: e.target.value })} />
                    <input className="span-2" placeholder="Address" value={guestForm.address}
                      onChange={(e) => setGuestForm({ ...guestForm, address: e.target.value })} />
                    <input className="span-2" placeholder="Preferences / notes" value={guestForm.preferences}
                      onChange={(e) => setGuestForm({ ...guestForm, preferences: e.target.value })} />
                    <select className="span-2" value={guestForm.company_id}
                      onChange={(e) => setGuestForm({ ...guestForm, company_id: e.target.value })}>
                      <option value="">No company</option>
                      {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </div>
                  {selectedGuestId && (
                    <span className="muted">Editing an existing guest &mdash; changes here update their master record.</span>
                  )}
                </div>
                )}

                <div className="booking-col">
                  <div className="booking-col-title">Stay</div>
                  <CustomDropdown value={form.booking_type} allowCustom={false} options={BOOKING_TYPE_OPTIONS}
                    onChange={(v) => setForm({ ...form, booking_type: v, space_ids: [] })} />
                  <div className="booking-grid2">
                    <CalendarPicker placeholder="Check-in date" value={form.check_in_date}
                      onChange={(v) => setForm({
                        ...form,
                        check_in_date: v,
                        check_out_date: form.check_out_date && form.check_out_date <= v ? "" : form.check_out_date,
                      })} />
                    <CalendarPicker placeholder="Check-out date" value={form.check_out_date}
                      minDate={isoPlusOneDay(form.check_in_date)}
                      onChange={(v) => setForm({ ...form, check_out_date: v })} />
                  </div>
                  {!isWhole && (
                    <input type="number" min="0" step="0.01" placeholder="Total stay amount (₹)" value={form.stay_amount}
                      onChange={(e) => setForm({ ...form, stay_amount: e.target.value })} />
                  )}

                  <div className="booking-col-title">Bill</div>
                  {isWhole && (
                    <div className="bill-options">
                      <label>
                        <input type="radio" name="bill-mode" checked={form.bill_mode === "unified"}
                          onChange={() => setForm({ ...form, bill_mode: "unified" })} />
                        One unified bill for all rooms
                      </label>
                      <label>
                        <input type="radio" name="bill-mode" checked={form.bill_mode === "separate"}
                          onChange={() => setForm({ ...form, bill_mode: "separate" })} />
                        Separate bill per room
                      </label>
                    </div>
                  )}
                  <div className="bill-options">
                    <span className="muted">
                      {isWhole && form.bill_mode === "unified"
                        ? "Bill to (the first room's guest, or their company)"
                        : "Bill to"}
                    </span>
                    <label>
                      <input type="radio" name="bill-to" checked={form.billed_to === "guest"}
                        onChange={() => setForm({ ...form, billed_to: "guest" })} />
                      Guest
                    </label>
                    <label>
                      <input type="radio" name="bill-to" checked={form.billed_to === "company"}
                        onChange={() => setForm({ ...form, billed_to: "company" })} />
                      Company
                    </label>
                  </div>
                </div>

                <div className="booking-col booking-rooms-col">
                  <div className="booking-col-title">Rooms for these dates</div>
                  {!datesChosen && (
                    <p className="muted">Pick check-in and check-out to see free rooms.</p>
                  )}
                  {datesChosen && form.booking_type === "rooms" && availability && availability.rooms.length === 0 && (
                    <p className="muted">This house has no rooms yet.</p>
                  )}
                  {datesChosen && form.booking_type === "rooms" && availability && availability.rooms.length > 0 && (
                    <div className="avail-list">
                      {availability.rooms.map((r) => (
                        <label key={r.space_id} className={`avail-row${r.available ? "" : " booked"}`}>
                          <span className="avail-name">
                            <input type="radio" name="booking-room" disabled={!r.available}
                              checked={form.space_ids.includes(r.space_id)}
                              onChange={() => toggleRoom(r.space_id)} />
                            {r.name}
                          </span>
                          <span className="avail-status">
                            {r.available
                              ? "Free"
                              : `Booked by ${r.booked_by || "guest"}, ${formatShort(r.booked_from)} to ${formatShort(r.booked_to)}`}
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                  {datesChosen && form.booking_type === "whole_house" && availability && (
                    <p className="muted">
                      {availability.rooms.every((r) => r.available)
                        ? "The whole house is free for these dates."
                        : "The whole house is not free: some rooms are booked for these dates."}
                    </p>
                  )}
                </div>
              </div>

              <div className="modal-actions booking-footer">
                <button type="button" className="secondary-btn" onClick={closeBookingModal}>Cancel</button>
                <button type="submit">Book</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showGuestModal && (
        <div className="modal-overlay" onClick={() => setShowGuestModal(false)}>
          <div className="modal-box guest-master-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Guest master</h3>
              <div className="modal-header-actions">
                <button type="button" className="secondary-btn" onClick={() => setShowGuestModal(false)}>Close</button>
              </div>
            </div>
            <div className="guest-master-filters">
              <input placeholder="Search name or phone..." value={guestModalSearch}
                onChange={(e) => setGuestModalSearch(e.target.value)} />
              <CustomDropdown value={guestModalCompany || "all"} allowCustom={false}
                options={[
                  { value: "all", label: "All companies" },
                  ...companies.map((c) => ({ value: String(c.id), label: c.name })),
                ]}
                onChange={(v) => setGuestModalCompany(v === "all" ? "" : v)} />
            </div>
            <div className="guest-master-list">
              <table>
                <thead>
                  <tr><th>Name</th><th>Phone</th><th>Company</th><th>ID Proof</th><th></th></tr>
                </thead>
                <tbody>
                  {filteredModalGuests.map((g) => (
                    <tr key={g.id}>
                      <td>{g.full_name}</td>
                      <td>{g.phone || "-"}</td>
                      <td>{g.company_name || "-"}</td>
                      <td>{g.id_proof_type || "-"}</td>
                      <td><button type="button" className="secondary-btn" onClick={() => selectGuest(g)}>Select</button></td>
                    </tr>
                  ))}
                  {filteredModalGuests.length === 0 && (
                    <tr><td colSpan={5} className="muted">No guests match.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
