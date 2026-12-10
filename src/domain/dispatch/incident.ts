import type { Incident, Vehicle } from '../models.ts';

export const CLIP_BEFORE_MIN = 5;
export const CLIP_AFTER_MIN = 2;

/**
 * Which dashcam footage to keep for an incident reported at `at`.
 * Shifts the window by the camera's measured clock error so the driver can find
 * the clip by the time printed on the footage, and says when the SD card will
 * loop over it. Null when the vehicle has no dashcam.
 */
export function clipWindow(vehicle: Vehicle, at: Date): Incident['clip'] {
  const cam = vehicle.dashcam;
  if (!cam || (!cam.front && !cam.rear)) return null;
  const from = new Date(at.getTime() - CLIP_BEFORE_MIN * 60_000);
  const to = new Date(at.getTime() + CLIP_AFTER_MIN * 60_000);
  const shift = (d: Date) => new Date(d.getTime() + cam.clockOffsetSec * 1000).toISOString();
  const cameras = [...(cam.front ? ['front' as const] : []), ...(cam.rear ? ['rear' as const] : [])];
  return {
    from: from.toISOString(), to: to.toISOString(), cameraFrom: shift(from), cameraTo: shift(to), cameras,
    pullBefore: new Date(from.getTime() + cam.loopDays * 86_400_000).toISOString(),
  };
}
