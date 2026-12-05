import type { OperationVariables, TypedDocumentNode } from '@apollo/client';
// The variant the project's HKT registration makes writeFragment take.
import type { GraphQLCodegenDataMasking } from '@apollo/client/masking';

type Row = Record<string, unknown>;
type Unmasked<TData> = GraphQLCodegenDataMasking.Unmasked<TData>;

/** The neutral fields of each record type a row reaches (generated). */
export type NeutralByType = Readonly<Record<string, Readonly<Row>>>;

/** An entity a local-first create makes, and where its other fields come from. */
export interface LocalEntity<TFragment> {
  fragment: TypedDocumentNode<TFragment, unknown>;
  fragmentName: string;
  /** The schema's resting value for every field (generated from the SDL). */
  neutral: Unmasked<TFragment>;
  /** The same, per type, for a nested record the create names. */
  neutralByType: NeutralByType;
  /** What the create knows, by field; a nested entity names its `id`. */
  known: Row & { __typename: string; id: string };
  variables?: OperationVariables;
}

export type CompletedEntity<TFragment> = Unmasked<TFragment>;
