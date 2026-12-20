import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  Ban,
  BedDouble,
  CalendarCheck,
  LogIn,
  LogOut,
  Pencil,
  Plus,
  Receipt,
  Search,
  Trash2,
  UserPlus,
  Users,
  X,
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
import useFloatingPanel from "../hooks/useFloatingPanel";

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

function emptyGuestForm() {
  return {
    full_name: "", phone: "", email: "", id_proof_type: "", id_proof_number: "",
    address: "", preferences: "", company_id: "",
  };
}

function emptyBooking() {
  return {
    booking_type: "rooms",
    space_ids: [],
    check_in_date: "",
    check_out_date: "",
    price_per_night: "",
    stay_amount: "",
    total_edited: false,
    bill_mode: "separate",
    billed_to: "guest",
    adults: "1",
    children: "0",
    notes: "",
  };
}

function emptyRoomGuest() {
  return {
    full_name: "", phone: "", email: "", id_proof_type: "", id_proof_number: "",
    company_id: "", price_per_night: "", stay_amount: "", total_edited: false, guest_id: null,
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
  if (!from || !to || to <= from) return 0;
  return Math.round((parseIso(to) - parseIso(from)) / 86400000);
}

function calcTotalStr(rateStr, nights) {
  if (rateStr === "" || rateStr === null || rateStr === undefined || nights <= 0) return "";
  const rate = Number(rateStr);
  if (Number.isNaN(rate) || rate < 0) return "";
  return String(Math.round(rate * nights * 100) / 100);
}

function initialsOf(name) {
  return (name || "G").split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
}

function CoGuestSelector({ guests, primaryGuestId, value, onChange, onQuickCreate }) {
  const [pickId, setPickId] = useState("");
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [adding, setAdding] = useState(false);

  const selectedIds = new Set(value.map((g) => g.id));
  const options = guests
    .filter((g) => String(g.id) !== String(primaryGuestId) && !selectedIds.has(g.id))
    .map((g) => ({ value: String(g.id), label: `${g.full_name}${g.phone ? ` · ${g.phone}` : ""}` }));

  function addExisting(idStr) {
    if (!idStr) return;
    const g = guests.find((x) => String(x.id) === String(idStr));
    if (!g) return;
    if (!selectedIds.has(g.id) && String(g.id) !== String(primaryGuestId)) {
      onChange([...value, { id: g.id, full_name: g.full_name, phone: g.phone || "" }]);
    }
    setPickId("");
  }

  async function addNew() {
    if (!newName.trim()) return;
    setAdding(true);
    try {
      const created = await onQuickCreate({ full_name: newName.trim(), phone: newPhone.trim() || null });
      if (created) {
        onChange([...value, { id: created.id, full_name: created.full_name, phone: created.phone || "" }]);
        setNewName("");
        setNewPhone("");
      }
    } finally {
      setAdding(false);
    }
  }

  return (
    <div className="co-guest-box">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <strong style={{ fontSize: 12.5, display: "inline-flex", alignItems: "center", gap: 6 }}>
          <Users size={14} /> Additional Guests in Same Room
        </strong>
        <span className="muted" style={{ fontSize: 11.5 }}>{value.length} added</span>
      </div>

      {value.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {value.map((g) => (
            <span key={g.id} className="co-guest-chip">
              <span>{g.full_name}{g.phone ? ` · ${g.phone}` : ""}</span>
              <button type="button" aria-label={`Remove ${g.full_name}`} onClick={() => onChange(value.filter((x) => x.id !== g.id))}>
                <X size={13} />
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="co-guest-controls">
        <CustomDropdown
          allowCustom={false}
          placeholder="Select existing guest…"
          value={pickId || null}
          options={options}
          onChange={addExisting}
        />
        <input
          placeholder="Or quick-add member name"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addNew(); } }}
        />
        <input
          placeholder="Phone (opt)"
          value={newPhone}
          onChange={(e) => setNewPhone(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addNew(); } }}
        />
        <button type="button" className="ui-btn-sm ui-btn-ghost" disabled={adding || !newName.trim()} onClick={addNew}>
          <UserPlus size={13} /> {adding ? "Adding…" : "Add"}
        </button>
      </div>
    </div>
  );
}

function AvailableRoomsPane({ datesChosen, nights, availability, houseName, selectedIds, onToggle, readOnly = false }) {
  const rooms = availability?.rooms || [];
  const freeCount = rooms.filter((r) => r.available).length;
  return (
    <aside className="booking-rooms-pane" aria-label="Available rooms">
      <div className="booking-rooms-pane-head">
        <div>
          <strong style={{ fontSize: 13.5, display: "inline-flex", alignItems: "center", gap: 6 }}>
            <BedDouble size={15} /> Available Rooms
          </strong>
          {houseName && <div className="muted" style={{ fontSize: 11.5 }}>{houseName}{nights > 0 ? ` · ${nights} night${nights > 1 ? "s" : ""}` : ""}</div>}
        </div>
        {datesChosen && availability && (
          <span className="ui-card-count">{freeCount} / {rooms.length} free</span>
        )}
      </div>

      {!datesChosen ? (
        <div className="booking-rooms-pane-empty">
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>
            Pick check-in and check-out dates on the left to see available rooms here.
          </p>
        </div>
      ) : !availability ? (
        <div className="booking-rooms-pane-empty">
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>Checking availability…</p>
        </div>
      ) : rooms.length === 0 ? (
        <div className="booking-rooms-pane-empty">
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>No bookable rooms in this property.</p>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {rooms.map((r) => {
            const picked = selectedIds.includes(r.space_id);
            const disabled = readOnly ? true : (!r.available && !picked);
            return (
              <button
                key={r.space_id}
                type="button"
                disabled={disabled}
                className={`booking-room-item${picked ? " picked" : ""}`}
                onClick={() => !readOnly && onToggle?.(r.space_id, picked)}
              >
                <div>
                  <div style={{ fontWeight: 700, fontSize: 13.5 }}>{r.name}</div>
                  {!r.available && !picked && (
                    <div style={{ fontSize: 11, opacity: 0.85 }}>
                      Booked{r.booked_by ? ` · ${r.booked_by}` : ""}
                    </div>
                  )}
                </div>
                <span style={{ fontSize: 11.5, fontWeight: 700 }}>
                  {picked ? "Selected" : r.available ? "Free" : "Booked"}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </aside>
  );
}

// `embedded` lets other pages (e.g. Room Calendar) reuse the exact same New
// Reservation modal: only the modal renders, pre-filled from `prefill`
// ({ house_id, space_ids, check_in_date, check_out_date }); `onEmbeddedClose`
// fires once the modal is closed or the booking is saved.
export default function FrontDesk({ embedded = false, prefill = null, onEmbeddedClose = null }) {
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

  // Reservation Slide-Over Drawer
  const [activeBooking, setActiveBooking] = useState(null);
  const [drawerTab, setDrawerTab] = useState("details");
  const [drawerBill, setDrawerBill] = useState(null);
  const [drawerOrders, setDrawerOrders] = useState([]);
  const [drawerErr, setDrawerErr] = useState("");
  const [confirmAction, setConfirmAction] = useState(null);
  const [arrivalAt, setArrivalAt] = useState(""); // datetime-local value for the check-in popup
  const [actionBusy, setActionBusy] = useState(false);

  // Edit Booking Modal
  const [editModal, setEditModal] = useState(null);
  const [editError, setEditError] = useState("");

  // New Booking Modal + Guest Master
  const [showBookingModal, setShowBookingModal] = useState(false);
  const [form, setForm] = useState(emptyBooking());
  const [availability, setAvailability] = useState(null);
  const [guestForm, setGuestForm] = useState(emptyGuestForm());
  const [selectedGuestId, setSelectedGuestId] = useState(null);
  const [coGuests, setCoGuests] = useState([]); // [{ id, full_name, phone }]
  const [showSuggestions, setShowSuggestions] = useState(false);
  const closeSuggestions = useCallback(() => setShowSuggestions(false), []);
  const nameQuery = guestForm.full_name.trim().toLowerCase();
  const nameSuggestions = nameQuery
    ? guests.filter((g) => g.full_name.toLowerCase().includes(nameQuery)).slice(0, 8)
    : [];
  const typeahead = useFloatingPanel({
    open: showSuggestions && nameSuggestions.length > 0 && showBookingModal && form.booking_type !== "whole_house",
    onClose: closeSuggestions,
    preferredHeight: 220,
    minWidth: 240,
    matchWidth: true,
    gap: 4,
  });
  const [showGuestModal, setShowGuestModal] = useState(false);
  const [guestModalSearch, setGuestModalSearch] = useState("");
  const [guestModalCompany, setGuestModalCompany] = useState("");
  const [roomGuests, setRoomGuests] = useState({});
  const [submitting, setSubmitting] = useState(false);

  async function loadHouses() {
    try {
      const res = await client.get("/api/houses");
      setHouses(res.data);
      if (res.data.length) setHouseId((cur) => cur || res.data[0].id);
    } catch (err) {
      setError(errorMessage(err, "Could not load properties"));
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

  async function loadBookings() {
    try {
      const res = await client.get("/api/bookings");
      setBookings(res.data);
    } catch (err) {
      setError(errorMessage(err, "Could not load bookings"));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadHouses(); loadGuests(); loadCompanies(); loadBookings(); }, []);

  const embeddedOpened = useRef(false);
  useEffect(() => {
    if (!embedded || !prefill || embeddedOpened.current || houses.length === 0) return;
    embeddedOpened.current = true;
    setHouseId(prefill.house_id);
    openBookingModal({
      booking_type: prefill.booking_type || "rooms",
      space_ids: prefill.space_ids || [],
      check_in_date: prefill.check_in_date || "",
      check_out_date: prefill.check_out_date || "",
    });
  }, [embedded, prefill, houses]);
  useEffect(() => {
    if (embedded && embeddedOpened.current && !showBookingModal) onEmbeddedClose?.();
  }, [embedded, showBookingModal]);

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

  async function quickCreateGuest({ full_name, phone }) {
    try {
      const res = await client.post("/api/guests", { ...emptyGuestForm(), full_name, phone });
      setGuests((prev) => [res.data, ...prev]);
      toastSuccess(`Added guest ${res.data.full_name}`);
      return res.data;
    } catch (err) {
      toastError(err, "Could not add guest");
      return null;
    }
  }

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

  function arrivalBody() {
    return confirmAction?.action === "check-in" && arrivalAt ? { check_in_at: arrivalAt } : undefined;
  }

  async function executeBookingAction() {
    if (!confirmAction) return;
    setActionBusy(true);
    setDrawerErr("");
    setError("");
    try {
      if (confirmAction.action === "delete") {
        await client.delete(`/api/bookings/${confirmAction.booking.id}?force=true`);
        await loadBookings();
        if (activeBooking && activeBooking.id === confirmAction.booking.id) setActiveBooking(null);
        toastSuccess("Booking deleted");
        setConfirmAction(null);
        return;
      }
      if (confirmAction.isGroup) {
        await client.post(`/api/bookings/group/${confirmAction.booking.group_code}/${confirmAction.action}`, arrivalBody());
        await loadBookings();
        setActiveBooking(null);
        toastSuccess(`Group ${confirmAction.action.replace("-", " ")} completed`);
        setConfirmAction(null);
        return;
      }
      const res = await client.post(`/api/bookings/${confirmAction.booking.id}/${confirmAction.action}`, arrivalBody());
      await loadBookings();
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
      if (!confirmAction.askTime) setConfirmAction(null); // keep the check-in popup open so the time can be fixed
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
    if (action === "check-in") {
      const n = new Date();
      const pad = (v) => String(v).padStart(2, "0");
      setArrivalAt(`${localDateISO(n)}T${pad(n.getHours())}:${pad(n.getMinutes())}`);
    }
    setConfirmAction({ booking, action, isGroup, askTime: action === "check-in", ...meta });
  }

  async function openEditBooking(b) {
    setEditError("");
    const coList = (b.additional_guest_ids || []).map((id, i) => ({
      id,
      full_name: (b.additional_guest_names || [])[i] || `Guest #${id}`,
      phone: guests.find((g) => g.id === id)?.phone || "",
    }));
    const nights = Math.max(1, dayDiff(b.check_in_date, b.check_out_date));
    const initRate = b.price_per_night != null ? String(b.price_per_night) : (b.stay_amount != null ? String(Math.round((b.stay_amount / nights) * 100) / 100) : "");
    const initTotal = b.stay_amount != null ? String(b.stay_amount) : calcTotalStr(initRate, nights);
    const isCustom = b.price_per_night != null && b.stay_amount != null
      && Math.abs(Number(b.stay_amount) - Number(b.price_per_night) * nights) > 0.01;
    const init = {
      guest_id: String(b.guest_id),
      booking_type: b.booking_type,
      space_ids: b.room_ids || [],
      check_in_date: b.check_in_date,
      check_out_date: b.check_out_date,
      price_per_night: initRate,
      stay_amount: initTotal,
      total_edited: isCustom,
      adults: String(b.adults ?? 1),
      children: String(b.children ?? 0),
      notes: b.notes || "",
    };
    setEditModal({ booking: b, form: init, coGuests: coList, avail: null });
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
    const { booking, form: f, coGuests: editCo } = editModal;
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
        additional_guest_ids: editCo.map((g) => g.id).filter((id) => String(id) !== String(f.guest_id)),
        booking_type: f.booking_type,
        space_ids: f.booking_type === "rooms" ? f.space_ids.map(Number) : undefined,
        check_in_date: f.check_in_date,
        check_out_date: f.check_out_date,
        price_per_night: f.price_per_night !== "" ? Number(f.price_per_night) : null,
        stay_amount: f.stay_amount !== "" ? Number(f.stay_amount) : null,
        adults: Number(f.adults) || 1,
        children: Number(f.children) || 0,
        notes: f.notes.trim() || null,
      });
      setEditModal(null);
      toastSuccess("Booking updated");
      await loadBookings();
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
    setCoGuests([]);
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
    setCoGuests((prev) => prev.filter((x) => x.id !== g.id));
    setShowSuggestions(false);
    setShowGuestModal(false);
  }

  function updateDates(nextIn, nextOut) {
    setForm((f) => {
      const n = dayDiff(nextIn, nextOut);
      const nextStay = !f.total_edited && f.price_per_night !== "" && n > 0
        ? calcTotalStr(f.price_per_night, n)
        : f.stay_amount;
      return { ...f, check_in_date: nextIn, check_out_date: nextOut, stay_amount: nextStay };
    });
    const n = dayDiff(nextIn, nextOut);
    if (n > 0) {
      setRoomGuests((prev) => {
        const next = { ...prev };
        for (const [sid, rg] of Object.entries(next)) {
          if (!rg.total_edited && rg.price_per_night !== "") {
            next[sid] = { ...rg, stay_amount: calcTotalStr(rg.price_per_night, n) };
          }
        }
        return next;
      });
    }
  }

  function handleRateChange(val) {
    setForm((f) => {
      const n = dayDiff(f.check_in_date, f.check_out_date);
      return {
        ...f,
        price_per_night: val,
        stay_amount: !f.total_edited ? (n > 0 ? calcTotalStr(val, n) : val) : f.stay_amount,
      };
    });
  }

  function handleTotalChange(val) {
    setForm((f) => ({ ...f, stay_amount: val, total_edited: val !== "" }));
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

  const datesChosen = Boolean(form.check_in_date && form.check_out_date && form.check_out_date > form.check_in_date);
  const nightsCount = dayDiff(form.check_in_date, form.check_out_date);
  const isWhole = form.booking_type === "whole_house";
  const currentHouse = houses.find((h) => h.id === houseId);
  const houseRooms = currentHouse ? currentHouse.spaces.filter((s) => s.kind === "room" && s.is_bookable !== false) : [];

  async function createWholeHouseBooking() {
    if (!datesChosen) return setError("Pick check-in and check-out dates first");
    if (houseRooms.length === 0) return setError("This house has no bookable rooms yet");
    if (availability && !availability.rooms.every((r) => r.available)) {
      return setError("Some rooms are already booked for these dates");
    }
    const missing = houseRooms.find((r) => !(roomGuests[r.id]?.full_name || "").trim());
    if (missing) return setError(`Enter the guest name for room ${missing.name}`);

    setSubmitting(true);
    try {
      const rooms = [];
      for (const r of houseRooms) {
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
          price_per_night: rg.price_per_night !== "" ? Number(rg.price_per_night) : null,
          stay_amount: rg.stay_amount !== "" ? Number(rg.stay_amount) : null,
        });
      }
      await client.post("/api/bookings/group", {
        house_id: houseId,
        check_in_date: form.check_in_date,
        check_out_date: form.check_out_date,
        bill_mode: form.bill_mode,
        billed_to: form.billed_to,
        notes: (form.notes || "").trim() || null,
        rooms,
      });
      setShowBookingModal(false);
      toastSuccess("Whole-house booking created");
      loadGuests();
      loadBookings();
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
    if (!guestForm.full_name.trim()) return setError("Enter the primary guest's name");
    if (!datesChosen) return setError("Choose a check-out date after check-in");
    if (form.space_ids.length === 0) return setError("Select at least one room on the right");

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
        house_id: houseId,
        guest_id: guestId,
        additional_guest_ids: coGuests.map((g) => g.id).filter((id) => id !== guestId),
        booking_type: form.booking_type,
        space_ids: form.space_ids.map(Number),
        check_in_date: form.check_in_date,
        check_out_date: form.check_out_date,
        price_per_night: form.price_per_night !== "" ? Number(form.price_per_night) : null,
        stay_amount: form.stay_amount !== "" ? Number(form.stay_amount) : null,
        billed_to: form.billed_to,
        adults: Math.max(Number(form.adults) || 1, 1 + coGuests.length),
        children: Number(form.children) || 0,
        notes: (form.notes || "").trim() || null,
      });
      setShowBookingModal(false);
      toastSuccess("Booking confirmed");
      loadGuests();
      loadBookings();
    } catch (err) {
      setError(errorMessage(err, "Could not create booking"));
    } finally {
      setSubmitting(false);
    }
  }

  const q = search.trim().toLowerCase();
  const visibleBookings = bookings.filter((b) => {
    if (statusFilter !== "all" && b.status !== statusFilter) return false;
    if (!q) return true;
    return [b.booking_code, b.guest_name, b.house_name, ...(b.additional_guest_names || []), ...(b.room_names || [])]
      .some((v) => String(v ?? "").toLowerCase().includes(q));
  });

  const editNights = editModal ? dayDiff(editModal.form.check_in_date, editModal.form.check_out_date) : 0;

  return (
    <div>
      {!embedded && (
      <>
      <PageTitle title="Front Desk">
        <button type="button" onClick={() => openBookingModal()}>
          <Plus size={15} /> New Booking
        </button>
      </PageTitle>

      {error && !showBookingModal && <div className="error-box">{error}</div>}

      {/* Full-Height Booked List Card */}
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
          {loading ? (
            <p className="muted" style={{ padding: 24 }}>Loading bookings…</p>
          ) : visibleBookings.length === 0 ? (
            <EmptyState
              icon={CalendarCheck}
              title="No bookings match"
              description="Click New Booking above to create a reservation."
              action={<button type="button" onClick={() => openBookingModal()}><Plus size={14} /> New Booking</button>}
            />
          ) : (
            <table className="ui-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Guest(s)</th>
                  <th>Rooms</th>
                  <th>Stay Dates</th>
                  <th>Type</th>
                  <th className="num">Amount</th>
                  <th>Status</th>
                  <th className="actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleBookings.map((b) => {
                  const extraCount = (b.additional_guest_names || []).length;
                  const n = Math.max(1, dayDiff(b.check_in_date, b.check_out_date));
                  return (
                    <tr
                      key={b.id}
                      className={`clickable${activeBooking?.id === b.id ? " selected" : ""}`}
                      onClick={() => openBookingDrawer(b)}
                    >
                      <td style={{ fontWeight: 700, fontFamily: "var(--font-display)" }}>{b.booking_code}</td>
                      <td>
                        <div className="ui-name-cell">
                          <span className="ui-avatar">{initialsOf(b.guest_name)}</span>
                          <div>
                            <span>{b.guest_name || "—"}</span>
                            {extraCount > 0 && (
                              <span className="ui-card-count" style={{ marginLeft: 6 }} title={b.additional_guest_names.join(", ")}>
                                +{extraCount}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td>
                        <div>{b.booking_type === "whole_house" ? "All rooms" : (b.room_names?.join(", ") || "—")}</div>
                        {houses.length > 1 && b.house_name && (
                          <div className="muted" style={{ fontSize: 11 }}>{b.house_name}</div>
                        )}
                      </td>
                      <td className="muted" style={{ fontSize: 12.5 }}>
                        {b.check_in_date} → {b.check_out_date}
                        <div style={{ fontSize: 11 }}>{n} night{n > 1 ? "s" : ""}</div>
                      </td>
                      <td>{b.booking_type === "whole_house" ? "Whole house" : "Rooms"}</td>
                      <td className="num" style={{ fontWeight: 600 }}>
                        {b.stay_amount != null ? (
                          <>
                            {money(b.stay_amount)}
                            {b.price_per_night != null && (
                              <div className="muted" style={{ fontSize: 11, fontWeight: 500 }}>{money(b.price_per_night)} / nt</div>
                            )}
                          </>
                        ) : b.price_per_night != null ? `${money(b.price_per_night)} / nt` : "—"}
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
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>
      </>
      )}

      {/* Slide-Over Reservation Drawer */}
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
              <div className="ui-info-label">Rate per Night</div>
              <div className="ui-info-val">{activeBooking.price_per_night != null ? money(activeBooking.price_per_night) : "—"}</div>
            </div>
            <div>
              <div className="ui-info-label">Stay Total</div>
              <div className="ui-info-val">{activeBooking.stay_amount != null ? money(activeBooking.stay_amount) : "—"}</div>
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
            <div style={{ gridColumn: "span 2" }}>
              <div className="ui-info-label">Guests ({(activeBooking.guest_names || []).length || 1})</div>
              <div className="ui-info-val">
                {(activeBooking.guest_names && activeBooking.guest_names.length > 0)
                  ? activeBooking.guest_names.join(", ")
                  : (activeBooking.guest_name || "—")}
              </div>
            </div>
            <div>
              <div className="ui-info-label">Headcount</div>
              <div className="ui-info-val">{activeBooking.adults || 1} adult(s){activeBooking.children ? `, ${activeBooking.children} child(ren)` : ""}</div>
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

      <Modal
        open={Boolean(confirmAction?.askTime)}
        onClose={() => setConfirmAction(null)}
        title={confirmAction?.label || "Check In"}
        size="narrow"
        footer={
          <>
            <button type="button" className="ui-btn-ghost" onClick={() => setConfirmAction(null)} disabled={actionBusy}>Cancel</button>
            <button type="button" onClick={executeBookingAction} disabled={actionBusy || !arrivalAt}>
              {actionBusy ? "Checking in…" : "Confirm Check-in"}
            </button>
          </>
        }
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <p style={{ margin: 0 }}>{confirmAction?.desc}</p>
          <div className="ui-field">
            <label>Arrival date &amp; time *</label>
            <input type="datetime-local" value={arrivalAt} max={`${localDateISO()}T23:59`} onChange={(e) => setArrivalAt(e.target.value)} />
          </div>
          {confirmAction?.booking && (
            <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>
              Planned stay: {confirmAction.booking.check_in_date} → {confirmAction.booking.check_out_date}. If the guest
              arrives on a different day, the stay dates, nights and room charge are recalculated from the arrival day
              (using the day cut-off time set in Settings).
            </p>
          )}
          {drawerErr && <div className="error-box">{drawerErr}</div>}
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmAction) && !confirmAction.askTime}
        title={confirmAction?.label}
        message={confirmAction?.desc}
        confirmLabel={confirmAction?.label}
        danger={confirmAction?.danger}
        busy={actionBusy}
        onConfirm={executeBookingAction}
        onCancel={() => setConfirmAction(null)}
      />

      {/* New Booking Modal (Left: form & guests · Right: available rooms) */}
      <Modal
        open={showBookingModal}
        onClose={closeBookingModal}
        title="New Reservation"
        size="xl"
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
        <form id="hms-new-booking-form" onSubmit={createBooking} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {error && <div className="error-box">{error}</div>}

          <div className="booking-modal-split">
            {/* LEFT COLUMN */}
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div className={houses.length > 1 ? "ui-form-grid cols-4" : "ui-form-grid cols-3"}>
                {houses.length > 1 && (
                  <div className="ui-field">
                    <label>Property</label>
                    <CustomDropdown
                      value={houseId ? String(houseId) : null}
                      allowCustom={false}
                      placeholder="Select property"
                      options={houses.map((h) => ({ value: String(h.id), label: h.name }))}
                      onChange={(v) => {
                        setHouseId(Number(v));
                        setForm((f) => ({ ...f, space_ids: [] }));
                        setRoomGuests({});
                      }}
                    />
                  </div>
                )}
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
                    onChange={(v) => {
                      const nextOut = form.check_out_date && form.check_out_date <= v ? "" : form.check_out_date;
                      updateDates(v, nextOut);
                    }}
                  />
                </div>
                <div className="ui-field">
                  <label>Check-out Date{nightsCount > 0 ? ` (${nightsCount} nt${nightsCount > 1 ? "s" : ""})` : ""}</label>
                  <CalendarPicker
                    placeholder="Pick check-out"
                    value={form.check_out_date}
                    minDate={form.check_in_date ? addDays(form.check_in_date, 1) : undefined}
                    onChange={(v) => updateDates(form.check_in_date, v)}
                  />
                </div>
              </div>

              {!isWhole ? (
                <>
                  <div className="ui-form-grid cols-3">
                    <div className="ui-field">
                      <label>Primary Guest Name *</label>
                      <input
                        ref={typeahead.triggerRef}
                        placeholder="Type guest name or pick"
                        value={guestForm.full_name}
                        onChange={(e) => {
                          const v = e.target.value;
                          setGuestForm({ ...guestForm, full_name: v });
                          const matched = selectedGuestId && guests.find((g) => g.id === selectedGuestId);
                          if (!v || (matched && matched.full_name.trim().toLowerCase() !== v.trim().toLowerCase())) {
                            setSelectedGuestId(null);
                          }
                          setShowSuggestions(true);
                        }}
                        onFocus={() => setShowSuggestions(true)}
                      />
                      {showSuggestions && nameSuggestions.length > 0 &&
                        createPortal(
                          <div className="typeahead-suggestions typeahead-portal" ref={typeahead.panelRef} style={typeahead.style}>
                            {nameSuggestions.map((g) => (
                              <div key={g.id} className="typeahead-item" onMouseDown={() => selectGuest(g)}>
                                <strong>{g.full_name}</strong>{g.company_name ? ` (${g.company_name})` : ""}
                                {g.phone ? <span className="muted"> · {g.phone}</span> : null}
                              </div>
                            ))}
                          </div>,
                          document.body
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
                  </div>

                  {/* Nightly Rate ↔ Auto-Calculated Stay Total + Bill To + Headcount */}
                  <div className="ui-form-grid cols-4">
                    <div className="ui-field">
                      <label>Rate / Night (₹)</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="e.g. 1500"
                        value={form.price_per_night}
                        onChange={(e) => handleRateChange(e.target.value)}
                      />
                    </div>
                    <div className="ui-field">
                      <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span>Total Stay (₹)</span>
                        {form.total_edited && form.price_per_night !== "" && nightsCount > 0 && (
                          <button
                            type="button"
                            className="link-btn"
                            style={{ fontSize: 11, padding: 0 }}
                            onClick={() => setForm((f) => ({
                              ...f,
                              total_edited: false,
                              stay_amount: calcTotalStr(f.price_per_night, nightsCount),
                            }))}
                          >
                            Reset
                          </button>
                        )}
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder={nightsCount > 0 && form.price_per_night ? calcTotalStr(form.price_per_night, nightsCount) : "Auto-calculated"}
                        value={form.stay_amount}
                        onChange={(e) => handleTotalChange(e.target.value)}
                      />
                      {nightsCount > 0 && form.price_per_night !== "" && (
                        <span className="muted" style={{ fontSize: 11 }}>
                          {form.total_edited
                            ? `Custom (auto: ${money(Number(form.price_per_night) * nightsCount)})`
                            : `${money(Number(form.price_per_night))} × ${nightsCount} nt${nightsCount > 1 ? "s" : ""}`}
                        </span>
                      )}
                    </div>
                    <div className="ui-field">
                      <label>Bill To</label>
                      <div className="ui-chips" style={{ width: "fit-content" }}>
                        <button type="button" className={`ui-chip${form.billed_to === "guest" ? " active" : ""}`} onClick={() => setForm({ ...form, billed_to: "guest" })}>Guest</button>
                        <button type="button" className={`ui-chip${form.billed_to === "company" ? " active" : ""}`} onClick={() => setForm({ ...form, billed_to: "company" })}>Company</button>
                      </div>
                    </div>
                    <div className="ui-field" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                      <div className="ui-field">
                        <label>Adults</label>
                        <input type="number" min="1" value={form.adults} onChange={(e) => setForm({ ...form, adults: e.target.value })} />
                      </div>
                      <div className="ui-field">
                        <label>Children</label>
                        <input type="number" min="0" value={form.children} onChange={(e) => setForm({ ...form, children: e.target.value })} />
                      </div>
                    </div>
                  </div>

                  <div className="ui-form-grid">
                    <div className="ui-field">
                      <label>Address</label>
                      <input placeholder="Guest address" value={guestForm.address} onChange={(e) => setGuestForm({ ...guestForm, address: e.target.value })} />
                    </div>
                    <div className="ui-field">
                      <label>Preferences / Booking Notes</label>
                      <input placeholder="Special requests" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
                    </div>
                  </div>

                  {/* Multi-guest / co-members in same room */}
                  <CoGuestSelector
                    guests={guests}
                    primaryGuestId={selectedGuestId}
                    value={coGuests}
                    onChange={(next) => {
                      setCoGuests(next);
                      setForm((f) => ({
                        ...f,
                        adults: String(Math.max(Number(f.adults) || 1, 1 + next.length)),
                      }));
                    }}
                    onQuickCreate={quickCreateGuest}
                  />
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
                    {houseRooms.map((r) => {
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
                              <label>Rate / Night (₹)</label>
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                placeholder="Daily rate"
                                value={rg.price_per_night}
                                onChange={(e) => {
                                  const rate = e.target.value;
                                  setRoomGuest(r.id, {
                                    price_per_night: rate,
                                    stay_amount: !rg.total_edited ? (nightsCount > 0 ? calcTotalStr(rate, nightsCount) : rate) : rg.stay_amount,
                                  });
                                }}
                              />
                            </div>
                            <div className="ui-field">
                              <label>Total Stay (₹)</label>
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                placeholder="Auto total"
                                value={rg.stay_amount}
                                onChange={(e) => setRoomGuest(r.id, { stay_amount: e.target.value, total_edited: e.target.value !== "" })}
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
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            {/* RIGHT COLUMN: Available Rooms */}
            <AvailableRoomsPane
              datesChosen={datesChosen}
              nights={nightsCount}
              availability={availability}
              houseName={currentHouse?.name}
              selectedIds={isWhole ? houseRooms.map((r) => r.id) : form.space_ids}
              readOnly={isWhole}
              onToggle={(spaceId, picked) => setForm((f) => ({
                ...f,
                space_ids: picked ? f.space_ids.filter((id) => id !== spaceId) : [...f.space_ids, spaceId],
              }))}
            />
          </div>
        </form>
      </Modal>

      {/* Edit Booking Modal (2-column split + multi-guest + nightly auto-calc) */}
      <Modal
        open={Boolean(editModal)}
        onClose={() => setEditModal(null)}
        title={`Edit Booking — ${editModal?.booking?.booking_code || ""}`}
        size="xl"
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
          <form id="edit-booking-form" onSubmit={saveEditBooking} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {editError && <div className="error-box">{editError}</div>}
            <div className="booking-modal-split">
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div className="ui-form-grid cols-3">
                  <div className="ui-field">
                    <label>Primary Guest</label>
                    <CustomDropdown
                      allowCustom={false}
                      value={editModal.form.guest_id}
                      options={guests.map((g) => ({ value: String(g.id), label: g.full_name }))}
                      onChange={(v) => setEditModal((prev) => ({
                        ...prev,
                        form: { ...prev.form, guest_id: v },
                        coGuests: prev.coGuests.filter((x) => String(x.id) !== String(v)),
                      }))}
                    />
                  </div>
                  <div className="ui-field">
                    <label>Check-in Date</label>
                    <CalendarPicker
                      value={editModal.form.check_in_date}
                      onChange={(v) => {
                        const nextOut = editModal.form.check_out_date <= v ? addDays(v, 1) : editModal.form.check_out_date;
                        const n = dayDiff(v, nextOut);
                        setEditModal((prev) => ({
                          ...prev,
                          form: {
                            ...prev.form,
                            check_in_date: v,
                            check_out_date: nextOut,
                            stay_amount: !prev.form.total_edited && prev.form.price_per_night !== "" ? calcTotalStr(prev.form.price_per_night, n) : prev.form.stay_amount,
                          },
                        }));
                        refreshEditAvail(editModal.booking, v, nextOut);
                      }}
                    />
                  </div>
                  <div className="ui-field">
                    <label>Check-out Date{editNights > 0 ? ` (${editNights} nt${editNights > 1 ? "s" : ""})` : ""}</label>
                    <CalendarPicker
                      value={editModal.form.check_out_date}
                      minDate={editModal.form.check_in_date ? addDays(editModal.form.check_in_date, 1) : undefined}
                      onChange={(v) => {
                        const n = dayDiff(editModal.form.check_in_date, v);
                        setEditModal((prev) => ({
                          ...prev,
                          form: {
                            ...prev.form,
                            check_out_date: v,
                            stay_amount: !prev.form.total_edited && prev.form.price_per_night !== "" ? calcTotalStr(prev.form.price_per_night, n) : prev.form.stay_amount,
                          },
                        }));
                        refreshEditAvail(editModal.booking, editModal.form.check_in_date, v);
                      }}
                    />
                  </div>
                  <div className="ui-field">
                    <label>Rate per Day / Night (₹)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={editModal.form.price_per_night}
                      onChange={(e) => {
                        const rate = e.target.value;
                        setEditModal((prev) => ({
                          ...prev,
                          form: {
                            ...prev.form,
                            price_per_night: rate,
                            stay_amount: !prev.form.total_edited ? (editNights > 0 ? calcTotalStr(rate, editNights) : rate) : prev.form.stay_amount,
                          },
                        }));
                      }}
                    />
                  </div>
                  <div className="ui-field">
                    <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span>Total Stay Amount (₹)</span>
                      {editModal.form.total_edited && editModal.form.price_per_night !== "" && editNights > 0 && (
                        <button
                          type="button"
                          className="link-btn"
                          style={{ fontSize: 11, padding: 0 }}
                          onClick={() => setEditModal((prev) => ({
                            ...prev,
                            form: {
                              ...prev.form,
                              total_edited: false,
                              stay_amount: calcTotalStr(prev.form.price_per_night, editNights),
                            },
                          }))}
                        >
                          Reset auto
                        </button>
                      )}
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={editModal.form.stay_amount}
                      onChange={(e) => setEditModal((prev) => ({
                        ...prev,
                        form: { ...prev.form, stay_amount: e.target.value, total_edited: e.target.value !== "" },
                      }))}
                    />
                  </div>
                  <div className="ui-field" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                    <div className="ui-field">
                      <label>Adults</label>
                      <input type="number" min="1" value={editModal.form.adults} onChange={(e) => setEditModal({ ...editModal, form: { ...editModal.form, adults: e.target.value } })} />
                    </div>
                    <div className="ui-field">
                      <label>Children</label>
                      <input type="number" min="0" value={editModal.form.children} onChange={(e) => setEditModal({ ...editModal, form: { ...editModal.form, children: e.target.value } })} />
                    </div>
                  </div>
                  <div className="ui-field span-3">
                    <label>Notes</label>
                    <input value={editModal.form.notes} onChange={(e) => setEditModal({ ...editModal, form: { ...editModal.form, notes: e.target.value } })} />
                  </div>
                </div>

                <CoGuestSelector
                  guests={guests}
                  primaryGuestId={editModal.form.guest_id}
                  value={editModal.coGuests}
                  onChange={(next) => setEditModal((prev) => ({
                    ...prev,
                    coGuests: next,
                    form: { ...prev.form, adults: String(Math.max(Number(prev.form.adults) || 1, 1 + next.length)) },
                  }))}
                  onQuickCreate={quickCreateGuest}
                />
              </div>

              <AvailableRoomsPane
                datesChosen={editNights > 0}
                nights={editNights}
                availability={editModal.avail}
                houseName={editModal.booking.house_name}
                selectedIds={editModal.form.space_ids}
                readOnly={editModal.form.booking_type !== "rooms"}
                onToggle={(spaceId, picked) => setEditModal((prev) => {
                  const cur = prev.form.space_ids;
                  const next = picked ? cur.filter((id) => id !== spaceId) : [...cur, spaceId];
                  return { ...prev, form: { ...prev.form, space_ids: next } };
                })}
              />
            </div>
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
