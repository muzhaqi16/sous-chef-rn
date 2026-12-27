import { useTranslation } from '#i18n';
import {
  useRemoveListLines,
  useRewriteLineNote,
} from '#features/shoppingList/offline/listWrites';

/** What a check of the food at home changes on a list, for any feature. */
export function useCheckedListLines() {
  const { t } = useTranslation('shoppingList');
  const { removeLines } = useRemoveListLines({
    refused: t('shoppingListScreens.failedToTakeOffChecked'),
  });
  const rewriteNote = useRewriteLineNote();
  return {
    /** Resolves whether every line named left the list; a refusal is presented. */
    takeOff: removeLines,
    /** Replaces the note the app wrote on a line; a refusal says nothing. */
    rewriteNote,
  };
}
