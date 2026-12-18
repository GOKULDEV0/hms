import { statusLabel } from "../utils/format";

// Semantic pill with indicator dot for any status string from the API.
export default function StatusBadge({ status }) {
  return (
    <span className={`status-badge status-${status || "none"}`}>
      <span className="status-dot" aria-hidden="true" />
      {statusLabel(status)}
    </span>
  );
}
