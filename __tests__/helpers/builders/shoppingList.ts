/**
 * Shopping lists and their lines in the app's terms. A test states only what
 * it turns on: a list is active, in no home, owned and shared by nobody named
 * (so it grants the person nothing), not the default, not repeating, with no
 * reminder, budget or store, priced in the account's currency and asking what
 * a line cost, its counts those of its lines; a line is to buy, with no unit,
 * amount, price, photo, notes, brand, store or package size, added by nobody
 * named. Every other field is the server's, completed from the SDL.
 */
import type { UnitType } from '#domain/measure';
import type { Money } from '#domain/money';
import { completionRateOf } from '#entities/shoppingList/completionRate';
import type { Aisle } from '#entities/shoppingList/domain/aisle';
import {
  AddedContext,
  EntryImageSource,
  SyncScopeKind,
  type CollaboratorRole,
  type CollaboratorStatus,
  type ItemImageStatus,
  type ListStatus,
  type Priority,
  type RecurringPattern,
} from '#graphql/generated/schemaTypes';
import { SHOPPING_LIST_ITEM_TABLE } from '#entities/shoppingList/listRows.generated';
import { heldReplica, heldReplicaWrites } from '#replica/heldReplica';
import { reachOf } from '#replica/localReplica';
import {
  landLines,
  landLists,
  listCollaborator,
  listLine,
  listOwner,
  ownShoppingList,
  type ListLine,
  type ShoppingListNode,
} from '../fixtures/shoppingListFixtures';
import { landListSeed } from '../scopeRowSeed';
import { money, statedMoney } from '../fixtures/money';
import { type ItemNames, displayNames } from './itemNames';
import type { FigureSeed, MeasureSeed } from './pantry';
import type { Seed } from './seed';

export interface ShoppingListLineSeed {
  id: string;
  name?: string;
  quantity?: number | null;
  /** The symbol of the unit it counts in. */
  unit?: string;
  /** What that unit measures; the server's default unless said. */
  unitType?: UnitType;
  /** The unit as typed, for a line with none of its own. */
  unitName?: string;
  /** The amount as stored, and how each system reads it. */
  amount?: MeasureSeed;
  category?: string;
  /** The catalog item it names. */
  itemId?: string;
  /**
   * What its detail shows of that item; null names no catalog item. Stated,
   * the item has no photo or nutrition and takes no suggestions unless said.
   */
  catalogItem?: CatalogItemSeed | null;
  /** The aisle its catalog item is shelved in. */
  itemAisle?: Aisle;
  /** The aisle a shopper moved it to, over its item's. */
  movedTo?: Aisle;
  bought?: boolean;
  /** A price the person typed for one. */
  estimate?: Money;
  /** The price the app suggests for one. */
  suggestedPrice?: Money;
  /** The suggestion is similar products' price, not the line's own. */
  suggestedFromSimilar?: boolean;
  /** The server's version of the line, which a write sends as its lock. */
  version?: number;
  /** A photo of its own, over its item's: the household's unless stated. */
  photo?: { url: string; source?: EntryImageSource };
  notes?: string;
  priority?: Priority;
  brand?: { id: string; name: string };
  /** The store it is to be bought at. */
  store?: { id: string; name: string };
  /** One package's net content, in the symbol of its unit. */
  packageSize?: { weight: number; unit: string };
  /**
   * What was bought, when it was ticked: how many, the price of one, who
   * bought it, on which day and at which store.
   */
  purchase?: {
    quantity?: number;
    price?: Money;
    by?: LinePersonSeed;
    on?: string;
    at?: { id: string; name: string };
  };
  /** The moment it went into a pantry; a stocked line was bought. */
  stockedAt?: string;
  /** Who put it on the list. */
  addedBy?: ListPersonSeed;
  /** Who changed it last. */
  editedBy?: LinePersonSeed;
  /** How it came onto the list; typed in, unless from a meal plan. */
  addedFrom?: AddedContext;
  fromMealPlan?: boolean;
  /** Its item's earlier purchases: how many, and the day of the latest. */
  history?: { count: number; lastOn?: string };
}

/** A catalog item as a line's detail shows it. */
export interface CatalogItemSeed {
  photo?: string;
  /** Photos people sent for it, each where it stands in review. */
  sentPhotos?: readonly { id: string; url: string; status: ItemImageStatus }[];
  /** People may suggest a change to it: a public catalog item. */
  suggestable?: boolean;
  /** Its nutrition: typical of the food `typicalOf` names, if stated. */
  nutrition?: {
    calories: number;
    protein: number;
    typicalOf?: string;
    /** That food's names in other languages. */
    typicalNames?: ItemNames;
  };
}

/** Someone a list names, by the name it shows. */
export interface ListPersonSeed {
  id: string;
  name: string;
}

/** Someone a line names: by the name the list shows, or by their profile's alone. */
export type LinePersonSeed =
  | ListPersonSeed
  | { id: string; profileName: string };

/** Someone a list is shared with: a viewer holding no rights, unless stated. */
export interface ListCollaboratorSeed {
  personId: string;
  /** The share's own id; `c-<person id>` unless stated. */
  id?: string;
  /** The address it was shared to; `<person id>@example.com` unless stated. */
  email?: string | null;
  role?: CollaboratorRole;
  /** Active unless stated: an invited one is PENDING, a removed one REMOVED. */
  status?: CollaboratorStatus;
  /** May change the list itself. */
  canEdit?: boolean;
  canAddItems?: boolean;
  canRemoveItems?: boolean;
  canEditItems?: boolean;
  canMarkPurchased?: boolean;
  canInviteOthers?: boolean;
}

/**
 * How a list repeats: every period of `pattern`, unless stated. Null states
 * neither, as the server holds a list repeating on no schedule it names.
 */
export interface ListRepeatSeed {
  pattern: RecurringPattern | null;
  interval?: number | null;
  /** The day its next list is due, as `YYYY-MM-DD`. */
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
  /** When it was completed. */
  completedAt?: string;
  /** The name it was saved as a template under. */
  templateName?: string;
  isDefault?: boolean;
  owner?: ListPersonSeed;
  collaborators?: readonly ListCollaboratorSeed[];
  /** The home it is shared in. */
  home?: { id: string; name: string };
  repeats?: ListRepeatSeed;
  /** The day it reminds the person to shop, as `YYYY-MM-DD`. */
  remindsOn?: string;
  budget?: Money;
  /** The amount recorded as spent when it was completed. */
  totalCost?: Money;
  /** The store it is planned for, and the chain the store is one of. */
  store?: ListStoreSeed;
  /** Shared by a code anyone may join with, and the link the server made for it. */
  sharing?: { code: string; link?: string };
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

/** A unit as the reference data lands it from the line naming it. */
const unitRow = (
  symbol: string,
  type?: UnitType,
): { __typename: 'Unit'; id: string; name: string; symbol: string } => ({
  __typename: 'Unit',
  id: `unit-${symbol}`,
  name: symbol,
  symbol,
  ...(type && { type }),
});

type PurchaseRow = NonNullable<ListLine['purchaseInfo']>;

/** `value` in the unit `symbol` names, as the server states a figure. */
const figureRow = (
  value: number,
  symbol: string,
): NonNullable<PurchaseRow['purchasedQuantity']> => ({
  __typename: 'Quantity',
  value,
  unitId: `unit-${symbol}`,
});

/** `money` for one of the unit `symbol` names, as the server states a price. */
const priceRow = (
  { amount, currencyCode }: Money,
  symbol: string,
): NonNullable<PurchaseRow['unitPrice']> => ({
  __typename: 'UnitPrice',
  money: money(amount, currencyCode),
  per: figureRow(1, symbol),
});

// A reading names its unit by id; the device holds the rest.
const readingRow = ({
  value,
  unit,
}: FigureSeed): NonNullable<ListLine['quantity']>['metric'] => ({
  __typename: 'QuantityReading',
  value,
  unitId: `unit-${unit}`,
});

const measureRow = ({
  metric,
  imperial,
  type = 'COUNT',
  ...stored
}: MeasureSeed & { unitType?: UnitType }): NonNullable<
  ListLine['quantity']
> => ({
  __typename: 'Quantity',
  value: stored.value,
  unitId: `unit-${stored.unit}`,
  // Its readings' unit type is the unit's.
  unit: unitRow(stored.unit, stored.unitType ?? type),
  metric: readingRow(metric ?? stored),
  imperial: readingRow(imperial ?? stored),
});

/**
 * A line's amount: its count in its unit, read as `amount` says. A count
 * with no unit is in pieces and a unit with no count is one, as the server
 * answers them.
 */
const lineQuantityRow = (
  quantity: number | undefined,
  unit: string | undefined,
  type: UnitType | undefined,
  amount: MeasureSeed | undefined,
) => {
  if (quantity === undefined && unit === undefined) {
    return amount && measureRow(amount);
  }
  return measureRow({
    ...amount,
    value: quantity ?? 1,
    unit: unit ?? amount?.unit ?? 'pc',
    type: type ?? amount?.type,
    unitType: type,
  });
};

const personRow = (
  person: LinePersonSeed,
): NonNullable<ListLine['lastEditedBy']> => ({
  __typename: 'User',
  id: person.id,
  displayName: 'name' in person ? person.name : null,
  profile:
    'profileName' in person
      ? {
          __typename: 'UserProfile',
          id: `profile-${person.id}`,
          displayName: person.profileName,
          avatar: null,
        }
      : null,
});

const catalogItemRow = (
  itemId: string,
  { photo, sentPhotos = [], suggestable = false, nutrition }: CatalogItemSeed,
): NonNullable<ListLine['item']> => ({
  imageUrl: photo ?? null,
  photos: sentPhotos.map(sent => ({ __typename: 'ItemPhoto', ...sent })),
  canSuggest: suggestable,
  shownNutrition: nutrition
    ? {
        __typename: 'ShownNutrition',
        facts: {
          __typename: 'NutritionFacts',
          id: `nutrition-${itemId}`,
          calories: nutrition.calories,
          proteinGrams: nutrition.protein,
        },
        typicalOf: nutrition.typicalOf
          ? {
              __typename: 'Item',
              id: `concept-${nutrition.typicalOf}`,
              name: nutrition.typicalOf,
              displayNames: displayNames(nutrition.typicalNames),
            }
          : null,
      }
    : null,
});

const lineRow = ({
  id,
  name = 'Milk',
  quantity,
  unit,
  unitType,
  unitName,
  amount,
  category,
  itemId,
  catalogItem,
  itemAisle,
  movedTo,
  bought = false,
  estimate,
  suggestedPrice,
  suggestedFromSimilar = false,
  version,
  photo,
  notes,
  priority,
  brand,
  store,
  packageSize,
  purchase,
  stockedAt,
  addedBy,
  editedBy,
  addedFrom,
  fromMealPlan,
  history,
}: ShoppingListLineSeed): ListLine => {
  const aisle = movedTo ?? itemAisle;
  const catalogItemId = itemId ?? `item-${id}`;
  // A line's prices and purchase are for one of its own unit.
  const lineUnit = unit ?? amount?.unit ?? 'pc';
  const line = listLine(id, name, {
    bought: bought || purchase !== undefined || stockedAt !== undefined,
    movedToPantryAt: stockedAt ?? null,
  });
  return {
    ...line,
    purchaseInfo: {
      ...line.purchaseInfo,
      purchasedQuantity:
        purchase?.quantity === undefined
          ? null
          : figureRow(purchase.quantity, lineUnit),
      unitPrice: purchase?.price ? priceRow(purchase.price, lineUnit) : null,
      purchasedBy: purchase?.by ? personRow(purchase.by) : null,
      purchasedAt: purchase?.on ?? null,
      store: purchase?.at ? { __typename: 'Store', ...purchase.at } : null,
    },
    image: photo
      ? {
          __typename: 'EntryImage',
          url: photo.url,
          source: photo.source ?? EntryImageSource.Household,
          catalogImageId: null,
        }
      : null,
    notes: notes ?? null,
    ...(priority !== undefined && { priority }),
    brand: brand ? { __typename: 'Brand', ...brand } : null,
    storeInfo: {
      __typename: 'ShoppingListItemStoreInfo',
      preferredStore: store ? { __typename: 'Store', ...store } : null,
    },
    packageSize: packageSize
      ? {
          __typename: 'Quantity',
          value: packageSize.weight,
          unit: unitRow(packageSize.unit),
        }
      : null,
    addedBy: addedBy
      ? {
          __typename: 'User',
          id: addedBy.id,
          displayName: addedBy.name,
          email: null,
          profile: null,
        }
      : null,
    ...(editedBy && { lastEditedBy: personRow(editedBy) }),
    ...((addedFrom !== undefined || fromMealPlan !== undefined) && {
      sourceInfo: {
        __typename: 'ShoppingListItemSource',
        addedContext: addedFrom ?? AddedContext.Manual,
        isFromMealPlan: fromMealPlan ?? false,
      },
    }),
    ...(history && {
      purchaseHistory: {
        __typename: 'PurchaseHistorySummary',
        wasPreviouslyPurchased: history.count > 0,
        purchaseCount: history.count,
        lastPurchasedAt: history.lastOn ?? null,
      },
    }),
    ...(quantity !== undefined && {
      quantityInput: quantity === null ? null : String(quantity),
    }),
    quantity:
      quantity === null
        ? null
        : lineQuantityRow(quantity, unit, unitType, amount) ?? null,
    unitLabel: unitName ?? null,
    ...(category !== undefined && { categoryName: category }),
    ...(aisle !== undefined && {
      storeDepartment: aisle,
      storeDepartmentOverride: movedTo ?? null,
    }),
    priceEstimate: {
      unitPrice: estimate ? priceRow(estimate, lineUnit) : null,
    },
    suggestedPrice: suggestedPrice
      ? {
          price: priceRow(suggestedPrice, lineUnit),
          isSubstitute: suggestedFromSimilar,
        }
      : null,
    ...((itemId !== undefined || itemAisle !== undefined || catalogItem) && {
      item: {
        id: catalogItemId,
        ...(itemAisle !== undefined && { storeDepartment: itemAisle }),
        ...(catalogItem && catalogItemRow(catalogItemId, catalogItem)),
      },
    }),
    ...(catalogItem === null && { item: null }),
    ...(version !== undefined && { version }),
  };
};

const collaboratorRow = ({
  personId,
  id = `c-${personId}`,
  email,
  role,
  status,
  canEdit,
  canAddItems,
  canRemoveItems,
  canEditItems,
  canMarkPurchased,
  canInviteOthers,
}: ListCollaboratorSeed) =>
  listCollaborator(personId, {
    id,
    ...(email !== undefined && { email }),
    ...(role !== undefined && { role }),
    ...(status !== undefined && { collaboratorStatus: status }),
    ...(canEdit !== undefined && { canEdit }),
    ...(canAddItems !== undefined && { canAddItems }),
    ...(canRemoveItems !== undefined && { canRemoveItems }),
    ...(canEditItems !== undefined && { canEditItems }),
    ...(canMarkPurchased !== undefined && { canMarkPurchased }),
    ...(canInviteOthers !== undefined && { canInviteOthers }),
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
  completedAt,
  templateName,
  isDefault = false,
  owner,
  collaborators = [],
  home,
  repeats,
  remindsOn,
  budget,
  totalCost,
  store,
  sharing,
  currency = null,
  tracksPrices = true,
  lines = [],
  version,
  readInFull = true,
}: ShoppingListSeed): Seed => ({
  land() {
    const totalItems = lines.length;
    const completedItems = lines.filter(line => line.bought).length;
    const row: ShoppingListNode = {
      ...ownShoppingList(id, name),
      ...(status !== undefined && { status }),
      templateName: templateName ?? null,
      completedAt: completedAt ?? null,
      isDefault,
      ownerships: owner ? [listOwner(owner.id, owner.name)] : [],
      ...(home && { homeId: home.id, home }),
      isRecurring: !!repeats,
      recurringPattern: repeats?.pattern ?? null,
      recurringInterval: repeats ? intervalOf(repeats) : null,
      nextRecurrenceOn: repeats?.next ?? null,
      isReminderEnabled: !!remindsOn,
      reminderOn: remindsOn ?? null,
      budgetAmount: statedMoney(budget),
      totalPrice: statedMoney(totalCost),
      targetStore: store ? targetStoreRow(store) : null,
      isPublic: !!sharing,
      shareCode: sharing?.code ?? null,
      shareLink: sharing?.link
        ? { __typename: 'ShareLink', universal: sharing.link }
        : null,
      currencyCode: currency,
      isPriceTrackingEnabled: tracksPrices,
      totalItems,
      completedItems,
      remainingItems: totalItems - completedItems,
      completionPercent: completionRateOf(completedItems, totalItems),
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

/** The line `id`, gone from the device, as a write or another member takes it. */
export const aLineTakenOff = (id: string): Seed => ({
  land() {
    heldReplicaWrites()?.applyServer({
      removed: [{ table: SHOPPING_LIST_ITEM_TABLE.name, id }],
    });
  },
});
