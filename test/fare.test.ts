import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { deliveryFare, puvFare, rideHailingFare } from '../src/domain/fare/fare.ts';

const PUV = { baseFare: 1300, baseKm: 4, perKm: 180 };
const RH = { flagDown: 4500, perKm: 1500, perMin: 200, minimumFare: 8000, maxSurge: 2 };
const DEL = { base: 4900, perKm: 1000, includedKg: 5, perExtraKg: 500, maxWeightKg: 200 };

describe('PUV fare (fixed table)', () => {
  it('charges the base fare within the base distance', () => {
    assert.equal(puvFare(PUV, 0), 1300);
    assert.equal(puvFare(PUV, 4), 1300);
  });
  it('rounds partial km up', () => {
    assert.equal(puvFare(PUV, 4.1), 1300 + 180);
    assert.equal(puvFare(PUV, 10), 1300 + 6 * 180);
  });
  it('applies the 20% concession and rounds to 25 centavos', () => {
    assert.equal(puvFare(PUV, 4, 'STUDENT'), 1050); // 1040 -> 1050
    assert.equal(puvFare(PUV, 4, 'SENIOR'), puvFare(PUV, 4, 'PWD'));
  });
  it('rejects bad distances', () => {
    assert.throws(() => puvFare(PUV, -1), RangeError);
    assert.throws(() => puvFare(PUV, Number.NaN), RangeError);
  });
});

describe('ride-hailing fare (dynamic)', () => {
  it('flag-down + distance + time', () => {
    assert.equal(rideHailingFare(RH, 5, 15), 4500 + 7500 + 3000);
  });
  it('enforces the minimum fare', () => {
    assert.equal(rideHailingFare(RH, 0.5, 1), 8000);
  });
  it('applies surge but clamps to maxSurge and never below 1x', () => {
    assert.equal(rideHailingFare(RH, 5, 15, 1.5), 22500);
    assert.equal(rideHailingFare(RH, 5, 15, 9), 30000);
    assert.equal(rideHailingFare(RH, 5, 15, 0.5), 15000);
  });
  it('rejects non-finite surge', () => {
    assert.throws(() => rideHailingFare(RH, 5, 15, Number.POSITIVE_INFINITY), RangeError);
  });
});

describe('delivery fare', () => {
  it('base + distance, weight within allowance', () => {
    assert.equal(deliveryFare(DEL, 3, 5), 4900 + 3000);
  });
  it('charges per started extra kg', () => {
    assert.equal(deliveryFare(DEL, 3, 6.2), 4900 + 3000 + 2 * 500);
  });
  it('refuses overweight cargo', () => {
    assert.throws(() => deliveryFare(DEL, 3, 201), RangeError);
  });
});
