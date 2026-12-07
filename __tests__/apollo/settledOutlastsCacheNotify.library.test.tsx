import { useApolloClient } from '@apollo/client/react';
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
