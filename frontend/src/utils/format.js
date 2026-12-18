// Shared display helpers so every page formats money and status the same way.

export function money(n) {
  return `₹${Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// "checked_in" -> "Checked in", "billed_to_room" -> "Billed to room"
const STATUS_LABELS = {
  booked: "Booked",
  checked_in: "Checked in",
  checked_out: "Checked out",
  cancelled: "Cancelled",
  due: "Due",
  partial: "Partial",
  paid: "Paid",
  pending: "Pending",
  in_progress: "In progress",
  done: "Done",
  clean: "Clean",
  reported: "Reported",
  resolved: "Resolved",
  open: "Open",
  billed_to_room: "Billed to room",
  closed: "Closed",
  present: "Present",
  absent: "Absent",
  half_day: "Half day",
  hourly: "Hourly",
  active: "Active",
  inactive: "Inactive",
};

export function statusLabel(status) {
  if (!status) return "-";
  if (STATUS_LABELS[status]) return STATUS_LABELS[status];
  const text = String(status).replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// Local calendar date string (YYYY-MM-DD) avoiding UTC midnight drift near IST 00:00–05:29.
export function localDateISO(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function localMonthISO(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
