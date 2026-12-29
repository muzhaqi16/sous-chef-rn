import { ErrorCode } from '#graphql/generated/schemaTypes';
import type { Translate } from '#i18n/types';

/** What a refused join code says, in the app's words. */
export const joinHomeRefusals = (t: Translate<'home'>) => ({
  // Already in the home, or its owner turned the code off.
  [ErrorCode.Conflict]: {
    title: t('labels.error'),
    body: t('joinHome.joinConflict'),
  },
});
