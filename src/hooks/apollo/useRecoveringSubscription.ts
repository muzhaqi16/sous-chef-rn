import type { OperationVariables, TypedDocumentNode } from '@apollo/client';
import {
  skipToken,
  useSubscription,
  type SkipToken,
} from '@apollo/client/react';
import { useSubscriptionTransportRecovery } from './useSubscriptionTransportRecovery';

/**
 * `useSubscription`, re-subscribed when the transport ends it. Apollo never
 * restarts an errored subscription, so one ended by a close graphql-ws will not
 * re-dial would deliver nothing for the rest of the session.
 */
export function useRecoveringSubscription<
  TData,
  TVariables extends OperationVariables,
>(
  document: TypedDocumentNode<TData, TVariables>,
  options:
    | SkipToken
    | useSubscription.Options<NoInfer<TData>, NoInfer<TVariables>>,
): void {
  const subscription = useSubscription(document, options);
  useSubscriptionTransportRecovery(
    document,
    subscription,
    options === skipToken,
  );
}
