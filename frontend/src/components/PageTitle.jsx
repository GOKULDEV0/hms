import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

// Puts a page's title (and any page-level buttons passed as children) into the
// top bar, on the same row as the notification bell.
export default function PageTitle({ title, children }) {
  const [slot, setSlot] = useState(null);

  useEffect(() => {
    setSlot(document.getElementById("topbar-actions"));
  }, []);

  if (!slot) return null;
  return createPortal(
    <>
      <h1 className="topbar-title">{title}</h1>
      {children}
    </>,
    slot
  );
}
