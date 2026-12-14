import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import {
  AddItemToShoppingListDocument,
  GetShoppingListSuggestionsDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { t } from '#i18n';
import { toastService } from '#services/toastService';
import { AddToShoppingListSheet } from '../AddToShoppingListSheet';

jest.mock('#hooks/navigation/useAppNavigation');

const SUGGESTED = ['apples', 'bread', 'cheese'];

/** A server suggesting `popular` for list-1, by item and name alike. */
const suggesting = (popular: readonly string[]) =>
  new EdgeServer().answers(GetShoppingListSuggestionsDocument, {
    shoppingList: {
      id: 'list-1',
      version: 1,
      suggestions: {
        recentlyDeleted: [],
        frequentlyAdded: [],
        popular: popular.map(itemId => ({
          id: `sug-${itemId}`,
          itemId,
          name: itemId,
          category: null,
          imageUrl: null,
          defaultUnitId: null,
        })),
      },
    },
  });

/** Whether an add's variables name `itemId`. */
const names = (itemId: string) => (variables: unknown) =>
  JSON.stringify(variables).includes(`"${itemId}"`);

/** Takes each add, under a line id of the server's. */
const takesAdds = (server: EdgeServer) =>
  server.answers(AddItemToShoppingListDocument, {
    addItemsToShoppingList: {
      __typename: 'AddItemsToShoppingListPayload',
      results: [{ index: 0, didSucceed: true, item: { id: 'srv-line' } }],
    },
  });

/** The sheet open on list-1, once its suggestions have come. */
async function openSheet(server: EdgeServer) {
  renderOnDevice(
    <AddToShoppingListSheet
      visible
      shoppingListId="list-1"
      onClose={jest.fn()}
    />,
    { seed: [aShoppingList({ id: 'list-1', version: 1 })], link: server.link },
  );
  // Outside act: the sheet asks only from the frame after it opens.
  await server.requested(GetShoppingListSuggestionsDocument);
  await server.answered(GetShoppingListSuggestionsDocument);
}

/** The suggestions the sheet shows, in its order. */
const shown = () =>
  screen
    .queryAllByText(new RegExp(`^(${SUGGESTED.join('|')})$`))
    .map(node => String(node.props.children));

/** A suggestion's add control. */
const addOf = (name: string) => {
  const [add] = screen.getAllByLabelText(t('labels.addNamed', { name }));
  if (!add) throw new Error(`no add for ${name}`);
  return add;
};

type Rendered = ReturnType<typeof screen.getByText>;

const isHandler = (value: unknown): value is () => void =>
  typeof value === 'function';

/** The press handler `element` answers to: its own, or the nearest above it. */
const pressOf = (element: Rendered): (() => void) => {
  for (let node: Rendered | null = element; node; node = node.parent) {
    const onPress: unknown = node.props.onPress;
    if (isHandler(onPress)) return onPress;
  }
  throw new Error('nothing above it answers a press');
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('AddToShoppingListSheet quick add under fast taps', () => {
  it('lets a second suggestion go ahead while the first add is in flight', async () => {
    const server = takesAdds(suggesting(SUGGESTED)).holds(
      AddItemToShoppingListDocument,
      { when: names('apples') },
    );
    await openSheet(server);

    fireEvent.press(addOf('apples'));
    fireEvent.press(addOf('bread'));

    expect(shown()).toEqual(['cheese']);
    await server.answered(AddItemToShoppingListDocument);
    expect(
      server.requestsFor(AddItemToShoppingListDocument).map(names('bread')),
    ).toEqual([false, true]);

    await server.release();
  });

  it('sends one add for a double tap', async () => {
    const server = takesAdds(suggesting(['apples', 'bread']));
    await openSheet(server);

    // Two taps in one frame: both run before React renders the tile out,
    // which two separate presses, each rendered, never allow.
    const press = pressOf(addOf('apples'));
    act(() => {
      press();
      press();
    });
    await server.answered(AddItemToShoppingListDocument);

    expect(server.requestsFor(AddItemToShoppingListDocument)).toHaveLength(1);
  });

  it('puts back a refused suggestion at its old place', async () => {
    const server = suggesting(['apples', 'bread']).answers(
      AddItemToShoppingListDocument,
      {
        addItemsToShoppingList: {
          __typename: 'ForbiddenError',
          code: ErrorCode.Forbidden,
        },
      },
    );
    await openSheet(server);

    fireEvent.press(addOf('apples'));

    expect(shown()).toEqual(['bread']);
    await server.answered(AddItemToShoppingListDocument);
    expect(shown()).toEqual(['apples', 'bread']);
    expect(toastService.error).toHaveBeenCalledTimes(1);
  });
});
