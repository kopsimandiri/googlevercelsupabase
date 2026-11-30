import crypto from 'crypto';

export const PAYMENT_GATEWAY_WEBHOOK_SECRET =
  (typeof process !== 'undefined' && process.env?.PAYMENT_GATEWAY_SECRET) || '';

/**
 * Generate HMAC SHA256 Webhook Signature
 */
export function generateWebhookSignature(
  payloadString: string,
  secret: string = PAYMENT_GATEWAY_WEBHOOK_SECRET
): string {
  if (!secret) {
    throw new Error('PAYMENT_GATEWAY_SECRET is not configured');
  }
  return crypto.createHmac('sha256', secret).update(payloadString).digest('hex');
}

/**
 * Verify HMAC SHA256 Webhook Signature with constant-time equality
 */
export function verifyWebhookSignature(
  payloadString: string,
  signature: string,
  secret: string = PAYMENT_GATEWAY_WEBHOOK_SECRET
): boolean {
  if (!signature || !secret) return false;
  try {
    const expected = crypto.createHmac('sha256', secret).update(payloadString).digest('hex');
    if (expected.length !== signature.length) return false;
    return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
  } catch {
    return false;
  }
}
