/**
 * Pantries, their items and batches in the app's terms. A test states only
 * what it turns on; a batch starts sealed, and every other field is the
 * server's, completed from the SDL.
 */
import { landListSeed } from '../apolloMockProvider';
import { landPantry } from '../fixtures/pantryFixtures';
import type { Seed } from './seed';

export interface PantryItemBatchSeed {
  id: string;
  quantity?: number;
  expiresOn?: string | null;
  isOpened?: boolean;
}

export interface PantryItemSeed {
  id: string;
  name?: string;
  quantity?: number;
  batches?: readonly PantryItemBatchSeed[];
}

export interface PantrySeed {
  id: string;
  name?: string;
  homeId?: string;
  items?: readonly PantryItemSeed[];
}

export const aPantryItemBatch = (
  batch: PantryItemBatchSeed,
): PantryItemBatchSeed => batch;

export const aPantryItem = (item: PantryItemSeed): PantryItemSeed => item;

/** A pantry the device holds whole, with its items and their batches. */
export const aPantry = ({
  id,
  name,
  homeId,
  items = [],
}: PantrySeed): Seed => ({
  land() {
    landPantry({
      id,
      name,
      homeId,
      items: items.map(item => ({
        id: item.id,
        itemName: item.name,
        quantity: item.quantity,
      })),
    });
    landListSeed(
      items.flatMap(item =>
        (item.batches ?? []).map(batch => ({
          __typename: 'PantryItemBatch',
          pantryItemId: item.id,
          isOpened: false,
          ...batch,
        })),
      ),
    );
  },
});
