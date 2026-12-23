import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  queueDrained,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { useNotSuggested } from '#entities/dismissedSuggestion/dismissedSuggestionData';
import { useSuggestionDismissal } from '#features/catalog/hooks/useSuggestionDismissal';
import { translateIn } from '#i18n';
import { UpdateSuggestionDismissalDocument } from '#operations/item/item.generated';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { isRecord } from '#utils/isRecord';

const t = translateIn('catalog');

const DOCUMENT = UpdateSuggestionDismissalDocument;

const undoing = (variables: Record<string, unknown>) =>
  isRecord(variables.input) && variables.input.isDismissed === false;

/** A server that takes each dismissal and Undo, or refuses those `refused` names. */
const serving = ({ refused }: { refused?: 'dismissal' | 'undo' } = {}) =>
  new EdgeServer().answersFrom(DOCUMENT, ({ input }) => {
    const dismissed = isRecord(input) && input.isDismissed === true;
    return refused === (dismissed ? 'dismissal' : 'undo')
      ? {
          updateSuggestionDismissal: {
            __typename: 'NotFoundError',
            code: 'NOT_FOUND',
            message: 'unknown item',
          },
        }
      : {
          updateSuggestionDismissal: {
            __typename: 'UpdateSuggestionDismissalPayload',
            itemId: 'item-1',
            surface: 'PANTRY',
            isDismissed: dismissed,
          },
        };
  });

/** The pantry sheet's dismissal, and what its suggestions leave out, over `server`. */
const sheetOver = (
  server: EdgeServer,
  {
    signedIn = true,
    realLinks = false,
    stocked = [],
  }: { signedIn?: boolean; realLinks?: boolean; stocked?: string[] } = {},
) =>
  renderHookOnDevice(
    () => ({
      dismissal: useSuggestionDismissal('PANTRY'),
      leftOut: useNotSuggested('PANTRY', 'pantry-1'),
    }),
    {
      seed: [
        ...(signedIn ? [anAccount({ id: 'user-1' })] : []),
        aPantry({
          id: 'pantry-1',
          items: stocked.map(itemId =>
            aPantryItem({ id: `stack-${itemId}`, item: { id: itemId } }),
          ),
        }),
      ],
      link: server.link,
      realLinks,
    },
  ).result;

type Sheet = ReturnType<typeof sheetOver>;

const dismissMilk = (sheet: Sheet) => {
  act(() => {
    sheet.current.dismissal.dismissSuggestion({
      itemId: 'item-1',
      name: 'Milk',
    });
  });
};

const pressUndo = () => {
  const [, options] = jest.mocked(toastService.success).mock.lastCall ?? [];
  act(() => {
    options?.action?.onPress();
  });
};

const leftOut = (sheet: Sheet) => sheet.current.leftOut.has('item-1');

/** Each send's `isDismissed`, in the order the server received them. */
const sent = (server: EdgeServer) =>
  server
    .requestsFor(DOCUMENT)
    .map(({ input }) => (isRecord(input) ? input.isDismissed : undefined));

const keys = (server: EdgeServer) => server.keysFor(DOCUMENT);

const flushed = () => act(async () => undefined);

beforeEach(() => {
  jest.clearAllMocks();
});

describe('useSuggestionDismissal', () => {
  it('takes the item out of the suggestions at once, sends the dismissal, and offers Undo', async () => {
    const server = serving();
    const sheet = sheetOver(server);

    dismissMilk(sheet);

    expect(leftOut(sheet)).toBe(true);
    expect(toastService.success).toHaveBeenCalledWith(
      t('addItemSheet.dismissed', { name: 'Milk' }),
      { action: { label: t('labels.undo'), onPress: expect.any(Function) } },
    );
    await server.answered(DOCUMENT);
    await flushed();
    expect(server.requestsFor(DOCUMENT)).toEqual([
      {
        input: {
          itemId: 'item-1',
          surface: 'PANTRY',
          isDismissed: true,
        },
      },
    ]);
    // The answer states no row, so the dismissal stays as the write put it.
    expect(leftOut(sheet)).toBe(true);
    expect(toastService.error).not.toHaveBeenCalled();
  });

  it('leaves out what the pantry holds beside what was dismissed', async () => {
    const server = serving();
    const sheet = sheetOver(server, { stocked: ['item-2'] });
    expect([...sheet.current.leftOut]).toEqual(['item-2']);

    dismissMilk(sheet);

    expect([...sheet.current.leftOut].sort()).toEqual(['item-1', 'item-2']);
    await server.answered(DOCUMENT);
    await flushed();
  });

  it('sends one dismissal for a double tap', async () => {
    const server = serving();
    const sheet = sheetOver(server);

    act(() => {
      sheet.current.dismissal.dismissSuggestion({
        itemId: 'item-1',
        name: 'Milk',
      });
      sheet.current.dismissal.dismissSuggestion({
        itemId: 'item-1',
        name: 'Milk',
      });
    });
    await server.answered(DOCUMENT);
    await flushed();

    expect(sent(server)).toEqual([true]);
    expect(toastService.success).toHaveBeenCalledTimes(1);
  });

  it('does nothing before the person is known', async () => {
    const server = serving();
    const sheet = sheetOver(server, { signedIn: false });

    dismissMilk(sheet);
    await flushed();

    expect(leftOut(sheet)).toBe(false);
    expect(server.requestsFor(DOCUMENT)).toEqual([]);
    expect(toastService.success).not.toHaveBeenCalled();
  });

  it('offers the item again when the server refuses the dismissal, and says so', async () => {
    const server = serving({ refused: 'dismissal' });
    const sheet = sheetOver(server);

    dismissMilk(sheet);
    await server.answered(DOCUMENT);
    await flushed();

    expect(leftOut(sheet)).toBe(false);
    expect(toastService.error).toHaveBeenCalledTimes(1);
  });

  it('Undo offers the item again at once, then sends the undo under its own key', async () => {
    const server = serving();
    const sheet = sheetOver(server, { realLinks: true });
    dismissMilk(sheet);
    await server.answered(DOCUMENT);
    await flushed();

    pressUndo();

    expect(leftOut(sheet)).toBe(false);
    await server.answered(DOCUMENT, 2);
    await flushed();
    expect(sent(server)).toEqual([true, false]);
    const [dismissalKey, undoKey] = keys(server);
    expect(undoKey).not.toBe(dismissalKey);
    expect(leftOut(sheet)).toBe(false);
  });

  it('Undo waits for the dismissal on its way before sending', async () => {
    const server = serving().holds(DOCUMENT, { times: 1 });
    const sheet = sheetOver(server);
    dismissMilk(sheet);
    await server.requested(DOCUMENT);

    pressUndo();
    await flushed();

    expect(leftOut(sheet)).toBe(false);
    expect(sent(server)).toEqual([true]);
    await act(() => server.release(DOCUMENT));
    await server.answered(DOCUMENT, 2);
    await flushed();
    expect(sent(server)).toEqual([true, false]);
    expect(leftOut(sheet)).toBe(false);
  });

  it('Undo of a refused dismissal sends nothing', async () => {
    const server = serving({ refused: 'dismissal' });
    const sheet = sheetOver(server);
    dismissMilk(sheet);
    await server.answered(DOCUMENT);
    await flushed();

    pressUndo();
    await flushed();

    expect(sent(server)).toEqual([true]);
    expect(leftOut(sheet)).toBe(false);
  });

  it.each([
    ['refuses it', () => serving({ refused: 'undo' }), 'unknown item'],
    [
      'fails outright',
      () =>
        serving().fails(DOCUMENT, new Error('socket closed'), {
          when: undoing,
        }),
      'socket closed',
    ],
  ])(
    'puts the dismissal back when the server %s, saying so in its own words',
    async (_how, serve, serverText) => {
      const server = serve();
      const sheet = sheetOver(server);
      dismissMilk(sheet);
      await server.answered(DOCUMENT);
      await flushed();

      pressUndo();
      await server.answered(DOCUMENT, 2);
      await flushed();

      expect(leftOut(sheet)).toBe(true);
      expect(toastService.error).toHaveBeenCalledTimes(1);
      expect(jest.mocked(toastService.error).mock.calls[0]?.[0]).not.toContain(
        serverText,
      );
    },
  );
});

describe('useSuggestionDismissal while the API cannot take it', () => {
  it('keeps a rate-limited dismissal quietly, the item still left out', async () => {
    const server = serving().fails(
      DOCUMENT,
      aRefusal('OPERATION_RATE_LIMITED', { retryAfter: 600 }),
    );
    const sheet = sheetOver(server, { realLinks: true });

    dismissMilk(sheet);
    await server.answered(DOCUMENT);
    await queueDrained();

    expect(leftOut(sheet)).toBe(true);
    expect(toastService.error).not.toHaveBeenCalled();
    // The limit's wait holds the replay back.
    expect(sent(server)).toEqual([true]);
  });

  // Sent first, the Undo would be undone by the dismissal's replay.
  it('replays a dismissal the network lost, then the Undo made meanwhile', async () => {
    const server = serving().fails(
      DOCUMENT,
      new NetworkRequestError('Network request failed'),
      { times: 1 },
    );
    const sheet = sheetOver(server, { realLinks: true });
    dismissMilk(sheet);
    await server.answered(DOCUMENT);
    await flushed();

    pressUndo();
    await flushed();
    expect(sent(server)).toEqual([true]);
    expect(leftOut(sheet)).toBe(false);

    await queueDrained();
    expect(sent(server)).toEqual([true, true, false]);
    // A replay keeps the key it was first sent under.
    const [lost, replayed, undo] = keys(server);
    expect(lost).toEqual(expect.any(String));
    expect(replayed).toBe(lost);
    expect(undo).not.toBe(lost);
    expect(leftOut(sheet)).toBe(false);
    expect(toastService.error).not.toHaveBeenCalled();
  });

  it('sends a dismissal and its Undo made offline, in that order, once back', async () => {
    const server = serving();
    const sheet = sheetOver(server, { realLinks: true });
    act(() => {
      useStore.setState({ isOnline: false, apiReachable: null });
    });

    dismissMilk(sheet);
    pressUndo();
    await flushed();
    expect(server.requestsFor(DOCUMENT)).toEqual([]);
    expect(leftOut(sheet)).toBe(false);

    act(() => {
      useStore.setState({ isOnline: true, apiReachable: true });
    });
    await queueDrained();
    expect(sent(server)).toEqual([true, false]);
    const [dismissalKey, undoKey] = keys(server);
    expect(undoKey).not.toBe(dismissalKey);
    expect(toastService.error).not.toHaveBeenCalled();
  });
});
