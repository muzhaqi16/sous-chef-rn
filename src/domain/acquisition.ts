import { requirePlatform } from '#platform/install';
import type { InstallReferral } from '#platform/ports';
import type { AcquisitionInput } from '#graphql/generated/schemaTypes';
import { useStore } from '#store';
import { isSignedIn } from '#store/slices/authSlice';
import {
  useInstallReferralStore,
  type Acquisition,
  type InstallJoin,
} from '#store/installReferralStore';
import { Telemetry } from '#services/telemetry';

/** Each tag's cap; the API caps `RegisterInput.acquisition` the same. */
export const TAG_MAX_LENGTH = 64;
/** An install begun longer ago is an update reading its old referral. */
export const FRESH_INSTALL_MS = 7 * 24 * 60 * 60 * 1000;

// The values a metric label may carry: any other tag is `other`, so a link
// nobody planned cannot mint a series. Shared with souschef.dev and the API.
const SOURCE_LABELS: ReadonlySet<string> = new Set([
  'organic',
  'souschef.dev',
  'invite',
  'share',
  'reddit',
  'tiktok',
  'instagram',
  'youtube',
  'facebook',
  'x',
  'producthunt',
  'hackernews',
  'email',
]);
const MEDIUM_LABELS: ReadonlySet<string> = new Set([
  'organic',
  'website',
  'social',
  'referral',
  'email',
  'join-home',
  'join-list',
  'email-invite',
  'recipe',
]);

/** Play's own tags on an install no campaign link led to. */
const PLAY_ORGANIC_SOURCE = 'google-play';

const decoded = (text: string): string | null => {
  try {
    return decodeURIComponent(text.replace(/\+/g, ' '));
  } catch {
    return null;
  }
};

/** The referrer's pairs, first of each key; a malformed escape drops its pair. */
function pairsOf(referrer: string): Map<string, string> {
  const pairs = new Map<string, string>();
  for (const part of referrer.split('&')) {
    const at = part.indexOf('=');
    const key = at > 0 ? decoded(part.slice(0, at)) : null;
    const value = key === null ? null : decoded(part.slice(at + 1));
    if (key !== null && value !== null && !pairs.has(key)) {
      pairs.set(key, value);
    }
  }
  return pairs;
}

// Cut by code points, as the API cuts, so a cut never splits a character.
const capped = (value: string | undefined): string | null => {
  const trimmed = value?.trim() ?? '';
  return trimmed ? Array.from(trimmed).slice(0, TAG_MAX_LENGTH).join('') : null;
};

const tagOf = (pairs: Map<string, string>, key: string): string | null =>
  capped(pairs.get(key))?.toLowerCase() ?? null;

function joinTypeOf(medium: string | null): InstallJoin['type'] | null {
  if (medium === 'join-home') return 'join_home';
  if (medium === 'join-list') return 'join_list';
  return null;
}

/**
 * Where a referrer says the install came from, and the join an invite link
 * carried. The join code keeps its case: the API matches it exactly.
 */
export function readReferrer(referrer: string): {
  acquisition: Acquisition | null;
  join: InstallJoin | null;
} {
  const pairs = pairsOf(referrer);
  const source = tagOf(pairs, 'utm_source');
  if (!source) return { acquisition: null, join: null };
  const medium = tagOf(pairs, 'utm_medium');
  const type = source === 'invite' ? joinTypeOf(medium) : null;
  const code = capped(pairs.get('utm_content'));
  return {
    acquisition: { source, medium, campaign: tagOf(pairs, 'utm_campaign') },
    join: type && code ? { type, code } : null,
  };
}

/** Where this install came from, for the account a registration creates. */
export function registrationAcquisition(): AcquisitionInput | null {
  return useInstallReferralStore.getState().acquisition;
}

/** The bounded `acq_source` label; `none` when the install's source is unknown. */
export function sourceLabel(acquisition: Acquisition | null): string {
  if (!acquisition) return 'none';
  if (acquisition.source === PLAY_ORGANIC_SOURCE) return 'organic';
  return SOURCE_LABELS.has(acquisition.source) ? acquisition.source : 'other';
}

/** The bounded `acq_medium` label; `none` when the link named none. */
export function mediumLabel(acquisition: Acquisition | null): string {
  const medium = acquisition?.medium;
  if (!medium) return 'none';
  return MEDIUM_LABELS.has(medium) ? medium : 'other';
}

const isFresh = ({ installBeganAt }: InstallReferral, now: number) =>
  installBeganAt > 0 && now - installBeganAt <= FRESH_INSTALL_MS;

async function recordInstallReferral(): Promise<void> {
  const now = Date.now();
  const referral = await requirePlatform('installReferrer')
    .read()
    .catch(() => null);
  const store = useInstallReferralStore.getState();
  if (!referral || !isFresh(referral, now)) {
    store.recordReferral(null, null);
    return;
  }
  const { acquisition, join } = readReferrer(referral.referrer);
  // A join waits for a first sign-in; an account already here is an update's.
  const signedIn = isSignedIn(useStore.getState());
  store.recordReferral(acquisition, signedIn ? null : join);
  Telemetry.trackEvent('install_attributed', {
    acq_source: sourceLabel(acquisition),
    acq_medium: mediumLabel(acquisition),
  });
}

let reading: Promise<void> | null = null;

/**
 * Reads the store's install referrer once per install, as the app starts; a
 * later launch does nothing, and a call while one reads joins it. Waits for the
 * stored referral, which an unread one would overwrite.
 */
export function startInstallReferral(): Promise<void> {
  const { persist } = useInstallReferralStore;
  if (!persist.hasHydrated()) {
    return new Promise(resolve => {
      const stop = persist.onFinishHydration(() => {
        stop();
        void startInstallReferral().then(resolve);
      });
    });
  }
  if (useInstallReferralStore.getState().checked) return Promise.resolve();
  reading ??= recordInstallReferral().then(() => {
    reading = null;
  });
  return reading;
}
