import type { StrictTypedTypePolicies } from '#graphql/generated/typePolicies.generated';

/** The name of a type the schema declares. */
export type Typename = keyof StrictTypedTypePolicies;

/**
 * What names one row. Apollo types `__typename` as any string, and a misspelt
 * one finds nothing and says nothing.
 */
export type EntityKey = { __typename: Typename; id: string };
