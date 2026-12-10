import type { Centavos } from '../models.ts';

// All rates are inputs, never constants in code: the TSC / LTFRB fare matrix
// supplies them. Values in config/fares.ts are PLACEHOLDERS, not official rates.

export interface PuvFareTable {
  baseFare: Centavos; // covers the first baseKm
  baseKm: number;
  perKm: Centavos; // each succeeding km (partial km rounds up)
}

/** Statutory 20% discount for students, seniors and PWDs on PUV fares. */
export type Concession = 'NONE' | 'STUDENT' | 'SENIOR' | 'PWD';
export const CONCESSION_DISCOUNT = 0.2;

export function puvFare(table: PuvFareTable, distanceKm: number, concession: Concession = 'NONE'): Centavos {
  assertNonNegative(distanceKm, 'distanceKm');
  const extraKm = Math.max(0, Math.ceil(distanceKm - table.baseKm));
  const gross = table.baseFare + extraKm * table.perKm;
  // Table fares are charged as published; only the discounted fare is rounded (to the nearest 25 centavos).
  return concession === 'NONE' ? gross : roundToQuarterPeso(gross * (1 - CONCESSION_DISCOUNT));
}

export interface RideHailingRates {
  flagDown: Centavos;
  perKm: Centavos;
  perMin: Centavos;
  minimumFare: Centavos;
  /** Cap on the demand multiplier, set by the TSC within regulatory limits. */
  maxSurge: number;
}

/** Dynamic fare: (flag-down + distance + time) x surge, clamped to [1, maxSurge], never below the minimum. */
export function rideHailingFare(rates: RideHailingRates, distanceKm: number, durationMin: number, surge = 1): Centavos {
  assertNonNegative(distanceKm, 'distanceKm');
  assertNonNegative(durationMin, 'durationMin');
  if (!Number.isFinite(surge)) throw new RangeError('surge must be finite');
  const multiplier = Math.min(Math.max(surge, 1), rates.maxSurge);
  const raw = (rates.flagDown + distanceKm * rates.perKm + durationMin * rates.perMin) * multiplier;
  return Math.max(rates.minimumFare, Math.round(raw));
}

export interface DeliveryRates {
  base: Centavos;
  perKm: Centavos;
  includedKg: number;
  perExtraKg: Centavos; // per started kg over includedKg
  maxWeightKg: number;
}

export function deliveryFare(rates: DeliveryRates, distanceKm: number, weightKg: number): Centavos {
  assertNonNegative(distanceKm, 'distanceKm');
  assertNonNegative(weightKg, 'weightKg');
  if (weightKg > rates.maxWeightKg) throw new RangeError(`Cargo over ${rates.maxWeightKg} kg is not accepted`);
  const extraKg = Math.max(0, Math.ceil(weightKg - rates.includedKg));
  return Math.round(rates.base + distanceKm * rates.perKm + extraKg * rates.perExtraKg);
}

function roundToQuarterPeso(c: number): Centavos {
  return Math.round(c / 25) * 25;
}

function assertNonNegative(n: number, name: string): void {
  if (!Number.isFinite(n) || n < 0) throw new RangeError(`${name} must be a non-negative number`);
}
