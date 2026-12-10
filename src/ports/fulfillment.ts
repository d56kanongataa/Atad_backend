import type { Centavos, GeoPoint } from '../domain/models.ts';

// Outbound port: who physically fulfils a confirmed order. The core never
// knows whether it's the TSC's own fleet, Grab, Lalamove or ATAD.

export type FulfillmentChannel = 'internal' | 'grab' | 'lalamove' | 'atad';

export interface FulfillmentRequest {
  orderId: string;
  restaurantId: string;
  pickup: { name: string; location: GeoPoint | null };
  dropoff: { address: string; location: GeoPoint | null };
  lines: { menuItemId: string; name: string; quantity: number; modifiers: string[] }[];
  subtotal: Centavos;
  /** Must reach the merchant; the system never confirms allergen safety itself. */
  allergyNote: string | null;
  /** Contact is passed only to the channel fulfilling this order, never to analytics. */
  customerContact: { name: string; phone: string } | null;
}

export type FulfillmentStatus = 'ACCEPTED' | 'DRIVER_ASSIGNED' | 'PICKED_UP' | 'DELIVERED' | 'CANCELLED' | 'FAILED';

export interface FulfillmentQuote { channel: FulfillmentChannel; fee: Centavos; etaMinutes: number }

export interface FulfillmentAdapter {
  readonly channel: FulfillmentChannel;
  /** Fee/ETA estimate; null if the channel can't serve this order. */
  quote(req: FulfillmentRequest): Promise<FulfillmentQuote | null>;
  /** Hand the order over. Returns the channel's own reference. */
  submit(req: FulfillmentRequest): Promise<{ externalRef: string; status: FulfillmentStatus }>;
  getStatus(externalRef: string): Promise<FulfillmentStatus>;
  cancel(externalRef: string, reason: string): Promise<void>;
}
