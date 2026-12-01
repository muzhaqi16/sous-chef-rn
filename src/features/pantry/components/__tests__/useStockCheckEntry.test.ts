import { act } from '@testing-library/react-native';
import {
  recordMock,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import { drainTimers } from '#/test-utils/drainTimers';
import { StockToConfirmDocument } from '../../hooks/useStockCheck.generated';
import { useStockCheckEntryStore } from '../../store/stockCheckEntryStore';
import { useStockCheckEntry } from '../useStockCheckEntry';

let mockToday = '2026-11-29';
jest.mock('#hooks/app/useToday', () => ({ useToday: () => mockToday }));
jest.mock('#hooks/settings/useFeatureFlag', () => {
  const actual = jest.requireActual('#hooks/settings/useFeatureFlag');
  return {
    useFeatureFlag: (flag: string) =>
      flag === 'pantryTrackingFoundation' || actual.useFeatureFlag(flag),
  };
});
jest.mock('#features/pantry/hooks/useCurrentPantry', () => ({
  useCurrentPantry: () => ({ pantry: { id: 'P1', name: 'Kitchen' } }),
}));

const renderEntry = async () => {
  const inDoubt = recordMock(StockToConfirmDocument, {
    data: {
      pantry: {
        id: 'P1',
        stockToConfirm: ['milk', 'eggs'].map(id => ({ id, itemName: id })),
      },
    },
  });
  const view = renderHookWithApollo(() => useStockCheckEntry(), {
    operationMocks: [inDoubt.mock],
  });
  await drainTimers();
  return view;
};

beforeEach(() => {
  jest.useFakeTimers();
  mockToday = '2026-11-29';
  useStockCheckEntryStore.setState({ putAwayOn: null });
});
afterEach(() => jest.useRealTimers());

it('offers the stacks in doubt until a round is saved, then not until the next day', async () => {
  const { result, rerender } = await renderEntry();
  expect(result.current.count).toBe(2);

  act(() => {
    result.current.sheet?.onSaved();
  });
  await drainTimers();
  expect(result.current.count).toBe(0);

  mockToday = '2026-11-30';
  rerender({});
  await drainTimers();
  expect(result.current.count).toBe(2);
});

it('puts the entry away for the day on Not now', async () => {
  const { result } = await renderEntry();

  act(() => {
    result.current.notNow();
  });
  await drainTimers();
  expect(result.current.count).toBe(0);
});
