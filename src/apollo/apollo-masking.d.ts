// Registers Apollo's data-masking HKT so `FragmentType<typeof Doc>`,
// `Unmasked<T>` and `MaybeMasked<T>` resolve against codegen's `$fragmentName`
// markers. Without this declaration merging `FragmentType<X>` is `never`.
// `cache` types `client.cache` and every `update` callback's cache.
import type { InMemoryCache, Reference } from '@apollo/client';
import type {
  FragmentType,
  GraphQLCodegenDataMasking,
} from '@apollo/client/masking';
import type { HKT } from '@apollo/client/utilities';

/**
 * What a fragment is read `from`: a row of the fragment's own type. Apollo's
 * default takes any `__typename`, and a wrong one finds nothing, silently.
 */
type FragmentSource<TData> =
  | (TData extends { __typename: infer TName }
      ? { __typename: TName; id: string }
      : never)
  | Reference
  | FragmentType<TData>
  | string;

interface FragmentSourceHKT extends HKT {
  return: FragmentSource<this['arg1']>;
}

declare module '@apollo/client' {
  export interface TypeOverrides
    extends GraphQLCodegenDataMasking.TypeOverrides {
    cache: InMemoryCache;
    FromOptionValue: FragmentSourceHKT;
  }
}
