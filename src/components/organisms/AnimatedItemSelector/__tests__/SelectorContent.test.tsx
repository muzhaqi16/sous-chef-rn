import React from 'react';
import {
  fireEvent,
  render,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { t } from '#i18n';
import { Text } from '#components/atoms/Text';
import { ActionTrayScrollContext } from '#components/templates/ActionTray/ActionTrayScrollContext';
import { useStore } from '#store';
import { SelectorContent } from '../SelectorContent';
import type { SelectorConfig, SelectorPagination } from '../types';

type Row = { id: string; name: string };

const config = (pagination?: SelectorPagination): SelectorConfig<Row> => ({
  title: 'Pick one',
  data: [
    { id: 'a', name: 'First' },
    { id: 'b', name: 'Second' },
  ],
  onSelect: jest.fn(),
  displayProperty: 'name',
  actions: [],
  pagination,
});

const pagination = (
  overrides: Partial<SelectorPagination> = {},
): SelectorPagination => ({
  hasMore: true,
  loadingMore: false,
  onLoadMore: jest.fn(),
  loadMoreLabel: 'Show more',
  ...overrides,
});

describe('SelectorContent', () => {
  it('lists each row by its display property, the chosen one selected', () => {
    render(<SelectorContent config={{ ...config(), selectedId: 'b' }} />);

    expect(
      screen.getByRole('button', { name: 'First', selected: false }),
    ).toBeOnTheScreen();
    expect(
      screen.getByRole('button', { name: 'Second', selected: true }),
    ).toBeOnTheScreen();
  });
});

describe('SelectorContent with no rows', () => {
  it('says so while its rows load', () => {
    render(
      <SelectorContent config={{ ...config(), data: [], loading: true }} />,
    );

    expect(screen.getByText(t('loading.loading'))).toBeOnTheScreen();
  });

  it('says it holds nothing, in its own words where it has them', () => {
    const { rerender } = render(
      <SelectorContent config={{ ...config(), data: [] }} />,
    );
    expect(screen.getByText(t('empty.noItems'))).toBeOnTheScreen();

    rerender(
      <SelectorContent
        config={{ ...config(), data: [], emptyMessage: 'Nothing here' }}
      />,
    );
    expect(screen.getByText('Nothing here')).toBeOnTheScreen();
  });

  it('shows what stands in for the empty state, which says nothing', () => {
    render(
      <SelectorContent
        config={{
          ...config(),
          data: [],
          emptyMessage: 'No rows',
          emptyContent: <Text>Could not read them</Text>,
        }}
      />,
    );
    expect(screen.getByText('Could not read them')).toBeTruthy();
    expect(screen.queryByText('No rows')).toBeNull();
  });

  it('leaves rows it holds in place', () => {
    render(
      <SelectorContent
        config={{
          ...config(),
          emptyContent: <Text>Could not read them</Text>,
        }}
      />,
    );
    expect(screen.getByText('First')).toBeTruthy();
    expect(screen.queryByText('Could not read them')).toBeNull();
  });
});

describe('SelectorContent pagination', () => {
  afterEach(() => {
    useStore.setState({ isOnline: true, apiReachable: null });
  });

  it('says why offline, in place of a button that could only wait', () => {
    useStore.setState({ isOnline: false, apiReachable: null });

    render(<SelectorContent config={config(pagination())} />);

    expect(screen.queryByText('Show more')).toBeNull();
    expect(screen.getByText(t('errors.offlineNoMorePages'))).toBeTruthy();
  });

  it('offers no load-more row without a next page', () => {
    render(<SelectorContent config={config(pagination({ hasMore: false }))} />);
    expect(screen.getByText('Second')).toBeTruthy();
    expect(screen.queryByText('Show more')).toBeNull();
  });

  it('fetches the next page from the trailing row', async () => {
    const user = userEvent.setup();
    const onLoadMore = jest.fn();
    render(<SelectorContent config={config(pagination({ onLoadMore }))} />);

    await user.press(screen.getByText('Show more'));
    expect(onLoadMore).toHaveBeenCalledTimes(1);
  });

  it('replaces the row with a spinner while a page is in flight', () => {
    render(
      <SelectorContent config={config(pagination({ loadingMore: true }))} />,
    );
    expect(screen.queryByText('Show more')).toBeNull();
  });

  it('keeps the row under an empty page, since a later page may match', () => {
    render(
      <SelectorContent
        config={{ ...config(pagination()), data: [], emptyMessage: 'None' }}
      />,
    );
    expect(screen.getByText('None')).toBeTruthy();
    expect(screen.getByText('Show more')).toBeTruthy();
  });
});

describe('SelectorContent on open', () => {
  const scrollToContentOffset = jest.fn();

  beforeEach(() => scrollToContentOffset.mockClear());

  /** In a settled tray 300 tall, with the second row selected. */
  const renderOpen = (overrides: Partial<SelectorConfig<Row>> = {}) =>
    render(
      <ActionTrayScrollContext.Provider
        value={{ scrollToContentOffset, viewportHeight: 300, isReady: true }}
      >
        <SelectorContent
          config={{ ...config(), selectedId: 'b', ...overrides }}
        />
      </ActionTrayScrollContext.Provider>,
    );

  const layout = (text: string, y: number, height: number) =>
    fireEvent(screen.getByText(text), 'layout', {
      nativeEvent: { layout: { x: 0, y, width: 300, height } },
    });

  it('centres the selected row', () => {
    renderOpen();
    layout('Second', 600, 50);

    expect(scrollToContentOffset).toHaveBeenCalledWith(475, true);
  });

  it('shows a leading header instead, though it arrives after the centring', () => {
    renderOpen({ listHeader: <Text>Invites</Text>, listHeaderLeads: true });
    layout('Second', 600, 50);
    layout('Invites', 0, 80);

    expect(scrollToContentOffset).toHaveBeenLastCalledWith(0, true);
  });

  it('centres past a header that leads nothing', () => {
    renderOpen({ listHeader: <Text>Filters</Text> });
    layout('Second', 600, 50);

    expect(scrollToContentOffset).toHaveBeenCalledWith(475, true);
  });
});
