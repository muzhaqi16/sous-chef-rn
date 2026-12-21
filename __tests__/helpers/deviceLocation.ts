/**
 * Puts the device somewhere: the region in its locale and its timezone, as
 * `Intl` reports them; null for a device that can say neither. The file's
 * `jest.restoreAllMocks()` takes it back.
 */
export function deviceAt(
  place: { locale: string; timeZone: string } | null,
): void {
  jest.spyOn(Intl, 'DateTimeFormat').mockImplementation(
    () =>
      ({
        resolvedOptions: () => {
          if (place === null) throw new Error('no Intl data');
          return place as Intl.ResolvedDateTimeFormatOptions;
        },
      } as Intl.DateTimeFormat),
  );
}

export const IN_GERMANY = { locale: 'de-DE', timeZone: 'Europe/Berlin' };
export const IN_CHICAGO = { locale: 'en-US', timeZone: 'America/Chicago' };
