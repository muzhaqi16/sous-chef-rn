import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { drainTimers } from '#/test-utils/drainTimers';
import { t } from '#i18n';
import { useStore } from '#store';
import { alertService } from '#services/alertService';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { SearchBrandsDocument } from '#operations/item/item.generated';
import {
  AddBrandToListDocument,
  DeleteBrandListDocument,
  RemoveBrandFromListDocument,
  UpdateBrandListDocument,
} from '#features/profile/hooks/useBrandLists.generated';
import { BrandListScreen } from '../BrandListScreen';

jest.mock('#hooks/navigation/useAppNavigation');
jest.mock('#components/templates/SubScreen', () => {
  const { View, Pressable, Text } = require('react-native');
  return {
    SubScreen: ({
      children,
      title,
      actions = [],
    }: {
      children?: React.ReactNode;
      title?: string;
      actions?: { accessibilityLabel: string; onPress: () => void }[];
    }) => (
      <View>
        <Text>{title}</Text>
        {actions.map(action => (
          <Pressable
            key={action.accessibilityLabel}
            accessibilityLabel={action.accessibilityLabel}
            onPress={action.onPress}
          >
            <Text>{action.accessibilityLabel}</Text>
          </Pressable>
        ))}
        {children}
      </View>
    ),
  };
});
jest.mock(
  '#components/organisms/TextEditBottomSheet/TextEditBottomSheet',
  () => {
    const { Pressable, Text } = require('react-native');
    return {
      TextEditBottomSheet: ({
        visible,
        onSave,
      }: {
        visible: boolean;
        onSave: (value: string) => void;
      }) =>
        visible ? (
          <Pressable testID="name-sheet" onPress={() => onSave('Never')}>
            <Text>name sheet</Text>
          </Pressable>
        ) : null,
    };
  },
);

jest.mock('#utils/generateEntityId', () => ({
  generateEntityId: jest.fn(() => 'minted-1'),
}));

/**
 * A server that holds every list write unanswered, and whose catalog's brand
 * search finds ChipCo.
 */
const listServer = () =>
  new EdgeServer()
    .holds(RemoveBrandFromListDocument)
    .holds(AddBrandToListDocument)
    .holds(UpdateBrandListDocument)
    .holds(DeleteBrandListDocument)
    .answers(SearchBrandsDocument, {
      brandsConnection: {
        edges: [
          { node: { __typename: 'Brand', id: 'b-chips', name: 'ChipCo' } },
        ],
      },
    });

/** The Boycott list's screen; a list the device never held with `held: false`. */
const openList = ({ held = true } = {}) => {
  const server = listServer();
  renderOnDevice(<BrandListScreen route={route} />, {
    seed: held
      ? [
          anAccount({
            id: 'user-1',
            brandLists: [
              {
                id: 'l-boycott',
                name: 'Boycott',
                brands: [
                  {
                    entryId: 'e-1',
                    brandId: 'b-soda',
                    name: 'SodaCo',
                    reason: 'parent',
                  },
                ],
              },
            ],
          }),
        ]
      : [],
    link: server.link,
  });
  return server;
};

const route = {
  key: 'BrandList',
  name: 'BrandList',
  params: { listId: 'l-boycott' },
} as const;

describe('BrandListScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
    useStore.setState({ isOnline: true, apiReachable: null });
  });

  it('says a list never loaded is not available offline', () => {
    useStore.setState({ isOnline: false, apiReachable: null });
    openList({ held: false });

    expect(screen.getByText('Not available offline')).toBeTruthy();
  });

  it('shows each brand with its note, and removes one', async () => {
    const server = openList();

    expect(screen.getByText('SodaCo')).toBeTruthy();
    expect(screen.getByText('parent')).toBeTruthy();
    fireEvent.press(
      screen.getByLabelText(t('a11y.removeNamed', { name: 'SodaCo' })),
    );
    await server.receives(RemoveBrandFromListDocument);

    expect(server.requestsFor(RemoveBrandFromListDocument)).toEqual([
      { input: { id: 'e-1' } },
    ]);
  });

  it('adds the brand picked in its sheet, with its note', async () => {
    const server = openList();

    fireEvent.press(screen.getByLabelText(t('brandLists.addBrand')));
    fireEvent.changeText(
      screen.getByPlaceholderText(t('brandLists.searchBrands')),
      'chip',
    );
    await drainTimers();
    fireEvent.changeText(
      screen.getByPlaceholderText(t('brandLists.notePlaceholder')),
      'salty',
    );
    fireEvent.press(
      screen.getByLabelText(t('labels.addNamed', { name: 'ChipCo' })),
    );
    await server.receives(AddBrandToListDocument);

    expect(server.requestsFor(AddBrandToListDocument)).toEqual([
      {
        input: {
          id: 'minted-1',
          brandListId: 'l-boycott',
          brandId: 'b-chips',
          reason: 'salty',
        },
      },
    ]);
  });

  it('renames the list', async () => {
    const server = openList();

    fireEvent.press(screen.getByText(t('brandLists.rename')));
    fireEvent.press(screen.getByTestId('name-sheet'));
    await server.receives(UpdateBrandListDocument);

    expect(server.requestsFor(UpdateBrandListDocument)).toMatchObject([
      { input: { id: 'l-boycott', name: 'Never' } },
    ]);
  });

  it('deletes the list only once the user confirms, and leaves its screen', async () => {
    const alert = jest.spyOn(alertService, 'alert').mockImplementation();
    const server = openList();

    fireEvent.press(screen.getByText(t('brandLists.deleteList')));
    await drainTimers();
    expect(server.requestsFor(DeleteBrandListDocument)).toEqual([]);

    const buttons = alert.mock.calls[0]?.[2] ?? [];
    const destroy = buttons.find(button => button.style === 'destructive');
    destroy?.onPress?.();
    await server.receives(DeleteBrandListDocument);

    expect(jest.mocked(useAppNavigation)().goBack).toHaveBeenCalled();
    expect(server.requestsFor(DeleteBrandListDocument)).toEqual([
      { input: { id: 'l-boycott' } },
    ]);
  });
});
