import Fastify, { type FastifyInstance } from 'fastify';
import { AppError } from '../application/errors.ts';
import type { DispatchService } from '../application/dispatch-service.ts';
import type { MenuPipeline } from '../application/menu-pipeline.ts';
import type { OnboardingService } from '../application/onboarding-service.ts';
import type { OrderService } from '../application/order-service.ts';
import type { SutriService } from '../application/sutri-service.ts';
import { MODES } from '../domain/models.ts';
import { MAX_TEXT_LENGTH } from '../domain/order/extract.ts';
import { requireRole } from './auth.ts';

export interface Services {
  dispatch: DispatchService;
  onboarding: OnboardingService;
  menu: MenuPipeline;
  orders: OrderService;
  sutri: SutriService;
}

const id = { type: 'string', minLength: 1, maxLength: 64 } as const;
const point = { type: 'object', required: ['lat', 'lng'], additionalProperties: false,
  properties: { lat: { type: 'number', minimum: -90, maximum: 90 }, lng: { type: 'number', minimum: -180, maximum: 180 } } } as const;
const str = (max: number) => ({ type: 'string', minLength: 1, maxLength: max }) as const;
const body = (props: Record<string, unknown>, required: string[] = []) =>
  ({ body: { type: 'object', additionalProperties: false, required, properties: props } });
const params = { params: { type: 'object', required: ['id'], properties: { id } } } as const;

export function buildServer(svc: Services, jwtSecret: Uint8Array, opts: { logger?: boolean } = {}): FastifyInstance {
  const app = Fastify({
    logger: opts.logger === false ? false : { redact: ['req.headers.authorization', 'req.headers["x-ltfrb-signature"]'] },
    // Reject unknown fields instead of silently stripping them.
    ajv: { customOptions: { removeAdditional: false } },
  });
  const auth = (...roles: Parameters<typeof requireRole> extends [unknown, ...infer R] ? R : never) => requireRole(jwtSecret, ...roles);
  const coopOf = (req: { principal?: { coop: string | null } }) => req.principal!.coop;

  app.setErrorHandler((e, _req, reply) => {
    if (e instanceof AppError) return reply.code(e.httpStatus).send({ error: e.code, message: e.message });
    if ((e as { validation?: unknown }).validation) return reply.code(400).send({ error: 'VALIDATION', message: (e as Error).message });
    app.log.error(e);
    return reply.code(500).send({ error: 'INTERNAL', message: 'Internal error' }); // no internals leaked
  });

  app.get('/health', async () => ({ ok: true }));

  // ---- Orders (free text) ----
  app.post('/v1/orders/free-text', {
    preHandler: auth('platform', 'tsc_admin'),
    schema: body({ text: { type: 'string', minLength: 1, maxLength: MAX_TEXT_LENGTH }, restaurant_id: id }, ['text']),
  }, async (req) => {
    const b = req.body as { text: string; restaurant_id?: string };
    return svc.orders.fromText(b.text, b.restaurant_id, req.principal!.sub);
  });

  app.post('/v1/orders/:id/confirm', {
    preHandler: auth('platform', 'tsc_admin'),
    schema: { ...params, ...body({ channel: { enum: ['internal', 'grab', 'lalamove', 'atad'] } }) },
  }, async (req) => {
    const b = (req.body ?? {}) as { channel?: 'internal' | 'grab' | 'lalamove' | 'atad' };
    return svc.orders.confirm((req.params as { id: string }).id, req.principal!.sub, b.channel);
  });

  // ---- Trips (frontend-agnostic lifecycle) ----
  app.post('/v1/trips', {
    preHandler: auth('platform', 'tsc_admin'),
    schema: body({
      mode: { enum: [...MODES] }, pickup: point, dropoff: point,
      distance_km: { type: 'number', minimum: 0, maximum: 500 }, duration_min: { type: 'number', minimum: 0, maximum: 1440 },
      concession: { enum: ['NONE', 'STUDENT', 'SENIOR', 'PWD'] }, surge: { type: 'number', minimum: 1, maximum: 5 },
      cargo: { type: 'object', additionalProperties: false, required: ['weight_kg', 'description'],
        properties: { weight_kg: { type: 'number', minimum: 0 }, description: str(200) } },
    }, ['mode', 'pickup', 'dropoff', 'distance_km', 'duration_min']),
  }, async (req, reply) => {
    const b = req.body as any;
    const trip = await svc.dispatch.createTrip({
      mode: b.mode, pickup: b.pickup, dropoff: b.dropoff, distanceKm: b.distance_km, durationMin: b.duration_min,
      concession: b.concession, surge: b.surge,
      cargo: b.cargo ? { weightKg: b.cargo.weight_kg, description: b.cargo.description } : undefined,
    }, req.principal!.sub);
    return reply.code(201).send(trip);
  });

  app.post('/v1/trips/:id/assign', {
    preHandler: auth('tsc_admin', 'driver'), schema: { ...params, ...body({ vehicle_id: id }, ['vehicle_id']) },
  }, async (req) => svc.dispatch.assign((req.params as any).id, (req.body as any).vehicle_id, coopOf(req)));

  app.post('/v1/trips/:id/auto-assign', {
    preHandler: auth('tsc_admin'), schema: { ...params, ...body({ policy: { enum: ['NEAREST', 'BASE_FIRST'] } }) },
  }, async (req) => {
    const { trip, pick } = await svc.dispatch.autoAssign((req.params as any).id, coopOf(req)!, (req.body as any)?.policy ?? 'NEAREST');
    return { trip, vehicle_id: pick.vehicle.id, distance_km: pick.distanceKm, queue_pos: pick.queuePos, switched_mode: pick.switchesMode };
  });

  app.post('/v1/trips/:id/status', {
    preHandler: auth('tsc_admin', 'driver'), schema: { ...params, ...body({ status: { enum: ['STARTED', 'COMPLETED', 'CANCELLED'] } }, ['status']) },
  }, async (req) => svc.dispatch.advance((req.params as any).id, (req.body as any).status, coopOf(req)));

  // ---- Vehicles / tri-modal ----
  app.post('/v1/vehicles/:id/mode', {
    preHandler: auth('tsc_admin', 'driver'), schema: { ...params, ...body({ mode: { enum: [...MODES] } }, ['mode']) },
  }, async (req) => svc.dispatch.changeMode((req.params as any).id, (req.body as any).mode, coopOf(req)));

  app.patch('/v1/vehicles/:id/status', {
    preHandler: auth('tsc_admin', 'driver'),
    schema: { ...params, ...body({ occupancy: { type: 'integer', minimum: 0, maximum: 100 }, on_puv_route: { type: 'boolean' }, location: point, at_base: { type: 'boolean' } }) },
  }, async (req) => {
    const b = req.body as any;
    return svc.dispatch.updateStatus((req.params as any).id, coopOf(req), { occupancy: b.occupancy, onPuvRoute: b.on_puv_route, location: b.location, atBase: b.at_base });
  });

  // ---- Incidents / dashcam clips (TSC only: footage is personal data) ----
  app.post('/v1/vehicles/:id/incidents', {
    preHandler: auth('tsc_admin', 'driver'),
    schema: { ...params, ...body({ kind: { enum: ['PASSENGER_DISPUTE', 'ACCIDENT', 'DAMAGE', 'OTHER'] }, note: { type: 'string', maxLength: 500 }, trip_id: id }, ['kind']) },
  }, async (req, reply) => {
    const b = req.body as any;
    const inc = await svc.dispatch.reportIncident((req.params as any).id, coopOf(req), { kind: b.kind, note: b.note ?? '', tripId: b.trip_id }, req.principal!.sub);
    return reply.code(201).send(inc);
  });

  app.get('/v1/incidents', { preHandler: auth('tsc_admin') }, async (req) => svc.dispatch.incidents(coopOf(req)));

  // ---- Drivers / LTFRB KYC (TSC only: contains PII) ----
  app.post('/v1/drivers', {
    preHandler: auth('tsc_admin'),
    schema: body({
      full_name: str(120), mobile: { type: 'string', pattern: '^\\+?[0-9]{10,13}$' }, license_number: str(30),
      franchise_number: str(30), provisional_authority_number: str(30), provisional_authority_expiry: { type: 'string', format: 'date' },
      plate_number: str(12),
    }, ['full_name', 'mobile', 'license_number', 'franchise_number', 'provisional_authority_number', 'provisional_authority_expiry', 'plate_number']),
  }, async (req, reply) => {
    const b = req.body as any;
    const d = await svc.onboarding.register(coopOf(req)!, {
      fullName: b.full_name, mobile: b.mobile, licenseNumber: b.license_number, franchiseNumber: b.franchise_number,
      provisionalAuthorityNumber: b.provisional_authority_number, provisionalAuthorityExpiry: b.provisional_authority_expiry, plateNumber: b.plate_number,
    });
    return reply.code(201).send(d);
  });

  app.get('/v1/drivers/:id', { preHandler: auth('tsc_admin'), schema: params },
    async (req) => svc.onboarding.get((req.params as any).id, coopOf(req)!));

  app.post('/v1/drivers/:id/go-live', { preHandler: auth('tsc_admin', 'driver'), schema: params },
    async (req, reply) => {
      const driverId = (req.params as any).id;
      // A driver may only put themselves Live.
      if (req.principal!.role === 'driver' && req.principal!.sub !== driverId) return reply.code(403).send({ error: 'FORBIDDEN', message: 'Not allowed' });
      return svc.onboarding.goLive(driverId, coopOf(req)!);
    });

  // LTFRB callback: HMAC-authenticated, raw body needed for the signature.
  app.register(async (scope) => {
    scope.addContentTypeParser('application/json', { parseAs: 'string', bodyLimit: 16_384 }, (_r, b, done) => done(null, b));
    scope.post('/v1/webhooks/ltfrb', async (req) => {
      const sig = req.headers['x-ltfrb-signature'];
      const d = await svc.onboarding.handleWebhook(req.body as string, typeof sig === 'string' ? sig : undefined);
      return { driver_id: d.id, kyc_status: d.kyc.status };
    });
  });

  // ---- Menu pipeline (background, human-in-the-loop) ----
  app.post('/v1/restaurants/:id/menu-uploads', {
    preHandler: auth('tsc_admin', 'reviewer'), bodyLimit: 8 * 1024 * 1024,
    schema: { ...params, body: { oneOf: [
      { type: 'object', additionalProperties: false, required: ['url'], properties: { url: { type: 'string', maxLength: 2048 } } },
      { type: 'object', additionalProperties: false, required: ['image_base64', 'mime_type'],
        properties: { image_base64: { type: 'string', maxLength: 8_000_000 }, mime_type: { enum: ['image/jpeg', 'image/png', 'image/webp'] } } },
    ] } },
  }, async (req, reply) => {
    const b = req.body as any;
    const source = b.url ? { kind: 'url' as const, url: b.url } : { kind: 'image' as const, mimeType: b.mime_type, data: Buffer.from(b.image_base64, 'base64') };
    return reply.code(202).send(await svc.menu.submit((req.params as any).id, source));
  });

  app.get('/v1/menu-jobs/:id', { preHandler: auth('tsc_admin', 'reviewer'), schema: params }, async (req, reply) =>
    svc.menu.job((req.params as any).id) ?? reply.code(404).send({ error: 'NOT_FOUND', message: 'Job not found' }));

  app.post('/v1/menu-drafts/:id/approve', {
    preHandler: auth('reviewer'),
    schema: { ...params, ...body({ items: { type: 'array', minItems: 1, maxItems: 500, items: {
      type: 'object', additionalProperties: false, required: ['name', 'price'],
      properties: {
        name: str(120), price: { type: 'integer', minimum: 1 }, aliases: { type: 'array', maxItems: 10, items: str(120) },
        calories: { type: ['integer', 'null'], minimum: 0 },
        allergens: { type: 'array', items: { type: 'object', required: ['code', 'label'], additionalProperties: false, properties: { code: str(30), label: str(60) } } },
        modifiers: { type: 'array', maxItems: 50, items: { type: 'object', required: ['name', 'priceDelta'], additionalProperties: false,
          properties: { name: str(60), aliases: { type: 'array', items: str(60), default: [] }, priceDelta: { type: 'integer', minimum: 0 } } } },
      } } } }, ['items']) },
  }, async (req) => svc.menu.approve((req.params as any).id, req.principal!.sub, (req.body as any).items));

  app.post('/v1/menu-drafts/:id/reject', { preHandler: auth('reviewer'), schema: params },
    async (req) => svc.menu.reject((req.params as any).id, req.principal!.sub));

  // ---- SUTRI+ (read-only, aggregated, equal terms) ----
  app.get('/v1/sutri/metrics', {
    preHandler: auth('platform', 'regulator', 'tsc_admin'),
    schema: { querystring: { type: 'object', additionalProperties: false, properties: { from: { type: 'string', format: 'date' }, to: { type: 'string', format: 'date' } } } },
  }, async (req) => {
    const q = req.query as { from?: string; to?: string };
    return svc.sutri.metrics(q.from, q.to);
  });

  return app;
}
