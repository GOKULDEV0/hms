import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  Ban,
  BedDouble,
  CalendarCheck,
  ChevronLeft,
  ChevronRight,
  LogIn,
  LogOut,
  Pencil,
  Plus,
  Receipt,
  Search,
  Trash2,
  Users,
} from "lucide-react";
import client from "../api/client";
import { useAuth } from "../context/AuthContext";
import PageTitle from "../components/PageTitle";
import CustomDropdown from "../components/CustomDropdown";
import CalendarPicker from "../components/CalendarPicker";
import StatusBadge from "../components/StatusBadge";
import Drawer from "../components/Drawer";
import Modal from "../components/Modal";
import ConfirmDialog from "../components/ConfirmDialog";
import EmptyState from "../components/EmptyState";
import { toastError, toastSuccess } from "../components/ErrorToast";
import { localDateISO, money } from "../utils/format";
import { errorMessage } from "../utils/errors";
import { PRESET_PROOF_TYPES } from "../constants";

const BOOKING_TYPE_OPTIONS = [
  { value: "rooms", label: "Individual room(s)" },
  { value: "whole_house", label: "Whole house" },
];

const STATUS_CHIPS = [
  { value: "all", label: "All" },
  { value: "booked", label: "Booked" },
  { value: "checked_in", label: "Checked in" },
  { value: "checked_out", label: "Checked out" },
  { value: "cancelled", label: "Cancelled" },
];

const TIMELINE_DAYS = 14;

function emptyGuestForm() {
  return {
    full_name: "", phone: "", email: "", id_proof_type: "", id_proof_number: "",
    address: "", preferences: "", company_id: "",
  };
}

function emptyBooking() {
  return {
    booking_type: "rooms", space_ids: [], check_in_date: "", check_out_date: "", stay_amount: "",
    bill_mode: "separate", billed_to: "guest", adults: "1", children: "0", notes: "",
  };
}

function emptyRoomGuest() {
  return {
    full_name: "", phone: "", email: "", id_proof_type: "", id_proof_number: "",
    company_id: "", stay_amount: "", guest_id: null,
  };
}

function parseIso(s) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function addDays(iso, n) {
  const d = parseIso(iso);
  d.setDate(d.getDate() + n);
  return localDateISO(d);
}

function dayDiff(from, to) {
  return Math.round((parseIso(to) - parseIso(from)) / 86400000);
}

function formatShort(iso) {
  if (!iso) return "";
  return parseIso(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
}

function initialsOf(name) {
  return (name || "G").split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
}

export default function FrontDesk() {
  const { user } = useAuth();
  const canDelete = ["admin", "manager"].includes(user?.role);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [houses, setHouses] = useState([]);
  const [houseId, setHouseId] = useState(null);
  const [bookings, setBookings] = useState([]);
  const [guests, setGuests] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  // Reservation Slide-Over Drawer (Cloudbeds / Mews pattern)
  const [activeBooking, setActiveBooking] = useState(null);
  const [drawerTab, setDrawerTab] = useState("details");
  const [drawerBill, setDrawerBill] = useState(null);
  const [drawerOrders, setDrawerOrders] = useState([]);
  const [drawerErr, setDrawerErr] = useState("");
  const [confirmAction, setConfirmAction] = useState(null); // { booking, action, label, danger, isGroup? }
  const [actionBusy, setActionBusy] = useState(false);

  // Edit Booking Modal
  const [editModal, setEditModal] = useState(null); // { booking, form, avail }
  const [editError, setEditError] = useState("");

  // Booking Modal + Guest Master
  const [showBookingModal, setShowBookingModal] = useState(false);
  const [form, setForm] = useState(emptyBooking());
  const [availability, setAvailability] = useState(null);
  const [guestForm, setGuestForm] = useState(emptyGuestForm());
  const [selectedGuestId, setSelectedGuestId] = useState(null);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [showGuestModal, setShowGuestModal] = useState(false);
  const [guestModalSearch, setGuestModalSearch] = useState("");
  const [guestModalCompany, setGuestModalCompany] = useState("");
  const [timelineStart, setTimelineStart] = useState(() => localDateISO());
  const [roomGuests, setRoomGuests] = useState({});
  const [submitting, setSubmitting] = useState(false);

  async function loadHouses() {
    try {
      const res = await client.get("/api/houses");
      setHouses(res.data);
      if (res.data.length) setHouseId((cur) => cur || res.data[0].id);
    } catch (err) {
      setError(errorMessage(err, "Could not load properties"));
    } finally {
      setLoading(false);
    }
  }

  async function loadGuests() {
    try {
      const res = await client.get("/api/guests");
      setGuests(res.data);
    } catch (err) { toastError(err, "Could not load guests"); }
  }

  async function loadCompanies() {
    try {
      const res = await client.get("/api/companies");
      setCompanies(res.data);
    } catch (err) { toastError(err, "Could not load companies"); }
  }

  async function loadBookings(id) {
    try {
      const res = await client.get("/api/bookings", { params: { house_id: id } });
      setBookings(res.data);
    } catch (err) {
      setError(errorMessage(err, "Could not load bookings"));
    }
  }

  useEffect(() => { loadHouses(); loadGuests(); loadCompanies(); }, []);
  useEffect(() => {
    if (houseId) loadBookings(houseId);
  }, [houseId]);

  useEffect(() => {
    const guestParam = searchParams.get("guest");
    if (guestParam && guests.length > 0 && houseId) {
      const g = guests.find((x) => String(x.id) === String(guestParam));
      if (g) {
        openBookingModal();
        selectGuest(g);
        setSearchParams({}, { replace: true });
      }
    }
  }, [guests, houseId, searchParams]);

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
        setError(errorMessage(err, "Could not check room availability"));
      });
    return () => { cancelled = true; };
  }, [showBookingModal, houseId, form.check_in_date, form.check_out_date]);

  async function openBookingDrawer(booking) {
    setActiveBooking(booking);
    setDrawerTab("details");
    setDrawerBill(null);
    setDrawerOrders([]);
    setDrawerErr("");
    try {
      const [bRes, oRes] = await Promise.all([
        client.get(`/api/bills/booking/${booking.id}`).catch(() => null),
        client.get(`/api/bills/booking/${booking.id}/room-service`).catch(() => ({ data: [] })),
      ]);
      if (bRes) setDrawerBill(bRes.data);
      setDrawerOrders(oRes?.data || []);
    } catch { /* non-fatal */ }
  }

  async function executeBookingAction() {
    if (!confirmAction) return;
    setActionBusy(true);
    setDrawerErr("");
    setError("");
    try {
      if (confirmAction.action === "delete") {
        await client.delete(`/api/bookings/${confirmAction.booking.id}?force=true`);
        await loadBookings(houseId);
        if (activeBooking && activeBooking.id === confirmAction.booking.id) setActiveBooking(null);
        toastSuccess("Booking deleted");
        setConfirmAction(null);
        return;
      }
      if (confirmAction.isGroup) {
        await client.post(`/api/bookings/group/${confirmAction.booking.group_code}/${confirmAction.action}`);
        await loadBookings(houseId);
        setActiveBooking(null);
        toastSuccess(`Group ${confirmAction.action.replace("-", " ")} completed`);
        setConfirmAction(null);
        return;
      }
      const res = await client.post(`/api/bookings/${confirmAction.booking.id}/${confirmAction.action}`);
      await loadBookings(houseId);
      if (activeBooking && activeBooking.id === confirmAction.booking.id) {
        setActiveBooking(res.data);
        const bRes = await client.get(`/api/bills/booking/${res.data.id}`).catch(() => null);
        if (bRes) setDrawerBill(bRes.data);
      }
      toastSuccess(`Booking ${confirmAction.action.replace("-", " ")} done`);
      setConfirmAction(null);
    } catch (err) {
      const msg = errorMessage(err, `Could not ${confirmAction.action} booking`);
      setDrawerErr(msg);
      setError(msg);
      setConfirmAction(null);
    } finally {
      setActionBusy(false);
    }
  }

  function requestAction(booking, action, isGroup = false) {
    const dueWarn = action === "check-out" && drawerBill && drawerBill.balance_due > 0 && activeBooking?.id === booking.id
      ? ` Note: Balance due is ${money(drawerBill.balance_due)}.`
      : "";
    const meta = {
      "check-in": { label: isGroup ? "Check In Entire Group" : "Check In Guest", desc: isGroup ? `Check in all booked rooms in group ${booking.group_code}?` : `Check in ${booking.guest_name || "guest"} (${booking.booking_code})?`, danger: false },
      "check-out": { label: isGroup ? "Check Out Entire Group" : "Check Out Guest", desc: (isGroup ? `Check out all in-house rooms in group ${booking.group_code}?` : `Check out ${booking.guest_name || "guest"} (${booking.booking_code})? Cleaning tasks will be queued automatically.`) + dueWarn, danger: false },
      cancel: { label: isGroup ? "Cancel Entire Group" : "Cancel Booking", desc: isGroup ? `Cancel all booked rooms in group ${booking.group_code}?` : `Cancel booking ${booking.booking_code} for ${booking.guest_name || "guest"}? Unpaid room charges will be cleared.`, danger: true },
      delete: { label: "Delete Booking", desc: `Permanently delete booking ${booking.booking_code} and its linked records?`, danger: true },
    }[action];
    setConfirmAction({ booking, action, isGroup, ...meta });
  }

  async function openEditBooking(b) {
    setEditError("");
    const init = {
      guest_id: String(b.guest_id),
      booking_type: b.booking_type,
      space_ids: b.room_ids || [],
      check_in_date: b.check_in_date,
      check_out_date: b.check_out_date,
      stay_amount: b.stay_amount != null ? String(b.stay_amount) : "",
      adults: String(b.adults ?? 1),
      children: String(b.children ?? 0),
      notes: b.notes || "",
    };
    setEditModal({ booking: b, form: init, avail: null });
    try {
      const av = await client.get("/api/bookings/availability", {
        params: { house_id: b.house_id, check_in: b.check_in_date, check_out: b.check_out_date, exclude_booking_id: b.id },
      });
      setEditModal((prev) => (prev ? { ...prev, avail: av.data } : null));
    } catch { /* non-fatal */ }
  }

  async function refreshEditAvail(b, checkIn, checkOut) {
    if (!checkIn || !checkOut || checkOut <= checkIn) return;
    try {
      const av = await client.get("/api/bookings/availability", {
        params: { house_id: b.house_id, check_in: checkIn, check_out: checkOut, exclude_booking_id: b.id },
      });
      setEditModal((prev) => (prev && prev.booking.id === b.id ? { ...prev, avail: av.data } : prev));
    } catch { /* ignore */ }
  }

  async function saveEditBooking(e) {
    e.preventDefault();
    if (!editModal) return;
    const { booking, form: f } = editModal;
    setEditError("");
    if (!f.check_in_date || !f.check_out_date || f.check_out_date <= f.check_in_date) {
      return setEditError("Check-out date must be after check-in date");
    }
    if (f.booking_type === "rooms" && (!f.space_ids || f.space_ids.length === 0)) {
      return setEditError("Select at least one room");
    }
    setSubmitting(true);
    try {
      const res = await client.put(`/api/bookings/${booking.id}`, {
        guest_id: Number(f.guest_id),
        booking_type: f.booking_type,
        space_ids: f.booking_type === "rooms" ? f.space_ids.map(Number) : undefined,
        check_in_date: f.check_in_date,
        check_out_date: f.check_out_date,
        stay_amount: f.stay_amount !== "" ? Number(f.stay_amount) : null,
        adults: Number(f.adults) || 1,
        children: Number(f.children) || 0,
        notes: f.notes.trim() || null,
      });
      setEditModal(null);
      toastSuccess("Booking updated");
      await loadBookings(houseId);
      if (activeBooking && activeBooking.id === booking.id) {
        setActiveBooking(res.data);
        const bRes = await client.get(`/api/bills/booking/${res.data.id}`).catch(() => null);
        if (bRes) setDrawerBill(bRes.data);
      }
    } catch (err) {
      setEditError(errorMessage(err, "Could not update booking"));
    } finally {
      setSubmitting(false);
    }
  }

  const proofTypeOptions = useMemo(
    () => [...new Set([...PRESET_PROOF_TYPES, ...guests.map((g) => g.id_proof_type).filter(Boolean)])],
    [guests]
  );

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

  function setRoomGuest(spaceId, patch) {
    setRoomGuests((prev) => ({ ...prev, [spaceId]: { ...emptyRoomGuest(), ...prev[spaceId], ...patch } }));
  }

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

  const datesChosen = form.check_in_date && form.check_out_date && form.check_out_date > form.check_in_date;
  const isWhole = form.booking_type === "whole_house";
  const currentHouse = houses.find((h) => h.id === houseId);
  const timelineRooms = currentHouse ? currentHouse.spaces.filter((s) => s.kind === "room" && s.is_bookable !== false) : [];
  const todayIso = localDateISO();
  const timelineDays = Array.from({ length: TIMELINE_DAYS }, (_, i) => addDays(timelineStart, i));
  const liveBookings = bookings.filter((b) => b.status !== "cancelled");

  async function createWholeHouseBooking() {
    if (!datesChosen) return setError("Pick check-in and check-out dates first");
    if (timelineRooms.length === 0) return setError("This house has no bookable rooms yet");
    if (availability && !availability.rooms.every((r) => r.available)) {
      return setError("Some rooms are already booked for these dates");
    }
    const missing = timelineRooms.find((r) => !(roomGuests[r.id]?.full_name || "").trim());
    if (missing) return setError(`Enter the guest name for room ${missing.name}`);

    setSubmitting(true);
    try {
      const rooms = [];
      for (const r of timelineRooms) {
        const rg = roomGuests[r.id];
        let guestId = rg.guest_id;
        if (guestId) {
          const patch = {
            full_name: rg.full_name.trim(),
            phone: rg.phone,
            id_proof_type: rg.id_proof_type,
            id_proof_number: rg.id_proof_number,
            company_id: rg.company_id ? Number(rg.company_id) : null,
          };
          if (rg.email) patch.email = rg.email;
          await client.put(`/api/guests/${guestId}`, patch);
        } else {
          guestId = (await client.post("/api/guests", {
            ...emptyGuestForm(),
            full_name: rg.full_name.trim(),
            phone: rg.phone,
            email: rg.email,
            id_proof_type: rg.id_proof_type,
            id_proof_number: rg.id_proof_number,
            company_id: rg.company_id ? Number(rg.company_id) : null,
          })).data.id;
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
    } finally {
      setSubmitting(false);
    }
  }

  async function createBooking(e) {
    e.preventDefault();
    setError("");
    if (isWhole) {
      await createWholeHouseBooking();
      return;
    }
    if (!guestForm.full_name.trim()) return setError("Enter the guest's name");
    if (!datesChosen) return setError("Choose a check-out date after check-in");
    if (form.space_ids.length === 0) return setError("Select at least one room");

    setSubmitting(true);
    try {
      const guestPayload = {
        ...guestForm,
        company_id: guestForm.company_id ? Number(guestForm.company_id) : null,
      };
      let guestId = selectedGuestId;
      if (guestId) await client.put(`/api/guests/${guestId}`, guestPayload);
      else guestId = (await client.post("/api/guests", guestPayload)).data.id;

      await client.post("/api/bookings", {
        ...form,
        house_id: houseId,
        guest_id: guestId,
        space_ids: form.space_ids.map(Number),
        stay_amount: form.stay_amount !== "" ? Number(form.stay_amount) : null,
        adults: Number(form.adults) || 1,
        children: Number(form.children) || 0,
        notes: (form.notes || "").trim() || null,
      });
      setShowBookingModal(false);
      toastSuccess("Booking confirmed");
      loadGuests();
      loadBookings(houseId);
    } catch (err) {
      setError(errorMessage(err, "Could not create booking"));
    } finally {
      setSubmitting(false);
    }
  }

  function bookingsForRoom(room) {
    return liveBookings.filter((b) => b.booking_type === "whole_house" || (b.room_ids || []).includes(room.id));
  }

  function roomBusyOn(room, day) {
    return bookingsForRoom(room).some((b) => b.check_in_date <= day && day < b.check_out_date);
  }

  function barsFor(room) {
    return bookingsForRoom(room)
      .map((b) => ({
        b,
        start: Math.max(0, dayDiff(timelineStart, b.check_in_date)),
        end: Math.min(TIMELINE_DAYS, dayDiff(timelineStart, b.check_out_date)),
      }))
      .filter((x) => x.end > x.start);
  }

  const q = search.trim().toLowerCase();
  const visibleBookings = bookings.filter((b) => {
    if (statusFilter !== "all" && b.status !== statusFilter) return false;
    if (!q) return true;
    return [b.booking_code, b.guest_name, ...(b.room_names || [])]
      .some((v) => String(v ?? "").toLowerCase().includes(q));
  });

  return (
    <div>
      <PageTitle title="Front Desk">
        <div style={{ width: 200 }}>
          <CustomDropdown
            value={houseId ? String(houseId) : null}
            allowCustom={false}
            placeholder="Select property"
            options={houses.map((h) => ({ value: String(h.id), label: h.name }))}
            onChange={(v) => setHouseId(Number(v))}
          />
        </div>
        <button type="button" onClick={() => openBookingModal()}>
          <Plus size={15} /> New Booking
        </button>
      </PageTitle>

      {error && !showBookingModal && <div className="error-box">{error}</div>}

      {/* Tape Chart Card (Pinned Top) */}
      <section className="ui-card" style={{ flexShrink: 0 }}>
        <div className="ui-toolbar">
          <div className="ui-toolbar-left">
            <button
              type="button"
              className="icon-btn"
              style={{ width: 32, height: 32 }}
              aria-label="Previous week"
              onClick={() => setTimelineStart(addDays(timelineStart, -7))}
            >
              <ChevronLeft size={16} />
            </button>
            <strong style={{ fontFamily: "var(--font-display)", fontSize: 13.5, minWidth: 160, textAlign: "center" }}>
              {formatShort(timelineStart)} — {formatShort(addDays(timelineStart, TIMELINE_DAYS - 1))}
            </strong>
            <button
              type="button"
              className="icon-btn"
              style={{ width: 32, height: 32 }}
              aria-label="Next week"
              onClick={() => setTimelineStart(addDays(timelineStart, 7))}
            >
              <ChevronRight size={16} />
            </button>
            <button type="button" className="ui-btn-sm ui-btn-ghost" onClick={() => setTimelineStart(localDateISO())}>
              Today
            </button>
          </div>
          <div className="ui-toolbar-right" style={{ gap: 14, fontSize: 12, color: "var(--text-muted)" }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><i className="tl-swatch booked" style={{ background: "#0284c7" }} />Booked</span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><i className="tl-swatch checked_in" style={{ background: "var(--brand)" }} />In-house</span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><i className="tl-swatch checked_out" />Checked out</span>
            <span>Click bar to inspect · empty cell to book</span>
          </div>
        </div>

        <div className="tl-wrap" style={{ margin: 0, borderRadius: 0, border: "none", maxHeight: "34vh", overflow: "auto" }}>
          <div className="tl-grid">
            <div className="tl-head tl-corner" style={{ gridRow: 1, gridColumn: 1 }}>Room</div>
            {timelineDays.map((d, i) => (
              <div key={d} className={`tl-head tl-day-head${d === todayIso ? " today" : ""}`} style={{ gridRow: 1, gridColumn: i + 2 }}>
                {parseIso(d).toLocaleDateString("en-GB", { weekday: "short" })}
                <br />
                {parseIso(d).getDate()}
              </div>
            ))}

            {timelineRooms.map((room, ri) => {
              const row = ri + 2;
              return (
                <div key={room.id} style={{ display: "contents" }}>
                  <div className="tl-room tl-room-cell" style={{ gridRow: row, gridColumn: 1 }}>{room.name}</div>
                  {timelineDays.map((d, i) => {
                    const busy = roomBusyOn(room, d);
                    return (
                      <button
                        key={d}
                        type="button"
                        className={`tl-cell${d === todayIso ? " today" : ""}`}
                        disabled={busy}
                        title={busy ? "Occupied" : `Book ${room.name} from ${d}`}
                        style={{ gridRow: row, gridColumn: i + 2 }}
                        onClick={() => openBookingModal({
                          booking_type: "rooms",
                          space_ids: [room.id],
                          check_in_date: d,
                          check_out_date: addDays(d, 1),
                        })}
                      />
                    );
                  })}
                  {barsFor(room).map(({ b, start, end }) => (
                    <div
                      key={`${room.id}-${b.id}`}
                      role="button"
                      tabIndex={0}
                      className={`tl-bar ${b.status} tl-bar-${b.status}`}
                      style={{ gridRow: row, gridColumn: `${start + 2} / ${end + 2}` }}
                      onClick={() => openBookingDrawer(b)}
                      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") openBookingDrawer(b); }}
                      title={`${b.guest_name || "Guest"} · ${b.booking_code} (${b.status})`}
                    >
                      {b.guest_name || b.booking_code}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
          {!loading && timelineRooms.length === 0 && (
            <EmptyState icon={BedDouble} title="No bookable rooms" description="Add rooms under Houses & Rooms to populate the calendar." />
          )}
        </div>
      </section>

      {/* Bookings List Card (Fills Remaining Height, Internal Scroll) */}
      <section className="ui-card ui-card-fill">
        <div className="ui-toolbar">
          <div className="ui-toolbar-left">
            <div className="ui-search-wrap">
              <span className="ui-search-icon"><Search size={15} /></span>
              <input
                placeholder="Search code, guest, or room…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="ui-chips" role="tablist" aria-label="Booking status filter">
              {STATUS_CHIPS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === c.value}
                  className={`ui-chip${statusFilter === c.value ? " active" : ""}`}
                  onClick={() => setStatusFilter(c.value)}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>
          <div className="ui-toolbar-right">
            <span className="ui-card-count">{visibleBookings.length} booking{visibleBookings.length === 1 ? "" : "s"}</span>
          </div>
        </div>

        <div className="ui-card-body">
          {visibleBookings.length === 0 ? (
            <EmptyState
              icon={CalendarCheck}
              title="No bookings match"
              description="Click an empty cell in the timeline or use New Booking above."
            />
          ) : (
            <table className="ui-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Guest</th>
                  <th>Rooms</th>
                  <th>Stay Dates</th>
                  <th>Type</th>
                  <th className="num">Amount</th>
                  <th>Status</th>
                  <th className="actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleBookings.map((b) => (
                  <tr
                    key={b.id}
                    className={`clickable${activeBooking?.id === b.id ? " selected" : ""}`}
                    onClick={() => openBookingDrawer(b)}
                  >
                    <td style={{ fontWeight: 700, fontFamily: "var(--font-display)" }}>{b.booking_code}</td>
                    <td>
                      <div className="ui-name-cell">
                        <span className="ui-avatar">{initialsOf(b.guest_name)}</span>
                        <span>{b.guest_name || "—"}</span>
                      </div>
                    </td>
                    <td>{b.booking_type === "whole_house" ? "All rooms" : (b.room_names?.join(", ") || "—")}</td>
                    <td className="muted" style={{ fontSize: 12.5 }}>{b.check_in_date} → {b.check_out_date}</td>
                    <td>{b.booking_type === "whole_house" ? "Whole house" : "Rooms"}</td>
                    <td className="num" style={{ fontWeight: 600 }}>
                      {b.stay_amount != null ? money(b.stay_amount)
                        : b.price_per_night != null ? `${money(b.price_per_night)} / nt` : "—"}
                    </td>
                    <td><StatusBadge status={b.status} /></td>
                    <td className="actions">
                      <div className="ui-row-actions" onClick={(e) => e.stopPropagation()}>
                        {b.status === "booked" && (
                          <button type="button" className="ui-btn-sm ui-btn-success" onClick={() => requestAction(b, "check-in")}>
                            <LogIn size={13} /> Check in
                          </button>
                        )}
                        {b.status === "checked_in" && (
                          <button type="button" className="ui-btn-sm" onClick={() => requestAction(b, "check-out")}>
                            <LogOut size={13} /> Check out
                          </button>
                        )}
                        {b.status === "booked" && (
                          <button type="button" className="ui-btn-sm ui-btn-ghost" style={{ color: "var(--danger-solid)" }} onClick={() => requestAction(b, "cancel")}>
                            Cancel
                          </button>
                        )}
                        {b.status !== "booked" && b.status !== "checked_in" && (
                          <button type="button" className="ui-btn-sm ui-btn-ghost" onClick={() => openBookingDrawer(b)}>
                            View
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Slide-Over Reservation Drawer (Mews / Cloudbeds Pattern) */}
      <Drawer
        open={Boolean(activeBooking)}
        onClose={() => setActiveBooking(null)}
        title={activeBooking ? `${activeBooking.guest_name || "Guest"}` : "Booking"}
        subtitle={activeBooking ? `${activeBooking.booking_code} · ${activeBooking.check_in_date} → ${activeBooking.check_out_date}` : ""}
        badge={activeBooking ? <StatusBadge status={activeBooking.status} /> : null}
        quickActions={activeBooking && (
          <>
            {activeBooking.status === "booked" && (
              <button type="button" className="ui-btn-sm ui-btn-success" onClick={() => requestAction(activeBooking, "check-in")}>
                <LogIn size={14} /> Check In
              </button>
            )}
            {activeBooking.status === "checked_in" && (
              <button type="button" className="ui-btn-sm" onClick={() => requestAction(activeBooking, "check-out")}>
                <LogOut size={14} /> Check Out
              </button>
            )}
            {activeBooking.status !== "cancelled" && (
              <button type="button" className="ui-btn-sm ui-btn-ghost" onClick={() => openEditBooking(activeBooking)}>
                <Pencil size={14} /> Edit
              </button>
            )}
            <button type="button" className="ui-btn-sm ui-btn-ghost" onClick={() => { setActiveBooking(null); navigate(`/billing?booking=${activeBooking.id}`); }}>
              <Receipt size={14} /> Go to Billing
            </button>
            {activeBooking.status === "booked" && (
              <button type="button" className="ui-btn-sm danger-outline-btn" style={{ marginLeft: "auto" }} onClick={() => requestAction(activeBooking, "cancel")}>
                <Ban size={14} /> Cancel
              </button>
            )}
            {canDelete && (
              <button type="button" className="ui-btn-sm danger-outline-btn" onClick={() => requestAction(activeBooking, "delete")}>
                <Trash2 size={14} /> Delete
              </button>
            )}
          </>
        )}
        tabs={activeBooking && (
          <>
            <button type="button" className={`drawer-tab${drawerTab === "details" ? " active" : ""}`} onClick={() => setDrawerTab("details")}>
              Stay Details
            </button>
            <button type="button" className={`drawer-tab${drawerTab === "folio" ? " active" : ""}`} onClick={() => setDrawerTab("folio")}>
              Folio
            </button>
            <button type="button" className={`drawer-tab${drawerTab === "orders" ? " active" : ""}`} onClick={() => setDrawerTab("orders")}>
              Room Service ({drawerOrders.length})
            </button>
          </>
        )}
      >
        {drawerErr && <div className="error-box">{drawerErr}</div>}
        {activeBooking && drawerTab === "details" && (
          <div className="ui-info-grid">
            <div>
              <div className="ui-info-label">Booking Code</div>
              <div className="ui-info-val">{activeBooking.booking_code}</div>
            </div>
            <div>
              <div className="ui-info-label">Status</div>
              <div className="ui-info-val"><StatusBadge status={activeBooking.status} /></div>
            </div>
            <div>
              <div className="ui-info-label">Rooms</div>
              <div className="ui-info-val">
                {activeBooking.booking_type === "whole_house" ? "Whole House" : (activeBooking.room_names?.join(", ") || "—")}
              </div>
            </div>
            <div>
              <div className="ui-info-label">Stay Nights</div>
              <div className="ui-info-val">{Math.max(1, dayDiff(activeBooking.check_in_date, activeBooking.check_out_date))} night(s)</div>
            </div>
            <div>
              <div className="ui-info-label">Check-in</div>
              <div className="ui-info-val">{activeBooking.check_in_date}</div>
            </div>
            <div>
              <div className="ui-info-label">Check-out</div>
              <div className="ui-info-val">{activeBooking.check_out_date}</div>
            </div>
            <div>
              <div className="ui-info-label">Actual Check-in</div>
              <div className="ui-info-val">{activeBooking.actual_check_in ? new Date(activeBooking.actual_check_in).toLocaleString() : "—"}</div>
            </div>
            <div>
              <div className="ui-info-label">Actual Check-out</div>
              <div className="ui-info-val">{activeBooking.actual_check_out ? new Date(activeBooking.actual_check_out).toLocaleString() : "—"}</div>
            </div>
            {activeBooking.group_code && (
              <div style={{ gridColumn: "span 2", display: "flex", flexDirection: "column", gap: 8 }}>
                <div className="ui-info-label">Group / Bill Mode</div>
                <div className="ui-info-val">{activeBooking.group_code} ({activeBooking.bill_mode || "separate"})</div>
                <div className="ui-row-actions">
                  <button type="button" className="ui-btn-sm ui-btn-ghost" onClick={() => requestAction(activeBooking, "check-in", true)}>Check In Group</button>
                  <button type="button" className="ui-btn-sm ui-btn-ghost" onClick={() => requestAction(activeBooking, "check-out", true)}>Check Out Group</button>
                  <button type="button" className="ui-btn-sm danger-outline-btn" onClick={() => requestAction(activeBooking, "cancel", true)}>Cancel Group</button>
                </div>
              </div>
            )}
            <div>
              <div className="ui-info-label">Guests</div>
              <div className="ui-info-val">{activeBooking.adults || 1} adult(s){activeBooking.children ? `, ${activeBooking.children} child(ren)` : ""}</div>
            </div>
            {activeBooking.notes && (
              <div style={{ gridColumn: "span 2" }}>
                <div className="ui-info-label">Notes</div>
                <div className="ui-info-val">{activeBooking.notes}</div>
              </div>
            )}
          </div>
        )}

        {activeBooking && drawerTab === "folio" && (
          drawerBill ? (
            <div className="folio-summary">
              <div className="folio-line"><span>Room charges</span><span>{money(drawerBill.room_charges)}</span></div>
              <div className="folio-line"><span>Extra charges</span><span>{money(drawerBill.extra_charges)}</span></div>
              <div className="folio-line"><span>Room service</span><span>{money(drawerBill.restaurant_charges)}</span></div>
              <div className="folio-line"><span>Discount</span><span>- {money(drawerBill.discount_amount)}</span></div>
              <div className="folio-line"><span>Tax ({drawerBill.tax_percent}%)</span><span>{money(drawerBill.tax_amount)}</span></div>
              <div className="folio-line total"><span>Grand Total</span><span>{money(drawerBill.total_amount)}</span></div>
              <div className={`folio-line ${drawerBill.balance_due > 0 ? "due" : "paid"}`}>
                <span>Balance Due</span><span>{money(drawerBill.balance_due)}</span>
              </div>
            </div>
          ) : (
            <p className="muted">No folio available for this booking.</p>
          )
        )}

        {activeBooking && drawerTab === "orders" && (
          <div className="ui-card">
            <table className="ui-table">
              <thead><tr><th>#</th><th>Items</th><th className="num">Amount</th><th>Status</th></tr></thead>
              <tbody>
                {drawerOrders.map((o) => (
                  <tr key={o.id}>
                    <td>#{o.id}</td>
                    <td>{o.items.map((it) => `${it.menu_item_name} ×${it.qty}`).join(", ")}</td>
                    <td className="num">{money(o.total)}</td>
                    <td><StatusBadge status={o.status} /></td>
                  </tr>
                ))}
                {drawerOrders.length === 0 && (
                  <tr><td colSpan={4} className="muted" style={{ textAlign: "center", padding: 18 }}>No room-service orders yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </Drawer>

      {/* In-app Confirm Dialog (Check-in / Check-out / Cancel) */}
      <ConfirmDialog
        open={Boolean(confirmAction)}
        title={confirmAction?.label}
        message={confirmAction?.desc}
        confirmLabel={confirmAction?.label}
        danger={confirmAction?.danger}
        busy={actionBusy}
        onConfirm={executeBookingAction}
        onCancel={() => setConfirmAction(null)}
      />

      {/* New Booking Modal */}
      <Modal
        open={showBookingModal}
        onClose={closeBookingModal}
        title="New Reservation"
        size="wide"
        footer={
          <>
            <button type="button" className="ui-btn-ghost" onClick={() => setShowGuestModal(true)} style={{ marginRight: "auto" }}>
              <Users size={14} /> Guest Directory
            </button>
            <button type="button" className="ui-btn-ghost" onClick={closeBookingModal}>Cancel</button>
            <button type="submit" form="hms-new-booking-form" disabled={submitting}>
              {submitting ? "Booking…" : "Confirm Booking"}
            </button>
          </>
        }
      >
        <form id="hms-new-booking-form" onSubmit={createBooking} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {error && <div className="error-box">{error}</div>}

          <div className="ui-form-grid cols-3">
            <div className="ui-field">
              <label>Booking Type</label>
              <CustomDropdown
                value={form.booking_type}
                allowCustom={false}
                options={BOOKING_TYPE_OPTIONS}
                onChange={(v) => setForm({ ...form, booking_type: v, space_ids: [] })}
              />
            </div>
            <div className="ui-field">
              <label>Check-in Date</label>
              <CalendarPicker
                placeholder="Pick check-in"
                value={form.check_in_date}
                onChange={(v) => setForm({
                  ...form,
                  check_in_date: v,
                  check_out_date: form.check_out_date && form.check_out_date <= v ? "" : form.check_out_date,
                })}
              />
            </div>
            <div className="ui-field">
              <label>Check-out Date</label>
              <CalendarPicker
                placeholder="Pick check-out"
                value={form.check_out_date}
                minDate={form.check_in_date ? addDays(form.check_in_date, 1) : undefined}
                onChange={(v) => setForm({ ...form, check_out_date: v })}
              />
            </div>
          </div>

          {!isWhole ? (
            <>
              <div className="ui-form-grid">
                <div className="ui-field" style={{ position: "relative" }}>
                  <label>Guest Name *</label>
                  <input
                    placeholder="Type guest name or pick from directory"
                    value={guestForm.full_name}
                    onChange={(e) => {
                      const v = e.target.value;
                      setGuestForm({ ...guestForm, full_name: v });
                      // Typing a different name clears the linked guest ID so we never silently overwrite another guest.
                      const matched = selectedGuestId && guests.find((g) => g.id === selectedGuestId);
                      if (!v || (matched && matched.full_name.trim().toLowerCase() !== v.trim().toLowerCase())) {
                        setSelectedGuestId(null);
                      }
                      setShowSuggestions(true);
                    }}
                    onFocus={() => setShowSuggestions(true)}
                    onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
                  />
                  {showSuggestions && nameSuggestions.length > 0 && (
                    <div className="typeahead-suggestions" style={{ width: "100%" }}>
                      {nameSuggestions.map((g) => (
                        <div key={g.id} className="typeahead-item" onMouseDown={() => selectGuest(g)}>
                          <strong>{g.full_name}</strong>{g.company_name ? ` (${g.company_name})` : ""}
                          {g.phone ? <span className="muted"> · {g.phone}</span> : null}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <div className="ui-field">
                  <label>Phone</label>
                  <input placeholder="Phone number" value={guestForm.phone} onChange={(e) => setGuestForm({ ...guestForm, phone: e.target.value })} />
                </div>
                <div className="ui-field">
                  <label>Email</label>
                  <input placeholder="Email address" value={guestForm.email} onChange={(e) => setGuestForm({ ...guestForm, email: e.target.value })} />
                </div>
                <div className="ui-field">
                  <label>Company</label>
                  <CustomDropdown
                    placeholder="No company"
                    value={guestForm.company_id || null}
                    allowCustom={false}
                    options={companies.map((c) => ({ value: String(c.id), label: c.name }))}
                    onChange={(v) => setGuestForm({ ...guestForm, company_id: v || "" })}
                  />
                </div>
                <div className="ui-field">
                  <label>ID Proof Type</label>
                  <CustomDropdown
                    placeholder="Select ID type"
                    value={guestForm.id_proof_type || null}
                    allowCustom
                    options={proofTypeOptions}
                    onChange={(v) => setGuestForm({ ...guestForm, id_proof_type: v || "" })}
                  />
                </div>
                <div className="ui-field">
                  <label>ID Proof Number</label>
                  <input placeholder="Document number" value={guestForm.id_proof_number} onChange={(e) => setGuestForm({ ...guestForm, id_proof_number: e.target.value })} />
                </div>
                <div className="ui-field">
                  <label>Total Stay Amount (₹)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="e.g. 4500"
                    value={form.stay_amount}
                    onChange={(e) => setForm({ ...form, stay_amount: e.target.value })}
                  />
                </div>
                <div className="ui-field">
                  <label>Bill To</label>
                  <div className="ui-chips" style={{ width: "fit-content" }}>
                    <button type="button" className={`ui-chip${form.billed_to === "guest" ? " active" : ""}`} onClick={() => setForm({ ...form, billed_to: "guest" })}>Guest</button>
                    <button type="button" className={`ui-chip${form.billed_to === "company" ? " active" : ""}`} onClick={() => setForm({ ...form, billed_to: "company" })}>Company</button>
                  </div>
                </div>
                <div className="ui-field">
                  <label>Address</label>
                  <textarea rows={2} placeholder="Guest address" value={guestForm.address} onChange={(e) => setGuestForm({ ...guestForm, address: e.target.value })} style={{ minHeight: 54 }} />
                </div>
                <div className="ui-field">
                  <label>Preferences / Notes</label>
                  <textarea rows={2} placeholder="Special requests" value={guestForm.preferences} onChange={(e) => setGuestForm({ ...guestForm, preferences: e.target.value })} style={{ minHeight: 54 }} />
                </div>
                <div className="ui-field">
                  <label>Adults</label>
                  <input type="number" min="1" value={form.adults} onChange={(e) => setForm({ ...form, adults: e.target.value })} />
                </div>
                <div className="ui-field">
                  <label>Children</label>
                  <input type="number" min="0" value={form.children} onChange={(e) => setForm({ ...form, children: e.target.value })} />
                </div>
                <div className="ui-field span-2">
                  <label>Booking Notes</label>
                  <input placeholder="Early check-in, extra bed, etc." value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
                </div>
              </div>

              <div>
                <div className="ui-info-label" style={{ marginBottom: 8 }}>Available Rooms for Selected Dates</div>
                {!datesChosen ? (
                  <p className="muted" style={{ margin: 0 }}>Pick check-in and check-out dates above to see available rooms.</p>
                ) : availability && availability.rooms.length > 0 ? (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))", gap: 8 }}>
                    {availability.rooms.map((r) => {
                      const picked = form.space_ids.includes(r.space_id);
                      return (
                        <button
                          key={r.space_id}
                          type="button"
                          disabled={!r.available}
                          className={picked ? "" : "ui-btn-ghost"}
                          style={{
                            justifyContent: "space-between",
                            padding: "10px 12px",
                            borderRadius: 10,
                            opacity: r.available ? 1 : 0.5,
                          }}
                          onClick={() => setForm((f) => ({
                            ...f,
                            space_ids: picked
                              ? f.space_ids.filter((id) => id !== r.space_id)
                              : [...f.space_ids, r.space_id],
                          }))}
                        >
                          <span style={{ fontWeight: 700 }}>{r.name}</span>
                          <span style={{ fontSize: 11 }}>{r.available ? (picked ? "Selected" : "Free") : "Booked"}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="muted" style={{ margin: 0 }}>No rooms available.</p>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="ui-form-grid">
                <div className="ui-field">
                  <label>Billing Mode</label>
                  <div className="ui-chips" style={{ width: "fit-content" }}>
                    <button type="button" className={`ui-chip${form.bill_mode === "unified" ? " active" : ""}`} onClick={() => setForm({ ...form, bill_mode: "unified" })}>One Unified Bill</button>
                    <button type="button" className={`ui-chip${form.bill_mode === "separate" ? " active" : ""}`} onClick={() => setForm({ ...form, bill_mode: "separate" })}>Separate per Room</button>
                  </div>
                </div>
                <div className="ui-field">
                  <label>Bill To</label>
                  <div className="ui-chips" style={{ width: "fit-content" }}>
                    <button type="button" className={`ui-chip${form.billed_to === "guest" ? " active" : ""}`} onClick={() => setForm({ ...form, billed_to: "guest" })}>Guest</button>
                    <button type="button" className={`ui-chip${form.billed_to === "company" ? " active" : ""}`} onClick={() => setForm({ ...form, billed_to: "company" })}>Company</button>
                  </div>
                </div>
              </div>
              <datalist id="room-guest-names">
                {guests.map((g) => <option key={g.id} value={g.full_name} />)}
              </datalist>
              <div style={{ display: "grid", gap: 10 }}>
                {timelineRooms.map((r) => {
                  const rg = roomGuests[r.id] || emptyRoomGuest();
                  return (
                    <div key={r.id} className="room-guest-card">
                      <div className="room-guest-head">{r.name}</div>
                      <div className="ui-form-grid cols-3">
                        <div className="ui-field">
                          <label>Guest Name *</label>
                          <input list="room-guest-names" placeholder="Guest name" value={rg.full_name} onChange={(e) => pickRoomGuestName(r.id, e.target.value)} />
                        </div>
                        <div className="ui-field">
                          <label>Phone</label>
                          <input placeholder="Phone" value={rg.phone} onChange={(e) => setRoomGuest(r.id, { phone: e.target.value })} />
                        </div>
                        <div className="ui-field">
                          <label>Stay Amount (₹)</label>
                          <input type="number" min="0" step="0.01" placeholder="Amount" value={rg.stay_amount} onChange={(e) => setRoomGuest(r.id, { stay_amount: e.target.value })} />
                        </div>
                        <div className="ui-field">
                          <label>Company</label>
                          <CustomDropdown
                            placeholder="No company"
                            value={rg.company_id || null}
                            allowCustom={false}
                            options={companies.map((c) => ({ value: String(c.id), label: c.name }))}
                            onChange={(v) => setRoomGuest(r.id, { company_id: v || "" })}
                          />
                        </div>
                        <div className="ui-field">
                          <label>ID Type</label>
                          <CustomDropdown
                            placeholder="ID proof type"
                            value={rg.id_proof_type || null}
                            allowCustom={false}
                            options={proofTypeOptions}
                            onChange={(v) => setRoomGuest(r.id, { id_proof_type: v || "" })}
                          />
                        </div>
                        <div className="ui-field">
                          <label>ID Number</label>
                          <input placeholder="Document #" value={rg.id_proof_number} onChange={(e) => setRoomGuest(r.id, { id_proof_number: e.target.value })} />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </form>
      </Modal>

      {/* Edit Booking Modal */}
      <Modal
        open={Boolean(editModal)}
        onClose={() => setEditModal(null)}
        title={`Edit Booking — ${editModal?.booking?.booking_code || ""}`}
        size="wide"
        footer={
          <>
            <button type="button" className="ui-btn-ghost" onClick={() => setEditModal(null)}>Cancel</button>
            <button type="submit" form="edit-booking-form" disabled={submitting}>
              {submitting ? "Saving…" : "Save Changes"}
            </button>
          </>
        }
      >
        {editModal && (
          <form id="edit-booking-form" onSubmit={saveEditBooking} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {editError && <div className="error-box">{editError}</div>}
            <div className="ui-form-grid cols-3">
              <div className="ui-field">
                <label>Guest</label>
                <CustomDropdown
                  allowCustom={false}
                  value={editModal.form.guest_id}
                  options={guests.map((g) => ({ value: String(g.id), label: g.full_name }))}
                  onChange={(v) => setEditModal({ ...editModal, form: { ...editModal.form, guest_id: v } })}
                />
              </div>
              <div className="ui-field">
                <label>Check-in Date</label>
                <CalendarPicker
                  value={editModal.form.check_in_date}
                  onChange={(v) => {
                    const nextOut = editModal.form.check_out_date <= v ? addDays(v, 1) : editModal.form.check_out_date;
                    setEditModal({ ...editModal, form: { ...editModal.form, check_in_date: v, check_out_date: nextOut } });
                    refreshEditAvail(editModal.booking, v, nextOut);
                  }}
                />
              </div>
              <div className="ui-field">
                <label>Check-out Date</label>
                <CalendarPicker
                  value={editModal.form.check_out_date}
                  minDate={editModal.form.check_in_date ? addDays(editModal.form.check_in_date, 1) : undefined}
                  onChange={(v) => {
                    setEditModal({ ...editModal, form: { ...editModal.form, check_out_date: v } });
                    refreshEditAvail(editModal.booking, editModal.form.check_in_date, v);
                  }}
                />
              </div>
              <div className="ui-field">
                <label>Stay Amount (₹)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={editModal.form.stay_amount}
                  onChange={(e) => setEditModal({ ...editModal, form: { ...editModal.form, stay_amount: e.target.value } })}
                />
              </div>
              <div className="ui-field">
                <label>Adults</label>
                <input type="number" min="1" value={editModal.form.adults} onChange={(e) => setEditModal({ ...editModal, form: { ...editModal.form, adults: e.target.value } })} />
              </div>
              <div className="ui-field">
                <label>Children</label>
                <input type="number" min="0" value={editModal.form.children} onChange={(e) => setEditModal({ ...editModal, form: { ...editModal.form, children: e.target.value } })} />
              </div>
              <div className="ui-field span-3">
                <label>Notes</label>
                <input value={editModal.form.notes} onChange={(e) => setEditModal({ ...editModal, form: { ...editModal.form, notes: e.target.value } })} />
              </div>
            </div>
            {editModal.form.booking_type === "rooms" && editModal.avail?.rooms?.length > 0 && (
              <div>
                <div className="ui-info-label" style={{ marginBottom: 8 }}>Rooms (click to toggle)</div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(170px, 1fr))", gap: 8 }}>
                  {editModal.avail.rooms.map((r) => {
                    const picked = editModal.form.space_ids.includes(r.space_id);
                    return (
                      <button
                        key={r.space_id}
                        type="button"
                        disabled={!r.available && !picked}
                        className={picked ? "" : "ui-btn-ghost"}
                        style={{ justifyContent: "space-between", padding: "8px 12px", borderRadius: 10, opacity: r.available || picked ? 1 : 0.5 }}
                        onClick={() => setEditModal((prev) => {
                          const cur = prev.form.space_ids;
                          const next = picked ? cur.filter((id) => id !== r.space_id) : [...cur, r.space_id];
                          return { ...prev, form: { ...prev.form, space_ids: next } };
                        })}
                      >
                        <span style={{ fontWeight: 700 }}>{r.name}</span>
                        <span style={{ fontSize: 11 }}>{picked ? "Selected" : r.available ? "Free" : "Booked"}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </form>
        )}
      </Modal>

      {/* Guest Directory Picker Modal */}
      <Modal open={showGuestModal} onClose={() => setShowGuestModal(false)} title="Guest Directory" size="wide">
        <div style={{ display: "flex", gap: 10, marginBottom: 14, flexWrap: "wrap" }}>
          <div className="ui-search-wrap" style={{ maxWidth: "none" }}>
            <span className="ui-search-icon"><Search size={15} /></span>
            <input placeholder="Search name or phone…" value={guestModalSearch} onChange={(e) => setGuestModalSearch(e.target.value)} />
          </div>
          <div style={{ width: 220 }}>
            <CustomDropdown
              value={guestModalCompany || "all"}
              allowCustom={false}
              options={[
                { value: "all", label: "All companies" },
                ...companies.map((c) => ({ value: String(c.id), label: c.name })),
              ]}
              onChange={(v) => setGuestModalCompany(v === "all" ? "" : v)}
            />
          </div>
        </div>
        <div className="ui-card" style={{ maxHeight: 400 }}>
          <div className="ui-card-body">
            <table className="ui-table">
              <thead><tr><th>Name</th><th>Phone</th><th>Company</th><th>ID Proof</th><th className="actions"></th></tr></thead>
              <tbody>
                {filteredModalGuests.map((g) => (
                  <tr key={g.id}>
                    <td style={{ fontWeight: 600 }}>{g.full_name}</td>
                    <td>{g.phone || "—"}</td>
                    <td>{g.company_name || "—"}</td>
                    <td>{g.id_proof_type || "—"}</td>
                    <td className="actions">
                      <button type="button" className="ui-btn-sm ui-btn-ghost" onClick={() => selectGuest(g)}>Select</button>
                    </td>
                  </tr>
                ))}
                {filteredModalGuests.length === 0 && (
                  <tr><td colSpan={5} className="muted" style={{ textAlign: "center", padding: 20 }}>No matching guests.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </Modal>
    </div>
  );
}
