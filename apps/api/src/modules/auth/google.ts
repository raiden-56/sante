import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';

/** Claims SANTHE needs from a verified Google ID token. */
export interface GoogleIdentity {
  sub: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
}

/** Swap in another implementation (e.g. google-auth-library) without touching the route. */
export interface GoogleVerifier {
  verify(idToken: string): Promise<GoogleIdentity>;
}

const CERTS_URL = 'https://www.googleapis.com/oauth2/v1/certs';

/**
 * Verifies Google ID tokens against Google's published signing certificates (RS256),
 * checking audience (our client ID), issuer and expiry. Certificates are cached per their max-age.
 */
class GoogleCertVerifier implements GoogleVerifier {
  private certs: Record<string, string> = {};
  private certsExpireAt = 0;

  constructor(private readonly clientId: string) {}

  private async loadCerts(): Promise<Record<string, string>> {
    if (Date.now() < this.certsExpireAt) return this.certs;
    const res = await fetch(CERTS_URL);
    if (!res.ok) throw new Error(`Google certs fetch failed: ${res.status}`);
    const maxAge = /max-age=(\d+)/.exec(res.headers.get('cache-control') ?? '')?.[1];
    this.certs = (await res.json()) as Record<string, string>;
    this.certsExpireAt = Date.now() + (maxAge ? Number(maxAge) * 1000 : 3_600_000);
    return this.certs;
  }

  async verify(idToken: string): Promise<GoogleIdentity> {
    const decoded = jwt.decode(idToken, { complete: true });
    const kid = decoded && typeof decoded === 'object' ? decoded.header.kid : undefined;
    if (!kid) throw new Error('Google token has no key id');
    const cert = (await this.loadCerts())[kid];
    if (!cert) throw new Error('Unknown Google signing key');
    const claims = jwt.verify(idToken, cert, {
      algorithms: ['RS256'],
      audience: this.clientId,
      issuer: ['accounts.google.com', 'https://accounts.google.com'],
    }) as jwt.JwtPayload & { email?: string; email_verified?: boolean | string; name?: string };
    if (!claims.sub) throw new Error('Google token has no subject');
    return {
      sub: claims.sub,
      email: claims.email?.toLowerCase() ?? null,
      emailVerified: claims.email_verified === true || claims.email_verified === 'true',
      name: claims.name ?? null,
    };
  }
}

/** null = Google sign-in is pending configuration (no GOOGLE_CLIENT_ID). */
export const googleVerifier: GoogleVerifier | null = env.GOOGLE_CLIENT_ID ? new GoogleCertVerifier(env.GOOGLE_CLIENT_ID) : null;
