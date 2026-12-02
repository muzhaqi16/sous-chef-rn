import type { InstallReferral } from '#platform/ports';
import { isRecord } from '#utils/isRecord';
import { nativeMethod } from './nativeModule';

const referralOf = (value: unknown): InstallReferral | null => {
  if (!isRecord(value)) return null;
  const { referrer, installBeganAt } = value;
  return typeof referrer === 'string' && typeof installBeganAt === 'number'
    ? { referrer, installBeganAt }
    : null;
};

/**
 * Google Play's install referrer. The module answers null rather than reject
 * when Play cannot say; iOS has no such module, so it answers null there too.
 */
export const InstallReferrer = {
  async read(): Promise<InstallReferral | null> {
    const read = nativeMethod('InstallReferrerModule', 'read');
    return read ? referralOf(await read()) : null;
  },
};
