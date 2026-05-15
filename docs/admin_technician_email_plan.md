# Admin Technician Email Plan

## Current Flow

An Administrator creates technicians from `frontend/src/components/UserManagementPanel.jsx`.

The form state is:

- `email`
- `username`

The form submits `POST /api/admin/users` through `adminFetch('/admin/users', token, ...)`. The request body is exactly:

```json
{
  "email": "...",
  "username": "..."
}
```

The backend endpoint is `create_technician()` in `backend/app/routers/admin.py`:

- Route: `POST /api/admin/users`
- Router prefix: `/api/admin`
- Requires bearer auth.
- Requires `current_user.role == "admin"` via `_require_admin`.
- Request schema: local `CreateTechnicianRequest` with `email: EmailStr` and `username: str` with `min_length=3`.

The admin does not provide the technician password. The backend generates it with `_generate_temp_password(length=12)`, hashes it with `hash_password()`, stores only the hash, and returns the plain temporary password once as `temp_password`.

After the user row is committed, `backend/app/routers/admin.py` currently tries to send a welcome email containing username, email, and the generated temporary password. This is best effort: SMTP errors are swallowed with `except Exception: pass`, so account creation succeeds even if email delivery fails.

The frontend currently displays the returned credentials in a "Share with the new technician" box:

- username
- email
- password from `created.temp_password`

It also shows this note: "A welcome email was sent (if SMTP is configured). Copy these credentials as a backup."

## Email Utility

The backend already has an email utility: `backend/app/utils/email_utils.py`.

It provides:

- `send_email_sync(to_addr, subject, body_text)`
- `generate_and_store_otp(email)`
- `validate_otp(email, code)`
- `clear_otp(email)`

`send_email_sync()` sends plain-text SMTP email with `smtplib.SMTP`, optional STARTTLS, and optional SMTP login. It is used by:

- `backend/app/routers/auth.py` for OTP email.
- `backend/app/routers/admin.py` for technician welcome credentials.

There is no separate `backend/app/config.py`, settings module, `backend/app/models.py`, `backend/app/schemas.py`, or `backend/app/security.py` in the current tree. The relevant files are:

- `backend/app/auth.py` for JWT and password hashing.
- `backend/app/models/user.py` for the `User` ORM model.
- Router-local Pydantic schemas in `backend/app/routers/admin.py` and `backend/app/routers/auth.py`.

## SMTP Environment

Supported SMTP environment variables are:

- `SMTP_HOST`, default `localhost`
- `SMTP_PORT`, default `1025`
- `SMTP_USER`, default empty
- `SMTP_PASSWORD`, default empty
- `SMTP_TLS`, default `false`
- `SMTP_SENDER_NAME`, default `CoopIoT Monitor`
- `SMTP_SENDER_ADDR`, default `SMTP_USER`

These are present in `backend/env.example` and passed into the `backend` service in `docker-compose.yml`.

The current SMTP helper supports STARTTLS via `SMTP_TLS=true`. It does not currently support implicit TLS on port `465`.

## Docker Compose

`docker-compose.yml` does not currently define MailHog or Mailpit.

The backend service defaults `SMTP_HOST` to `localhost` and `SMTP_PORT` to `1025`. Inside the backend container, `localhost` means the backend container itself, so this default will not reach a MailHog/Mailpit process running on the host unless the host is exposed through a reachable hostname/address. If MailHog/Mailpit is later added as a Compose service, `SMTP_HOST` should be the service name, for example `mailhog` or `mailpit`.

## Changes Needed Next

Strictly speaking, credentials are already emailed after technician creation, but the implementation is not reliable or observable. The next implementation step should make delivery explicit and safer.

Exact files to modify:

- `backend/app/routers/admin.py`
  - Stop swallowing email failures silently.
  - Return an explicit delivery status such as `email_sent: true`.
  - Decide whether a failed email should fail the request, roll back user creation, or create the account but return `email_sent: false`.
  - Prefer extracting the email body construction into a helper instead of keeping long text inline in the endpoint.

- `backend/app/utils/email_utils.py`
  - Add a clearer email-sending result or custom exception.
  - Optionally add support for implicit SSL SMTP if Gmail port `465` is desired later.
  - Validate `SMTP_SENDER_ADDR` fallback behavior so production email always has a valid sender.

- `frontend/src/components/UserManagementPanel.jsx`
  - Update copy and UI behavior based on `email_sent`.
  - Stop presenting "email was sent" as uncertain once backend reports the real result.
  - Consider removing the visible password after reliable email delivery is enforced.

- `backend/env.example`
  - Clarify MailHog/Mailpit host rules for local Python vs Docker.
  - Clarify Gmail app-password setup.

- `docker-compose.yml`
  - Later, add MailHog or Mailpit service for local Docker validation. Do not change it in this planning step.

Optional future files if the implementation becomes more structured:

- Add `backend/app/config.py` or `backend/app/settings.py` for typed SMTP settings instead of reading env vars directly in the utility.
- Add `backend/app/schemas.py` if API request/response schemas are centralized later.

## Frontend Credential Display Recommendation

For the immediate implementation, keep a one-time credential display only as a fallback if email delivery is still best effort.

For the safer target behavior, the frontend should not display the generated password. It should show a result like:

- "Technician account created and credentials email sent."
- If delivery fails: "Account created, but email delivery failed. Retry sending credentials or reset the password."

That safer target requires the backend to expose a retry/resend or password-reset path. Without that, hiding the generated password could lock the admin out of sharing initial access when SMTP is misconfigured.

## Password Email Risks

Emailing passwords is risky because:

- Email is often stored long-term in inboxes, backups, and mail provider logs.
- Plain credentials can be forwarded or exposed by mailbox compromise.
- The backend must handle the plain temporary password long enough to compose the message.
- Current frontend also stores the visible password in React state until the panel is closed or replaced.
- Current email failure handling is silent, so admins may believe delivery succeeded when it did not.
- There is no enforced first-login password change in the current code.

## Safer Future Alternative

The safer future design is an invite or reset-token flow:

- Admin enters technician email and username.
- Backend creates the user in a pending or password-reset-required state.
- Backend emails a single-use, short-lived invite link.
- Technician sets their own password.
- Backend stores only hashed passwords and hashed invite/reset tokens.
- Token use invalidates the token immediately.
- Login can require password setup or password change before dashboard access.

This avoids emailing a usable password and removes the need for the admin to see or manually share credentials.

## Validation Plan

### Local MailHog or Mailpit

Local Python backend outside Docker:

1. Start MailHog or Mailpit locally with SMTP on `localhost:1025` and web UI on its usual UI port.
2. Set backend env:
   - `SMTP_HOST=localhost`
   - `SMTP_PORT=1025`
   - `SMTP_TLS=false`
   - `SMTP_USER=`
   - `SMTP_PASSWORD=`
   - `SMTP_SENDER_NAME=CoopIoT Monitor`
   - `SMTP_SENDER_ADDR=no-reply@coop.local`
3. Start the backend.
4. Log in as admin.
5. Create a technician from User Management.
6. Confirm the backend returns success and the message appears in the MailHog/Mailpit UI.
7. Confirm the email contains the expected recipient, subject, username, email, and temporary password.
8. Confirm the technician can log in with the generated temporary password.

Docker backend without modifying Compose:

1. Start MailHog/Mailpit in a way that the backend container can reach.
2. Set `SMTP_HOST` to a reachable host from inside the backend container.
   - With a Compose mail service later, use the service name, such as `mailhog` or `mailpit`.
   - With a host-run mail catcher, use a host address reachable from containers.
3. Keep `SMTP_PORT=1025` and `SMTP_TLS=false`.
4. Restart the backend container with those env values.
5. Repeat the admin technician creation test.

### Gmail App-Password SMTP

1. Enable 2-Step Verification on the Gmail account.
2. Create a Gmail App Password.
3. Set backend env:
   - `SMTP_HOST=smtp.gmail.com`
   - `SMTP_PORT=587`
   - `SMTP_TLS=true`
   - `SMTP_USER=your_email@gmail.com`
   - `SMTP_PASSWORD=your_app_password`
   - `SMTP_SENDER_NAME=CoopIoT Monitor`
   - `SMTP_SENDER_ADDR=your_email@gmail.com`
4. Restart the backend.
5. Log in as admin and create a technician using a real recipient address.
6. Confirm the backend reports the expected delivery result.
7. Confirm the recipient receives the welcome email.
8. Confirm the technician can log in with the temporary password.
9. Check backend logs for SMTP errors.

## Direct Answers

1. Frontend fields: `email` and `username`.
2. Backend endpoint: `POST /api/admin/users`, implemented by `create_technician()` in `backend/app/routers/admin.py`.
3. The backend generates the password; the admin does not enter it.
4. Yes. `backend/app/utils/email_utils.py` provides `send_email_sync()`.
5. Supported SMTP env vars: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_TLS`, `SMTP_SENDER_NAME`, and `SMTP_SENDER_ADDR`.
6. No. MailHog/Mailpit is not currently in `docker-compose.yml`.
7. Credentials are already emailed best-effort. Needed changes are explicit delivery status, real error handling, clearer frontend behavior, SMTP config documentation, and eventually a MailHog/Mailpit Compose service.
8. Short term: keep one-time display as fallback. Safer target: only show "email sent" once delivery is reliable and resend/reset exists.
9. Risks: long-lived email copies, mailbox compromise, forwarding, visible frontend state, silent delivery failure, and no enforced first-login password change.
10. Safer alternative: invite link or forced password reset using a short-lived single-use token.
11. Next files: `backend/app/routers/admin.py`, `backend/app/utils/email_utils.py`, `frontend/src/components/UserManagementPanel.jsx`, `backend/env.example`, and later `docker-compose.yml`.
12. Validation: use MailHog/Mailpit on SMTP `1025` for local capture; use Gmail `smtp.gmail.com:587` with `SMTP_TLS=true` and an app password for real delivery.
