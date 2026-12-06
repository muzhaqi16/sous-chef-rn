import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import { renderWithApollo } from '#/test-utils/apolloMockProvider';
import { landRecipes, recipeRow } from '#/test-utils/fixtures/recipeFixtures';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { kitTestIDs } from '#components/testIDs';
import { useStore } from '#store';
import { MyRecipes } from '../MyRecipes';

// Its repeating diagnostics timer never drains: 0 is the hook's own off switch.
jest.mock('#hooks/performance/useFlashListPerformance', () => {
  const actual = jest.requireActual(
    '#hooks/performance/useFlashListPerformance',
  );
  return {
    ...actual,
    useFlashListPerformance: (list: unknown, options: object) =>
      actual.useFlashListPerformance(list, { ...options, reportInterval: 0 }),
  };
});

jest.mock('#hooks/navigation/useAppNavigation');
jest.mock('#hooks/performance/useScreenTransition');
jest.mock('#hooks/auth/useIsLoggedOut', () => ({
  useIsLoggedOut: jest.fn(() => false),
}));

beforeEach(() => {
  openReplicaForSeeds();
  useStore.setState({
    user: {
      id: 'author-1',
      email: 'a@example.com',
      emailVerified: true,
      onBoarded: true,
    },
    isOnline: true,
    apiReachable: null,
  });
});

afterEach(() => {
  useStore.setState({ user: null, isOnline: true, apiReachable: null });
  dropReplicaForSeeds();
});

describe('MyRecipes', () => {
  it('offline with none of them held, says so instead of "no recipes"', () => {
    useStore.setState({ isOnline: false });
    renderWithApollo(<MyRecipes />);

    expect(screen.getByTestId(kitTestIDs.stateOffline)).toBeTruthy();
    expect(screen.queryByText('No recipes yet')).toBeNull();
  });

  it('shows the held recipes offline', () => {
    useStore.setState({ isOnline: false });
    landRecipes([recipeRow({ id: 'r-1', name: 'Apple pie' })]);
    renderWithApollo(<MyRecipes />);

    expect(screen.getByText('Apple pie')).toBeTruthy();
  });

  it('a search matching none of them says no results, not an empty library', () => {
    landRecipes([recipeRow({ id: 'r-1', name: 'Apple pie' })]);
    renderWithApollo(<MyRecipes />);

    fireEvent.changeText(
      screen.getByPlaceholderText('Search my recipes...'),
      'Banana',
    );

    expect(screen.getByText('No results for "Banana"')).toBeTruthy();
    expect(screen.queryByText('Apple pie')).toBeNull();
  });
});
