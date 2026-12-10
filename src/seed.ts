import type { Repositories } from './ports/repositories.ts';

/** Demo data only (DEMO_SEED=true). Fictional cooperative, driver and restaurant. */
export async function seedDemo(repos: Repositories): Promise<void> {
  await repos.cooperatives.save({ id: 'coop-demo', name: 'Demo TSC', enabledModes: ['MODE_PUV', 'MODE_RIDE_HAILING', 'MODE_DELIVERY'] });
  await repos.drivers.save({
    id: 'drv-demo', cooperativeId: 'coop-demo', fullName: 'Demo Driver', mobile: '+639000000000', licenseNumber: 'N00-00-000000',
    kyc: { status: 'VERIFIED', franchiseNumber: 'DEMO-0001', provisionalAuthorityNumber: 'PA-DEMO-1', provisionalAuthorityExpiry: '2099-12-31' },
    isLive: true,
  });
  await repos.vehicles.save({
    id: 'veh-demo', cooperativeId: 'coop-demo', plateNumber: 'DEM 0001', driverId: 'drv-demo', mode: 'MODE_PUV',
    occupancy: 0, capacity: 16, onPuvRoute: true, puvRouteId: 'route-demo', activeTripId: null, location: null, atBaseSince: null, dashcam: { front: true, rear: true, clockOffsetSec: 0, loopDays: 3 },
  });
  await repos.restaurants.save({ id: 'rest-demo', name: 'Kusina ni Aling Nena', aliases: ['aling nena'], menuStatus: 'approved', fulfillmentChannel: 'internal' });
  await repos.menu.publish('rest-demo', [
    { id: 'item-inasal', restaurantId: 'rest-demo', name: 'Chicken Inasal', aliases: ['inasal'], price: 14500, calories: 520, allergens: [], available: true,
      modifiers: [{ id: 'mod-rice', name: 'Extra rice', aliases: [], priceDelta: 2500 }, { id: 'mod-noatsara', name: 'No atchara', aliases: ['no achara'], priceDelta: 0 }] },
    { id: 'item-sisig', restaurantId: 'rest-demo', name: 'Pork Sisig', aliases: ['sisig'], price: 16500, calories: 680,
      allergens: [{ code: 'EGG', label: 'Egg' }], available: true, modifiers: [{ id: 'mod-noegg', name: 'No egg', aliases: [], priceDelta: 0 }] },
    { id: 'item-halo', restaurantId: 'rest-demo', name: 'Halo-Halo', aliases: [], price: 9500, calories: 450,
      allergens: [{ code: 'MILK', label: 'Milk' }], available: true, modifiers: [] },
  ]);
}
