// A queued write's `update` never runs on its answer: the queue resolves the
// call with a null payload, and the replay's answer reaches only its `commit`.
// So `useMutation` of a write the API lets a client queue, or of one sent
// `localFirst`, takes no `update`: given one, it returns nothing to destructure.
// `skipLibCheck` skips this file; `QueuedWriteRefusesUpdate` checks it merged.
import type {
  InMemoryCache,
  MutationUpdaterFunction,
  OperationVariables,
  TypedDocumentNode,
} from '@apollo/client';
import type { useMutation } from '@apollo/client/react';
import type { QueueableMutationField } from '#graphql/generated/mutationDocuments.generated';

/** `unknown` for a write the API lets a client queue, else `never`. */
type Queueable<TData> = [Extract<keyof TData, QueueableMutationField>] extends [
  never,
]
  ? never
  : unknown;

/** Options carrying an `update`. */
type Updating<TData, TVariables extends OperationVariables> = Omit<
  useMutation.Options<TData, TVariables, InMemoryCache>,
  'update'
> & { update: MutationUpdaterFunction<TData, TVariables, InMemoryCache> };

declare module '@apollo/client/react' {
  /** What `useMutation` returns for a queueable write given an `update`. */
  interface QueuedWriteTakesNoUpdate {
    readonly 'a queueable write lands its answer in its commit, never an update': never;
  }

  namespace useMutation {
    interface Signature {
      <TData, TVariables extends OperationVariables>(
        mutation: TypedDocumentNode<TData, TVariables> & Queueable<TData>,
        options: Updating<NoInfer<TData>, NoInfer<TVariables>>,
      ): QueuedWriteTakesNoUpdate;
      <TData, TVariables extends OperationVariables>(
        mutation: TypedDocumentNode<TData, TVariables>,
        options: Updating<NoInfer<TData>, NoInfer<TVariables>> & {
          context: { localFirst: true };
        },
      ): QueuedWriteTakesNoUpdate;
    }
  }
}
