import { nativeMethod } from './nativeModule';

const MODULE = 'AppLanguageModule';

export const AppLanguage = {
  /** Sets the phone's per-app language for the app (Android). */
  set(tag: string) {
    nativeMethod(MODULE, 'setLanguage')?.(tag);
  },
};
