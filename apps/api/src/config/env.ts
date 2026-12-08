import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  WEB_ORIGIN: z.string().default('http://localhost:5180'),
  PUBLIC_API_URL: z.string().default('http://localhost:4000'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  REDIS_URL: z.string().optional().default(''),
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().default(30),
  WEBAUTHN_RP_ID: z.string().default('localhost'),
  WEBAUTHN_RP_NAME: z.string().default('SANTHE'),
  WEBAUTHN_ORIGIN: z.string().default('http://localhost:5180'),
  SMS_PROVIDER: z.string().optional().default(''),
  SMS_API_KEY: z.string().optional().default(''),
  SMS_SENDER_ID: z.string().optional().default('SANTHE'),
  STORAGE_DRIVER: z.enum(['local', 's3', 'cloudinary']).default('local'),
  S3_BUCKET: z.string().optional().default(''),
  CLOUDINARY_URL: z.string().optional().default(''),
  VAPID_PUBLIC_KEY: z.string().optional().default(''),
  VAPID_PRIVATE_KEY: z.string().optional().default(''),
  VAPID_SUBJECT: z.string().optional().default('mailto:ops@example.com'),
  GOOGLE_CLIENT_ID: z.string().optional().default(''),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  // Fail fast with a readable message instead of crashing later on an undefined secret.
  console.error('Invalid environment configuration:\n', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
export const isProd = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';
export const webOrigins = env.WEB_ORIGIN.split(',').map((o) => o.trim());

if (isProd && (env.JWT_ACCESS_SECRET.startsWith('change-me') || env.JWT_REFRESH_SECRET.startsWith('change-me'))) {
  console.error('Refusing to start in production with placeholder JWT secrets.');
  process.exit(1);
}

/** Integration status reported by /api/v1/health so nobody mistakes a dev fallback for a live integration. */
export const integrations = {
  sms: env.SMS_PROVIDER ? 'configured' : 'pending-configuration (OTP printed to server log)',
  storage: env.STORAGE_DRIVER === 'local' ? 'local-disk (development)' : `${env.STORAGE_DRIVER} (pending-configuration)`,
  webPush: env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY ? 'configured' : 'pending-configuration',
  googleOAuth: env.GOOGLE_CLIENT_ID ? 'configured' : 'pending-configuration',
  paymentGateway: 'pending-configuration (manual UPI QR active)',
  redis: env.REDIS_URL ? 'configured' : 'disabled (single node)',
};
