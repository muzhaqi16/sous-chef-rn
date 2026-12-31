'use no memo';

import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { Kind, valueFromASTUntyped, visit } from 'graphql';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { translateIn } from '#i18n';
import { useStore } from '#store';
import { profileTestIDs } from '#features/profile/testIDs';
import {
  CommonlyAvoidedFoodsDocument,
  SearchCatalogFoodsDocument,
} from '#features/profile/hooks/useFoodSearch.generated';
import { RestrictionSeverity } from '#graphql/generated/schemaTypes';
import { AvoidFoodSheet } from '../AvoidFoodSheet';
import { SEARCH_QUIET_MS } from '../FoodPicker';

const t = translateIn('profile');

const BACON = { id: 'bacon', name: 'Bacon' };
const TURKEY_BACON = { id: 'turkey-bacon', name: 'Turkey Bacon' };

/** A server whose search finds `foods`, for any term. */
const finding = (foods: Array<{ id: string; name: string }>) =>
  new EdgeServer().answers(SearchCatalogFoodsDocument, {
    searchItemsConnection: { edges: foods.map(node => ({ node })) },
  });

const MILK = { id: 'milk', name: 'Milk' };
const PEANUTS = { id: 'peanuts', name: 'Peanuts' };

/** `server`, listing `foods` as the ones people commonly avoid. */
const suggesting = (
  foods: Array<{ id: string; name: string }>,
  server = new EdgeServer(),
) =>
  server.answers(CommonlyAvoidedFoodsDocument, {
    itemsConnection: { edges: foods.map(node => ({ node })) },
  });

const searches = (server: EdgeServer) =>
  server.requestsFor(SearchCatalogFoodsDocument);

const sheet = (visible: boolean) => (
  <AvoidFoodSheet
    visible={visible}
    onDismiss={jest.fn()}
    avoided={new Map()}
    onPick={jest.fn()}
  />
);

const type = (text: string) => {
  fireEvent.changeText(
    screen.getByTestId(profileTestIDs.foodSearchInput),
    text,
  );
};

/**
 * Steps what a typed term waits on: the field's pause, then the search's 0 ms
 * timer (`debounceMs: 0`).
 */
const typingPaused = async () => {
  await act(() => jest.advanceTimersByTimeAsync(SEARCH_QUIET_MS));
  await act(() => jest.advanceTimersByTimeAsync(0));
};

/** Types a term, steps its pause, and waits for its search to answer. */
const search = async (server: EdgeServer, text: string) => {
  type(text);
  await typingPaused();
  await server.requested(SearchCatalogFoodsDocument);
  await server.answered(SearchCatalogFoodsDocument);
};

const row = (id: string) =>
  screen.queryByTestId(profileTestIDs.foodCandidate(id));

/** The `filters` the document sends `searchItemsConnection`, as plain values. */
const searchFilters = () => {
  let filters: unknown;
  visit(SearchCatalogFoodsDocument, {
    Field(field) {
      if (field.name.value !== 'searchItemsConnection') return;
      const argument = field.arguments?.find(
        arg => arg.name.value === 'filters',
      );
      if (argument?.value.kind === Kind.OBJECT) {
        filters = valueFromASTUntyped(argument.value);
      }
    },
  });
  return filters;
};

beforeEach(() => {
  useStore.setState({ isOnline: true, apiReachable: null });
});

afterEach(() => {
  jest.useRealTimers();
});

describe('AvoidFoodSheet search', () => {
  it('lists nothing and asks nothing for an empty or short term', async () => {
    jest.useFakeTimers();
    const server = finding([BACON]);
    renderOnDevice(sheet(true), { link: server.link });

    expect(row(BACON.id)).toBeNull();

    // Three characters only before the API trims it.
    type('  ba  ');
    await typingPaused();

    expect(searches(server)).toEqual([]);
    expect(row(BACON.id)).toBeNull();
    expect(
      screen.queryByText(t('empty.noResultsFor', { query: 'ba' })),
    ).toBeNull();
  });

  it('searches public foods only, never products, from three characters', async () => {
    jest.useFakeTimers();
    const server = finding([BACON, TURKEY_BACON]);
    renderOnDevice(sheet(true), { link: server.link });

    await search(server, 'bac');

    expect(row(BACON.id)).toBeTruthy();
    expect(screen.getByText('Bacon')).toBeTruthy();
    expect(screen.getByText('Turkey Bacon')).toBeTruthy();
    expect(searches(server)).toEqual([
      expect.objectContaining({ query: 'bac' }),
    ]);
    expect(searchFilters()).toEqual({ level: 'CONCEPT', visibility: 'PUBLIC' });
  });

  it('says when nothing matched', async () => {
    jest.useFakeTimers();
    const server = finding([]);
    renderOnDevice(sheet(true), { link: server.link });

    await search(server, 'zzz');

    expect(
      screen.getByText(t('empty.noResultsFor', { query: 'zzz' })),
    ).toBeTruthy();
  });

  it('lists nothing once the search is cleared', async () => {
    jest.useFakeTimers();
    const server = finding([BACON]);
    renderOnDevice(sheet(true), { link: server.link });

    await search(server, 'bacon');
    expect(row(BACON.id)).toBeTruthy();

    // A cleared term sends nothing: the case steps only the field's pause.
    type('');
    await typingPaused();

    expect(row(BACON.id)).toBeNull();
  });

  it('lists nothing when opened again after a search', async () => {
    jest.useFakeTimers();
    const server = finding([BACON]);
    const { rerender } = renderOnDevice(sheet(true), { link: server.link });

    await search(server, 'bacon');
    expect(row(BACON.id)).toBeTruthy();

    rerender(sheet(false));
    rerender(sheet(true));

    expect(row(BACON.id)).toBeNull();
  });

  it('says the search needs a connection while offline, and asks nothing', async () => {
    jest.useFakeTimers();
    useStore.setState({ isOnline: false, apiReachable: null });
    const server = finding([BACON]);
    renderOnDevice(sheet(true), { link: server.link });

    expect(
      screen.getByText(t('dietaryProfile.foodSearchNeedsConnection')),
    ).toBeTruthy();

    type('bacon');
    await typingPaused();

    expect(searches(server)).toEqual([]);
    expect(row(BACON.id)).toBeNull();
    expect(screen.getByTestId(profileTestIDs.foodSearchInput)).toBeTruthy();
  });

  describe('with nothing typed', () => {
    it('lists the foods people commonly avoid, and a tap picks one', async () => {
      const onPick = jest.fn(() => Promise.resolve(true));
      const server = suggesting([MILK, PEANUTS]);
      renderOnDevice(
        <AvoidFoodSheet
          visible
          onDismiss={jest.fn()}
          avoided={new Map()}
          onPick={onPick}
        />,
        { link: server.link },
      );
      await server.answered(CommonlyAvoidedFoodsDocument);

      expect(
        screen.getByText(t('dietaryProfile.avoidSuggestionsTitle')),
      ).toBeTruthy();
      expect(row(MILK.id)).toBeTruthy();
      expect(row(PEANUTS.id)).toBeTruthy();

      fireEvent.press(screen.getByText('Milk'));
      await act(async () => {
        await onPick.mock.results.at(-1)?.value;
      });

      expect(onPick).toHaveBeenCalledWith(
        expect.objectContaining({ id: MILK.id, name: 'Milk' }),
        RestrictionSeverity.Preference,
      );
    });

    it('leaves out a food already avoided', async () => {
      const server = suggesting([MILK, PEANUTS]);
      renderOnDevice(
        <AvoidFoodSheet
          visible
          onDismiss={jest.fn()}
          avoided={new Map([[MILK.id, RestrictionSeverity.Allergy]])}
          onPick={jest.fn()}
        />,
        { link: server.link },
      );
      await server.answered(CommonlyAvoidedFoodsDocument);

      expect(row(MILK.id)).toBeNull();
      expect(row(PEANUTS.id)).toBeTruthy();
    });

    it('gives way to the results once a search is typed', async () => {
      jest.useFakeTimers();
      const server = suggesting([MILK, PEANUTS], finding([BACON]));
      renderOnDevice(sheet(true), { link: server.link });
      await server.answered(CommonlyAvoidedFoodsDocument);
      expect(row(MILK.id)).toBeTruthy();

      await search(server, 'bac');

      expect(row(MILK.id)).toBeNull();
      expect(
        screen.queryByText(t('dietaryProfile.avoidSuggestionsTitle')),
      ).toBeNull();
      expect(row(BACON.id)).toBeTruthy();
    });

    it('shows no title while the list is empty', async () => {
      const server = suggesting([]);
      renderOnDevice(sheet(true), { link: server.link });
      await server.answered(CommonlyAvoidedFoodsDocument);

      expect(
        screen.queryByText(t('dietaryProfile.avoidSuggestionsTitle')),
      ).toBeNull();
    });

    it('asks for nothing while the sheet is closed or the device is offline', async () => {
      const server = suggesting([MILK]);
      const { rerender } = renderOnDevice(sheet(false), { link: server.link });
      expect(server.requestsFor(CommonlyAvoidedFoodsDocument)).toEqual([]);

      useStore.setState({ isOnline: false, apiReachable: null });
      rerender(sheet(true));

      expect(server.requestsFor(CommonlyAvoidedFoodsDocument)).toEqual([]);
      expect(row(MILK.id)).toBeNull();
      expect(
        screen.getByText(t('dietaryProfile.foodSearchNeedsConnection')),
      ).toBeTruthy();
    });
  });

  it('says searching foods needs an account without one', () => {
    renderOnDevice(sheet(true), { seed: [aDeviceProfile()] });

    expect(
      screen.getByText(t('dietaryProfile.foodSearchNeedsAccount')),
    ).toBeTruthy();
  });

  it('says why a search failed', async () => {
    jest.useFakeTimers();
    const server = new EdgeServer().fails(
      SearchCatalogFoodsDocument,
      aRefusal('OPERATION_RATE_LIMITED'),
    );
    renderOnDevice(sheet(true), { link: server.link });

    await search(server, 'bacon');

    expect(screen.getByText(t('errors.codes.rateLimitExceeded'))).toBeTruthy();
  });
});
