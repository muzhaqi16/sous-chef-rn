/**
 * The pantry's latest writes: each takes ids and values, and states as its
 * lock the version of the stack the device holds as it sends.
 */
import type { ApolloCache } from '@apollo/client';
import { useApolloClient } from '@apollo/client/react';
import { eq } from 'drizzle-orm';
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
  type SettleStatus,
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
import { figureIn, unitIndexIn, unitRef } from '#entities/unit/unitData';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import { serverRowOf } from '#replica/serverState';
import { ChangePantryItemItemDocument } from '#features/pantry/hooks/mutations/useMovePantryItem.generated';
import type {
  PackageSizeCorrectionInput,
  Recount,
} from '#features/pantry/types';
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
import { presentFailure } from '#utils/errors/presentFailure';
import { statedFraction } from '#utils/formatQuantity';
import { parseFractionalInput } from '#utils/fractionUtils';
import { normalizeNumericTextForApi } from '#utils/parseDecimalInput';
import { findHeldPantryItemDuplicate } from '#entities/pantryItem/pantryItemData';
import { inTrackingUnit } from '#entities/pantryItem/stock';
import {
  packageSizeAt,
  resizedStock,
} from '#entities/pantryItem/restatedPackages';
import { quantityIn } from '#entities/unit/domain/conversion';
import { refusedAsUnconvertible, unnamedUnit } from '#apollo/utils/unnamedUnit';
import { unitRefInputOf } from '#entities/unit/unitRefInput';
import {
  adjustPantryItemQuantityWrite,
  changePantryItemItemWrite,
  correctPantryItemPackageSizeWrite,
  markPantryAsDefaultWrite,
  updatePantryItemQuantityWrite,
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

const figureOrNull = (value: number | null, unitId: string) =>
  value === null ? null : figureIn(value, unitId);

/** The unit a held stack's own amount is in, as a write states it. */
const trackingUnitOf = (stack: PantryItemRow) =>
  unitRefInputOf(stack.trackingUnit);

/** The unit a held stack's net weight is in, as a write states it. */
const packageUnitOf = (stack: PantryItemRow) =>
  stack.packageSize && unitRefInputOf(stack.packageSize.unit);

/** `unitId` as a write states it, else the record's own unit. */
const statedOr = (
  unitId: string | undefined,
  landsIn: UnitRefInput | null,
): UnitRefInput | null => (unitId ? { id: unitId } : landsIn);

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

/** A recount: what the stack holds, set absolutely. */
export function useAdjustPantryItemQuantity() {
  const { t } = useTranslation('pantry');
  const settle: WriteSettle = { fallback: t('errors.adjustQuantityFailed') };
  const adjust = useLocalWrite(adjustPantryItemQuantityWrite, settle);

  /** Resolves whether the recount stands or waits to be sent. */
  const adjustQuantity = async (
    id: string,
    { newQuantity, reason, remainingNetWeight, units = {} }: Recount,
  ): Promise<boolean> => {
    const stack = heldRow(PANTRY_ITEM_TABLE, id);
    if (!stack) {
      await unread({
        ...settle,
        document: adjustPantryItemQuantityWrite.document,
      });
      return false;
    }
    const quantityUnit = statedOr(
      units.newQuantityUnitId,
      trackingUnitOf(stack),
    );
    const remainingUnit =
      remainingNetWeight == null
        ? null
        : statedOr(units.remainingNetWeightUnitId, packageUnitOf(stack));
    if (!quantityUnit || (remainingNetWeight != null && !remainingUnit)) {
      await unnamedUnit({
        ...settle,
        document: adjustPantryItemQuantityWrite.document,
      });
      return false;
    }
    // A figure the device cannot state in the stack's units is not shown ahead:
    // only the server converts it.
    const held = inTrackingUnit(id, newQuantity, units.newQuantityUnitId);
    const packageUnitId = stack.packageSize?.unit.id;
    const weight =
      remainingNetWeight == null || !units.remainingNetWeightUnitId
        ? remainingNetWeight
        : packageUnitId
        ? quantityIn(
            {
              quantity: remainingNetWeight,
              unitId: units.remainingNetWeightUnitId,
            },
            packageUnitId,
            unitIndexIn(heldReplica()),
          )
        : null;
    const converts =
      held !== null && (remainingNetWeight == null || weight != null);
    const refused = refusedAsUnconvertible(converts, {
      ...settle,
      document: adjustPantryItemQuantityWrite.document,
    });
    if (refused) {
      await refused;
      return false;
    }
    const inputs: SetStockInputs = {
      now: new Date().toISOString(),
      ...(held !== null && { held }),
      // A weight only the server converts leaves the one shown until it has.
      ...(held !== null &&
        remainingNetWeight != null && {
          remainingNetWeight: weight ?? stack.remaining?.value,
        }),
    };
    const settled = await adjust.send(
      {
        input: {
          id,
          quantity: { value: newQuantity, unit: quantityUnit },
          reason,
          version: stack.version,
          ...(remainingNetWeight != null &&
            remainingUnit && {
              remaining: { value: remainingNetWeight, unit: remainingUnit },
            }),
        },
      },
      inputs,
    );
    return settled.status !== 'failed';
  };

  return { adjustQuantity };
}

/**
 * Corrects what a package holds. A measure restates one batch's size: the same
 * fraction remains, so the remaining weight scales. A count is what the stack
 * is used by: a new one defines it, and the one it has corrects the batch's.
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

    if (unitType === 'COUNT' && stack.portionUnitId !== unitId) {
      return refusalOf(
        await update.send(
          {
            input: {
              id: pantryItemId,
              version: stack.version,
              measurementProfile: {
                portionUnit: { id: unitId },
                portionsPerTrackingUnit: amount,
              },
            },
          },
          {
            entity: { __typename: 'PantryItem', id: pantryItemId },
            fields: {
              portionUnitId: unitId,
              portionsPerTrackingUnit: amount,
            },
          },
        ),
      );
    }

    const size = { value: amount, unitId };
    // The server refuses a size of another kind; with no account the phone does.
    if (
      unitType !== 'COUNT' &&
      usesWithoutAccount() &&
      !convertsTo(size, stack.packageSize?.unit.id)
    ) {
      return t('errors.field.packageSize');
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
        unitType === 'COUNT' ? { portions: amount } : { size },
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

/** The input a change sends: empty when it changes nothing. */
function fieldsInputOf(
  changes: PantryItemChanges,
  size: StatedSize | null | undefined,
  tracking: UnitRefInput | null,
): FieldsInput {
  const input: FieldsInput = {};
  if (changes.name !== undefined) input.itemName = changes.name;
  const storage: StorageDetailsInput = {};
  if (changes.storageState) storage.storageState = changes.storageState;
  if (changes.condition) storage.condition = changes.condition;
  if (changes.location !== undefined) {
    storage.storageLocation = changes.location && refTo(changes.location);
  }
  if (changes.storageNotes !== undefined) {
    storage.storageNotes = changes.storageNotes;
  }
  if (Object.keys(storage).length > 0) input.storage = storage;
  if (changes.expiresOn !== undefined) input.expiresOn = changes.expiresOn;
  if (changes.tags) input.tags = [...changes.tags];
  // A threshold is in the stack's own unit.
  const inTracking = (value: number | null): QuantityInput | null =>
    value === null || !tracking ? null : { value, unit: tracking };
  const thresholds: InventoryThresholdsInput = {};
  if (changes.minQuantity !== undefined) {
    thresholds.minQuantity = inTracking(changes.minQuantity);
  }
  if (changes.restockQuantity !== undefined) {
    thresholds.restockQuantity = inTracking(changes.restockQuantity);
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

/** What the stack shows until the server answers, in its own fields. */
function shownFields(
  changes: PantryItemChanges,
  size: StatedSize | null | undefined,
  stack: PantryItemRow,
  cache: ApolloCache,
): Partial<PantryItemFields> {
  const { location, brand } = changes;
  return {
    updatedAt: new Date().toISOString(),
    ...(changes.name !== undefined && { itemName: changes.name }),
    ...(changes.storageState && { storageState: changes.storageState }),
    ...(changes.condition && { condition: changes.condition }),
    ...(changes.expiresOn !== undefined && { expiresOn: changes.expiresOn }),
    ...(changes.tags && { tags: [...changes.tags] }),
    ...(changes.minQuantity !== undefined && {
      minQuantity: figureOrNull(changes.minQuantity, stack.trackingUnit.id),
    }),
    ...(changes.restockQuantity !== undefined && {
      restockQuantity: figureOrNull(
        changes.restockQuantity,
        stack.trackingUnit.id,
      ),
    }),
    ...(size !== undefined && { packageSize: size && packageSizeAt(size) }),
    ...(changes.storageNotes !== undefined && {
      storageNotes: changes.storageNotes,
    }),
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
      (typeof threshold === 'number' && !tracking)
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

/** An amount as typed ("1 1/4"), in the stack's own unit unless said. */
interface TypedQuantity {
  readonly quantity: string;
  /** Stated in the count multiple the stack is shown in: a dozen. */
  readonly inShownUnit?: boolean;
}

/** Sets what a stack holds; its unit changes through a unit change. */
export function useUpdatePantryItemQuantity() {
  const { t } = useTranslation('pantry');
  const settle: WriteSettle = {
    fallback: t('errors.updateItemFailed'),
    onConflictRefresh: () => {
      feedEngine.catchUp();
    },
  };
  const setQuantity = useLocalWrite(updatePantryItemQuantityWrite, settle);

  /** Resolves whether the amount stands or waits to be sent. */
  const updateQuantity = async (
    id: string,
    { quantity, inShownUnit = false }: TypedQuantity,
  ): Promise<boolean> => {
    const typed = parseFractionalInput(quantity);
    if (typed === null) return false;
    const stack = heldRow(PANTRY_ITEM_TABLE, id);
    if (!stack) {
      await unread({
        ...settle,
        document: updatePantryItemQuantityWrite.document,
      });
      return false;
    }
    const statedIn =
      inShownUnit && stack.displayUnit
        ? unitIndexIn(heldReplica()).get(stack.displayUnit.id)
        : undefined;
    const unit = statedIn ? { id: statedIn.id } : trackingUnitOf(stack);
    if (!unit) {
      await unnamedUnit({
        ...settle,
        document: updatePantryItemQuantityWrite.document,
      });
      return false;
    }
    // A dozen counts in pieces, the unit its factor is stated against.
    const inputs: SetStockInputs = {
      held: statedIn ? typed * statedIn.conversionFactor : typed,
      now: new Date().toISOString(),
      ...(statedIn && {
        shown: {
          __typename: 'DisplayAmount',
          value: typed,
          fraction: statedFraction(typed, statedIn.isDisplayedAsFraction),
          unit: unitRef(statedIn.id),
        },
      }),
    };
    const settled = await setQuantity.send(
      {
        input: {
          id,
          // Fraction kept, separators normalized: the server parses the text
          // and refuses a comma decimal.
          quantity: { value: normalizeNumericTextForApi(quantity), unit },
          version: stack.version,
        },
      },
      inputs,
    );
    return settled.status !== 'failed';
  };

  return { updateQuantity };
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
 * the same; a save made elsewhere since is refused, not overwritten.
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
    fields: { name: string; description: string },
  ): Promise<boolean> => {
    const pantry = heldRow(PANTRY_TABLE, id);
    if (!pantry) {
      await unread({ ...settle, document: updatePantryWrite.document });
      return false;
    }
    const settled = await update.send(
      { input: { id, ...fields, version: pantry.version } },
      { entity: { __typename: 'Pantry', id }, fields },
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
      { entity: { __typename: 'Pantry', id }, fields: { isDefault: true } },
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

  const send = async (
    input: Omit<WastePantryItemBatchInput, 'version'>,
    inputs: WasteBatchInputs,
  ): Promise<SettleStatus> => {
    const batch = heldRow(PANTRY_ITEM_BATCH_TABLE, input.batchId);
    const settled = batch
      ? await waste.send(
          { input: { ...input, version: batch.version } },
          inputs,
        )
      : await unread(
          { ...settle, document: wastePantryItemBatchWrite.document },
          'PantryItemBatch',
        );
    return settled.status;
  };

  return { send };
}
