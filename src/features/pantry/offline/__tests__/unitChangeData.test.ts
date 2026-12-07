import { act } from '@testing-library/react-native';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type {
  ChangeOutcome,
  PreviewOutcome,
} from '#features/pantry/domain/unitChange';
import {
  ChangePantryItemUnitDocument,
  PreviewPantryItemUnitChangeDocument,
} from '#features/pantry/hooks/usePantryUnitChange.generated';
import { t } from '#i18n';
import { useStore } from '#store';
import { usePantryUnitChange } from '../unitChangeData';

/** Previews moving stack pi-1 into pounds, as the edit form asks. */
async function previewOn(
  server: EdgeServer,
): Promise<PreviewOutcome | undefined> {
  const { result } = renderHookOnDevice(() => usePantryUnitChange(), {
    link: server.link,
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
    link: server.answers(PreviewPantryItemUnitChangeDocument, {
      previewPantryItemUnitChange: { version: 3 },
    }).link,
  });
  let made: ChangeOutcome | undefined;
  await act(async () => {
    const outcome = await result.current.preview('pi-1', { unitId: 'u-lb' });
    if (outcome.status !== 'ready') throw new Error('Not previewed');
    made = await result.current.change(id, { unitId: 'u-lb' }, outcome.seen);
  });
  return made;
}

afterEach(() => {
  useStore.setState({ apiReachable: null });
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
      PreviewPantryItemUnitChangeDocument,
      {
        previewPantryItemUnitChange: {
          version: 3,
          quantityBefore: 2,
          quantityAfter: 1.1,
          refusal: {
            code: 'UNIT_CHANGE_NEEDS_RESOLUTION',
            field: 'resolution',
          },
        },
      },
    );

    const outcome = await previewOn(server);

    expect(server.requestsFor(PreviewPantryItemUnitChangeDocument)).toEqual([
      { input: { id: 'pi-1', unitId: 'u-lb' } },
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
});

describe('a change', () => {
  it('is made at the version its preview read', async () => {
    const server = new EdgeServer().answers(ChangePantryItemUnitDocument, {
      changePantryItemUnit: { __typename: 'ChangePantryItemUnitPayload' },
    });

    await expect(changeOn(server)).resolves.toEqual({ status: 'changed' });
    expect(server.requestsFor(ChangePantryItemUnitDocument)).toEqual([
      { input: { id: 'pi-1', unitId: 'u-lb', version: 3 } },
    ]);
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
