import { act } from '@testing-library/react-native';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import {
  EdgeServer,
  renderHookOnDevice,
  type AnswerOf,
} from '#/test-utils/builders/renderOnDevice';
import { useRecipeCaptureStore } from '#features/recipes/store/recipeCaptureStore';
import {
  ErrorCode,
  RecipeCaptureStatus,
  TopLevelErrorCode,
} from '#graphql/generated/schemaTypes';
import { toastService } from '#services/toastService';
import { isRecord } from '#utils/isRecord';
import { CreateRecipeCaptureDocument } from '../useRecipeCapture.generated';
import { useRecipeCapture, type CaptureStart } from '../useRecipeCapture';

jest.mock('#utils/deviceLocale', () => ({
  ...jest.requireActual('#utils/deviceLocale'),
  getDeviceLocale: () => 'en-AU',
}));

/** How long the device waits before it first resends. */
const FIRST_RESEND_MS = 2000;

beforeEach(() => {
  jest.clearAllMocks();
  useRecipeCaptureStore.getState().reset();
});

afterEach(() => {
  jest.useRealTimers();
});

/** The capture the server took in: the id the device minted, as `status`. */
const accepted = (
  id: string,
  status: RecipeCaptureStatus = RecipeCaptureStatus.Pending,
): AnswerOf<typeof CreateRecipeCaptureDocument> => ({
  createRecipeCapture: {
    __typename: 'CreateRecipeCapturePayload',
    recipeCapture: {
      id,
      status,
      wasAlreadySaved: false,
      recipe: status === RecipeCaptureStatus.Saved ? { id: 'recipe-1' } : null,
      draft:
        status === RecipeCaptureStatus.Saved ? { name: 'Miso salmon' } : null,
    },
  },
});

/** A server that takes the capture in, as `status`. */
const takesIn = (status?: RecipeCaptureStatus) =>
  new EdgeServer().answersFrom(CreateRecipeCaptureDocument, ({ input }) =>
    accepted(String(input.id), status),
  );

/** The id the device minted for the capture, as the server received it. */
const sentId = (server: EdgeServer) => {
  const [first] = server.requestsFor(CreateRecipeCaptureDocument);
  const input: unknown = first?.input;
  return isRecord(input) ? input.id : undefined;
};

const URL_REQUEST = {
  source: 'url',
  url: 'https://www.example-cooking.com/miso-salmon/',
} as const;

async function startWith(
  server: EdgeServer,
  request: Parameters<
    ReturnType<typeof useRecipeCapture>['start']
  >[0] = URL_REQUEST,
) {
  const { result } = renderHookOnDevice(() => useRecipeCapture(), {
    link: server.link,
  });
  let outcome: CaptureStart | undefined;
  await act(async () => {
    outcome = await result.current.start(request);
  });
  return outcome;
}

describe('useRecipeCapture', () => {
  it('sends the minted id with the device language and remembers the capture', async () => {
    const server = takesIn();

    const outcome = await startWith(server);

    expect(outcome).toEqual({ kind: 'started' });
    expect(server.requestsFor(CreateRecipeCaptureDocument)).toEqual([
      {
        input: {
          id: expect.any(String),
          url: 'https://www.example-cooking.com/miso-salmon/',
          language: 'en-AU',
        },
      },
    ]);
    expect(useRecipeCaptureStore.getState().entries).toEqual([
      expect.objectContaining({
        id: sentId(server),
        source: 'url',
        label: 'example-cooking.com',
        state: 'reading',
        // The create was answered, so a poll that finds nothing is a loss.
        answered: true,
      }),
    ]);
  });

  it('sends a caption with its post as the source', async () => {
    const server = takesIn();

    await startWith(server, {
      source: 'text',
      text: 'Miso salmon for two\n2 tbsp white miso',
      sourceUrl: 'https://www.instagram.com/p/post/',
    });

    expect(server.requestsFor(CreateRecipeCaptureDocument)).toEqual([
      {
        input: {
          id: expect.any(String),
          text: 'Miso salmon for two\n2 tbsp white miso',
          sourceUrl: 'https://www.instagram.com/p/post/',
          language: 'en-AU',
        },
      },
    ]);
  });

  // The API answers a resend with the capture the first send made only under the
  // first send's key; under another, its id reads as one already taken.
  it('resends a lost answer under the same id and key', async () => {
    jest.useFakeTimers();
    const server = takesIn().fails(
      CreateRecipeCaptureDocument,
      new Error('Network request failed'),
      { times: 1 },
    );
    const { result } = renderHookOnDevice(() => useRecipeCapture(), {
      link: server.link,
      realLinks: true,
    });

    let outcome: CaptureStart | undefined;
    await act(async () => {
      const starting = result.current.start(URL_REQUEST);
      await jest.advanceTimersByTimeAsync(FIRST_RESEND_MS);
      outcome = await starting;
    });

    expect(outcome).toEqual({ kind: 'started' });
    // Every attempt names the one capture, so the server queues it once.
    const once = { input: expect.objectContaining({ id: sentId(server) }) };
    expect(server.requestsFor(CreateRecipeCaptureDocument)).toEqual([
      once,
      once,
    ]);
    const [key, ...resent] = server.keysFor(CreateRecipeCaptureDocument);
    expect(key).toEqual(expect.any(String));
    expect(resent).toEqual([key]);
  });

  it('hands a refusal on the link back to the sheet, and forgets the capture', async () => {
    const server = new EdgeServer().answers(CreateRecipeCaptureDocument, {
      createRecipeCapture: {
        __typename: 'ValidationError',
        code: ErrorCode.ValidationFailed,
        issues: [{ path: 'url' }],
      },
    });

    const outcome = await startWith(server);

    expect(outcome).toEqual({ kind: 'refused', field: 'url' });
    expect(useRecipeCaptureStore.getState().entries).toEqual([]);
  });

  it('says the daily allowance is spent', async () => {
    const server = new EdgeServer().fails(
      CreateRecipeCaptureDocument,
      aRefusal(TopLevelErrorCode.RateLimitExceeded, { retryAfter: 3600 }),
    );

    expect(await startWith(server)).toEqual({ kind: 'limited' });
    expect(useRecipeCaptureStore.getState().entries).toEqual([]);
  });

  it('reports a capture a replay found already saved', async () => {
    const server = takesIn(RecipeCaptureStatus.Saved);
    await startWith(server);

    expect(toastService.success).toHaveBeenCalledWith(
      '“Miso salmon” is saved to your recipes as a draft.',
      expect.objectContaining({
        action: expect.objectContaining({ label: 'Open' }),
      }),
    );
    expect(useRecipeCaptureStore.getState().held).toEqual([
      expect.objectContaining({
        captureId: sentId(server),
        recipeId: 'recipe-1',
      }),
    ]);
  });
});
