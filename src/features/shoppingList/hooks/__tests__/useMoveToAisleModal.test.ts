import { act } from '@testing-library/react-native';
import type { Aisle } from '#entities/shoppingList/domain/aisle';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import {
  aListLine,
  aShoppingList,
  type ShoppingListLineSeed,
} from '#/test-utils/builders/shoppingList';
import { UpdateShoppingListItemDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { useMoveToAisleModal } from '../useMoveToAisleModal';

/** Milk in its item's aisle, as the server holds the line at version 4. */
const milk = (line: Omit<ShoppingListLineSeed, 'id'> = {}) =>
  aShoppingList({
    id: 'list-1',
    lines: [
      aListLine({ id: 'line-1', itemAisle: 'OTHER', version: 4, ...line }),
    ],
  });

const queuing = () =>
  new EdgeServer().answers(UpdateShoppingListItemDocument, {
    updateShoppingListItem: null,
  });

/** The aisle picker, opened on the line. */
function openPicker(server = queuing(), seed = milk()) {
  const { result } = renderHookOnDevice(() => useMoveToAisleModal(), {
    seed: [seed],
    link: server.link,
  });
  act(() => {
    result.current.openForItem('line-1');
  });
  const moveTo = (aisle: Aisle | null) =>
    act(() => result.current.moveTo(aisle));
  /** The aisle the picker opens on again, as the line stands now. */
  const reopened = () => {
    act(() => {
      result.current.openForItem('line-1');
    });
    return result.current.line;
  };
  return { picker: result, moveTo, reopened };
}

const sent = (server: EdgeServer) =>
  server.requestsFor(UpdateShoppingListItemDocument);

describe('the aisle picker', () => {
  it('opens on the aisle a line is in', () => {
    const { picker } = openPicker();

    expect(picker.current.visible).toBe(true);
    expect(picker.current.line).toEqual({ department: 'OTHER', moved: false });
  });

  // Queued offline, the line must stay in its new aisle through a restart.
  it('moves the line at once, sending its own aisle at the version held', async () => {
    const server = queuing();
    const { picker, moveTo, reopened } = openPicker(server);

    await moveTo('FROZEN');

    expect(picker.current.visible).toBe(false);
    expect(reopened()).toEqual({ department: 'FROZEN', moved: true });
    expect(sent(server)).toEqual([
      {
        input: {
          idempotencyKey: expect.any(String),
          id: 'line-1',
          version: 4,
          storePrefs: { storeDepartmentOverride: 'FROZEN' },
        },
      },
    ]);
  });

  it("puts a moved line back under its item's aisle", async () => {
    const server = queuing();
    const { picker, moveTo, reopened } = openPicker(
      server,
      milk({ movedTo: 'FROZEN', itemAisle: 'DAIRY_EGGS' }),
    );
    expect(picker.current.line).toEqual({ department: 'FROZEN', moved: true });

    await moveTo(null);

    expect(reopened()).toEqual({ department: 'DAIRY_EGGS', moved: false });
    expect(sent(server)).toEqual([
      {
        input: {
          idempotencyKey: expect.any(String),
          id: 'line-1',
          version: 4,
          storePrefs: { storeDepartmentOverride: null },
        },
      },
    ]);
  });

  it('returns the line to its aisle when the server refuses the move', async () => {
    const { moveTo, reopened } = openPicker(
      new EdgeServer().answers(UpdateShoppingListItemDocument, {
        updateShoppingListItem: { __typename: 'ValidationError' },
      }),
    );

    await moveTo('FROZEN');

    expect(reopened()).toEqual({ department: 'OTHER', moved: false });
  });
});
