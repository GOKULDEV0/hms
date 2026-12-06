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
