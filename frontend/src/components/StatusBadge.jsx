import { statusLabel } from "../utils/format";

// Readable coloured pill for any status string from the API.
export default function StatusBadge({ status }) {
  return <span className={`status-badge status-${status || "none"}`}>{statusLabel(status)}</span>;
}
