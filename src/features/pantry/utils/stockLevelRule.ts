import { string } from 'yup';
import { clearsLowMark } from '#features/pantry/domain/stockLevels';
import { translateIn } from '#i18n';
import { parseDecimalInput } from '#utils/parseDecimalInput';
import {
  lazyMessage,
  quantityCapMessage,
  withinQuantityCap,
} from '#utils/validation/common';

const t = translateIn('pantry');

/** A low-stock or restock level as typed: blank for none, else zero or more. */
export const stockLevelRule = string()
  .defined()
  .test('stock-level', lazyMessage('errors.invalidQuantity'), value => {
    if (!value.trim()) return true;
    const level = parseDecimalInput(value);
    return !Number.isNaN(level) && level >= 0;
  })
  .test('quantity-cap', quantityCapMessage, withinQuantityCap);

/** A level as typed; null when blank, or when its own rule refuses it. */
const levelOf = (typed: string | undefined): number | null => {
  const level = parseDecimalInput(typed ?? '');
  return Number.isNaN(level) ? null : level;
};

/** Whether the stock-up level, as typed, is no lower than the alert level. */
export const stocksPastAlert = (
  stockUpTo: string | undefined,
  alertDownTo: string | undefined,
): boolean => clearsLowMark(levelOf(stockUpTo), levelOf(alertDownTo));

export const stockUpBelowAlert = () => t('itemForm.stockUpBelowAlert');
