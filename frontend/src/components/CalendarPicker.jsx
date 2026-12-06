import { useEffect, useRef, useState } from "react";

function toISO(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function parseISO(s) {
  if (!s) return null;
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function formatDisplay(s) {
  const d = parseISO(s);
  return d ? d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "";
}

// Calendar date picker: a trigger button that opens a month grid.
// value and minDate are ISO strings (yyyy-mm-dd); onChange receives an ISO string.
export default function CalendarPicker({ value, onChange, placeholder = "Pick a date", minDate = "" }) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(() => {
    const base = parseISO(value) || new Date();
    return new Date(base.getFullYear(), base.getMonth(), 1);
  });
  const rootRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    function handleOutside(e) {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [open]);

  function toggle() {
    if (!open) {
      const base = parseISO(value) || new Date();
      setView(new Date(base.getFullYear(), base.getMonth(), 1));
    }
    setOpen((o) => !o);
  }

  const year = view.getFullYear();
  const month = view.getMonth();
  const offset = view.getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells = [...Array(offset).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];
  const todayISO = toISO(new Date());

  function pickDay(day) {
    onChange(toISO(new Date(year, month, day)));
    setOpen(false);
  }

  return (
    <div className="cal" ref={rootRef}>
      <button type="button" className={`cal-trigger${value ? "" : " placeholder"}`} onClick={toggle}>
        <span>{value ? formatDisplay(value) : placeholder}</span>
        <span aria-hidden="true">{open ? "▲" : "▼"}</span>
      </button>

      {open && (
        <div className="cal-panel">
          <div className="cal-head">
            <button type="button" className="link-btn" aria-label="Previous month"
              onClick={() => setView(new Date(year, month - 1, 1))}>‹</button>
            <strong>{view.toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</strong>
            <button type="button" className="link-btn" aria-label="Next month"
              onClick={() => setView(new Date(year, month + 1, 1))}>›</button>
          </div>
          <div className="cal-grid">
            {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((w) => (
              <span key={w} className="cal-weekday">{w}</span>
            ))}
            {cells.map((day, i) => {
              if (!day) return <span key={`blank-${i}`} />;
              const iso = toISO(new Date(year, month, day));
              const disabled = Boolean(minDate) && iso < minDate;
              const classes = ["cal-day"];
              if (iso === value) classes.push("selected");
              if (iso === todayISO) classes.push("today");
              return (
                <button key={iso} type="button" className={classes.join(" ")} disabled={disabled}
                  onClick={() => pickDay(day)}>
                  {day}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
