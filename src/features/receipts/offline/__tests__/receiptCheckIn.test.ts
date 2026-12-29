import { InMemoryCache } from '@apollo/client';
import { useReceiptDraftStore } from '../../store/receiptDraftStore';
import { seedDraft } from '../../__tests__/helpers/receiptFixtures';
import { forgetReceipt } from '../forgetReceipt';
import {
  reconcileReceiptCheckInReplay,
  refuseReceiptCheckIn,
  settleConvergedReceiptCheckIn,
} from '../receiptCheckIn';

jest.mock('../forgetReceipt');

const cache = new InMemoryCache();

/** The purchase id the saved receipt minted for its line `index`. */
const purchaseOf = (index: number) =>
  useReceiptDraftStore.getState().draft?.checkIn?.lines[index]?.purchaseId;

const sentInput = () => ({
  id: 'checkin-1',
  pantryId: 'pantry-1',
  lines: [
    { purchaseId: purchaseOf(0), pantryItemId: 'pi-0' },
    {
      purchaseId: purchaseOf(1),
      pantryItemId: 'pi-1',
      shoppingListItemId: 'line-eggs',
    },
    { purchaseId: purchaseOf(2), pantryItemId: 'pi-2' },
    { purchaseId: purchaseOf(3) },
  ],
});

beforeEach(() => {
  jest.clearAllMocks();
});

describe('a queued check-in', () => {
  const data = {
    createReceiptCheckIn: {
      __typename: 'CreateReceiptCheckInPayload',
      results: [
        { index: 0, didSucceed: true, pantryItem: { id: 'held-stack' } },
        {
          index: 2,
          didSucceed: false,
          failure: {
            code: 'VALIDATION_FAILED',
            issues: [
              { path: 'lines[2].totalPrice', message: 'Must be positive' },
            ],
          },
          pantryItem: null,
        },
      ],
    },
  };

  beforeEach(() => {
    useReceiptDraftStore.setState({ draft: null });
    seedDraft();
    useReceiptDraftStore.getState().ensureCheckInIds([0, 1, 2, 3]);
  });

  const queuedInput = () => ({
    ...sentInput(),
    id: useReceiptDraftStore.getState().draft?.checkIn?.ids[0],
  });

  it('moves the writes behind it to a merged stack', () => {
    const adopt = jest.fn();
    reconcileReceiptCheckInReplay(cache, { input: queuedInput() }, data, adopt);

    expect(adopt).toHaveBeenCalledTimes(1);
    expect(adopt).toHaveBeenCalledWith({
      mintedId: 'pi-0',
      survivingId: 'held-stack',
      version: undefined,
    });
  });

  it('tells the saved receipt which lines landed', () => {
    reconcileReceiptCheckInReplay(cache, { input: queuedInput() }, data);

    const draft = useReceiptDraftStore.getState().draft;
    expect(draft?.added).toEqual([0]);
    expect(draft?.failed).toEqual({ 2: 'VALIDATION_FAILED' });
    expect(draft?.failedOn).toEqual({ 2: 'totalPrice' });
    expect(draft?.checkIn?.state).toBe('idle');
  });

  it('settles the receipt lines it sent, not their places in the send', () => {
    useReceiptDraftStore.getState().ensureCheckInIds([7, 9]);
    const lines = [3, 7, 9].map(index => ({
      purchaseId: purchaseOf(index),
      pantryItemId: `pi-${index}`,
    }));

    reconcileReceiptCheckInReplay(
      cache,
      { input: { ...queuedInput(), lines } },
      {
        createReceiptCheckIn: {
          __typename: 'CreateReceiptCheckInPayload',
          results: [
            { index: 0, didSucceed: true, pantryItem: { id: 'pi-3' } },
            {
              index: 1,
              didSucceed: false,
              failure: { code: 'VALIDATION_FAILED' },
            },
            { index: 2, didSucceed: true, pantryItem: { id: 'pi-9' } },
          ],
        },
      },
    );

    const draft = useReceiptDraftStore.getState().draft;
    expect(draft?.added).toEqual([3, 9]);
    expect(draft?.failed).toEqual({ 7: 'VALIDATION_FAILED' });
  });

  it('ends a receipt whose review closed, and forgets its lookups', () => {
    useReceiptDraftStore.setState({ draft: null });
    seedDraft({ parseId: 'parse-1' });
    const store = useReceiptDraftStore.getState();
    store.ensureCheckInIds([0]);
    store.setCheckInState('queued');
    store.closeReceipt();

    reconcileReceiptCheckInReplay(
      cache,
      { input: { ...queuedInput(), lines: [queuedInput().lines[0]] } },
      {
        createReceiptCheckIn: {
          __typename: 'CreateReceiptCheckInPayload',
          results: [{ index: 0, didSucceed: true, pantryItem: { id: 'pi-0' } }],
        },
      },
    );

    expect(useReceiptDraftStore.getState().draft).toBeNull();
    expect(forgetReceipt).toHaveBeenCalledWith(cache, 'parse-1');
  });

  it('leaves a newer receipt alone', () => {
    reconcileReceiptCheckInReplay(
      cache,
      { input: { ...sentInput(), id: 'an-older-check-in' } },
      data,
    );

    expect(useReceiptDraftStore.getState().draft?.added).toBeUndefined();
  });

  it('puts the lines of a check-in refused for good back as failed, on its own receipt', () => {
    const picked = { id: 'store-1', name: 'Kroger' };
    useReceiptDraftStore.getState().chooseStore(picked);
    useReceiptDraftStore.getState().markAdded([0, 1, 2, 3]);
    useReceiptDraftStore.getState().setCheckInState('queued');

    refuseReceiptCheckIn({ variables: { input: queuedInput() } });
    const once = useReceiptDraftStore.getState().draft;
    refuseReceiptCheckIn({ variables: { input: queuedInput() } });

    expect(once?.added).toEqual([]);
    expect(once?.failed).toEqual({ 0: null, 1: null, 2: null, 3: null });
    expect(once?.checkIn?.state).toBe('idle');
    expect(useReceiptDraftStore.getState().draft).toEqual(once);
    expect(forgetReceipt).not.toHaveBeenCalled();

    // Only the store it was refused on goes: another field's refusal, or a
    // store picked since, leaves the pick.
    const pickAfter = (storeId: string, field?: string) => {
      refuseReceiptCheckIn({
        variables: { input: { ...queuedInput(), storeId } },
        field,
      });
      return useReceiptDraftStore.getState().draft?.store;
    };
    expect(pickAfter('store-1', 'purchasedOn')).toEqual(picked);
    expect(pickAfter('store-before', 'storeId')).toEqual(picked);
    expect(pickAfter('store-1', 'storeId')).toBeUndefined();
  });

  it('leaves a receipt holding another check-in alone when one is refused for good', () => {
    useReceiptDraftStore.getState().markAdded([0]);
    useReceiptDraftStore.getState().setCheckInState('sending');
    const before = useReceiptDraftStore.getState().draft;

    refuseReceiptCheckIn({
      variables: { input: { ...sentInput(), id: 'an-older-check-in' } },
    });

    expect(useReceiptDraftStore.getState().draft).toEqual(before);
  });
});

// An earlier send recorded it, and its answer naming each line was lost.
describe('a queued check-in an earlier send recorded', () => {
  beforeEach(() => {
    useReceiptDraftStore.setState({ draft: null });
    seedDraft();
    useReceiptDraftStore.getState().ensureCheckInIds([0, 1, 2, 3]);
    useReceiptDraftStore.getState().setCheckInState('queued');
  });

  const sent = () => ({
    ...sentInput(),
    id: useReceiptDraftStore.getState().draft?.checkIn?.ids[0],
  });

  it('settles every line it sent as added', () => {
    settleConvergedReceiptCheckIn(cache, { input: sent() }, undefined);

    const draft = useReceiptDraftStore.getState().draft;
    expect(draft?.added).toEqual([0, 1, 2, 3]);
    expect(draft?.checkIn?.state).toBe('idle');
  });

  it('forgets a closed receipt it leaves nothing to fix on', () => {
    useReceiptDraftStore.getState().closeReceipt();

    settleConvergedReceiptCheckIn(cache, { input: sent() }, undefined);

    expect(useReceiptDraftStore.getState().draft).toBeNull();
    expect(forgetReceipt).toHaveBeenCalled();
  });
});
