import { useEffect, useState } from "react";
import { Eye, EyeOff, KeyRound, Pencil, Plus, Search, ShieldCheck, Trash2, Users as UsersIcon } from "lucide-react";
import client from "../api/client";
import { useAuth } from "../context/AuthContext";
import PageTitle from "../components/PageTitle";
import CustomDropdown from "../components/CustomDropdown";
import StatusBadge from "../components/StatusBadge";
import Modal from "../components/Modal";
import ConfirmDialog from "../components/ConfirmDialog";
import EmptyState from "../components/EmptyState";
import { toastError, toastSuccess } from "../components/ErrorToast";
import { errorMessage } from "../utils/errors";

const ROLE_OPTIONS = [
  { value: "admin", label: "Admin (Full access)" },
  { value: "manager", label: "Manager (Ops + Finance)" },
  { value: "receptionist", label: "Receptionist (Front desk + Billing)" },
  { value: "housekeeping", label: "Housekeeping (Rooms + Tasks)" },
];

export default function Users() {
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [form, setForm] = useState({ username: "", full_name: "", password: "", role: "receptionist" });
  const [editUser, setEditUser] = useState(null); // { id, username, full_name, role, is_active }
  const [resetTarget, setResetTarget] = useState(null); // { id, full_name, new_password }
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [error, setError] = useState("");
  const [modalError, setModalError] = useState("");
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
    setModalError("");
    if (!form.username.trim() || !form.full_name.trim()) return setModalError("Enter username and full name");
    if (form.password.length < 6) return setModalError("Password must be at least 6 characters");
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
      toastSuccess("User created");
      await loadUsers();
    } catch (err) {
      setModalError(errorMessage(err, "Could not create user"));
    } finally {
      setSaving(false);
    }
  }

  async function saveEditUser(e) {
    e.preventDefault();
    if (!editUser) return;
    setModalError("");
    if (!editUser.full_name.trim()) return setModalError("Full name is required");
    setSaving(true);
    try {
      await client.put(`/api/auth/users/${editUser.id}`, {
        full_name: editUser.full_name.trim(),
        role: editUser.role,
        is_active: editUser.is_active,
      });
      setEditUser(null);
      toastSuccess("User updated");
      await loadUsers();
    } catch (err) {
      setModalError(errorMessage(err, "Could not update user"));
    } finally {
      setSaving(false);
    }
  }

  async function submitResetPassword(e) {
    e.preventDefault();
    if (!resetTarget) return;
    setModalError("");
    if ((resetTarget.new_password || "").length < 6) return setModalError("Password must be at least 6 characters");
    setSaving(true);
    try {
      await client.post(`/api/auth/users/${resetTarget.id}/reset-password`, {
        new_password: resetTarget.new_password,
      });
      setResetTarget(null);
      toastSuccess("Password reset");
    } catch (err) {
      setModalError(errorMessage(err, "Could not reset password"));
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      await client.delete(`/api/auth/users/${deleteTarget.id}`);
      setDeleteTarget(null);
      toastSuccess("User deleted");
      await loadUsers();
    } catch (err) {
      toastError(err, "Could not delete user");
      setDeleteTarget(null);
    } finally {
      setSaving(false);
    }
  }

  const q = search.trim().toLowerCase();
  const visible = users.filter((u) => {
    if (roleFilter && u.role !== roleFilter) return false;
    if (!q) return true;
    return u.full_name.toLowerCase().includes(q) || u.username.toLowerCase().includes(q);
  });

  return (
    <div>
      <PageTitle title="Users & Access">
        <button type="button" onClick={() => { setModalError(""); setShowPw(false); setShowAdd(true); }}>
          <Plus size={15} /> Add User
        </button>
      </PageTitle>

      {error && <div className="error-box">{error}</div>}

      <section className="ui-card ui-card-fill">
        <div className="ui-toolbar">
          <div className="ui-toolbar-left">
            <div className="ui-search-wrap">
              <span className="ui-search-icon"><Search size={15} /></span>
              <input placeholder="Search name or username…" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} style={{ maxWidth: 180 }}>
              <option value="">All roles</option>
              <option value="admin">Admin</option>
              <option value="manager">Manager</option>
              <option value="receptionist">Receptionist</option>
              <option value="housekeeping">Housekeeping</option>
            </select>
          </div>
          <div className="ui-toolbar-right">
            <span className="ui-card-count">{visible.length} account{visible.length === 1 ? "" : "s"}</span>
          </div>
        </div>

        <div className="ui-card-body">
          {loading ? (
            <p className="muted" style={{ padding: 20 }}>Loading accounts…</p>
          ) : visible.length === 0 ? (
            <EmptyState icon={UsersIcon} title="No accounts" description="Create staff login accounts with role-based permissions." />
          ) : (
            <table className="ui-table">
              <thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Status</th><th className="actions">Actions</th></tr></thead>
              <tbody>
                {visible.map((u) => (
                  <tr key={u.id}>
                    <td style={{ fontWeight: 600 }}>{u.full_name} {u.id === currentUser?.id && <span className="muted" style={{ fontSize: 11 }}>(you)</span>}</td>
                    <td className="muted">{u.username}</td>
                    <td><span className="status-badge status-booked" style={{ textTransform: "capitalize" }}>{u.role}</span></td>
                    <td><StatusBadge status={u.is_active ? "active" : "inactive"} /></td>
                    <td className="actions">
                      <div className="ui-row-actions">
                        <button
                          type="button"
                          className="ui-btn-sm ui-btn-ghost"
                          onClick={() => {
                            setModalError("");
                            setEditUser({ id: u.id, username: u.username, full_name: u.full_name, role: u.role, is_active: u.is_active });
                          }}
                        >
                          <Pencil size={13} /> Edit
                        </button>
                        <button
                          type="button"
                          className="ui-btn-sm ui-btn-ghost"
                          onClick={() => {
                            setModalError("");
                            setResetTarget({ id: u.id, full_name: u.full_name, new_password: "" });
                          }}
                        >
                          <KeyRound size={13} /> Reset
                        </button>
                        {u.id !== currentUser?.id && (
                          <button
                            type="button"
                            className="ui-btn-sm ui-btn-ghost"
                            style={{ color: "var(--danger-solid)" }}
                            onClick={() => setDeleteTarget(u)}
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </td>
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
          {modalError && <div className="error-box">{modalError}</div>}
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
              <div style={{ display: "flex", gap: 6 }}>
                <input style={{ flex: 1 }} type={showPw ? "text" : "password"} placeholder="Strong password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
                <button type="button" className="icon-btn" onClick={() => setShowPw((v) => !v)} aria-label="Toggle password">
                  {showPw ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>
            <div className="ui-field">
              <label>Role *</label>
              <CustomDropdown allowCustom={false} value={form.role} options={ROLE_OPTIONS} onChange={(v) => setForm({ ...form, role: v })} />
            </div>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(editUser)}
        onClose={() => setEditUser(null)}
        title={`Edit User — ${editUser?.username || ""}`}
        footer={
          <>
            <button type="button" className="ui-btn-ghost" onClick={() => setEditUser(null)}>Cancel</button>
            <button type="submit" form="edit-user-form" disabled={saving}>{saving ? "Saving…" : "Save Changes"}</button>
          </>
        }
      >
        {editUser && (
          <form id="edit-user-form" onSubmit={saveEditUser} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {modalError && <div className="error-box">{modalError}</div>}
            <div className="ui-form-grid">
              <div className="ui-field span-2">
                <label>Full Name *</label>
                <input value={editUser.full_name} onChange={(e) => setEditUser({ ...editUser, full_name: e.target.value })} />
              </div>
              <div className="ui-field">
                <label>Role *</label>
                <CustomDropdown allowCustom={false} value={editUser.role} options={ROLE_OPTIONS} onChange={(v) => setEditUser({ ...editUser, role: v })} />
              </div>
              <div className="ui-field">
                <label>Account Status</label>
                <CustomDropdown
                  allowCustom={false}
                  value={editUser.is_active ? "active" : "inactive"}
                  options={[{ value: "active", label: "Active" }, { value: "inactive", label: "Disabled" }]}
                  onChange={(v) => setEditUser({ ...editUser, is_active: v === "active" })}
                />
              </div>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        title={`Reset Password — ${resetTarget?.full_name || ""}`}
        size="sm"
        footer={
          <>
            <button type="button" className="ui-btn-ghost" onClick={() => setResetTarget(null)}>Cancel</button>
            <button type="submit" form="reset-pw-form" disabled={saving}>{saving ? "Saving…" : "Reset Password"}</button>
          </>
        }
      >
        {resetTarget && (
          <form id="reset-pw-form" onSubmit={submitResetPassword} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {modalError && <div className="error-box">{modalError}</div>}
            <div className="ui-field">
              <label>New Password (min 6 chars)</label>
              <input type="password" value={resetTarget.new_password} onChange={(e) => setResetTarget({ ...resetTarget, new_password: e.target.value })} />
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete User Account"
        message={`Permanently delete "${deleteTarget?.full_name}" (${deleteTarget?.username})?`}
        confirmLabel="Delete"
        danger
        busy={saving}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
