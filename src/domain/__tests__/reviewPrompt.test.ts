import { DAYS_BETWEEN_REQUESTS, isDueForReview } from '#domain/reviewPrompt';

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 9, 28, 12);
const THREE_DAYS = ['2026-10-20', '2026-10-24', '2026-10-28'];

const pacing = (over: Partial<Parameters<typeof isDueForReview>[0]> = {}) => ({
  activeDays: THREE_DAYS,
  lastRequestedAt: null,
  lastRequestedVersion: null,
  ...over,
});

describe('isDueForReview', () => {
  const at = { now: NOW, version: '4.8.7' };

  it('asks a user on their third day who was never asked', () => {
    expect(isDueForReview(pacing(), at)).toBe(true);
  });

  it('waits for three days of use', () => {
    expect(
      isDueForReview(pacing({ activeDays: THREE_DAYS.slice(1) }), at),
    ).toBe(false);
  });

  it('waits 120 days after a request', () => {
    const lastRequestedAt = NOW - 30 * DAY_MS;
    expect(
      isDueForReview(
        pacing({ lastRequestedAt, lastRequestedVersion: '4.8.6' }),
        at,
      ),
    ).toBe(false);
    expect(
      isDueForReview(
        pacing({
          lastRequestedAt: NOW - DAYS_BETWEEN_REQUESTS * DAY_MS,
          lastRequestedVersion: '4.8.6',
        }),
        at,
      ),
    ).toBe(true);
  });

  it('asks at most once per app version', () => {
    const lastRequestedAt = NOW - 200 * DAY_MS;
    expect(
      isDueForReview(
        pacing({ lastRequestedAt, lastRequestedVersion: '4.8.7' }),
        at,
      ),
    ).toBe(false);
  });
});
