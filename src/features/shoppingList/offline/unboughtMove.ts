/** Where completing a list moved what was not bought, and what puts it back. */
import { eq } from 'drizzle-orm';
import { sameValue } from '#apollo/pendingWrites/conflictRead';
import { resolveCurrency } from '#domain/money';
import { sameFood } from '#domain/sameFood';
import type { NewListLine } from '#entities/shoppingList/domain/listLine';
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

/** A line of the other list that moved ones are on, and what puts them back. */
export interface Landing {
  /** The line as the move left it. */
  readonly after: ShoppingListItemRow;
  /** The move put it there, and nobody had changed it by the answer. */
  readonly isMade: boolean;
  /** The moved lines, to add to the completed list again. */
  readonly lines: readonly NewListLine[];
}

/** What became of a completed list's unbought lines. */
export interface UnboughtMove {
  readonly moved: number;
  /** Those the other list could not take. */
  readonly stayed: number;
  /** Null where one of them can't be added to the completed list again. */
  readonly undo: readonly Landing[] | null;
}

/** What takes moved lines off the other list again. */
interface TakeOff {
  /** Lines the move put there, holding what it left them with. */
  readonly made: readonly { readonly id: string; readonly version: number }[];
  /** How many stay: the list had them before, or others changed them since. */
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
 * Where a moved line is as the device moved it. The server has yet to say
 * which line it joins where the other list had one for the food, bought or not.
 */
function landedHere(
  line: ShoppingListItemRow,
  { targetId, listed }: BeforeMove,
  now: readonly ShoppingListItemRow[],
): Omit<Landing, 'lines'> | null {
  const isSame = (other: ShoppingListItemRow) =>
    sameFood(foodOf(other), foodOf(line));
  const mintedId = movedLineId(targetId, line.id);
  const after =
    now.find(({ id }) => id === mintedId) ??
    now.find(other => !other.isPurchased && isSame(other));
  return after ? { after, isMade: !listed.some(isSame) } : null;
}

/** Where the server says a moved line is. */
function landedThere(
  { shoppingListItem, landedVersion, lineBeforeMerge }: LineMoved,
  now: readonly ShoppingListItemRow[],
): Omit<Landing, 'lines'> | null {
  const after = now.find(({ id }) => id === shoppingListItem?.id);
  return after
    ? { after, isMade: !lineBeforeMerge && after.version === landedVersion }
    : null;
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
  // Put on the list by someone else, which the device had yet to see.
  const unseen = answered.filter(
    ({ shoppingListItemId }) =>
      !unbought.some(({ id }) => id === shoppingListItemId),
  );
  const unseenMoved = unseen.filter(({ didSucceed }) => didSucceed).length;
  const now = linesOn(targetId);
  const landings = new Map<string, Landing>();
  let canReturn = unseenMoved === 0;
  for (const line of gone) {
    const answer = answered.find(
      ({ shoppingListItemId }) => shoppingListItemId === line.id,
    );
    const landed = answer
      ? landedThere(answer, now)
      : landedHere(line, before, now);
    const again = added?.get(line.id);
    if (landed && again) {
      const { id } = landed.after;
      const earlier = landings.get(id);
      landings.set(id, {
        after: landed.after,
        isMade: landed.isMade && earlier?.isMade !== false,
        lines: [...(earlier?.lines ?? []), again],
      });
    } else canReturn = false;
  }
  return {
    moved: gone.length + unseenMoved,
    stayed: unbought.length - gone.length + unseen.length - unseenMoved,
    undo: canReturn ? [...landings.values()] : null,
  };
}

/** Those still to buy: what was bought since stays with the shop that bought it. */
export const stillToBuy = (landings: readonly Landing[]): Landing[] =>
  landings.filter(
    ({ after: { id } }) => !heldRow(SHOPPING_LIST_ITEM_TABLE, id)?.isPurchased,
  );

/** Its readings in each system aside, which a line made here has none of. */
const isSameAmount = (
  { quantity: one }: ShoppingListItemRow,
  { quantity: other }: ShoppingListItemRow,
): boolean => one?.value === other?.value && one?.unitId === other?.unitId;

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

/** What takes `landings` off the other list, as it stands. */
export function takeOffOf(
  targetId: string,
  landings: readonly Landing[],
): TakeOff {
  const lines = linesOn(targetId);
  const made: { id: string; version: number }[] = [];
  let kept = 0;
  for (const { after, isMade } of landings) {
    const now = lines.find(({ id }) => id === after.id);
    // The server may have put it on a line the device had yet to see.
    const isThere =
      now ??
      lines.some(
        line => !line.isPurchased && sameFood(foodOf(line), foodOf(after)),
      );
    if (
      now &&
      isMade &&
      isSameAmount(after, now) &&
      CONTENTS.every(field => sameValue(after[field], now[field]))
    ) {
      made.push({ id: now.id, version: now.version });
    } else if (isThere) kept += 1;
  }
  return { made, kept };
}

/** Whether the device holds no line of the list, bought or not. */
export const isListEmpty = (listId: string): boolean =>
  linesOn(listId).length === 0;
