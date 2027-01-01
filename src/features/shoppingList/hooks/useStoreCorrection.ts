import type { ListedLine } from '#entities/shoppingList/domain/listLine';
import type { PurchaseStore } from '#entities/shoppingList/domain/purchase';
import {
  canCorrectStore,
  showsStore,
} from '#features/shoppingList/domain/boughtByStore';
import { useCorrectPurchaseStore } from '#features/shoppingList/offline/listWrites';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';
import { useUserId } from '#store/useAppStore';
import { useShoppingListDetails } from './useShoppingListDetails';
import { useShoppingListPermissions } from './useShoppingListPermissions';

type BoughtLine = Pick<ListedLine, 'purchaseInfo'>;

/** Where a list's bought lines were bought, and correcting it for whoever may. */
export interface StoreCorrecting {
  /** The list's household, whose usual stores a pick lists first. */
  readonly homeId: string | null;
  readonly canCorrect: (line: BoughtLine) => boolean;
  /** Whether a bought line shows its store, or the offer to add one. */
  readonly showsStore: (line: BoughtLine) => boolean;
  /** Resolves whether the change stands; a refusal has said why. */
  readonly correct: (
    lineIds: readonly string[],
    store: PurchaseStore,
  ) => Promise<boolean>;
}

/**
 * `puttingAway`, where the food goes to the pantry with its store: a completed
 * or archived list still takes a correction there, and only there.
 */
export function useStoreCorrection(
  listId: string | undefined,
  { puttingAway = false }: { puttingAway?: boolean } = {},
): StoreCorrecting {
  const { shoppingList } = useShoppingListDetails(listId);
  const userId = useUserId();
  const permissions = useShoppingListPermissions(shoppingList, userId);
  const pricesOn = useBudgetAndPricesEnabled();
  const correct = useCorrectPurchaseStore();

  const may = puttingAway ? permissions.whenRestored : permissions;
  const canCorrect = (line: BoughtLine) => canCorrectStore(line, may, userId);

  return {
    homeId: shoppingList?.homeId ?? null,
    canCorrect,
    showsStore: line =>
      line.purchaseInfo.isPurchased &&
      showsStore(line.purchaseInfo.store, canCorrect(line), pricesOn),
    correct: (lineIds, store) =>
      listId ? correct(listId, lineIds, store) : Promise.resolve(false),
  };
}
