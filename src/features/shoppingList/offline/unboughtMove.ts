/** Where completing a list moved what was not bought, and what puts it back. */
import { eq } from 'drizzle-orm';
import { sameValue } from '#apollo/pendingWrites/conflictRead';
import { resolveCurrency } from '#domain/money';
import { sameFood } from '#domain/sameFood';
import { snapStock } from '#entities/pantryItem/domain/stockDisplay';
import type { LineEdit } from '#entities/shoppingList/domain/lineAdd';
import type { NewListLine } from '#entities/shoppingList/domain/listLine';
import { estimatedPriceOf } from '#entities/shoppingList/listedLine';
import {
  SHOPPING_LIST_ITEM_TABLE,
  SHOPPING_LIST_TABLE,
  shoppingListItemRows,
  type ShoppingListItemRow,
} from '#entities/shoppingList/listRows.generated';
import { readHeldLines } from '#features/shoppingList/cache/copySource';
import type { CompleteShoppingListMutation } from '#features/shoppingList/graphql/shoppingList.generated';
import { listFromTemplate } from '#features/shoppingList/utils/listFromTemplate';
import { movedLineId } from '#features/shoppingList/utils/movedLineId';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import { heldRow } from '#replica/useRow';
import { preferredCurrency } from '#store/preferenceAccessors';
import type { CompletionPayload } from './replayReconcilers';

/** What a completion answered for a line it was to move. */
export type LineMoved = CompletionPayload['movedLines'][number];

/** The lines an answer tells of; none without one. */
export const linesMovedIn = (
  data: CompleteShoppingListMutation | null | undefined,
): readonly LineMoved[] => {
  const payload = data?.completeShoppingList;
  return payload?.__typename === 'CompleteShoppingListPayload'
    ? payload.movedLines
    : [];
};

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

/**
 * What a line held before moved ones joined it. Its unit's label is known only
 * where the device held the line as the move found it, and its barcode only
 * where the server answered.
 */
type LineBefore = Pick<
  ShoppingListItemRow,
  'notes' | 'packageSize' | 'positionKey' | 'priceEstimate' | 'quantityInput'
> &
  Partial<Pick<ShoppingListItemRow, 'unitLabel'>> & {
    readonly upc?: string | null;
    readonly quantity: Pick<
      NonNullable<ShoppingListItemRow['quantity']>,
      'unitId' | 'value'
    > | null;
  };

/** Where a moved line is on the other list. */
interface Landed {
  /** The line as the move left it. */
  readonly after: ShoppingListItemRow;
  /** What it held before; null for one the move put there. */
  readonly before: LineBefore | null;
  /** It can't go back to what it was: bought there, or changed since by others. */
  readonly stays: boolean;
}

/** A line of the other list that moved ones are on, and what puts them back. */
export interface Landing extends Landed {
  /** The moved lines, to add to the completed list again. */
  readonly lines: readonly NewListLine[];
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
  /** Lines the move put there, holding what it left them with. */
  readonly made: readonly { readonly id: string; readonly version: number }[];
  /** The rest without what the move put on them. */
  readonly edits: readonly { readonly id: string; readonly edit: LineEdit }[];
  /** How many stay, as what the move put there can't be taken off alone. */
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
 * Where a moved line is as the device moved it: a line it made, or one it
 * joined. Null where only the server can say: whether it joins one, or takes up
 * one that was bought.
 */
function landedHere(
  line: ShoppingListItemRow,
  { targetId, listed }: BeforeMove,
  now: readonly ShoppingListItemRow[],
): Landed | null {
  const same = listed.filter(other => sameFood(foodOf(other), foodOf(line)));
  const held = same.find(other => !other.isPurchased) ?? null;
  const mintedId = movedLineId(targetId, line.id);
  const minted = now.find(({ id }) => id === mintedId);
  if (same.length > 0 && (minted || !held)) return null;
  const after = minted ?? now.find(({ id }) => id === held?.id);
  return after ? { after, before: held, stays: false } : null;
}

/** Where the server says a moved line is. */
function landedThere(
  { shoppingListItem, landedVersion, lineBeforeMerge }: LineMoved,
  { listed }: BeforeMove,
  now: readonly ShoppingListItemRow[],
): Landed | null {
  const after = now.find(({ id }) => id === shoppingListItem?.id);
  if (!after) return null;
  const isAsLanded = after.version === landedVersion;
  if (!lineBeforeMerge) return { after, before: null, stays: !isAsLanded };
  const { isPurchased, unitPrice, ...held } = lineBeforeMerge;
  // Each change counts its version up by one: past that, others changed it too.
  const asFound = listed.find(
    ({ id, version }) => id === after.id && version + 1 === landedVersion,
  );
  return {
    after,
    before: {
      ...held,
      priceEstimate: { __typename: 'PriceEstimate', unitPrice },
      unitLabel: asFound?.unitLabel,
    },
    stays: isPurchased || !isAsLanded,
  };
}

/**
 * What the completion did with the unbought lines, read once it stands: as the
 * server answered, or as the device has it until then.
 */
export function unboughtMoveSince(
  before: BeforeMove,
  answered: readonly LineMoved[],
): UnboughtMove {
  const { sourceId, targetId, unbought, added } = before;
  const left = new Set(linesOn(sourceId).map(({ id }) => id));
  const gone = unbought.filter(({ id }) => !left.has(id));
  const now = linesOn(targetId);
  const landings = new Map<string, Landing>();
  let isExact = true;
  for (const line of gone) {
    const answer = answered.find(
      ({ shoppingListItemId }) => shoppingListItemId === line.id,
    );
    const landed = answer
      ? landedThere(answer, before, now)
      : landedHere(line, before, now);
    const again = added?.get(line.id);
    if (landed && again) {
      const { id } = landed.after;
      const lines = [...(landings.get(id)?.lines ?? []), again];
      landings.set(id, { ...landed, lines });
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
  readonly field: Exclude<
    keyof LineBefore,
    'quantity' | 'quantityInput' | 'upc'
  >;
  readonly restored: (line: LineBefore) => LineEdit;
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
const amountAsItWas = ({ quantity, quantityInput }: LineBefore): LineEdit => ({
  quantity: quantityInput ?? quantity?.value ?? null,
  ...(quantity?.unitId && { unit: { id: quantity.unitId } }),
});

/** `now`'s amount without the move's; null where it can't be told from the rest. */
function amountLeft(
  { after, before }: Landing,
  now: ShoppingListItemRow,
): LineEdit | null {
  const added = (after.quantity?.value ?? 0) - (before?.quantity?.value ?? 0);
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
  // No row holds a barcode: only the version tells that nobody changed it since.
  const { upc } = before;
  const isAsLanded = now.version === after.version;
  const edit = isAsLanded && upc !== undefined ? { ...amount, upc } : amount;
  return TAKEN.filter(
    ({ field }) =>
      before[field] !== undefined &&
      !sameValue(before[field], after[field]) &&
      sameValue(after[field], now[field]),
  ).reduce((all, { restored }) => ({ ...all, ...restored(before) }), edit);
}

/** What takes `landings` off the other list, as it stands. */
export function takeOffOf(
  targetId: string,
  landings: readonly Landing[],
): TakeOff {
  const lines = linesOn(targetId);
  const made: { id: string; version: number }[] = [];
  const edits: { id: string; edit: LineEdit }[] = [];
  let kept = 0;
  for (const landing of landings) {
    const { after, before, stays } = landing;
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
    } else if (!stays && !before && isUnchanged) {
      made.push({ id, version: now.version });
    } else {
      const edit = stays ? null : withoutMoved(landing, now);
      if (!edit) kept += 1;
      else if (Object.keys(edit).length > 0) edits.push({ id, edit });
    }
  }
  return { made, edits, kept };
}
