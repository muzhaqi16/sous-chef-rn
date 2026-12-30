import { ApolloLink } from '@apollo/client';
import { OperationTypeNode } from 'graphql';
import { tap } from 'rxjs';
import { noteAsked } from '../answeredSinceResync';

/**
 * Notes what the server answered since the last resync, so a catch-up re-asks
 * only the rest. Only a query is ever re-asked. One with errors, or with no
 * data, is noted as such: it is asked again.
 */
export const answeredLink = new ApolloLink((operation, forward) => {
  const { operationName, operationType, variables } = operation;
  if (operationType !== OperationTypeNode.QUERY || !operationName) {
    return forward(operation);
  }
  const noteAnswer = noteAsked(operationName, variables);
  return forward(operation).pipe(
    tap(result => {
      noteAnswer({ erred: !result.data || !!result.errors?.length });
    }),
  );
});
