import { heldReplica } from '#replica/heldReplica';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
  seedsLanded,
} from '../listRowSeed';

/** Something a test puts on the device before it renders. */
export interface Seed {
  land(): void;
}

let opened = false;

/** Opens the device's replica for this test, once; it goes after the test. */
export function openDevice(): void {
  if (opened || heldReplica()) return;
  openReplicaForSeeds();
  opened = true;
}

/**
 * Lands each seed in the device's replica, as the feed would land it; where a
 * scope stands is held as a launch holds it.
 */
export function seedDevice(...seeds: readonly Seed[]): void {
  openDevice();
  for (const seed of seeds) seed.land();
  seedsLanded();
}

/**
 * The device's replica is the launch's to open (`storeOpens: false`); it
 * goes after the test, as a seeded one does.
 */
export function openedByLaunch(): void {
  opened = true;
}

afterEach(() => {
  if (!opened) return;
  opened = false;
  dropReplicaForSeeds();
});
