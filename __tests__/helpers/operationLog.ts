import type { DocumentNode } from 'graphql';
import { act } from '@testing-library/react-native';
import { operationCounts } from './operationCounts';

/**
 * A link a test puts ahead of its mocks (`links`) to await an operation
 * itself, never a clock: its nth request, or its nth answer handed to the
 * client. Await an answer inside `act` (`landed` does), which then lets what
 * it started finish rendering; a request a render sends is awaited outside,
 * as `act` holds that render. A wait that is never met fails with a count.
 */
export function operationLog() {
  const counts = operationCounts();

  return {
    link: counts.link,
    /** Resolves once the operation has been sent `nth` times. */
    requested: counts.requested,
    /** Resolves once the operation's `nth` answer has reached the client. */
    answered: counts.answered,
    /**
     * Waits for the `nth` answer inside `act`, so what it started renders. A
     * real promise: `act`'s thenable returns nothing from `then`, so a chained
     * wait (`expect(…).resolves`) would move on with the scope still open.
     */
    landed: async (document: DocumentNode, nth = 1) => {
      await act(async () => {
        await counts.answered(document, nth);
      });
    },
    /**
     * Waits inside `act` until every request of the operation sent so far is
     * answered and its rendering sends no other. A read whose entity a sibling
     * read writes while it is in flight is sent again once it answers (Apollo
     * repairs the partial result), so its first answer is not its last.
     */
    settled: async (document: DocumentNode) => {
      for (let seen = counts.sent(document); ; seen = counts.sent(document)) {
        await act(async () => {
          await counts.answered(document, seen);
        });
        if (counts.sent(document) === seen) return;
      }
    },
  };
}
