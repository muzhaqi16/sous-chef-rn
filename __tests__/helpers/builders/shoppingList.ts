/**
 * Shopping lists and their lines in the app's terms. A test states only what
 * it turns on: a list is active, in no home, owned and shared by nobody named
 * (so it grants the person nothing), not the default, not repeating, with no
 * reminder, budget or store, priced in the account's currency and asking what
 * a line cost, its counts those of its lines; a line is to buy, with no unit,
 * amount or price. Every other field is the server's, completed from the SDL.
 */
import type { UnitType } from '#domain/measure';
import type { Money } from '#domain/money';
import { completionRateOf } from '#entities/shoppingList/completionRate';
import type { Aisle } from '#entities/shoppingList/domain/aisle';
import {
  SyncScopeKind,
  type CollaboratorRole,
  type ListStatus,
  type RecurringPattern,
} from '#graphql/generated/schemaTypes';
import { heldReplica } from '#replica/heldReplica';
import { reachOf } from '#replica/localReplica';
import {
  landLines,
  landLists,
  listCollaborator,
  listLine,
  listOwner,
  ownShoppingList,
  type ShoppingListNode,
} from '../fixtures/shoppingListFixtures';
import { landListSeed } from '../apolloMockProvider';
import { asAbbreviation, readingAsAbbreviation } from '../fixtures/unitLabels';
import type { FigureSeed, MeasureSeed } from './pantry';
import type { Seed } from './seed';

export interface ShoppingListLineSeed {
  id: string;
  name?: string;
  quantity?: number | null;
  /** The symbol of the unit it counts in. */
  unit?: string;
  /** The unit as typed, for a line with none of its own. */
  unitName?: string;
  /** The amount as stored, and how each system reads it. */
  amount?: MeasureSeed;
  category?: string;
  /** The catalog item it names. */
  itemId?: string;
  /** The aisle its catalog item is shelved in. */
  itemAisle?: Aisle;
  /** The aisle a shopper moved it to, over its item's. */
  movedTo?: Aisle;
  bought?: boolean;
  /** A price the person typed for one. */
  estimate?: Money;
  /** The price the app suggests for one. */
  suggestedPrice?: Money;
  /** The server's version of the line, which a write sends as its lock. */
  version?: number;
}

/** Someone a list names, by the name it shows. */
export interface ListPersonSeed {
  id: string;
  name: string;
}

/** Someone a list is shared with: a viewer holding no rights, unless stated. */
export interface ListCollaboratorSeed {
  personId: string;
  /** The share's own id; `c-<person id>` unless stated. */
  id?: string;
  /** The address it was shared to; `<person id>@example.com` unless stated. */
  email?: string | null;
  role?: CollaboratorRole;
  /** May change the list itself. */
  canEdit?: boolean;
  canEditItems?: boolean;
  canMarkPurchased?: boolean;
}

/**
 * How a list repeats: every period of `pattern`, unless stated. Null states
 * neither, as the server holds a list repeating on no schedule it names.
 */
export interface ListRepeatSeed {
  pattern: RecurringPattern | null;
  interval?: number | null;
  /** When its next list is due. */
  next?: string;
}

/** A store a list is planned for. */
export interface ListStoreSeed {
  id: string;
  name: string;
  chain?: { id: string; name: string };
}

/** The store as the feed holds it on the list. */
const targetStoreRow = ({
  id,
  name,
  chain,
}: ListStoreSeed): ShoppingListNode['targetStore'] => ({
  __typename: 'Store',
  id,
  name,
  chain: chain ? { __typename: 'StoreChain', ...chain } : null,
});

export interface ShoppingListSeed {
  id: string;
  name?: string;
  status?: ListStatus;
  /** The name it was saved as a template under. */
  templateName?: string;
  isDefault?: boolean;
  owner?: ListPersonSeed;
  collaborators?: readonly ListCollaboratorSeed[];
  /** The home it is shared in. */
  home?: { id: string; name: string };
  repeats?: ListRepeatSeed;
  /** The moment it reminds the person to shop. */
  remindsAt?: string;
  budget?: Money;
  /** What its lines cost, as the server sums them. */
  totalCost?: Money;
  /** The store it is planned for, and the chain the store is one of. */
  store?: ListStoreSeed;
  currency?: string | null;
  tracksPrices?: boolean;
  lines?: readonly ShoppingListLineSeed[];
  /** The server's version of the list, which a write sends as its lock. */
  version?: number;
  /**
   * Whether the feed has read the list in full; true unless stated. One it
   * has not is its row alone, which no copy starts from.
   */
  readInFull?: boolean;
}

export const aListLine = (line: ShoppingListLineSeed): ShoppingListLineSeed =>
  line;

const unitRow = (symbol: string) =>
  asAbbreviation({
    __typename: 'Unit',
    id: `unit-${symbol}`,
    name: symbol,
    symbol,
  });

const readingRow = ({ value, unit }: FigureSeed, type: UnitType) =>
  readingAsAbbreviation({
    __typename: 'MeasureReading',
    value,
    unitId: `unit-${unit}`,
    symbol: unit,
    displayAsFraction: false,
    type,
  });

const measureRow = ({
  metric,
  imperial,
  type = 'COUNT',
  ...stored
}: MeasureSeed) => ({
  value: stored.value,
  unitId: `unit-${stored.unit}`,
  metric: readingRow(metric ?? stored, type),
  imperial: readingRow(imperial ?? stored, type),
});

const lineRow = ({
  id,
  name = 'Milk',
  quantity,
  unit,
  unitName,
  amount,
  category,
  itemId,
  itemAisle,
  movedTo,
  bought = false,
  estimate,
  suggestedPrice,
  version,
}: ShoppingListLineSeed) => {
  const aisle = movedTo ?? itemAisle;
  return {
    ...listLine(id, name, { bought }),
    ...(quantity !== undefined && {
      quantity,
      quantityInput: quantity === null ? null : String(quantity),
    }),
    unit: unit === undefined ? null : unitRow(unit),
    unitName: unitName ?? null,
    amount: amount ? measureRow(amount) : null,
    ...(category !== undefined && { category }),
    ...(aisle !== undefined && {
      storeDepartment: aisle,
      storeDepartmentOverride: movedTo ?? null,
    }),
    priceEstimate: { estimated: estimate ?? null },
    suggestedPrice: suggestedPrice ? { price: suggestedPrice } : null,
    ...((itemId !== undefined || itemAisle !== undefined) && {
      item: {
        id: itemId ?? `item-${id}`,
        ...(itemAisle !== undefined && { storeDepartment: itemAisle }),
      },
    }),
    ...(version !== undefined && { version }),
  };
};

const collaboratorRow = ({
  personId,
  id = `c-${personId}`,
  email,
  role,
  canEdit,
  canEditItems,
  canMarkPurchased,
}: ListCollaboratorSeed) =>
  listCollaborator(personId, {
    id,
    ...(email !== undefined && { email }),
    ...(role !== undefined && { role }),
    ...(canEdit !== undefined && { canEdit }),
    ...(canEditItems !== undefined && { canEditItems }),
    ...(canMarkPurchased !== undefined && { canMarkPurchased }),
  });

const intervalOf = ({ interval = 1 }: ListRepeatSeed) => interval;

/** The lists the person reaches so far, each seed adding its own. */
const reachedLists = (): string[] => {
  const store = heldReplica();
  return [...((store && reachOf(store, SyncScopeKind.ShoppingList)) ?? [])];
};

/**
 * A list the device holds whole, with its lines, among the lists the person
 * reaches. Landed again, it is the server's newer copy, as an edit made on
 * another device reaches this one.
 */
export const aShoppingList = ({
  id,
  name = 'Groceries',
  status,
  templateName,
  isDefault = false,
  owner,
  collaborators = [],
  home,
  repeats,
  remindsAt,
  budget,
  totalCost,
  store,
  currency = null,
  tracksPrices = true,
  lines = [],
  version,
  readInFull = true,
}: ShoppingListSeed): Seed => ({
  land() {
    const totalItems = lines.length;
    const completedItems = lines.filter(line => line.bought).length;
    const row = {
      ...ownShoppingList(id, name),
      ...(status !== undefined && { status }),
      templateName: templateName ?? null,
      basedOnTemplate: null,
      completedShopDate: null,
      isDefault,
      ownerships: owner ? [listOwner(owner.id, owner.name)] : [],
      ...(home && { homeId: home.id, home }),
      isRecurring: !!repeats,
      recurringPattern: repeats?.pattern ?? null,
      recurringInterval: repeats ? intervalOf(repeats) : null,
      nextRecurringDate: repeats?.next ?? null,
      reminderEnabled: !!remindsAt,
      reminderDate: remindsAt ?? null,
      budgetAmount: budget ?? null,
      totalCost: totalCost ?? null,
      targetStore: store ? targetStoreRow(store) : null,
      currency,
      priceTracking: tracksPrices,
      totalItems,
      completedItems,
      remainingItems: totalItems - completedItems,
      completionRate: completionRateOf(completedItems, totalItems),
      ...(version !== undefined && { version }),
    };
    if (readInFull) {
      landLists(
        [{ ...row, collaborators: collaborators.map(collaboratorRow) }],
        { reached: [...reachedLists(), id] },
      );
    } else {
      landListSeed({ canMoveToPantry: !!home, ...row });
    }
    landLines(id, lines.map(lineRow));
  },
});

/** The device holds every list the person reaches, and there are none. */
export const noShoppingLists: Seed = {
  land() {
    landLists([]);
  },
};
