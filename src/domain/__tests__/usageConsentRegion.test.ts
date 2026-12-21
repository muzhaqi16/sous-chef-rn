import { usageConsentRequiresOptIn } from '#domain/usageConsentRegion';

describe('usageConsentRequiresOptIn', () => {
  it.each([
    ['DE', 'America/New_York'],
    ['GB', 'America/New_York'],
    ['NO', 'America/New_York'],
    ['DE', null],
    ['US', 'Europe/Paris'],
    ['US', 'Atlantic/Canary'],
    ['US', 'Asia/Nicosia'],
    ['US', 'Indian/Reunion'],
    [null, 'Europe/Tirane'],
  ])('asks a device in region %s at %s', (region, timezone) => {
    expect(usageConsentRequiresOptIn({ region, timezone })).toBe(true);
  });

  it.each([
    ['US', 'America/Chicago'],
    ['MX', 'America/Mexico_City'],
    ['US', null],
    [null, 'America/Chicago'],
  ])('does not ask a device in region %s at %s', (region, timezone) => {
    expect(usageConsentRequiresOptIn({ region, timezone })).toBe(false);
  });

  it('asks a device that can say neither', () => {
    expect(usageConsentRequiresOptIn({ region: null, timezone: null })).toBe(
      true,
    );
  });
});
