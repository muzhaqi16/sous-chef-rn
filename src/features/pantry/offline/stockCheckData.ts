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
import {
  isInFreezer,
  isKeptFrozen,
  withItsUnit,
} from '#entities/pantryItem/domain/pantryItem';
import { statedCountOf } from '#entities/pantryItem/countInput';
import {
  heldStackIdsOf,
  useBatchesOfStacks,
  usePantryItems,
} from '#entities/pantryItem/pantryItemData';
import { storageOf } from '#entities/pantryItem/stockRows';
import type { VouchedMove } from '#entities/pantryItem/storageMoves';
import type {
  DatedStack,
  StackAnswer,
  StackToCheck,
} from '#features/pantry/domain/stockCheck';
import {
  daysUntilExpiry,
  MAX_STILL_GOOD_DAYS,
  type StillGoodMove,
} from '#domain/expiry';
import type { RefusalKind } from '#domain/refusal';
import { useToday } from '#hooks/app/useToday';
import { useTranslation } from '#i18n';
import { heldRow, useRows } from '#replica/useRow';
import { unnamedUnit } from '#apollo/utils/unnamedUnit';
import type {
  Pantry,
  PantryStockCheckEntryInput,
} from '#graphql/generated/schemaTypes';
import { appliedPayload } from '#apollo/utils/mutationPayload';
import { readFreeze, type FreezeOfStack } from './freezeData';
import {
  recordPantryStockCheckWrite,
  type StockCheckInputs,
} from './localWrites';
import { packagesSeenOf, storageFieldsOf, storageInputOf } from './pantryData';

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
  isInFreezer: isInFreezer(storageOf(stack)),
  seen: see(stack),
});

/**
 * The named stacks still to check, live, in that order: null where the device
 * holds none whole with its unit, or holds it empty, as the server checks only
 * stock it holds. A refused check puts its stacks' rows back, so they are listed again.
 */
export function useStacksLeftToCheck(
  ids: readonly string[],
): (StackToCheck | null)[] {
  const stacks = usePantryItems(ids);
  const batches = useBatchesOfStacks(ids);
  return useRows(PANTRY_ITEM_TABLE, ids).map(row => {
    const stack = withItsUnit(stacks.find(({ id }) => id === row?.id) ?? null);
    return row && stack && row.quantity.value > 0
      ? {
          ...datedStackOf(row),
          stack,
          batches: batches.filter(
            ({ pantryItemId }) => pantryItemId === row.id,
          ),
        }
      : null;
  });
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

/** Whether a Still good moves one package alone, whose own step is the stack's. */
function movesOnePackage(id: string, today: string): boolean {
  if (heldRow(PANTRY_ITEM_TABLE, id)?.activeBatchCount === 1) return true;
  const due = (packagesSeenOf(id) ?? []).filter(batchId => {
    const expiresOn = heldRow(PANTRY_ITEM_BATCH_TABLE, batchId)?.expiresOn;
    return !!expiresOn && expiresOn <= today;
  });
  return due.length === 1;
}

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

/** One answer as it is sent, and what its rows show of it meanwhile. */
interface StatedAnswer {
  readonly entry: PantryStockCheckEntryInput;
  readonly shows: Omit<
    StockCheckInputs['rows'][number],
    'pantryItemId' | 'itemName'
  >;
}

/** An answer against the version its stack was seen at, and its move where it was frozen. */
type LockedAnswer = Omit<StackAnswer, 'seen' | 'isFrozen'> & {
  readonly version: number;
  readonly freeze: FreezeOfStack | null;
};

/** The dates a Still good moves on; null for another answer, or with none due. */
const vouchedBy = (
  { choice, stillGood }: Pick<StackAnswer, 'choice' | 'stillGood'>,
  today: string,
): VouchedMove | null =>
  choice.answer === 'STILL_GOOD' && stillGood
    ? {
        today,
        expiresOn: stillGood.expiresOn,
        expiryKind: stillGood.expiryKind,
      }
    : null;

/**
 * What one answer states, against the version its stack was answered at: an
 * absolute count, never a delta. Still have confirms, and moves nothing. Null
 * where the device holds no unit to state a count in.
 */
function stated(
  answer: Omit<LockedAnswer, 'freeze'>,
  today: string,
): StatedAnswer | null {
  const { id, version, stillGood, choice } = answer;
  const entry = { pantryItemId: id, answer: choice.answer, version };
  switch (choice.answer) {
    case 'SOME_LEFT': {
      const { count, found } = choice.counted;
      const says = statedCountOf(id, count, found);
      return says && { entry: { ...entry, ...says.input }, shows: says.rows };
    }
    case 'THREW_OUT':
      return {
        entry: { ...entry, wasteReason: choice.reason },
        shows: { held: 0 },
      };
    case 'USED_UP':
      return { entry, shows: { held: 0 } };
    case 'STILL_GOOD': {
      const { counted } = choice;
      const says = counted && statedCountOf(id, counted.count, counted.found);
      if (says === null) return null;
      const days = stillGood && stillGoodDaysOf(id, stillGood, today);
      const vouched = vouchedBy(answer, today);
      return {
        entry: {
          ...entry,
          ...(days !== null && { stillGoodDays: days }),
          ...says?.input,
        },
        shows: { ...says?.rows, ...(vouched && { stillGood: vouched }) },
      };
    }
    case 'STILL_HAVE':
    default:
      return { entry, shows: {} };
  }
}

/** An answer for a stack that was frozen too, its move with it. */
const withItsFreeze = (
  { entry, shows }: StatedAnswer,
  { into }: FreezeOfStack,
  today: string,
): StatedAnswer => ({
  entry: { ...entry, storage: storageInputOf(into) },
  shows: { ...shows, frozen: { today, fields: storageFieldsOf(into) } },
});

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
  /** The rows now in the freezer. */
  readonly frozen: readonly FreezeOfStack[];
}

const UNSENT: RecordedCheck = {
  sent: false,
  isAnswered: false,
  refused: [],
  frozen: [],
};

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
    const locked = answers.flatMap(
      ({ seen, isFrozen, ...answer }): LockedAnswer[] => {
        const lock = openSeen(seen, answer.id);
        const freeze = isFrozen
          ? readFreeze(answer.id, vouchedBy(answer, today))
          : null;
        return lock && (freeze || !isFrozen)
          ? [{ ...answer, version: lock.version, freeze }]
          : [];
      },
    );
    if (locked.length < answers.length) {
      await settleMutation(
        () => Promise.reject(new UnreadVersionError('PantryItem')),
        { ...settle, document: recordPantryStockCheckWrite.document },
      );
      return UNSENT;
    }
    const recorded = locked.flatMap(({ freeze, ...answer }) => {
      const says = stated(answer, today);
      if (!says) return [];
      const { id, name } = answer;
      return [
        {
          id,
          name,
          freeze,
          ...(freeze ? withItsFreeze(says, freeze, today) : says),
        },
      ];
    });
    if (recorded.length < locked.length) {
      await unnamedUnit({
        ...settle,
        document: recordPantryStockCheckWrite.document,
      });
      return UNSENT;
    }
    const checkedAt = new Date().toISOString();
    const inputs: StockCheckInputs = {
      pantryId,
      now: checkedAt,
      rows: recorded.map(({ id, name, shows }) => ({
        pantryItemId: id,
        itemName: name,
        ...shows,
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
          entries: recorded.map(({ entry }) => entry),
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
    const sent = settled.status !== 'failed';
    const unrecorded = new Set(refused.map(({ pantryItemId }) => pantryItemId));
    return {
      sent,
      isAnswered: !!payload,
      refused,
      frozen: recorded.flatMap(({ id, freeze }) =>
        sent && freeze && !unrecorded.has(id) ? [freeze] : [],
      ),
    };
  };
}
