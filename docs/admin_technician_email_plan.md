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

- `SMTP_HOST`, required for email delivery
- `SMTP_PORT`, default `587`
- `SMTP_USER`, default empty
- `SMTP_PASSWORD`, default empty
- `SMTP_TLS`, default `false`
- `SMTP_SENDER_NAME`, default `CoopIoT Monitor`
- `SMTP_SENDER_ADDR`, default `SMTP_USER` or a placeholder sender address
- `PREDICTIVE_ALERT_COOLDOWN_SECONDS`, default `300` for anomaly alert cooldown

These are present in `backend/env.example` and passed into the `backend` service in `docker-compose.yml`.

The current SMTP helper supports STARTTLS via `SMTP_TLS=true`. It does not currently support implicit TLS on port `465`.

## Docker Compose

`docker-compose.yml` does not define MailHog or Mailpit as active runtime services.

The backend service receives SMTP settings through environment variables and should point to the configured SMTP provider. Inside the backend container, `localhost` means the backend container itself, so do not use `localhost` unless an SMTP server is actually running in that same container.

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
  - Keep placeholder SMTP provider values only.
  - Clarify Gmail app-password setup without storing real credentials.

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

### Optional Local Mail Catcher

MailHog or Mailpit can still be used outside the active Docker runtime for isolated local email testing. This is optional and is not part of the active Compose stack.

Local Python backend outside Docker:

1. Start a local mail catcher and note its SMTP host, SMTP port, and web UI port.
2. Set backend env:
   - `SMTP_HOST=<local-mail-catcher-host>`
   - `SMTP_PORT=<local-mail-catcher-smtp-port>`
   - `SMTP_TLS=false`
   - `SMTP_USER=`
   - `SMTP_PASSWORD=`
   - `SMTP_SENDER_NAME=CoopIoT Monitor`
   - `SMTP_SENDER_ADDR=no-reply@coop.local`
3. Start the backend.
4. Log in as admin.
5. Create a technician from User Management.
6. Confirm the backend returns success and the message appears in the local mail catcher UI.
7. Confirm the email contains the expected recipient, subject, username, email, and temporary password.
8. Confirm the technician can log in with the generated temporary password.

Docker backend with an optional local mail catcher:

1. Start the mail catcher in a way that the backend container can reach.
2. Set `SMTP_HOST` to a reachable host from inside the backend container.
   - With a host-run mail catcher, use a host address reachable from containers.
3. Set `SMTP_PORT` to the catcher SMTP port and `SMTP_TLS=false`.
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
6. No. MailHog/Mailpit is not in the active `docker-compose.yml` runtime.
7. Credentials are already emailed best-effort. Needed changes are explicit delivery status, real error handling, clearer frontend behavior, and SMTP config documentation.
8. Short term: keep one-time display as fallback. Safer target: only show "email sent" once delivery is reliable and resend/reset exists.
9. Risks: long-lived email copies, mailbox compromise, forwarding, visible frontend state, silent delivery failure, and no enforced first-login password change.
10. Safer alternative: invite link or forced password reset using a short-lived single-use token.
11. Next files: `backend/app/routers/admin.py`, `backend/app/utils/email_utils.py`, `frontend/src/components/UserManagementPanel.jsx`, and `backend/env.example`.
12. Validation: use the configured SMTP provider and recipient mailbox; optional local mail catchers may be used outside the active Compose runtime.
