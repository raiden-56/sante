# Security

## Authentication

- **Passwords:** Argon2id, with a dummy hash check for unknown emails so response timing does not reveal
  which accounts exist. The error message is the same for unknown email and wrong password.
- **Mobile OTP:** 6 digits from a CSPRNG, stored as an HMAC, valid for 5 minutes, at most 5 attempts, and a
  30-second resend cooldown. OTP routes are rate limited. In production the OTP endpoint refuses to run
  without a live SMS provider, so codes are never written to logs.
- **Passkeys (WebAuthn):** discoverable credentials with user verification. Only the public key and
  counter are stored. Fingerprint and Face ID never leave the device.
- **Tokens:**
  - Access JWT (15 min) is kept in memory only.
  - The refresh token (30 days) is an `httpOnly`, `SameSite=Strict` cookie scoped to `/api/v1/auth`,
    stored server-side as a SHA-256 hash and rotated on every use.
  - Re-using an already-rotated token revokes the whole token family.
  - `/auth/refresh` and `/auth/logout` also require the double-submit CSRF header.
- **Sessions:** users see their devices and can revoke them. Suspension, a password reset or a password
  change revokes sessions.

## Authorisation

- Roles and permissions are loaded from the database on every request (`loadAuthContext`), never taken
  from the token or the client, so suspensions and role changes apply immediately.
- Route-level `requirePermission(...)` plus resource ownership checks: shop owner, warehouse staff
  assignment, assigned rider, order customer. Other people's resources answer **404** so their existence
  is not revealed.
- The order state machine enforces which relation (customer, retailer, warehouse, rider, admin) may make
  each transition.

## Money

- The server calculates prices and totals from database prices. A mismatch with what the client
  displayed is refused (`409 PRICE_CHANGED`).
- Manual UPI verification is allowed only for the assigned rider, the order's shop owner or that
  warehouse's staff. It requires the explicit merchant-side confirmation, is idempotent and is
  concurrency-safe.
- Customer screenshots and customer-entered references are never accepted as proof.
- Verification rows and the audit log are append-only, enforced by database triggers. Only admins can
  reverse a confirmation, and a reason is required.
- The handover OTP is derived with an HMAC from a server secret, never stored, shown only to the
  customer, and limited to 5 attempts.

## Platform

- Helmet security headers, a CORS allow-list, a 1 MB JSON limit and `trust proxy` for real client IPs.
- Rate limits: general API, auth endpoints and money-moving endpoints.
- Uploads: 5 MB limit, type detected from magic bytes (JPEG/PNG/WebP, PDF only for documents), no SVG,
  random file names.
- CSV exports neutralise spreadsheet formula injection.
- Secrets come only from environment variables. The API refuses to start in production with
  placeholder JWT secrets.
- Logs redact authorization headers, cookies, passwords and codes.

## Before production

- Use HTTPS everywhere. Cookies are `Secure` when `NODE_ENV=production`.
- Encrypt `RetailerProfile.bankAccountNo` at rest (KMS or pgcrypto). It is stored in plain text in
  development.
- Configure the SMS, email, storage and push providers.
- Run behind a reverse proxy with request-size and slow-loris protection.
- Add Redis for shared rate limits when running more than one API instance.
- Review `docs/ROADMAP.md` for the open items.
