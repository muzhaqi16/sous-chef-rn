import { heldReplica } from '#replica/heldReplica';
import { dropReplicaForSeeds, openReplicaForSeeds } from '../listRowSeed';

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

/** Lands each seed in the device's replica, as the feed would land it. */
export function seedDevice(...seeds: readonly Seed[]): void {
  openDevice();
  for (const seed of seeds) seed.land();
}

afterEach(() => {
  if (!opened) return;
  opened = false;
  dropReplicaForSeeds();
});
