'use no memo';
import { renderHook } from '@testing-library/react-native';
import { usePantrySelectorConfig } from '../usePantrySelectorConfig';

describe('usePantrySelectorConfig', () => {
  const defaultOptions = {
    pantries: [
      { id: 'p1', name: 'Kitchen' },
      { id: 'p2', name: 'Garage' },
    ],
    selectedPantryId: 'p1',
    loading: false,
    setSelectedPantryId: jest.fn(),
    closeSelector: jest.fn(),
    toPantrySettings: jest.fn(),
    toPantryAnalytics: jest.fn(),
  };

  it('returns config with correct title', () => {
    const { result } = renderHook(() =>
      usePantrySelectorConfig(defaultOptions),
    );
    expect(result.current.title).toBe('Select pantry');
  });

  it('returns data from pantries', () => {
    const { result } = renderHook(() =>
      usePantrySelectorConfig(defaultOptions),
    );
    expect(result.current.data).toEqual(defaultOptions.pantries);
  });

  it('returns three action buttons', () => {
    const { result } = renderHook(() =>
      usePantrySelectorConfig(defaultOptions),
    );
    expect(result.current.actions).toHaveLength(3);
    expect(result.current.actions[0]!.label).toBe('Create');
    expect(result.current.actions[1]!.label).toBe('Edit');
    expect(result.current.actions[2]!.label).toBe('Analytics');
  });

  it('disables edit/analytics when no pantry selected', () => {
    const { result } = renderHook(() =>
      usePantrySelectorConfig({
        ...defaultOptions,
        selectedPantryId: undefined,
      }),
    );
    expect(result.current.actions[1]!.disabled).toBe(true);
    expect(result.current.actions[2]!.disabled).toBe(true);
  });
});
