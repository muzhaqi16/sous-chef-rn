import { zonedModules } from '#/test-utils/inZone';
import { toDateKey } from '#domain/dateKey';
import { daysInPantry } from '../timeInPantry';

/** A local time on a day of March 2026. */
const at = (day: number, hours: number, minutes = 0, seconds = 0) =>
  new Date(2026, 2, day, hours, minutes, seconds);

const { inZone, run } = zonedModules([require.resolve('../timeInPantry.ts')]);

beforeAll(run);

describe('daysInPantry', () => {
  it('counts a stack added late yesterday as a day old', () => {
    expect(daysInPantry(at(7, 23).toISOString(), toDateKey(at(8, 9)))).toBe(1);
  });

  it('counts a stack added earlier today as added today', () => {
    expect(
      daysInPantry(at(8, 0, 30).toISOString(), toDateKey(at(8, 23, 30))),
    ).toBe(0);
  });

  it('never counts below zero when the added time is ahead of the device clock', () => {
    const now = at(8, 23, 59, 45);
    const ahead = new Date(now.getTime() + 30_000).toISOString();

    expect(daysInPantry(ahead, toDateKey(now))).toBe(0);
  });

  it('says nothing for a stack with no added time', () => {
    expect(daysInPantry(null, toDateKey(at(8, 9)))).toBeNull();
  });

  // New York's clocks moved forward on 8 March 2026: the two midnights around
  // it are 47 hours apart.
  const acrossTheChange = inZone<number | null>(
    'America/New_York',
    `({ daysInPantry }) => {
      const added = new Date(2026, 2, 7, 12, 0).toISOString();
      const today = '2026-03-09';
      return daysInPantry(added, today);
    }`,
  );

  it('counts calendar days across a daylight-saving change', () => {
    expect(acrossTheChange()).toBe(2);
  });
});
