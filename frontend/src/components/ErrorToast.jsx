import { useEffect, useState } from "react";
import { AlertCircle, X } from "lucide-react";
import { errorMessage } from "../utils/errors";

// Shows a dismissable message for failures that no page caught itself.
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
      <AlertCircle size={18} style={{ flexShrink: 0 }} />
      <span style={{ flex: 1, fontSize: 13 }}>{message}</span>
      <button type="button" className="link-btn" onClick={() => setMessage("")} aria-label="Dismiss">
        <X size={16} />
      </button>
    </div>
  );
}
