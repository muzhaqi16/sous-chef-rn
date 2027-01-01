'use no memo';

import React from 'react';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { displayNames } from '#/test-utils/builders/itemNames';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { inLanguage } from '#/test-utils/inLanguage';
import { translateIn } from '#i18n';
import type { AvoidedFood } from '#features/profile/domain/dietaryAnswers';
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

const ONION = { id: 'onion', name: 'Onion', severity: 'PREFERENCE' } as const;
const BACON = { id: 'bacon', name: 'Bacon', severity: 'PREFERENCE' } as const;

const onDone = jest.fn();
const onDismiss = jest.fn();

const sheet = (visible: boolean, foods: readonly AvoidedFood[] = []) => (
  <AvoidFoodSheet
    visible={visible}
    onDismiss={onDismiss}
    avoided={{ allergens: [], foods }}
    onDone={onDone}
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
  expect(screen.getByText('Turkey Bacon')).toBeTruthy();
};

const pick = (name: string) =>
  fireEvent.press(
    screen.getByLabelText(t('dietaryProfile.avoidNamed', { name })),
  );

const done = () => fireEvent.press(screen.getByLabelText(t('labels.done')));

const renderSheet = async (foods?: readonly AvoidedFood[]) => {
  const server = findingBacon();
  const view = renderOnDevice(sheet(true, foods), { link: server.link });
  await searchFor(server, 'bacon');
  return view;
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('AvoidFoodSheet', () => {
  it("lists each food found in the app's language, else by its own name", async () => {
    await renderSheet();

    await inLanguage('es', () => {
      expect(screen.getByText('Tocino')).toBeOnTheScreen();
      expect(screen.getByText('Turkey Bacon')).toBeOnTheScreen();
    });
  });

  it('shows a food picked with a choice of why, named by it, in place of the search', async () => {
    await renderSheet();

    pick('Bacon');

    expect(
      screen.getByTestId(profileTestIDs.foodSearchInput),
    ).toHaveDisplayValue('');
    expect(screen.queryByText('Turkey Bacon')).not.toBeOnTheScreen();
    expect(screen.getByLabelText('Bacon')).toHaveProp(
      'accessibilityRole',
      'radiogroup',
    );
  });

  it('hands over what is avoided, each for its own reason, once Done closes it', async () => {
    await renderSheet([ONION]);

    pick('Bacon');
    fireEvent.press(
      within(screen.getByTestId(profileTestIDs.avoidReason('onion'))).getByText(
        t('dietaryProfile.avoidSeverity.allergy'),
      ),
    );
    expect(onDone).not.toHaveBeenCalled();
    done();
    done();

    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onDone.mock.calls).toEqual([
      [
        { allergens: [], foods: [BACON, { ...ONION, severity: 'ALLERGY' }] },
        { allergens: [], foods: [ONION] },
      ],
    ]);
  });

  it('puts a food picked again first, for the reason it has', async () => {
    const allergy = { ...BACON, severity: 'ALLERGY' } as const;
    await renderSheet([ONION, allergy]);

    pick('Bacon');
    done();

    expect(onDone).toHaveBeenCalledWith(
      { allergens: [], foods: [allergy, ONION] },
      expect.anything(),
    );
  });

  it('opens again on what is avoided, with nothing picked before kept', async () => {
    const { rerender } = await renderSheet([ONION]);
    pick('Bacon');

    rerender(sheet(false, [ONION]));
    rerender(sheet(true, [ONION]));

    expect(screen.getByLabelText('Onion')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Bacon')).not.toBeOnTheScreen();
  });
});
