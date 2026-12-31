import {
  useLocalWrite,
  type WriteSettle,
} from '#apollo/pendingWrites/useLocalWrite';
import type {
  NewPantryItem,
  NewPantryItemPreview,
  NewStackAmount,
  NewStackItem,
  PantryAdd,
} from '#entities/pantryItem/domain/newPantryItem';
import { localIntakeRow } from '#entities/pantryItem/localIntake';
import { stockAmountInputOf } from '#entities/pantryItem/stockAmountInput';
import type { LocalPantryItem } from '#entities/pantryItem/writeLocalPantryItem';
import { firstNonBlank } from '#domain/firstNonBlank';
import { flexibleQuantityValue } from '#domain/stockAmount';
import type {
  CreatePantryItemInput,
  PantryItemSourceInput,
  PurchaseInfoInput,
  StockAmountInput,
  UnitRefInput,
} from '#graphql/generated/schemaTypes';
import { todayKey } from '#utils/dateUtils';
import { generateEntityId } from '#utils/generateEntityId';
import {
  bulkCreatePantryItemsWrite,
  createPantryItemWrite,
} from './localWrites';
import { PIECE_REF } from '#entities/unit/domain/unit';
import { measurementProfileInputOf } from '#entities/pantryItem/stockAmountInput';
import { unitPriceInputOf } from '#entities/currency/moneyInput';
import { packageSizeInputOf, unitNamedBy } from './stackInputs';

/** The API's cap on the stacks one request adds. */
export const STACKS_PER_ADD = 50;

/** The two ways an amount names its unit. */
interface MeasuredIn {
  readonly unit?: { readonly id: string } | null;
  readonly unitId?: string | null;
}

/**
 * A typed item goes under an id minted here, which the row names at once: the
 * server creates the item under it, or remembers it for the item it matched.
 */
const sourceOf = (item: NewStackItem): PantryItemSourceInput => {
  if (item.variation !== undefined) return { variationId: item.variation };
  if (item.inline === undefined) return { id: item.id };
  const { id, name, brand, category, barcode } = item.inline;
  return {
    inline: {
      id: firstNonBlank(id) ?? generateEntityId(),
      name,
      brandName: brand,
      category,
      ...(barcode && { upc: barcode }),
    },
  };
};

/** The unit an amount names; null where it names none. */
export const unitIdStatedIn = ({ measured }: NewStackAmount): string | null => {
  if (!measured) return null;
  const { unit = null, unitId = null }: MeasuredIn = measured;
  return unit?.id ?? unitId;
};

/**
 * What a create records, its unit stated. With none named, a whole count is
 * that many packages, which the server counts in the unit the item's stack is
 * counted in, as it did when the unit was optional; a fraction is pieces.
 */
function createAmountInputOf(amount: NewStackAmount): StockAmountInput {
  if (amount.packages) return stockAmountInputOf(amount, PIECE_REF);
  const { quantity } = amount.measured;
  const unitId = unitIdStatedIn(amount);
  if (unitId) return { measured: { value: quantity, unit: { id: unitId } } };
  const count = flexibleQuantityValue(quantity);
  return count !== null && Number.isInteger(count) && count > 0
    ? { packages: { count } }
    : { measured: { value: quantity, unit: PIECE_REF } };
}

/**
 * Packages naming no unit counted in pieces: beside a threshold or a cost,
 * stated per a piece, a unit the server picked might not convert to them.
 */
const countedInPieces = (amount: StockAmountInput): StockAmountInput =>
  amount.packages && !amount.packages.unit
    ? { packages: { ...amount.packages, unit: PIECE_REF } }
    : amount;

/** The create a stack's add sends, forced: a held stack of the product joins it. */
const createInputOf = ({
  item,
  amount,
  storage,
  purchase,
  expiresOn,
  tags,
  thresholds,
  netWeight,
  measurementProfile,
}: NewPantryItem): Omit<CreatePantryItemInput, 'id' | 'pantryId' | 'today'> => {
  const stated = createAmountInputOf(amount);
  const statesPerUnit =
    thresholds?.minQuantity != null ||
    thresholds?.restockQuantity != null ||
    purchase?.costPerUnit != null;
  const quantity = statesPerUnit ? countedInPieces(stated) : stated;
  // A cost and the thresholds are in the unit the amount lands in.
  const unit = unitNamedBy(quantity) ?? PIECE_REF;
  const inUnit = (value: number | null | undefined) =>
    value === null || value === undefined ? value : { value, unit };
  return {
    item: sourceOf(item),
    stockAmount: quantity,
    ...(storage && {
      storage: {
        storageState: storage.storageState,
        condition: storage.condition,
        storageLocation: storage.location,
        storageNotes: storage.storageNotes,
      },
    }),
    ...(purchase && { purchase: purchaseInputOf(purchase, unit) }),
    ...(expiresOn !== undefined && { expiresOn }),
    ...(tags && { tags: [...tags] }),
    ...(thresholds && {
      thresholds: {
        minQuantity: inUnit(thresholds.minQuantity),
        restockQuantity: inUnit(thresholds.restockQuantity),
      },
    }),
    ...(netWeight && { packageSize: packageSizeInputOf(netWeight) }),
    ...(measurementProfile && {
      measurementProfile: measurementProfileInputOf(measurementProfile),
    }),
    shouldForceAdd: true,
  };
};

const purchaseInputOf = (
  { costPerUnit, ...bought }: NonNullable<NewPantryItem['purchase']>,
  unit: UnitRefInput,
): PurchaseInfoInput => ({
  ...bought,
  ...(costPerUnit && { unitPrice: unitPriceInputOf(costPerUnit, unit) }),
});

/** What a stack's add sends, and the row it shows until the server answers. */
function intakeOf(
  id: string,
  pantryId: string,
  itemName: string,
  stack: NewPantryItem,
  preview: NewPantryItemPreview | undefined,
): { input: CreatePantryItemInput & { id: string }; row: LocalPantryItem } {
  const sent = createInputOf(stack);
  const local: Omit<LocalPantryItem, 'pantryId' | 'itemName'> | undefined =
    preview && { ...preview, tags: preview.tags && [...preview.tags] };
  return {
    input: { ...sent, id, pantryId, today: todayKey() },
    row: localIntakeRow(pantryId, itemName, sent, local),
  };
}

/**
 * The pantry's creates, sent forced under the ids minted for them: the server joins a
 * stack of the product it holds where the amount converts, else opens one.
 */
export function useSendPantryIntake(settle: WriteSettle) {
  const create = useLocalWrite(createPantryItemWrite, settle);
  const createMany = useLocalWrite(bulkCreatePantryItemsWrite, settle);

  const send = (
    id: string,
    pantryId: string,
    itemName: string,
    stack: NewPantryItem,
    preview: NewPantryItemPreview | undefined,
    settleNow: Partial<WriteSettle>,
  ) => {
    const { input, row } = intakeOf(id, pantryId, itemName, stack, preview);
    return create.send(
      { input },
      { row, now: new Date().toISOString() },
      { settle: settleNow },
    );
  };

  /** Several in one request, up to `STACKS_PER_ADD`, each settling by itself. */
  const sendMany = (pantryId: string, adds: readonly PantryAdd[]) => {
    const intakes = adds.map(({ id, name, stack, local }) =>
      intakeOf(id ?? generateEntityId(), pantryId, name, stack, local),
    );
    return createMany.send(
      { input: { items: intakes.map(({ input }) => input) } },
      {
        rows: intakes.map(({ input: { id }, row }) => ({ ...row, id })),
        now: new Date().toISOString(),
      },
    );
  };

  return { send, sendMany, sending: create.sending };
}
