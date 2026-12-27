import {
  awaitsPantry,
  type LinePurchase,
} from '#entities/shoppingList/domain/listLine';
import type { PurchaseStore } from '#entities/shoppingList/domain/purchase';

/** A line as far as where it was bought, and who ticked it. */
interface BoughtLine {
  readonly id: string;
  readonly purchaseInfo: Pick<
    LinePurchase,
    'isPurchased' | 'movedToPantryAt' | 'purchasedBy' | 'store'
  >;
}

/** Stores picked for bought lines and not saved yet, by the line's id. */
export type StorePicks = ReadonlyMap<string, PurchaseStore>;

/** The lines bought at one store; null for those naming none. */
export interface StoreLines<TLine> {
  readonly store: PurchaseStore | null;
  readonly lines: readonly TLine[];
}

/** Bought lines that were bought at `store` after all. */
export interface StoreCorrection {
  readonly store: PurchaseStore;
  readonly lineIds: readonly string[];
}

/**
 * Whether a person may correct where a line was bought: until it is in the
 * pantry, whoever may edit the list's items, and whoever ticked it while they
 * may tick.
 */
export const canCorrectStore = (
  line: Pick<BoughtLine, 'purchaseInfo'>,
  may: { readonly canEditItems: boolean; readonly canMarkPurchased: boolean },
  userId: string | null | undefined,
): boolean =>
  awaitsPantry(line) &&
  (may.canEditItems ||
    (may.canMarkPurchased &&
      !!userId &&
      line.purchaseInfo.purchasedBy?.id === userId));

/**
 * Whether a bought line's store shows: one it has, else the offer to add one,
 * which prices on makes to whoever may correct it.
 */
export const showsStore = (
  store: PurchaseStore | null,
  mayCorrect: boolean,
  pricesOn: boolean,
): boolean => store !== null || (mayCorrect && pricesOn);

/** `lines` by the store each was bought at, or picked for since; none last. */
export function linesByStore<TLine extends BoughtLine>(
  lines: readonly TLine[],
  picks: StorePicks,
): StoreLines<TLine>[] {
  const groups = new Map<
    string | null,
    { store: PurchaseStore | null; lines: TLine[] }
  >();
  for (const line of lines) {
    const store = picks.get(line.id) ?? line.purchaseInfo.store;
    const group = groups.get(store?.id ?? null);
    if (group) group.lines.push(line);
    else groups.set(store?.id ?? null, { store, lines: [line] });
  }
  return [...groups.values()].sort((a, b) =>
    a.store && b.store
      ? a.store.name.localeCompare(b.store.name)
      : Number(!a.store) - Number(!b.store),
  );
}

/** What `picks` correct: a line already bought at the store picked needs none. */
export function storeCorrections(
  lines: readonly BoughtLine[],
  picks: StorePicks,
): StoreCorrection[] {
  const moved = lines.filter(({ id, purchaseInfo }) => {
    const picked = picks.get(id);
    return picked !== undefined && picked.id !== purchaseInfo.store?.id;
  });
  return linesByStore(moved, picks).flatMap(({ store, lines: corrected }) =>
    store ? [{ store, lineIds: corrected.map(({ id }) => id) }] : [],
  );
}
