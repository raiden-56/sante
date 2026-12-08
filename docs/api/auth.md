# Auth, account, notifications & uploads API

Base path `/api/v1`. Success: `{ data }` (lists: `{ data, meta }`). Errors: `{ error: { code, message, details? } }`.
"Auth" below means `Authorization: Bearer <accessToken>`.

Code: `apps/api/src/modules/auth/*`, `apps/api/src/modules/users/me.routes.ts`, `apps/api/src/modules/uploads/*`.

## Tokens, cookies and CSRF

| Item | Details |
|---|---|
| Access token | JWT (`signAccessToken(userId, sessionId)`), `ACCESS_TOKEN_TTL_SECONDS` (default 15 min). Kept in memory by the web app. Roles/permissions are **not** in the token; they are loaded from the DB on every request. |
| Refresh token | 48 random bytes (base64url). Only its SHA-256 is stored (`Session.refreshTokenHash`). Cookie `santhe_rt`: `HttpOnly`, `SameSite=Strict`, `Secure` in production, `Path=/api/v1/auth`, max-age `REFRESH_TOKEN_TTL_DAYS`. |
| CSRF cookie | `santhe_csrf`: random, readable by JS, `SameSite=Strict`, `Path=/`. `/auth/refresh` and `/auth/logout` require header `X-CSRF-Token` equal to it (else `403 CSRF`). |
| Rotation | Every refresh marks the old `Session` row `rotatedAt`+`revokedAt` and creates a new row in the same `familyId` (one family = one device). |
| Reuse detection | Presenting an already-rotated token **≥ 20 s** after rotation revokes the whole family, clears cookies and returns `401 TOKEN_REUSE`. Within 20 s it is treated as a multi-tab race: `401 TOKEN_RACE`, nothing revoked, cookies untouched (the other tab already holds the new cookie). |

Every successful sign-in (OTP, password, register, passkey, Google) sets both cookies, updates `lastLoginAt`,
writes an `AUTH_LOGIN` audit row and returns `{ data: AuthResponseDTO }`:

```json
{ "accessToken": "…", "expiresIn": 900, "user": { "id": "…", "fullName": "Asha Kulkarni", "phone": "+919900000010",
  "email": "asha@santhe.local", "locale": "en", "roles": ["CUSTOMER"], "permissions": ["cart:manage:own", "…"],
  "hasPassword": true, "passkeyCount": 0, "shopIds": [], "warehouseIds": [], "riderStatus": null } }
```

Sign-in bodies may include an optional `deviceName` (≤ 60 chars) for the devices list; otherwise a label such
as "Chrome on Android" is derived from the user agent.

Suspended accounts: `403 ACCOUNT_SUSPENDED`; soft-deleted accounts: `403 ACCOUNT_CLOSED`.

## Endpoints – `/auth`

`authLimiter` = 20 requests / 15 min / IP.

| Method | Path | Access | Purpose |
|---|---|---|---|
| POST | `/auth/otp/request` | public, authLimiter | `{ phone }` → sends a 6-digit login code. Response `{ sentTo, expiresInSeconds: 300, resendAfterSeconds: 30, devCode? }` |
| POST | `/auth/otp/verify` | public, authLimiter | `{ phone, code, fullName?, deviceName? }` → `AuthResponseDTO`. Unknown number without `fullName` → `400 NAME_REQUIRED` (code stays valid; resubmit with the name). New users get the `CUSTOMER` role and `phoneVerified=true`. |
| POST | `/auth/register` | public, authLimiter | `registerSchema` (+`deviceName?`) → `201 AuthResponseDTO`. `409 EMAIL_TAKEN` / `409 PHONE_TAKEN`. |
| POST | `/auth/login` | public, authLimiter | `{ email, password, deviceName? }` → `AuthResponseDTO`. Unknown email and wrong password both answer `401 INVALID_CREDENTIALS` "Incorrect email or password" with similar timing (a dummy Argon2 verify runs for unknown users). |
| POST | `/auth/refresh` | refresh cookie + `X-CSRF-Token` | Rotates the refresh token → `AuthResponseDTO`. `401 UNAUTHORIZED` (no/unknown/expired cookie), `401 TOKEN_RACE`, `401 TOKEN_REUSE`, `403 CSRF`. |
| POST | `/auth/logout` | `X-CSRF-Token` | Revokes the current session (family), clears cookies → `{ signedOut: true }`. Audited `AUTH_LOGOUT`. |
| GET | `/auth/me` | Auth | Fresh `AuthUserDTO`. |
| POST | `/auth/forgot-password` | public, authLimiter | `{ email }` → always `200 { message }`. Creates a `PasswordResetToken` (SHA-256 stored, 30 min, older links invalidated). |
| POST | `/auth/reset-password` | public, authLimiter | `{ token, password }` → `{ message }`. Consumes the token, sets the password, **revokes every session**. `400 RESET_TOKEN_INVALID`. |
| POST | `/auth/change-password` | Auth | `{ currentPassword?, newPassword }` → `AuthUserDTO`. `currentPassword` required when the user already has one (`400 CURRENT_PASSWORD_REQUIRED`, `400 INVALID_PASSWORD`). Other devices are signed out; the current one stays. |
| POST | `/auth/passkeys/register/options` | Auth | WebAuthn creation options (discoverable credential, user verification required; existing passkeys excluded). |
| POST | `/auth/passkeys/register/verify` | Auth | `{ response, nickname? }` → `201 PasskeyDTO`. `400 CHALLENGE_INVALID`, `400 PASSKEY_INVALID`, `409 PASSKEY_EXISTS`. |
| POST | `/auth/passkeys/login/options` | public, authLimiter | WebAuthn request options with empty `allowCredentials` (the device offers its SANTHE passkeys). |
| POST | `/auth/passkeys/login/verify` | public, authLimiter | `{ response, deviceName? }` → `AuthResponseDTO`. `401 PASSKEY_UNKNOWN`, `401 PASSKEY_INVALID`. |
| POST | `/auth/google` | public, authLimiter | `{ idToken }`. `501 PENDING_CONFIGURATION` unless `GOOGLE_CLIENT_ID` is set. When set, the ID token is verified against Google's signing certificates (audience, issuer, expiry) behind the `GoogleVerifier` interface (`modules/auth/google.ts`); sign-in links by `googleSub`, then by verified email, else creates a customer. |

### OTP rules
- Code: 6 digits from a CSPRNG, stored as `HMAC(secret, "login:<phone>:<code>")` in `OtpCode` (purpose `LOGIN`), valid 5 minutes.
- Only the newest code works; requesting a new one invalidates older ones.
- Resend cooldown 30 s → `429 OTP_COOLDOWN` with `details.retryAfterSeconds`. At most 8 codes per phone per hour → `429 RATE_LIMITED`.
- 5 wrong attempts lock the code → `429 OTP_LOCKED`. Wrong code → `400 OTP_INVALID` with `details.attemptsLeft`. Expired/used → `400 OTP_EXPIRED`.
- Delivery goes through `integrations/sms.ts`. If the provider fails → `503 PENDING_CONFIGURATION`.
- **Development only:** while the SMS provider is not live (`SMS_PROVIDER` empty) and `NODE_ENV=development`, the response
  includes `devCode` and the code is also printed to the API log. The web app shows it labelled "Development only".
  In production without a live provider, `/auth/otp/request` refuses with `503 PENDING_CONFIGURATION`.

### Password reset email
Email delivery is **pending configuration**. In development the reset link
(`${WEB_ORIGIN}/reset-password?token=…`) is written to the API log (look for "Password reset link"); it is never returned by the API.

### Passkeys
Challenges are stored in `WebAuthnChallenge` (5-minute expiry) and deleted on use. RP ID / name / origin come from
`WEBAUTHN_RP_ID`, `WEBAUTHN_RP_NAME`, `WEBAUTHN_ORIGIN` (comma-separated origins allowed). Only the credential ID, public key,
signature counter, transports, device type and backup flag are stored. **No biometric data is ever received or stored.**
The counter and `lastUsedAt` are updated on each sign-in.

## Endpoints – `/me` (all require Auth; scoped to the signed-in user)

| Method | Path | Purpose |
|---|---|---|
| GET | `/me` | `AuthUserDTO` |
| PATCH | `/me` | `profileUpdateSchema` → `AuthUserDTO`. Email must be unique (`409 EMAIL_TAKEN`); a changed email is marked unverified. |
| GET | `/me/sessions` | `SessionDTO[]` of active sessions; `current: true` marks this device. |
| DELETE | `/me/sessions/:id` | Revoke that device (whole family) → `{ revoked, current }`. Audited `SESSION_REVOKED`. 404 for other users' sessions. |
| POST | `/me/sessions/revoke-others` | Sign out every other device → `{ revoked: n }`. Audited. |
| GET | `/me/passkeys` | `PasskeyDTO[]` |
| PATCH | `/me/passkeys/:id` | `{ nickname }` → `PasskeyDTO`. Audited. |
| DELETE | `/me/passkeys/:id` | → `{ deleted: true }`. Audited `PASSKEY_REMOVED`. |
| GET | `/me/notifications?page&pageSize&unread=true` | Paged `NotificationDTO` (newest first). |
| GET | `/me/notifications/unread-count` | `{ count }` |
| POST | `/me/notifications/read` | `{ ids?: uuid[] }` (all unread when omitted) → `{ updated }` |
| GET | `/me/notification-preferences` | `{ orderUpdates, promotions, push, sms, email }` (defaults `true,true,true,false,false` until saved) |
| PUT | `/me/notification-preferences` | `notificationPrefsSchema` → saved preferences |
| GET | `/me/push/public-key` | `{ enabled, publicKey }` – `enabled:false, publicKey:null` while VAPID keys are pending configuration |
| POST | `/me/push/subscribe` | `{ endpoint, keys: { p256dh, auth } }` → `201 { subscribed: true }` (an endpoint moves to the current user if it existed) |
| DELETE | `/me/push/subscribe` | `{ endpoint }` → `{ removed }` |
| GET | `/me/payments?page&pageSize` | Paged payment transactions of the user's own orders: `{ id, orderId, orderNumber, sourceName, type, status, amountPaise, createdAt }` |
| * | `/me/addresses/*` | Address book (`addressRouter`, documented by the customer module). |

## Uploads

| Method | Path | Access | Purpose |
|---|---|---|---|
| POST | `/uploads` | Auth | multipart: `file` (one file, ≤ 5 MB) + `folder` ∈ `products, shops, qr, documents, tickets, avatars` → `201 { data: { url, key } }` |

The file type is decided from **magic bytes**, never from the client's MIME type or name: JPEG, PNG and WebP everywhere;
PDF additionally for `documents` and `tickets`. SVG, GIF, HTML and anything else → `415 UNSUPPORTED_FILE`. Too large →
`413 FILE_TOO_LARGE`. Files are saved through `integrations/storage.ts` (`local` disk in development, served at `/uploads/...`);
a storage driver pending configuration answers `503 STORAGE_UNAVAILABLE`.

## Audit actions written
`AUTH_LOGIN` (with method), `AUTH_LOGOUT`, `AUTH_TOKEN_REUSE`, `USER_REGISTERED`, `PASSWORD_RESET_REQUESTED`, `PASSWORD_RESET`,
`PASSWORD_SET`, `PASSWORD_CHANGED`, `PASSKEY_ADDED`, `PASSKEY_RENAMED`, `PASSKEY_REMOVED`, `SESSION_REVOKED`,
`SESSIONS_REVOKED_OTHERS`, `PROFILE_UPDATED`.

## Seeding passwords
Seeds should hash demo passwords with `hashPassword()` from `apps/api/src/modules/auth/password.ts` (Argon2id, same parameters as the API).
