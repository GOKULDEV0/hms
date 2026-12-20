import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, X } from "lucide-react";
import { errorMessage } from "../utils/errors";

export function notifyToast(text, kind = "error") {
  window.dispatchEvent(new CustomEvent("hms-toast", { detail: { text, kind } }));
}

export function toastError(err, fallback = "Something went wrong") {
  notifyToast(typeof err === "string" ? err : errorMessage(err, fallback), "error");
}

export function toastSuccess(text) {
  notifyToast(text, "success");
}

// Shows a dismissable message for failures and quick confirmations.
export default function ErrorToast() {
  const [toast, setToast] = useState(null); // { text, kind }

  useEffect(() => {
    function onRejection(event) {
      setToast({ text: errorMessage(event.reason, "An unexpected error happened"), kind: "error" });
    }
    function onCustom(event) {
      const { text, kind } = event.detail || {};
      if (text) setToast({ text, kind: kind || "error" });
    }
    window.addEventListener("unhandledrejection", onRejection);
    window.addEventListener("hms-toast", onCustom);
    return () => {
      window.removeEventListener("unhandledrejection", onRejection);
      window.removeEventListener("hms-toast", onCustom);
    };
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), toast.kind === "success" ? 3500 : 7000);
    return () => clearTimeout(timer);
  }, [toast]);

  if (!toast) return null;
  const isSuccess = toast.kind === "success";
  return (
    <div
      className="app-toast"
      role="alert"
      style={isSuccess ? { background: "#065f46", borderColor: "#047857", color: "#fff" } : undefined}
    >
      {isSuccess ? <CheckCircle2 size={18} style={{ flexShrink: 0 }} /> : <AlertCircle size={18} style={{ flexShrink: 0 }} />}
      <span style={{ flex: 1, fontSize: 13 }}>{toast.text}</span>
      <button type="button" className="link-btn" onClick={() => setToast(null)} aria-label="Dismiss" style={isSuccess ? { color: "#fff" } : undefined}>
        <X size={16} />
      </button>
    </div>
  );
}
