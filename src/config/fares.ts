import type { DeliveryRates, PuvFareTable, RideHailingRates } from '../domain/fare/fare.ts';

// PLACEHOLDER rates for the MVP. Replace with the cooperative's approved
// LTFRB fare matrix and TSC pricing before any real trip is charged.
export const DEFAULT_PUV_TABLE: PuvFareTable = { baseFare: 1300, baseKm: 4, perKm: 180 };
export const DEFAULT_RIDE_HAILING: RideHailingRates = { flagDown: 4500, perKm: 1500, perMin: 200, minimumFare: 8000, maxSurge: 2 };
export const DEFAULT_DELIVERY: DeliveryRates = { base: 4900, perKm: 1000, includedKg: 5, perExtraKg: 500, maxWeightKg: 200 };
