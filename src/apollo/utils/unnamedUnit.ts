import { settleMutation, type SettleOptions } from './settleMutation';

/** An amount in a unit the device cannot state, or cannot convert. */
class UnnamedUnitError extends Error {
  constructor() {
    super('No held unit states this amount');
    this.name = 'UnnamedUnitError';
  }
}

/** A write whose amount no held unit can state: it fails unsent. */
export const unnamedUnit = (settle: SettleOptions) =>
  settleMutation(() => Promise.reject(new UnnamedUnitError()), settle);
