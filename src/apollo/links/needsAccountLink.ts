import { ApolloLink, Observable } from '@apollo/client';
import { onlineWriteNeed } from '#apollo/pendingWrites/onlineWriteRegistry';
import { NeedsAccountError } from '#utils/errors/needsAccountError';
import { usesWithoutAccount } from '#store/accessors';

/**
 * Holds back everything a person with no account asks of the server, so nothing
 * of theirs is sent. A sign-in goes through, and so does a write the phone
 * settles itself: `queueLink` keeps that one.
 */
export const createNeedsAccountLink = () =>
  new ApolloLink((operation, forward) => {
    if (!usesWithoutAccount()) return forward(operation);

    const need = onlineWriteNeed(operation.operationName);
    const signsIn = need === 'identity' || need === 'session';
    if (signsIn || operation.getContext().localFirst === true) {
      return forward(operation);
    }
    return new Observable(observer => {
      observer.error(new NeedsAccountError(operation.operationName));
    });
  });
