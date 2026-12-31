import type { SettledFailure } from '#apollo/utils/settleMutation';
import type {
  NewPantryItem,
  NewPantryItemPreview,
  PantryAdd,
} from '#entities/pantryItem/domain/newPantryItem';
import {
  answeredStackNow,
  readHeldStackUnit,
} from '#entities/pantryItem/pantryItemData';
import { useStockMessage } from '#features/catalog/hooks/useStockMessage';
import { useUpdatePantryItem } from '#features/pantry/offline/pantryData';
import {
  STACKS_PER_ADD,
  unitIdStatedIn,
  useSendPantryIntake,
} from '#features/pantry/offline/pantryIntake';
import { useTranslation } from '#i18n';
import { useUsesWithoutAccount } from '#store/useAppStore';
import { chunked } from '#utils/chunked';
import { generateEntityId } from '#utils/generateEntityId';

/**
 * What became of an add. The caller owns the animation. An add
 * of a held product joins its stack or opens one of its own (USM-2), so it is
 * never refused as a duplicate.
 */
export type AddPantryItemOutcome =
  | { status: 'added' }
  /**
   * `reason` is the refusal as the user is told it; `field` names the input it
   * refused, when it named one.
   */
  | { status: 'rejected'; reason: string; field?: string };

const ADDED: AddPantryItemOutcome = { status: 'added' };

/** A nested field by its whole path, as its last name alone (`unit`) names no part. */
function rejectedFor(
  failure: SettledFailure | undefined,
  fallback: string,
): AddPantryItemOutcome {
  const field = failure?.fieldPath ?? failure?.field;
  return {
    status: 'rejected',
    reason: failure?.body ?? fallback,
    ...(field && { field }),
  };
}

interface AddItemOptions {
  /** What the row shows before the server answers, over what the add states. */
  local?: NewPantryItemPreview;
  /** `'alert'` tells the user about a refusal here as well as in `reason`. */
  present?: 'alert' | 'none';
  /** The refusal copy when nothing more specific describes it. */
  fallback?: string;
  /** Leaves saying what was added to the caller, which adds several at once. */
  quiet?: boolean;
  /** The id the stack is added under, where it had one before: sent twice, it is added once. */
  id?: string;
}

/**
 * The pantry's one local-first create: the row shows until the server answers,
 * and through the queue when it cannot be sent. Every add is forced: the server joins a stack of the product it holds where the amount
 * converts on facts (`MERGED`), else opens one of its own (`CREATED`).
 */
export function usePantryIntake(pantryId: string | undefined) {
  const { t } = useTranslation('pantry');

  const withoutAccount = useUsesWithoutAccount();
  const { tellAdded } = useStockMessage();
  const { updatePantryItem } = useUpdatePantryItem();
  const create = useSendPantryIntake({
    fallback: t('errors.addItemFailedRetry'),
    present: 'none',
  });

  /**
   * A create turns no alert on, and a stack it joins takes none of its levels,
   * so they follow as an edit of the stack the add landed on.
   */
  const setLevels = (
    stackId: string,
    { amount, thresholds }: NewPantryItem,
  ) => {
    if (withoutAccount || !thresholds) return;
    void updatePantryItem(stackId, {
      minQuantity: thresholds.minQuantity ?? undefined,
      restockQuantity: thresholds.restockQuantity ?? undefined,
      levelUnitId: unitIdStatedIn(amount) ?? undefined,
    });
  };

  /** Show the row, send the create, and report what became of it. */
  const addItem = async (
    itemName: string,
    stack: NewPantryItem,
    {
      local,
      present = 'none',
      fallback = t('errors.addItemFailedRetry'),
      quiet = false,
      id = generateEntityId(),
    }: AddItemOptions = {},
  ): Promise<AddPantryItemOutcome> => {
    if (!pantryId) {
      return { status: 'rejected', reason: fallback };
    }

    // A refusal naming a field reads as its localized `errors.field.*` copy.
    const send = () =>
      create.send(id, pantryId, itemName, stack, local, { fallback, present });
    const settled = await (quiet
      ? send()
      : tellAdded({ id, expiresOn: stack.expiresOn ?? null }, send));
    if (settled.status === 'failed') {
      return rejectedFor(settled.failure, fallback);
    }
    setLevels(answeredStackNow(settled.data)?.id ?? id, stack);
    return ADDED;
  };

  /**
   * Adds several stacks, told to nobody: what became of each, in the order
   * given. One refused leaves the rest added.
   */
  const addItems = async (
    adds: readonly PantryAdd[],
  ): Promise<AddPantryItemOutcome[]> => {
    const fallback = t('errors.addItemFailedRetry');
    if (!pantryId) return adds.map(() => rejectedFor(undefined, fallback));
    const outcomes: AddPantryItemOutcome[] = [];
    for (const page of chunked(adds, STACKS_PER_ADD)) {
      const settled = await create.sendMany(pantryId, page);
      const refusedAll = settled.status === 'failed';
      page.forEach((_, at) => {
        const failure = refusedAll
          ? settled.failure
          : settled.refusedElements?.get(at);
        outcomes.push(
          refusedAll || failure ? rejectedFor(failure, fallback) : ADDED,
        );
      });
    }
    return outcomes;
  };

  /** The unit this pantry holds `itemId` in, a counted stack first; null if none. */
  const heldUnitOf = (itemId: string) => readHeldStackUnit(pantryId, itemId);

  return { addItem, addItems, adding: create.sending, heldUnitOf };
}
