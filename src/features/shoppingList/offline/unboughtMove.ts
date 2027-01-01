/** Where completing a list moved what was not bought, and what puts it back. */
import { eq } from 'drizzle-orm';
import { resolveCurrency } from '#domain/money';
import { sameFood } from '#domain/sameFood';
import type { LineEdit } from '#entities/shoppingList/domain/lineAdd';
import type { NewListLine } from '#entities/shoppingList/domain/listLine';
import { estimatedPriceOf } from '#entities/shoppingList/listedLine';
import { lineUnitIdOf } from '#entities/shoppingList/lineQuantity';
import {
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

/** A line of the other list that took a moved one's amount, as it was. */
interface JoinedLine {
  readonly id: string;
  readonly before: LineEdit;
}

/** What puts a move back. */
export interface MoveUndo {
  /** The lines to add to the completed list again. */
  readonly lines: readonly NewListLine[];
  /** The lines the move made on the other list. */
  readonly made: readonly string[];
  readonly joined: readonly JoinedLine[];
}

/** What became of a completed list's unbought lines. */
export interface UnboughtMove {
  readonly moved: number;
  /** Those the other list could not take. */
  readonly stayed: number;
  /** Null where the other list can't be put back exactly as it was. */
  readonly undo: MoveUndo | null;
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

/** What the other list's line said before it took a moved one. */
const asItWas = (line: ShoppingListItemRow): JoinedLine => {
  const unitId = lineUnitIdOf(line);
  return {
    id: line.id,
    before: {
      quantity: line.quantityInput ?? line.quantity?.value ?? null,
      ...(unitId && { unit: { id: unitId }, unitLabel: line.unitLabel }),
      notes: line.notes,
      pricing: { estimatedPrice: estimatedPriceOf(line.priceEstimate) },
    },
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
): { made: string } | { joined: JoinedLine } | null {
  const isSame = (other: ShoppingListItemRow) =>
    sameFood(foodOf(other), foodOf(line));
  const mintedId = movedLineId(targetId, line.id);
  const isMinted = now.some(({ id }) => id === mintedId);
  const same = listed.filter(isSame);
  if (same.length === 0) {
    // One taken off that list before returns under the id it had.
    const made = isMinted ? mintedId : now.find(isSame)?.id;
    return made === undefined ? null : { made };
  }
  const held = same.find(other => !other.isPurchased);
  return isMinted || !held ? null : { joined: asItWas(held) };
}

/** What the completion did with the unbought lines, read once it stands. */
export function unboughtMoveSince(before: BeforeMove): UnboughtMove {
  const { sourceId, targetId, unbought, added } = before;
  const left = new Set(linesOn(sourceId).map(({ id }) => id));
  const gone = unbought.filter(({ id }) => !left.has(id));
  const now = linesOn(targetId);
  const landings = gone.map(line => landingOf(line, before, now));
  const lines = gone.flatMap(({ id }) => added?.get(id) ?? []);
  const isExact =
    lines.length === gone.length && landings.every(landing => landing !== null);
  return {
    moved: gone.length,
    stayed: unbought.length - gone.length,
    undo: isExact
      ? {
          lines,
          made: landings.flatMap(landing =>
            'made' in landing ? [landing.made] : [],
          ),
          joined: landings.flatMap(landing =>
            'joined' in landing ? [landing.joined] : [],
          ),
        }
      : null,
  };
}
