import { useCallback, useEffect, useMemo, useState } from "react";
import { BedDouble, Building2, ChevronLeft, ChevronRight, X } from "lucide-react";
import client from "../api/client";
import PageTitle from "../components/PageTitle";
import EmptyState from "../components/EmptyState";
import CalendarPicker from "../components/CalendarPicker";
import FrontDesk from "./FrontDesk";
import { localDateISO } from "../utils/format";
import { errorMessage } from "../utils/errors";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

const pad = (n) => String(n).padStart(2, "0");
const iso = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;

function fmt(s) {
  if (!s) return "—";
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

function nightsBetween(a, b) {
  const [y1, m1, d1] = a.split("-").map(Number);
  const [y2, m2, d2] = b.split("-").map(Number);
  return Math.round((new Date(y2, m2 - 1, d2) - new Date(y1, m1 - 1, d1)) / 86400000);
}

export default function RoomCalendar() {
  const [houses, setHouses] = useState([]);
  const [houseId, setHouseId] = useState(null);
  const [bookings, setBookings] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const [mode, setMode] = useState("room"); // "room" | "house"
  const [viewDate, setViewDate] = useState(() => localDateISO());
  const [room, setRoom] = useState(null); // room (or whole house) whose calendar is open
  const [view, setView] = useState(() => {
    const t = new Date();
    return { y: t.getFullYear(), m: t.getMonth() };
  });
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");
  const [prefill, setPrefill] = useState(null); // opens the shared booking modal

  const today = localDateISO();

  const loadBookings = useCallback(async () => {
    try {
      const res = await client.get("/api/bookings");
      setBookings(res.data);
    } catch (err) {
      setError(errorMessage(err, "Could not load bookings"));
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const res = await client.get("/api/houses");
        setHouses(res.data);
        if (res.data.length) setHouseId(res.data[0].id);
      } catch (err) {
        setError(errorMessage(err, "Could not load properties"));
      }
      await loadBookings();
      setLoading(false);
    })();
  }, [loadBookings]);

  const house = houses.find((h) => h.id === houseId);
  const rooms = useMemo(
    () => (house?.spaces || []).filter((s) => s.kind === "room" && s.is_bookable),
    [house]
  );

  // Active bookings (booked / checked in) that block nights.
  const active = useMemo(
    () => bookings.filter((b) => b.status === "booked" || b.status === "checked_in"),
    [bookings]
  );

  // Booking blocking the target on the night starting `date` (check-in <= date < check-out).
  // A room target is blocked by its own bookings or a whole-house one; a house target by any booking.
  const blockerOn = useCallback(
    (t, date) =>
      active.find(
        (b) =>
          b.house_id === t.house_id &&
          b.check_in_date <= date && date < b.check_out_date &&
          (t.isHouse || b.booking_type === "whole_house" || (b.room_ids || []).includes(t.id))
      ),
    [active]
  );

  function openRoom(r) {
    setRoom(r.kind === "house" ? r : { ...r, house_id: houseId });
    setCheckIn("");
    setCheckOut("");
    const t = new Date();
    setView({ y: t.getFullYear(), m: t.getMonth() });
  }

  function closePanel() {
    setRoom(null);
    setCheckIn("");
    setCheckOut("");
  }

  function pickDay(date) {
    if (!room || date < today || blockerOn(room, date)) return;
    // Start (or restart) a selection.
    if (!checkIn || checkOut || date <= checkIn) {
      setCheckIn(date);
      setCheckOut("");
      return;
    }
    // Check-out must not run through a booked night.
    for (let d = checkIn; d < date; d = nextDay(d)) {
      if (blockerOn(room, d)) {
        setError("That stay would overlap an existing booking — pick an earlier check-out.");
        return;
      }
    }
    setError("");
    setCheckOut(date);
    setPrefill({
      house_id: room.house_id,
      booking_type: room.isHouse ? "whole_house" : "rooms",
      space_ids: room.isHouse ? [] : [room.id],
      check_in_date: checkIn,
      check_out_date: date,
    });
  }

  function nextDay(s) {
    const [y, m, d] = s.split("-").map(Number);
    const n = new Date(y, m - 1, d + 1);
    return iso(n.getFullYear(), n.getMonth(), n.getDate());
  }

  function shiftMonth(delta) {
    setView((v) => {
      const d = new Date(v.y, v.m + delta, 1);
      return { y: d.getFullYear(), m: d.getMonth() };
    });
  }

  function onBookingModalClosed() {
    setPrefill(null);
    setCheckIn("");
    setCheckOut("");
    loadBookings();
  }

  const daysInMonth = new Date(view.y, view.m + 1, 0).getDate();
  const offset = new Date(view.y, view.m, 1).getDay();
  const cells = [...Array(offset).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];

  return (
    <div>
      <PageTitle title="Room Calendar" />
      {error && <div className="error-box">{error}</div>}

      <section className="ui-card ui-card-fill">
        <div className="ui-toolbar">
          <div className="ui-toolbar-left" style={{ flexWrap: "wrap", gap: 6 }}>
            <button type="button" className={mode === "room" ? "" : "ui-btn-ghost"} onClick={() => { setMode("room"); closePanel(); }}>
              <BedDouble size={14} /> By Room
            </button>
            <button type="button" className={mode === "house" ? "" : "ui-btn-ghost"} onClick={() => { setMode("house"); closePanel(); }}>
              <Building2 size={14} /> By House
            </button>
            {mode === "room" && <span style={{ width: 1, alignSelf: "stretch", background: "var(--border)", margin: "0 6px" }} />}
            {mode === "room" && houses.map((h) => (
              <button
                key={h.id}
                type="button"
                className={h.id === houseId ? "" : "ui-btn-ghost"}
                onClick={() => { setHouseId(h.id); closePanel(); }}
              >
                {h.name}
              </button>
            ))}
          </div>
          <div className="rc-legend">
            <div style={{ width: 170 }}>
              <CalendarPicker value={viewDate} onChange={(v) => setViewDate(v || today)} placeholder="View date" />
            </div>
            <span><i className="rc-dot rc-avail" /> Available</span>
            <span><i className="rc-dot rc-booked" /> Booked</span>
          </div>
        </div>

        <div className="rc-body">
          {loading ? (
            <div className="muted" style={{ padding: 20 }}>Loading…</div>
          ) : mode === "house" ? (
            houses.length === 0 ? (
              <EmptyState title="No houses" description="Add a property first." />
            ) : (
              <div className="rc-grid">
                {houses.map((h) => {
                  const target = { id: h.id, house_id: h.id, name: h.name, kind: "house", isHouse: true };
                  const booked = !!blockerOn(target, viewDate);
                  const count = (h.spaces || []).filter((s) => s.kind === "room" && s.is_bookable).length;
                  return (
                    <button
                      key={h.id}
                      type="button"
                      className={`rc-room ${booked ? "is-booked" : "is-avail"} ${room?.isHouse && room.id === h.id ? "is-open" : ""}`}
                      onClick={() => openRoom(target)}
                    >
                      <Building2 size={20} />
                      <strong>{h.name}</strong>
                      <span className="muted">{count} room{count === 1 ? "" : "s"}</span>
                      <span className={`rc-tag ${booked ? "rc-booked" : "rc-avail"}`}>
                        {booked ? "Booked" : "Available"} · {fmt(viewDate)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )
          ) : rooms.length === 0 ? (
            <EmptyState title="No rooms" description="This property has no bookable rooms yet." />
          ) : (
            <div className="rc-grid">
              {rooms.map((r) => {
                const bookedOn = !!blockerOn({ id: r.id, house_id: houseId }, viewDate);
                return (
                  <button
                    key={r.id}
                    type="button"
                    className={`rc-room ${bookedOn ? "is-booked" : "is-avail"} ${room?.id === r.id && !room.isHouse ? "is-open" : ""}`}
                    onClick={() => openRoom(r)}
                  >
                    <BedDouble size={20} />
                    <strong>{r.name}</strong>
                    <span className="muted">{[r.room_type, r.floor].filter(Boolean).join(" · ") || "Room"}</span>
                    <span className={`rc-tag ${bookedOn ? "rc-booked" : "rc-avail"}`}>
                      {bookedOn ? "Booked" : "Available"} · {fmt(viewDate)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {room && (
        <aside className="rc-panel" role="dialog" aria-label={`${room.name} calendar`}>
          <div className="rc-panel-head">
            <div>
              <h3 style={{ margin: 0 }}>{room.name}</h3>
              <span className="muted">{room.isHouse ? "Whole house" : house?.name}</span>
            </div>
            <button type="button" className="ui-btn-ghost" onClick={closePanel} aria-label="Close"><X size={16} /></button>
          </div>

          <div className="rc-sel">
            <div><span className="muted">Check-in</span><strong>{fmt(checkIn)}</strong></div>
            <div><span className="muted">Check-out</span><strong>{fmt(checkOut)}</strong></div>
            <div><span className="muted">Nights</span><strong>{checkIn && checkOut ? nightsBetween(checkIn, checkOut) : "—"}</strong></div>
          </div>
          <p className="muted" style={{ margin: "0 0 8px" }}>
            {!checkIn ? "Click an available date to set check-in." : !checkOut ? "Now click the check-out date." : "Dates selected."}
          </p>

          <div className="rc-month">
            <button type="button" className="ui-btn-ghost" onClick={() => shiftMonth(-1)} aria-label="Previous month"><ChevronLeft size={16} /></button>
            <strong>{MONTHS[view.m]} {view.y}</strong>
            <button type="button" className="ui-btn-ghost" onClick={() => shiftMonth(1)} aria-label="Next month"><ChevronRight size={16} /></button>
          </div>
          <div className="rc-cal">
            {WEEKDAYS.map((w) => <div key={w} className="rc-wd">{w}</div>)}
            {cells.map((day, i) => {
              if (!day) return <div key={`e${i}`} />;
              const date = iso(view.y, view.m, day);
              const past = date < today;
              const booked = !!blockerOn(room, date);
              const isIn = date === checkIn;
              const isOut = date === checkOut;
              const inRange = checkIn && checkOut && date > checkIn && date < checkOut;
              const cls = [
                "rc-day",
                booked ? "rc-booked" : "rc-avail",
                past ? "is-past" : "",
                isIn || isOut ? "is-edge" : "",
                inRange ? "is-range" : "",
              ].join(" ");
              // A check-out day is not a stay night, so allow picking it even when that night is booked.
              const clickable = !past && (!booked || (checkIn && !checkOut && date > checkIn));
              return (
                <button
                  key={date}
                  type="button"
                  className={cls}
                  disabled={!clickable}
                  onClick={() => pickDay(date)}
                  title={booked ? "Booked" : past ? "Past date" : "Available"}
                >
                  {day}
                </button>
              );
            })}
          </div>
        </aside>
      )}

      {/* Same New Reservation modal as Front Desk, pre-filled with the picked room and dates */}
      {prefill && <FrontDesk embedded prefill={prefill} onEmbeddedClose={onBookingModalClosed} />}
    </div>
  );
}
