import { useApolloClient, useFragment } from '@apollo/client/react';
import { act } from '@testing-library/react-native';
import { seedFragment } from '#/test-utils/apolloMockProvider';
import {
  EdgeServer,
  renderHookOnDevice,
  settled,
} from '#/test-utils/builders/renderOnDevice';
import { LocalUnit_UnitFragmentDoc } from '#entities/unit/localUnit.generated';
import { useUnitAutocomplete } from '#features/catalog/hooks/useUnitAutocomplete';
import { SearchUnitsDocument } from '#operations/item/unit.generated';

// Probe: Apollo hands a cache write made outside an operation to the other
// queries reading it on a timer (`scheduleNotify`), so a device's waits end
// with `settled`.
it('shows a query what a cache write changed only once settled', async () => {
  const pound = { id: 'unit-lb', name: 'pound', symbol: 'lb' };
  const server = new EdgeServer().answers(SearchUnitsDocument, {
    searchUnits: [pound],
  });
  const { result } = renderHookOnDevice(
    () => ({ client: useApolloClient(), search: useUnitAutocomplete() }),
    { link: server.link },
  );
  act(() => {
    result.current.search.handleSearchTermChange('po');
  });
  await server.requested(SearchUnitsDocument);
  await server.answered(SearchUnitsDocument);
  const names = () => result.current.search.displayItems.map(unit => unit.name);

  seedFragment(result.current.client.cache, {
    id: 'Unit:unit-lb',
    fragment: LocalUnit_UnitFragmentDoc,
    fragmentName: 'localUnit_unit',
    data: { ...pound, name: 'pound (US)' },
  });
  expect(names()).toEqual(['pound']);

  await settled();
  expect(names()).toEqual(['pound (US)']);
});

// Probe: `useFragment` re-renders on its own timer (`setTimeout(update)`), so
// a reader shows a write only after it, whatever the queries show.
it('shows a fragment reader what a cache write changed only once settled', async () => {
  const pound = { id: 'unit-lb', name: 'pound', symbol: 'lb' };
  const { result } = renderHookOnDevice(() => ({
    client: useApolloClient(),
    unit: useFragment({
      fragment: LocalUnit_UnitFragmentDoc,
      fragmentName: 'localUnit_unit',
      from: 'Unit:unit-lb',
    }),
  }));
  const seed = (name: string) => {
    seedFragment(result.current.client.cache, {
      id: 'Unit:unit-lb',
      fragment: LocalUnit_UnitFragmentDoc,
      fragmentName: 'localUnit_unit',
      data: { ...pound, name },
    });
  };
  const name = () =>
    result.current.unit.complete ? result.current.unit.data.name : null;

  seed('pound');
  await settled();
  expect(name()).toBe('pound');

  seed('pound (US)');
  expect(name()).toBe('pound');

  await settled();
  expect(name()).toBe('pound (US)');
});
