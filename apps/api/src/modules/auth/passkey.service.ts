import type { Request } from 'express';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransportFuture,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { env } from '../../config/env.js';
import { prisma, tx } from '../../lib/prisma.js';
import { AppError, badRequest } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { logger } from '../../lib/logger.js';
import { challengeFromClientData } from './auth.policy.js';
import { assertCanSignIn } from './session.service.js';

/**
 * Passkeys (WebAuthn). Only the credential's public key, counter and metadata are stored –
 * fingerprints and face data never leave the user's device.
 */

const CHALLENGE_TTL_MS = 5 * 60_000;
const expectedOrigins = () => env.WEBAUTHN_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean);
const userHandle = (userId: string) => new TextEncoder().encode(userId);

type ChallengeType = 'REGISTER' | 'AUTHENTICATE';

async function storeChallenge(challenge: string, type: ChallengeType, userId: string | null) {
  // Housekeeping: expired challenges are useless; drop them opportunistically.
  await prisma.webAuthnChallenge.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  await prisma.webAuthnChallenge.create({
    data: { challenge, type, userId, expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS) },
  });
}

/** Finds and deletes (single use) the challenge the browser signed. */
async function takeChallenge(clientDataJSON: unknown, type: ChallengeType, userId: string | null): Promise<string> {
  const challenge = challengeFromClientData(clientDataJSON);
  const invalid = () => badRequest('This passkey request has expired. Please try again.', undefined, 'CHALLENGE_INVALID');
  if (!challenge) throw invalid();
  const row = await prisma.webAuthnChallenge.findUnique({ where: { challenge } });
  if (!row || row.type !== type || row.userId !== userId) throw invalid();
  const deleted = await prisma.webAuthnChallenge.deleteMany({ where: { id: row.id } });
  if (deleted.count !== 1 || row.expiresAt <= new Date()) throw invalid();
  return row.challenge;
}

export async function registrationOptions(userId: string): Promise<PublicKeyCredentialCreationOptionsJSON> {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { fullName: true, email: true, phone: true, passkeys: { select: { credentialId: true, transports: true } } },
  });
  const options = await generateRegistrationOptions({
    rpName: env.WEBAUTHN_RP_NAME,
    rpID: env.WEBAUTHN_RP_ID,
    userID: userHandle(userId),
    userName: user.email ?? user.phone ?? user.fullName,
    userDisplayName: user.fullName,
    attestationType: 'none',
    excludeCredentials: user.passkeys.map((p) => ({
      id: p.credentialId,
      transports: p.transports as AuthenticatorTransportFuture[],
    })),
    // Discoverable credential so sign-in works without typing a username.
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });
  await storeChallenge(options.challenge, 'REGISTER', userId);
  return options;
}

export async function verifyRegistration(userId: string, response: RegistrationResponseJSON, nickname: string | undefined, req: Request) {
  const expectedChallenge = await takeChallenge(response.response?.clientDataJSON, 'REGISTER', userId);
  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response,
      expectedChallenge,
      expectedOrigin: expectedOrigins(),
      expectedRPID: env.WEBAUTHN_RP_ID,
      requireUserVerification: true,
    });
  } catch (err) {
    logger.info({ err }, 'passkey registration rejected');
    throw badRequest('We could not verify this passkey. Please try again.', undefined, 'PASSKEY_INVALID');
  }
  if (!verification.verified) throw badRequest('We could not verify this passkey.', undefined, 'PASSKEY_INVALID');
  const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;

  const existing = await prisma.passkey.findUnique({ where: { credentialId: credential.id }, select: { id: true } });
  if (existing) throw new AppError(409, 'PASSKEY_EXISTS', 'This passkey is already registered.');

  return tx(async (db) => {
    const passkey = await db.passkey.create({
      data: {
        userId,
        credentialId: credential.id,
        publicKey: Buffer.from(credential.publicKey),
        counter: BigInt(credential.counter),
        transports: response.response.transports ?? credential.transports ?? [],
        deviceType: credentialDeviceType,
        backedUp: credentialBackedUp,
        nickname: nickname?.trim() || null,
      },
    });
    await audit(
      { actorId: userId, action: 'PASSKEY_ADDED', entityType: 'Passkey', entityId: passkey.id, after: { nickname: passkey.nickname }, req },
      db,
    );
    return passkey;
  });
}

export async function authenticationOptions(): Promise<PublicKeyCredentialRequestOptionsJSON> {
  const options = await generateAuthenticationOptions({
    rpID: env.WEBAUTHN_RP_ID,
    allowCredentials: [],
    userVerification: 'required',
  });
  await storeChallenge(options.challenge, 'AUTHENTICATE', null);
  return options;
}

/** Verifies an assertion and returns the signed-in user's id. */
export async function verifyAuthentication(response: AuthenticationResponseJSON): Promise<string> {
  const expectedChallenge = await takeChallenge(response.response?.clientDataJSON, 'AUTHENTICATE', null);
  const passkey = await prisma.passkey.findUnique({
    where: { credentialId: response.id },
    include: { user: { select: { id: true, status: true, deletedAt: true } } },
  });
  const unknown = () => new AppError(401, 'PASSKEY_UNKNOWN', 'This passkey is not registered with SANTHE. Sign in another way and add it from Security.');
  if (!passkey) throw unknown();
  // If the authenticator returned a user handle it must belong to the passkey's owner.
  if (response.response.userHandle) {
    const handle = Buffer.from(response.response.userHandle, 'base64url').toString('utf8');
    if (handle !== passkey.userId) throw unknown();
  }

  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge,
      expectedOrigin: expectedOrigins(),
      expectedRPID: env.WEBAUTHN_RP_ID,
      requireUserVerification: true,
      credential: {
        id: passkey.credentialId,
        publicKey: new Uint8Array(passkey.publicKey),
        counter: Number(passkey.counter),
        transports: passkey.transports as AuthenticatorTransportFuture[],
      },
    });
  } catch (err) {
    logger.info({ err }, 'passkey assertion rejected');
    throw new AppError(401, 'PASSKEY_INVALID', 'We could not verify your passkey. Please try again.');
  }
  if (!verification.verified) throw new AppError(401, 'PASSKEY_INVALID', 'We could not verify your passkey.');
  assertCanSignIn(passkey.user);

  await prisma.passkey.update({
    where: { id: passkey.id },
    data: {
      counter: BigInt(verification.authenticationInfo.newCounter),
      backedUp: verification.authenticationInfo.credentialBackedUp,
      lastUsedAt: new Date(),
    },
  });
  return passkey.userId;
}
