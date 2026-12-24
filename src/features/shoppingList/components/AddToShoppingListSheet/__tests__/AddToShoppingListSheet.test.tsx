import React from 'react';
import {
  act,
  fireEvent,
  screen,
  userEvent,
} from '@testing-library/react-native';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import {
  AddItemToShoppingListDocument,
  GetShoppingListSuggestionsDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import { catalogTestIDs } from '#features/catalog/testIDs';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { AddToShoppingListSheet } from '../AddToShoppingListSheet';

const t = translateIn('shoppingList');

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

/** Takes an add of `itemId` as the server does: a line of list-1 holding it. */
const takesAddOf = (server: EdgeServer, itemId: string) =>
  server.answers(AddItemToShoppingListDocument, {
    addItemsToShoppingList: {
      __typename: 'AddItemsToShoppingListPayload',
      results: [
        {
          index: 0,
          didSucceed: true,
          item: {
            id: 'srv-line',
            shoppingList: { id: 'list-1' },
            item: { id: itemId },
          },
        },
      ],
    },
  });

const onClose = jest.fn();

/** The sheet over list-1, open or closed. */
const sheet = (visible: boolean) => (
  <AddToShoppingListSheet
    visible={visible}
    shoppingListId="list-1"
    onClose={onClose}
  />
);

/** The sheet open on list-1, once its suggestions have come. */
async function openSheet(server: EdgeServer) {
  const view = renderOnDevice(sheet(true), {
    seed: [aShoppingList({ id: 'list-1', version: 1 })],
    link: server.link,
  });
  // Outside act: the sheet asks only from the frame after it opens.
  await server.requested(GetShoppingListSuggestionsDocument);
  await server.answered(GetShoppingListSuggestionsDocument);
  return view;
}

/** Closes the sheet and opens it again. */
const reopen = (view: Awaited<ReturnType<typeof openSheet>>) => {
  view.rerender(sheet(false));
  view.rerender(sheet(true));
};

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

/** Presses `label` on the alert last raised, as the person answers it. */
const answerAlert = (label: string) => {
  const [, , buttons] = jest.mocked(alertService.alert).mock.calls.at(-1) ?? [];
  const pressed = buttons?.find(button => button.text === label);
  if (!pressed) throw new Error(`no ${label} on the last alert`);
  act(() => pressed.onPress?.());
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

describe('AddToShoppingListSheet close', () => {
  it('closes from its bar, adding nothing', async () => {
    const server = suggesting(SUGGESTED);
    await openSheet(server);

    fireEvent.press(screen.getByRole('button', { name: t('labels.close') }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([]);
  });
});

describe('AddToShoppingListSheet details form', () => {
  it('closes the sheet when it opened there', () => {
    renderOnDevice(
      <AddToShoppingListSheet
        visible
        shoppingListId="list-1"
        onClose={onClose}
        startStep="details"
      />,
      { seed: [aShoppingList({ id: 'list-1' })] },
    );

    fireEvent.press(screen.getByRole('button', { name: t('labels.close') }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('goes back from a changed form to the search, once it is let go', async () => {
    const server = suggesting(SUGGESTED);
    await openSheet(server);
    fireEvent.changeText(
      screen.getByTestId(
        catalogTestIDs.addItemSheetSearchInput(
          shoppingListTestIDs.addSheetPrefix,
        ),
      ),
      'Oat',
    );

    fireEvent.press(
      screen.getByTestId(
        catalogTestIDs.addManuallyButton(shoppingListTestIDs.addSheetPrefix),
      ),
    );
    const name = () =>
      screen.getByTestId(shoppingListTestIDs.addSheetNameInput);
    await userEvent.setup().type(name(), ' milk');

    fireEvent.press(screen.getByRole('button', { name: t('labels.goBack') }));
    answerAlert(t('labels.cancel'));
    expect(name()).toHaveDisplayValue('Oat milk');

    fireEvent.press(screen.getByRole('button', { name: t('labels.goBack') }));
    answerAlert(t('labels.discard'));
    expect(
      screen.getByTestId(
        catalogTestIDs.addItemSheetSearchInput(
          shoppingListTestIDs.addSheetPrefix,
        ),
      ),
    ).toHaveDisplayValue('Oat');
    expect(onClose).not.toHaveBeenCalled();
    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([]);
  });
});

describe('AddToShoppingListSheet suggestions', () => {
  it('suggests nothing the list holds, from the tap through every later opening', async () => {
    const server = takesAddOf(suggesting(SUGGESTED), 'apples').holds(
      AddItemToShoppingListDocument,
    );
    const view = await openSheet(server);

    fireEvent.press(addOf('apples'));
    expect(shown()).toEqual(['bread', 'cheese']);

    reopen(view);
    await server.requested(GetShoppingListSuggestionsDocument, 2);
    expect(shown()).toEqual(['bread', 'cheese']);

    await server.release();
    await server.answered(AddItemToShoppingListDocument);
    reopen(view);
    await server.requested(GetShoppingListSuggestionsDocument, 3);
    expect(shown()).toEqual(['bread', 'cheese']);
    await server.answered(GetShoppingListSuggestionsDocument, 3);
    expect(shown()).toEqual(['bread', 'cheese']);
  });
});
