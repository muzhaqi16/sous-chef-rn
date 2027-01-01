/**
 * The pantry's latest writes: each takes ids and values, and states as its
 * lock the version of the stack the device holds as it sends.
 */
import type { ApolloCache } from '@apollo/client';
import { useApolloClient } from '@apollo/client/react';
import { eq } from 'drizzle-orm';
import { sameValue } from '#apollo/pendingWrites/conflictRead';
import { feedEngine } from '#apollo/feed/feedEngine';
import {
  useLocalWrite,
  type WriteSettle,
} from '#apollo/pendingWrites/useLocalWrite';
import { UnreadVersionError } from '#apollo/utils/entityWriteChain';
import {
  settleMutation,
  type Settled,
  type SettleOptions,
} from '#apollo/utils/settleMutation';
import { localBrand } from '#entities/brand/localBrand';
import { STORAGE_LOCATION_TABLE } from '#entities/home/homeRows.generated';
import type {
  PantryItemChanges,
  PickedName,
} from '#entities/pantryItem/domain/pantryItem';
import {
  PANTRY_ITEM_BATCH_TABLE,
  PANTRY_ITEM_TABLE,
  PANTRY_TABLE,
  pantryItemBatchRows,
  type PantryItemFields,
  type PantryItemRow,
} from '#entities/pantryItem/pantryRows.generated';
import { localStorageLocation } from '#entities/storageLocation/localStorageLocation';
import { figureIn, unitIndexIn } from '#entities/unit/unitData';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import { serverRowOf } from '#replica/serverState';
import { ChangePantryItemItemDocument } from '#features/pantry/hooks/mutations/useMovePantryItem.generated';
import type { PackageSizeCorrectionInput } from '#features/pantry/types';
import type {
  InventoryThresholdsInput,
  QuantityInput,
  StorageDetailsInput,
  UnitRefInput,
  UpdatePantryItemInput,
  WastePantryItemBatchInput,
} from '#graphql/generated/schemaTypes';
import { useTranslation } from '#i18n';
import { heldRow } from '#replica/useRow';
import { BatchStatus } from '#graphql/generated/schemaTypes';
import { firstNonBlank } from '#domain/firstNonBlank';
import { usesWithoutAccount } from '#store/accessors';
import { appliedPayload } from '#apollo/utils/mutationPayload';
import { presentFailure } from '#services/presentFailure';
import { stackAmountIn } from '#entities/pantryItem/domain/stackAmount';
import { findHeldPantryItemDuplicate } from '#entities/pantryItem/pantryItemData';
import { stackMeasureOf } from '#entities/pantryItem/stackMeasure';
import { statedCountOf } from '#entities/pantryItem/countInput';
import {
  COUNT_REASON,
  type FoundStock,
  type StockCount,
} from '#entities/pantryItem/domain/stockCount';
import {
  packageSizeAt,
  resizedStock,
} from '#entities/pantryItem/restatedPackages';
import { quantityIn } from '#entities/unit/domain/conversion';
import { unnamedUnit } from '#apollo/utils/unnamedUnit';
import { unitRefInputOf } from '#entities/unit/unitRefInput';
import {
  adjustPantryItemQuantityWrite,
  changePantryItemItemWrite,
  correctPantryItemPackageSizeWrite,
  markPantryAsDefaultWrite,
  wastePantryItemBatchWrite,
  type WasteBatchInputs,
  updatePantryItemWrite,
  updatePantryWrite,
  type DatesBeforeFreeze,
  type SetStockInputs,
} from './localWrites';
import type { Typename } from '#apollo/utils/entityKey';

/** A write on a stack the device holds no version of: it fails unsent. */
const unread = (
  settle: SettleOptions,
  typename: Typename = 'PantryItem',
): Promise<Settled<unknown>> =>
  settleMutation(
    () => Promise.reject(new UnreadVersionError(typename)),
    settle,
  );

/** The unit a held stack's own amount is in, as a write states it. */
const trackingUnitOf = (stack: PantryItemRow) =>
  unitRefInputOf(stack.trackingUnit);

/** Whether the held units say what `size` is in the unit `unitId`. */
const convertsTo = (size: StatedSize, unitId: string | undefined): boolean =>
  unitId !== undefined &&
  quantityIn(
    { quantity: size.value, unitId: size.unitId },
    unitId,
    unitIndexIn(heldReplica()),
  ) !== null;

/** Whether a stack can come in packages of `size`, by what the device holds. */
const takesSize = (stack: PantryItemRow, size: StatedSize): boolean =>
  resizedStock(stack, size, unitIndexIn(heldReplica())) !== null;

/** A count as it is recorded, extra stock in it going where `found` says. */
interface CountToRecord {
  readonly count: StockCount;
  readonly found: FoundStock;
  /** Why, where the person says; a count needs no reason. */
  readonly note?: string;
}

/** Counts a stack: what it holds, set absolutely. */
export function useCountPantryItem() {
  const { t } = useTranslation('pantry');
  const settle: WriteSettle = { fallback: t('stockCount.failed') };
  const { document } = adjustPantryItemQuantityWrite;
  const adjust = useLocalWrite(adjustPantryItemQuantityWrite, settle);

  const countStock = (
    id: string,
    { count, found, note }: CountToRecord,
  ): Promise<Settled<unknown>> => {
    const stack = heldRow(PANTRY_ITEM_TABLE, id);
    if (!stack) return unread({ ...settle, document });
    const stated = statedCountOf(id, count, found);
    if (!stated) return unnamedUnit({ ...settle, document });
    const inputs: SetStockInputs = {
      now: new Date().toISOString(),
      ...stated.rows,
    };
    return adjust.send(
      {
        input: {
          id,
          ...stated.input,
          reason: firstNonBlank(note) ?? COUNT_REASON,
          version: stack.version,
        },
      },
      inputs,
    );
  };

  return { countStock };
}

/**
 * Corrects what a package holds. A measure restates one batch's size: the same
 * fraction remains, so the remaining weight scales. A count is what the stack
 * is used by. The first of either is the stack's own, which corrects nothing.
 */
export function useCorrectPackageSize() {
  const { t } = useTranslation('pantry');
  const settle: WriteSettle = {
    fallback: t('errors.correctWeightFailed'),
    present: 'none',
  };
  const correct = useLocalWrite(correctPantryItemPackageSizeWrite, settle);
  const update = useLocalWrite(updatePantryItemWrite, settle);

  const refusalOf = ({ status, failure }: Settled<unknown>) =>
    status === 'failed' ? failure?.body ?? settle.fallback : null;

  /** Resolves null once it stands, else why it was refused, for its field. */
  const correctPackageSize = async (
    pantryItemId: string,
    batchId: string,
    { amount, unitId, unitType, reason }: PackageSizeCorrectionInput,
  ): Promise<string | null> => {
    const stack = heldRow(PANTRY_ITEM_TABLE, pantryItemId);
    if (!stack) {
      return refusalOf(
        await unread({
          ...settle,
          document: correctPantryItemPackageSizeWrite.document,
        }),
      );
    }

    const stateFirst = async (
      input: FieldsInput,
      fields: Partial<PantryItemRow>,
    ) =>
      refusalOf(
        await update.send(
          { input: { ...input, id: pantryItemId, version: stack.version } },
          {
            entity: { __typename: 'PantryItem', id: pantryItemId },
            fields,
          },
        ),
      );
    if (unitType === 'COUNT' && stack.portionUnitId !== unitId) {
      return stateFirst(
        {
          measurementProfile: {
            portionUnit: { id: unitId },
            portionsPerTrackingUnit: amount,
          },
        },
        { portionUnitId: unitId, portionsPerTrackingUnit: amount },
      );
    }

    const size = { value: amount, unitId };
    const held =
      stack.packageSize ??
      heldRow(PANTRY_ITEM_BATCH_TABLE, batchId)?.packageSize;
    // The server refuses a size of another kind; with no account the phone does.
    if (
      unitType !== 'COUNT' &&
      usesWithoutAccount() &&
      !(held ? convertsTo(size, held.unitId) : takesSize(stack, size))
    ) {
      return t('errors.field.packageSize');
    }
    if (unitType !== 'COUNT' && !held) {
      return stateFirst(
        { packageSize: { value: amount, unit: { id: unitId } } },
        { packageSize: packageSizeAt(size) },
      );
    }
    return refusalOf(
      await correct.send(
        {
          input: {
            batchId,
            correction:
              unitType === 'COUNT'
                ? { portionsPerTrackingUnit: amount }
                : { packageSize: { value: amount, unit: { id: unitId } } },
            reason,
            version: stack.version,
          },
        },
        {
          pantryItemId,
          ...(unitType === 'COUNT' ? { portions: amount } : { size }),
        },
      ),
    );
  };

  return { correctPackageSize };
}

type FieldsInput = Omit<UpdatePantryItemInput, 'id' | 'version'>;

/** A package size, in the held unit it is stated in. */
interface StatedSize {
  value: number;
  unitId: string;
}

const refTo = ({ id, name }: PickedName) => (id ? { id } : { name });

/**
 * The package size an edit sends: null clears it, as a unit cleared alone does.
 * A figure goes in the unit typed, else the stack's own; null where neither is
 * held, and undefined where the edit leaves the size alone.
 */
function packageSizeOf(
  { netWeight, netWeightUnitId }: PantryItemChanges,
  stack: PantryItemRow,
): StatedSize | null | undefined {
  if (netWeight === undefined) {
    return netWeightUnitId === null ? null : undefined;
  }
  if (netWeight === null) return null;
  const unitId = firstNonBlank(netWeightUnitId, stack.packageSize?.unit.id);
  return unitId ? { value: netWeight, unitId } : null;
}

/** How and where a stack is kept, as a write states it; null where that is left alone. */
export function storageInputOf(
  changes: PantryItemChanges,
): StorageDetailsInput | null {
  const storage: StorageDetailsInput = {};
  if (changes.storageState) storage.storageState = changes.storageState;
  if (changes.condition) storage.condition = changes.condition;
  if (changes.location !== undefined) {
    storage.storageLocation = changes.location && refTo(changes.location);
  }
  if (changes.storageNotes !== undefined) {
    storage.storageNotes = changes.storageNotes;
  }
  return Object.keys(storage).length > 0 ? storage : null;
}

/** How and where a stack shows it is kept until the server answers. */
export const storageFieldsOf = ({
  storageState,
  condition,
  storageNotes,
  location,
}: PantryItemChanges): Partial<PantryItemFields> => ({
  ...(storageState && { storageState }),
  ...(condition && { condition }),
  ...(storageNotes !== undefined && { storageNotes }),
  // A typed name shows under an id of its own until the server finds or
  // creates it.
  ...(location !== undefined && {
    storageLocation:
      location &&
      localStorageLocation(
        location.id ? heldRow(STORAGE_LOCATION_TABLE, location.id) : null,
        location.name,
      ),
  }),
});

/** The input a change sends: empty when it changes nothing. */
function fieldsInputOf(
  changes: PantryItemChanges,
  size: StatedSize | null | undefined,
  tracking: UnitRefInput | null,
): FieldsInput {
  const input: FieldsInput = {};
  if (changes.name !== undefined) input.itemName = changes.name;
  const storage = storageInputOf(changes);
  if (storage) input.storage = storage;
  if (changes.expiresOn !== undefined) input.expiresOn = changes.expiresOn;
  if (changes.tags) input.tags = [...changes.tags];
  const levelUnit = changes.levelUnitId
    ? { id: changes.levelUnitId }
    : tracking;
  const levelInput = (value: number | null): QuantityInput | null =>
    value === null || !levelUnit ? null : { value, unit: levelUnit };
  const thresholds: InventoryThresholdsInput = {};
  if (changes.minQuantity !== undefined) {
    thresholds.minQuantity = levelInput(changes.minQuantity);
    // The API notifies of a stack at its minimum only once this is on.
    input.isLowStockAlertEnabled = changes.minQuantity !== null;
  }
  if (changes.restockQuantity !== undefined) {
    thresholds.restockQuantity = levelInput(changes.restockQuantity);
  }
  if (Object.keys(thresholds).length > 0) input.thresholds = thresholds;
  if (size !== undefined) {
    input.packageSize = size && {
      value: size.value,
      unit: { id: size.unitId },
    };
  }
  if (changes.brand !== undefined) {
    input.brand = changes.brand && refTo(changes.brand);
  }
  return input;
}

/**
 * A level typed in `levelUnitId` as the stack shows it, in its own unit;
 * undefined, so left as it was, where the device can't restate it.
 */
function levelIn(
  stack: PantryItemRow,
  level: number | null | undefined,
  levelUnitId: string | undefined,
) {
  if (level === undefined || level === null) return level;
  const ownUnitId = stack.trackingUnit.id;
  const own = stackAmountIn(
    { quantity: level, unitId: levelUnitId ?? ownUnitId },
    ownUnitId,
    stackMeasureOf(stack),
    unitIndexIn(heldReplica()),
  );
  return own === null ? undefined : figureIn(own, ownUnitId);
}

/** What the stack shows until the server answers, in its own fields. */
function shownFields(
  changes: PantryItemChanges,
  size: StatedSize | null | undefined,
  stack: PantryItemRow,
  cache: ApolloCache,
): Partial<PantryItemFields> {
  const { brand, levelUnitId } = changes;
  const minQuantity = levelIn(stack, changes.minQuantity, levelUnitId);
  const restockQuantity = levelIn(stack, changes.restockQuantity, levelUnitId);
  return {
    ...(changes.name !== undefined && { itemName: changes.name }),
    ...storageFieldsOf(changes),
    ...(changes.expiresOn !== undefined && { expiresOn: changes.expiresOn }),
    ...(changes.tags && { tags: [...changes.tags] }),
    ...(changes.minQuantity !== undefined && {
      isLowStockAlertEnabled: changes.minQuantity !== null,
    }),
    ...(minQuantity !== undefined && { minQuantity }),
    ...(restockQuantity !== undefined && { restockQuantity }),
    ...(size !== undefined && { packageSize: size && packageSizeAt(size) }),
    ...(brand !== undefined && {
      brand: brand && localBrand(cache, brand.id, brand.name),
    }),
  };
}

/**
 * The packages in use a person sees of a stack, for a date edit to date, so one
 * added since keeps its own. Null, so every one, where the device does not hold
 * them all: judged by the server's copies, as a use or restock still waiting
 * moves the stack's count and makes no package.
 */
export function packagesSeenOf(pantryItemId: string): readonly string[] | null {
  const store = heldReplica();
  const stated = store && serverRowOf(store, PANTRY_ITEM_TABLE, pantryItemId);
  if (!stated) return null;
  const held = rowDb(store)
    .select({ id: pantryItemBatchRows.id, status: pantryItemBatchRows.status })
    .from(pantryItemBatchRows)
    .where(eq(pantryItemBatchRows.pantryItemId, pantryItemId))
    .all();
  const statedInUse = held.filter(
    ({ id }) =>
      serverRowOf(store, PANTRY_ITEM_BATCH_TABLE, id)?.status ===
      BatchStatus.Active,
  );
  if (statedInUse.length !== stated.activeBatchCount) return null;
  const inUse = held.filter(({ status }) => status === BatchStatus.Active);
  return inUse.length > 0 ? inUse.map(({ id }) => id) : null;
}

/** The API's cap on the packages a date edit names: past it, it dates them all. */
const PACKAGES_PER_DATE_EDIT = 100;

/** What an edit knows beyond the changes themselves. */
interface EditContext {
  /** What undoing a freeze shows until the server restores the same dates. */
  readonly datesBefore?: DatesBeforeFreeze;
  /** `packagesSeenOf` as a form opened; read as the edit is made unless given. */
  readonly packagesSeen?: readonly string[] | null;
}

/** An edit of a stack's own fields; one that changes nothing stands unsent. */
export function useUpdatePantryItem() {
  const { t } = useTranslation('pantry');
  const client = useApolloClient();
  const settle: WriteSettle = {
    fallback: t('errors.updateItemFailed'),
    onConflictRefresh: () => {
      feedEngine.catchUp();
    },
  };
  const update = useLocalWrite(updatePantryItemWrite, settle);

  /** Resolves whether the edit stands or waits to be sent. */
  const updatePantryItem = async (
    id: string,
    changes: PantryItemChanges,
    { datesBefore, packagesSeen = packagesSeenOf(id) }: EditContext = {},
  ): Promise<boolean> => {
    const sizeChanged =
      changes.netWeight !== undefined || changes.netWeightUnitId === null;
    if (
      !sizeChanged &&
      Object.keys(fieldsInputOf(changes, undefined, null)).length === 0
    ) {
      return true;
    }
    const stack = heldRow(PANTRY_ITEM_TABLE, id);
    if (!stack) {
      await unread({ ...settle, document: updatePantryItemWrite.document });
      return false;
    }
    const size = packageSizeOf(changes, stack);
    const tracking = trackingUnitOf(stack);
    const threshold = changes.minQuantity ?? changes.restockQuantity;
    if (
      (typeof changes.netWeight === 'number' && !size) ||
      (typeof threshold === 'number' && !changes.levelUnitId && !tracking)
    ) {
      await unnamedUnit({
        ...settle,
        document: updatePantryItemWrite.document,
      });
      return false;
    }
    if (size && usesWithoutAccount() && !takesSize(stack, size)) {
      await unnamedUnit({
        ...settle,
        fallback: t('errors.field.packageSize'),
        document: updatePantryItemWrite.document,
      });
      return false;
    }
    const input = fieldsInputOf(changes, size, tracking);
    const settled = await update.send(
      {
        input: {
          ...input,
          ...(changes.expiresOn !== undefined &&
            packagesSeen &&
            packagesSeen.length <= PACKAGES_PER_DATE_EDIT && {
              expiresOnBatchIds: [...packagesSeen],
            }),
          id,
          version: stack.version,
        },
      },
      {
        entity: { __typename: 'PantryItem', id },
        fields: shownFields(changes, size, stack, client.cache),
        ...(datesBefore && { datesBefore }),
      },
    );
    return settled.status !== 'failed';
  };

  return { updatePantryItem };
}

/**
 * `wasReceiptCorrectionRecorded`: the household's next receipt reads the stack's
 * lines as the new item. `duplicate`: the pantry already holds the new item in
 * this unit, so nothing moved; that stack is named. Any other failure is
 * already reported.
 */
type MoveOutcome =
  | { status: 'moved'; wasReceiptCorrectionRecorded: boolean }
  | { status: 'duplicate'; existingPantryItemId: string }
  | { status: 'failed' };

/**
 * Moves a stack onto another catalog item, keeping all of its stock. A stack
 * of that item in this unit the device holds is named before anything is sent.
 */
export function useMovePantryItem() {
  const { t } = useTranslation('pantry');
  const settle: WriteSettle = {
    title: t('relinkItem.failedTitle'),
    fallback: t('relinkItem.failedBody'),
  };
  const relink = useLocalWrite(changePantryItemItemWrite, {
    ...settle,
    present: 'none',
  });

  const moveToItem = async (
    id: string,
    picked: { id: string; name: string },
    onConflictRefresh: () => void,
  ): Promise<MoveOutcome> => {
    const stack = heldRow(PANTRY_ITEM_TABLE, id);
    if (!stack) {
      await unread({ document: ChangePantryItemItemDocument, ...settle });
      return { status: 'failed' };
    }
    const held = findHeldPantryItemDuplicate(stack.pantryId, {
      itemId: picked.id,
      unitId: stack.trackingUnit.id,
    });
    if (held) {
      return {
        status: 'duplicate',
        existingPantryItemId: held.existingPantryItemId,
      };
    }
    const settled = await relink.send(
      { input: { id, itemId: picked.id, version: stack.version } },
      { itemName: picked.name },
    );
    // Queued: the household's next receipt learns of it once the server has it.
    if (settled.status === 'queued') {
      return { status: 'moved', wasReceiptCorrectionRecorded: false };
    }

    const payload = appliedPayload(settled.data);
    if (payload) {
      return {
        status: 'moved',
        wasReceiptCorrectionRecorded: payload.wasReceiptCorrectionRecorded,
      };
    }
    const refusal = settled.data?.changePantryItemItem;
    if (refusal?.__typename === 'DuplicatePantryItemError') {
      const [existingPantryItemId] = refusal.existingPantryItemIds;
      if (existingPantryItemId) {
        return { status: 'duplicate', existingPantryItemId };
      }
    }
    if (settled.failure) presentFailure(settled.failure, { onConflictRefresh });
    return { status: 'failed' };
  };

  return { moveToItem, moving: relink.sending };
}

/**
 * A pantry's name and description, set absolutely, so a queued replay lands
 * the same; one changed elsewhere since is refused, not overwritten. One left
 * as it is goes unsent, so it stands against no change made elsewhere.
 */
export function useSavePantry() {
  const { t } = useTranslation('pantry');
  const settle: WriteSettle = {
    fallback: t('errors.saveSettingsFailed'),
    onConflictRefresh: () => {
      feedEngine.catchUp();
    },
  };
  const update = useLocalWrite(updatePantryWrite, settle);

  /** Resolves whether the save stands or waits to be sent. */
  const savePantry = async (
    id: string,
    { name, description }: { name: string; description: string },
  ): Promise<boolean> => {
    const pantry = heldRow(PANTRY_TABLE, id);
    if (!pantry) {
      await unread({ ...settle, document: updatePantryWrite.document });
      return false;
    }
    const fields = {
      ...(name !== pantry.name && { name }),
      ...(!sameValue(description, pantry.description) && { description }),
    };
    if (Object.keys(fields).length === 0) return true;
    const settled = await update.send(
      { input: { id, ...fields, version: pantry.version } },
      { entity: { __typename: 'Pantry', id }, fields, baseline: { ...pantry } },
    );
    return settled.status !== 'failed';
  };

  return { savePantry };
}

/**
 * Makes a pantry its home's default, at the version the device holds: false
 * when the flag did not stick, so the caller can put its switch back.
 */
export function useMarkPantryAsDefault() {
  const { t } = useTranslation('pantry');
  const settle: WriteSettle = { fallback: t('errors.saveSettingsFailed') };
  const markAsDefault = useLocalWrite(markPantryAsDefaultWrite, settle);

  const setDefault = async (id: string): Promise<boolean> => {
    const pantry = heldRow(PANTRY_TABLE, id);
    if (!pantry) {
      await unread(
        { ...settle, document: markPantryAsDefaultWrite.document },
        'Pantry',
      );
      return false;
    }
    const settled = await markAsDefault.send(
      { input: { id, version: pantry.version } },
      {
        entity: { __typename: 'Pantry', id },
        fields: { isDefault: true },
        baseline: { ...pantry },
      },
    );
    return settled.status !== 'failed';
  };

  return { setDefault };
}

/**
 * Throws one batch out whole, at the batch's own version: its lock, not its
 * stack's. A batch the device holds no version of fails unsent.
 */
export function useWasteBatch(settle: WriteSettle) {
  const waste = useLocalWrite(wastePantryItemBatchWrite, settle);

  const send = (
    input: Omit<WastePantryItemBatchInput, 'version'>,
    inputs: WasteBatchInputs,
  ): Promise<Settled<unknown>> => {
    const batch = heldRow(PANTRY_ITEM_BATCH_TABLE, input.batchId);
    return batch
      ? waste.send({ input: { ...input, version: batch.version } }, inputs)
      : unread(
          { ...settle, document: wastePantryItemBatchWrite.document },
          'PantryItemBatch',
        );
  };

  return { send };
}
