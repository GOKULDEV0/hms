import { X } from "lucide-react";
import useEscapeKey from "../hooks/useEscapeKey";

// Right slide-over panel (Mews / Cloudbeds pattern) with pinned header, quick actions, body scroll, and optional footer.
export default function Drawer({
  open,
  onClose,
  title,
  subtitle,
  badge,
  quickActions,
  tabs,
  footer,
  wide = false,
  children,
}) {
  useEscapeKey(() => {
    if (open) onClose?.();
  });

  if (!open) return null;

  return (
    <div
      className="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className={`drawer-panel${wide ? " wide" : ""}`}>
        <div className="drawer-head">
          <div className="drawer-head-info">
            <h2 className="drawer-title">
              <span>{title}</span>
              {badge}
            </h2>
            {subtitle && <div className="drawer-subtitle">{subtitle}</div>}
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close panel">
            <X size={17} />
          </button>
        </div>
        {quickActions && <div className="drawer-quick-actions">{quickActions}</div>}
        {tabs && <div className="drawer-tabs">{tabs}</div>}
        <div className="drawer-body">{children}</div>
        {footer && <div className="drawer-footer">{footer}</div>}
      </div>
    </div>
  );
}
