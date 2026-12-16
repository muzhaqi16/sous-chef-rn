import { useState } from 'react';
import type { TypedDocumentNode } from '@apollo/client';
import type { Unmasked } from '@apollo/client/masking';
import { useApolloClient } from '@apollo/client/react';
import {
  catalogFetchedAt,
  catalogFetchKey,
  type CatalogField,
} from '#features/recipes/store/catalogFetchTimes';

type CatalogFetchPolicy = 'cache-first' | 'cache-and-network' | 'network-only';

interface CatalogReadOptions {
  fetchPolicy: CatalogFetchPolicy;
  refetchOn: false;
  /**
   * A refresh hands the field policy the page it holds to keep: Apollo's default
   * for `refetch()` overwrites, passing the merge no `existing`.
   */
  refetchWritePolicy: 'merge';
}

interface CatalogRead<TData> {
  field: CatalogField;
  /** How long a complete answer is served from the device. */
  maxAgeMs: number;
  /** Reads `readQuery`'s answer, which Apollo types unmasked. */
  pageOf: (data: Unmasked<TData>) => { isCatalogAvailable: boolean };
}

/**
 * A catalog read's options, declining resync. Its policy is decided once per
 * set of `variables`, so the clock is read as they change and never on a
 * re-render; the read keeps that policy while they stay.
 */
export function useCatalogReadOptions<
  TData,
  TVariables extends Record<string, unknown>,
>(
  query: TypedDocumentNode<TData, TVariables>,
  variables: TVariables | null,
  { field, maxAgeMs, pageOf }: CatalogRead<TData>,
) {
  const client = useApolloClient();
  const key = variables === null ? null : JSON.stringify(variables);
  const policyOf = (): CatalogFetchPolicy => {
    if (variables === null) return 'cache-first';
    const held = client.readQuery({ query, variables });
    // Nothing held: `cache-first` asks the API anyway.
    if (!held) return 'cache-first';
    if (!pageOf(held).isCatalogAvailable) return 'network-only';
    const fetchedAt = catalogFetchedAt(catalogFetchKey(field, variables));
    return fetchedAt === undefined || Date.now() - fetchedAt > maxAgeMs
      ? 'cache-and-network'
      : 'cache-first';
  };
  const [chosen, setChosen] = useState(() => ({ key, policy: policyOf() }));
  let fetchPolicy = chosen.policy;
  if (chosen.key !== key) {
    fetchPolicy = policyOf();
    setChosen({ key, policy: fetchPolicy });
  }
  return {
    fetchPolicy,
    refetchOn: false,
    refetchWritePolicy: 'merge',
  } satisfies CatalogReadOptions;
}
