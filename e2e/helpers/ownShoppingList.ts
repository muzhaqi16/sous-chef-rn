import { generateEntityId } from '../../src/utils/generateEntityId';
import type {
  CreateShoppingListInput,
  DeleteShoppingListInput,
} from '../../src/graphql/generated/schemaTypes';
import { asTestUser, payloadOf } from './api';

/** A list for one spec, so none of its taps lands on a line of the account's. */
export async function createOwnShoppingList(name: string): Promise<string> {
  const id = generateEntityId();
  const { createShoppingList } = await asTestUser<{
    createShoppingList: { __typename: string };
  }>(
    'mutation ($input: CreateShoppingListInput!) { createShoppingList(input: $input) { __typename ... on Error { code message } } }',
    { input: { id, name } satisfies CreateShoppingListInput },
  );
  payloadOf(createShoppingList, 'CreateShoppingListPayload');
  return id;
}

/** Deletes the list, and with it every line a case left. */
export async function deleteOwnShoppingList(id: string): Promise<void> {
  const { deleteShoppingList } = await asTestUser<{
    deleteShoppingList: { __typename: string };
  }>(
    'mutation ($input: DeleteShoppingListInput!) { deleteShoppingList(input: $input) { __typename ... on Error { code message } } }',
    { input: { id } satisfies DeleteShoppingListInput },
  );
  payloadOf(deleteShoppingList, 'DeleteShoppingListPayload');
}
