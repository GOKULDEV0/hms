import { useEffect, useRef } from "react";

// Stack of active Escape listeners so pressing Escape only closes the topmost overlay.
const _stack = [];
let _bound = false;

function _onKeyDown(e) {
  if (e.key !== "Escape") return;
  if (_stack.length === 0) return;
  const top = _stack[_stack.length - 1];
  top.ref.current?.();
}

export default function useEscapeKey(onClose, enabled = true) {
  const ref = useRef(onClose);
  ref.current = onClose;

  useEffect(() => {
    if (!enabled) return undefined;
    if (!_bound) {
      window.addEventListener("keydown", _onKeyDown);
      _bound = true;
    }
    const entry = { ref };
    _stack.push(entry);
    return () => {
      const idx = _stack.indexOf(entry);
      if (idx !== -1) _stack.splice(idx, 1);
    };
  }, [enabled]);
}
