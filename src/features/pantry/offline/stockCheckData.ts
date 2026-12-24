/**
 * The stock check on the device: the held stacks it asks about, each with
 * what the person sees of it, and the write that records what was found
 * against the version each was answered at.
 */
import { openSeen, see } from '#apollo/pendingWrites/seen';
import {
  useLocalWrite,
  type WriteSettle,
} from '#apollo/pendingWrites/useLocalWrite';
import { UnreadVersionError } from '#apollo/utils/entityWriteChain';
import { refusalOfMember } from '#apollo/utils/refusal';
import { settleMutation } from '#apollo/utils/settleMutation';
import {
  PANTRY_ITEM_TABLE,
  type PantryItemRow,
} from '#entities/pantryItem/pantryRows.generated';
import { isKeptFrozen } from '#entities/pantryItem/domain/pantryItem';
import type {
  StackAnswer,
  StackToCheck,
  StockCheckChoice,
} from '#features/pantry/domain/stockCheck';
import type { RefusalKind } from '#domain/refusal';
import { useToday } from '#hooks/app/useToday';
import { useTranslation } from '#i18n';
import { heldRow, useRows } from '#replica/useRow';
import { unitRefInputOf } from '#entities/unit/unitRefInput';
import { unnamedUnit } from '#apollo/utils/unnamedUnit';
import type { PantryStockCheckEntryInput } from '#graphql/generated/schemaTypes';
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

/** A stack to ask about; null until the device holds the unit it is in. */
const toStackToCheck = (
  stack: PantryItemRow,
  units: UnitIndex,
): StackToCheck | null => {
  const unit = unitOfRow(units, stack.trackingUnit);
  return unit ? checkOf(stack, unit.symbol, units) : null;
};

const checkOf = (
  stack: PantryItemRow,
  unitSymbol: string,
  units: UnitIndex,
): StackToCheck => ({
  id: stack.id,
  pantryId: stack.pantryId,
  name: stack.itemName,
  amountLeft: measureIn(units, stack.amountLeft),
  unitSymbol,
  contents: stack.packageSize
    ? {
        unitId: stack.packageSize.unit.id,
        unitSymbol: units.get(stack.packageSize.unit.id)?.symbol ?? '',
      }
    : null,
  expiresOn: stack.expiresOn,
  expiryKind: stack.expiryKind,
  heldQuantity: stack.heldQuantity.value,
  ifFrozenExpiresOn: stack.ifFrozenExpiresOn,
  ifFrozenExpiryKind: stack.ifFrozenExpiryKind,
  stillGoodStepDays: stack.stillGoodStepDays,
  stillGoodKind: stack.stillGoodKind,
  shelfLifeDays: stack.item.shelfLifeDays,
  isKeptFrozen: isKeptFrozen(stack),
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
  return useRows(PANTRY_ITEM_TABLE, ids).map(stack =>
    stack && stack.quantity.value > 0 ? toStackToCheck(stack, units) : null,
  );
}

/** Reads a stack as the device holds it now; null when not held whole. */
export function useReadStackToCheck(): (id: string) => StackToCheck | null {
  const units = useUnitIndex();
  return id => {
    const stack = heldRow(PANTRY_ITEM_TABLE, id);
    return stack ? toStackToCheck(stack, units) : null;
  };
}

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

/**
 * What one answer sends, against the version its stack was answered at. "Some
 * left" is counted in the stack's own unit, what its packages hold in theirs;
 * null where the device holds no unit to state the count in.
 */
function entryOf({
  id,
  version,
  stillGood,
  choice,
}: Pick<StackAnswer, 'id' | 'stillGood' | 'choice'> & {
  version: number;
}): PantryStockCheckEntryInput | null {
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
    case 'STILL_GOOD':
      return stillGood?.statedDays
        ? { ...entry, stillGoodDays: stillGood.statedDays }
        : entry;
    case 'STILL_HAVE':
    case 'USED_UP':
    default:
      return entry;
  }
}

/** What became of one pantry's check: `sent` is false when nothing of it went. */
export interface RecordedCheck {
  readonly sent: boolean;
  /** The rows the server refused, with why, its code and the input it names. */
  readonly refused: readonly {
    readonly pantryItemId: string;
    readonly kind: RefusalKind;
    readonly code: string | null;
    readonly field: string | null;
  }[];
}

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
      return { sent: false, refused: [] };
    }
    const entries = locked.flatMap(answer => entryOf(answer) ?? []);
    if (entries.length < locked.length) {
      await unnamedUnit({
        ...settle,
        document: recordPantryStockCheckWrite.document,
      });
      return { sent: false, refused: [] };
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
    const refused = (appliedPayload(settled.data)?.results ?? []).flatMap(
      result => {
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
      },
    );
    return { sent: settled.status !== 'failed', refused };
  };
}
