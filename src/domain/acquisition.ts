/** Where an install came from, as its store link's campaign tags said. */
export interface Acquisition {
  source: string;
  medium: string | null;
  campaign: string | null;
}

/** A join an invite link carried through the store, for when the app shows. */
export interface InstallJoin {
  type: 'join_home' | 'join_list';
  code: string;
  landingListId?: string;
}

/** Each tag's cap; the API caps `RegisterInput.acquisition` the same. */
export const TAG_MAX_LENGTH = 64;
/**
 * An empty store opened this long after the install began is cleared data,
 * not a first launch; and a Play that cannot answer is asked for this long.
 */
export const FRESH_INSTALL_MS = 7 * 24 * 60 * 60 * 1000;

// The values a metric label may carry: any other tag is `other`, so a link
// nobody planned cannot mint a series. Shared with souschef.dev and the API.
export const SOURCE_LABELS = [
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
  'other',
  'none',
] satisfies readonly Lowercase<string>[];
export const MEDIUM_LABELS = [
  'organic',
  'website',
  'social',
  'referral',
  'email',
  'join-home',
  'join-list',
  'email-invite',
  'recipe',
  'other',
  'none',
] satisfies readonly Lowercase<string>[];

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

const labelIn = <Label extends string>(
  labels: readonly Label[],
  tag: string,
): Label | 'other' => labels.find(label => label === tag) ?? 'other';

/** The bounded `acq_source` label; `none` when the install's source is unknown. */
export function sourceLabel(
  acquisition: Acquisition | null,
): (typeof SOURCE_LABELS)[number] {
  if (!acquisition) return 'none';
  if (acquisition.source === PLAY_ORGANIC_SOURCE) return 'organic';
  return labelIn(SOURCE_LABELS, acquisition.source);
}

/** The bounded `acq_medium` label; `none` when the link named none. */
export function mediumLabel(
  acquisition: Acquisition | null,
): (typeof MEDIUM_LABELS)[number] {
  const medium = acquisition?.medium;
  return medium ? labelIn(MEDIUM_LABELS, medium) : 'none';
}
