import {
  handleQueueFailure,
  registerQueueFailureHandler,
  setChangesNotSavedOpener,
} from '../queueFailureHandler';
import { queueManager } from '../queueManager';
import { feedEngine } from '#apollo/feed/feedEngine';
import { safeEvict } from '#apollo/utils/cacheUpdaters';
import { toastService } from '#services/toastService';
import { t } from '#i18n';
import { queueStore } from '../queueStore';
import type { FailedMutationInfo } from '../types';
import { classifyError } from '../queueErrorPolicy';
import { subjectTypeOf } from '../queuedSubject';
import { CombinedGraphQLErrors } from '@apollo/client/errors';
import { TopLevelErrorCode } from '#graphql/generated/schemaTypes';
import type { ApolloClient } from '@apollo/client';
import type { LocalWriteTable } from '#apollo/pendingWrites/types';
import { registerApolloClient } from '#apollo/clientRegistry';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { UpdatePantryItemDocument } from '#features/pantry/graphql/pantry.generated';
import { CreateReceiptCheckInDocument } from '#features/receipts/hooks/useReceiptCheckIn.generated';
import { UpdateShoppingListItemDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { UpdateMealPlanItemDocument } from '#features/mealPlan/graphql/mealPlan.generated';
import { makeQueuedMutation } from '#/test-utils/queuedMutation';

const client = {
  cache: {},
  refetchQueries: jest.fn(() => Promise.resolve([])),
} as unknown as jest.Mocked<ApolloClient>;
registerApolloClient(client);
jest.mock('#services/errorService', () => ({
  errorService: { reportError: jest.fn() },
}));
jest.mock('#features/receipts/offline/receiptCheckIn', () => ({
  ...jest.requireActual('#features/receipts/offline/receiptCheckIn'),
  restoreReceiptCheckInListLines: jest.fn(),
  withdrawReceiptCheckIn: jest.fn(),
}));
// These factories are called at MODULE scope by the pantry and home cache
// updaters, which `queueManager` reaches through `queueReplayReconcilers`. A
// factory omitting one makes this suite fail to LOAD, not fail an assertion —
// so each returns a jest.fn() rather than being left undefined.
jest.mock('#apollo/utils/cacheUpdaters', () => ({
  // Real for what this suite does not assert on, so an updater a module in the
  // queue's import graph builds at load exists.
  ...jest.requireActual('#apollo/utils/cacheUpdaters'),
  safeEvict: jest.fn(),
  createAddToParentConnectionUpdater: jest.fn(() => jest.fn()),
  createRemoveFromParentConnectionUpdater: jest.fn(() => jest.fn()),
  createAddToQueryConnectionUpdater: jest.fn(() => jest.fn()),
  createRemoveFromQueryConnectionUpdater: jest.fn(() => jest.fn()),
  createAddToMeConnectionUpdater: jest.fn(() => jest.fn()),
  createRemoveFromMeConnectionUpdater: jest.fn(() => jest.fn()),
}));
jest.mock('#entities/shoppingList/purchase', () => ({
  writePurchaseInfo: jest.fn(),
}));
const mockRefuse = jest.fn();
jest.mock('#apollo/pendingWrites/pendingWrites', () => ({
  pendingWritesOf: () => ({
    refuse: mockRefuse,
    keepsRefusal: (operationName: string) => {
      const { LOCAL_WRITES } = jest.requireActual<{
        LOCAL_WRITES: LocalWriteTable;
      }>('#apollo/pendingWrites/localWriteRegistry');
      return LOCAL_WRITES[operationName]?.recoverable !== false;
    },
  }),
}));
jest.mock('../queueStore', () => ({
  queueStore: {
    removeMutation: jest.fn(),
    markRefused: jest.fn(),
    getMutation: jest.fn(() => null),
    // No signed-in queue, so nothing is pending and the reread runs.
    getCurrentUserId: jest.fn(() => null),
    getQueueStats: jest.fn(() => ({
      total: 0,
      pending: 0,
      processing: 0,
      failed: 0,
      authErrors: 0,
    })),
  },
}));

const failure = (
  overrides: Partial<FailedMutationInfo> = {},
): FailedMutationInfo => ({
  mutationId: 'q1',
  operationName: operationNameOf(UpdatePantryItemDocument),
  entityType: 'PantryItem',
  entityId: 'item-1',
  subjectType: 'PantryItem',
  variables: {},
  error: {
    type: 'server',
    message: 'UpdatePantryItem rejected: ValidationError on field quantity',
    code: 'VALIDATION_ERROR',
    timestamp: 0,
    retryable: false,
  },
  ...overrides,
});

beforeEach(jest.clearAllMocks);

describe('queue failure handler', () => {
  it('is registered with the queue', () => {
    const spy = jest.spyOn(queueManager, 'setFailureHandler');
    registerQueueFailureHandler();
    // The whole defect was that nothing ever called this: the queue invoked a
    // handler that was always null, so a rejected local change stayed on screen.
    expect(spy).toHaveBeenCalledWith(handleQueueFailure);
    spy.mockRestore();
  });

  it.each([
    ['a replay pass', 'replay', 1],
    ['a pull, which already holds what the writes changed,', 'pull', 0],
  ] as const)(
    'catches the change feed up once %s drains the queue',
    (_by, by, catchUps) => {
      const spy = jest.spyOn(queueManager, 'setDrainedHandler');
      registerQueueFailureHandler();
      const [[drained]] = spy.mock.calls as [
        Parameters<typeof queueManager.setDrainedHandler>,
      ];
      spy.mockRestore();
      const catchUp = jest.spyOn(feedEngine, 'catchUp');

      drained(by);

      expect(catchUp).toHaveBeenCalledTimes(catchUps);
      catchUp.mockRestore();
    },
  );

  describe('a removal the queue kept because its entry merged', () => {
    const registeredNotice = () => {
      const spy = jest.spyOn(queueManager, 'setRemovalKeptHandler');
      registerQueueFailureHandler();
      const [[notice]] = spy.mock.calls as [[(type: string | null) => void]];
      spy.mockRestore();
      return notice;
    };

    it('is told to the person, naming the entry that stays', () => {
      registeredNotice()('ShoppingListItem');

      expect(toastService.info).toHaveBeenCalledWith(
        t('errors.queuedRemovalKeptResource', {
          resource: t('errors.resourceNames.ShoppingListItem'),
        }),
      );
      expect(toastService.error).not.toHaveBeenCalled();
    });

    it('is told without a name when the entry has none', () => {
      const notice = registeredNotice();
      notice(null);
      notice('NoSuchEntity');

      expect(toastService.info).toHaveBeenNthCalledWith(
        1,
        t('errors.queuedRemovalKept'),
      );
      expect(toastService.info).toHaveBeenNthCalledWith(
        2,
        t('errors.queuedRemovalKept'),
      );
    });
  });

  describe('a write with a local write', () => {
    const withLocalWrite = () =>
      failure({
        operationName: operationNameOf(CreateReceiptCheckInDocument),
        pendingWriteId: 'write-1',
      });

    it('drops its layer, and evicts nothing', () => {
      handleQueueFailure(withLocalWrite());

      expect(mockRefuse).toHaveBeenCalledWith('write-1');
      expect(safeEvict).not.toHaveBeenCalled();
    });

    it('still tells the person and leaves the queue', () => {
      handleQueueFailure(withLocalWrite());

      expect(toastService.error).toHaveBeenCalledTimes(1);
      expect(queueStore.removeMutation).toHaveBeenCalledWith('q1');
    });

    it('stays out of the list when its lines go back to the receipt', () => {
      setChangesNotSavedOpener(jest.fn());

      handleQueueFailure(withLocalWrite());

      expect(queueStore.markRefused).not.toHaveBeenCalled();
      expect(toastService.error).toHaveBeenCalledWith(
        expect.any(String),
        undefined,
      );
    });
  });

  it('withdraws the locally-applied change from the cache', () => {
    handleQueueFailure(failure());
    expect(safeEvict).toHaveBeenCalledWith(
      expect.anything(),
      'PantryItem',
      'item-1',
    );
  });

  it('shows the app’s own words, never the server’s', () => {
    handleQueueFailure(failure());
    const [message] = (toastService.error as jest.Mock).mock.calls[0];
    expect(message).not.toContain('UpdatePantryItem');
    expect(message).not.toContain('ValidationError');
    expect(message).not.toContain('VALIDATION_ERROR');
  });

  describe('naming what was not saved', () => {
    const toldAfter = (overrides: Partial<FailedMutationInfo>) => {
      handleQueueFailure(failure(overrides));
      const [message] = (toastService.error as jest.Mock).mock.calls[0];
      return message;
    };

    it('names the entity a refused change was to', () => {
      expect(toldAfter({})).toBe(
        t('errors.queuedChangeKeptResource', {
          resource: t('errors.resourceNames.PantryItem'),
        }),
      );
    });

    // A removal evicts its row, and a stored edit can outlive its row's cache.
    it("names it from the write's input when the cache does not hold the row", () => {
      const message = toldAfter({
        operationName: operationNameOf(UpdateMealPlanItemDocument),
        entityType: null,
        entityId: 'meal-1',
        subjectType: subjectTypeOf({ mutation: UpdateMealPlanItemDocument }),
      });

      expect(message).toBe(
        t('errors.queuedChangeKeptResource', {
          resource: t('errors.resourceNames.MealPlanItem'),
        }),
      );
      expect(message).toContain('meal plan item');
    });

    // As the list of changes not saved names it: a stock check by its stacks.
    it('names the row itself where the change says what it was to', () => {
      jest.mocked(queueStore.getMutation).mockReturnValueOnce(
        makeQueuedMutation({
          pendingWrite: {
            id: 'write-1',
            inputs: { rows: [{ pantryItemId: 'eggs', itemName: 'Eggs' }] },
          },
        }),
      );

      expect(
        toldAfter({
          error: {
            type: 'conflict',
            message: 'Version conflict',
            code: 'VERSION_CONFLICT',
            timestamp: 0,
            retryable: false,
          },
        }),
      ).toBe(t('errors.queuedClashKeptNamed', { name: 'Eggs' }));
    });

    it.each([null, 'NoSuchEntity'])(
      'says a change was not saved when nothing names it (%s)',
      subjectType => {
        expect(toldAfter({ entityType: null, subjectType })).toBe(
          t('errors.queuedChangeKept'),
        );
      },
    );
  });

  // "Someone got there first" is a different thing for the user to know than
  // "this failed", and the resource map already names the entity.
  it('names the entity when a newer change overwrote this one', () => {
    handleQueueFailure(
      failure({
        error: {
          type: 'conflict',
          message: 'Version conflict',
          code: 'VERSION_CONFLICT',
          timestamp: 0,
          retryable: false,
        },
      }),
    );

    const [message] = (toastService.error as jest.Mock).mock.calls[0];
    expect(message).toContain('pantry item');
    expect(message).not.toBe(t('errors.queuedChangeKept'));
    expect(safeEvict).toHaveBeenCalledWith(
      expect.anything(),
      'PantryItem',
      'item-1',
    );
  });

  it('falls back to the generic overwrite copy with no entity', () => {
    handleQueueFailure(
      failure({
        entityType: null,
        entityId: null,
        subjectType: null,
        error: {
          type: 'conflict',
          message: 'Version conflict',
          code: 'VERSION_CONFLICT',
          timestamp: 0,
          retryable: false,
        },
      }),
    );

    const [message] = (toastService.error as jest.Mock).mock.calls[0];
    expect(message).toBe(t('errors.queuedClashKept'));
  });

  it('gives a VERSION_CONFLICT refusal the overwrite copy', () => {
    const error = classifyError(
      new CombinedGraphQLErrors({
        errors: [
          {
            message: 'Resource was modified by another request',
            extensions: { code: TopLevelErrorCode.VersionConflict },
          },
        ],
      }),
    );

    handleQueueFailure(
      failure({ entityType: null, entityId: null, subjectType: null, error }),
    );

    const [message] = (toastService.error as jest.Mock).mock.calls[0];
    expect(message).toBe(t('errors.queuedClashKept'));
  });

  it('still tells the person when the entity cannot be identified', () => {
    // An operation with no single entity, or one already evicted. Nothing to
    // withdraw, but silence would leave them believing the change stuck.
    handleQueueFailure(failure({ entityType: null, entityId: null }));

    expect(safeEvict).not.toHaveBeenCalled();
    expect(toastService.error).toHaveBeenCalledTimes(1);
  });
});

describe('queue failure handler — what is kept and sole ownership', () => {
  it('keeps a refused change for the person', () => {
    const refused = failure({ mutationId: 'q-42' });
    handleQueueFailure(refused);

    expect(queueStore.markRefused).toHaveBeenCalledWith('q-42', refused.error, {
      resource: 'PantryItem',
    });
    expect(queueStore.removeMutation).not.toHaveBeenCalled();
  });

  it('keeps a refused add, whose row leaves the screen', () => {
    handleQueueFailure(
      failure({
        mutationId: 'q-44',
        operationName: operationNameOf(UpdateShoppingListItemDocument),
        pendingWriteId: 'write-44',
      }),
    );

    expect(mockRefuse).toHaveBeenCalledWith('write-44');
    expect(queueStore.markRefused).toHaveBeenCalledWith(
      'q-44',
      expect.anything(),
      expect.anything(),
    );
  });

  it('keeps a change even when the entity cannot be identified', () => {
    handleQueueFailure(
      failure({
        mutationId: 'q-43',
        entityType: undefined,
        entityId: undefined,
      }),
    );
    expect(safeEvict).not.toHaveBeenCalled();
    expect(queueStore.markRefused).toHaveBeenCalledWith(
      'q-43',
      expect.anything(),
      expect.anything(),
    );
  });

  it('is the only thing in the app that registers a failure handler', () => {
    // `setFailureHandler` is last-write-wins. A second registration at module
    // scope in App.tsx loses silently: effects run after imports, so this module
    // always wins and App.tsx's handler reads as live while being dead. One
    // owner, asserted.
    const { execSync } = require('child_process');
    const hits = execSync(
      "grep -rn '\\.setFailureHandler(' src App.tsx --include='*.ts' --include='*.tsx' " +
        "| grep -v '__tests__' || true",
      { encoding: 'utf8' },
    )
      .split('\n')
      .filter(Boolean);

    expect(hits).toHaveLength(1);
    expect(hits[0]).toContain('queueFailureHandler.ts');
  });
});

describe('queue failure handler — a withdrawn row is read back', () => {
  const settle = () => new Promise(resolve => setImmediate(resolve));
  let whenIdle: jest.SpyInstance;

  beforeEach(() => {
    whenIdle = jest.spyOn(queueManager, 'whenIdle').mockResolvedValue();
  });
  afterEach(() => whenIdle.mockRestore());

  it('re-reads once the drain settles, so a refused update shows the server value', async () => {
    // The evict drops the refused local value; without a read the row the
    // server still holds is missing from its list until an unrelated refetch.
    handleQueueFailure(
      failure({
        operationName: operationNameOf(UpdateShoppingListItemDocument),
        entityType: 'ShoppingListItem',
        entityId: 'sli-1',
      }),
    );
    expect(client.refetchQueries).not.toHaveBeenCalled();

    await settle();

    expect(whenIdle).toHaveBeenCalled();
    expect(client.refetchQueries).toHaveBeenCalledWith({ include: 'active' });
  });

  it('re-reads once for every withdrawal in the same pass', async () => {
    handleQueueFailure(failure({ mutationId: 'q-a' }));
    handleQueueFailure(failure({ mutationId: 'q-b' }));

    await settle();

    expect(client.refetchQueries).toHaveBeenCalledTimes(1);
  });
});
