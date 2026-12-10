import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { distanceKm, rankVehicles } from '../src/domain/dispatch/auto-dispatch.ts';
import { coop, driver, trip, vehicle } from './fixtures.ts';

const pickup = { lat: 15.03, lng: 120.69 };
const t = trip({ mode: 'MODE_DELIVERY', pickup });
const near = { lat: 15.031, lng: 120.69 }; // ~0.1 km
const mid = { lat: 15.04, lng: 120.69 }; // ~1.1 km
const far = { lat: 15.08, lng: 120.69 }; // ~5.6 km
const fleet = (...vs: ReturnType<typeof vehicle>[]) => vs.map((v) => ({ vehicle: v, driver: driver({ id: v.driverId! }) }));
const ids = (r: { vehicle: { id: string } }[]) => r.map((x) => x.vehicle.id);

describe('distance', () => {
  it('is about 1.1 km per 0.01° latitude', () => {
    assert.ok(Math.abs(distanceKm(pickup, mid) - 1.11) < 0.02);
  });
});

describe('auto-dispatch ranking', () => {
  const a = vehicle({ id: 'a', driverId: 'da', mode: 'MODE_DELIVERY', location: far });
  const b = vehicle({ id: 'b', driverId: 'db', mode: 'MODE_DELIVERY', location: near });
  const c = vehicle({ id: 'c', driverId: 'dc', mode: 'MODE_DELIVERY', location: mid, atBaseSince: '2026-12-11T04:52:00+08:00' });
  const d = vehicle({ id: 'd', driverId: 'dd', mode: 'MODE_DELIVERY', location: far, atBaseSince: '2026-12-11T04:40:00+08:00' });

  it('NEAREST orders by distance to pickup', () => {
    assert.deepEqual(ids(rankVehicles(t, fleet(a, b, c, d), coop(), 'NEAREST')), ['b', 'c', 'a', 'd']);
  });

  it('BASE_FIRST serves the base queue oldest first, then nearest', () => {
    const r = rankVehicles(t, fleet(a, b, c, d), coop(), 'BASE_FIRST');
    assert.deepEqual(ids(r), ['d', 'c', 'b', 'a']);
    assert.equal(r[0]!.queuePos, 1);
    assert.equal(r[2]!.queuePos, null);
  });

  it('BASE_FIRST falls back to nearest when nobody is at base', () => {
    assert.deepEqual(ids(rankVehicles(t, fleet(a, b), coop(), 'BASE_FIRST')), ['b', 'a']);
  });

  it('skips vehicles that cannot take the trip', () => {
    const busy = vehicle({ id: 'busy', driverId: 'x1', mode: 'MODE_DELIVERY', location: near, activeTripId: 't9' });
    const onRoute = vehicle({ id: 'route', driverId: 'x2', mode: 'MODE_PUV', location: near, onPuvRoute: true });
    const notLive = { vehicle: vehicle({ id: 'nl', driverId: 'x3', mode: 'MODE_DELIVERY', location: near }), driver: driver({ id: 'x3', isLive: false }) };
    const r = rankVehicles(t, [...fleet(busy, onRoute, a), notLive], coop(), 'NEAREST');
    assert.deepEqual(ids(r), ['a']);
  });

  it('includes a vehicle that can switch mode, after an equally near one already in mode', () => {
    const sw = vehicle({ id: 'sw', driverId: 'x4', mode: 'MODE_PUV', location: near, onPuvRoute: false });
    const same = vehicle({ id: 'same', driverId: 'x5', mode: 'MODE_DELIVERY', location: near });
    const r = rankVehicles(t, fleet(sw, same), coop(), 'NEAREST');
    assert.deepEqual(ids(r), ['same', 'sw']);
    assert.equal(r[1]!.switchesMode, true);
  });

  it('puts vehicles without a location last', () => {
    const noLoc = vehicle({ id: 'nol', driverId: 'x6', mode: 'MODE_DELIVERY', location: null });
    assert.deepEqual(ids(rankVehicles(t, fleet(noLoc, a), coop(), 'NEAREST')), ['a', 'nol']);
  });
});
