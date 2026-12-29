import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
  type PantryItemBatchSeed,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { addDaysToKey } from '#domain/dateKey';
import type { ExpiryKind } from '#domain/expiry';
import { usePantryItemBatches } from '#entities/pantryItem/pantryItemData';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { translateIn } from '#i18n';
import { todayKey } from '#utils/dateUtils';
import { BatchListItem } from '../BatchListItem';

const t = translateIn('pantry');

type RowProps = Omit<React.ComponentProps<typeof BatchListItem>, 'batch'>;

/** The row as its section renders it: over the batch the device holds. */
function HeldBatch(props: RowProps) {
  const [batch] = usePantryItemBatches('pi1');
  return batch ? <BatchListItem batch={batch} {...props} /> : null;
}

/** Batch `b1` of stack `pi1`, held on the device. */
const held = (
  batch: Omit<PantryItemBatchSeed, 'id'> = {},
  stack: Omit<PantryItemSeed, 'id' | 'batches'> = {},
) =>
  aPantry({
    id: 'p1',
    items: [
      aPantryItem({
        id: 'pi1',
        ...stack,
        batches: [aPantryItemBatch({ id: 'b1', ...batch })],
      }),
    ],
  });

const openChoices = () =>
  fireEvent.press(screen.getByTestId(pantryTestIDs.batchMenu('b1')));

/** Opens the part's own menu and takes a choice from it. */
const choose = (label: string) => {
  openChoices();
  fireEvent.press(screen.getByText(label));
};

describe('BatchListItem', () => {
  // IN-06: a shelf-life estimate says so; a date stated on a label does not.
  it.each<[ExpiryKind, boolean]>([
    ['PERISHABLE_ESTIMATE', true],
    ['LONG_LIFE_ESTIMATE', true],
    ['LABEL', false],
  ])('marks a %s date as estimated: %s', (expiryKind, estimated) => {
    renderOnDevice(<HeldBatch />, {
      seed: [held({ expiresOn: '2099-01-10', expiryKind })],
    });

    expect(screen.queryByText(/^≈ /) !== null).toBe(estimated);
  });

  it('says about when a guess close to its date runs out', () => {
    renderOnDevice(<HeldBatch />, {
      seed: [
        held({
          expiresOn: addDaysToKey(todayKey(), 6),
          expiryKind: 'PERISHABLE_ESTIMATE',
        }),
      ],
    });

    expect(screen.getByText('May expire soon ≈ 6 days')).toBeTruthy();
  });

  it('asks for a check, never "expired", on a passed long-life estimate', () => {
    renderOnDevice(<HeldBatch />, {
      seed: [
        held({ expiresOn: '2020-01-10', expiryKind: 'LONG_LIFE_ESTIMATE' }),
      ],
    });

    expect(screen.getByText(t('labels.expiryDueCheck'))).toBeTruthy();
    expect(screen.queryByText(/expired/i)).toBeNull();
  });

  it('renders a fractional batch quantity as a cooking fraction', () => {
    renderOnDevice(<HeldBatch />, {
      seed: [held({ quantity: 1.25 }, { unit: { symbol: 'cup' } })],
    });

    expect(screen.getByText('1 1/4 cups')).toBeTruthy();
  });

  describe('where a part came from', () => {
    const PURCHASE = {
      quantity: 2,
      purchasedOn: '2026-11-27T00:00:00Z',
      totalPrice: { amount: 6.98, currencyCode: 'USD' },
      totalCost: { amount: 3.49, currencyCode: 'USD' },
      storeName: 'Corner Market',
    };
    const bought = held(PURCHASE);

    it.each<[string, PantryItemBatchSeed['status'], string]>([
      ['what is left of it cost', 'ACTIVE', '$3.49'],
      ['what it cost, once used up', 'DEPLETED', '$6.98'],
    ])('says the day it was bought, %s and where', (_, status, cost) => {
      renderOnDevice(<HeldBatch />, {
        seed: [anAccount({ pricesOn: true }), held({ ...PURCHASE, status })],
      });

      expect(
        screen.getByText(`Bought Nov 27, 2026 · ${cost} · Corner Market`),
      ).toBeTruthy();
    });

    it('leaves the price out with budget & prices off', () => {
      renderOnDevice(<HeldBatch />, {
        seed: [anAccount({ pricesOn: false }), bought],
      });

      expect(
        screen.getByText('Bought Nov 27, 2026 · Corner Market'),
      ).toBeTruthy();
      expect(screen.getByText('2 pc')).toBeTruthy();
    });

    // The server gives found stock its stack's worth, and the count's reason.
    it('says the day stock a count found was added, never as bought', () => {
      renderOnDevice(<HeldBatch />, {
        seed: [
          anAccount({ pricesOn: true }),
          held({
            createdAt: '2026-12-28T12:00:00Z',
            totalCost: { amount: 6.98, currencyCode: 'USD' },
            notes: 'Count',
          }),
        ],
      });

      expect(screen.getByText('Added Dec 28, 2026')).toBeTruthy();
      expect(screen.queryByText(/6\.98|Bought|Count/)).toBeNull();
    });
  });

  // The stack's packages hold 16 oz unless said; this jar is a 22 oz one.
  it("shows the batch's own package size", () => {
    renderOnDevice(<HeldBatch />, {
      seed: [
        held(
          { netWeight: 22 },
          { netWeight: 16, netWeightUnit: { symbol: 'oz' } },
        ),
      ],
    });

    expect(screen.getByText('Package: 22 oz')).toBeTruthy();
  });

  it('counts a part-used package as the part that is left', () => {
    renderOnDevice(<HeldBatch />, {
      seed: [
        held(
          { quantity: 2, netWeight: 16, remainingNetWeight: 24 },
          {
            unit: { symbol: 'jar' },
            netWeight: 16,
            netWeightUnit: { symbol: 'oz', type: 'WEIGHT' },
          },
        ),
      ],
    });

    expect(screen.getByText('1 1/2 jars')).toBeTruthy();
  });

  it('runs a job on this part alone', () => {
    const onUse = jest.fn();
    const onCorrectSize = jest.fn();
    const onWaste = jest.fn();
    renderOnDevice(
      <HeldBatch
        onUse={onUse}
        onCorrectSize={onCorrectSize}
        onWaste={onWaste}
      />,
      { seed: [held({ quantity: 2, netWeight: 32 })] },
    );

    choose('Use from this one');
    choose('Correct the size');
    choose('Throw this one out');

    expect(onUse).toHaveBeenCalledWith('b1');
    expect(onCorrectSize).toHaveBeenCalledWith('b1');
    expect(onWaste).toHaveBeenCalledWith('b1');
  });

  it.each<[string, Omit<PantryItemBatchSeed, 'id'>, string | null, boolean]>([
    ['nobody opened', {}, null, true],
    ['part used on a day nobody said', { isOpened: true }, 'Part used', true],
    [
      'opened on a known day',
      { isOpened: true, openedAt: '2026-12-20T12:00:00.000Z' },
      'Opened Dec 20, 2026',
      false,
    ],
  ])(
    'offers "Opened today" until the day is known, on a package %s',
    (_case, batch, says, offered) => {
      const onOpen = jest.fn();
      renderOnDevice(<HeldBatch onOpen={onOpen} onWaste={jest.fn()} />, {
        seed: [held(batch)],
      });

      expect(
        screen.queryByText(/^(Part used|Opened)/)?.props.children ?? null,
      ).toEqual(says === null ? null : expect.arrayContaining([says]));

      openChoices();
      expect(screen.queryByText('Opened today') !== null).toBe(offered);
    },
  );

  // A case with no size yet still has to be able to say it holds 10 cans.
  it('offers a correction on a counted stack', () => {
    renderOnDevice(<HeldBatch onCorrectSize={jest.fn()} />, {
      seed: [held({}, { unit: { symbol: 'case' } })],
    });

    openChoices();
    expect(screen.getByText('Correct the size')).toBeTruthy();
  });

  it('offers no correction on a measured stack', () => {
    renderOnDevice(
      <HeldBatch onCorrectSize={jest.fn()} onWaste={jest.fn()} />,
      { seed: [held({}, { unit: { symbol: 'mL', type: 'VOLUME' } })] },
    );

    openChoices();
    expect(screen.queryByText('Correct the size')).toBeNull();
  });

  it('rounds a batch quantity no fraction fits to three decimals', () => {
    renderOnDevice(<HeldBatch />, {
      seed: [
        held(
          { quantity: 177.4412 },
          { unit: { symbol: 'mL', type: 'VOLUME' } },
        ),
      ],
    });

    expect(screen.getByText('177.441 mL')).toBeTruthy();
  });

  describe('on a stack of pieces shown in dozens', () => {
    const eggs = (quantity: number) =>
      held(
        { quantity },
        {
          unit: { symbol: 'pc' },
          displayUnit: {
            symbol: 'doz',
            of: 'pc',
            factor: 12,
            fractions: [1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4],
          },
        },
      );

    it('shows a whole dozen or a common fraction of one in dozens', () => {
      renderOnDevice(<HeldBatch />, { seed: [eggs(18)] });

      expect(screen.getByText('1 1/2 doz')).toBeTruthy();
    });

    it('shows any other count in pieces, never a decimal of a dozen', () => {
      renderOnDevice(<HeldBatch />, { seed: [eggs(11)] });

      expect(screen.getByText('11 pc')).toBeTruthy();
    });
  });

  // A can of Unmeat tuna: 180 g as stored; the API reads its label's "6.35 oz".
  it('shows the package size in the reader’s unit system', () => {
    renderOnDevice(<HeldBatch />, {
      seed: [
        anAccount({ readsIn: 'IMPERIAL' }),
        held(
          {
            netWeight: 180,
            packageSize: {
              value: 180,
              unit: 'g',
              type: 'WEIGHT',
              imperial: { value: 6.35, unit: 'oz' },
            },
          },
          { netWeight: 180, netWeightUnit: { symbol: 'g', type: 'WEIGHT' } },
        ),
      ],
    });

    expect(screen.getByText('Package: 6.35 oz')).toBeTruthy();
  });
});
