import {
  readStackUnit,
  useInTrackingUnit,
} from '#entities/pantryItem/pantryItemData';
import {
  restockAmountInputOf,
  restockPaidInputOf,
  restockProfileInputOf,
  storeNamed,
} from '#features/pantry/offline/stackInputs';
import type { AddStockInputs } from '#features/pantry/offline/localWrites';
import { useStockMessage } from '#features/catalog/hooks/useStockMessage';
import { usePantryIntake } from '#features/pantry/hooks/usePantryIntake';
import { resolveIntakeDraft } from '#domain/intakeDraft';
import { firstNonBlank } from '#domain/firstNonBlank';
import type { NewStackItem } from '#entities/pantryItem/domain/newPantryItem';
import {
  measuredAmountOf,
  type MeasurementProfile,
  type PackageSize,
  type StockAmount,
} from '#domain/stockAmount';
import { addedStock } from '#features/pantry/domain/restock';
import type { Money } from '#domain/money';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import type { SettleOptions } from '#apollo/utils/settleMutation';
import { todayKey } from '#utils/dateUtils';
import { useTranslation } from '#i18n';
import { refusedAsUnconvertible, unnamedUnit } from '#apollo/utils/unnamedUnit';
import type { RestockPantryItemInput } from '#graphql/generated/schemaTypes';
import { restockPantryItemWrite } from '#features/pantry/offline/localWrites';

/** A restock's variables. `input.today` dates its default expiry. */
function restockVariables(input: Omit<RestockPantryItemInput, 'today'>) {
  return { input: { ...input, today: todayKey() } };
}

export type PantryRestockOutcome =
  | { status: 'restocked' }
  /** `sizeRefusal`: the copy when nothing sized the packages, for a form to ask. */
  | { status: 'rejected'; sizeRefusal: string | null };

/** What a restock states of the batch it makes, beside its amount. */
interface RestockDetails {
  /** What it all cost; left out where that is unknown. */
  totalCost?: Money | undefined;
  storeId?: string | undefined;
  /** The day it expires; null leaves it to the server's estimate. */
  expiresOn?: string | null;
  notes?: string;
  /** What one package holds, in the portion unit the stack already uses. */
  packagePortions?: number;
  measurementProfile?: MeasurementProfile;
}

/** A count of the product bought, in the buyer's unit or else the stack's own. */
interface Bought {
  count: number;
  /** The COUNT unit the buyer counted in, when they named one. */
  unitId?: string;
  packageSize?: PackageSize | null;
  /**
   * The product, for an add when nothing sizes the packages. `itemId` is the
   * catalog item's, for the row shown meanwhile when `source` names a variation.
   */
  item: { source: NewStackItem; name: string; itemId?: string };
}

/** What went in: an amount as stated, or a count bought (`boughtAmountOf`). */
type Stated =
  | (RestockDetails & { amount: StockAmount; bought?: never })
  | { bought: Bought; amount?: never };

type PantryRestockOptions = Stated & {
  /** `'none'` leaves telling the user about a refusal to the caller. */
  present: 'alert' | 'none';
  fallback?: string;
  on?: SettleOptions['on'];
  /** Leaves saying what was bought to the caller, which records several at once. */
  quiet?: boolean;
};

/**
 * The one restock of a held stack: an amount the device can state in its unit
 * moves the row at once, offline too; packages of no stated size wait for the
 * server to size them, and it refuses them when nothing does. An amount naming no unit is in the
 * stack's own. A count in a unit the stack is not counted in goes as a forced
 * add.
 */
export function usePantryRestock(pantryId: string | undefined) {
  const { t } = useTranslation('pantry');
  const inTrackingUnit = useInTrackingUnit();
  const intake = usePantryIntake(pantryId);
  const { tellChange } = useStockMessage();

  const restockPantryItem = useLocalWrite(restockPantryItemWrite, {
    fallback: t('errors.restockFailedRetry'),
  });

  const restock = async (
    pantryItemId: string,
    {
      amount: stated,
      bought,
      present,
      fallback,
      on,
      quiet = false,
      ...details
    }: PantryRestockOptions,
  ): Promise<PantryRestockOutcome> => {
    const heldUnit = readStackUnit(pantryItemId);
    const amount =
      stated ??
      resolveIntakeDraft({
        heldUnit,
        purchased: {
          quantity: bought.count,
          intent: 'bought',
          packageSize: bought.packageSize,
          unitId: bought.unitId,
        },
      }).amount;
    const refusal = fallback ?? t('errors.restockFailedRetry');
    if (!amount)
      return { status: 'rejected', sizeRefusal: t('errors.invalidQuantity') };
    // A restock refuses a count in a unit the stack is not counted in. An add
    // (always forced) takes it, but names no stack: the server joins it to one
    // its unit restates into, else makes a stack of its own.
    const { packages } = amount;
    const inOtherUnit = !!packages?.unitId && packages.unitId !== heldUnit?.id;
    if (bought && packages && inOtherUnit) {
      const { itemId } = bought.item;
      const outcome = await intake.addItem(
        bought.item.name,
        { item: bought.item.source, amount },
        {
          present,
          fallback: refusal,
          quiet,
          ...(itemId ? { local: { itemId, unitId: bought.unitId } } : {}),
        },
      );
      return outcome.status === 'added'
        ? { status: 'restocked' }
        : { status: 'rejected', sizeRefusal: null };
    }
    const added = addedStock(amount, heldUnit, (quantity, unitId) =>
      inTrackingUnit(pantryItemId, quantity, unitId),
    );
    const quantity = restockAmountInputOf(pantryItemId, amount);
    const { document } = restockPantryItemWrite;
    const refused = refusedAsUnconvertible(added !== null, {
      present,
      document,
    });
    if (refused) {
      const { failure } = await refused;
      return {
        status: 'rejected',
        sizeRefusal: packages && failure ? failure.body : null,
      };
    }
    if (!quantity) {
      await unnamedUnit({ fallback: refusal, present, document });
      return { status: 'rejected', sizeRefusal: null };
    }
    const batch: Partial<RestockDetails> = details;
    const { measurementProfile, totalCost, packagePortions, ...rest } = batch;
    const inputs: AddStockInputs = {
      delta: added,
      now: new Date().toISOString(),
      contents: {
        size: packages?.size,
        portions:
          batch.packagePortions ??
          batch.measurementProfile?.portionsPerTrackingUnit,
      },
      bought: {
        paid: batch.totalCost ?? null,
        expiresOn: batch.expiresOn ?? null,
        store: storeNamed(batch.storeId),
        notes: firstNonBlank(batch.notes) ?? null,
      },
    };

    const send = () =>
      restockPantryItem.send(
        restockVariables({
          id: pantryItemId,
          stockAmount: quantity,
          ...rest,
          ...(totalCost && { totalPrice: restockPaidInputOf(totalCost) }),
          ...(packagePortions !== undefined && {
            portionsPerPackage: packagePortions,
          }),
          ...(measurementProfile && {
            measurementProfile: restockProfileInputOf(measurementProfile),
          }),
        }),
        inputs,
        { settle: { fallback: refusal, on, present } },
      );
    const settled = await (quiet
      ? send()
      : tellChange(
          pantryItemId,
          {
            did: 'bought',
            stated: measuredAmountOf(amount),
            expiresOn: batch.expiresOn ?? null,
          },
          send,
        ));
    if (settled.status === 'failed') {
      // `stockAmount.packages.size` is the input's one field named `size`.
      const { failure } = settled;
      return {
        status: 'rejected',
        sizeRefusal: failure?.field === 'size' ? failure.body : null,
      };
    }

    return { status: 'restocked' };
  };

  return { restock };
}
