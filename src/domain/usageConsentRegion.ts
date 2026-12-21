/** The EU, the rest of the EEA, and the UK, whose law keeps the GDPR. */
const GDPR_REGIONS: ReadonlySet<string> = new Set([
  'AT',
  'BE',
  'BG',
  'CY',
  'CZ',
  'DE',
  'DK',
  'EE',
  'ES',
  'FI',
  'FR',
  'GR',
  'HR',
  'HU',
  'IE',
  'IT',
  'LT',
  'LU',
  'LV',
  'MT',
  'NL',
  'PL',
  'PT',
  'RO',
  'SE',
  'SI',
  'SK',
  'IS',
  'LI',
  'NO',
  'GB',
]);

/** GDPR territories whose zone is not under `Europe/`. */
const GDPR_ZONES_OUTSIDE_EUROPE: ReadonlySet<string> = new Set([
  'Atlantic/Canary',
  'Atlantic/Madeira',
  'Atlantic/Azores',
  'Atlantic/Reykjavik',
  'Arctic/Longyearbyen',
  'Asia/Nicosia',
  'Asia/Famagusta',
  'Africa/Ceuta',
  'America/Guadeloupe',
  'America/Martinique',
  'America/Cayenne',
  'America/Marigot',
  'Indian/Reunion',
  'Indian/Mayotte',
]);

const isGdprZone = (timezone: string): boolean =>
  timezone.startsWith('Europe/') || GDPR_ZONES_OUTSIDE_EUROPE.has(timezone);

/** What a device says of where it is; null for what it cannot say. */
export interface DevicePlace {
  /** Null on Android once a language is picked in the app: it hides the phone's. */
  region: string | null;
  timezone: string | null;
}

/**
 * Whether a device there needs a yes before its usage data names it: its
 * region or its timezone points at a GDPR country, or it can say neither.
 */
export function usageConsentRequiresOptIn({
  region,
  timezone,
}: DevicePlace): boolean {
  if (region === null && timezone === null) return true;
  return (
    (region !== null && GDPR_REGIONS.has(region)) ||
    (timezone !== null && isGdprZone(timezone))
  );
}
