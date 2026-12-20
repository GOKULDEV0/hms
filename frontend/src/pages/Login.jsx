import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Building2,
  CalendarCheck,
  Eye,
  EyeOff,
  Loader2,
  Receipt,
  Sparkles,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { errorMessage } from "../utils/errors";

export default function Login() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const { login } = useAuth();
  const navigate = useNavigate();

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    if (!username.trim() || !password) {
      setError("Enter both your username and password");
      return;
    }
    setSubmitting(true);
    try {
      const loggedIn = await login(username.trim(), password);
      navigate(loggedIn?.role === "housekeeping" ? "/housekeeping" : "/");
    } catch (err) {
      setError(errorMessage(err, "Invalid username or password"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="login-shell">
      <section className="login-brand-panel" aria-hidden="true">
        <div className="brand-lockup" style={{ position: "relative", zIndex: 1 }}>
          <span className="brand-mark">
            <Building2 size={19} strokeWidth={2.2} />
          </span>
          <span className="brand-text">
            <span className="brand-name" style={{ fontSize: 17 }}>Rockfort HMS</span>
            <span className="brand-sub">Hospitality Operations</span>
          </span>
        </div>

        <div className="login-brand-content">
          <h2 className="login-headline">Every room, guest, and bill in calm focus.</h2>
          <p className="login-subcopy">
            Run front desk check-ins, housekeeping turns, corporate billing, dining orders,
            and payroll from one streamlined workspace built for real hotel teams.
          </p>
          <div className="login-features">
            <div className="login-feature">
              <span className="login-feature-icon"><CalendarCheck size={16} /></span>
              Live room availability &amp; whole-house group bookings
            </div>
            <div className="login-feature">
              <span className="login-feature-icon"><Receipt size={16} /></span>
              Unified guest &amp; corporate folios with instant billing
            </div>
            <div className="login-feature">
              <span className="login-feature-icon"><Sparkles size={16} /></span>
              Daily housekeeping, linen tracking &amp; maintenance alerts
            </div>
          </div>
        </div>

        <div style={{ position: "relative", zIndex: 1, fontSize: 12, color: "#8aaeb1" }}>
          Rockfort Hotel Management Suite · Secured with role-based access
        </div>
      </section>

      <section className="login-form-panel">
        <form className="login-card-modern" onSubmit={handleSubmit}>
          <div>
            <h1>Welcome back</h1>
            <p className="muted" style={{ margin: 0 }}>Sign in to manage your properties</p>
          </div>

          {error && <div className="error-box" role="alert">{error}</div>}

          <div className="login-field">
            <label htmlFor="login-username">Username</label>
            <input
              id="login-username"
              autoComplete="username"
              placeholder="e.g. admin"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoFocus
            />
          </div>

          <div className="login-field">
            <label htmlFor="login-password">Password</label>
            <div className="login-password-wrap">
              <input
                id="login-password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                className="login-eye-btn"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword((s) => !s)}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <button type="submit" className="login-submit-btn" disabled={submitting}>
            {submitting ? (
              <>
                <Loader2 size={16} style={{ animation: "spin 0.8s linear infinite" }} />
                Signing in…
              </>
            ) : (
              "Sign in"
            )}
          </button>
        </form>
      </section>
    </div>
  );
}
