import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { UnreadVersionError } from '#apollo/utils/entityWriteChain';
import {
  settleMutation,
  type SettledFailure,
  type SettleOptions,
} from '#apollo/utils/settleMutation';
import type { HomeChanges } from '#entities/home/domain/home';
import { HOME_TABLE } from '#entities/home/homeRows.generated';
import { useTranslation } from '#i18n';
import { heldRow } from '#replica/useRow';
import { updateHomeWrite } from './localWrites';

/**
 * A home's settings, local-first, stating as its lock the version of the row
 * the device holds as it sends. Its own module: `localFirstReplaySafety` reads
 * a file for `localFirst` and holds every operation that file names.
 */
export function useUpdateHome() {
  const { t } = useTranslation();
  const update = useLocalWrite(updateHomeWrite, {
    fallback: t('errors.updateHomeFailed'),
  });

  /**
   * `fallback` is the copy a failure shows when its code has none. The
   * failure, if any: a form that shows it on its field passes `onField`, and
   * nothing else shows it.
   */
  const updateHome = async (
    id: string,
    changes: HomeChanges,
    fallback: string,
    { onField = false }: { onField?: boolean } = {},
  ): Promise<SettledFailure | undefined> => {
    const present: SettleOptions['present'] = onField ? 'none' : undefined;
    const settle = { fallback, present };
    const version = heldRow(HOME_TABLE, id)?.version;
    if (version === undefined) {
      const unread = await settleMutation(
        () => Promise.reject(new UnreadVersionError('Home')),
        { ...settle, document: updateHomeWrite.document },
      );
      return unread.failure;
    }
    const settled = await update.send(
      { input: { id, ...changes, version } },
      { entity: { __typename: 'Home', id }, fields: changes },
      { settle },
    );
    return settled.failure;
  };

  return { updateHome };
}
