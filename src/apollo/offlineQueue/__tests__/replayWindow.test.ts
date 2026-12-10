import { seedDevice } from '#/test-utils/builders/seed';
import { theReference } from '#/test-utils/builders/reference';
import { replayWindowMs } from '../replayWindow';

const DAY_MS = 24 * 60 * 60 * 1000;

describe('the replay window', () => {
  it('follows a shorter window the server states', () => {
    seedDevice(theReference({ limits: { replayWindowDays: 45 } }));

    expect(replayWindowMs()).toBe(45 * DAY_MS);
  });

  it('never outlives what this build allows, however long the server states', () => {
    seedDevice(theReference({ limits: { replayWindowDays: 365 } }));

    expect(replayWindowMs()).toBe(90 * DAY_MS);
  });

  it("keeps the build's limit until the reference data is held", () => {
    seedDevice();

    expect(replayWindowMs()).toBe(90 * DAY_MS);
  });
});
