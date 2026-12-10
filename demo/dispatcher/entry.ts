// Bundles the real application/domain code for the in-browser dispatcher demo.
import { createInMemoryRepositories } from '../../src/adapters/persistence/in-memory.ts';
import { DispatchService } from '../../src/application/dispatch-service.ts';
import type { Driver, Vehicle } from '../../src/domain/models.ts';
export { canTransition } from '../../src/domain/dispatch/state-machine.ts';
export { rankVehicles } from '../../src/domain/dispatch/auto-dispatch.ts';

const cam = (offsetMin: number) => ({ front: true, rear: true, clockOffsetSec: offsetMin * 60, loopDays: 3 });

// Fictional fleet. Shuttle 1 mirrors a real case: its mirror dashcam runs ~28 min fast.
// [plate, driver, mode, riders, seats, on route, LTFRB, dashcam, [lat, lng], minutes at base or null]
const FLEET: [string, string, Vehicle['mode'], number, number, boolean, Driver['kyc']['status'], Vehicle['dashcam'], [number, number], number | null][] = [
  ['NAB 1021', 'Ramon', 'MODE_RIDE_HAILING', 0, 12, false, 'VERIFIED', cam(28), [15.046, 120.701], null],
  ['NAB 1022', 'Liza', 'MODE_PUV', 9, 16, true, 'VERIFIED', cam(0), [15.052, 120.684], null],
  ['NAB 1023', 'Eddie', 'MODE_PUV', 0, 16, false, 'VERIFIED', cam(-2), [15.0305, 120.6855], 25],
  ['NAB 1024', 'Grace', 'MODE_DELIVERY', 0, 12, false, 'VERIFIED', null, [15.041, 120.692], null],
  ['NAB 1025', 'Bong', 'MODE_PUV', 4, 16, true, 'VERIFIED', cam(0), [15.024, 120.676], null],
  ['NAB 1026', 'Nonoy', 'MODE_RIDE_HAILING', 0, 12, false, 'PENDING', cam(5), [15.0303, 120.6853], 40],
];

export async function boot() {
  const repos = createInMemoryRepositories();
  await repos.cooperatives.save({ id: 'coop', name: 'Demo TSC', enabledModes: ['MODE_PUV', 'MODE_RIDE_HAILING', 'MODE_DELIVERY'] });
  for (const [i, [plate, name, mode, occ, cap, route, kyc, dashcam, [lat, lng], baseMin]] of FLEET.entries()) {
    const d = `d${i}`;
    await repos.drivers.save({
      id: d, cooperativeId: 'coop', fullName: name, mobile: '+639000000000', licenseNumber: 'DEMO',
      kyc: { status: kyc, franchiseNumber: 'DEMO', provisionalAuthorityNumber: 'DEMO', provisionalAuthorityExpiry: '2099-01-01' },
      isLive: kyc === 'VERIFIED',
    });
    await repos.vehicles.save({
      id: `v${i}`, cooperativeId: 'coop', plateNumber: plate, driverId: d, mode, occupancy: occ, capacity: cap,
      onPuvRoute: route, puvRouteId: 'route-1', activeTripId: null, location: { lat, lng }, dashcam,
      atBaseSince: baseMin === null ? null : new Date(Date.now() - baseMin * 60_000).toISOString(),
    });
  }
  return { repos, dispatch: new DispatchService(repos) };
}
