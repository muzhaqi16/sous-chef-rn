import type { LogEntry } from './types';

/**
 * Strips a record of what ties it to a person, an install or another record,
 * for someone who has not consented: they are counted, never followed.
 */

// `id`, `item_id`, `failed_error_ids`, `itemId`: an id is the user's own until
// listed below, so a new property is anonymous by default.
const ID_KEY = /(?:^|_)ids?$|I[dD]s?$/;

/** Ids that are the same for every user. */
const PRODUCT_WIDE_ID_KEYS: ReadonlySet<string> = new Set([
  'tour_id',
  'feature_id',
]);

// Keys that may hold what a person typed or picked. The API's refusals quote
// the value refused, in their message and their extensions, whose `errorId`
// also names a server log line.
const USER_TEXT_KEYS: ReadonlySet<string> = new Set([
  'error_message',
  'error_extensions',
  'extensions',
  'validationErrors',
  'variables',
  'result',
  'additionalProperties',
  'imageUri',
]);

// cuid2, as the API mints ids; a digit is required, so no plain word matches.
const CUID2 =
  /(?<![A-Za-z0-9])(?=[a-z]+\d)[a-z][a-z0-9]{23,31}(?![A-Za-z0-9])/g;
const UUID =
  /(?<![A-Za-z0-9])[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}(?![A-Za-z0-9])/gi;

const anonymizeString = (value: string): string =>
  value.replace(UUID, '[ID]').replace(CUID2, '[ID]');

const isIdentifying = (key: string): boolean =>
  USER_TEXT_KEYS.has(key) ||
  (ID_KEY.test(key) && !PRODUCT_WIDE_ID_KEYS.has(key));

function anonymizeValue(value: unknown): unknown {
  if (typeof value === 'string') return anonymizeString(value);
  if (Array.isArray(value)) return value.map(anonymizeValue);
  if (value && typeof value === 'object') return anonymizeFields(value);
  return value;
}

const anonymizeFields = (fields: object): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(fields)
      .filter(([key]) => !isIdentifying(key))
      .map(([key, value]) => [key, anonymizeValue(value)]),
  );

/** A copy of `entry`, already scrubbed and so bounded in depth. */
export function anonymizeLogEntry(entry: LogEntry): LogEntry {
  const { extra, exception } = entry;
  return {
    ...entry,
    message: anonymizeString(entry.message),
    ...(extra && { extra: anonymizeFields(extra) }),
    ...(exception && {
      exception: {
        type: exception.type,
        message: anonymizeString(exception.message),
        ...(exception.stacktrace !== undefined && {
          stacktrace: anonymizeString(exception.stacktrace),
        }),
      },
    }),
  };
}
