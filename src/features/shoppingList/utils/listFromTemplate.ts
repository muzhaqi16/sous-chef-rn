import { generateEntityId } from '#utils/generateEntityId';
import type { Money } from '#domain/money';
import type { NewListLine } from '#entities/shoppingList/domain/listLine';
import type { NewShoppingList } from '#entities/shoppingList/domain/shoppingList';

/** One line of the list being copied, as `copySource_shoppingList` caches it. */
export interface CopyableLine {
  id: string;
  itemName?: string | null;
  quantity?: number | null;
  quantityInput?: string | null;
  categoryName?: string | null;
  notes?: string | null;
  unitLabel?: string | null;
  unitId?: string | null;
  itemId?: string | null;
  positionKey?: string | null;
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
  mintId?: () => string;
}

/**
 * A cached list as the create-plus-lines it implies, mirroring the server's copy:
 * settings and every line, purchased included, landing unpurchased. The server
 * fills `basedOnTemplateId`, `shareCount`, line `priority` and price estimates.
 */
export function listFromTemplate(
  source: CopyableList,
  options: CopyOptions,
): DerivedList {
  const mint = options.mintId ?? generateEntityId;
  const skipped: DerivedList['skipped'] = [];
  const lines: NewListLine[] = [];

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
    });
  }

  return {
    list: {
      name: options.name,
      ...(source.description != null && { description: source.description }),
      // A budget in another currency is not the new list's: it is left out.
      ...(source.budgetAmount?.currencyCode === options.currency && {
        budget: source.budgetAmount,
      }),
      ...(source.tags != null && { tags: source.tags }),
      ...(source.homeId != null && { homeId: source.homeId }),
    },
    lines,
    skipped,
  };
}
