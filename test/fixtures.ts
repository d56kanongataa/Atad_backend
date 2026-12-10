import type { Cooperative, Driver, MenuItem, Trip, Vehicle } from '../src/domain/models.ts';

export const coop = (o: Partial<Cooperative> = {}): Cooperative =>
  ({ id: 'c1', name: 'Test TSC', enabledModes: ['MODE_PUV', 'MODE_RIDE_HAILING', 'MODE_DELIVERY'], ...o });

export const driver = (o: Partial<Driver> = {}): Driver => ({
  id: 'd1', cooperativeId: 'c1', fullName: 'Juan Dela Cruz', mobile: '+639171234567', licenseNumber: 'N01-23-456789',
  kyc: { status: 'VERIFIED', franchiseNumber: 'FR-2024-0001', provisionalAuthorityNumber: 'PA-0001', provisionalAuthorityExpiry: '2099-01-01' },
  isLive: true, ...o,
});

export const vehicle = (o: Partial<Vehicle> = {}): Vehicle => ({
  id: 'v1', cooperativeId: 'c1', plateNumber: 'ABC 1234', driverId: 'd1', mode: 'MODE_PUV', occupancy: 0, capacity: 16,
  onPuvRoute: false, puvRouteId: 'r1', activeTripId: null, location: null, atBaseSince: null, dashcam: null, ...o,
});

export const trip = (o: Partial<Trip> = {}): Trip => ({
  id: 't1', mode: 'MODE_RIDE_HAILING', status: 'REQUESTED', vehicleId: null, sourcePlatform: 'p1',
  pickup: { lat: 14.6, lng: 121 }, dropoff: { lat: 14.61, lng: 121.01 }, distanceKm: 5, durationMin: 15, fare: 10000,
  requestedAt: '2026-01-01T00:00:00Z', ...o,
});

export const menu: MenuItem[] = [
  { id: 'i1', restaurantId: 'r1', name: 'Chicken Inasal', aliases: ['inasal'], price: 14500, calories: 520, allergens: [], available: true,
    modifiers: [{ id: 'm1', name: 'Extra rice', aliases: [], priceDelta: 2500 }, { id: 'm2', name: 'No atchara', aliases: [], priceDelta: 0 }] },
  { id: 'i2', restaurantId: 'r1', name: 'Pork Sisig', aliases: ['sisig'], price: 16500, calories: 680,
    allergens: [{ code: 'EGG', label: 'Egg' }], available: true, modifiers: [{ id: 'm3', name: 'No egg', aliases: [], priceDelta: 0 }] },
  { id: 'i3', restaurantId: 'r1', name: 'Chicken Adobo', aliases: [], price: 13000, calories: 600, allergens: [], available: true, modifiers: [] },
  { id: 'i4', restaurantId: 'r1', name: 'Leche Flan', aliases: [], price: 8000, calories: 300, allergens: [], available: false, modifiers: [] },
];
