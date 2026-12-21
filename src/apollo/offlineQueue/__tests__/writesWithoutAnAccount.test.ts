import { ApolloLink, type ApolloClient } from '@apollo/client';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { deviceClient, relaunch } from '#/test-utils/builders/deviceClient';
import { pendingWritesOf } from '#apollo/pendingWrites/pendingWrites';
import { sendLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import {
  createShoppingListWrite,
  updateShoppingListWrite,
} from '#features/shoppingList/offline/localWrites';
import {
  newLines,
  newListWrite,
} from '#features/shoppingList/offline/newLines';
import { heldReplica, heldReplicaWrites } from '#replica/heldReplica';
import { queueStore } from '../queueStore';

/** Past what the queue holds (`MAX_QUEUE_SIZE`). */
const CHANGES = 600;

const requests: string[] = [];
const server = {
  link: new ApolloLink(({ operationName }) => {
    requests.push(operationName ?? 'unnamed');
    throw new Error(`${operationName} was sent with no account`);
  }),
};

const newList = (id: string, name: string) =>
  newListWrite({ name }, id, { id: 'device-1', email: null }, newLines([], id));

const makeList = (client: ApolloClient, id: string, name: string) => {
  const { variables, inputs } = newList(id, name);
  return sendLocalWrite(
    client.cache,
    createShoppingListWrite,
    variables,
    write =>
      client.mutate({ mutation: createShoppingListWrite.document, ...write }),
    { fallback: 'not made' },
    inputs,
  );
};

const rename = (client: ApolloClient, id: string, name: string) =>
  sendLocalWrite(
    client.cache,
    updateShoppingListWrite,
    { input: { id, name, version: 1 } },
    write =>
      client.mutate({ mutation: updateShoppingListWrite.document, ...write }),
    { fallback: 'not renamed' },
    { entity: { __typename: 'ShoppingList', id }, fields: { name } },
  );

const listNames = () =>
  heldReplica()!
    .read('SELECT id, name FROM shopping_list ORDER BY id')
    .map(({ name }) => name);

const waiting = () => ({
  queued: queueStore.getQueuedWriteIds().size,
  pending: heldReplicaWrites()!.pending().length,
  copies: heldReplica()!.read('SELECT id FROM row_shadow').length,
});

const NOTHING_WAITS = { queued: 0, pending: 0, copies: 0 };

beforeEach(() => {
  requests.length = 0;
});

it('keeps every change on the phone, however many, with none waiting', async () => {
  const client = deviceClient({ seed: [aDeviceProfile()], server });
  const ids = Array.from(
    { length: CHANGES },
    (_, index) => `list-${String(index).padStart(3, '0')}`,
  );

  for (const id of ids) {
    expect((await makeList(client, id, id)).status).not.toBe('failed');
  }
  expect(waiting()).toEqual(NOTHING_WAITS);

  await relaunch();

  expect(listNames()).toEqual(ids);
  expect(waiting()).toEqual(NOTHING_WAITS);
  expect(requests).toEqual([]);
});

it('ends on the last of several changes made at once to one row', async () => {
  const client = deviceClient({ seed: [aDeviceProfile()], server });

  await Promise.all([
    makeList(client, 'list-1', 'Groceries'),
    rename(client, 'list-1', 'Weekend'),
    rename(client, 'list-1', 'Party'),
  ]);

  expect(listNames()).toEqual(['Party']);
  expect(waiting()).toEqual(NOTHING_WAITS);
});

it('keeps a change the phone showed when the app was killed before it settled', async () => {
  const client = deviceClient({ seed: [aDeviceProfile()], server });
  const { variables, inputs } = newList('list-1', 'Groceries');
  pendingWritesOf(client.cache).begin(
    createShoppingListWrite.document,
    variables,
    inputs,
  );
  expect(waiting()).toMatchObject({ pending: 1, copies: 1 });

  // A kill runs nothing, so the rows and the copy under them are what it left.
  jest.spyOn(heldReplicaWrites()!, 'clear').mockImplementation(() => {});
  await relaunch();

  expect(listNames()).toEqual(['Groceries']);
  expect(waiting()).toEqual(NOTHING_WAITS);
});
