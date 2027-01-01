/** Where completing a list moved what was not bought, and what puts it back. */
import { eq } from 'drizzle-orm';
import { resolveCurrency } from '#domain/money';
import { sameFood } from '#domain/sameFood';
import type { LineEdit } from '#entities/shoppingList/domain/lineAdd';
import type { NewListLine } from '#entities/shoppingList/domain/listLine';
import { estimatedPriceOf } from '#entities/shoppingList/listedLine';
import { lineUnitIdOf } from '#entities/shoppingList/lineQuantity';
import {
  SHOPPING_LIST_ITEM_TABLE,
  SHOPPING_LIST_TABLE,
  shoppingListItemRows,
  type ShoppingListItemRow,
} from '#entities/shoppingList/listRows.generated';
import { readHeldLines } from '#features/shoppingList/cache/copySource';
import { listFromTemplate } from '#features/shoppingList/utils/listFromTemplate';
import { movedLineId } from '#features/shoppingList/utils/movedLineId';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import { heldRow } from '#replica/useRow';
import { preferredCurrency } from '#store/preferenceAccessors';

/** Both lists' lines before the move. */
interface BeforeMove {
  readonly sourceId: string;
  readonly targetId: string;
  readonly unbought: readonly ShoppingListItemRow[];
  /** What the other list held. */
  readonly listed: readonly ShoppingListItemRow[];
  /** The unbought lines as an add puts them back, by id; null where one can't be. */
  readonly added: ReadonlyMap<string, NewListLine> | null;
}

/** A line of the other list that moved ones are on, and what puts them back. */
export interface Landing {
  readonly id: string;
  /** The moved lines, to add to the completed list again. */
  readonly lines: readonly NewListLine[];
  /** What it said before it took their amount; null for a line the move made. */
  readonly before: LineEdit | null;
}

/** What became of a completed list's unbought lines. */
export interface UnboughtMove {
  readonly moved: number;
  /** Those the other list could not take. */
  readonly stayed: number;
  /** Null where the other list can't be put back exactly as it was. */
  readonly undo: readonly Landing[] | null;
}

/** What takes moved lines off the other list again. */
interface TakeOff {
  /** The list holds nothing else. */
  readonly isWholeList: boolean;
  readonly made: readonly string[];
  readonly joined: readonly {
    readonly id: string;
    readonly before: LineEdit;
  }[];
}

const linesOn = (listId: string): ShoppingListItemRow[] => {
  const store = heldReplica();
  return store
    ? rowDb(store)
        .select()
        .from(shoppingListItemRows)
        .where(eq(shoppingListItemRows.listId, listId))
        .all()
    : [];
};

const foodOf = ({ item, itemName }: ShoppingListItemRow) => ({
  itemId: item?.id ?? null,
  name: itemName ?? '',
});

function addedAgain(
  sourceId: string,
  unbought: readonly ShoppingListItemRow[],
): BeforeMove['added'] {
  const row = heldRow(SHOPPING_LIST_TABLE, sourceId);
  const held = readHeldLines(sourceId);
  // The server moves a line the device doesn't hold, which no Undo could add.
  if (!row || !held || row.totalItems - row.completedItems > unbought.length) {
    return null;
  }
  const ids = new Set(unbought.map(({ id }) => id));
  const source = held.lines.filter(({ id }) => ids.has(id));
  const { lines, skipped } = listFromTemplate(
    { ...held, lines: source },
    {
      name: held.name,
      currency: resolveCurrency(row.currencyCode, preferredCurrency()),
    },
  );
  if (skipped.length > 0) return null;
  return new Map(
    lines.flatMap((line, at): [string, NewListLine][] => {
      const from = source[at];
      return from ? [[from.id, line]] : [];
    }),
  );
}

/** The two lists as they stand, read before the completion is made. */
export function beforeMove(sourceId: string, targetId: string): BeforeMove {
  const unbought = linesOn(sourceId).filter(line => !line.isPurchased);
  return {
    sourceId,
    targetId,
    unbought,
    listed: linesOn(targetId),
    added: addedAgain(sourceId, unbought),
  };
}

/** All that taking a moved line changes of the other list's, as it was. */
const asItWas = (line: ShoppingListItemRow): LineEdit => {
  const unitId = line.quantity && lineUnitIdOf(line);
  return {
    quantity: line.quantityInput ?? line.quantity?.value ?? null,
    ...(unitId && { unit: { id: unitId } }),
    unitLabel: line.unitLabel,
    notes: line.notes,
    pricing: { estimatedPrice: estimatedPriceOf(line.priceEstimate) },
    netWeight: {
      netWeight: line.packageSize?.value ?? null,
      netWeightUnitId: line.packageSize?.unit.id,
    },
    positionKey: line.positionKey,
  };
};

/**
 * Where a moved line landed on the other list: a line the move made, or one it
 * joined. Null where that can't be told from the rows: the server has yet to
 * say whether it joins one, or the one it joined was bought.
 */
function landingOf(
  line: ShoppingListItemRow,
  { targetId, listed }: BeforeMove,
  now: readonly ShoppingListItemRow[],
): Pick<Landing, 'id' | 'before'> | null {
  const isSame = (other: ShoppingListItemRow) =>
    sameFood(foodOf(other), foodOf(line));
  const mintedId = movedLineId(targetId, line.id);
  const isMinted = now.some(({ id }) => id === mintedId);
  const same = listed.filter(isSame);
  if (same.length === 0) {
    // One taken off that list before returns under the id it had.
    const id = isMinted ? mintedId : now.find(isSame)?.id;
    return id === undefined ? null : { id, before: null };
  }
  const held = same.find(other => !other.isPurchased);
  return isMinted || !held ? null : { id: held.id, before: asItWas(held) };
}

/** What the completion did with the unbought lines, read once it stands. */
export function unboughtMoveSince(before: BeforeMove): UnboughtMove {
  const { sourceId, targetId, unbought, added } = before;
  const left = new Set(linesOn(sourceId).map(({ id }) => id));
  const gone = unbought.filter(({ id }) => !left.has(id));
  const now = linesOn(targetId);
  const landings = new Map<string, Landing>();
  let isExact = true;
  for (const line of gone) {
    const landing = landingOf(line, before, now);
    const again = added?.get(line.id);
    if (landing && again) {
      const lines = landings.get(landing.id)?.lines ?? [];
      landings.set(landing.id, { ...landing, lines: [...lines, again] });
    } else isExact = false;
  }
  return {
    moved: gone.length,
    stayed: unbought.length - gone.length,
    undo: isExact ? [...landings.values()] : null,
  };
}

/** Those still to buy: what was bought since stays with the shop that bought it. */
export const stillToBuy = (landings: readonly Landing[]): Landing[] =>
  landings.filter(
    ({ id }) => !heldRow(SHOPPING_LIST_ITEM_TABLE, id)?.isPurchased,
  );

/** What takes `landings` off the other list, as it stands. */
export function takeOffOf(
  targetId: string,
  landings: readonly Landing[],
): TakeOff {
  const lines = linesOn(targetId);
  const listed = new Set(lines.map(({ id }) => id));
  const made = new Set<string>();
  const joined: { id: string; before: LineEdit }[] = [];
  for (const { id, before } of landings) {
    // One taken off since has nothing to put back.
    if (!listed.has(id)) continue;
    if (before) joined.push({ id, before });
    else made.add(id);
  }
  const list = heldRow(SHOPPING_LIST_TABLE, targetId);
  return {
    // Its count tells of lines the device doesn't hold.
    isWholeList:
      !!list &&
      list.totalItems <= lines.length &&
      lines.every(({ id }) => made.has(id)),
    made: [...made],
    joined,
  };
}
