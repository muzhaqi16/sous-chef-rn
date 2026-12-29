import { string } from 'yup';
import { parseDecimalInput } from '#utils/parseDecimalInput';
import {
  lazyMessage,
  quantityCapMessage,
  withinQuantityCap,
} from '#utils/validation/common';

/** A low-stock or restock level as typed: blank for none, else zero or more. */
export const stockLevelRule = string()
  .defined()
  .test('stock-level', lazyMessage('errors.invalidQuantity'), value => {
    if (!value.trim()) return true;
    const level = parseDecimalInput(value);
    return !Number.isNaN(level) && level >= 0;
  })
  .test('quantity-cap', quantityCapMessage, withinQuantityCap);
