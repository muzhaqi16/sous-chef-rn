import { requireApolloClient } from '#apollo/clientRegistry';
import {
  sendAtHeldVersion,
  sendOf,
  uploadOf,
  type DeviceUploads,
  type HeldRead,
  type UploadSend,
} from '#apollo/deviceUpload/deviceUploads';
import { rawQuery } from '#apollo/feed/rowFeedParts';
import {
  SHOPPING_LIST_ITEM_TABLE,
  SHOPPING_LIST_TABLE,
  type ShoppingListFields,
  type ShoppingListItemFields,
} from '#entities/shoppingList/listRows.generated';
import { PIECE_REF } from '#entities/unit/domain/unit';
import { unitRefInputOf } from '#entities/unit/unitRefInput';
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
  type CurrencyAmountInput,
  type QuantityInput,
  type UnitPriceInput,
} from '#graphql/generated/schemaTypes';
import {
  ShoppingListUploadStateDocument,
  type ShoppingListUploadStateQuery,
} from './deviceUpload.generated';

/** The account's state of a list the upload has created. */
const listState =
  (id: string): HeldRead<ShoppingListUploadStateQuery> =>
  async () => {
    const client = requireApolloClient();
    const { data, error } = await rawQuery(
      client,
      ShoppingListUploadStateDocument,
      { id },
    );
    // `rawQuery` types no answer: this is the one the document above selects.
    return { data: data as ShoppingListUploadStateQuery | undefined, error };
  };

const moneyOf = (
  money: { amount: string; currencyCode: string } | null,
): CurrencyAmountInput | null =>
  money && { amount: money.amount, currencyCode: money.currencyCode };

/** An amount as the phone holds it: one naming no unit counts pieces. */
const quantityOf = (
  amount: { value: number; unitId: string } | null,
): QuantityInput | null =>
  amount && {
    value: amount.value,
    unit: unitRefInputOf({ id: amount.unitId }) ?? PIECE_REF,
  };

/**
 * A line's amount. As in an add, an unpriced one of no unit is left out: the
 * API counts it in the unit the item is counted in.
 */
function lineQuantityOf({
  quantity,
  priceEstimate,
}: ShoppingListItemFields): QuantityInput | null {
  const unstated =
    !quantity?.unitId && quantity?.value === 1 && !priceEstimate.unitPrice;
  return unstated ? null : quantityOf(quantity);
}

function unitPriceOf(
  price: {
    money: { amount: string; currencyCode: string };
    per: { value: number; unitId: string };
  } | null,
): UnitPriceInput | null {
  const per = price && quantityOf(price.per);
  return price && per
    ? {
        money: {
          amount: price.money.amount,
          currencyCode: price.money.currencyCode,
        },
        per,
      }
    : null;
}

function lineInputOf(
  line: ShoppingListItemFields,
): BatchAddShoppingListItemInput {
  return {
    id: line.id,
    item: {
      inline: { id: line.item?.id ?? null, name: line.itemName },
    },
    quantity: lineQuantityOf(line),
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
    pricing: { unitPrice: unitPriceOf(line.priceEstimate.unitPrice) },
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
function listMoneySends(list: ShoppingListFields): UploadSend[] {
  const { budgetAmount } = list;
  const currencyCode = list.currencyCode ?? budgetAmount?.currencyCode;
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
                  ...(budgetAmount && { budgetAmount: moneyOf(budgetAmount) }),
                },
              },
            }
          : null,
    ),
  ];
}

/** What a list states once its lines are in: its schedule, then template or done. */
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
  if (list.status === ListStatus.Completed) {
    sends.push(
      sendAtHeldVersion(
        listState(list.id),
        CompleteShoppingListDocument,
        ({ shoppingList }) =>
          shoppingList && shoppingList.status !== ListStatus.Completed
            ? {
                input: {
                  id: list.id,
                  version: shoppingList.version,
                  completedAt: list.completedAt,
                  totalPrice: moneyOf(list.totalPrice),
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
    after: ['home'],
    sends: (list, { account }) => [
      sendOf(CreateShoppingListDocument, {
        // A setting the list lacks is left out, as `newListWrite` does: the
        // API refuses a null description.
        input: {
          id: list.id,
          name: list.name,
          ...(list.description != null && { description: list.description }),
          ...(list.homeId != null && { homeId: list.homeId }),
          tags: list.tags,
          // An account's own default list stays its default.
          isDefault: account === 'new' && list.isDefault,
        },
      }),
      ...listMoneySends(list),
    ],
    finish: listStateSends,
    needs: list => (list.homeId ? [{ table: 'home', id: list.homeId }] : []),
    label: list => list.name,
  }),
  shopping_list_item: uploadOf(SHOPPING_LIST_ITEM_TABLE, {
    after: ['shopping_list', 'store'],
    sends: line => {
      const { purchaseInfo } = line;
      const add = sendOf(AddItemToShoppingListDocument, {
        input: {
          shoppingListId: line.shoppingList.id,
          items: [lineInputOf(line)],
        },
      });
      if (!purchaseInfo.isPurchased) return [add];
      return [
        add,
        // A purchase alone is not held to the line's version.
        sendOf(UpdateShoppingListItemDocument, {
          input: {
            id: line.id,
            version: line.version,
            purchaseTracking: {
              isPurchased: true,
              purchasedQuantity: quantityOf(purchaseInfo.purchasedQuantity),
              unitPrice: unitPriceOf(purchaseInfo.unitPrice),
            },
          },
        }),
      ];
    },
    needs: line => [
      { table: 'shopping_list', id: line.shoppingList.id },
      ...(line.storeInfo.preferredStore
        ? [{ table: 'store', id: line.storeInfo.preferredStore.id }]
        : []),
    ],
    label: line => line.itemName ?? '',
  }),
} satisfies DeviceUploads;
