import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';

export interface SmsProvider {
  readonly name: string;
  readonly live: boolean;
  send(to: string, message: string): Promise<void>;
}

/** Development fallback: prints the message to the server log. Never used when NODE_ENV=production. */
class ConsoleSmsProvider implements SmsProvider {
  readonly name = 'console';
  readonly live = false;
  async send(to: string, message: string) {
    logger.warn({ to }, `[SMS pending configuration] ${message}`);
  }
}

/**
 * Placeholder for an Indian DLT-registered SMS gateway (MSG91, Kaleyra, Gupshup …).
 * Implement send() with the provider SDK and the approved DLT template ID.
 */
class PendingSmsProvider implements SmsProvider {
  readonly live = false;
  constructor(readonly name: string) {}
  async send(): Promise<void> {
    throw new Error(`SMS provider "${this.name}" is pending configuration – implement it in src/integrations/sms.ts`);
  }
}

export const sms: SmsProvider = env.SMS_PROVIDER ? new PendingSmsProvider(env.SMS_PROVIDER) : new ConsoleSmsProvider();

if (env.NODE_ENV === 'production' && !sms.live) {
  logger.error('SMS provider is not configured: OTP login will not work in production.');
}
