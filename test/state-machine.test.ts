import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { advanceTrip, assignTrip, canTransitionTrip, transitionMode } from '../src/domain/dispatch/state-machine.ts';
import { coop, driver, trip, vehicle } from './fixtures.ts';

const errOf = (r: { ok: boolean; error?: string }) => (r.ok ? 'OK' : r.error);

describe('tri-modal transitions', () => {
  it('PUV -> RIDE_HAILING when empty, live and idle', () => {
    const r = transitionMode(vehicle({ onPuvRoute: true }), 'MODE_RIDE_HAILING', coop(), driver());
    assert.ok(r.ok);
    assert.equal(r.value.mode, 'MODE_RIDE_HAILING');
  });

  it('PUV -> DELIVERY when empty and off route', () => {
    assert.equal(errOf(transitionMode(vehicle(), 'MODE_DELIVERY', coop(), driver())), 'OK');
  });

  it('RIDE_HAILING -> DELIVERY when empty and off route', () => {
    assert.equal(errOf(transitionMode(vehicle({ mode: 'MODE_RIDE_HAILING' }), 'MODE_DELIVERY', coop(), driver())), 'OK');
  });

  it('blocks DELIVERY while on the PUV route', () => {
    assert.equal(errOf(transitionMode(vehicle({ onPuvRoute: true }), 'MODE_DELIVERY', coop(), driver())), 'DELIVERY_REQUIRES_OFF_ROUTE');
  });

  it('blocks DELIVERY with passengers aboard (from ride-hailing)', () => {
    const v = vehicle({ mode: 'MODE_RIDE_HAILING', occupancy: 1 });
    assert.equal(errOf(transitionMode(v, 'MODE_DELIVERY', coop(), driver())), 'DELIVERY_REQUIRES_EMPTY_VEHICLE');
  });

  it('blocks leaving PUV with fixed-route passengers aboard', () => {
    assert.equal(errOf(transitionMode(vehicle({ occupancy: 3 }), 'MODE_RIDE_HAILING', coop(), driver())), 'PUV_PASSENGERS_ABOARD');
  });

  it('allows DELIVERY -> PUV (back on route)', () => {
    assert.equal(errOf(transitionMode(vehicle({ mode: 'MODE_DELIVERY' }), 'MODE_PUV', coop(), driver())), 'OK');
  });

  it('blocks a mode the TSC has not enabled', () => {
    const c = coop({ enabledModes: ['MODE_PUV'] });
    assert.equal(errOf(transitionMode(vehicle(), 'MODE_DELIVERY', c, driver())), 'MODE_DISABLED_BY_TSC');
  });

  it('blocks when the driver is not Live or missing', () => {
    assert.equal(errOf(transitionMode(vehicle(), 'MODE_DELIVERY', coop(), driver({ isLive: false }))), 'DRIVER_NOT_LIVE');
    assert.equal(errOf(transitionMode(vehicle(), 'MODE_DELIVERY', coop(), null)), 'DRIVER_NOT_LIVE');
  });

  it('blocks during an active trip', () => {
    assert.equal(errOf(transitionMode(vehicle({ activeTripId: 't9' }), 'MODE_DELIVERY', coop(), driver())), 'TRIP_IN_PROGRESS');
  });

  it('rejects switching to the current mode', () => {
    assert.equal(errOf(transitionMode(vehicle(), 'MODE_PUV', coop(), driver())), 'SAME_MODE');
  });

  it('does not mutate the input vehicle', () => {
    const v = vehicle();
    transitionMode(v, 'MODE_DELIVERY', coop(), driver());
    assert.equal(v.mode, 'MODE_PUV');
  });
});

describe('trip lifecycle', () => {
  it('allows only the defined transitions', () => {
    assert.ok(canTransitionTrip('REQUESTED', 'ASSIGNED'));
    assert.ok(canTransitionTrip('ASSIGNED', 'STARTED'));
    assert.ok(canTransitionTrip('STARTED', 'COMPLETED'));
    assert.ok(!canTransitionTrip('REQUESTED', 'STARTED'));
    assert.ok(!canTransitionTrip('STARTED', 'CANCELLED'));
    assert.ok(!canTransitionTrip('COMPLETED', 'CANCELLED'));
  });

  it('assign requires matching mode and an idle vehicle', () => {
    const v = vehicle({ mode: 'MODE_RIDE_HAILING' });
    assert.equal(errOf(assignTrip(trip({ mode: 'MODE_DELIVERY' }), v)), 'MODE_MISMATCH');
    assert.equal(errOf(assignTrip(trip(), { ...v, activeTripId: 'x' })), 'VEHICLE_BUSY');
    const r = assignTrip(trip(), v);
    assert.ok(r.ok);
    assert.equal(r.value.trip.status, 'ASSIGNED');
    assert.equal(r.value.vehicle.activeTripId, 't1');
  });

  it('full run frees the vehicle on completion', () => {
    const v = vehicle({ mode: 'MODE_RIDE_HAILING' });
    const a = assignTrip(trip(), v);
    assert.ok(a.ok);
    const s = advanceTrip(a.value.trip, 'STARTED', a.value.vehicle, '2026-01-01T01:00:00Z');
    assert.ok(s.ok);
    assert.equal(s.value.vehicle?.activeTripId, 't1');
    const c = advanceTrip(s.value.trip, 'COMPLETED', s.value.vehicle, '2026-01-01T01:20:00Z');
    assert.ok(c.ok);
    assert.equal(c.value.trip.status, 'COMPLETED');
    assert.equal(c.value.trip.completedAt, '2026-01-01T01:20:00Z');
    assert.equal(c.value.vehicle?.activeTripId, null);
  });

  it('cannot complete a trip that never started', () => {
    assert.equal(errOf(advanceTrip(trip({ status: 'ASSIGNED' }), 'COMPLETED', vehicle(), 'now')), 'INVALID_TRIP_TRANSITION');
  });
});
