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

  describe('what a batch cost', () => {
    const priced = held({
      quantity: 2,
      costPerUnit: { amount: 1.25, currencyCode: 'USD' },
    });

    it('shows the cost per unit with budget & prices on', () => {
      renderOnDevice(<HeldBatch />, {
        seed: [anAccount({ pricesOn: true }), priced],
      });

      expect(screen.getByText('$1.25/unit')).toBeTruthy();
    });

    it('shows no cost with budget & prices off, and still the batch', () => {
      renderOnDevice(<HeldBatch />, {
        seed: [anAccount({ pricesOn: false }), priced],
      });

      expect(screen.queryByText(/1\.25/)).toBeNull();
      expect(screen.getByText('2 pc')).toBeTruthy();
    });
  });

  it('names the store a batch was bought at', () => {
    renderOnDevice(<HeldBatch />, {
      seed: [held({ storeName: 'Corner Market' })],
    });

    expect(screen.getByText('Corner Market')).toBeTruthy();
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

  it('offers a use from this batch alone', () => {
    const onUse = jest.fn();
    renderOnDevice(<HeldBatch onUse={onUse} />, {
      seed: [held({ quantity: 2 })],
    });

    fireEvent.press(screen.getByLabelText(t('a11y.useFromBatch')));

    expect(onUse).toHaveBeenCalledWith('b1');
  });

  it.each<[string, Omit<PantryItemBatchSeed, 'id'>, boolean]>([
    ['a closed batch', {}, true],
    ['one left part-used on a day nobody said', { isOpened: true }, true],
    [
      'one opened on a known day',
      { isOpened: true, openedAt: '2026-12-01T12:00:00.000Z' },
      false,
    ],
  ])(
    'offers to mark a batch opened until its day is known: %s',
    (_case, batch, offered) => {
      renderOnDevice(<HeldBatch onOpen={jest.fn()} />, { seed: [held(batch)] });

      expect(screen.queryByLabelText(t('a11y.openBatch')) !== null).toBe(
        offered,
      );
    },
  );

  it('offers a correction on a weighed batch', () => {
    const onCorrectSize = jest.fn();
    renderOnDevice(<HeldBatch onCorrectSize={onCorrectSize} />, {
      seed: [held({ netWeight: 32 })],
    });

    fireEvent.press(screen.getByLabelText('Correct package size'));

    expect(onCorrectSize).toHaveBeenCalledWith('b1');
  });

  // A case with no size yet still has to be able to say it holds 10 cans.
  it('offers a correction on a counted stack', () => {
    renderOnDevice(<HeldBatch onCorrectSize={jest.fn()} />, {
      seed: [held({}, { unit: { symbol: 'case' } })],
    });

    expect(screen.getByLabelText('Correct package size')).toBeTruthy();
  });

  it('offers no correction on a measured stack', () => {
    renderOnDevice(<HeldBatch onCorrectSize={jest.fn()} />, {
      seed: [held({}, { unit: { symbol: 'mL', type: 'VOLUME' } })],
    });

    expect(screen.queryByLabelText('Correct package size')).toBeNull();
  });

  it('rounds a batch quantity no fraction fits to three decimals', () => {
    renderOnDevice(<HeldBatch />, {
      seed: [held({ quantity: 177.4412 }, { unit: { symbol: 'mL' } })],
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
