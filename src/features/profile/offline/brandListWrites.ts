import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { UnreadVersionError } from '#apollo/utils/entityWriteChain';
import { settleMutation } from '#apollo/utils/settleMutation';
import { BRAND_LIST_TABLE } from '#entities/account/accountRows.generated';
import { useTranslation } from '#i18n';
import { heldRow } from '#replica/useRow';
import { updateBrandListWrite } from './localWrites';

/** What a list's edit changes: its name, or whether it flags a scan. */
export type BrandListChanges = { name?: string; enabled?: boolean };

/**
 * Renames or switches one of the person's lists, local-first, stating as its
 * lock the version of the list the device holds as it sends; a list it does
 * not hold fails unsent. Resolves whether the change stands.
 */
export function useUpdateBrandList() {
  const { t } = useTranslation('profile');
  const settle = { fallback: t('brandLists.errors.updateFailed') };
  const update = useLocalWrite(updateBrandListWrite, settle);

  return async (
    id: string,
    { name, enabled }: BrandListChanges,
  ): Promise<boolean> => {
    const version = heldRow(BRAND_LIST_TABLE, id)?.version;
    if (version === undefined) {
      await settleMutation(
        () => Promise.reject(new UnreadVersionError('BrandList')),
        { ...settle, document: updateBrandListWrite.document },
      );
      return false;
    }
    const fields = {
      ...(name === undefined ? {} : { name }),
      ...(enabled === undefined ? {} : { isEnabled: enabled }),
    };
    const settled = await update.send(
      { input: { id, ...fields, version } },
      { entity: { __typename: 'BrandList', id }, fields },
    );
    return settled.status !== 'failed';
  };
}
