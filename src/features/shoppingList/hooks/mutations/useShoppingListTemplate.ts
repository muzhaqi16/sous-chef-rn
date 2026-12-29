/**
 * Both are local-first. markAsTemplate is an absolute flag set keyed by the list
 * id. createFromTemplate copies the template on the device — one create plus one
 * batch add, every row under a client-minted id — rather than asking the server
 * to fan out.
 */

import { listNameOf } from '#entities/shoppingList/domain/shoppingList';
import { useTranslation } from '#i18n';
import { listFromTemplate } from '#features/shoppingList/utils/listFromTemplate';
import { useCopyShoppingList } from './useCopyShoppingList';
import { useMarkListTemplate } from '#features/shoppingList/offline/listStateWrites';
import { toastService } from '#services/toastService';
import { firstNonBlank } from '#domain/firstNonBlank';
import { usePreferredCurrency } from '#hooks/settings/useMoney';

export function useShoppingListTemplate() {
  const { t } = useTranslation('shoppingList');
  const currency = usePreferredCurrency();
  const mark = useMarkListTemplate({
    fallback: t('shoppingListScreens.failedToSaveTemplate'),
  });
  const {
    loadSource,
    copyList,
    copying: creating,
  } = useCopyShoppingList(t('shoppingListScreens.failedToCreateFromTemplate'));

  /**
   * `homeId` overrides the template's own link; leaving it out keeps the
   * template's home, which the server's fan-out could not carry at all.
   */
  const createFromTemplate = async (
    templateId: string,
    name?: string,
    homeId?: string | null,
  ): Promise<string | null> => {
    const source = loadSource(templateId);
    if (!source) return null;

    const derived = listFromTemplate(source, {
      name:
        firstNonBlank(name)?.trim() ??
        listNameOf(t('labels.copyOfName', { name: source.name })),
      currency,
    });

    const listId = await copyList(derived, { homeId });
    if (!listId) return null;
    if (derived.skipped.length > 0) {
      toastService.info(
        t('shoppingListScreens.copyLinesSkipped', {
          count: derived.skipped.length,
        }),
      );
    }
    return listId;
  };

  return {
    markAsTemplate: mark.markTemplate,
    createFromTemplate,
    marking: mark.sending,
    creating,
  };
}
