'use no memo';

import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { displayNames } from '#/test-utils/builders/itemNames';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { inLanguage } from '#/test-utils/inLanguage';
import { translateIn } from '#i18n';
import { RestrictionSeverity } from '#graphql/generated/schemaTypes';
import { profileTestIDs } from '#features/profile/testIDs';
import { SearchCatalogFoodsDocument } from '#features/profile/hooks/useFoodSearch.generated';
import { AvoidFoodSheet } from '../AvoidFoodSheet';
import { SEARCH_QUIET_MS } from '../FoodPicker';

const t = translateIn('profile');

/** A server finding two bacons for any term. */
const findingBacon = () =>
  new EdgeServer().answers(SearchCatalogFoodsDocument, {
    searchItemsConnection: {
      edges: [
        {
          node: {
            id: 'bacon',
            name: 'Bacon',
            displayNames: displayNames({ es: 'Tocino' }),
          },
        },
        { node: { id: 'turkey-bacon', name: 'Turkey Bacon' } },
      ],
    },
  });

const sheet = (
  visible: boolean,
  onPick: (
    food: { id: string; name: string },
    severity: RestrictionSeverity,
  ) => void,
  onDismiss = jest.fn(),
) => (
  <AvoidFoodSheet
    visible={visible}
    onDismiss={onDismiss}
    avoided={new Map()}
    onPick={onPick}
  />
);

/**
 * Types a term, steps the field's pause and the 0 ms timer the term it reports
 * sets, and waits for the search to answer.
 */
const searchFor = async (server: EdgeServer, term: string) => {
  fireEvent.changeText(
    screen.getByTestId(profileTestIDs.foodSearchInput),
    term,
  );
  await act(() => jest.advanceTimersByTimeAsync(SEARCH_QUIET_MS));
  await act(() => jest.advanceTimersByTimeAsync(0));
  await server.requested(SearchCatalogFoodsDocument);
  await server.answered(SearchCatalogFoodsDocument);
  expect(screen.getByText('Bacon')).toBeTruthy();
};

const pick = (name: string) => fireEvent.press(screen.getByText(name));

const renderSheet = async () => {
  const onDismiss = jest.fn();
  const onPick = jest.fn();
  const server = findingBacon();
  renderOnDevice(sheet(true, onPick, onDismiss), { link: server.link });
  await searchFor(server, 'bacon');
  return { onDismiss, onPick };
};

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('AvoidFoodSheet', () => {
  it('names the choice of why the food is avoided', async () => {
    await renderSheet();

    const group = screen.getByLabelText(t('dietaryProfile.avoidSeverityLabel'));
    expect(group).toHaveProp('accessibilityRole', 'radiogroup');
  });

  it("lists each food found in the app's language, else by its own name", async () => {
    await renderSheet();

    await inLanguage('es', () => {
      expect(screen.getByText('Tocino')).toBeOnTheScreen();
      expect(screen.getByText('Turkey Bacon')).toBeOnTheScreen();
    });
  });

  it('avoids the picked food by default and closes, taking one pick', async () => {
    const { onDismiss, onPick } = await renderSheet();

    pick('Bacon');
    pick('Turkey Bacon');

    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'bacon', name: 'Bacon' }),
      RestrictionSeverity.Preference,
    );
  });

  it('records an allergy when that is chosen first', async () => {
    const { onPick } = await renderSheet();

    fireEvent.press(
      screen.getByText(t('dietaryProfile.avoidSeverity.allergy')),
    );
    pick('Turkey Bacon');

    expect(onPick).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'turkey-bacon' }),
      RestrictionSeverity.Allergy,
    );
  });

  it('opens again at the mildest severity', async () => {
    const onPick = jest.fn();
    const server = findingBacon();
    const { rerender } = renderOnDevice(sheet(true, onPick), {
      link: server.link,
    });
    fireEvent.press(
      screen.getByText(t('dietaryProfile.avoidSeverity.allergy')),
    );

    rerender(sheet(false, onPick));
    rerender(sheet(true, onPick));
    await searchFor(server, 'bacon');
    pick('Bacon');

    expect(onPick).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'bacon' }),
      RestrictionSeverity.Preference,
    );
  });
});
