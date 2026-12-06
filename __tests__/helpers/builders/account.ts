/** The signed-in person's account, in the app's terms. */
import type { ReadingSystem } from '#domain/measure';
import { UnitSystem } from '#graphql/generated/schemaTypes';
import { writeUnitSystemSettings } from '../fixtures/userSettingsFixtures';
import type { Seed } from './seed';

export interface AccountSeed {
  /** The system the person reads amounts in; metric unless stated. */
  readsIn?: ReadingSystem;
}

export const anAccount = ({ readsIn = 'METRIC' }: AccountSeed = {}): Seed => ({
  land() {
    const system =
      readsIn === 'IMPERIAL' ? UnitSystem.Imperial : UnitSystem.Metric;
    writeUnitSystemSettings(system, system);
  },
});
