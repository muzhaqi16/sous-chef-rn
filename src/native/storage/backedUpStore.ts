import { createMMKV, type MMKV } from 'react-native-mmkv';
import type { BackedUpStore } from '#platform/ports';

/** The backed-up file's MMKV id, which the platforms' backup rules name. */
export const BACKED_UP_STORAGE_ID = 'sous-chef-display';

let opened: MMKV | null = null;

// Unencrypted, so it opens at its first use with no key to wait for.
const file = (): MMKV => {
  opened ??= createMMKV({ id: BACKED_UP_STORAGE_ID });
  return opened;
};

/** The backed-up store over its own unencrypted MMKV file. */
export const mmkvBackedUpStore: BackedUpStore = {
  getString: key => file().getString(key),
  set: (key, value) => file().set(key, value),
  remove: key => {
    file().remove(key);
  },
};
