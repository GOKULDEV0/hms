import { useEffect } from "react";

// Calls onClose when the Escape key is pressed. Pass enabled=false while a
// nested popup is on top, so Escape only closes the innermost one.
export default function useEscapeKey(onClose, enabled = true) {
  useEffect(() => {
    if (!enabled) return undefined;
    function handle(e) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, [onClose, enabled]);
}
