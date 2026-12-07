/**
 * The app's own client over an `EdgeServer`, in node with every React Native
 * package unloadable: a read goes through the app's links to the server, a
 * subscription over the server's socket, and once its test has ended nothing
 * it started is left running.
 */
import { RecipeMissingIngredientsDocument } from '#features/recipes/hooks/useRecipeMissingIngredients.generated';
import { useStore } from '#store';
import { deviceClient } from '#/test-utils/builders/deviceClient';
import { EdgeServer } from '#/test-utils/builders/edgeServer';
import { listensForPokes, subscribeToPokes } from '#/test-utils/builders/feed';

const countByType = (resources: string[]) =>
  resources.reduce<Record<string, number>>((counts, type) => {
    counts[type] = (counts[type] ?? 0) + 1;
    return counts;
  }, {});

let before: Record<string, number> = {};

it("reads through the app's links from the server", async () => {
  before = countByType(process.getActiveResourcesInfo());
  const server = new EdgeServer().answers(RecipeMissingIngredientsDocument, {
    recipe: {
      id: 'r1',
      missingIngredientsConnection: { edges: [{ node: { id: 'flour' } }] },
    },
  });
  const client = deviceClient({ server, resync: true });

  const { data } = await client.query({
    query: RecipeMissingIngredientsDocument,
    variables: { id: 'r1' },
  });

  expect(
    data?.recipe?.missingIngredientsConnection.edges.map(edge => edge.node.id),
  ).toEqual(['flour']);
  expect(server.requestsFor(RecipeMissingIngredientsDocument)).toEqual([
    expect.objectContaining({ id: 'r1' }),
  ]);

  // A subscription dials the server's socket, which stays open.
  subscribeToPokes(client);
  await listensForPokes(server);
  expect(server.sockets()).toEqual([expect.objectContaining({ open: true })]);

  // The API goes and comes back: a resync waits out its settle window.
  useStore.setState({ apiReachable: false });
  useStore.setState({ apiReachable: true });
});

it('leaves no timer or socket running once that test has ended', async () => {
  await new Promise(resolve => setImmediate(resolve));

  const after = countByType(process.getActiveResourcesInfo());
  const started = Object.fromEntries(
    Object.entries(after)
      .map(([type, count]) => [type, count - (before[type] ?? 0)] as const)
      .filter(([, added]) => added > 0),
  );
  expect(started).toEqual({});
});
