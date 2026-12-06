import { useEffect, useState } from "react";
import { errorMessage } from "../utils/errors";

// Shows a dismissable message for failures that no page caught itself
// (for example a list that fails to load). Listens for unhandled promise rejections.
export default function ErrorToast() {
  const [message, setMessage] = useState("");

  useEffect(() => {
    function onRejection(event) {
      setMessage(errorMessage(event.reason, "An unexpected error happened"));
    }
    window.addEventListener("unhandledrejection", onRejection);
    return () => window.removeEventListener("unhandledrejection", onRejection);
  }, []);

  useEffect(() => {
    if (!message) return undefined;
    const timer = setTimeout(() => setMessage(""), 7000);
    return () => clearTimeout(timer);
  }, [message]);

  if (!message) return null;
  return (
    <div className="app-toast" role="alert">
      <span>{message}</span>
      <button type="button" className="link-btn" onClick={() => setMessage("")} aria-label="Dismiss">×</button>
    </div>
  );
}
