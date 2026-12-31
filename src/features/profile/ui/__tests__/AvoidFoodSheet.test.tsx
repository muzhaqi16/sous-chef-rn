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
  ) => Promise<boolean>,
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

/** Picks a food, and waits for the add the sheet hands it to settle. */
const pick = async (name: string, onPick: jest.Mock) => {
  fireEvent.press(screen.getByText(name));
  await act(async () => {
    await onPick.mock.results.at(-1)?.value;
  });
};

const renderSheet = async (added: boolean) => {
  const onDismiss = jest.fn();
  const onPick = jest.fn().mockResolvedValue(added);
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
    await renderSheet(true);

    const group = screen.getByLabelText(t('dietaryProfile.avoidSeverityLabel'));
    expect(group).toHaveProp('accessibilityRole', 'radiogroup');
  });

  it("lists each food found in the app's language, else by its own name", async () => {
    await renderSheet(true);

    await inLanguage('es', () => {
      expect(screen.getByText('Tocino')).toBeOnTheScreen();
      expect(screen.getByText('Turkey Bacon')).toBeOnTheScreen();
    });
  });

  it('avoids the picked food by default, then closes', async () => {
    const { onDismiss, onPick } = await renderSheet(true);

    await pick('Bacon', onPick);

    expect(onDismiss).toHaveBeenCalled();
    expect(onPick).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'bacon', name: 'Bacon' }),
      RestrictionSeverity.Preference,
    );
  });

  it('records an allergy when that is chosen first', async () => {
    const { onPick } = await renderSheet(true);

    fireEvent.press(
      screen.getByText(t('dietaryProfile.avoidSeverity.allergy')),
    );
    await pick('Turkey Bacon', onPick);

    expect(onPick).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'turkey-bacon' }),
      RestrictionSeverity.Allergy,
    );
  });

  it('opens again at the mildest severity', async () => {
    const onPick = jest.fn().mockResolvedValue(true);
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
    await pick('Bacon', onPick);

    expect(onPick).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'bacon' }),
      RestrictionSeverity.Preference,
    );
  });

  it('stays open when the food could not be added', async () => {
    const { onDismiss, onPick } = await renderSheet(false);

    await pick('Bacon', onPick);

    expect(onPick).toHaveBeenCalled();
    expect(onDismiss).not.toHaveBeenCalled();
  });
});
