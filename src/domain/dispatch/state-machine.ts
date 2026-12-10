import type { Cooperative, Driver, Mode, Trip, TripStatus, Vehicle } from '../models.ts';
import { err, ok, type Result } from '../result.ts';

export type ModeTransitionError =
  | 'SAME_MODE'
  | 'MODE_DISABLED_BY_TSC'
  | 'DRIVER_NOT_LIVE'
  | 'TRIP_IN_PROGRESS'
  | 'PUV_PASSENGERS_ABOARD'
  | 'DELIVERY_REQUIRES_EMPTY_VEHICLE'
  | 'DELIVERY_REQUIRES_OFF_ROUTE';

/**
 * Tri-modal transition guard. Rules, in order:
 *  1. Target mode differs from the current one.
 *  2. The cooperative has the target mode enabled.
 *  3. The vehicle has a driver who is Live (passed LTFRB KYC).
 *  4. No trip is active (assigned or started).
 *  5. Leaving PUV needs an empty vehicle: fixed-route passengers can't be dropped mid-route.
 *  6. Entering DELIVERY needs an empty vehicle AND the vehicle off its PUV route.
 */
export function canTransition(
  vehicle: Vehicle,
  target: Mode,
  coop: Cooperative,
  driver: Driver | null,
): Result<true, ModeTransitionError> {
  if (vehicle.mode === target) return err('SAME_MODE', `Vehicle is already in ${target}`);
  if (!coop.enabledModes.includes(target)) return err('MODE_DISABLED_BY_TSC', `${coop.name} has not enabled ${target}`);
  if (!driver || !driver.isLive) return err('DRIVER_NOT_LIVE', 'Driver must pass LTFRB KYC and be Live');
  if (vehicle.activeTripId) return err('TRIP_IN_PROGRESS', 'Finish or cancel the active trip first');
  if (vehicle.mode === 'MODE_PUV' && vehicle.occupancy > 0)
    return err('PUV_PASSENGERS_ABOARD', 'Drop off all PUV passengers before leaving fixed-route mode');
  if (target === 'MODE_DELIVERY') {
    if (vehicle.occupancy > 0) return err('DELIVERY_REQUIRES_EMPTY_VEHICLE', 'Vehicle must be empty to switch to delivery');
    if (vehicle.onPuvRoute) return err('DELIVERY_REQUIRES_OFF_ROUTE', 'Vehicle must be off its PUV route to switch to delivery');
  }
  return ok(true);
}

export function transitionMode(
  vehicle: Vehicle,
  target: Mode,
  coop: Cooperative,
  driver: Driver | null,
): Result<Vehicle, ModeTransitionError> {
  const check = canTransition(vehicle, target, coop, driver);
  if (!check.ok) return check;
  return ok({ ...vehicle, mode: target });
}

// ---- Trip lifecycle (identical for every mode and every frontend) ----

const TRIP_TRANSITIONS: Record<TripStatus, TripStatus[]> = {
  REQUESTED: ['ASSIGNED', 'CANCELLED'],
  ASSIGNED: ['STARTED', 'CANCELLED'],
  STARTED: ['COMPLETED'],
  COMPLETED: [],
  CANCELLED: [],
};

export type TripTransitionError = 'INVALID_TRIP_TRANSITION' | 'MODE_MISMATCH' | 'VEHICLE_BUSY' | 'NO_VEHICLE';

export function canTransitionTrip(from: TripStatus, to: TripStatus): boolean {
  return TRIP_TRANSITIONS[from].includes(to);
}

/** Assign a REQUESTED trip to a vehicle. The vehicle must be idle and in the trip's mode. */
export function assignTrip(trip: Trip, vehicle: Vehicle): Result<{ trip: Trip; vehicle: Vehicle }, TripTransitionError> {
  if (!canTransitionTrip(trip.status, 'ASSIGNED')) return err('INVALID_TRIP_TRANSITION', `Cannot assign a ${trip.status} trip`);
  if (vehicle.mode !== trip.mode) return err('MODE_MISMATCH', `Vehicle is in ${vehicle.mode}, trip needs ${trip.mode}`);
  if (vehicle.activeTripId) return err('VEHICLE_BUSY', 'Vehicle already has an active trip');
  return ok({
    trip: { ...trip, status: 'ASSIGNED', vehicleId: vehicle.id },
    vehicle: { ...vehicle, activeTripId: trip.id, atBaseSince: null }, // leaves the base queue
  });
}

/** STARTED / COMPLETED / CANCELLED. Completing or cancelling frees the vehicle. */
export function advanceTrip(
  trip: Trip,
  to: Exclude<TripStatus, 'REQUESTED' | 'ASSIGNED'>,
  vehicle: Vehicle | null,
  now: string,
): Result<{ trip: Trip; vehicle: Vehicle | null }, TripTransitionError> {
  if (!canTransitionTrip(trip.status, to)) return err('INVALID_TRIP_TRANSITION', `Cannot move trip from ${trip.status} to ${to}`);
  if (to !== 'CANCELLED' && !vehicle) return err('NO_VEHICLE', 'Trip has no vehicle');
  const next: Trip = { ...trip, status: to };
  if (to === 'STARTED') next.startedAt = now;
  if (to === 'COMPLETED') next.completedAt = now;
  const frees = to === 'COMPLETED' || to === 'CANCELLED';
  return ok({ trip: next, vehicle: vehicle && frees ? { ...vehicle, activeTripId: null } : vehicle });
}
