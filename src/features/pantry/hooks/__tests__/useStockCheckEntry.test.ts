import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { StockToConfirmDocument } from '../useStockCheck.generated';
import { useStockCheckEntryStore } from '#features/pantry/store/stockCheckEntryStore';
import { useStockCheckEntry } from '../useStockCheckEntry';

/** A server that holds two of the pantry's stacks in doubt. */
const inDoubt = () =>
  new EdgeServer().answers(StockToConfirmDocument, {
    pantry: { id: 'P1', stockToConfirm: [{ id: 'milk' }, { id: 'eggs' }] },
  });

/** The entry over the home's one pantry, its two stacks held. */
const renderEntry = async (server: EdgeServer, stockChecks = true) => {
  const view = renderHookOnDevice(() => useStockCheckEntry(), {
    seed: [
      anAccount({ id: 'user-1' }),
      aHome({ id: 'home-1', pantries: ['P1'] }),
      aPantry({
        id: 'P1',
        homeId: 'home-1',
        selected: true,
        items: [aPantryItem({ id: 'milk' }), aPantryItem({ id: 'eggs' })],
      }),
    ],
    link: server.link,
    buildFlags: { pantryTrackingFoundation: stockChecks },
  });
  if (stockChecks) await server.answered(StockToConfirmDocument);
  return view;
};

beforeEach(() => {
  useStockCheckEntryStore.setState({ putAwayOn: null });
});

it('offers the stacks in doubt until a round is saved, then not for the day', async () => {
  const { result } = await renderEntry(inDoubt());
  expect(result.current.count).toBe(2);

  act(() => {
    result.current.sheet?.onSaved();
  });

  expect(result.current.count).toBe(0);
});

it('puts the entry away for the day on Not now', async () => {
  const { result } = await renderEntry(inDoubt());

  act(() => {
    result.current.notNow();
  });

  expect(result.current.count).toBe(0);
});

it('offers them again on a later day', async () => {
  useStockCheckEntryStore.setState({ putAwayOn: '2020-01-01' });

  const { result } = await renderEntry(inDoubt());

  expect(result.current.count).toBe(2);
});

it('offers nothing, and asks nothing, with stock checks off', async () => {
  const server = inDoubt();
  const { result } = await renderEntry(server, false);

  expect(result.current.count).toBe(0);
  expect(result.current.sheet).toBeNull();
  expect(server.requestsFor(StockToConfirmDocument)).toEqual([]);
});
