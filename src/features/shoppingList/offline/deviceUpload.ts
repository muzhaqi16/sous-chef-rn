import { requireApolloClient } from '#apollo/clientRegistry';
import {
  rowNamed,
  sendAtHeldVersion,
  sendOf,
  uploadOf,
  type DeviceUploads,
  type HeldRead,
  type UploadContext,
  type UploadSend,
} from '#apollo/deviceUpload/deviceUploads';
import { rawQuery } from '#apollo/feed/rowFeedParts';
import {
  heldMoneyInputOf,
  heldQuantityInputOf,
  heldUnitPriceInputOf,
} from '#entities/currency/moneyInput';
import type { PantryItemBatchFields } from '#entities/pantryItem/pantryRows.generated';
import { boughtQuantity } from '#entities/shoppingList/domain/listLine';
import {
  listCurrencyIn,
  packageOfLine,
} from '#entities/shoppingList/movedLines';
import {
  SHOPPING_LIST_ITEM_TABLE,
  SHOPPING_LIST_TABLE,
  type ShoppingListFields,
  type ShoppingListItemFields,
} from '#entities/shoppingList/listRows.generated';
import {
  AddItemToShoppingListDocument,
  CompleteShoppingListDocument,
  CreateShoppingListDocument,
  MarkShoppingListAsTemplateDocument,
  UpdateShoppingListDocument,
  UpdateShoppingListItemDocument,
  UpdateShoppingListRecurrenceDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import {
  ListStatus,
  type BatchAddShoppingListItemInput,
  type PurchaseTrackingInput,
  type QuantityInput,
} from '#graphql/generated/schemaTypes';
import {
  ShoppingListUploadStateDocument,
  type ShoppingListUploadStateQuery,
} from './deviceUpload.generated';

/** The account's state of a list the upload has created. */
const listState =
  (id: string): HeldRead<ShoppingListUploadStateQuery> =>
  () => {
    const client = requireApolloClient();
    return rawQuery(client, ShoppingListUploadStateDocument, { id });
  };

type Bought = Pick<PurchaseTrackingInput, 'purchasedQuantity' | 'unitPrice'>;

/**
 * What a line was bought for. A price typed as the line moved to the pantry is
 * on its package alone: the line states that total for its own amount, as the
 * package may be in a unit the line's doesn't convert to.
 */
function boughtOf(
  { purchaseInfo, quantity }: ShoppingListItemFields,
  pack: PantryItemBatchFields | undefined,
): Bought {
  const { purchasedQuantity, unitPrice } = purchaseInfo;
  const total = unitPrice ? null : heldMoneyInputOf(pack?.totalPrice ?? null);
  if (!total) {
    return {
      purchasedQuantity: heldQuantityInputOf(purchasedQuantity),
      unitPrice: heldUnitPriceInputOf(unitPrice),
    };
  }
  const bought = heldQuantityInputOf({
    value: boughtQuantity(purchasedQuantity?.value, quantity?.value),
    unitId: quantity?.unitId ?? '',
  });
  return {
    purchasedQuantity: bought,
    unitPrice: bought && { money: total, per: bought },
  };
}

/**
 * A line's amount. As in an add, an unpriced one of no unit is left out: the
 * API counts it in the unit the item is counted in, which `bought` may not be in.
 */
function lineQuantityOf(
  { quantity, priceEstimate }: ShoppingListItemFields,
  bought: Bought | null,
): QuantityInput | null {
  const isFigured = Boolean(
    priceEstimate.unitPrice ?? bought?.purchasedQuantity ?? bought?.unitPrice,
  );
  const held = quantity ?? { value: 1, unitId: '' };
  const unstated = !held.unitId && held.value === 1 && !isFigured;
  return unstated ? null : heldQuantityInputOf(held);
}

function lineInputOf(
  line: ShoppingListItemFields,
  bought: Bought | null,
): BatchAddShoppingListItemInput {
  return {
    id: line.id,
    item: {
      inline: { id: line.item?.id ?? null, name: line.itemName },
    },
    quantity: lineQuantityOf(line, bought),
    unitLabel: line.unitLabel,
    notes: line.notes,
    priority: line.priority,
    // A line never placed goes where the account puts a new one.
    ...(line.positionKey !== '' && { positionKey: line.positionKey }),
    categoryName: line.categoryName,
    brand: line.brand && { name: line.brand.name },
    packageSize: line.packageSize && {
      value: line.packageSize.value,
      unit: { id: line.packageSize.unit.id },
    },
    pricing: { unitPrice: heldUnitPriceInputOf(line.priceEstimate.unitPrice) },
    storePrefs: {
      preferredStoreId: line.storeInfo.preferredStore?.id ?? null,
      storeDepartmentOverride: line.storeDepartmentOverride,
    },
    recipeContext: { addedContext: line.sourceInfo.addedContext },
  };
}

/**
 * A priced list's own currency, and its budget in it. The API makes a list in
 * the account's currency and refuses an amount in another, so this comes after
 * the create and before the lines.
 */
function listMoneySends(
  list: ShoppingListFields,
  { rowsOf }: UploadContext,
): UploadSend[] {
  const { budgetAmount } = list;
  const currencyCode = listCurrencyIn(rowsOf, list);
  if (!currencyCode) return [];
  return [
    sendAtHeldVersion(
      listState(list.id),
      UpdateShoppingListDocument,
      ({ shoppingList }) =>
        shoppingList &&
        (shoppingList.currencyCode !== currencyCode ||
          (budgetAmount && !shoppingList.budgetAmount))
          ? {
              input: {
                id: list.id,
                version: shoppingList.version,
                planning: {
                  currencyCode,
                  ...(budgetAmount && {
                    budgetAmount: heldMoneyInputOf(budgetAmount),
                  }),
                },
              },
            }
          : null,
    ),
  ];
}

/**
 * The store a list is for and whether it tracks prices. A purchase is recorded
 * at the one, and in a price history by the other, so both come before the lines.
 */
function listSettingsSends(list: ShoppingListFields): UploadSend[] {
  const { isPriceTrackingEnabled } = list;
  const targetStoreId = list.targetStore?.id;
  if (!targetStoreId && isPriceTrackingEnabled) return [];
  return [
    sendAtHeldVersion(
      listState(list.id),
      UpdateShoppingListDocument,
      ({ shoppingList }) =>
        shoppingList &&
        ((targetStoreId && shoppingList.targetStore?.id !== targetStoreId) ||
          shoppingList.isPriceTrackingEnabled !== isPriceTrackingEnabled)
          ? {
              input: {
                id: list.id,
                version: shoppingList.version,
                ...(targetStoreId && { planning: { targetStoreId } }),
                settings: { isPriceTrackingEnabled },
              },
            }
          : null,
    ),
  ];
}

/**
 * What a list states once its lines are in: its schedule, then whether it is a
 * template, done or archived.
 */
function listStateSends(list: ShoppingListFields): UploadSend[] {
  const sends: UploadSend[] = [];
  const { recurringPattern, recurringInterval } = list;
  if (list.isRecurring && recurringPattern && recurringInterval) {
    sends.push(
      sendAtHeldVersion(
        listState(list.id),
        UpdateShoppingListRecurrenceDocument,
        ({ shoppingList }) =>
          shoppingList && !shoppingList.isRecurring
            ? {
                input: {
                  id: list.id,
                  version: shoppingList.version,
                  recurringPattern,
                  recurringInterval,
                  nextRecurrenceOn: list.nextRecurrenceOn,
                },
              }
            : null,
      ),
    );
  }
  if (list.status === ListStatus.Template && list.templateName) {
    const templateName = list.templateName;
    sends.push(
      sendAtHeldVersion(
        listState(list.id),
        MarkShoppingListAsTemplateDocument,
        ({ shoppingList }) =>
          shoppingList && shoppingList.status !== ListStatus.Template
            ? {
                input: {
                  id: list.id,
                  version: shoppingList.version,
                  templateName,
                },
              }
            : null,
      ),
    );
  }
  const isArchived = list.status === ListStatus.Archived;
  // Archived once done, it is done first: only a completion states when.
  if (
    list.status === ListStatus.Completed ||
    (isArchived && list.completedAt)
  ) {
    sends.push(
      sendAtHeldVersion(
        listState(list.id),
        CompleteShoppingListDocument,
        ({ shoppingList }) =>
          shoppingList &&
          shoppingList.status !== ListStatus.Completed &&
          shoppingList.status !== ListStatus.Archived
            ? {
                input: {
                  id: list.id,
                  version: shoppingList.version,
                  completedAt: list.completedAt,
                  totalPrice: heldMoneyInputOf(list.totalPrice),
                },
              }
            : null,
      ),
    );
  }
  if (isArchived) {
    sends.push(
      sendAtHeldVersion(
        listState(list.id),
        UpdateShoppingListDocument,
        ({ shoppingList }) =>
          shoppingList && shoppingList.status !== ListStatus.Archived
            ? {
                input: {
                  id: list.id,
                  version: shoppingList.version,
                  status: ListStatus.Archived,
                },
              }
            : null,
      ),
    );
  }
  return sends;
}

/** Lists, then their lines; a list's state once its lines are in. */
export const SHOPPING_LIST_DEVICE_UPLOADS = {
  shopping_list: uploadOf(SHOPPING_LIST_TABLE, {
    kindKey: 'shopping_list',
    leavesOut: {
      basedOnTemplate: 'No create states it',
      canMoveToPantry: 'The server works it out',
      completedItems: 'The server works it out',
      completionPercent: 'The server works it out',
      remainingItems: 'The server works it out',
      totalItems: 'The server works it out',
      home: 'homeId states it',
      isPublic: 'Sharing needs an account',
      ownerships: 'Sharing needs an account',
      shareCode: 'Sharing needs an account',
      shareLink: 'Sharing needs an account',
      isReminderEnabled: 'A reminder needs an account',
      reminderOn: 'A reminder needs an account',
    },
    after: ['home', 'store'],
    sends: (list, context) => ({
      create: sendOf(CreateShoppingListDocument, {
        // A setting the list lacks is left out, as `newListWrite` does: the
        // API refuses a null description.
        input: {
          id: list.id,
          name: list.name,
          ...(list.description != null && { description: list.description }),
          ...(list.homeId != null && { homeId: list.homeId }),
          tags: list.tags,
          // An account's own default list stays its default.
          isDefault: context.account === 'new' && list.isDefault,
        },
      }),
      details: [...listMoneySends(list, context), ...listSettingsSends(list)],
    }),
    finish: listStateSends,
    // A store the account refused leaves the list without it, not out.
    needs: list => rowNamed('home', list.homeId),
    label: list => list.name,
  }),
  shopping_list_item: uploadOf(SHOPPING_LIST_ITEM_TABLE, {
    kindKey: 'shopping_list_item',
    leavesOut: {
      addedBy: 'It is the account’s',
      lastEditedBy: 'It is the account’s',
      image: 'A photo needs an account',
      purchaseHistory: 'The server works it out',
      storeDepartment: 'The server works it out',
      suggestedPrice: 'The server works it out',
      'purchaseInfo.purchasedBy': 'It is the account’s',
      quantityInput: 'quantity states it',
      'sourceInfo.isFromMealPlan': 'No add states it',
    },
    after: ['shopping_list', 'store'],
    sends: (line, { rowsOf }) => {
      const { isPurchased, purchasedAt, movedToPantryAt, store } =
        line.purchaseInfo;
      const bought = isPurchased
        ? boughtOf(line, packageOfLine(rowsOf, line.id))
        : null;
      return {
        create: sendOf(AddItemToShoppingListDocument, {
          input: {
            shoppingListId: line.shoppingList.id,
            items: [lineInputOf(line, bought)],
          },
        }),
        details: bought
          ? [
              // A purchase alone is not held to the line's version.
              sendOf(UpdateShoppingListItemDocument, {
                input: {
                  id: line.id,
                  version: line.version,
                  purchaseTracking: {
                    isPurchased: true,
                    ...bought,
                    purchasedAt,
                    movedToPantryAt,
                    // One the account does not have is recorded as none.
                    storeId: store?.id,
                  },
                },
              }),
            ]
          : [],
      };
    },
    needs: line => [
      { table: 'shopping_list', id: line.shoppingList.id },
      ...rowNamed('store', line.storeInfo.preferredStore?.id),
    ],
    label: line => line.itemName ?? '',
  }),
} satisfies DeviceUploads;
