import { createElement, type ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react-native';
import { ApolloClient, ApolloLink, Observable } from '@apollo/client';
import { ApolloProvider } from '@apollo/client/react';
import { MockLink } from '@apollo/client/testing';
import { makeCache } from '#apollo/cache';
import { APOLLO_DEFAULT_OPTIONS } from '#apollo/defaultOptions';
import { createQueueLink } from '#apollo/offlineQueue/queueLink';
import { queueStore } from '#apollo/offlineQueue/queueStore';
import { useStore } from '#store';
import {
  recordMock,
  renderHookWithApollo,
  type MockedResponse,
} from '#/test-utils/apolloMockProvider';
import {
  attachReplicaForSeeds,
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { drainTimers } from '#/test-utils/drainTimers';
import { UpdateSuggestionDismissalDocument } from '#operations/item/item.generated';
import {
  ErrorCode,
  SuggestionSurface,
  TopLevelErrorCode,
} from '#graphql/generated/schemaTypes';
import { ServerError } from '@apollo/client/errors';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { heldDismissal } from '#entities/dismissedSuggestion/heldDismissals';
import { useSuggestionDismissal } from '#features/catalog/hooks/useSuggestionDismissal';
import { isRecord } from '#utils/isRecord';

import { toastService } from '#services/toastService';

jest.mock('#apollo/offlineQueue/queueManager', () => ({
  queueManager: {
    requestDrain: jest.fn(),
    drainAfterPass: jest.fn(),
    withdrawUnqueueableWrite: jest.fn(),
    isDrainHeld: jest.fn(() => false),
    holdDrain: jest.fn(),
  },
}));

const mockSuccess = toastService.success as jest.Mock;
const mockError = toastService.error as jest.Mock;

const USER = {
  id: 'user-1',
  email: 'cook@example.com',
  emailVerified: true,
  onBoarded: true,
};

/** The id the server computes for this person's dismissal of item-1. */
const DISMISSAL_ID = `user:${USER.id}:item-1:${SuggestionSurface.Pantry}`;

/** Whether the device holds the dismissal, which the suggestions leave out. */
const held = () => heldDismissal(DISMISSAL_ID) !== null;

/** The one write sets either state; each mock answers the sends of one. */
const setting =
  (hidden: boolean) =>
  (variables: Record<string, unknown>): boolean =>
    isRecord(variables.input) && variables.input.dismissed === hidden;

const dismissed = (surface = SuggestionSurface.Pantry) =>
  recordMock(UpdateSuggestionDismissalDocument, {
    match: setting(true),
    data: {
      updateSuggestionDismissal: {
        __typename: 'UpdateSuggestionDismissalPayload',
        itemId: 'item-1',
        surface,
        dismissed: true,
      },
    },
  });

const activated = () =>
  recordMock(UpdateSuggestionDismissalDocument, {
    match: setting(false),
    data: {
      updateSuggestionDismissal: {
        __typename: 'UpdateSuggestionDismissalPayload',
        itemId: 'item-1',
        surface: SuggestionSurface.Pantry,
        dismissed: false,
      },
    },
  });

const refusedDismissal = () =>
  recordMock(UpdateSuggestionDismissalDocument, {
    match: setting(true),
    data: {
      updateSuggestionDismissal: {
        __typename: 'NotFoundError',
        code: ErrorCode.NotFound,
        message: 'unknown item',
      },
    },
  });

const render = (operationMocks: MockedResponse[]) =>
  renderHookWithApollo(() => useSuggestionDismissal(SuggestionSurface.Pantry), {
    operationMocks,
  });

/** A client over `link`, behind the queue, with the device's rows attached. */
const renderOver = (link: ApolloLink) => {
  const cache = makeCache();
  attachReplicaForSeeds(cache);
  const client = new ApolloClient({
    cache,
    link: ApolloLink.from([createQueueLink(), link]),
    defaultOptions: APOLLO_DEFAULT_OPTIONS,
  });
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(ApolloProvider, { client, children });
  return renderHook(() => useSuggestionDismissal(SuggestionSurface.Pantry), {
    wrapper,
  });
};

const dismissItem = (
  dismissSuggestion: ReturnType<
    typeof useSuggestionDismissal
  >['dismissSuggestion'],
) => {
  act(() => {
    dismissSuggestion({ itemId: 'item-1', name: 'Milk' });
  });
};

const pressUndo = () => {
  act(() => {
    mockSuccess.mock.calls[0][1].action.onPress();
  });
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  openReplicaForSeeds();
  useStore.setState({ user: USER });
});

afterEach(() => {
  dropReplicaForSeeds();
  useStore.setState({ user: null, isOnline: true, apiReachable: null });
  jest.useRealTimers();
});

describe('useSuggestionDismissal', () => {
  it("holds the dismissal under the server's id before sending, and offers Undo", async () => {
    const { fired, mock } = dismissed();
    const { result } = render([mock]);

    dismissItem(result.current.dismissSuggestion);

    expect(held()).toBe(true);
    await drainTimers();
    expect(fired).toContainEqual({
      input: {
        itemId: 'item-1',
        surface: SuggestionSurface.Pantry,
        dismissed: true,
        idempotencyKey: expect.any(String),
      },
    });
    expect(mockSuccess.mock.calls[0][1].action.label).toBeTruthy();
    expect(mockError).not.toHaveBeenCalled();
  });

  it('keeps it once answered, as the answer states no row', async () => {
    const { mock } = dismissed();
    const { result } = render([mock]);

    dismissItem(result.current.dismissSuggestion);
    await drainTimers();

    expect(held()).toBe(true);
  });

  it('sends one dismissal for a double tap', async () => {
    const { fired, mock } = dismissed();
    const { result } = render([mock]);

    act(() => {
      result.current.dismissSuggestion({ itemId: 'item-1', name: 'Milk' });
      result.current.dismissSuggestion({ itemId: 'item-1', name: 'Milk' });
    });

    await drainTimers();
    expect(fired).toHaveLength(1);
    expect(mockSuccess).toHaveBeenCalledTimes(1);
  });

  it('does nothing before the person is known', async () => {
    useStore.setState({ user: null });
    const { fired, mock } = dismissed();
    const { result } = render([mock]);

    dismissItem(result.current.dismissSuggestion);

    await drainTimers();
    expect(fired).toHaveLength(0);
  });

  it('drops the dismissal when the server refuses', async () => {
    const { mock } = refusedDismissal();
    const { result } = render([mock]);

    dismissItem(result.current.dismissSuggestion);
    await drainTimers();

    expect(held()).toBe(false);
    expect(mockError).toHaveBeenCalledTimes(1);
  });

  it('keeps a queued dismissal, with nothing reported', async () => {
    const { mock } = recordMock(UpdateSuggestionDismissalDocument, {
      data: { updateSuggestionDismissal: null },
    });
    const { result } = render([mock]);

    dismissItem(result.current.dismissSuggestion);
    await drainTimers();

    expect(held()).toBe(true);
    expect(mockError).not.toHaveBeenCalled();
  });

  it('Undo drops the dismissal at once, then undismisses it', async () => {
    const dismissal = dismissed();
    const undismiss = activated();
    const { result } = render([dismissal.mock, undismiss.mock]);

    dismissItem(result.current.dismissSuggestion);
    await drainTimers();
    expect(held()).toBe(true);

    pressUndo();
    expect(held()).toBe(false);

    await drainTimers();
    expect(undismiss.fired).toHaveLength(1);
    expect(held()).toBe(false);
  });

  it('keys each dismissal and each Undo on its own', async () => {
    const dismissal = dismissed();
    const undismiss = activated();
    const { result } = render([dismissal.mock, undismiss.mock]);

    dismissItem(result.current.dismissSuggestion);
    await drainTimers();
    pressUndo();
    await drainTimers();

    const keyOf = (fired: readonly unknown[]) =>
      (fired[0] as { input: { idempotencyKey: string } }).input.idempotencyKey;
    expect(keyOf(dismissal.fired)).not.toBe(keyOf(undismiss.fired));
  });

  it('Undo waits for the dismissal to settle before undismissing', async () => {
    const dismissal = recordMock(UpdateSuggestionDismissalDocument, {
      match: setting(true),
      data: {
        updateSuggestionDismissal: {
          __typename: 'UpdateSuggestionDismissalPayload',
          itemId: 'item-1',
          surface: SuggestionSurface.Pantry,
          dismissed: true,
        },
      },
      held: true,
    });
    const undismiss = activated();
    const { result } = render([dismissal.mock, undismiss.mock]);

    dismissItem(result.current.dismissSuggestion);
    pressUndo();
    await act(() => jest.advanceTimersByTimeAsync(0));

    expect(held()).toBe(false);
    expect(undismiss.fired).toHaveLength(0);

    await act(async () => {
      dismissal.release();
    });
    await drainTimers();
    expect(undismiss.fired).toHaveLength(1);
    expect(held()).toBe(false);
  });

  it('Undo of a refused dismissal sends nothing', async () => {
    const { mock } = refusedDismissal();
    const undismiss = activated();
    const { result } = render([mock, undismiss.mock]);

    dismissItem(result.current.dismissSuggestion);
    await drainTimers();
    pressUndo();
    await drainTimers();

    expect(undismiss.fired).toHaveLength(0);
    expect(held()).toBe(false);
  });

  it('Undo that the server refuses brings the dismissal back', async () => {
    const dismissal = dismissed();
    const undismiss = recordMock(UpdateSuggestionDismissalDocument, {
      match: setting(false),
      data: {
        updateSuggestionDismissal: {
          __typename: 'NotFoundError',
          code: ErrorCode.NotFound,
          message: 'unknown item',
        },
      },
    });
    const { result } = render([dismissal.mock, undismiss.mock]);

    dismissItem(result.current.dismissSuggestion);
    await drainTimers();
    pressUndo();
    await drainTimers();

    expect(held()).toBe(true);
    expect(mockError).toHaveBeenCalledTimes(1);
  });

  it('Undo reports a failure it has no code for in its own words', async () => {
    const dismissal = dismissed();
    const undismiss = recordMock(UpdateSuggestionDismissalDocument, {
      match: setting(false),
      error: new Error('socket closed'),
    });
    const { result } = render([dismissal.mock, undismiss.mock]);

    dismissItem(result.current.dismissSuggestion);
    await drainTimers();
    pressUndo();
    await drainTimers();

    expect(mockError).toHaveBeenCalledTimes(1);
    expect(mockError.mock.calls[0][0]).not.toContain('socket closed');
  });
});

describe('useSuggestionDismissal while offline', () => {
  beforeEach(() => {
    useStore.setState({ isOnline: false, apiReachable: null });
  });

  afterEach(() => {
    queueStore.clearQueueForUser(USER.id);
  });

  it('waits out a rate limit quietly, keeping the dismissal to send later', async () => {
    useStore.setState({ isOnline: true, apiReachable: true });
    queueStore.setCurrentUserId(USER.id);
    const throttled = new ApolloLink(
      () =>
        new Observable(observer => {
          observer.error(
            new ServerError('HTTP', {
              response: new Response('', { status: 429 }),
              bodyText: JSON.stringify({
                errors: [
                  {
                    message: 'Too many requests',
                    extensions: {
                      code: TopLevelErrorCode.OperationRateLimited,
                      retryAfter: 600,
                    },
                  },
                ],
              }),
            }),
          );
        }),
    );
    const { result } = renderOver(throttled);

    dismissItem(result.current.dismissSuggestion);
    await drainTimers();

    expect(mockError).not.toHaveBeenCalled();
    expect(held()).toBe(true);
    expect(
      queueStore.getMutationsForUser(USER.id).map(m => m.operationName),
    ).toEqual(['UpdateSuggestionDismissal']);
  });

  // A queued dismissal counts as settled: sent first, the Undo would be undone
  // by the dismissal's replay.
  it('keeps an online Undo behind the dismissal the network failed', async () => {
    useStore.setState({ isOnline: true, apiReachable: true });
    queueStore.setCurrentUserId(USER.id);
    const sent: (string | undefined)[] = [];
    const networkDown = new ApolloLink(
      operation =>
        new Observable(observer => {
          sent.push(operation.operationName);
          observer.error(new NetworkRequestError('Network request failed'));
        }),
    );
    const { result } = renderOver(networkDown);

    dismissItem(result.current.dismissSuggestion);
    await drainTimers();
    pressUndo();
    await drainTimers();

    expect(sent).toEqual(['UpdateSuggestionDismissal']);
    expect(
      queueStore
        .getMutationsForUser(USER.id)
        .map(m => [m.operationName, m.variables]),
    ).toEqual([
      [
        'UpdateSuggestionDismissal',
        { input: expect.objectContaining({ dismissed: true }) },
      ],
      [
        'UpdateSuggestionDismissal',
        { input: expect.objectContaining({ dismissed: false }) },
      ],
    ]);
    queueStore.clearCurrentUserId();
  });

  // Replayed in this order, the server ends with the suggestion offered again.
  it('queues the dismissal and then its undo', async () => {
    const { result } = renderOver(new MockLink([]));

    dismissItem(result.current.dismissSuggestion);
    pressUndo();

    // Each queued write keeps the key it was sent with, so its replays share it.
    const input = (hidden: boolean) => ({
      itemId: 'item-1',
      surface: SuggestionSurface.Pantry,
      dismissed: hidden,
      idempotencyKey: expect.any(String),
    });
    await drainTimers();
    expect(
      queueStore
        .getMutationsForUser(USER.id)
        .map(m => [m.operationName, m.variables]),
    ).toEqual([
      ['UpdateSuggestionDismissal', { input: input(true) }],
      ['UpdateSuggestionDismissal', { input: input(false) }],
    ]);
    const [dismissal, undo] = queueStore
      .getMutationsForUser(USER.id)
      .map(m => (m.variables as { input: { idempotencyKey: string } }).input);
    expect(dismissal?.idempotencyKey).not.toBe(undo?.idempotencyKey);
    expect(held()).toBe(false);
    expect(mockError).not.toHaveBeenCalled();
  });
});
