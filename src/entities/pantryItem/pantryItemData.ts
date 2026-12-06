import { useRow } from '#replica/useRow';
import type { PantryItem, PantryItemBatch } from './domain/pantryItem';
import {
  PANTRY_ITEM_BATCH_TABLE,
  PANTRY_ITEM_TABLE,
  type PantryItemBatchRow,
  type PantryItemRow,
} from './pantryRows.generated';

const toPantryItem = (row: PantryItemRow): PantryItem => row;

const toPantryItemBatch = (row: PantryItemBatchRow): PantryItemBatch => row;

/** A pantry item the device holds, live; null until it holds all of it. */
export function usePantryItem(id: string | null): PantryItem | null {
  const row = useRow(PANTRY_ITEM_TABLE, id);
  return row ? toPantryItem(row) : null;
}

/** A batch the device holds, live; null until it holds all of it. */
export function usePantryItemBatch(id: string | null): PantryItemBatch | null {
  const row = useRow(PANTRY_ITEM_BATCH_TABLE, id);
  return row ? toPantryItemBatch(row) : null;
}
