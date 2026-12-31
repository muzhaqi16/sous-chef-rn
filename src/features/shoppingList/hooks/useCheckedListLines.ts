import { useTranslation } from '#i18n';
import {
  useRemoveListLines,
  useRewriteLineNotes,
} from '#features/shoppingList/offline/listWrites';

/** What a check of the food at home changes on a list, for any feature. */
export function useCheckedListLines() {
  const { t } = useTranslation('shoppingList');
  const { removeLines } = useRemoveListLines({
    refused: t('shoppingListScreens.failedToTakeOffChecked'),
  });
  const rewriteNotes = useRewriteLineNotes();
  return {
    /** Resolves whether every line named left the list; a refusal is presented. */
    takeOff: removeLines,
    /** Replaces the notes the app wrote on lines; a refusal says nothing. */
    rewriteNotes,
  };
}
