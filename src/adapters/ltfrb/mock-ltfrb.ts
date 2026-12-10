import { randomUUID } from 'node:crypto';
import { signLtfrbPayload, type LtfrbCheckRequest, type LtfrbVerifier, type LtfrbWebhookPayload } from '../../ports/ltfrb.ts';

/**
 * Stands in for LTFRB. Decides deterministically (franchise numbers starting
 * with "INVALID" fail) and calls back via `deliver`, which the app wires to
 * the same handler the public webhook route uses, signature included.
 */
export class MockLtfrbVerifier implements LtfrbVerifier {
  constructor(
    private readonly secret: string,
    private readonly deliver: (rawBody: string, signature: string) => Promise<void>,
  ) {}

  async requestCheck(req: LtfrbCheckRequest): Promise<{ referenceId: string }> {
    const referenceId = randomUUID();
    const payload: LtfrbWebhookPayload = req.franchiseNumber.startsWith('INVALID')
      ? { referenceId, driverId: req.driverId, result: 'INVALID', reason: 'Franchise not found (mock)' }
      : { referenceId, driverId: req.driverId, result: 'VALID' };
    const body = JSON.stringify(payload);
    setImmediate(() => void this.deliver(body, signLtfrbPayload(body, this.secret)).catch(() => undefined));
    return { referenceId };
  }
}
