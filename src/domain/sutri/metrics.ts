import { MODES, type Mode, type Trip, type Vehicle } from '../models.ts';

// SUTRI+ aggregates. Output carries no ids, plates or names, and any count
// below MIN_CELL_SIZE is suppressed so small fleets can't be re-identified.

export const MIN_CELL_SIZE = 5;

/** PLACEHOLDER kg CO2e avoided per trip-km vs a private-car baseline. Needs Kafa's approved methodology. */
export const DEFAULT_CO2E_FACTORS: Record<Mode, number> = { MODE_PUV: 0.12, MODE_RIDE_HAILING: 0.04, MODE_DELIVERY: 0.03 };

export interface SutriSnapshot {
  window: { from: string; to: string };
  co2eAvoidedKg: number;
  activeVehiclesByMode: Record<Mode, number | 'suppressed'>;
  averageUtilizationHours: number | 'suppressed';
  completedTrips: number | 'suppressed';
  methodology: { co2eFactorsKgPerKm: Record<Mode, number>; minCellSize: number };
}

export function computeSutri(
  vehicles: Vehicle[],
  liveDriverIds: Set<string>,
  trips: Trip[],
  from: Date,
  to: Date,
  factors: Record<Mode, number> = DEFAULT_CO2E_FACTORS,
): SutriSnapshot {
  const done = trips.filter((t) => {
    if (t.status !== 'COMPLETED' || !t.completedAt) return false;
    const at = new Date(t.completedAt);
    return at >= from && at < to;
  });

  const co2 = done.reduce((s, t) => s + t.distanceKm * factors[t.mode], 0);

  const byMode = Object.fromEntries(MODES.map((m) => [m, 0])) as Record<Mode, number>;
  for (const v of vehicles) if (v.driverId && liveDriverIds.has(v.driverId)) byMode[v.mode]++;

  const hoursByVehicle = new Map<string, number>();
  for (const t of done) {
    if (!t.vehicleId || !t.startedAt || !t.completedAt) continue;
    const h = (new Date(t.completedAt).getTime() - new Date(t.startedAt).getTime()) / 3_600_000;
    if (h > 0) hoursByVehicle.set(t.vehicleId, (hoursByVehicle.get(t.vehicleId) ?? 0) + h);
  }
  const totalHours = [...hoursByVehicle.values()].reduce((a, b) => a + b, 0);

  return {
    window: { from: from.toISOString(), to: to.toISOString() },
    co2eAvoidedKg: Math.round(co2 * 100) / 100,
    activeVehiclesByMode: Object.fromEntries(MODES.map((m) => [m, suppress(byMode[m])])) as Record<Mode, number | 'suppressed'>,
    averageUtilizationHours:
      hoursByVehicle.size < MIN_CELL_SIZE ? 'suppressed' : Math.round((totalHours / hoursByVehicle.size) * 100) / 100,
    completedTrips: suppress(done.length),
    methodology: { co2eFactorsKgPerKm: factors, minCellSize: MIN_CELL_SIZE },
  };
}

function suppress(n: number): number | 'suppressed' {
  return n > 0 && n < MIN_CELL_SIZE ? 'suppressed' : n;
}
