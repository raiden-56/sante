import { hash, verify, type Algorithm } from '@node-rs/argon2';

/**
 * Argon2id with OWASP-recommended parameters (19 MiB, 2 passes).
 * `Algorithm` is an ambient const enum, which isolatedModules cannot read, so the numeric value is used.
 */
const ARGON2ID = 2 as Algorithm;
const OPTIONS = { algorithm: ARGON2ID, memoryCost: 19_456, timeCost: 2, parallelism: 1 };

export function hashPassword(plain: string): Promise<string> {
  return hash(plain, OPTIONS);
}

export async function verifyPassword(passwordHash: string, plain: string): Promise<boolean> {
  try {
    return await verify(passwordHash, plain);
  } catch {
    return false;
  }
}

let dummyHash: Promise<string> | null = null;

/**
 * Burns roughly the same time as a real verification so "unknown email" and
 * "wrong password" cannot be told apart by response time.
 */
export async function burnPasswordCheck(plain: string): Promise<false> {
  dummyHash ??= hashPassword('santhe-dummy-password-for-timing');
  await verifyPassword(await dummyHash, plain);
  return false;
}
