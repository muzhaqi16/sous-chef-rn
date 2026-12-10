/**
 * A catalog item as its edit form opens on it, with what the person saw of
 * it, and the direct edit's input, sent at the version that read saw.
 */
import { openSeen, see } from '#apollo/pendingWrites/seen';
import type { EditableItemSnapshot } from '#domain/items/suggestItemChanges';
import type {
  SuggestibleItemChangesInput,
  UpdateItemInput,
} from '#graphql/generated/schemaTypes';
import type { UnitIndex } from '#entities/unit/unitData';
import { heldEntry } from '#utils/heldEntry';
import type { UseItemForEdit_ItemFragment } from '../hooks/useItemForEdit.generated';

const nullableToUndefined = <T>(value: T | null | undefined): T | undefined =>
  value ?? undefined;

export function editableItemOf(
  item: UseItemForEdit_ItemFragment,
  units: UnitIndex,
): EditableItemSnapshot {
  const primaryBrand = item.brands[0]?.brand;
  const displayUnit = heldEntry(units, item.displayUnit);
  return {
    id: item.id,
    seen: see(item),
    canEdit: item.canEdit,
    canSuggest: item.canSuggest,
    name: item.name,
    description: nullableToUndefined(item.description),
    type: item.type,
    brandId: primaryBrand?.id,
    brandName: primaryBrand?.name,
    storageState: item.storageState,
    tags: item.tags,
    primaryUpc: nullableToUndefined(item.primaryUpc),
    shelfLifeDays: nullableToUndefined(item.shelfLifeDays),
    shelfLifeOpenedDays: nullableToUndefined(item.shelfLifeOpenedDays),
    netWeight: nullableToUndefined(item.netWeight),
    netWeightKind: nullableToUndefined(item.netWeightKind),
    displayUnitId: item.displayUnit?.id,
    displayUnitName: displayUnit?.name,
    baseDimension: nullableToUndefined(item.baseDimension),
    imageUrl: nullableToUndefined(item.imageUrl),
  };
}

/**
 * `changes` written straight to `item`, at the version its form opened on, so
 * an edit made since is refused; null for a token read of another item.
 */
export function itemUpdateInput(
  item: EditableItemSnapshot,
  changes: SuggestibleItemChangesInput,
): UpdateItemInput | null {
  const lock = openSeen(item.seen, item.id);
  return lock && { id: item.id, version: lock.version, ...changes };
}
