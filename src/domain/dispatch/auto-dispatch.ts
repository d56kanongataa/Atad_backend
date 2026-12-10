import type { Cooperative, Driver, GeoPoint, Trip, Vehicle } from '../models.ts';
import { canTransition, type ModeTransitionError } from './state-machine.ts';

export const DISPATCH_POLICIES = ['NEAREST', 'BASE_FIRST'] as const;
export type DispatchPolicy = (typeof DISPATCH_POLICIES)[number];

export type Ineligible = 'TRIP_IN_PROGRESS' | 'DRIVER_NOT_LIVE' | ModeTransitionError;

export interface Ranked {
  vehicle: Vehicle;
  /** Straight-line km to pickup; null if the vehicle has no location. */
  distanceKm: number | null;
  /** 1-based place in the base queue; null if not at base. */
  queuePos: number | null;
  /** The vehicle must switch to the trip's mode first. */
  switchesMode: boolean;
}

/** Great-circle distance. Road distance needs a routing service; straight-line is the MVP proxy. */
export function distanceKm(a: GeoPoint, b: GeoPoint): number {
  const R = 6371;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Same rules the manual picker applies: Live driver, idle, and allowed into the trip's mode. */
export function eligibility(v: Vehicle, trip: Trip, coop: Cooperative, driver: Driver | null): { ok: true; switchesMode: boolean } | { ok: false; reason: Ineligible } {
  if (!driver?.isLive) return { ok: false, reason: 'DRIVER_NOT_LIVE' };
  if (v.activeTripId) return { ok: false, reason: 'TRIP_IN_PROGRESS' };
  if (v.mode === trip.mode) return { ok: true, switchesMode: false };
  const r = canTransition(v, trip.mode, coop, driver);
  return r.ok ? { ok: true, switchesMode: true } : { ok: false, reason: r.error };
}

/**
 * Orders the eligible vehicles for a trip.
 * NEAREST: closest to pickup first; vehicles already in the trip's mode win ties; no location goes last.
 * BASE_FIRST: drivers checked in at base, longest-waiting first; then everyone else by NEAREST.
 */
export function rankVehicles(
  trip: Trip,
  fleet: { vehicle: Vehicle; driver: Driver | null }[],
  coop: Cooperative,
  policy: DispatchPolicy,
): Ranked[] {
  const queue = fleet
    .filter((f) => f.vehicle.atBaseSince)
    .sort((a, b) => a.vehicle.atBaseSince!.localeCompare(b.vehicle.atBaseSince!))
    .map((f) => f.vehicle.id);

  const ranked: Ranked[] = [];
  for (const { vehicle, driver } of fleet) {
    const e = eligibility(vehicle, trip, coop, driver);
    if (!e.ok) continue;
    const q = queue.indexOf(vehicle.id);
    ranked.push({
      vehicle,
      distanceKm: vehicle.location ? distanceKm(vehicle.location, trip.pickup) : null,
      queuePos: q >= 0 ? q + 1 : null,
      switchesMode: e.switchesMode,
    });
  }

  const byDistance = (a: Ranked, b: Ranked) =>
    (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity) || Number(a.switchesMode) - Number(b.switchesMode);

  return ranked.sort((a, b) => {
    if (policy === 'BASE_FIRST') {
      if (a.queuePos !== null && b.queuePos !== null) return a.queuePos - b.queuePos;
      if (a.queuePos !== null) return -1;
      if (b.queuePos !== null) return 1;
    }
    return byDistance(a, b);
  });
}
