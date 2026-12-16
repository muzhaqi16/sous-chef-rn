import { requirePlatform } from '#platform/install';

/**
 * Whether the keypad a quantity field opens can type a fraction. iOS's
 * numbers-and-punctuation pad has `/` and a space; Android has no keypad with
 * `/`, so its quantity fields open the decimal pad and take decimals.
 */
export function quantityKeypadTypesFractions(): boolean {
  return requirePlatform('platformInfo').os !== 'android';
}
