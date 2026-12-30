import { ErrorCode } from '#graphql/generated/schemaTypes';
import type { Translate } from '#i18n/types';

/** What a refused join code says, in the app's words. */
export const joinHomeRefusals = (t: Translate<'home'>) => ({
  [ErrorCode.Conflict]: {
    title: t('labels.error'),
    body: t('joinHome.alreadyInThisHome'),
  },
  // A code no home has, or one its home turned off.
  [ErrorCode.NotFound]: {
    title: t('labels.error'),
    body: t('joinHome.notFoundDescription'),
  },
});
