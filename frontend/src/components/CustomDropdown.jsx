import { useCallback, useState } from "react";
import { createPortal } from "react-dom";
import useFloatingPanel from "../hooks/useFloatingPanel";

export default function CustomDropdown({
  value,
  onChange,
  options = [],
  placeholder = "Select...",
  multi = false,
  allowCustom = true,
}) {
  const [open, setOpen] = useState(false);
  const [customText, setCustomText] = useState("");
  const close = useCallback(() => setOpen(false), []);

  const { triggerRef, panelRef, style } = useFloatingPanel({
    open,
    onClose: close,
    preferredHeight: 260,
    minWidth: 160,
    matchWidth: true,
    gap: 4,
  });

  const selected = multi ? (value || []) : (value ? [value] : []);
  const normalized = options.map((o) => (typeof o === "string" ? { value: o, label: o } : o));
  const extra = selected
    .filter((v) => !normalized.some((o) => o.value === v))
    .map((v) => ({ value: v, label: v }));
  const allOptions = [...normalized, ...extra];
  const displayText = selected
    .map((v) => (allOptions.find((o) => o.value === v) || { label: v }).label)
    .join(", ");

  function pick(v) {
    if (multi) {
      onChange(selected.includes(v) ? selected.filter((x) => x !== v) : [...selected, v]);
    } else {
      onChange(v);
      setOpen(false);
    }
  }

  function addCustom() {
    const text = customText.trim();
    if (!text) return;
    if (multi) {
      if (!selected.includes(text)) onChange([...selected, text]);
    } else {
      onChange(text);
      setOpen(false);
    }
    setCustomText("");
  }

  return (
    <div className="cdd">
      <button
        ref={triggerRef}
        type="button"
        className={`cdd-trigger${open ? " open" : ""}${selected.length ? "" : " placeholder"}`}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span>{displayText || placeholder}</span>
        <span className="cdd-chevron">{open ? "▲" : "▼"}</span>
      </button>

      {open &&
        createPortal(
          <div className="cdd-panel cdd-panel-portal" ref={panelRef} style={style}>
            {allOptions.length === 0 && !allowCustom && <div className="cdd-empty">Nothing to choose</div>}
            {allOptions.map((o) => {
              const isSelected = selected.includes(o.value);
              return (
                <div
                  key={o.value}
                  className={`cdd-option${isSelected ? " selected" : ""}`}
                  onClick={() => pick(o.value)}
                >
                  <span>{o.label}</span>
                  {isSelected && <span className="cdd-check">✓</span>}
                </div>
              );
            })}
            {allowCustom && (
              <div className="cdd-add">
                <input
                  placeholder="Add new..."
                  value={customText}
                  onChange={(e) => setCustomText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addCustom();
                    }
                  }}
                />
                <button type="button" onClick={addCustom}>Add</button>
              </div>
            )}
          </div>,
          document.body
        )}
    </div>
  );
}
