import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';

async function adminFetch(path, token, options = {}) {
  const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api';
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: { Authorization: `Bearer ${token}`, ...options.headers },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.detail || `Error ${res.status}`);
  return body;
}

function roleLabel(role) {
  if (role === 'admin') return 'Administrator';
  return 'Technician';
}

function normalizedRole(role) {
  return role === 'admin' ? 'admin' : 'technician';
}

function UserRow({
  user,
  isEditing,
  editForm,
  busy,
  onStartEdit,
  onCancelEdit,
  onEditField,
  onSaveEdit,
  onBlock,
  onUnblock,
  onDelete,
}) {
  const isBlocked = user.is_blocked;
  const canManage = user.role === 'technician';
  const displayRole = normalizedRole(user.role);

  return (
    <div className={`umgmt-user-row${isBlocked ? ' umgmt-user-row--blocked' : ''}`}>
      <div className="umgmt-user-row-main">
        <div className="umgmt-user-identity">
          <div className="umgmt-user-avatar" aria-hidden="true">
            {(user.username?.[0] ?? '?').toUpperCase()}
          </div>
          <div className="umgmt-user-info">
            <span className="umgmt-user-name">{user.username}</span>
            <span className="umgmt-user-email">{user.email}</span>
          </div>
        </div>

        <div className="umgmt-user-meta">
          <span className={`navbar__role-badge navbar__role-badge--${displayRole}`}>
            {roleLabel(displayRole)}
          </span>
          <span className={`umgmt-status-badge ${isBlocked ? 'umgmt-status-badge--blocked' : 'umgmt-status-badge--active'}`}>
            {isBlocked ? 'Blocked' : 'Enabled'}
          </span>
        </div>

        {canManage && (
          <div className="umgmt-user-actions">
            <button
              type="button"
              className="umgmt-action-btn umgmt-action-btn--edit"
              onClick={() => onStartEdit(user)}
              disabled={busy || isEditing}
            >
              Edit
            </button>
            <button
              type="button"
              className={`umgmt-action-btn${isBlocked ? ' umgmt-action-btn--unblock' : ' umgmt-action-btn--block'}`}
              onClick={() => isBlocked ? onUnblock(user.id) : onBlock(user.id)}
              disabled={busy}
              title={isBlocked ? 'Restore technician access' : 'Block technician access'}
            >
              {isBlocked ? 'Unblock' : 'Block'}
            </button>
            <button
              type="button"
              className="umgmt-action-btn umgmt-action-btn--delete"
              onClick={() => onDelete(user)}
              disabled={busy}
            >
              Delete
            </button>
          </div>
        )}
      </div>

      {isEditing && (
        <form className="umgmt-edit-form" onSubmit={(e) => onSaveEdit(e, user.id)}>
          <div className="field">
            <label htmlFor={`umgmt-edit-email-${user.id}`}>Email</label>
            <input
              id={`umgmt-edit-email-${user.id}`}
              type="email"
              required
              value={editForm.email}
              onChange={(e) => onEditField('email', e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor={`umgmt-edit-username-${user.id}`}>Username</label>
            <input
              id={`umgmt-edit-username-${user.id}`}
              type="text"
              required
              minLength={3}
              value={editForm.username}
              onChange={(e) => onEditField('username', e.target.value)}
            />
          </div>
          <div className="umgmt-edit-actions">
            <button
              type="button"
              className="umgmt-secondary-btn"
              onClick={onCancelEdit}
              disabled={busy}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="primary-button umgmt-save-btn"
              disabled={busy}
            >
              {busy ? 'Saving...' : 'Save changes'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

export default function UserManagementPanel({ onClose }) {
  const { token } = useAuth();
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({ email: '', username: '' });
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [newCreds, setNewCreds] = useState(null);
  const [editingUserId, setEditingUserId] = useState(null);
  const [editForm, setEditForm] = useState({ email: '', username: '' });
  const [busyUserId, setBusyUserId] = useState(null);
  const panelRef = useRef(null);

  const technicianUsers = useMemo(
    () => users.filter((user) => user.role === 'technician'),
    [users]
  );

  useEffect(() => {
    adminFetch('/admin/users', token)
      .then(setUsers)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [token]);

  // Close on Escape
  useEffect(() => {
    const handler = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onClose]);

  const clearActionMessages = () => {
    setError('');
    setSuccess('');
    setNewCreds(null);
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setCreating(true);
    setError('');
    setSuccess('');
    setNewCreds(null);
    setEditingUserId(null);
    try {
      const created = await adminFetch('/admin/users', token, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      setUsers((prev) => [created, ...prev]);
      setNewCreds({
        username: created.username,
        email: created.email,
        password: created.temp_password,
        emailSent: created.email_sent,
        emailError: created.email_error,
      });
      setForm({ email: '', username: '' });
      setSuccess(
        created.email_sent
          ? 'Technician account created and credentials email sent.'
          : 'Technician account created, but email delivery failed. Copy the credentials manually.'
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setCreating(false);
    }
  };

  const handleStartEdit = (user) => {
    clearActionMessages();
    setEditingUserId(user.id);
    setEditForm({ email: user.email, username: user.username });
  };

  const handleCancelEdit = () => {
    setEditingUserId(null);
    setEditForm({ email: '', username: '' });
  };

  const handleEditField = (field, value) => {
    setEditForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleSaveEdit = async (e, userId) => {
    e.preventDefault();
    setBusyUserId(userId);
    clearActionMessages();
    try {
      const updated = await adminFetch(`/admin/users/${userId}`, token, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editForm),
      });
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      setEditingUserId(null);
      setEditForm({ email: '', username: '' });
      setSuccess('Technician updated.');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusyUserId(null);
    }
  };

  const handleBlock = async (userId) => {
    setBusyUserId(userId);
    clearActionMessages();
    try {
      const updated = await adminFetch(`/admin/users/${userId}/block`, token, { method: 'PATCH' });
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      setSuccess('Technician blocked.');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusyUserId(null);
    }
  };

  const handleUnblock = async (userId) => {
    setBusyUserId(userId);
    clearActionMessages();
    try {
      const updated = await adminFetch(`/admin/users/${userId}/unblock`, token, { method: 'PATCH' });
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      setSuccess('Technician unblocked.');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusyUserId(null);
    }
  };

  const handleDelete = async (user) => {
    const confirmed = window.confirm(`Delete technician account "${user.username}"? This cannot be undone.`);
    if (!confirmed) return;

    setBusyUserId(user.id);
    clearActionMessages();
    try {
      await adminFetch(`/admin/users/${user.id}`, token, { method: 'DELETE' });
      setUsers((prev) => prev.filter((u) => u.id !== user.id));
      if (editingUserId === user.id) {
        setEditingUserId(null);
        setEditForm({ email: '', username: '' });
      }
      setSuccess('Technician deleted.');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusyUserId(null);
    }
  };

  return (
    <>
      <div className="umgmt-backdrop" onClick={onClose} aria-hidden="true" />
      <aside className="umgmt-panel" ref={panelRef} role="dialog" aria-label="User Management">
        {/* Header */}
        <div className="umgmt-header">
          <div>
            <p className="section-kicker">Admin</p>
            <h2 className="umgmt-title">User Management</h2>
            <p className="umgmt-subtitle">Create, edit, block, and remove technician accounts.</p>
          </div>
          <button className="umgmt-close" onClick={onClose} aria-label="Close">✕</button>
        </div>

        {/* Error / success banners */}
        {error && <p className="login-error umgmt-banner">{error}</p>}
        {success && <p className="login-success umgmt-banner">{success}</p>}

        {/* New-credentials box */}
        {newCreds && (
          <div className="umgmt-creds-box">
            <p className="umgmt-creds-label">Share with the new technician:</p>
            <div className="umgmt-creds-row">
              <span>Username</span><strong>{newCreds.username}</strong>
            </div>
            <div className="umgmt-creds-row">
              <span>Email</span><strong>{newCreds.email}</strong>
            </div>
            <div className="umgmt-creds-row">
              <span>Password</span>
              <strong className="umgmt-creds-password">{newCreds.password}</strong>
            </div>
            <p className="umgmt-creds-note">
              {newCreds.emailSent
                ? 'Credentials were emailed. Keep this copy only as a fallback.'
                : 'Email delivery failed. Copy these credentials manually.'}
              {!newCreds.emailSent && newCreds.emailError ? ` ${newCreds.emailError}` : ''}
            </p>
          </div>
        )}

        {/* Create technician form */}
        <section className="umgmt-section">
          <div className="umgmt-section-heading">
            <h3 className="umgmt-section-title">Create Technician</h3>
            <p>Credentials are generated and sent using the existing email flow.</p>
          </div>
          <form className="umgmt-form" onSubmit={handleCreate}>
            <div className="field">
              <label htmlFor="umgmt-email">Email</label>
              <input
                id="umgmt-email"
                type="email"
                required
                placeholder="technician@company.com"
                value={form.email}
                onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
              />
            </div>
            <div className="field">
              <label htmlFor="umgmt-username">Username</label>
              <input
                id="umgmt-username"
                type="text"
                required
                minLength={3}
                placeholder="ahmed.benali"
                value={form.username}
                onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))}
              />
            </div>
            <button
              className="primary-button umgmt-create-btn"
              type="submit"
              disabled={creating}
            >
              {creating ? 'Creating...' : 'Create & Send Email'}
            </button>
          </form>
        </section>

        {/* Technicians list */}
        <section className="umgmt-section">
          <div className="umgmt-section-heading umgmt-section-heading--inline">
            <div>
              <h3 className="umgmt-section-title">Technicians</h3>
              <p>Enabled means the account can log in.</p>
            </div>
            {!loading && <span className="umgmt-count">{technicianUsers.length}</span>}
          </div>

          {loading && <p className="umgmt-loading">Loading...</p>}

          {!loading && technicianUsers.length === 0 && (
            <p className="umgmt-empty">No technician accounts found.</p>
          )}

          <div className="umgmt-user-list">
            {technicianUsers.map((u) => (
              <UserRow
                key={u.id}
                user={u}
                isEditing={editingUserId === u.id}
                editForm={editForm}
                busy={busyUserId === u.id}
                onStartEdit={handleStartEdit}
                onCancelEdit={handleCancelEdit}
                onEditField={handleEditField}
                onSaveEdit={handleSaveEdit}
                onBlock={handleBlock}
                onUnblock={handleUnblock}
                onDelete={handleDelete}
              />
            ))}
          </div>
        </section>
      </aside>
    </>
  );
}
