import { generateEntityId } from '#utils/generateEntityId';
import type { Money } from '#domain/money';
import type { NewListLine } from '#entities/shoppingList/domain/listLine';
import type { NewShoppingList } from '#entities/shoppingList/domain/shoppingList';

/** One line of the list being copied, as the device holds it. */
export interface CopyableLine extends Omit<NewListLine, 'name' | 'source'> {
  readonly itemName?: string | null;
}

/** The list being copied, settings and lines together. */
export interface CopyableList {
  id: string;
  name: string;
  description?: string | null;
  budgetAmount?: Money | null;
  tags?: string[] | null;
  homeId?: string | null;
  lines: CopyableLine[];
}

export type CopySkipReason = 'line-names-nothing';

export interface DerivedList {
  /** No `id`: the create mints the list's own key. */
  list: NewShoppingList;
  lines: NewListLine[];
  skipped: Array<{ sourceId: string; reason: CopySkipReason }>;
}

interface CopyOptions {
  /** Already resolved and localized by the caller. */
  name: string;
  /** The new list's currency: its creator's preferred. */
  currency: string;
  /** The new list's home; left out, the source's. */
  homeId?: string | null;
  mintId?: () => string;
}

/**
 * A held list as the create-plus-lines it implies: its settings and every line
 * with its details, purchased included, landing unpurchased. The API refuses a
 * line naming a store its list's home can't see, so stores stay behind when the
 * copy goes to another home.
 */
export function listFromTemplate(
  source: CopyableList,
  options: CopyOptions,
): DerivedList {
  const mint = options.mintId ?? generateEntityId;
  const skipped: DerivedList['skipped'] = [];
  const lines: NewListLine[] = [];
  const homeId = options.homeId === undefined ? source.homeId : options.homeId;
  const keepsHome = (homeId ?? null) === (source.homeId ?? null);
  // An amount in another currency is not the new list's: it is left out.
  const inNewCurrency = (money: Money | null | undefined) =>
    money?.currencyCode === options.currency ? money : null;
  const budget = inNewCurrency(source.budgetAmount);

  for (const line of source.lines) {
    // One naming neither a catalog item nor a typed name is reported rather
    // than sent blank.
    if (!line.itemId && !line.itemName) {
      skipped.push({ sourceId: line.id, reason: 'line-names-nothing' });
      continue;
    }
    lines.push({
      id: mint(),
      name: line.itemName ?? '',
      itemId: line.itemId,
      unitId: line.unitId,
      unitLabel: line.unitLabel,
      quantity: line.quantity,
      quantityInput: line.quantityInput,
      categoryName: line.categoryName,
      notes: line.notes,
      positionKey: line.positionKey,
      brandName: line.brandName,
      netWeight: line.netWeight,
      netWeightUnitId: line.netWeightUnitId,
      priority: line.priority,
      estimatedPrice: inNewCurrency(line.estimatedPrice),
      preferredStore: keepsHome ? line.preferredStore : null,
      movedToAisle: line.movedToAisle,
    });
  }

  return {
    list: {
      name: options.name,
      ...(source.description != null && { description: source.description }),
      ...(budget && { budget }),
      ...(source.tags != null && { tags: source.tags }),
      ...(homeId != null && { homeId }),
    },
    lines,
    skipped,
  };
}
