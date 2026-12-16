import { act } from '@testing-library/react-native';
import {
  EdgeServer,
  renderHookOnDevice,
  settled,
  type AnswerOf,
} from '#/test-utils/builders/renderOnDevice';
import {
  CAPTURE_DEADLINE_MS,
  useRecipeCaptureStore,
  type CaptureEntry,
} from '#features/recipes/store/recipeCaptureStore';
import { RecipeCaptureStatus } from '#graphql/generated/schemaTypes';
import { announceWorkSettled } from '#services/subscriptions/settledWork';
import { toastService } from '#services/toastService';
import { recordApiReachability } from '#store/networkAccessors';
import { RecipeCaptureDocument } from '../useRecipeCapture.generated';
import { useRecipeCapturePoll } from '../useRecipeCapturePoll';

jest.mock('#hooks/navigation/useAppNavigation');

const entry = (createdAt = Date.now(), answered = true): CaptureEntry => ({
  id: 'capture-1',
  source: 'url',
  label: 'example-cooking.com',
  createdAt: new Date(createdAt).toISOString(),
  state: 'reading',
  answered,
});

interface CaptureSeen {
  status: RecipeCaptureStatus;
  recipe?: { id: string };
  draft?: { name: string };
}

const answering = (
  capture: CaptureSeen | null,
): AnswerOf<typeof RecipeCaptureDocument> => ({
  recipeCapture: capture && {
    id: 'capture-1',
    wasAlreadySaved: false,
    ...capture,
  },
});

const SAVED: CaptureSeen = {
  status: RecipeCaptureStatus.Saved,
  recipe: { id: 'recipe-1' },
  draft: { name: 'Miso salmon' },
};

const watch = (server: EdgeServer, watched: CaptureEntry = entry()) =>
  renderHookOnDevice(() => useRecipeCapturePoll(watched), {
    link: server.link,
  });

/** Resolves once the capture has left the reading list. */
const leftTheList = () =>
  new Promise<void>(resolve => {
    const gone = () => useRecipeCaptureStore.getState().entries.length === 0;
    if (gone()) resolve();
    const stop = useRecipeCaptureStore.subscribe(() => {
      if (!gone()) return;
      stop();
      resolve();
    });
  });

beforeEach(() => {
  jest.clearAllMocks();
  useRecipeCaptureStore.getState().reset();
  const { id, source, label, createdAt } = entry();
  useRecipeCaptureStore.getState().addReading({ id, source, label, createdAt });
});

afterEach(() => {
  recordApiReachability(null);
});

describe('useRecipeCapturePoll', () => {
  it('tells a saved capture and holds its recipe for review', async () => {
    const server = new EdgeServer().answers(
      RecipeCaptureDocument,
      answering(SAVED),
    );

    watch(server);
    await server.answered(RecipeCaptureDocument);

    // Named by the title read: the device does not hold the recipe yet.
    expect(toastService.success).toHaveBeenCalledWith(
      expect.stringContaining('Miso salmon'),
      expect.anything(),
    );
    expect(useRecipeCaptureStore.getState()).toMatchObject({
      entries: [],
      held: [expect.objectContaining({ recipeId: 'recipe-1' })],
    });
  });

  // Joined, the refetch would get the poll's answer, read before the capture
  // settled, and wait for the next poll.
  it('asks again when the capture settles while a poll is in flight', async () => {
    const server = new EdgeServer()
      .answers(RecipeCaptureDocument, answering(SAVED))
      .holds(RecipeCaptureDocument, { times: 1 });
    watch(server);
    await server.receives(RecipeCaptureDocument);

    act(() => {
      announceWorkSettled({ kind: 'recipeCapture', id: 'capture-1' });
    });
    await server.answered(RecipeCaptureDocument);

    expect(toastService.success).toHaveBeenCalled();
    expect(server.requestsFor(RecipeCaptureDocument)).toEqual([
      { id: 'capture-1' },
      { id: 'capture-1' },
    ]);
    await server.release(RecipeCaptureDocument);
  });

  it('keeps a partial read as a row to finish', async () => {
    const server = new EdgeServer().answers(
      RecipeCaptureDocument,
      answering({ status: RecipeCaptureStatus.Incomplete }),
    );

    watch(server);
    await server.answered(RecipeCaptureDocument);

    expect(toastService.info).toHaveBeenCalled();
    expect(useRecipeCaptureStore.getState().entries).toEqual([
      expect.objectContaining({ id: 'capture-1', state: 'incomplete' }),
    ]);
  });

  // The entry is kept before its create is sent, so a poll beside it could
  // reach the server first and be told there is no such capture.
  it('asks nothing before its create is answered', async () => {
    const server = new EdgeServer().answers(
      RecipeCaptureDocument,
      answering(null),
    );

    watch(server, entry(Date.now(), false));
    await settled();

    expect(server.requestsFor(RecipeCaptureDocument)).toEqual([]);
    expect(toastService.error).not.toHaveBeenCalled();
  });

  it('says a capture the server does not know could not be read', async () => {
    const server = new EdgeServer().answers(
      RecipeCaptureDocument,
      answering(null),
    );

    watch(server);
    await server.answered(RecipeCaptureDocument);

    expect(toastService.error).toHaveBeenCalledWith(
      "Recipe import isn't available right now. Try again later.",
    );
    expect(useRecipeCaptureStore.getState().entries).toEqual([]);
  });

  it('asks nothing while the API is unreachable', async () => {
    recordApiReachability(false);
    const server = new EdgeServer().answers(
      RecipeCaptureDocument,
      answering({ status: RecipeCaptureStatus.Pending }),
    );

    watch(server);
    await settled();

    expect(server.requestsFor(RecipeCaptureDocument)).toEqual([]);
  });

  it('gives up at the deadline the server keeps', async () => {
    recordApiReachability(false);
    const left = leftTheList();

    watch(new EdgeServer(), entry(Date.now() - CAPTURE_DEADLINE_MS));
    await act(() => left);

    expect(toastService.error).toHaveBeenCalledTimes(1);
  });
});
