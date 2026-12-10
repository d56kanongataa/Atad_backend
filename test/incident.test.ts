import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { clipWindow } from '../src/domain/dispatch/incident.ts';
import { vehicle } from './fixtures.ts';

describe('dashcam clip window', () => {
  const at = new Date('2026-12-11T04:55:00+08:00');

  it('is null without a dashcam', () => {
    assert.equal(clipWindow(vehicle({ dashcam: null }), at), null);
    assert.equal(clipWindow(vehicle({ dashcam: { front: false, rear: false, clockOffsetSec: 0, loopDays: 3 } }), at), null);
  });

  it('covers 5 min before to 2 min after, both cameras', () => {
    const c = clipWindow(vehicle({ dashcam: { front: true, rear: true, clockOffsetSec: 0, loopDays: 3 } }), at)!;
    assert.equal(c.from, '2026-12-10T20:50:00.000Z');
    assert.equal(c.to, '2026-12-10T20:57:00.000Z');
    assert.deepEqual(c.cameras, ['front', 'rear']);
    assert.equal(c.pullBefore, '2026-12-13T20:50:00.000Z');
  });

  it('shifts to the camera clock when it runs fast (e.g. 28 min ahead)', () => {
    const c = clipWindow(vehicle({ dashcam: { front: true, rear: false, clockOffsetSec: 28 * 60, loopDays: 3 } }), at)!;
    assert.equal(c.cameraFrom, '2026-12-10T21:18:00.000Z'); // camera shows 05:18 Manila time
    assert.equal(c.from, '2026-12-10T20:50:00.000Z');
    assert.deepEqual(c.cameras, ['front']);
  });
});
