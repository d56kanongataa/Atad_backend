import { randomUUID } from 'node:crypto';
import type {
  FulfillmentAdapter, FulfillmentChannel, FulfillmentQuote, FulfillmentRequest, FulfillmentStatus,
} from '../../ports/fulfillment.ts';

/**
 * Shared in-memory behaviour for the MVP adapters. No network calls are made.
 * Real adapters replace `submit`/`getStatus`/`cancel` with the official partner
 * API (Grab Food partner API, Lalamove API, ATAD dispatch backend) and map its
 * statuses onto FulfillmentStatus.
 */
abstract class MockFulfillmentAdapter implements FulfillmentAdapter {
  abstract readonly channel: FulfillmentChannel;
  protected abstract readonly feeCentavos: number;
  protected abstract readonly etaMinutes: number;
  private readonly orders = new Map<string, FulfillmentStatus>();

  async quote(_req: FulfillmentRequest): Promise<FulfillmentQuote | null> {
    return { channel: this.channel, fee: this.feeCentavos, etaMinutes: this.etaMinutes };
  }

  async submit(_req: FulfillmentRequest) {
    const externalRef = `${this.channel}-${randomUUID()}`;
    this.orders.set(externalRef, 'ACCEPTED');
    return { externalRef, status: 'ACCEPTED' as const };
  }

  async getStatus(externalRef: string): Promise<FulfillmentStatus> {
    const s = this.orders.get(externalRef);
    if (!s) throw new Error('Unknown fulfillment reference');
    return s;
  }

  async cancel(externalRef: string, _reason: string): Promise<void> {
    if (!this.orders.has(externalRef)) throw new Error('Unknown fulfillment reference');
    this.orders.set(externalRef, 'CANCELLED');
  }
}

/** The TSC's own fleet, dispatched through the tri-modal engine (MODE_DELIVERY trips). */
export class InternalFleetAdapter extends MockFulfillmentAdapter {
  readonly channel = 'internal' as const;
  protected readonly feeCentavos = 4900;
  protected readonly etaMinutes = 35;
}

/** Sends orders TO Grab and reads their status. Grab is never a menu source. */
export class GrabAdapter extends MockFulfillmentAdapter {
  readonly channel = 'grab' as const;
  protected readonly feeCentavos = 7900;
  protected readonly etaMinutes = 40;
}

export class LalamoveAdapter extends MockFulfillmentAdapter {
  readonly channel = 'lalamove' as const;
  protected readonly feeCentavos = 8900;
  protected readonly etaMinutes = 45;
}

/** ATAD Patrol's dispatch, behind the same port as every other channel. */
export class AtadAdapter extends MockFulfillmentAdapter {
  readonly channel = 'atad' as const;
  protected readonly feeCentavos = 7000;
  protected readonly etaMinutes = 30;
}
