import type { Driver } from '../models.ts';
import { err, ok, type Result } from '../result.ts';

// Format checks only. Authenticity is decided by LTFRB (via the webhook).
// PLACEHOLDER patterns: confirm the exact LTFRB case / PA number formats.
const FRANCHISE_RE = /^[A-Z0-9][A-Z0-9-]{4,29}$/;
const PA_RE = /^[A-Z0-9][A-Z0-9-]{4,29}$/;

export type KycInputError = 'INVALID_FRANCHISE_NUMBER' | 'INVALID_PA_NUMBER' | 'PA_EXPIRED';

export function validateKycInput(
  franchiseNumber: string,
  paNumber: string,
  paExpiry: string,
  today: Date,
): Result<true, KycInputError> {
  if (!FRANCHISE_RE.test(franchiseNumber)) return err('INVALID_FRANCHISE_NUMBER', 'Franchise number format is not valid');
  if (!PA_RE.test(paNumber)) return err('INVALID_PA_NUMBER', 'Provisional authority number format is not valid');
  const exp = new Date(paExpiry);
  if (Number.isNaN(exp.getTime()) || exp <= today) return err('PA_EXPIRED', 'Provisional authority is expired or has no valid expiry date');
  return ok(true);
}

export type GoLiveError = 'KYC_NOT_VERIFIED' | 'PA_EXPIRED';

/** Fail closed: anything other than VERIFIED with an unexpired PA blocks going Live. */
export function canGoLive(driver: Driver, today: Date): Result<true, GoLiveError> {
  if (driver.kyc.status !== 'VERIFIED') return err('KYC_NOT_VERIFIED', 'Driver has not passed LTFRB validation');
  if (new Date(driver.kyc.provisionalAuthorityExpiry) <= today) return err('PA_EXPIRED', 'Provisional authority has expired');
  return ok(true);
}
