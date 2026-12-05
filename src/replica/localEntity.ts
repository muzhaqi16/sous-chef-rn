import type { OperationVariables, TypedDocumentNode } from '@apollo/client';
// The variant the project's HKT registration makes writeFragment take.
import type { GraphQLCodegenDataMasking } from '@apollo/client/masking';
import type { RowDefaults } from './rowDefaults';

type Row = Record<string, unknown>;
type Unmasked<TData> = GraphQLCodegenDataMasking.Unmasked<TData>;

/** An entity a local-first create makes, and where its other fields come from. */
export interface LocalEntity<TFragment> {
  fragment: TypedDocumentNode<TFragment, unknown>;
  fragmentName: string;
  /** The table's create defaults (generated), for what neither the create nor the cache states. */
  defaults: RowDefaults<unknown>;
  /** What the create knows, by field; a nested entity names its `id`. */
  known: Row & { __typename: string; id: string };
  variables?: OperationVariables;
}

export type CompletedEntity<TFragment> = Unmasked<TFragment>;
