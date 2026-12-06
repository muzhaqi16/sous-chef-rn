import { eq } from 'drizzle-orm';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import {
  dismissedSuggestionRows,
  type DismissedSuggestionFields,
} from './dismissalRows.generated';

/** The dismissal the device holds under `id`, if any. */
export const heldDismissal = (id: string): DismissedSuggestionFields | null => {
  const store = heldReplica();
  return store
    ? rowDb(store)
        .select()
        .from(dismissedSuggestionRows)
        .where(eq(dismissedSuggestionRows.id, id))
        .get() ?? null
    : null;
};
