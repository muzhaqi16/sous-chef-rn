import { feedEngine } from '#apollo/feed/feedEngine';
import { PANTRY_ITEM_TABLE } from '#entities/pantryItem/pantryRows.generated';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { heldRow } from '#replica/useRow';

/**
 * A unit refusal means the stack's ranked units are out of date, so its pantry
 * is read again. The refusal carries no list of units that WOULD work; the
 * stack's row does.
 */
export function rereadRankedUnits(pantryItemId: string): void {
  const pantryId = heldRow(PANTRY_ITEM_TABLE, pantryItemId)?.pantryId;
  if (pantryId) feedEngine.refresh(SyncScopeKind.Pantry, pantryId);
}
