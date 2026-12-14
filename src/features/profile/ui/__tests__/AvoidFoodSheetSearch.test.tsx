'use no memo';

import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import { Kind, valueFromASTUntyped, visit } from 'graphql';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { drainTimers } from '#/test-utils/drainTimers';
import { t } from '#i18n';
import { useStore } from '#store';
import { profileTestIDs } from '#features/profile/testIDs';
import {
  CommonlyAvoidedFoodsDocument,
  SearchAvoidableFoodsDocument,
} from '#features/profile/ui/useAvoidFoodSearch.generated';
import { RestrictionSeverity } from '#graphql/generated/schemaTypes';
import { AvoidFoodSheet } from '../AvoidFoodSheet';

jest.mock('#components/atoms/Icon', () => ({
  Icon: () => null,
}));

const BACON = { id: 'bacon', name: 'Bacon' };
const TURKEY_BACON = { id: 'turkey-bacon', name: 'Turkey Bacon' };

/** A server whose search finds `foods`, for any term. */
const finding = (foods: Array<{ id: string; name: string }>) =>
  new EdgeServer().answers(SearchAvoidableFoodsDocument, {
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
  server.requestsFor(SearchAvoidableFoodsDocument);

const sheet = (visible: boolean) => (
  <AvoidFoodSheet visible={visible} onDismiss={jest.fn()} onPick={jest.fn()} />
);

const type = (text: string) => {
  fireEvent.changeText(
    screen.getByTestId(profileTestIDs.avoidSearchInput),
    text,
  );
};
const row = (id: string) =>
  screen.queryByTestId(profileTestIDs.avoidCandidate(id));

/** The `filters` the document sends `searchItemsConnection`, as plain values. */
const searchFilters = () => {
  let filters: unknown;
  visit(SearchAvoidableFoodsDocument, {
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

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('AvoidFoodSheet search', () => {
  it('lists nothing and asks nothing for an empty or short term', async () => {
    const server = finding([BACON]);
    renderOnDevice(sheet(true), { link: server.link });

    expect(row(BACON.id)).toBeNull();

    // Three characters only before the API trims it.
    type('  ba  ');
    await drainTimers();

    expect(searches(server)).toEqual([]);
    expect(row(BACON.id)).toBeNull();
    expect(
      screen.queryByText(t('empty.noResultsFor', { query: 'ba' })),
    ).toBeNull();
  });

  it('searches public foods only, never products, from three characters', async () => {
    const server = finding([BACON, TURKEY_BACON]);
    renderOnDevice(sheet(true), { link: server.link });

    type('bac');
    await drainTimers();

    expect(row(BACON.id)).toBeTruthy();
    expect(screen.getByText('Bacon')).toBeTruthy();
    expect(screen.getByText('Turkey Bacon')).toBeTruthy();
    expect(searches(server)).toEqual([
      expect.objectContaining({ query: 'bac' }),
    ]);
    expect(searchFilters()).toEqual({ level: 'CONCEPT', visibility: 'PUBLIC' });
  });

  it('says when nothing matched', async () => {
    renderOnDevice(sheet(true), { link: finding([]).link });

    type('zzz');
    await drainTimers();

    expect(
      screen.getByText(t('empty.noResultsFor', { query: 'zzz' })),
    ).toBeTruthy();
  });

  it('lists nothing once the search is cleared', async () => {
    renderOnDevice(sheet(true), { link: finding([BACON]).link });

    type('bacon');
    await drainTimers();
    expect(row(BACON.id)).toBeTruthy();

    type('');
    await drainTimers();

    expect(row(BACON.id)).toBeNull();
  });

  it('lists nothing when opened again after a search', async () => {
    const { rerender } = renderOnDevice(sheet(true), {
      link: finding([BACON]).link,
    });

    type('bacon');
    await drainTimers();
    expect(row(BACON.id)).toBeTruthy();

    rerender(sheet(false));
    rerender(sheet(true));

    expect(row(BACON.id)).toBeNull();
  });

  it('says the search needs a connection while offline, and asks nothing', async () => {
    useStore.setState({ isOnline: false, apiReachable: null });
    const server = finding([BACON]);
    renderOnDevice(sheet(true), { link: server.link });

    expect(
      screen.getByText(t('dietaryProfile.avoidSearchNeedsConnection')),
    ).toBeTruthy();

    type('bacon');
    await drainTimers();

    expect(searches(server)).toEqual([]);
    expect(row(BACON.id)).toBeNull();
    expect(screen.getByTestId(profileTestIDs.avoidSearchInput)).toBeTruthy();
  });

  describe('with nothing typed', () => {
    it('lists the foods people commonly avoid, and a tap picks one', async () => {
      const onPick = jest.fn(() => Promise.resolve(true));
      renderOnDevice(
        <AvoidFoodSheet visible onDismiss={jest.fn()} onPick={onPick} />,
        { link: suggesting([MILK, PEANUTS]).link },
      );
      await drainTimers();

      expect(
        screen.getByText(t('dietaryProfile.avoidSuggestionsTitle')),
      ).toBeTruthy();
      expect(row(MILK.id)).toBeTruthy();
      expect(row(PEANUTS.id)).toBeTruthy();

      fireEvent.press(screen.getByText('Milk'));
      await drainTimers();

      expect(onPick).toHaveBeenCalledWith(
        expect.objectContaining({ id: MILK.id, name: 'Milk' }),
        RestrictionSeverity.Preference,
      );
    });

    it('leaves out a food already avoided', async () => {
      renderOnDevice(
        <AvoidFoodSheet
          visible
          onDismiss={jest.fn()}
          avoided={new Set([MILK.id])}
          onPick={jest.fn()}
        />,
        { link: suggesting([MILK, PEANUTS]).link },
      );
      await drainTimers();

      expect(row(MILK.id)).toBeNull();
      expect(row(PEANUTS.id)).toBeTruthy();
    });

    it('gives way to the results once a search is typed', async () => {
      renderOnDevice(sheet(true), {
        link: suggesting([MILK, PEANUTS], finding([BACON])).link,
      });
      await drainTimers();
      expect(row(MILK.id)).toBeTruthy();

      type('bac');
      await drainTimers();

      expect(row(MILK.id)).toBeNull();
      expect(
        screen.queryByText(t('dietaryProfile.avoidSuggestionsTitle')),
      ).toBeNull();
      expect(row(BACON.id)).toBeTruthy();
    });

    it('shows no title while the list is empty', async () => {
      renderOnDevice(sheet(true), { link: suggesting([]).link });
      await drainTimers();

      expect(
        screen.queryByText(t('dietaryProfile.avoidSuggestionsTitle')),
      ).toBeNull();
    });

    it('asks for nothing while the sheet is closed or the device is offline', async () => {
      const server = suggesting([MILK]);
      const { rerender } = renderOnDevice(sheet(false), { link: server.link });
      await drainTimers();
      expect(server.requestsFor(CommonlyAvoidedFoodsDocument)).toEqual([]);

      useStore.setState({ isOnline: false, apiReachable: null });
      rerender(sheet(true));
      await drainTimers();

      expect(server.requestsFor(CommonlyAvoidedFoodsDocument)).toEqual([]);
      expect(row(MILK.id)).toBeNull();
      expect(
        screen.getByText(t('dietaryProfile.avoidSearchNeedsConnection')),
      ).toBeTruthy();
    });
  });

  it('says why a search failed', async () => {
    renderOnDevice(sheet(true), {
      link: new EdgeServer().fails(SearchAvoidableFoodsDocument, {
        message: 'Too many requests',
        extensions: { code: 'OPERATION_RATE_LIMITED' },
      }).link,
    });

    type('bacon');
    await drainTimers();

    expect(screen.getByText(t('errors.codes.rateLimitExceeded'))).toBeTruthy();
  });
});
