import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import { theKitchenUnits, theReference } from '#/test-utils/builders/reference';
import {
  EdgeServer,
  queueDrained,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import {
  usePantryItem,
  usePantryItemBatches,
} from '#entities/pantryItem/pantryItemData';
import { PantryItemForConflictDocument } from '#features/pantry/offline/pantryItemConflict.generated';
import { useChangesNotSaved } from '#features/profile/hooks/useChangesNotSaved';
import type {
  ChangeOutcome,
  PreviewOutcome,
} from '#features/pantry/domain/unitChange';
import {
  ChangePantryItemUnitDocument,
  PantryItemUnitChangePreviewDocument,
} from '#features/pantry/hooks/usePantryUnitChange.generated';
import { translateIn } from '#i18n';
import { useStore } from '#store';
import { usePantryUnitChange } from '../unitChangeData';

const t = translateIn('pantry');

/** Ounces and pounds, as the device's reference data holds them. */
const OUNCES_AND_POUNDS = theReference({
  units: [
    { id: 'u-oz', symbol: 'oz', type: 'WEIGHT' },
    { id: 'u-lb', symbol: 'lb', type: 'WEIGHT' },
  ],
});

/** A preview from ounces into pounds, as the server states it. */
const OZ_TO_LB = { fromUnit: { id: 'u-oz' }, toUnit: { id: 'u-lb' } };

/** The pound a held stack of ounces moves into. */
const POUNDS = theReference({
  units: [{ id: 'unit-lb', symbol: 'lb', type: 'WEIGHT' }],
});

/** Previews moving stack pi-1 into pounds, as the edit form asks. */
async function previewOn(
  server: EdgeServer,
): Promise<PreviewOutcome | undefined> {
  const { result } = renderHookOnDevice(() => usePantryUnitChange(), {
    link: server.link,
    seed: [OUNCES_AND_POUNDS],
  });
  let outcome: PreviewOutcome | undefined;
  await act(async () => {
    outcome = await result.current.preview('pi-1', { unitId: 'u-lb' });
  });
  return outcome;
}

/**
 * Previews stack pi-1 at version 3 and makes that change to stack `id`,
 * which `server` answers.
 */
async function changeOn(
  server: EdgeServer,
  id = 'pi-1',
): Promise<ChangeOutcome | undefined> {
  const { result } = renderHookOnDevice(() => usePantryUnitChange(), {
    link: server.answers(PantryItemUnitChangePreviewDocument, {
      pantryItemUnitChangePreview: { version: 3, ...OZ_TO_LB },
    }).link,
    seed: [OUNCES_AND_POUNDS],
  });
  let made: ChangeOutcome | undefined;
  await act(async () => {
    const outcome = await result.current.preview('pi-1', { unitId: 'u-lb' });
    if (outcome.status !== 'ready') throw new Error('Not previewed');
    made = await result.current.change(
      id,
      { unitId: 'u-lb' },
      outcome.seen,
      outcome.preview,
    );
  });
  return made;
}

afterEach(() => {
  useStore.setState({ isOnline: true, apiReachable: null });
});

describe('a preview', () => {
  it('asks nothing of a server it cannot reach', async () => {
    useStore.setState({ apiReachable: false });
    const server = new EdgeServer();

    await expect(previewOn(server)).resolves.toEqual({ status: 'offline' });
    expect(server.received).toEqual([]);
  });

  it("returns the server's before and after, in the app's terms", async () => {
    const server = new EdgeServer().answers(
      PantryItemUnitChangePreviewDocument,
      {
        pantryItemUnitChangePreview: {
          version: 3,
          ...OZ_TO_LB,
          quantityBefore: { value: 2, unitId: 'unit-oz' },
          quantityAfter: { value: 1.1, unitId: 'unit-lb' },
          refusal: {
            code: 'UNIT_CHANGE_NEEDS_RESOLUTION',
            fieldName: 'resolution',
          },
        },
      },
    );

    const outcome = await previewOn(server);

    expect(server.requestsFor(PantryItemUnitChangePreviewDocument)).toEqual([
      { input: { id: 'pi-1', trackingUnit: { id: 'u-lb' } } },
    ]);
    const preview = outcome?.status === 'ready' ? outcome.preview : null;
    expect(preview).toMatchObject({
      quantityBefore: 2,
      quantityAfter: 1.1,
      refusal: {
        code: 'UNIT_CHANGE_NEEDS_RESOLUTION',
        field: 'resolution',
        needsResolution: true,
      },
    });
    // The lock its change goes with stays with the data layer.
    expect(preview).not.toHaveProperty('version');
  });

  it('states each amount in its unit: a recount in the new one, a size in its own', async () => {
    const server = new EdgeServer().answers(
      PantryItemUnitChangePreviewDocument,
      { pantryItemUnitChangePreview: { version: 3, ...OZ_TO_LB } },
    );
    const { result } = renderHookOnDevice(() => usePantryUnitChange(), {
      link: server.link,
      seed: [OUNCES_AND_POUNDS],
    });

    await act(async () => {
      await result.current.preview('pi-1', {
        unitId: 'u-lb',
        resolution: 'RECOUNT',
        quantity: 3,
        packageSize: { netWeight: 16, netWeightUnitId: 'u-oz' },
      });
    });

    expect(server.requestsFor(PantryItemUnitChangePreviewDocument)).toEqual([
      {
        input: {
          id: 'pi-1',
          trackingUnit: { id: 'u-lb' },
          resolution: 'RECOUNT',
          quantity: { value: 3, unit: { id: 'u-lb' } },
          packageSize: { value: 16, unit: { id: 'u-oz' } },
        },
      },
    ]);
  });
});

describe('a change', () => {
  it('is made at the version its preview read', async () => {
    const server = new EdgeServer().answers(ChangePantryItemUnitDocument, {
      changePantryItemUnit: { __typename: 'ChangePantryItemUnitPayload' },
    });

    await expect(changeOn(server)).resolves.toEqual({ status: 'changed' });
    expect(server.requestsFor(ChangePantryItemUnitDocument)).toEqual([
      {
        input: {
          id: 'pi-1',
          trackingUnit: { id: 'u-lb' },
          version: 3,
        },
        batchesFirst: 100,
      },
    ]);
  });

  it('shows at once in the confirmed figures when the connection drops, and is sent once back', async () => {
    const server = new EdgeServer()
      .answers(PantryItemUnitChangePreviewDocument, {
        pantryItemUnitChangePreview: {
          version: 1,
          fromUnit: { id: 'unit-oz' },
          toUnit: { id: 'unit-lb' },
          quantityAfter: { value: 2.5, unitId: 'unit-lb' },
          heldQuantityAfter: { value: 2.5, unitId: 'unit-lb' },
          batches: [],
          refusal: null,
          conflictingPantryItemId: null,
        },
      })
      .answers(ChangePantryItemUnitDocument, {
        changePantryItemUnit: { __typename: 'ChangePantryItemUnitPayload' },
      });
    const { result } = renderHookOnDevice(
      () => ({ ...usePantryUnitChange(), stack: usePantryItem('pi-1') }),
      {
        seed: [
          anAccount({ id: 'user-1' }),
          POUNDS,
          aPantry({
            id: 'p1',
            items: [
              aPantryItem({
                id: 'pi-1',
                quantity: 40,
                unit: { symbol: 'oz', type: 'WEIGHT' },
              }),
            ],
          }),
        ],
        link: server.link,
        realLinks: true,
      },
    );
    let previewed: PreviewOutcome | undefined;
    await act(async () => {
      previewed = await result.current.preview('pi-1', { unitId: 'unit-lb' });
    });
    if (previewed?.status !== 'ready') throw new Error('Not previewed');
    const { seen, preview } = previewed;
    act(() => {
      useStore.setState({ isOnline: false, apiReachable: null });
    });

    let made: ChangeOutcome | undefined;
    act(() => {
      void result.current
        .change('pi-1', { unitId: 'unit-lb' }, seen, preview)
        .then(outcome => {
          made = outcome;
        });
    });
    await act(async () => undefined);

    expect(made).toEqual({ status: 'changed' });
    expect(result.current.stack).toMatchObject({
      quantity: 2.5,
      unit: { id: 'unit-lb' },
    });
    expect(server.requestsFor(ChangePantryItemUnitDocument)).toEqual([]);

    act(() => {
      useStore.setState({ isOnline: true, apiReachable: true });
    });
    await queueDrained();

    expect(server.requestsFor(ChangePantryItemUnitDocument)).toEqual([
      {
        input: {
          id: 'pi-1',
          trackingUnit: { id: 'unit-lb' },
          version: 1,
        },
        batchesFirst: 100,
      },
    ]);
  });

  /**
   * Confirms stack pi-1's move from 40 oz to 2.5 lb, drops the connection,
   * and replays it on reconnecting to a server that calls it stale and holds
   * the stack as `held` now.
   */
  async function replayedStale(held: {
    quantity: { value: number };
    trackingUnit: { id: string };
  }) {
    const server = new EdgeServer()
      .answers(PantryItemUnitChangePreviewDocument, {
        pantryItemUnitChangePreview: {
          version: 1,
          fromUnit: { id: 'unit-oz' },
          toUnit: { id: 'unit-lb' },
          quantityAfter: { value: 2.5, unitId: 'unit-lb' },
          heldQuantityAfter: { value: 2.5, unitId: 'unit-lb' },
          batches: [],
          refusal: null,
          conflictingPantryItemId: null,
        },
      })
      .answers(ChangePantryItemUnitDocument, {
        changePantryItemUnit: {
          __typename: 'ConflictError',
          code: 'VERSION_CONFLICT',
        },
      })
      .answers(PantryItemForConflictDocument, {
        pantryItem: { id: 'pi-1', version: 2, ...held },
      });
    const { result } = renderHookOnDevice(
      () => ({ ...usePantryUnitChange(), ...useChangesNotSaved() }),
      {
        seed: [
          anAccount({ id: 'user-1' }),
          POUNDS,
          aPantry({
            id: 'p1',
            items: [
              aPantryItem({
                id: 'pi-1',
                quantity: 40,
                unit: { symbol: 'oz', type: 'WEIGHT' },
              }),
            ],
          }),
        ],
        link: server.link,
        realLinks: true,
      },
    );
    let previewed: PreviewOutcome | undefined;
    await act(async () => {
      previewed = await result.current.preview('pi-1', { unitId: 'unit-lb' });
    });
    if (previewed?.status !== 'ready') throw new Error('Not previewed');
    const { seen, preview } = previewed;
    act(() => {
      useStore.setState({ isOnline: false, apiReachable: null });
    });
    act(() => {
      void result.current.change('pi-1', { unitId: 'unit-lb' }, seen, preview);
    });
    await act(async () => undefined);

    act(() => {
      useStore.setState({ isOnline: true, apiReachable: true });
    });
    await queueDrained();

    expect(server.requestsFor(ChangePantryItemUnitDocument)).toHaveLength(1);
    expect(server.requestsFor(PantryItemForConflictDocument)).toEqual([
      { id: 'pi-1' },
    ]);
    return result.current.changes;
  }

  it('is kept as not saved where the stack moved on before it was sent', async () => {
    // Someone used some meanwhile: still ounces, and fewer of them.
    await expect(
      replayedStale({
        quantity: { value: 30 },
        trackingUnit: { id: 'unit-oz' },
      }),
    ).resolves.toEqual([expect.objectContaining({ reason: 'conflict' })]);
  });

  it('settles where the server already holds the change', async () => {
    await expect(
      replayedStale({
        quantity: { value: 2.5 },
        trackingUnit: { id: 'unit-lb' },
      }),
    ).resolves.toEqual([]);
  });

  it('sends nothing confirmed from the preview of another stack', async () => {
    const server = new EdgeServer();

    await expect(changeOn(server, 'pi-2')).resolves.toMatchObject({
      status: 'failed',
    });
    expect(server.requestsFor(ChangePantryItemUnitDocument)).toEqual([]);
  });

  it('reports a stack that moved on since the preview, to preview again', async () => {
    const server = new EdgeServer().answers(ChangePantryItemUnitDocument, {
      changePantryItemUnit: {
        __typename: 'ConflictError',
        code: 'VERSION_CONFLICT',
      },
    });

    await expect(changeOn(server)).resolves.toEqual({ status: 'conflict' });
  });

  it('names the refused input in its own copy', async () => {
    const server = new EdgeServer().answers(ChangePantryItemUnitDocument, {
      changePantryItemUnit: {
        __typename: 'ValidationError',
        code: 'VALIDATION_FAILED',
        message: 'raw server words',
        issues: [{ path: 'quantity' }],
      },
    });

    await expect(changeOn(server)).resolves.toEqual({
      status: 'failed',
      field: 'quantity',
      message: t('errors.field.quantity'),
    });
  });
});

describe('without an account', () => {
  /** The change to stack pi-1, and the stack as the phone shows it. */
  const onThePhone = (
    item: Omit<PantryItemSeed, 'id'>,
    beside: readonly PantryItemSeed[] = [],
  ) => {
    const server = new EdgeServer();
    const { result } = renderHookOnDevice(
      () => ({
        ...usePantryUnitChange(),
        stack: usePantryItem('pi-1'),
        batches: usePantryItemBatches('pi-1'),
      }),
      {
        seed: [
          aPantry({
            id: 'p1',
            items: [{ id: 'pi-1', ...item }, ...beside].map(aPantryItem),
          }),
          theKitchenUnits(),
          aDeviceProfile(),
        ],
        link: server.link,
        realLinks: true,
      },
    );
    return { result, server };
  };

  type OnThePhone = ReturnType<typeof onThePhone>;

  /** Previews `request`, then makes it as previewed; what the preview said. */
  const change = async (
    { result }: OnThePhone,
    request: Parameters<OnThePhone['result']['current']['preview']>[1],
  ) => {
    let outcome: PreviewOutcome | undefined;
    await act(async () => {
      outcome = await result.current.preview('pi-1', request);
    });
    if (outcome?.status !== 'ready') throw new Error('Not previewed');
    const { seen, preview } = outcome;
    await act(async () => {
      await result.current.change('pi-1', request, seen, preview);
    });
    return preview;
  };

  it('moves the amount and its minimum by the units’ factor, sending nothing', async () => {
    const phone = onThePhone({
      quantity: 1500,
      minQuantity: 500,
      unit: { symbol: 'g', type: 'WEIGHT' },
    });

    expect(phone.result.current.heldIn('pi-1', 'unit-kg')).toBe(1.5);
    await change(phone, { unitId: 'unit-kg' });

    expect(phone.result.current.stack).toMatchObject({
      quantity: 1.5,
      minQuantity: 0.5,
      unit: { id: 'unit-kg' },
    });
    expect(phone.server.received).toEqual([]);
  });

  it('restates each package with the stack', async () => {
    const phone = onThePhone({
      quantity: 1500,
      unit: { symbol: 'g', type: 'WEIGHT' },
      batches: [
        aPantryItemBatch({ id: 'b1', quantity: 500, expiresOn: '2027-01-01' }),
        aPantryItemBatch({ id: 'b2', quantity: 1000 }),
      ],
    });

    await change(phone, { unitId: 'unit-kg' });

    expect(phone.result.current.batches).toMatchObject([
      { id: 'b1', quantity: 0.5, expiresOn: '2027-01-01' },
      { id: 'b2', quantity: 1 },
    ]);
  });

  it('takes the amount held where no factor joins the units', async () => {
    const phone = onThePhone({ quantity: 3, unit: { symbol: 'pc' } });

    expect(phone.result.current.heldIn('pi-1', 'unit-g')).toBeNull();
    let asked: PreviewOutcome | undefined;
    await act(async () => {
      asked = await phone.result.current.preview('pi-1', { unitId: 'unit-g' });
    });
    expect(asked).toMatchObject({
      status: 'ready',
      preview: { method: null, quantityAfter: null },
    });

    await change(phone, {
      unitId: 'unit-g',
      resolution: 'RECOUNT',
      quantity: 450,
    });
    expect(phone.result.current.stack).toMatchObject({
      quantity: 450,
      unit: { id: 'unit-g' },
    });
  });

  it('refuses a unit another stack of the food is held in, whatever item each typed name made', async () => {
    const phone = onThePhone(
      {
        name: 'flour',
        item: { id: 'typed-1' },
        quantity: 3,
        unit: { symbol: 'cup' },
      },
      [
        {
          id: 'pi-2',
          name: 'Flour',
          item: { id: 'typed-2' },
          quantity: 1,
          unit: { symbol: 'kg' },
        },
      ],
    );

    let asked: PreviewOutcome | undefined;
    await act(async () => {
      asked = await phone.result.current.preview('pi-1', { unitId: 'unit-kg' });
    });

    expect(asked).toMatchObject({
      preview: { conflictingPantryItemId: 'pi-2' },
    });
  });

  it('shows pieces in dozens, and back in pieces', async () => {
    const phone = onThePhone({ quantity: 24, unit: { symbol: 'pc' } });

    expect(phone.result.current.heldIn('pi-1', 'unit-doz')).toBe(2);
    await change(phone, { unitId: 'unit-doz' });
    expect(phone.result.current.stack).toMatchObject({
      quantity: 24,
      displayAmount: { quantity: 2, unitId: 'unit-doz' },
    });

    await change(phone, { unitId: 'unit-pc' });
    expect(phone.result.current.stack).toMatchObject({
      displayAmount: { quantity: 24, unitId: 'unit-pc' },
    });
  });
});
