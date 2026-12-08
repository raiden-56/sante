import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  otpRequestSchema,
  otpVerifySchema,
  registerSchema,
  resetPasswordSchema,
} from '@santhe/shared';
import { auth, requireAuth } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { authLimiter } from '../../middleware/rateLimit.js';
import { AppError, unauthorized } from '../../lib/errors.js';
import { ok } from '../../lib/http.js';
import { CSRF_COOKIE, CSRF_HEADER, REFRESH_COOKIE, csrfMatches } from './auth.policy.js';
import { buildAuthUser, clearAuthCookies, familyOf, revokeByRefreshToken, rotateRefresh, signIn } from './session.service.js';
import { requestOtp } from './otp.service.js';
import {
  changePassword,
  forgotPassword,
  googleLogin,
  loginWithPassword,
  registerWithPassword,
  resetPassword,
  verifyOtpLogin,
} from './auth.service.js';
import { authenticationOptions, registrationOptions, verifyAuthentication, verifyRegistration } from './passkey.service.js';
import { googleVerifier } from './google.js';

export const authRouter = Router();

/** Optional label for the active-devices list ("Asha's phone"); falls back to the user agent. */
const deviceName = z.string().trim().max(60).optional();

/** Double-submit CSRF: required on the cookie-authenticated endpoints (refresh, logout). */
function requireCsrf(req: Request, _res: Response, next: NextFunction) {
  if (!csrfMatches(req.cookies?.[CSRF_COOKIE], req.get(CSRF_HEADER))) {
    return next(new AppError(403, 'CSRF', 'Security check failed. Please reload the page and try again.'));
  }
  next();
}

const refreshCookie = (req: Request): string | undefined => {
  const v = req.cookies?.[REFRESH_COOKIE];
  return typeof v === 'string' && v.length > 0 ? v : undefined;
};

// ── Mobile OTP ──

authRouter.post('/otp/request', authLimiter, validate({ body: otpRequestSchema }), async (req, res) => {
  ok(res, await requestOtp(req.body.phone));
});

authRouter.post('/otp/verify', authLimiter, validate({ body: otpVerifySchema.extend({ deviceName }) }), async (req, res) => {
  const userId = await verifyOtpLogin(req.body.phone, req.body.code, req.body.fullName);
  ok(res, await signIn(req, res, userId, 'OTP', { deviceName: req.body.deviceName }));
});

// ── Email + password ──

authRouter.post('/register', authLimiter, validate({ body: registerSchema.extend({ deviceName }) }), async (req, res) => {
  const userId = await registerWithPassword(req.body, req);
  ok(res, await signIn(req, res, userId, 'REGISTER', { deviceName: req.body.deviceName }), 201);
});

authRouter.post('/login', authLimiter, validate({ body: loginSchema.extend({ deviceName }) }), async (req, res) => {
  const userId = await loginWithPassword(req.body.email, req.body.password);
  ok(res, await signIn(req, res, userId, 'PASSWORD', { deviceName: req.body.deviceName }));
});

authRouter.post('/forgot-password', authLimiter, validate({ body: forgotPasswordSchema }), async (req, res) => {
  await forgotPassword(req.body.email, req);
  ok(res, { message: 'If an account exists for this email, we have sent a link to reset the password.' });
});

authRouter.post('/reset-password', authLimiter, validate({ body: resetPasswordSchema }), async (req, res) => {
  await resetPassword(req.body.token, req.body.password, req);
  ok(res, { message: 'Your password has been reset. Please sign in with your new password.' });
});

authRouter.post('/change-password', requireAuth, validate({ body: changePasswordSchema }), async (req, res) => {
  const ctx = auth(req);
  await changePassword(ctx.userId, await familyOf(ctx.sessionId), req.body, req);
  ok(res, await buildAuthUser(ctx.userId));
});

// ── Tokens ──

authRouter.post('/refresh', async (req, res) => {
  const token = refreshCookie(req);
  if (!token) throw unauthorized('Please sign in');
  if (!csrfMatches(req.cookies?.[CSRF_COOKIE], req.get(CSRF_HEADER))) {
    throw new AppError(403, 'CSRF', 'Security check failed. Please reload the page and try again.');
  }
  ok(res, await rotateRefresh(req, res, token));
});

authRouter.post('/logout', requireCsrf, async (req, res) => {
  await revokeByRefreshToken(req, refreshCookie(req));
  clearAuthCookies(res);
  ok(res, { signedOut: true });
});

authRouter.get('/me', requireAuth, async (req, res) => {
  ok(res, await buildAuthUser(auth(req).userId));
});

// ── Passkeys (WebAuthn) ──

/** Shape check only; the cryptographic verification is done by @simplewebauthn/server. */
const credentialJson = z
  .object({
    id: z.string().min(1).max(1024),
    rawId: z.string().min(1).max(1024),
    type: z.literal('public-key'),
    response: z.object({ clientDataJSON: z.string().min(1).max(4096) }).passthrough(),
    clientExtensionResults: z.record(z.unknown()).default({}),
    authenticatorAttachment: z.string().optional(),
  })
  .passthrough();

authRouter.post('/passkeys/register/options', requireAuth, async (req, res) => {
  ok(res, await registrationOptions(auth(req).userId));
});

authRouter.post(
  '/passkeys/register/verify',
  requireAuth,
  validate({ body: z.object({ response: credentialJson, nickname: z.string().trim().max(40).optional() }) }),
  async (req, res) => {
    const ctx = auth(req);
    const passkey = await verifyRegistration(ctx.userId, req.body.response as RegistrationResponseJSON, req.body.nickname, req);
    ok(
      res,
      {
        id: passkey.id,
        nickname: passkey.nickname,
        deviceType: passkey.deviceType,
        backedUp: passkey.backedUp,
        lastUsedAt: null,
        createdAt: passkey.createdAt.toISOString(),
      },
      201,
    );
  },
);

authRouter.post('/passkeys/login/options', authLimiter, async (_req, res) => {
  ok(res, await authenticationOptions());
});

authRouter.post(
  '/passkeys/login/verify',
  authLimiter,
  validate({ body: z.object({ response: credentialJson, deviceName }) }),
  async (req, res) => {
    const userId = await verifyAuthentication(req.body.response as AuthenticationResponseJSON);
    ok(res, await signIn(req, res, userId, 'PASSKEY', { deviceName: req.body.deviceName }));
  },
);

// ── Google ──

authRouter.post('/google', authLimiter, validate({ body: z.object({ idToken: z.string().min(20).max(4096), deviceName }) }), async (req, res) => {
  if (!googleVerifier) {
    throw new AppError(501, 'PENDING_CONFIGURATION', 'Google sign-in is not configured yet. Please use mobile OTP or email.');
  }
  let identity;
  try {
    identity = await googleVerifier.verify(req.body.idToken);
  } catch {
    throw new AppError(401, 'GOOGLE_TOKEN_INVALID', 'Google sign-in failed. Please try again.');
  }
  const userId = await googleLogin(identity);
  ok(res, await signIn(req, res, userId, 'GOOGLE', { deviceName: req.body.deviceName }));
});
