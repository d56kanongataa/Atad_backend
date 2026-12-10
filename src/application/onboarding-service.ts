import { randomUUID, timingSafeEqual } from 'node:crypto';
import { canGoLive, validateKycInput } from '../domain/compliance/kyc.ts';
import type { Driver } from '../domain/models.ts';
import { signLtfrbPayload, type LtfrbVerifier, type LtfrbWebhookPayload } from '../ports/ltfrb.ts';
import type { Repositories } from '../ports/repositories.ts';
import { AppError, notFound } from './errors.ts';

export interface DriverApplication {
  fullName: string;
  mobile: string;
  licenseNumber: string;
  franchiseNumber: string;
  provisionalAuthorityNumber: string;
  provisionalAuthorityExpiry: string;
  plateNumber: string;
}

export class OnboardingService {
  private ltfrb!: LtfrbVerifier;

  constructor(
    private readonly repos: Repositories,
    private readonly webhookSecret: string,
    private readonly now = () => new Date(),
  ) {}

  /** Set after construction: the mock verifier calls back into this service. */
  useVerifier(v: LtfrbVerifier) { this.ltfrb = v; }

  async register(coopId: string, app: DriverApplication): Promise<Driver> {
    const v = validateKycInput(app.franchiseNumber, app.provisionalAuthorityNumber, app.provisionalAuthorityExpiry, this.now());
    if (!v.ok) throw new AppError(v.error, v.message, 422);
    const driver: Driver = {
      id: randomUUID(), cooperativeId: coopId, fullName: app.fullName, mobile: app.mobile, licenseNumber: app.licenseNumber,
      kyc: {
        status: 'PENDING', franchiseNumber: app.franchiseNumber, provisionalAuthorityNumber: app.provisionalAuthorityNumber,
        provisionalAuthorityExpiry: app.provisionalAuthorityExpiry,
      },
      isLive: false,
    };
    await this.repos.drivers.save(driver);
    await this.ltfrb.requestCheck({
      driverId: driver.id, franchiseNumber: app.franchiseNumber,
      provisionalAuthorityNumber: app.provisionalAuthorityNumber, plateNumber: app.plateNumber,
    });
    return driver;
  }

  /** LTFRB callback. Rejects anything without a valid HMAC signature. */
  async handleWebhook(rawBody: string, signature: string | undefined): Promise<Driver> {
    const expected = Buffer.from(signLtfrbPayload(rawBody, this.webhookSecret), 'hex');
    const given = Buffer.from(signature ?? '', 'hex');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new AppError('BAD_SIGNATURE', 'Invalid signature', 401);
    let payload: LtfrbWebhookPayload;
    try {
      payload = JSON.parse(rawBody) as LtfrbWebhookPayload;
    } catch {
      throw new AppError('BAD_PAYLOAD', 'Invalid JSON');
    }
    const driver = await this.repos.drivers.get(payload.driverId);
    if (!driver) throw notFound('Driver');
    if (driver.kyc.status !== 'PENDING') return driver; // idempotent on retries
    driver.kyc = {
      ...driver.kyc,
      status: payload.result === 'VALID' ? 'VERIFIED' : 'REJECTED',
      checkedAt: this.now().toISOString(),
      rejectionReason: payload.result === 'VALID' ? undefined : (payload.reason ?? 'Rejected by LTFRB'),
    };
    return this.repos.drivers.save(driver);
  }

  async goLive(driverId: string, coopId: string): Promise<Driver> {
    const d = await this.repos.drivers.get(driverId);
    if (!d || d.cooperativeId !== coopId) throw notFound('Driver');
    const r = canGoLive(d, this.now());
    if (!r.ok) throw new AppError(r.error, r.message, 409);
    return this.repos.drivers.save({ ...d, isLive: true });
  }

  async get(driverId: string, coopId: string): Promise<Driver> {
    const d = await this.repos.drivers.get(driverId);
    if (!d || d.cooperativeId !== coopId) throw notFound('Driver');
    return d;
  }
}
