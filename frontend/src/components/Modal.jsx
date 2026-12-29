import { X } from "lucide-react";
import useEscapeKey from "../hooks/useEscapeKey";

export default function Modal({ open, onClose, title, size = "", headerExtra, footer, children }) {
  useEscapeKey(() => onClose?.(), Boolean(open));

  if (!open) return null;

  return (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className={`ui-modal${size ? ` ${size}` : ""}`}>
        <div className="ui-modal-head">
          <h2>{title}</h2>
          {headerExtra && <div className="ui-modal-head-extra">{headerExtra}</div>}
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="ui-modal-body">{children}</div>
        {footer && <div className="ui-modal-foot">{footer}</div>}
      </div>
    </div>
  );
}
