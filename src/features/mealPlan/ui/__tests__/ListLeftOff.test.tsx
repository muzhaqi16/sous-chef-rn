import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import type { LeftOffFood } from '#features/mealPlan/domain/deriveShoppingListFromMealPlan';
import { updateMadeList } from '#features/mealPlan/store/madeLists';
import { AddItemToShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { AddedContext } from '#graphql/generated/schemaTypes';
import { translateIn } from '#i18n';
import { toastService } from '#services/toastService';
import { ListLeftOff } from '../ListLeftOff';

const t = translateIn('mealPlan');

const leftOff = (name: string): LeftOffFood => ({
  name,
  itemId: `item-${name}`,
  held: { counted: [], about: null, uncounted: [] },
  needed: [],
  source: {
    mealPlanId: 'plan-1',
    mealPlanItemId: 'meal-1',
    recipeId: 'recipe-1',
    recipeIngredientId: `line-${name}`,
  },
});

/** The list a plan made, still to buy pasta, with rice and milk left off it. */
async function openLeftOff(server: EdgeServer, addDisabledReason?: string) {
  await act(() =>
    updateMadeList('list-1', () => ({
      lineIds: ['pasta'],
      atHome: [leftOff('Rice'), leftOff('Milk')],
      toCheck: [],
      pantryId: 'pantry-1',
      inDoubt: [],
      isCheckOffered: false,
      isPartlyChecked: false,
    })),
  );
  renderOnDevice(
    <ListLeftOff
      listId="list-1"
      toBuyIds={['pasta']}
      addDisabledReason={addDisabledReason}
    />,
    {
      seed: [
        aShoppingList({
          id: 'list-1',
          lines: [{ id: 'pasta', name: 'Pasta' }],
        }),
      ],
      link: server.link,
    },
  );
  fireEvent.press(
    screen.getByText(t('generateShoppingList.atHomeCount', { count: 2 })),
  );
}

const addOf = (name: string) =>
  screen.queryByLabelText(t('labels.addNamed', { name }), { exact: false });

describe('ListLeftOff', () => {
  it('puts a food left off on the list, for the meal that needs it', async () => {
    const server = new EdgeServer().answers(AddItemToShoppingListDocument, {
      addItemsToShoppingList: {
        __typename: 'AddItemsToShoppingListPayload',
        results: [{ index: 0, didSucceed: true, failure: null }],
      },
    });
    await openLeftOff(server);

    fireEvent.press(addOf('Rice')!);
    await server.answered(AddItemToShoppingListDocument);

    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([
      {
        input: {
          shoppingListId: 'list-1',
          items: [
            expect.objectContaining({
              item: { itemId: 'item-Rice' },
              recipeContext: {
                addedContext: AddedContext.FromMealPlan,
                ...leftOff('Rice').source,
              },
            }),
          ],
        },
      },
    ]);
    expect(toastService.success).toHaveBeenCalledWith(
      t('generateShoppingList.leftOffAdded', { name: 'Rice' }),
    );
    expect(addOf('Rice')).toBeNull();
    expect(addOf('Milk')).toBeOnTheScreen();
  });

  it('leaves it off again, and says so, when the list refuses it', async () => {
    const server = new EdgeServer().answers(AddItemToShoppingListDocument, {
      addItemsToShoppingList: {
        __typename: 'ForbiddenError',
        code: 'FORBIDDEN',
        message: 'Not yours',
      },
    });
    await openLeftOff(server);

    fireEvent.press(addOf('Rice')!);
    await server.answered(AddItemToShoppingListDocument);

    expect(toastService.error).toHaveBeenCalled();
    expect(addOf('Rice')).toBeOnTheScreen();
  });

  it('adds nothing for a person who may not add to the list, and says why', async () => {
    const server = new EdgeServer();
    await openLeftOff(server, 'You can only view this list');

    fireEvent.press(addOf('Rice')!);

    expect(toastService.info).toHaveBeenCalledWith(
      'You can only view this list',
    );
    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([]);
    expect(addOf('Rice')).toBeOnTheScreen();
  });
});
