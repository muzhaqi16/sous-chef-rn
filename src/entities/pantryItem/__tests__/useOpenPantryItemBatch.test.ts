import { act } from '@testing-library/react-native';
import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
} from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { alertService } from '#services/alertService';
import { useOpenPantryItemBatch, usePantryItemBatch } from '../pantryItemData';
import { OpenPantryItemBatchDocument } from '../pantryItemWrites.generated';

/** A sealed batch, held at version 1, of a stack held at version 5. */
const sealed = aPantry({
  id: 'p1',
  items: [
    aPantryItem({
      id: 'stack-1',
      version: 5,
      batches: [aPantryItemBatch({ id: 'b1' })],
    }),
  ],
});

/** The batch as the device shows it, and the write that opens it. */
const openOn = (server: EdgeServer) =>
  renderHookOnDevice(
    () => ({
      batch: usePantryItemBatch('b1'),
      write: useOpenPantryItemBatch(),
    }),
    { seed: [sealed], link: server.link },
  );

beforeEach(() => {
  jest.clearAllMocks();
});

describe('useOpenPantryItemBatch', () => {
  it('shows the batch opened at once and sends it at its own version', async () => {
    const server = new EdgeServer();
    const { result } = openOn(server);

    act(() => {
      void result.current.write.openBatch('b1');
    });
    await server.receives(OpenPantryItemBatchDocument);

    expect(result.current.batch?.isOpened).toBe(true);
    expect(server.requestsFor(OpenPantryItemBatchDocument)).toEqual([
      { input: { batchId: 'b1', today: expect.any(String), version: 1 } },
    ]);
  });

  it('sends nothing for a batch the device holds no version of', async () => {
    const server = new EdgeServer();
    const { result } = openOn(server);

    let stands: boolean | undefined;
    await act(async () => {
      stands = await result.current.write.openBatch('b-unheld');
    });

    expect(stands).toBe(false);
    expect(server.requestsFor(OpenPantryItemBatchDocument)).toEqual([]);
  });

  it('keeps it opened when the write is queued', async () => {
    const server = new EdgeServer().answers(OpenPantryItemBatchDocument, {
      openPantryItemBatch: null,
    });
    const { result } = openOn(server);

    let stands: boolean | undefined;
    await act(async () => {
      stands = await result.current.write.openBatch('b1');
    });

    expect(stands).toBe(true);
    expect(result.current.batch?.isOpened).toBe(true);
  });

  it('puts it back on a refusal and says so in its own words', async () => {
    const server = new EdgeServer().answers(OpenPantryItemBatchDocument, {
      openPantryItemBatch: {
        __typename: 'ValidationError',
        code: 'VALIDATION_FAILED',
        message: 'bad batch',
        issues: [{ path: 'today' }],
      },
    });
    const { result } = openOn(server);

    let stands: boolean | undefined;
    await act(async () => {
      stands = await result.current.write.openBatch('b1');
    });

    expect(stands).toBe(false);
    expect(result.current.batch?.isOpened).toBe(false);
    expect(alertService.alert).toHaveBeenCalledWith(
      'Error',
      "Couldn't save that it was opened. Try again.",
    );
  });
});
