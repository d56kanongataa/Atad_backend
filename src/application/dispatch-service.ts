import { randomUUID } from 'node:crypto';
import { DEFAULT_DELIVERY, DEFAULT_PUV_TABLE, DEFAULT_RIDE_HAILING } from '../config/fares.ts';
import { rankVehicles, type DispatchPolicy, type Ranked } from '../domain/dispatch/auto-dispatch.ts';
import { clipWindow } from '../domain/dispatch/incident.ts';
import { advanceTrip, assignTrip, transitionMode } from '../domain/dispatch/state-machine.ts';
import { deliveryFare, puvFare, rideHailingFare, type Concession } from '../domain/fare/fare.ts';
import type { GeoPoint, Incident, IncidentKind, Mode, Trip, Vehicle } from '../domain/models.ts';
import type { Repositories } from '../ports/repositories.ts';
import { AppError, notFound } from './errors.ts';

export interface NewTrip {
  mode: Mode;
  pickup: GeoPoint;
  dropoff: GeoPoint;
  distanceKm: number;
  durationMin: number;
  concession?: Concession;
  surge?: number;
  cargo?: { weightKg: number; description: string };
}

export class DispatchService {
  constructor(private readonly repos: Repositories, private readonly now = () => new Date()) {}

  async vehicleForCoop(vehicleId: string, coopId: string | null): Promise<Vehicle> {
    const v = await this.repos.vehicles.get(vehicleId);
    // Same 404 for "missing" and "another coop's": don't leak existence.
    if (!v || (coopId && v.cooperativeId !== coopId)) throw notFound('Vehicle');
    return v;
  }

  async changeMode(vehicleId: string, target: Mode, coopId: string | null): Promise<Vehicle> {
    const v = await this.vehicleForCoop(vehicleId, coopId);
    const coop = await this.repos.cooperatives.get(v.cooperativeId);
    if (!coop) throw notFound('Cooperative');
    const driver = v.driverId ? await this.repos.drivers.get(v.driverId) : null;
    const r = transitionMode(v, target, coop, driver);
    if (!r.ok) throw new AppError(r.error, r.message, 409);
    return this.repos.vehicles.save(r.value);
  }

  /** Driver-app telemetry: occupancy and whether the vehicle is on its PUV route. */
  async updateStatus(vehicleId: string, coopId: string | null, patch: { occupancy?: number; onPuvRoute?: boolean; location?: GeoPoint; atBase?: boolean }) {
    const v = await this.vehicleForCoop(vehicleId, coopId);
    const { atBase, ...rest } = patch;
    if (atBase !== undefined) {
      // Checking in keeps an existing queue place; leaving drops it.
      const atBaseSince = atBase ? (v.atBaseSince ?? this.now().toISOString()) : null;
      return this.saveStatus(v, { ...rest, atBaseSince });
    }
    return this.saveStatus(v, rest);
  }

  private async saveStatus(v: Vehicle, patch: Partial<Vehicle>) {
    if (patch.occupancy !== undefined && (patch.occupancy < 0 || patch.occupancy > v.capacity))
      throw new AppError('INVALID_OCCUPANCY', `Occupancy must be 0..${v.capacity}`);
    // Drop undefined keys so an omitted field never wipes the stored value.
    const defined = Object.fromEntries(Object.entries(patch).filter(([, val]) => val !== undefined));
    return this.repos.vehicles.save({ ...v, ...defined });
  }

  async createTrip(input: NewTrip, sourcePlatform: string): Promise<Trip> {
    if (input.mode === 'MODE_DELIVERY' && !input.cargo) throw new AppError('CARGO_REQUIRED', 'Delivery trips need cargo details');
    let fare: number;
    try {
      fare =
        input.mode === 'MODE_PUV' ? puvFare(DEFAULT_PUV_TABLE, input.distanceKm, input.concession)
        : input.mode === 'MODE_RIDE_HAILING' ? rideHailingFare(DEFAULT_RIDE_HAILING, input.distanceKm, input.durationMin, input.surge)
        : deliveryFare(DEFAULT_DELIVERY, input.distanceKm, input.cargo!.weightKg);
    } catch (e) {
      throw new AppError('INVALID_FARE_INPUT', (e as Error).message);
    }
    const trip: Trip = {
      id: randomUUID(), mode: input.mode, status: 'REQUESTED', vehicleId: null, sourcePlatform,
      pickup: input.pickup, dropoff: input.dropoff, distanceKm: input.distanceKm, durationMin: input.durationMin,
      fare, cargo: input.cargo, requestedAt: this.now().toISOString(),
    };
    return this.repos.trips.save(trip);
  }

  async assign(tripId: string, vehicleId: string, coopId: string | null): Promise<Trip> {
    const trip = await this.repos.trips.get(tripId);
    if (!trip) throw notFound('Trip');
    const v = await this.vehicleForCoop(vehicleId, coopId);
    const driver = v.driverId ? await this.repos.drivers.get(v.driverId) : null;
    if (!driver?.isLive) throw new AppError('DRIVER_NOT_LIVE', 'Driver must be Live to take trips', 409);
    const r = assignTrip(trip, v);
    if (!r.ok) throw new AppError(r.error, r.message, 409);
    await this.repos.vehicles.save(r.value.vehicle);
    return this.repos.trips.save(r.value.trip);
  }

  async advance(tripId: string, to: 'STARTED' | 'COMPLETED' | 'CANCELLED', coopId: string | null): Promise<Trip> {
    const trip = await this.repos.trips.get(tripId);
    if (!trip) throw notFound('Trip');
    const v = trip.vehicleId ? await this.vehicleForCoop(trip.vehicleId, coopId) : null;
    if (!v && coopId) throw notFound('Trip'); // unassigned trips are cancelled by their requester, not a TSC
    const r = advanceTrip(trip, to, v, this.now().toISOString());
    if (!r.ok) throw new AppError(r.error, r.message, 409);
    // MVP: a finished trip leaves the vehicle at the drop-off until the driver app reports a new position.
    if (r.value.vehicle) await this.repos.vehicles.save(to === 'COMPLETED' ? { ...r.value.vehicle, location: trip.dropoff } : r.value.vehicle);
    return this.repos.trips.save(r.value.trip);
  }

  /** Eligible vehicles for a waiting trip, best first under the policy. */
  async rank(tripId: string, coopId: string, policy: DispatchPolicy): Promise<Ranked[]> {
    const trip = await this.repos.trips.get(tripId);
    if (!trip) throw notFound('Trip');
    const coop = await this.repos.cooperatives.get(coopId);
    if (!coop) throw notFound('Cooperative');
    const vehicles = (await this.repos.vehicles.list()).filter((v) => v.cooperativeId === coopId);
    const fleet = await Promise.all(vehicles.map(async (vehicle) => ({ vehicle, driver: vehicle.driverId ? await this.repos.drivers.get(vehicle.driverId) : null })));
    return rankVehicles(trip, fleet, coop, policy);
  }

  /** Auto-dispatch: switch mode if needed, then assign to the top-ranked vehicle. */
  async autoAssign(tripId: string, coopId: string, policy: DispatchPolicy): Promise<{ trip: Trip; pick: Ranked }> {
    const [pick] = await this.rank(tripId, coopId, policy);
    if (!pick) throw new AppError('NO_VEHICLE_READY', 'No vehicle can take this trip now', 409);
    if (pick.switchesMode) {
      const trip = await this.repos.trips.get(tripId);
      await this.changeMode(pick.vehicle.id, trip!.mode, coopId);
    }
    return { trip: await this.assign(tripId, pick.vehicle.id, coopId), pick };
  }

  /** Dispatcher flags an incident; records which dashcam clip the driver must keep. */
  async reportIncident(vehicleId: string, coopId: string | null, input: { kind: IncidentKind; note: string; tripId?: string }, reportedBy: string): Promise<Incident> {
    const v = await this.vehicleForCoop(vehicleId, coopId);
    if (input.tripId) {
      const t = await this.repos.trips.get(input.tripId);
      if (!t || t.vehicleId !== v.id) throw notFound('Trip');
    }
    const at = this.now();
    const incident: Incident = {
      id: randomUUID(), tripId: input.tripId ?? v.activeTripId, vehicleId: v.id, kind: input.kind, note: input.note,
      reportedBy, reportedAt: at.toISOString(), clip: clipWindow(v, at),
    };
    return this.repos.incidents.save(incident);
  }

  async incidents(coopId: string | null): Promise<Incident[]> {
    const [all, vehicles] = await Promise.all([this.repos.incidents.list(), this.repos.vehicles.list()]);
    const mine = new Set(vehicles.filter((v) => !coopId || v.cooperativeId === coopId).map((v) => v.id));
    return all.filter((i) => mine.has(i.vehicleId));
  }
}
