import { t } from '#i18n';
import { usesWithoutAccount } from '#store/accessors';
import {
  settleMutation,
  type Settled,
  type SettleOptions,
} from './settleMutation';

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

/**
 * Refuses, unsent, a write whose amount does not convert to the unit its row
 * is in. The server refuses it on the unit; with no account the phone does.
 * Null when the write may go on.
 */
export const refusedAsUnconvertible = (
  converts: boolean,
  settle: Omit<SettleOptions, 'fallback'>,
): Promise<Settled<unknown>> | null =>
  converts || !usesWithoutAccount()
    ? null
    : unnamedUnit({ ...settle, fallback: t('errors.unitNotConvertible') });
