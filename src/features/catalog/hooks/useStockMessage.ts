import type { SettleStatus } from '#apollo/utils/settleMutation';
import { fromDateKey } from '#domain/dateKey';
import type { Amount } from '#domain/measure';
import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';
import { amountMoved } from '#entities/pantryItem/domain/stackAmount';
import { estimatedExpiryOf } from '#entities/pantryItem/domain/stackExpiry';
import { joinedStockOf } from '#entities/pantryItem/domain/stockCount';
import {
  hasRunOut,
  leftAsRead,
  leftReadingOf,
} from '#entities/pantryItem/domain/stockDisplay';
import {
  addedStockNow,
  answeredStackNow,
  batchesOfStackNow,
  foodsOutNow,
  pantryItemsNow,
  type AddedStock,
} from '#entities/pantryItem/pantryItemData';
import { useUnitIndex } from '#entities/unit/unitData';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';
import { useTranslation } from '#i18n';
import { toastService } from '#services/toastService';
import { openFixCount } from '#store/accessors';
import { useUsesWithoutAccount } from '#store/useAppStore';
import { todayKey } from '#utils/dateUtils';
import { formatMonthDayYear } from '#utils/formatters/date';
import {
  formatQuantityWithUnit,
  formatReading,
  resolveQuantityNotation,
  unbroken,
} from '#utils/formatQuantity';

/** What a change did to a stack, in the words its history uses. */
export interface StockChange {
  readonly did:
    | 'bought'
    | 'used'
    | 'cooked'
    | 'threwOut'
    | 'threwOutExpired'
    | 'counted';
  /** The amount as the person stated it; else what the stack gained or lost. */
  readonly stated?: Amount | null;
  /** The day the person gave the stock that came in. */
  readonly expiresOn?: string | null;
}

interface Sent {
  readonly status: SettleStatus;
}

/** The longest name said whole: the amount after it always has room. */
const NAME_LENGTH = 40;

/** A long product name, cut after its last whole word that fits. */
const saidName = (name: string): string => {
  const letters = Array.from(name);
  return letters.length > NAME_LENGTH
    ? `${letters
        .slice(0, NAME_LENGTH)
        .join('')
        .replace(/[\s,]+\S*$/, '')}…`
    : name;
};

const stackNow = (id: string): PantryItem | null =>
  pantryItemsNow([id])[0] ?? null;

const hasMoved = (before: PantryItem, after: PantryItem): boolean =>
  before.heldQuantity !== after.heldQuantity ||
  before.amountLeft.value !== after.amountLeft.value;

/**
 * Says what a change to stock recorded: what the item holds now, what changed,
 * and a way to put it right. It speaks as soon as the rows move, so offline
 * too, else once the server answers. A refusal is told by the write itself.
 */
export function useStockMessage() {
  const { t } = useTranslation('catalog');
  const system = useReadingSystem();
  const units = useUnitIndex();
  const withoutAccount = useUsesWithoutAccount();

  const dayOf = (key: string) => formatMonthDayYear(fromDateKey(key));

  const amountText = ({ quantity, unitId }: Amount): string | null => {
    const unit = units.get(unitId);
    if (!unit) return null;
    const notation = resolveQuantityNotation(unit.isDisplayedAsFraction);
    return unbroken(
      formatQuantityWithUnit(leftAsRead(quantity, unit.type), unit, {
        notation: unit.type === 'COUNT' ? 'mixed' : notation,
      }),
    );
  };

  const say = (
    stack: PantryItem,
    details: readonly (string | null)[],
    isKnown = true,
  ) => {
    const { id } = stack;
    const name = saidName(stack.name);
    const amount = formatReading(leftReadingOf(stack, system));
    const now = amount
      ? t('stockChange.now', { name, amount: unbroken(amount) })
      : name;
    const isEmpty = isKnown && hasRunOut(stack);
    const holds = isEmpty ? t('stockChange.noneLeft', { name }) : now;
    const isOut =
      isEmpty && foodsOutNow([id], { byName: withoutAccount }).length > 0;
    const whereNow = isOut ? t('stockChange.nowOutOfStock') : null;
    toastService.success(isKnown ? holds : name, {
      detail: [...details, whereNow].filter(Boolean).join(' · ') || undefined,
      // Until the server says what an add is counted in, no count can be given.
      action: amount
        ? { label: t('stockChange.fix'), onPress: () => openFixCount(id) }
        : undefined,
    });
  };

  /**
   * The date the server gives stock nobody dated; a phone alone gives none.
   * One the phone can't work out is promised until the server has answered.
   */
  const estimateText = (
    day: string | null,
    status?: SettleStatus,
  ): string | null => {
    if (withoutAccount) return null;
    if (day) return t('stockChange.estimated', { date: dayOf(day) });
    return status === 'applied' ? null : t('stockChange.willEstimate');
  };

  const changeText = (
    { did }: StockChange,
    amount: string | null,
    isMore: boolean,
  ): string | null => {
    if (did === 'threwOutExpired') return t('stockChange.threwOutExpired');
    if (!amount) return null;
    if (did === 'counted') {
      return isMore
        ? t('stockChange.countedMore', { amount })
        : t('stockChange.countedLess', { amount });
    }
    return t(`stockChange.${did}`, { amount });
  };

  const sayChange = (
    before: PantryItem,
    after: PantryItem,
    change: StockChange,
    status?: SettleStatus,
  ) => {
    const { did, stated = null, expiresOn = null } = change;
    const moved = amountMoved(before, after, system);
    const amount = stated ? amountText(stated) : moved && amountText(moved);
    const details = [
      changeText(change, amount, after.heldQuantity > before.heldQuantity),
    ];
    if (!expiresOn) {
      if (did === 'bought') {
        const day = estimatedExpiryOf(before, todayKey());
        details.push(estimateText(day, status));
      }
      const isFound = did === 'counted' && after.quantity > before.quantity;
      const joins =
        isFound && joinedStockOf(before, batchesOfStackNow(before.id));
      if (joins && joins.expiresOn) {
        const date = dayOf(joins.expiresOn);
        details.push(t('stockChange.withRest', { date }));
      }
    }
    // What only the server can work out is not known while it is queued.
    say(after, details, status !== 'queued' || did === 'counted');
  };

  /** Sends a change to a held stack and says what it did. */
  const tellChange = async <Settled extends Sent>(
    pantryItemId: string,
    change: StockChange,
    send: () => Promise<Settled>,
  ): Promise<Settled> => {
    const before = stackNow(pantryItemId);
    const sending = send();
    const shown = stackNow(pantryItemId);
    const isSaid = !!before && !!shown && hasMoved(before, shown);
    if (isSaid) sayChange(before, shown, change);
    const settled = await sending;
    const after = stackNow(pantryItemId);
    if (!isSaid && settled.status !== 'failed' && before && after) {
      sayChange(before, after, change, settled.status);
    }
    return settled;
  };

  const sayAdded = (
    { stack, amount, hasJoined }: AddedStock,
    expiresOn: string | null,
    status?: SettleStatus,
  ) => {
    const joined = hasJoined && amountText(amount);
    // A stack the add made is dated by it; one it joined, by its soonest stock.
    const day =
      status === 'applied' && !hasJoined
        ? stack.expiresOn
        : estimatedExpiryOf(stack, todayKey());
    say(stack, [
      joined
        ? t('stockChange.joined', { amount: joined })
        : t('stockChange.added'),
      expiresOn ? null : estimateText(day, status),
    ]);
  };

  /**
   * Sends an add under the stack id minted for it and says where it landed.
   * Only the answer says how much came where the add names no unit, and whether
   * it joined stock where the pantry holds more of the food.
   */
  const tellAdded = async <Settled extends Sent & { readonly data: unknown }>(
    { id, expiresOn }: { id: string; expiresOn: string | null },
    send: () => Promise<Settled>,
  ): Promise<Settled> => {
    const sending = send();
    const added = addedStockNow(id);
    const isSaid =
      !!added && !added.mayJoin && units.get(added.amount.unitId) !== undefined;
    if (isSaid) sayAdded(added, expiresOn);
    const settled = await sending;
    if (settled.status === 'failed' || !added) return settled;
    const landedOn = answeredStackNow(settled.data);
    if (landedOn && landedOn.id !== added.stack.id) {
      const joined = { ...added, stack: landedOn, hasJoined: true };
      sayAdded(joined, expiresOn, settled.status);
    } else if (!isSaid) {
      sayAdded(addedStockNow(id) ?? added, expiresOn, settled.status);
    }
    return settled;
  };

  return { tellChange, tellAdded };
}
