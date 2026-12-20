import {
  FRESH_INSTALL_MS,
  mediumLabel,
  readReferrer,
  sourceLabel,
  type Acquisition,
} from '#domain/acquisition';
import { requirePlatform } from '#platform/install';
import type { InstallReferral } from '#platform/ports';
import { signedInUserId, usageDataConsented } from '#store/accessors';
import {
  attributedUserId,
  beginAsking,
  installAcquisition,
  isReferralChecked,
  recordReferral,
} from '#store/installReferralAccessors';
import { installReferralHydrated } from '#store/installReferralStore';
import { Telemetry } from '#services/telemetry';
import { logger } from '#utils/environment';

/**
 * Where this install came from, for the account a registration creates: only
 * the install's first sign-up, and only with consent: it names the account, so
 * it has no anonymous form.
 */
export function registrationAcquisition(): Acquisition | null {
  if (attributedUserId() !== null || !usageDataConsented()) return null;
  return installAcquisition();
}

/** Where the signed-in account came from: the install's source, if it signed up here. */
export function accountAcquisition(): Acquisition | null {
  const userId = signedInUserId();
  return userId !== null && userId === attributedUserId()
    ? installAcquisition()
    : null;
}

const isFresh = ({ installBeganAt }: InstallReferral, firstAskedAt: number) =>
  installBeganAt > 0 && firstAskedAt - installBeganAt <= FRESH_INSTALL_MS;

/** Play's answer, or `unavailable` when it cannot answer now. */
async function askPlay(): Promise<InstallReferral | null | 'unavailable'> {
  try {
    return await requirePlatform('installReferrer').read();
  } catch {
    return 'unavailable';
  }
}

async function recordInstallReferral(): Promise<void> {
  const now = Date.now();
  const firstAskedAt = beginAsking(now);
  if (firstAskedAt === null) {
    recordReferral(null, null);
    return;
  }

  const referral = await askPlay();
  if (referral === 'unavailable') {
    if (now - firstAskedAt > FRESH_INSTALL_MS) recordReferral(null, null);
    return;
  }
  if (!referral || !isFresh(referral, firstAskedAt)) {
    recordReferral(null, null);
    return;
  }
  const { acquisition, join } = readReferrer(referral.referrer);
  recordReferral(acquisition, join);
  Telemetry.trackEvent('install_attributed', {
    acq_source: sourceLabel(acquisition),
    acq_medium: mediumLabel(acquisition),
  });
}

let reading: Promise<void> | null = null;

async function readOnce(): Promise<void> {
  const hydrated = await installReferralHydrated();
  // An unread store would be overwritten; the next launch tries again.
  if (!hydrated || isReferralChecked()) return;
  await recordInstallReferral();
}

/**
 * Reads the store's install referrer as the app starts, until one launch of
 * this install has its answer; a call while one reads joins it.
 */
export function startInstallReferral(): Promise<void> {
  reading ??= readOnce()
    .catch((error: unknown) => {
      logger.warn('Install referral not recorded', error);
    })
    .then(() => {
      reading = null;
    });
  return reading;
}
