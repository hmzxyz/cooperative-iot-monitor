# Administrator Technician Management Gap Plan

## Audit Scope

This audit checks whether Administrator technician management is complete for the report requirements:

- create technician accounts
- update technician account information
- block technician accounts
- delete technician accounts

No application code, Docker, MQTT, Node-RED, dashboard realtime, predictive insight, or predictive email alert logic was changed.

## 1. Which Admin User-Management Endpoints Currently Exist?

The backend admin router exposes these endpoints under `/api/admin`:

- `GET /api/admin/users`
  - Lists users ordered by `created_at` descending.
  - Requires the current user to have role `admin`.

- `POST /api/admin/users`
  - Creates a technician account.
  - Accepts `email` and `username`.
  - Generates a password on the backend.
  - Stores the password hash.
  - Attempts to send a credential email.
  - Returns the created user plus `temp_password`, `email_sent`, and `email_error`.

- `PATCH /api/admin/users/{user_id}/block`
  - Blocks a user.
  - Requires admin.
  - Prevents the current admin from blocking their own account.
  - Prevents blocking another admin account.

- `PATCH /api/admin/users/{user_id}/unblock`
  - Unblocks a user.
  - Requires admin.
  - Does not currently enforce the same admin/self restrictions as the block endpoint.

Missing backend admin endpoints:

- No endpoint to update technician username/email.
- No endpoint to delete technician accounts.
- No explicit backend rule that all manageable users must be technicians for every management action.

## 2. Which Frontend Actions Currently Exist?

`frontend/src/components/UserManagementPanel.jsx` currently supports:

- Load users from `/admin/users`.
- Create technician account with `email` and `username`.
- Display generated credentials once after creation.
- Display email delivery status after creation.
- Block a non-admin, non-current user.
- Unblock a non-admin, non-current user.

Missing frontend actions:

- No edit/update action for technician username/email.
- No delete action.
- No technician-only filtering for the full user list.

## 3. Does Admin Update Technician Username/Email?

No.

There is no backend update endpoint and no frontend edit form/action for technician username or email.

## 4. Does Admin Block Technician Accounts?

Yes.

The frontend exposes a block button for users that are not the current user and not admins. The backend supports `PATCH /api/admin/users/{user_id}/block`.

The backend prevents:

- blocking yourself
- blocking another admin

## 5. Does Admin Unblock Technician Accounts?

Yes.

The frontend exposes an unblock button for blocked users that are not the current user and not admins. The backend supports `PATCH /api/admin/users/{user_id}/unblock`.

Gap:

- The unblock endpoint does not explicitly limit the target to technicians. The UI avoids admin targets, but the backend should enforce the technician-only management rule.

## 6. Does Admin Delete Technician Accounts?

No.

There is no backend delete endpoint and no frontend delete action.

## 7. Does Blocked Technician Login Get Rejected?

Yes.

`backend/app/routers/auth.py` rejects blocked users during login with HTTP 403:

- `/api/auth/login` checks `user.is_blocked`.
- `/api/auth/verify-otp` also checks `user.is_blocked`.

## 8. Does Deleted Technician Login Get Rejected?

There is no technician delete flow today.

If a future delete endpoint removes the user row, login would be rejected because the auth lookup would not find the user. The future delete implementation should validate this explicitly.

## 9. Can Admin Accidentally Block/Delete Themselves?

Current state:

- Block self: prevented by both backend and frontend.
- Delete self: not possible because no delete endpoint exists.

Required future behavior:

- The delete endpoint must explicitly reject deleting the current admin account.
- The delete endpoint should reject deleting any admin account.
- The update endpoint should reject changing protected admin accounts through technician management routes.

## 10. Are Only Technician Accounts Manageable From The UI?

No.

The UI lists all users returned by `/api/admin/users`, including admins. It hides block/unblock controls for the current user and admins, but it does not filter the list to technicians.

If a non-admin, non-technician role such as `viewer` exists in the database, the UI would allow block/unblock actions for that user.

## 11. Are There Any Viewer Role Leftovers?

Yes.

`backend/app/routers/auth.py` still defines:

```python
role: Literal["technician", "admin", "viewer"] = "technician"
```

The `User.role` database field is also a plain string, so the database does not enforce only `admin` and `technician`.

This conflicts with the report requirement that only admin and technician roles should exist.

## 12. What Is Missing Compared With The Report?

Missing or incomplete items:

- Admin cannot update technician account information.
- Admin cannot delete technician accounts.
- Backend management actions are not consistently restricted to technician targets.
- UI does not show only technician accounts as manageable users.
- Viewer role remains in backend auth schema.
- Role values are not enforced by a database enum or model-level validation.
- Public/backend auth registration still accepts role input, including `admin` and `viewer`, if the endpoint remains exposed.
- OTP verification can auto-provision technician users outside the admin creation flow.

The report requirement is narrower and cleaner:

- Administrator manages technician accounts.
- Technician does not manage users.
- Only admin and technician roles exist.
- User management is separate from monitoring.

## 13. Exact Files To Modify Next

Backend:

- `backend/app/routers/admin.py`
  - Add update technician endpoint.
  - Add delete technician endpoint.
  - Add shared target validation so management actions only apply to technicians.
  - Preserve self/admin safety checks.
  - Add duplicate username/email handling for updates.

- `backend/app/routers/auth.py`
  - Remove `viewer` from accepted roles.
  - Review whether public registration and OTP auto-provisioning should remain enabled.
  - Ensure only valid roles are issued in auth responses.

- `backend/app/models/user.py`
  - Optional: add model-level role validation or prepare for a database constraint.
  - A database migration is only needed if enforcing role constraints at the database level or changing delete semantics.

Frontend:

- `frontend/src/components/UserManagementPanel.jsx`
  - Add edit/update UI for technician username/email.
  - Add delete UI with confirmation.
  - Show management actions only for technician accounts.
  - Keep admins visible only if needed, without technician management controls.

- `frontend/src/context/AuthContext.jsx`
  - Likely no change unless auth role handling is tightened.

- `frontend/src/api.js`
  - Likely no change unless admin API helpers are centralized.

Tests:

- Add or update backend tests for admin management endpoints if a test suite is present.
- Add or update frontend tests if the project has a UI test setup.

## 14. Validation Plan

Backend validation:

- Run a backend import/compile check.
- Run backend tests if available.
- Confirm `GET /api/admin/users` requires admin.
- Confirm technician users cannot call admin endpoints.
- Confirm admin can create a technician.
- Confirm admin can update technician username/email.
- Confirm duplicate username/email updates are rejected.
- Confirm admin can block a technician.
- Confirm blocked technician login is rejected with HTTP 403.
- Confirm admin can unblock a technician.
- Confirm unblocked technician login succeeds.
- Confirm admin can delete a technician.
- Confirm deleted technician login is rejected.
- Confirm admin cannot block themselves.
- Confirm admin cannot delete themselves.
- Confirm admin cannot manage another admin through technician management endpoints.
- Confirm viewer role cannot be created through auth or admin flows.

Frontend validation:

- Run `cd frontend && npm run build`.
- Log in as admin.
- Confirm user management remains separate from monitoring views.
- Confirm only admin can access technician management UI.
- Confirm technician users cannot access user management UI.
- Create a technician from the UI.
- Edit the technician username/email from the UI.
- Block and unblock the technician from the UI.
- Delete the technician from the UI.
- Confirm management controls are not shown for admin accounts.
- Confirm no viewer role appears or is manageable.

System validation:

- Run `docker compose config`.
- Run `docker compose up --build -d`.
- Confirm backend health.
- Confirm dashboard monitoring still works.
- Confirm MQTT, Node-RED, predictive insights, and predictive alert emails are unaffected.
