import { useEffect, useState } from "react";
import { Plus, ShieldCheck, Users as UsersIcon } from "lucide-react";
import client from "../api/client";
import PageTitle from "../components/PageTitle";
import CustomDropdown from "../components/CustomDropdown";
import StatusBadge from "../components/StatusBadge";
import Modal from "../components/Modal";
import EmptyState from "../components/EmptyState";
import { errorMessage } from "../utils/errors";

const ROLE_OPTIONS = [
  { value: "admin", label: "Admin (Full access)" },
  { value: "manager", label: "Manager (Ops + Finance)" },
  { value: "receptionist", label: "Receptionist (Front desk + Billing)" },
  { value: "housekeeping", label: "Housekeeping (Rooms + Tasks)" },
];

export default function Users() {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ username: "", full_name: "", password: "", role: "receptionist" });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function loadUsers() {
    setError("");
    try {
      const res = await client.get("/api/auth/users");
      setUsers(res.data);
    } catch (err) {
      setError(errorMessage(err, "Could not load user accounts"));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadUsers(); }, []);

  async function createUser(e) {
    e.preventDefault();
    setError("");
    if (!form.username.trim() || !form.full_name.trim()) return setError("Enter username and full name");
    if (form.password.length < 6) return setError("Password must be at least 6 characters");
    setSaving(true);
    try {
      await client.post("/api/auth/users", {
        username: form.username.trim(),
        full_name: form.full_name.trim(),
        password: form.password,
        role: form.role,
      });
      setForm({ username: "", full_name: "", password: "", role: "receptionist" });
      setShowAdd(false);
      await loadUsers();
    } catch (err) {
      setError(errorMessage(err, "Could not create user"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <PageTitle title="Users & Access">
        <button type="button" onClick={() => { setError(""); setShowAdd(true); }}>
          <Plus size={15} /> Add User
        </button>
      </PageTitle>

      {error && !showAdd && <div className="error-box">{error}</div>}

      <section className="ui-card ui-card-fill">
        <div className="ui-card-head">
          <h3 className="ui-card-title"><ShieldCheck size={16} /> Login Accounts</h3>
          <span className="ui-card-count">{users.length} account{users.length === 1 ? "" : "s"}</span>
        </div>

        <div className="ui-card-body">
          {loading ? (
            <p className="muted" style={{ padding: 20 }}>Loading accounts…</p>
          ) : users.length === 0 ? (
            <EmptyState icon={UsersIcon} title="No accounts" description="Create staff login accounts with role-based permissions." />
          ) : (
            <table className="ui-table">
              <thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Status</th></tr></thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td style={{ fontWeight: 600 }}>{u.full_name}</td>
                    <td className="muted">{u.username}</td>
                    <td><span className="status-badge status-booked" style={{ textTransform: "capitalize" }}>{u.role}</span></td>
                    <td><StatusBadge status={u.is_active ? "active" : "inactive"} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      <Modal
        open={showAdd}
        onClose={() => setShowAdd(false)}
        title="Add Staff Login"
        footer={
          <>
            <button type="button" className="ui-btn-ghost" onClick={() => setShowAdd(false)}>Cancel</button>
            <button type="submit" form="add-user-form" disabled={saving}>{saving ? "Creating…" : "Create User"}</button>
          </>
        }
      >
        <form id="add-user-form" onSubmit={createUser} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {error && <div className="error-box">{error}</div>}
          <div className="ui-form-grid">
            <div className="ui-field">
              <label>Full Name *</label>
              <input placeholder="e.g. Priya Sharma" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
            </div>
            <div className="ui-field">
              <label>Username *</label>
              <input placeholder="e.g. priya" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
            </div>
            <div className="ui-field">
              <label>Password * (min 6 chars)</label>
              <input type="password" placeholder="Strong password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            </div>
            <div className="ui-field">
              <label>Role *</label>
              <CustomDropdown allowCustom={false} value={form.role} options={ROLE_OPTIONS} onChange={(v) => setForm({ ...form, role: v })} />
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
}
