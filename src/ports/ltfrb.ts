import { createHmac } from 'node:crypto';

// Outbound port to the LTFRB franchise / provisional-authority check.
// The real check is asynchronous: the result comes back on our webhook.

export interface LtfrbCheckRequest {
  driverId: string;
  franchiseNumber: string;
  provisionalAuthorityNumber: string;
  plateNumber: string;
}

export interface LtfrbVerifier {
  requestCheck(req: LtfrbCheckRequest): Promise<{ referenceId: string }>;
}

export interface LtfrbWebhookPayload {
  referenceId: string;
  driverId: string;
  result: 'VALID' | 'INVALID';
  reason?: string;
}

/** Webhook signature scheme (part of the contract): hex HMAC-SHA256 of the raw body. */
export function signLtfrbPayload(body: string, secret: string): string {
  return createHmac('sha256', secret).update(body).digest('hex');
}
