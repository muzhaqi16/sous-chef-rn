import React from 'react';
import { screen } from '@testing-library/react-native';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { translateIn } from '#i18n';
import { useStore } from '#store';
import type { ItemSuggestion } from '#domain/items/itemSuggestion';
import { ItemSuggestionsList } from '../ItemSuggestionsList';

const t = translateIn('catalog');

const found = (id: string, name: string): ItemSuggestion => ({
  id,
  name,
  imageUrl: null,
  defaultUnit: null,
  brands: [],
  category: null,
});

const renderList = (searchQuery: string, suggestions: ItemSuggestion[]) =>
  renderOnDevice(
    <ItemSuggestionsList
      searchQuery={searchQuery}
      suggestions={suggestions}
      testIDPrefix="test"
      onAddManually={jest.fn()}
      onSelectSuggestion={jest.fn()}
    />,
  );

describe('ItemSuggestionsList with results', () => {
  it('offers adding the typed name as written before any result', () => {
    renderList('Peppers', [
      found('bell', 'Bell Peppers'),
      found('banana', 'Banana Peppers'),
    ]);

    const [first, second, third] = screen.getAllByText(/Peppers/);
    expect(first).toHaveTextContent(
      t('addItemSheet.addManuallyWithTerm', { term: 'Peppers' }),
    );
    expect(second).toHaveTextContent('Bell Peppers');
    expect(third).toHaveTextContent('Banana Peppers');
  });
});

describe('ItemSuggestionsList with no match', () => {
  afterEach(() => {
    useStore.setState({ isOnline: true, apiReachable: null });
  });

  it('says there are no matches online', () => {
    renderList('kale', []);

    expect(
      screen.getByText(
        t('addItemSheet.noMatchesAddManually', { term: 'kale' }),
      ),
    ).toBeTruthy();
    expect(
      screen.queryByText(t('empty.noHeldMatchFor', { query: 'kale' })),
    ).toBeNull();
  });

  it('says a wider search needs a connection offline, and still offers adding it', () => {
    useStore.setState({ isOnline: false, apiReachable: null });
    renderList('kale', []);

    expect(
      screen.getByText(t('empty.noHeldMatchFor', { query: 'kale' })),
    ).toBeTruthy();
    expect(
      screen.getByText(t('empty.widerSearchNeedsConnection')),
    ).toBeTruthy();
    expect(
      screen.getByText(t('addItemSheet.addManuallyWithTerm', { term: 'kale' })),
    ).toBeTruthy();
    expect(
      screen.queryByText(
        t('addItemSheet.noMatchesAddManually', { term: 'kale' }),
      ),
    ).toBeNull();
  });
});
