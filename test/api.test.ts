import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { before, describe, it } from 'node:test';
import { createApp } from '../src/app.ts';
import { issueToken, type Role } from '../src/http/auth.ts';
import { seedDemo } from '../src/seed.ts';

const env = { JWT_SECRET: 'x'.repeat(40), LTFRB_WEBHOOK_SECRET: 'y'.repeat(40), MENU_FULL_REVIEW_FIRST_N: '1' };
const { server, repos, jwtSecret } = createApp(env, { logger: false });
const tok = (role: Role, coop: string | null = null, sub = `${role}-1`) => issueToken(jwtSecret, { role, coop, sub });
const call = async (method: 'GET' | 'POST' | 'PATCH', url: string, token: string | null, payload?: unknown) => {
  const res = await server.inject({ method, url, payload: payload as object, headers: token ? { authorization: `Bearer ${token}` } : {} });
  return { code: res.statusCode, body: res.json() as any };
};

before(async () => { await seedDemo(repos); });

describe('auth and PII boundary', () => {
  it('rejects missing and forged tokens', async () => {
    assert.equal((await call('GET', '/v1/sutri/metrics', null)).code, 401);
    const forged = await issueToken(new TextEncoder().encode('z'.repeat(40)), { role: 'regulator', coop: null, sub: 'x' });
    assert.equal((await call('GET', '/v1/sutri/metrics', forged)).code, 401);
  });

  it('commercial platforms cannot read driver PII', async () => {
    assert.equal((await call('GET', '/v1/drivers/drv-demo', await tok('platform'))).code, 403);
  });

  it('a TSC cannot read another TSC\'s driver', async () => {
    assert.equal((await call('GET', '/v1/drivers/drv-demo', await tok('tsc_admin', 'other-coop'))).code, 404);
    assert.equal((await call('GET', '/v1/drivers/drv-demo', await tok('tsc_admin', 'coop-demo'))).code, 200);
  });
});

describe('free-text order endpoint', () => {
  it('matched -> awaiting confirmation -> submitted via fulfillment adapter', async () => {
    const t = await tok('platform');
    const r = await call('POST', '/v1/orders/free-text', t, { text: 'I want 2 inasal with extra rice, deliver to 12 Rizal St', restaurant_id: 'rest-demo' });
    assert.equal(r.code, 200);
    assert.equal(r.body.status, 'matched');
    assert.equal(r.body.order.subtotal, 34000);
    assert.equal(r.body.requiresCustomerConfirmation, true);
    const other = await call('POST', `/v1/orders/${r.body.order.id}/confirm`, await tok('platform', null, 'someone-else'), {});
    assert.equal(other.code, 404);
    const c = await call('POST', `/v1/orders/${r.body.order.id}/confirm`, t, {});
    assert.equal(c.body.status, 'submitted');
    assert.equal(c.body.fulfillment.channel, 'internal');
  });

  it('unknown restaurant -> needs_menu_preparation with a task, address not stored', async () => {
    const r = await call('POST', '/v1/orders/free-text', await tok('platform'), { text: '1 lechon from Mang Tomas Carinderia, deliver to Blk 1' });
    assert.equal(r.body.status, 'needs_menu_preparation');
    const task = await repos.prepTasks.get(r.body.preparationTaskId);
    assert.deepEqual(task?.requestedItems, ['lechon']);
    assert.ok(!JSON.stringify(task).includes('Blk 1'));
  });

  it('asks for the address before creating an order', async () => {
    const r = await call('POST', '/v1/orders/free-text', await tok('platform'), { text: '1 sisig from Aling Nena' });
    assert.equal(r.body.status, 'needs_clarification');
    assert.equal(r.body.field, 'address');
  });

  it('warns on allergy mentions and never claims safety', async () => {
    const r = await call('POST', '/v1/orders/free-text', await tok('platform'), { text: '1 sisig, allergic to egg, deliver to 5 Mabini', restaurant_id: 'rest-demo' });
    assert.equal(r.body.status, 'matched');
    assert.match(r.body.warnings[0], /merchant must confirm/);
    assert.equal(r.body.extraction.allergyNote, 'allergic to egg');
  });

  it('validates input at the boundary', async () => {
    assert.equal((await call('POST', '/v1/orders/free-text', await tok('platform'), { text: '' })).code, 400);
    assert.equal((await call('POST', '/v1/orders/free-text', await tok('platform'), { text: 'x', evil: 1 })).code, 400);
  });
});

describe('LTFRB KYC gate', () => {
  const app = (franchise: string) => ({
    full_name: 'Maria Santos', mobile: '+639171234567', license_number: 'N01-11-111111', franchise_number: franchise,
    provisional_authority_number: 'PA-2026-0001', provisional_authority_expiry: '2099-06-30', plate_number: 'XYZ 9876',
  });

  it('valid franchise: PENDING -> VERIFIED via signed webhook -> can go Live', async () => {
    const t = await tok('tsc_admin', 'coop-demo');
    const r = await call('POST', '/v1/drivers', t, app('FR-2026-0042'));
    assert.equal(r.body.kyc.status, 'PENDING');
    await tick(); await tick();
    const live = await call('POST', `/v1/drivers/${r.body.id}/go-live`, t);
    assert.equal(live.code, 200);
    assert.equal(live.body.isLive, true);
  });

  it('a PENDING driver cannot go Live', async () => {
    const d = await repos.drivers.get('drv-demo');
    await repos.drivers.save({ ...d!, id: 'drv-pending', isLive: false, kyc: { ...d!.kyc, status: 'PENDING' } });
    const r = await call('POST', '/v1/drivers/drv-pending/go-live', await tok('tsc_admin', 'coop-demo'));
    assert.equal(r.code, 409);
    assert.equal(r.body.error, 'KYC_NOT_VERIFIED');
  });

  it('a driver cannot put another driver Live', async () => {
    assert.equal((await call('POST', '/v1/drivers/drv-pending/go-live', await tok('driver', 'coop-demo', 'drv-demo'))).code, 403);
  });

  it('invalid franchise stays blocked', async () => {
    const t = await tok('tsc_admin', 'coop-demo');
    const r = await call('POST', '/v1/drivers', t, app('INVALID-0001'));
    await tick(); await tick();
    const live = await call('POST', `/v1/drivers/${r.body.id}/go-live`, t);
    assert.equal(live.code, 409);
    assert.equal(live.body.error, 'KYC_NOT_VERIFIED');
  });

  it('rejects unsigned webhook calls', async () => {
    const res = await server.inject({ method: 'POST', url: '/v1/webhooks/ltfrb', payload: { driverId: 'drv-demo', result: 'VALID' },
      headers: { 'x-ltfrb-signature': 'ab'.repeat(32) } });
    assert.equal(res.statusCode, 401);
  });
});

describe('dispatch over HTTP', () => {
  it('blocks delivery while on route, allows it once off route', async () => {
    const t = await tok('driver', 'coop-demo', 'drv-demo');
    const blocked = await call('POST', '/v1/vehicles/veh-demo/mode', t, { mode: 'MODE_DELIVERY' });
    assert.equal(blocked.code, 409);
    assert.equal(blocked.body.error, 'DELIVERY_REQUIRES_OFF_ROUTE');
    await call('PATCH', '/v1/vehicles/veh-demo/status', t, { on_puv_route: false });
    const okRes = await call('POST', '/v1/vehicles/veh-demo/mode', t, { mode: 'MODE_DELIVERY' });
    assert.equal(okRes.body.mode, 'MODE_DELIVERY');
  });
});

describe('auto-dispatch over HTTP', () => {
  it('assigns the nearest ready vehicle, switching its mode; 409 when none is ready', async () => {
    const t = await tok('tsc_admin', 'coop-demo');
    await call('PATCH', '/v1/vehicles/veh-demo/status', t, { location: { lat: 15.03, lng: 120.69 }, at_base: true });
    const v = await repos.vehicles.get('veh-demo');
    assert.ok(v!.atBaseSince, 'checked in at base');
    assert.equal(v!.occupancy, 0, 'omitted fields are not wiped');
    const trip = await call('POST', '/v1/trips', await tok('platform'), { mode: 'MODE_RIDE_HAILING', pickup: { lat: 15.031, lng: 120.69 }, dropoff: { lat: 15.05, lng: 120.7 }, distance_km: 3, duration_min: 10 });
    const r = await call('POST', `/v1/trips/${trip.body.id}/auto-assign`, t, { policy: 'BASE_FIRST' });
    assert.equal(r.code, 200);
    assert.equal(r.body.vehicle_id, 'veh-demo');
    assert.equal(r.body.queue_pos, 1);
    assert.equal(r.body.switched_mode, true);
    assert.equal((await repos.vehicles.get('veh-demo'))!.atBaseSince, null, 'leaves the base queue');
    const trip2 = await call('POST', '/v1/trips', await tok('platform'), { mode: 'MODE_RIDE_HAILING', pickup: { lat: 15.03, lng: 120.69 }, dropoff: { lat: 15.05, lng: 120.7 }, distance_km: 3, duration_min: 10 });
    const none = await call('POST', `/v1/trips/${trip2.body.id}/auto-assign`, t, {});
    assert.equal(none.code, 409);
    assert.equal(none.body.error, 'NO_VEHICLE_READY');
    await call('POST', `/v1/trips/${trip.body.id}/status`, t, { status: 'CANCELLED' });
    await call('POST', '/v1/trips/' + trip2.body.id + '/status', t, { status: 'CANCELLED' });
  });
});

describe('incidents and dashcam clips', () => {
  it('TSC flags an incident and gets the clip to keep; platforms cannot', async () => {
    const t = await tok('tsc_admin', 'coop-demo');
    const r = await call('POST', '/v1/vehicles/veh-demo/incidents', t, { kind: 'PASSENGER_DISPUTE', note: 'Fare argument' });
    assert.equal(r.code, 201);
    assert.deepEqual(r.body.clip.cameras, ['front', 'rear']);
    assert.equal((await call('POST', '/v1/vehicles/veh-demo/incidents', await tok('platform'), { kind: 'OTHER' })).code, 403);
    assert.equal((await call('GET', '/v1/incidents', await tok('platform'))).code, 403);
    assert.equal((await call('GET', '/v1/incidents', await tok('tsc_admin', 'other-coop'))).body.length, 0);
    assert.equal((await call('GET', '/v1/incidents', t)).body.length, 1);
  });
});

describe('menu pipeline (human in the loop)', () => {
  it('upload -> draft needing review -> approve -> orderable', async () => {
    const admin = await tok('tsc_admin', 'coop-demo');
    await repos.restaurants.save({ id: 'rest-new', name: 'Bahay Kubo Eatery', aliases: [], menuStatus: 'none', fulfillmentChannel: 'internal' });
    const before = await call('POST', '/v1/orders/free-text', await tok('platform'), { text: '1 sisig, deliver to X', restaurant_id: 'rest-new' });
    assert.equal(before.body.status, 'needs_menu_preparation');

    const job = await call('POST', '/v1/restaurants/rest-new/menu-uploads', admin, { image_base64: Buffer.from('fake').toString('base64'), mime_type: 'image/jpeg' });
    assert.equal(job.code, 202);
    await tick(); await tick();
    const done = await call('GET', `/v1/menu-jobs/${job.body.id}`, admin);
    assert.equal(done.body.state, 'done');
    const draft = await repos.drafts.get(done.body.draftId);
    assert.equal(draft?.status, 'draft');
    assert.equal(draft?.requiresHumanReview, true);

    assert.equal((await call('POST', `/v1/menu-drafts/${draft!.id}/approve`, admin, { items: [{ name: 'Pork Sisig', price: 16500 }] })).code, 403);
    const reviewer = await tok('reviewer');
    assert.equal((await call('POST', `/v1/menu-drafts/${draft!.id}/approve`, reviewer, { items: [{ name: 'Halo-Halo', price: 0 }] })).code, 400);
    const ok = await call('POST', `/v1/menu-drafts/${draft!.id}/approve`, reviewer, { items: [{ name: 'Pork Sisig', aliases: ['sisig'], price: 16500 }] });
    assert.equal(ok.body.status, 'approved');

    const after = await call('POST', '/v1/orders/free-text', await tok('platform'), { text: '1 sisig, deliver to X', restaurant_id: 'rest-new' });
    assert.equal(after.body.status, 'matched');
  });

  it('refuses non-https or internal URLs', async () => {
    const admin = await tok('tsc_admin', 'coop-demo');
    for (const url of ['http://example.com/menu.jpg', 'https://127.0.0.1/x', 'https://localhost/x']) {
      assert.equal((await call('POST', '/v1/restaurants/rest-new/menu-uploads', admin, { url })).code, 422);
    }
  });
});

describe('SUTRI+', () => {
  it('same anonymized aggregate for platforms and regulators, small counts suppressed', async () => {
    const a = await call('GET', '/v1/sutri/metrics', await tok('platform'));
    const b = await call('GET', '/v1/sutri/metrics', await tok('regulator'));
    assert.deepEqual(a.body.activeVehiclesByMode, b.body.activeVehiclesByMode);
    assert.ok(Object.values(a.body.activeVehiclesByMode).includes('suppressed'));
    assert.ok(!JSON.stringify(a.body).includes('veh-demo'));
  });
});
