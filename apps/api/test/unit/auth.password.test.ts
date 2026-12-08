import { describe, expect, it } from 'vitest';
import { burnPasswordCheck, hashPassword, verifyPassword } from '../../src/modules/auth/password.js';

describe('password hashing', () => {
  it('uses Argon2id and verifies only the right password', async () => {
    const h = await hashPassword('Santhe@123');
    expect(h.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(h, 'Santhe@123')).toBe(true);
    expect(await verifyPassword(h, 'santhe@123')).toBe(false);
  });

  it('treats a malformed hash as a failed check instead of throwing', async () => {
    expect(await verifyPassword('not-a-hash', 'x')).toBe(false);
  });

  it('dummy check for unknown accounts always fails', async () => {
    expect(await burnPasswordCheck('anything')).toBe(false);
  });
});
