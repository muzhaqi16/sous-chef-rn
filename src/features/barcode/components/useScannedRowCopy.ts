import { fromDateKey, toDateKey } from '#domain/dateKey';
import type { StorageState } from '#entities/pantryItem/domain/pantryItem';
import { hasRunOut } from '#entities/pantryItem/domain/stockDisplay';
import { useStockDays } from '#entities/pantryItem/pantryItemData';
import type { ShownProduct } from '#features/barcode/hooks/useListedProduct';
import { statedTextOf } from '#features/barcode/utils/listedProduct';
import { piecesPerPackage } from '#features/barcode/utils/scanAmount';
import type { ListedProduct } from '#features/pantry/domain/scanList';
import { formatAmountLeft } from '#features/pantry/hooks/usePantryItemTransformation';
import { useToday } from '#hooks/app/useToday';
import { useTranslation } from '#i18n';
import { useIsApiUnavailable } from '#store/useAppStore';
import { formatShortDate } from '#utils/formatters/date';

const SEPARATOR = ' · ';

/** What a scanned product's row says: its name, its details, and what an add does. */
export function useScannedRowCopy(
  row: ListedProduct,
  { item, name, needsName, as, values, joins }: ShownProduct,
  {
    listState,
    hasFailed,
  }: { listState: StorageState | null; hasFailed: boolean },
) {
  const { t } = useTranslation('barcode');
  const offline = useIsApiUnavailable();
  const today = useToday();
  const joinedDays = useStockDays(joins?.id ?? null);
  const placeOf = (state: StorageState): string => {
    switch (state) {
      case 'AMBIENT':
        return t('storageState.AMBIENT');
      case 'REFRIGERATED':
        return t('storageState.REFRIGERATED');
      case 'FROZEN':
        return t('storageState.FROZEN');
      case 'NONE':
        return '';
    }
  };

  const { amount, size } = statedTextOf(values);
  const stated = size ? t('barcode.amount.ofSize', { amount, size }) : amount;

  const details = () => {
    if (name === null) {
      if (needsName) return t('scanList.needsName');
      if (offline) return t('scanList.waiting');
      return hasFailed ? t('scanList.lookupFailed') : t('scanList.lookingUp');
    }
    // The count beside it says how many: more is said of what isn't one each.
    const isPlain = !row.amount && piecesPerPackage(item) === 1;
    return [
      isPlain && size ? size : stated,
      row.storageState && placeOf(row.storageState),
      row.expiresOn &&
        t('scanList.expiresOn', {
          date: formatShortDate(fromDateKey(row.expiresOn)),
        }),
    ]
      .filter(Boolean)
      .join(SEPARATOR);
  };

  const heldNote = (): string | null => {
    const held = joins && formatAmountLeft(joins, as.system);
    if (!joins || !held) return null;
    const chosen = row.storageState ?? listState;
    // In another unit the server may open a stack of its own.
    const isJoined = joins.unitId === values.unitId;
    const place =
      chosen && joins.storageState !== chosen
        ? placeOf(joins.storageState)
        : '';
    // Nothing is there to add to, but the food still goes where it was kept.
    if (hasRunOut(joins)) {
      return isJoined && place ? t('scanList.goesWhereKept', { place }) : null;
    }
    const note = !isJoined
      ? t('scanList.youHave', { held })
      : place
      ? t('scanList.joinsIn', { amount: stated, held, place })
      : t('barcode.amount.joinsHeld', { amount: stated, held });
    return toDateKey(new Date(joinedDays?.stockedAt ?? joins.createdAt)) ===
      today
      ? [note, t('scanList.addedToday')].join(SEPARATOR)
      : note;
  };

  return {
    title: name ?? row.barcodes[0]?.value ?? '',
    subtitle: details(),
    note: heldNote(),
  };
}
