/** Where completing a list moved what was not bought, and what puts it back. */
import { eq } from 'drizzle-orm';
import { sameValue } from '#apollo/pendingWrites/conflictRead';
import { resolveCurrency } from '#domain/money';
import { sameFood } from '#domain/sameFood';
import { snapStock } from '#entities/pantryItem/domain/stockDisplay';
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
import { quantityIn } from '#entities/unit/domain/conversion';
import { pieceUnitIn } from '#entities/unit/domain/pieceUnit';
import { unitIndexIn } from '#entities/unit/unitData';
import { readHeldLines } from '#features/shoppingList/cache/copySource';
import { listFromTemplate } from '#features/shoppingList/utils/listFromTemplate';
import { movedLineId } from '#features/shoppingList/utils/movedLineId';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import { NEW_ROW_VERSION } from '#replica/rowDefaults';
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
  /** The moved lines, to add to the completed list again. */
  readonly lines: readonly NewListLine[];
  /** It as the move left it. */
  readonly after: ShoppingListItemRow;
  /** It as it was, where the move is all that changed it. */
  readonly before: ShoppingListItemRow | null;
  /** Its amount before, in its unit: 0 for one the move made, null for one not known. */
  readonly had: number | null;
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
  /** Lines the move made, still as it left them. */
  readonly made: readonly string[];
  /** The rest without what the move put on them. */
  readonly edits: readonly { readonly id: string; readonly edit: LineEdit }[];
  /** How many can't be told from what came before or since, and stay. */
  readonly kept: number;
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

/**
 * The line of the other list a moved one is on: one the move made, or one it
 * joined. Null where the rows can't tell: the server has yet to say whether it
 * joins one, or the one it joined was bought.
 */
function landedOn(
  line: ShoppingListItemRow,
  { targetId, listed }: BeforeMove,
  now: readonly ShoppingListItemRow[],
): ShoppingListItemRow | null {
  const isSame = (other: ShoppingListItemRow) =>
    sameFood(foodOf(other), foodOf(line));
  const mintedId = movedLineId(targetId, line.id);
  const minted = now.find(({ id }) => id === mintedId);
  const same = listed.filter(isSame);
  const held = same.find(other => !other.isPurchased);
  if (same.length > 0 && (minted || !held)) return null;
  // One the device didn't hold, or taken off that list before, has an id of its own.
  const toBuy = now.filter(other => !other.isPurchased && isSame(other));
  return minted ?? toBuy.find(({ id }) => id === held?.id) ?? toBuy[0] ?? null;
}

/** What `moved` come to in the unit `line` counts in; null where one doesn't convert. */
function amountOn(
  line: ShoppingListItemRow,
  moved: readonly ShoppingListItemRow[],
): number | null {
  const units = unitIndexIn(heldReplica());
  const pieceId = pieceUnitIn(units.values())?.id ?? '';
  const unitId = lineUnitIdOf(line) ?? pieceId;
  return moved.reduce<number | null>((sum, one) => {
    const amount = {
      quantity: one.quantity?.value ?? 1,
      unitId: lineUnitIdOf(one) ?? pieceId,
    };
    const added = quantityIn(amount, unitId, units);
    return sum === null || added === null ? null : sum + added;
  }, 0);
}

/** `after`, which `moved` are on, beside what the list held before. */
function stoodBefore(
  after: ShoppingListItemRow,
  moved: readonly ShoppingListItemRow[],
  { targetId, listed }: BeforeMove,
): Pick<Landing, 'before' | 'had'> {
  const held = listed.find(({ id }) => id === after.id);
  const isMade =
    after.version <= NEW_ROW_VERSION &&
    moved.some(({ id }) => movedLineId(targetId, id) === after.id);
  if (!held && isMade) return { before: null, had: 0 };
  // Each change counts its version up by one: past that, others changed it too.
  if (held && after.version <= held.version + 1) {
    return { before: held, had: held.quantity?.value ?? 0 };
  }
  const added = amountOn(after, moved);
  const had =
    added === null ? 0 : snapStock((after.quantity?.value ?? 0) - added);
  // Nothing over the move's amount may be a line bought or taken off before.
  return { before: null, had: had > 0 ? had : null };
}

/** What the completion did with the unbought lines, read once it stands. */
export function unboughtMoveSince(before: BeforeMove): UnboughtMove {
  const { sourceId, targetId, unbought, added } = before;
  const left = new Set(linesOn(sourceId).map(({ id }) => id));
  const gone = unbought.filter(({ id }) => !left.has(id));
  const now = linesOn(targetId);
  const landed = new Map<
    string,
    Pick<Landing, 'after' | 'lines'> & { moved: readonly ShoppingListItemRow[] }
  >();
  let isExact = true;
  for (const line of gone) {
    const after = landedOn(line, before, now);
    const again = added?.get(line.id);
    if (after && again) {
      const { moved = [], lines = [] } = landed.get(after.id) ?? {};
      landed.set(after.id, {
        after,
        moved: [...moved, line],
        lines: [...lines, again],
      });
    } else isExact = false;
  }
  return {
    moved: gone.length,
    stayed: unbought.length - gone.length,
    undo: isExact
      ? [...landed.values()].map(({ after, moved, lines }) => ({
          lines,
          after,
          ...stoodBefore(after, moved, before),
        }))
      : null,
  };
}

/** Those still to buy: what was bought since stays with the shop that bought it. */
export const stillToBuy = (landings: readonly Landing[]): Landing[] =>
  landings.filter(
    ({ after: { id } }) => !heldRow(SHOPPING_LIST_ITEM_TABLE, id)?.isPurchased,
  );

const isSameAmount = (one: ShoppingListItemRow, other: ShoppingListItemRow) =>
  one.quantity?.value === other.quantity?.value &&
  one.quantity?.unitId === other.quantity?.unitId;

/** What a person or an add changes of a line besides its amount. */
const CONTENTS: readonly (keyof ShoppingListItemRow)[] = [
  'itemName',
  'isPurchased',
  'brand',
  'notes',
  'packageSize',
  'priceEstimate',
  'priority',
  'storeInfo',
  'unitLabel',
];

/** What else a moved line changes of one it joins, and the edit that puts it back. */
const TAKEN: readonly {
  readonly field: keyof ShoppingListItemRow;
  readonly restored: (line: ShoppingListItemRow) => LineEdit;
}[] = [
  { field: 'unitLabel', restored: ({ unitLabel }) => ({ unitLabel }) },
  { field: 'notes', restored: ({ notes }) => ({ notes }) },
  {
    field: 'priceEstimate',
    restored: ({ priceEstimate }) => ({
      pricing: { estimatedPrice: estimatedPriceOf(priceEstimate) },
    }),
  },
  {
    field: 'packageSize',
    restored: ({ packageSize }) => ({
      netWeight: {
        netWeight: packageSize?.value ?? null,
        netWeightUnitId: packageSize?.unit.id,
      },
    }),
  },
  { field: 'positionKey', restored: ({ positionKey }) => ({ positionKey }) },
];

/** A line's amount as an edit states it. */
const amountAsItWas = (line: ShoppingListItemRow): LineEdit => {
  const unitId = line.quantity && lineUnitIdOf(line);
  return {
    quantity: line.quantityInput ?? line.quantity?.value ?? null,
    ...(unitId && { unit: { id: unitId } }),
  };
};

/** `now`'s amount without the move's; null where it can't be told from the rest. */
function amountLeft(
  { after, before, had }: Landing,
  now: ShoppingListItemRow,
): LineEdit | null {
  if (had === null) return null;
  const added = (after.quantity?.value ?? 0) - had;
  if (before && added === 0) return {};
  if (before && isSameAmount(now, after)) return amountAsItWas(before);
  const left = snapStock((now.quantity?.value ?? 0) - added);
  return left > 0 && now.quantity?.unitId === after.quantity?.unitId
    ? { quantity: left }
    : null;
}

/** `now` without what the move put on it, what came since left as it is. */
function withoutMoved(
  landing: Landing,
  now: ShoppingListItemRow,
): LineEdit | null {
  const { after, before } = landing;
  const amount = amountLeft(landing, now);
  if (!amount || !before) return amount;
  // An amount the line's unit can't count is written in its notes.
  const isNoted =
    amount.quantity === undefined && !sameValue(before.notes, after.notes);
  if (isNoted && !sameValue(after.notes, now.notes)) return null;
  return TAKEN.filter(
    ({ field }) =>
      !sameValue(before[field], after[field]) &&
      sameValue(after[field], now[field]),
  ).reduce((edit, { restored }) => ({ ...edit, ...restored(before) }), amount);
}

/** What takes `landings` off the other list, as it stands. */
export function takeOffOf(
  targetId: string,
  landings: readonly Landing[],
): TakeOff {
  const lines = linesOn(targetId);
  const made: string[] = [];
  const edits: { id: string; edit: LineEdit }[] = [];
  let kept = 0;
  for (const landing of landings) {
    const { after, before, had } = landing;
    const { id } = after;
    const now = lines.find(line => line.id === id);
    const isUnchanged =
      now !== undefined &&
      isSameAmount(now, after) &&
      CONTENTS.every(field => sameValue(after[field], now[field]));
    if (!now) {
      // The server may have put it on a line the device had yet to see.
      const isOnAnother = lines.some(
        line => !line.isPurchased && sameFood(foodOf(line), foodOf(after)),
      );
      if (isOnAnother) kept += 1;
    } else if (!before && had === 0 && isUnchanged) made.push(id);
    else {
      const edit = withoutMoved(landing, now);
      if (!edit) kept += 1;
      else if (Object.keys(edit).length > 0) edits.push({ id, edit });
    }
  }
  return { made, edits, kept };
}
