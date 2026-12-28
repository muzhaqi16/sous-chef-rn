/**
 * The stock check on the device: the held stacks it asks about, each with
 * what the person sees of it, and the write that records what was found
 * against the version each was answered at.
 */
import type { ApolloCache } from '@apollo/client';
import { openSeen, see } from '#apollo/pendingWrites/seen';
import {
  useLocalWrite,
  type WriteSettle,
} from '#apollo/pendingWrites/useLocalWrite';
import type { EntityKey } from '#apollo/utils/entityKey';
import { UnreadVersionError } from '#apollo/utils/entityWriteChain';
import { refusalOfMember } from '#apollo/utils/refusal';
import { settleMutation } from '#apollo/utils/settleMutation';
import {
  PANTRY_ITEM_BATCH_TABLE,
  PANTRY_ITEM_TABLE,
  type PantryItemRow,
} from '#entities/pantryItem/pantryRows.generated';
import { openPackageOf } from '#entities/pantryItem/domain/openPackage';
import { packagesIn } from '#entities/pantryItem/domain/packages';
import {
  isKeptFrozen,
  type PantryItemBatch,
} from '#entities/pantryItem/domain/pantryItem';
import {
  heldStackIdsOf,
  useBatchesOfStacks,
} from '#entities/pantryItem/pantryItemData';
import { storageOf } from '#entities/pantryItem/stockRows';
import type {
  DatedStack,
  StackAnswer,
  StackToCheck,
  StockCheckChoice,
} from '#features/pantry/domain/stockCheck';
import { daysUntilExpiry, type StillGoodMove } from '#domain/expiry';
import type { RefusalKind } from '#domain/refusal';
import { useToday } from '#hooks/app/useToday';
import { useTranslation } from '#i18n';
import { heldRow, useRows } from '#replica/useRow';
import { unitRefInputOf } from '#entities/unit/unitRefInput';
import { unnamedUnit } from '#apollo/utils/unnamedUnit';
import type {
  Pantry,
  PantryStockCheckEntryInput,
} from '#graphql/generated/schemaTypes';
import {
  measureIn,
  type UnitIndex,
  unitOfRow,
  useUnitIndex,
} from '#entities/unit/unitData';
import { appliedPayload } from '#apollo/utils/mutationPayload';
import {
  recordPantryStockCheckWrite,
  type StockCheckInputs,
} from './localWrites';
import { packagesSeenOf } from './pantryData';

/** A stack to ask about; null until the device holds the unit it is in. */
const toStackToCheck = (
  stack: PantryItemRow,
  batches: readonly PantryItemBatch[],
  units: UnitIndex,
): StackToCheck | null => {
  const unit = unitOfRow(units, stack.trackingUnit);
  const sizeUnit = stack.packageSize && units.get(stack.packageSize.unit.id);
  const packages = packagesIn(
    {
      quantity: stack.quantity.value,
      activeBatchCount: stack.activeBatchCount,
      netWeight: stack.packageSize?.value ?? null,
      netWeightUnit: stack.packageSize?.unit ?? null,
    },
    batches,
  );
  return (
    unit && {
      ...datedStackOf(stack),
      amountLeft: measureIn(units, stack.amountLeft),
      unitSymbol: unit.symbol,
      contents: stack.packageSize
        ? {
            unitId: stack.packageSize.unit.id,
            unitSymbol: sizeUnit?.symbol ?? '',
            isDisplayedAsFraction: sizeUnit?.isDisplayedAsFraction ?? null,
          }
        : null,
      // A count states what the packages hold together, which one level says
      // only of packages that hold the same.
      openPackage:
        stack.packageSize && packages.size === null
          ? null
          : openPackageOf({
              isContainer: unit.isContainer,
              holdsPortions: stack.portionUnit !== null,
              held: stack.heldQuantity.value,
              fullPackages: stack.stockBreakdown.fullPackages,
              started: packages.started,
              size:
                packages.size !== null && sizeUnit
                  ? { value: packages.size, step: sizeUnit.step }
                  : null,
            }),
    }
  );
};

const datedStackOf = (stack: PantryItemRow): DatedStack => ({
  id: stack.id,
  pantryId: stack.pantryId,
  name: stack.itemName,
  expiresOn: stack.expiresOn,
  expiryKind: stack.expiryKind,
  heldQuantity: stack.heldQuantity.value,
  ifFrozenExpiresOn: stack.ifFrozenExpiresOn,
  ifFrozenExpiryKind: stack.ifFrozenExpiryKind,
  stillGoodStepDays: stack.stillGoodStepDays,
  stillGoodKind: stack.stillGoodKind,
  stillGoodMaxDays: stack.stillGoodMaxDays,
  shelfLifeDays: stack.item.shelfLifeDays,
  isKeptFrozen: isKeptFrozen({
    ...storageOf(stack),
    wasPastDateWhenFrozen: stack.wasPastDateWhenFrozen,
  }),
  seen: see(stack),
});

/**
 * The named stacks still to check, live, in that order: null where the device
 * holds none whole, or holds it empty, as the server checks only stock it
 * holds. A refused check puts its stacks' rows back, so they are listed again.
 */
export function useStacksLeftToCheck(
  ids: readonly string[],
): (StackToCheck | null)[] {
  const units = useUnitIndex();
  const batches = useBatchesOfStacks(ids);
  return useRows(PANTRY_ITEM_TABLE, ids).map(stack =>
    stack && stack.quantity.value > 0
      ? toStackToCheck(
          stack,
          batches.filter(({ pantryItemId }) => pantryItemId === stack.id),
          units,
        )
      : null,
  );
}

/** What a Still good asks about, as the device holds it now; null when not held whole. */
export const datedStackNow = (id: string): DatedStack | null => {
  const stack = heldRow(PANTRY_ITEM_TABLE, id);
  return stack && datedStackOf(stack);
};

/** The stacks of a food a pantry has some of, as the device holds them now. */
export const datedStacksNow = (
  pantryId: string | null | undefined,
  itemId: string,
): DatedStack[] =>
  heldStackIdsOf(pantryId, itemId).flatMap(id => datedStackNow(id) ?? []);

/**
 * What the server records for an answer: an absolute count, never a delta, and
 * the packages as stated, what is left in an open one going with them. Still
 * have confirms and moves nothing.
 */
const heldAfter = (choice: StockCheckChoice): number | null => {
  switch (choice.answer) {
    case 'SOME_LEFT':
      return choice.quantity;
    case 'USED_UP':
    case 'THREW_OUT':
      return 0;
    case 'STILL_HAVE':
    case 'STILL_GOOD':
    default:
      return null;
  }
};

/** Whether a Still good moves one package alone, whose own step is the stack's. */
function movesOnePackage(id: string, today: string): boolean {
  if (heldRow(PANTRY_ITEM_TABLE, id)?.activeBatchCount === 1) return true;
  const due = (packagesSeenOf(id) ?? []).filter(batchId => {
    const expiresOn = heldRow(PANTRY_ITEM_BATCH_TABLE, batchId)?.expiresOn;
    return !!expiresOn && expiresOn <= today;
  });
  return due.length === 1;
}

/** The most days the API lets one answer give. */
const MAX_STILL_GOOD_DAYS = 365;

/**
 * The days a Still good states, null for the API's own step. That doubles on
 * each repeat, but each package moves by its own: with several due, the days
 * the person read are stated for them all.
 */
function stillGoodDaysOf(
  id: string,
  { statedDays, expiresOn }: StillGoodMove,
  today: string,
): number | null {
  if (statedDays !== null || movesOnePackage(id, today)) return statedDays;
  const days = daysUntilExpiry(expiresOn, today);
  return days <= MAX_STILL_GOOD_DAYS ? days : null;
}

/**
 * What one answer sends, against the version its stack was answered at. "Some
 * left" is counted in the stack's own unit, what its packages hold in theirs;
 * null where the device holds no unit to state the count in.
 */
function entryOf(
  {
    id,
    version,
    stillGood,
    choice,
  }: Pick<StackAnswer, 'id' | 'stillGood' | 'choice'> & { version: number },
  today: string,
): PantryStockCheckEntryInput | null {
  const entry = { pantryItemId: id, answer: choice.answer, version };
  switch (choice.answer) {
    case 'SOME_LEFT': {
      const stack = heldRow(PANTRY_ITEM_TABLE, id);
      const unit = stack && unitRefInputOf(stack.trackingUnit);
      if (!unit) return null;
      const { contents } = choice;
      return {
        ...entry,
        quantity: { value: choice.quantity, unit },
        ...(contents && {
          remaining: { value: contents.amount, unit: { id: contents.unitId } },
        }),
      };
    }
    case 'THREW_OUT':
      return { ...entry, wasteReason: choice.reason };
    case 'STILL_GOOD': {
      const days = stillGood && stillGoodDaysOf(id, stillGood, today);
      return days === null ? entry : { ...entry, stillGoodDays: days };
    }
    case 'STILL_HAVE':
    case 'USED_UP':
    default:
      return entry;
  }
}

/** What became of one pantry's check: `sent` is false when nothing of it went. */
export interface RecordedCheck {
  readonly sent: boolean;
  /** The server has recorded it: a check kept in the queue is only sent. */
  readonly isAnswered: boolean;
  /** The rows the server refused, with why, its code and the input it names. */
  readonly refused: readonly {
    readonly pantryItemId: string;
    readonly kind: RefusalKind;
    readonly code: string | null;
    readonly field: string | null;
  }[];
}

/**
 * Drops the pantry's list of what is worth checking, so it is asked for again:
 * a write's answer settles in the rows, and never reaches Apollo's cache.
 */
export const forgetStockToConfirm = (
  cache: ApolloCache,
  pantryId: string,
): void => {
  cache.evict({
    id: cache.identify({
      __typename: 'Pantry',
      id: pantryId,
    } satisfies EntityKey),
    fieldName: 'stockToConfirm' satisfies keyof Pantry,
  });
};

/**
 * Records one pantry's answers, each against the version its stack was
 * answered at. A check belongs to one pantry.
 */
export function useRecordStockCheck() {
  const { t } = useTranslation('pantry');
  const today = useToday();
  const settle: WriteSettle = { fallback: t('pantryScreen.stockCheckFailed') };
  const record = useLocalWrite(recordPantryStockCheckWrite, settle);

  return async (
    pantryId: string,
    answers: readonly StackAnswer[],
  ): Promise<RecordedCheck> => {
    const locked = answers.flatMap(answer => {
      const lock = openSeen(answer.seen, answer.id);
      return lock ? [{ ...answer, version: lock.version }] : [];
    });
    if (locked.length < answers.length) {
      await settleMutation(
        () => Promise.reject(new UnreadVersionError('PantryItem')),
        { ...settle, document: recordPantryStockCheckWrite.document },
      );
      return { sent: false, isAnswered: false, refused: [] };
    }
    const entries = locked.flatMap(answer => entryOf(answer, today) ?? []);
    if (entries.length < locked.length) {
      await unnamedUnit({
        ...settle,
        document: recordPantryStockCheckWrite.document,
      });
      return { sent: false, isAnswered: false, refused: [] };
    }
    const checkedAt = new Date().toISOString();
    const inputs: StockCheckInputs = {
      pantryId,
      now: checkedAt,
      rows: locked.map(({ id, name, stillGood, choice }) => ({
        pantryItemId: id,
        itemName: name,
        held: heldAfter(choice),
        ...(choice.answer === 'SOME_LEFT' &&
          choice.contents && { remainingNetWeight: choice.contents.amount }),
        ...(choice.answer === 'STILL_GOOD' &&
          stillGood && {
            stillGood: {
              today,
              expiresOn: stillGood.expiresOn,
              expiryKind: stillGood.expiryKind,
            },
          }),
      })),
    };
    const settled = await record.send(
      {
        today,
        input: {
          pantryId,
          // Kept on replay: the count is what was seen then, not when it lands.
          checkedAt,
          // The household's day, which a Still good moves a passed date on from.
          today,
          entries,
        },
      },
      inputs,
    );
    const payload = appliedPayload(settled.data);
    const refused = (payload?.results ?? []).flatMap(result => {
      if (result.didSucceed) return [];
      const code = result.failure?.code ?? null;
      const field = result.failure?.issues[0]?.path ?? null;
      return [
        {
          pantryItemId: result.pantryItemId,
          kind: refusalOfMember(code, field).kind,
          code,
          field,
        },
      ];
    });
    return {
      sent: settled.status !== 'failed',
      isAnswered: !!payload,
      refused,
    };
  };
}
