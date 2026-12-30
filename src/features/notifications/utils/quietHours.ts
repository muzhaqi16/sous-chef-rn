/**
 * The server holds a push until the window ends in the account's CONFIGURED
 * IANA zone, so the client reads the window in that zone, not the device's:
 * a traveller would otherwise see the two disagree.
 */

interface QuietHoursConfig {
  isQuietHoursEnabled: boolean;
  quietHoursStart: string | null; // "HH:mm"
  quietHoursEnd: string | null; // "HH:mm"
  quietHoursTimezone: string | null; // IANA, e.g. "America/New_York"
}

/**
 * Minutes-since-midnight for `now` rendered in `timezone`. Falls back to the
 * device's local time when the timezone is missing or not recognized by Intl
 * (kept in a plain function so the try-catch never sits in a hook/component body).
 */
export function minutesSinceMidnightInTimezone(
  now: Date,
  timezone: string | null | undefined,
): number {
  if (timezone) {
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).formatToParts(now);
      const hour = Number(parts.find(p => p.type === 'hour')?.value);
      const minute = Number(parts.find(p => p.type === 'minute')?.value);
      if (!Number.isNaN(hour) && !Number.isNaN(minute)) {
        // `hour12: false` renders midnight as "24" in some engines — normalize.
        return (hour % 24) * 60 + minute;
      }
    } catch {
      // Unknown/unsupported timezone → device-local fallback below.
    }
  }
  return now.getHours() * 60 + now.getMinutes();
}

/**
 * Whether `now` falls inside the configured quiet-hours window, evaluated in the
 * user's `quietHoursTimezone`. Handles windows that cross midnight
 * (e.g. 22:00 → 08:00).
 */
export function computeIsQuietTime(
  config: QuietHoursConfig,
  now: Date = new Date(),
): boolean {
  if (
    !config.isQuietHoursEnabled ||
    !config.quietHoursStart ||
    !config.quietHoursEnd
  ) {
    return false;
  }

  const current = minutesSinceMidnightInTimezone(
    now,
    config.quietHoursTimezone,
  );

  const [startHour, startMin] = config.quietHoursStart.split(':').map(Number);
  const [endHour, endMin] = config.quietHoursEnd.split(':').map(Number);
  // A stored value that is not `HH:MM` cannot place the window, so no hour is
  // quiet — the same answer the arithmetic gave, without going through NaN.
  if (
    startHour === undefined ||
    startMin === undefined ||
    endHour === undefined ||
    endMin === undefined
  ) {
    return false;
  }
  const startTime = startHour * 60 + startMin;
  const endTime = endHour * 60 + endMin;

  return startTime > endTime
    ? current >= startTime || current <= endTime // crosses midnight
    : current >= startTime && current <= endTime;
}
