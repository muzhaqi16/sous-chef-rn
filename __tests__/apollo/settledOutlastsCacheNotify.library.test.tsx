import { useApolloClient, useFragment, useQuery } from '@apollo/client/react';
import { seedFragment } from '#/test-utils/apolloMockProvider';
import {
  EdgeServer,
  renderHookOnDevice,
  settled,
} from '#/test-utils/builders/renderOnDevice';
import { LocalBrand_BrandFragmentDoc } from '#entities/brand/localBrand.generated';
import { SearchBrandsDocument } from '#operations/item/item.generated';

// Probe: Apollo hands a cache write made outside an operation to the other
// queries reading it on a timer (`scheduleNotify`), so a device's waits end
// with `settled`.
it('shows a query what a cache write changed only once settled', async () => {
  const brand = { id: 'brand-oat', version: 1, name: 'Oatly' };
  const server = new EdgeServer().answers(SearchBrandsDocument, {
    brandsConnection: { edges: [{ node: brand }] },
  });
  const { result } = renderHookOnDevice(
    () => ({
      client: useApolloClient(),
      search: useQuery(SearchBrandsDocument, {
        variables: { search: 'oa', first: 20 },
      }),
    }),
    { link: server.link },
  );
  await server.answered(SearchBrandsDocument);
  await settled();
  const names = () =>
    result.current.search.data?.brandsConnection.edges.map(
      ({ node }) => node.name,
    );
  expect(names()).toEqual(['Oatly']);

  seedFragment(result.current.client.cache, {
    id: 'Brand:brand-oat',
    fragment: LocalBrand_BrandFragmentDoc,
    fragmentName: 'localBrand_brand',
    data: { ...brand, name: 'Oatly (Sweden)' },
  });
  expect(names()).toEqual(['Oatly']);

  await settled();
  expect(names()).toEqual(['Oatly (Sweden)']);
});

// Probe: `useFragment` re-renders on its own timer (`setTimeout(update)`), so
// a reader shows a write only after it, whatever the queries show.
it('shows a fragment reader what a cache write changed only once settled', async () => {
  const brand = { id: 'brand-oat', version: 1, name: 'Oatly' };
  const { result } = renderHookOnDevice(() => ({
    client: useApolloClient(),
    brand: useFragment({
      fragment: LocalBrand_BrandFragmentDoc,
      fragmentName: 'localBrand_brand',
      from: 'Brand:brand-oat',
    }),
  }));
  const seed = (name: string) => {
    seedFragment(result.current.client.cache, {
      id: 'Brand:brand-oat',
      fragment: LocalBrand_BrandFragmentDoc,
      fragmentName: 'localBrand_brand',
      data: { ...brand, name },
    });
  };
  const name = () =>
    result.current.brand.complete ? result.current.brand.data.name : null;

  seed('Oatly');
  await settled();
  expect(name()).toBe('Oatly');

  seed('Oatly (Sweden)');
  expect(name()).toBe('Oatly');

  await settled();
  expect(name()).toBe('Oatly (Sweden)');
});
