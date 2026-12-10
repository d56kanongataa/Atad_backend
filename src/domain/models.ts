// Core domain models. Pure types: no framework, database or vendor imports.

/** Money is always integer centavos (PHP x 100) to avoid float rounding. */
export type Centavos = number;

export const MODES = ['MODE_PUV', 'MODE_RIDE_HAILING', 'MODE_DELIVERY'] as const;
export type Mode = (typeof MODES)[number];

export interface GeoPoint { lat: number; lng: number }

export interface Cooperative {
  id: string;
  name: string;
  /** TSC-level toggle: which modes its fleet may operate in. */
  enabledModes: Mode[];
}

export type KycStatus = 'PENDING' | 'VERIFIED' | 'REJECTED';

export interface Driver {
  id: string;
  cooperativeId: string;
  // PII: never returned to commercial platforms (see http/serializers.ts).
  fullName: string;
  mobile: string;
  licenseNumber: string;
  kyc: {
    status: KycStatus;
    franchiseNumber: string;
    provisionalAuthorityNumber: string;
    provisionalAuthorityExpiry: string; // ISO date
    checkedAt?: string;
    rejectionReason?: string;
  };
  isLive: boolean;
}

export interface Vehicle {
  id: string;
  cooperativeId: string;
  plateNumber: string;
  driverId: string | null;
  mode: Mode;
  /** Passengers or cargo currently aboard. Delivery mode requires 0. */
  occupancy: number;
  capacity: number;
  /** True while the vehicle is physically on its assigned PUV route. */
  onPuvRoute: boolean;
  puvRouteId: string | null;
  activeTripId: string | null;
  location: GeoPoint | null;
  /** When the driver checked in at the cooperative's base (terminal queue). Null when away. */
  atBaseSince: string | null;
  /** Rear-view-mirror dashcam (common on PH shuttles/vans). Records to SD card; no live feed assumed. */
  dashcam: Dashcam | null;
}

export interface Dashcam {
  front: boolean;
  rear: boolean;
  /** Seconds the camera clock runs ahead (+) or behind (-) real time, measured by the TSC. */
  clockOffsetSec: number;
  /** Days before the SD card loops over old footage. */
  loopDays: number;
}

export type IncidentKind = 'PASSENGER_DISPUTE' | 'ACCIDENT' | 'DAMAGE' | 'OTHER';

/**
 * A dispatcher's request to keep a dashcam clip. Footage stays on the vehicle's
 * SD card; we only record which window to pull before the card loops over it.
 * Footage is personal data (faces, plates): TSC-only, never in SUTRI+ or platform APIs.
 */
export interface Incident {
  id: string;
  tripId: string | null;
  vehicleId: string;
  kind: IncidentKind;
  note: string;
  reportedBy: string;
  reportedAt: string;
  /** Real-time window, and the same window as the dashcam's own clock shows it. */
  clip: { from: string; to: string; cameraFrom: string; cameraTo: string; cameras: ('front' | 'rear')[]; pullBefore: string } | null;
}

export const TRIP_STATUSES = ['REQUESTED', 'ASSIGNED', 'STARTED', 'COMPLETED', 'CANCELLED'] as const;
export type TripStatus = (typeof TRIP_STATUSES)[number];

export interface Trip {
  id: string;
  mode: Mode;
  status: TripStatus;
  vehicleId: string | null;
  /** Which client created it; the engine is frontend-agnostic. */
  sourcePlatform: string;
  pickup: GeoPoint;
  dropoff: GeoPoint;
  distanceKm: number;
  durationMin: number;
  fare: Centavos;
  /** Delivery only. */
  cargo?: { weightKg: number; description: string };
  requestedAt: string;
  startedAt?: string;
  completedAt?: string;
}

// ---- Menu graph ----

export type MenuStatus = 'draft' | 'approved' | 'rejected';

export interface Allergen { code: string; label: string } // e.g. { code: 'PEANUT', label: 'Peanuts' }

export interface Modifier {
  id: string;
  name: string;
  aliases: string[];
  priceDelta: Centavos;
}

export interface MenuItem {
  id: string;
  restaurantId: string;
  name: string;
  /** Extra names customers use, e.g. "c1" or "chicken joy". */
  aliases: string[];
  price: Centavos;
  calories: number | null;
  allergens: Allergen[];
  modifiers: Modifier[];
  available: boolean;
}

export interface Restaurant {
  id: string;
  name: string;
  aliases: string[];
  /** Orderable only when an approved menu exists. */
  menuStatus: 'none' | 'preparing' | 'approved';
  /** Optional: official partner channel for fulfillment, if any. */
  fulfillmentChannel: 'internal' | 'grab' | 'lalamove' | 'atad';
}

export interface ExtractedField<T> { value: T; confidence: number } // confidence 0..1

export interface DraftMenuItem {
  name: ExtractedField<string>;
  price: ExtractedField<Centavos | null>;
  description?: ExtractedField<string>;
  calories?: ExtractedField<number | null>;
  allergens?: ExtractedField<string[]>;
  modifiers?: { name: ExtractedField<string>; priceDelta: ExtractedField<Centavos | null> }[];
  section?: string;
}

export interface MenuDraft {
  id: string;
  restaurantId: string;
  status: MenuStatus;
  source: { kind: 'image' | 'url'; ref: string };
  items: DraftMenuItem[];
  /** Lowest field confidence across the draft. */
  overallConfidence: number;
  /** True = reviewer must check line by line; approval by a reviewer is always required regardless. */
  requiresHumanReview: boolean;
  reviewReasons: string[];
  createdAt: string;
  reviewedBy?: string;
  reviewedAt?: string;
}

export interface MenuPreparationTask {
  id: string;
  restaurantId: string | null;
  restaurantName: string | null;
  reason: string;
  /** Item names only: the customer's address and other text are not kept. */
  requestedItems: string[];
  createdAt: string;
}

// ---- Orders ----

export interface OrderLine {
  menuItemId: string;
  name: string;
  quantity: number;
  unitPrice: Centavos;
  modifiers: { id: string; name: string; priceDelta: Centavos }[];
  lineTotal: Centavos;
  calories: number | null;
  allergens: Allergen[];
}

/** Created only from fully matched, approved-menu lines. Never auto-submitted. */
export interface OrderDraft {
  id: string;
  restaurantId: string;
  status: 'awaiting_confirmation' | 'submitted';
  lines: OrderLine[];
  subtotal: Centavos;
  address: string;
  /** Customer's allergy note, verbatim, for the merchant to confirm. */
  allergyNote: string | null;
  createdBy: string;
  fulfillment?: { channel: string; externalRef: string };
  createdAt: string;
}
