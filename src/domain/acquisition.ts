import { requirePlatform } from '#platform/install';
import type { InstallReferral } from '#platform/ports';
import type { AcquisitionInput } from '#graphql/generated/schemaTypes';
import { useStore } from '#store';
import {
  installReferralHydrated,
  useInstallReferralStore,
  type Acquisition,
  type InstallJoin,
} from '#store/installReferralStore';
import { Telemetry } from '#services/telemetry';
import { logger } from '#utils/environment';

/** Each tag's cap; the API caps `RegisterInput.acquisition` the same. */
export const TAG_MAX_LENGTH = 64;
/**
 * An empty store opened this long after the install began is cleared data,
 * not a first launch; and a Play that cannot answer is asked for this long.
 */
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
/** Play's placeholder for a tag the link did not carry. */
const PLAY_NOT_SET = '(not set)';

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

function tagOf(pairs: Map<string, string>, key: string): string | null {
  const tag = capped(pairs.get(key))?.toLowerCase() ?? null;
  return tag === PLAY_NOT_SET ? null : tag;
}

function joinTypeOf(medium: string | null): InstallJoin['type'] | null {
  if (medium === 'join-home') return 'join_home';
  if (medium === 'join-list') return 'join_list';
  return null;
}

/**
 * Where a referrer says the install came from, and the join an invite link
 * carried, with the list a home join link names (`list`). The join code is no
 * tag: it keeps its case and length, as a tapped link's does, and the API
 * matches it exactly.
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
  const code = pairs.get('utm_content')?.trim() ?? '';
  const landingListId =
    type === 'join_home' ? pairs.get('list')?.trim() : undefined;
  return {
    acquisition: { source, medium, campaign: tagOf(pairs, 'utm_campaign') },
    join:
      type && code
        ? { type, code, ...(landingListId ? { landingListId } : {}) }
        : null,
  };
}

/**
 * Where this install came from, for the account a registration creates: only
 * the install's first sign-up, and never when usage data is declined.
 */
export function registrationAcquisition(): AcquisitionInput | null {
  const { acquisition, attributedUserId } = useInstallReferralStore.getState();
  if (attributedUserId !== null || useStore.getState().userConsent === false) {
    return null;
  }
  return acquisition;
}

/** The install's sign-up created this account, so its source labels it. */
export function attributeInstallTo(userId: string): void {
  useInstallReferralStore.getState().attributeTo(userId);
}

/** Where the signed-in account came from: the install's source, if it signed up here. */
export function accountAcquisition(): Acquisition | null {
  const { acquisition, attributedUserId } = useInstallReferralStore.getState();
  const userId = useStore.getState().user?.id;
  return userId !== undefined && userId === attributedUserId
    ? acquisition
    : null;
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
  const store = useInstallReferralStore.getState();
  const now = Date.now();
  const firstAskedAt = store.beginAsking(now);
  if (firstAskedAt === null) {
    store.recordReferral(null, null);
    return;
  }

  const referral = await askPlay();
  if (referral === 'unavailable') {
    if (now - firstAskedAt > FRESH_INSTALL_MS) store.recordReferral(null, null);
    return;
  }
  if (!referral || !isFresh(referral, firstAskedAt)) {
    store.recordReferral(null, null);
    return;
  }
  const { acquisition, join } = readReferrer(referral.referrer);
  store.recordReferral(acquisition, join);
  Telemetry.trackEvent('install_attributed', {
    acq_source: sourceLabel(acquisition),
    acq_medium: mediumLabel(acquisition),
  });
}

let reading: Promise<void> | null = null;

async function readOnce(): Promise<void> {
  const hydrated = await installReferralHydrated();
  // An unread store would be overwritten; the next launch tries again.
  if (!hydrated || useInstallReferralStore.getState().checked) return;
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
