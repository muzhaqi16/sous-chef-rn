import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Category, CategoryKind } from '#domain/category';
import { theReference } from '#/test-utils/builders/reference';
import type { Seed } from '#/test-utils/builders/seed';
import { useStore } from '#store';
import { AutocompleteCategoriesDocument } from '#operations/item/item.generated';
import { CategoryAutocompleteField } from '../CategoryAutocompleteField';

const DAIRY = {
  id: 'c1',
  name: 'Dairy',
  type: 'GENERAL',
  icon: null,
} satisfies Category;
const DAIRY_FREE = {
  id: 'c2',
  name: 'Dairy-free',
  type: 'DIETARY',
  icon: null,
} satisfies Category;
const PRODUCE = {
  id: 'c3',
  name: 'Produce',
  type: 'GENERAL',
  icon: null,
} satisfies Category;

const FIELD = 'category-field';

/** The API: the category search finds `found`, whatever was typed. */
const api = (found: readonly Category[]) =>
  new EdgeServer().answersFrom(AutocompleteCategoriesDocument, () => ({
    autocompleteCategories: {
      totalCount: found.length,
      suggestions: [...found],
    },
  }));

function renderField(
  server: EdgeServer,
  categoryType?: CategoryKind,
  seed: Seed[] = [],
) {
  const onChangeText = jest.fn();
  const onCategorySelected = jest.fn();
  renderOnDevice(
    <CategoryAutocompleteField
      variant="inline"
      value=""
      onChangeText={onChangeText}
      onCategorySelected={onCategorySelected}
      categoryType={categoryType}
      testID={FIELD}
    />,
    { link: server.link, seed },
  );
  return { onChangeText, onCategorySelected };
}

afterEach(() => {
  useStore.setState({ isOnline: true, apiReachable: null });
});

describe('CategoryAutocompleteField', () => {
  it.each([
    ['the general categories by default', undefined, 'GENERAL'],
    ['its own kind', 'CUISINE', 'CUISINE'],
  ] as const)(
    'searches %s, and picks what the server finds',
    async (_kind, categoryType, type) => {
      const server = api([DAIRY]);
      const { onChangeText, onCategorySelected } = renderField(
        server,
        categoryType,
      );

      fireEvent.changeText(screen.getByTestId(FIELD), 'da');
      await server.requested(AutocompleteCategoriesDocument);
      await server.answered(AutocompleteCategoriesDocument);
      fireEvent.press(screen.getByText('Dairy'));

      expect(server.requestsFor(AutocompleteCategoriesDocument)).toEqual([
        { input: { query: 'da', limit: 5, type } },
      ]);
      expect(onChangeText).toHaveBeenLastCalledWith('Dairy');
      expect(onCategorySelected).toHaveBeenLastCalledWith('c1');
    },
  );

  it.each([
    ['no connection', false, null],
    ['the API down on working Wi-Fi', true, false],
  ] as const)(
    'with %s, offers the held categories of its kind and sends nothing',
    (_cause, isOnline, apiReachable) => {
      useStore.setState({ isOnline, apiReachable });
      const server = api([]);
      renderField(server, undefined, [
        theReference({ categories: [DAIRY, DAIRY_FREE, PRODUCE] }),
      ]);

      fireEvent.changeText(screen.getByTestId(FIELD), 'dair');

      expect(screen.getByText('Dairy')).toBeTruthy();
      expect(screen.queryByText('Dairy-free')).toBeNull();
      expect(screen.queryByText('Produce')).toBeNull();
      expect(server.requestsFor(AutocompleteCategoriesDocument)).toEqual([]);
    },
  );
});
