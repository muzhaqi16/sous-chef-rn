import { act } from '@testing-library/react-native';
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
import { CreateRecipeCaptureDocument } from '../useRecipeCapture.generated';
import { useRecipeCapture, type CaptureStart } from '../useRecipeCapture';

jest.mock('#hooks/navigation/useAppNavigation');

jest.mock('#utils/generateEntityId', () => ({
  generateEntityId: () => 'capture-1',
}));
jest.mock('#utils/deviceLocale', () => ({
  getDeviceLocale: () => 'en-AU',
}));
// A resend waits a backoff first; the wait itself is not under test.
jest.mock('#utils/backoff', () => ({
  ...jest.requireActual('#utils/backoff'),
  sleep: () => Promise.resolve(),
}));

beforeEach(() => {
  jest.clearAllMocks();
  useRecipeCaptureStore.getState().reset();
});

const accepted = (
  status: RecipeCaptureStatus = RecipeCaptureStatus.Pending,
): AnswerOf<typeof CreateRecipeCaptureDocument> => ({
  createRecipeCapture: {
    __typename: 'CreateRecipeCapturePayload',
    recipeCapture: {
      id: 'capture-1',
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
  new EdgeServer().answers(CreateRecipeCaptureDocument, accepted(status));

async function startWith(
  server: EdgeServer,
  request: Parameters<ReturnType<typeof useRecipeCapture>['start']>[0] = {
    source: 'url',
    url: 'https://www.example-cooking.com/miso-salmon/',
  },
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
          id: 'capture-1',
          url: 'https://www.example-cooking.com/miso-salmon/',
          language: 'en-AU',
        },
      },
    ]);
    expect(useRecipeCaptureStore.getState().entries).toEqual([
      expect.objectContaining({
        id: 'capture-1',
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
          id: 'capture-1',
          text: 'Miso salmon for two\n2 tbsp white miso',
          sourceUrl: 'https://www.instagram.com/p/post/',
          language: 'en-AU',
        },
      },
    ]);
  });

  it('resends a lost answer under the same id', async () => {
    const server = takesIn().fails(
      CreateRecipeCaptureDocument,
      new Error('Network request failed'),
      { times: 1 },
    );

    const outcome = await startWith(server);

    expect(outcome).toEqual({ kind: 'started' });
    // Every attempt names the one capture, so the server queues it once.
    const once = { input: expect.objectContaining({ id: 'capture-1' }) };
    expect(server.requestsFor(CreateRecipeCaptureDocument)).toEqual([
      once,
      once,
    ]);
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
    const server = new EdgeServer().fails(CreateRecipeCaptureDocument, {
      message: 'limited',
      extensions: {
        code: TopLevelErrorCode.RateLimitExceeded,
        retryAfter: 3600,
      },
    });

    expect(await startWith(server)).toEqual({ kind: 'limited' });
    expect(useRecipeCaptureStore.getState().entries).toEqual([]);
  });

  it('reports a capture a replay found already saved', async () => {
    await startWith(takesIn(RecipeCaptureStatus.Saved));

    expect(toastService.success).toHaveBeenCalledWith(
      '“Miso salmon” is saved to your recipes as a draft.',
      expect.objectContaining({
        action: expect.objectContaining({ label: 'Open' }),
      }),
    );
    expect(useRecipeCaptureStore.getState().held).toEqual([
      expect.objectContaining({ captureId: 'capture-1', recipeId: 'recipe-1' }),
    ]);
  });
});
