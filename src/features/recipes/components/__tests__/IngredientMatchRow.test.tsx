'use no memo';
import React, { useState } from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import { t } from '#i18n';
import {
  aPantry,
  aPantryItem,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';
import { usePantryItems } from '#entities/pantryItem/pantryItemData';
import type {
  EditableMatch,
  MatchUpdate,
} from '#features/recipes/domain/cookReview';
import { IngredientMatchRow } from '../IngredientMatchRow';

/** A stack holding `amount` of `symbol`, read the same in both systems. */
const aStack = (
  id: string,
  name: string,
  amount: number,
  symbol = 'mL',
  isDisplayedAsFraction = false,
): PantryItemSeed =>
  aPantryItem({
    id,
    name,
    quantity: amount,
    unit: { symbol, isDisplayedAsFraction },
  });

interface SwapSeed {
  id: string;
  label: string;
  /** Each part, by the stack it is drawn from. */
  parts: { key: string; text: string; stack: string }[];
}

/**
 * The cook's review of a line the recipe states 2 of: `matched` is the
 * server's pick and `alternatives` the other stacks that serve it, by id.
 */
interface LineSeed {
  name: string;
  matched?: string;
  alternatives?: string[];
  isAvailable?: boolean;
  isOptional?: boolean;
  suggestedUnit?: string;
  adjustedQuantity?: number | null;
  isIncluded?: boolean;
  swaps?: SwapSeed[];
}

/** The line as the review holds it, on the stacks the device holds. */
const editableOf = (
  {
    name,
    matched,
    alternatives = [],
    isAvailable = false,
    isOptional = false,
    suggestedUnit,
    adjustedQuantity = 2,
    isIncluded = true,
    swaps = [],
  }: LineSeed,
  stacks: readonly PantryItem[],
): EditableMatch => {
  const stackOf = (id: string) => stacks.find(stack => stack.id === id);
  const matchedStack = matched === undefined ? null : stackOf(matched) ?? null;
  return {
    match: {
      ingredientId: 'i1',
      isAvailable,
      suggestedQuantity: 2,
      suggestedUnit: suggestedUnit
        ? {
            id: `unit-${suggestedUnit}`,
            name: suggestedUnit,
            symbol: suggestedUnit,
            localizedSymbolForms: { one: suggestedUnit, other: suggestedUnit },
          }
        : null,
      matchedStackId: matched ?? null,
      alternativeStackIds: alternatives,
    },
    ingredient: {
      id: 'i1',
      name,
      quantity: 2,
      unit: null,
      isOptional,
      originalText: null,
      item: null,
      imageUrl: null,
      estimatedPrice: null,
      convertedQuantity: null,
    },
    matchedStack,
    stackOptions: matchedStack
      ? [matchedStack, ...alternatives.flatMap(id => stackOf(id) ?? [])]
      : [],
    selectedStack: matchedStack,
    adjustedQuantity,
    adjustedUnitId: null,
    isIncluded,
    substitutes: swaps.map(swap => ({
      id: swap.id,
      label: swap.label,
      parts: swap.parts.flatMap(({ stack: stackId, ...part }) => {
        const stack = stackOf(stackId);
        return stack
          ? [{ ...part, stack, quantity: 1, unitId: 'unit-cup' }]
          : [];
      }),
    })),
    selectedSubstitute: null,
    includedBeforeSubstitute: isIncluded,
  };
};

/** The row under the sheet that holds its match, as the cook review does. */
function renderRow(line: LineSeed, stacks: readonly PantryItemSeed[] = []) {
  const sheet: { held: EditableMatch | null } = { held: null };
  const ids = stacks.map(stack => stack.id);
  const Sheet = () => {
    const held = usePantryItems(ids);
    const [changes, setChanges] = useState<MatchUpdate>({});
    const editableMatch = { ...editableOf(line, held), ...changes };
    sheet.held = editableMatch;
    return (
      <IngredientMatchRow
        editableMatch={editableMatch}
        index={0}
        readingSystem="METRIC"
        onUpdate={(_, updates) =>
          setChanges(current => ({ ...current, ...updates }))
        }
      />
    );
  };
  renderOnDevice(<Sheet />, {
    seed: [aPantry({ id: 'pantry-1', items: stacks })],
  });
  return sheet;
}

const included = (name: string) =>
  screen.getByRole('switch', { name }).props.accessibilityState.checked;

describe('IngredientMatchRow', () => {
  it('shows the line, the amount it deducts, and that the pantry has none', () => {
    renderRow({ name: 'Sugar' });

    expect(screen.getByText('Sugar')).toBeTruthy();
    expect(screen.getByText(t('ingredientMatch.qtyLabel'))).toBeTruthy();
    expect(screen.getByDisplayValue('2')).toBeTruthy();
    expect(screen.getByText(t('labels.missing'))).toBeTruthy();
    expect(included('Sugar')).toBe(true);
  });

  it('marks an optional line as optional', () => {
    renderRow({ name: 'Garnish', isOptional: true });

    expect(screen.getByText(t('ingredientMatch.optional'))).toBeTruthy();
  });

  it('labels the amount with the unit the server suggests', () => {
    renderRow({ name: 'Flour', suggestedUnit: 'cups' });

    expect(screen.getByText('cups')).toBeTruthy();
  });

  it.each([
    [5, 'cups', false, '5 cups'],
    [1.25, 'cups', true, '1 1/4 cups'],
    [177.4412, 'mL', false, '177.441 mL'],
    [3, 'doz', false, '3 doz'],
  ])(
    'names the matched stack holding %s %s as the pantry shows it',
    (amount, symbol, asFraction, shown) => {
      renderRow({ name: 'Sugar', matched: 'p1' }, [
        aStack('p1', 'White Sugar', amount, symbol, asFraction),
      ]);

      expect(
        screen.getByText(
          t('ingredientMatch.matchedPantryItem', {
            name: 'White Sugar',
            amount: shown,
          }),
        ),
      ).toBeTruthy();
    },
  );

  // "Olive oil" is served by the plain bottle and by the extra virgin one
  // under it; the cook picks which one is drawn on.
  it("offers every stack that serves the line, and drops the server's availability for another picked", () => {
    renderRow(
      {
        name: 'Olive oil',
        matched: 'p1',
        alternatives: ['p2'],
        isAvailable: true,
      },
      [
        aStack('p1', 'Olive oil', 1000),
        aStack('p2', 'Extra virgin olive oil', 500),
      ],
    );
    expect(screen.getByText(t('labels.available'))).toBeTruthy();

    fireEvent.press(
      screen.getByRole('button', { name: /Extra virgin olive oil/ }),
    );

    expect(
      screen.getByRole('button', { name: /Extra virgin olive oil/ }),
    ).toBeSelected();
    expect(screen.queryByText(t('labels.available'))).toBeNull();
  });

  describe('a swap for a line the pantry does not cover', () => {
    const swap = (id: string, label: string): SwapSeed => ({
      id,
      label,
      parts: [
        { key: 'milk', text: '1 cup milk', stack: 'p-milk' },
        { key: 'lemon', text: '1 tbsp lemon juice', stack: 'p-lemon' },
      ],
    });
    const MILK_LEMON = swap('s-milk-lemon', '1 cup milk, 1 tbsp lemon juice');
    const YOGURT = swap('s-yogurt', '1 cup yogurt');
    const STACKS = [
      aStack('p-milk', 'Whole Milk', 1000),
      aStack('p-lemon', 'Lemon Juice', 250),
    ];
    const lemonPart = t('ingredientMatch.substitutePart', {
      part: '1 tbsp lemon juice',
      name: 'Lemon Juice',
      amount: '250 mL',
    });
    const press = (label: string) =>
      fireEvent.press(screen.getByRole('button', { name: label }));

    it("is taken in, naming each part's stack in place of the line's amount", () => {
      renderRow(
        { name: 'Buttermilk', isIncluded: false, swaps: [MILK_LEMON] },
        STACKS,
      );
      expect(screen.getByText(t('ingredientMatch.useInstead'))).toBeTruthy();

      press(MILK_LEMON.label);

      expect(screen.getByText(lemonPart)).toBeTruthy();
      expect(screen.queryByText(t('ingredientMatch.qtyLabel'))).toBeNull();
      expect(included('Buttermilk')).toBe(true);
    });

    it('puts the line back as it was before any swap on a second press, after switching swaps', () => {
      renderRow(
        {
          name: 'Buttermilk',
          isIncluded: false,
          swaps: [MILK_LEMON, YOGURT],
        },
        STACKS,
      );

      press(MILK_LEMON.label);
      press(YOGURT.label);
      expect(included('Buttermilk')).toBe(true);
      press(YOGURT.label);

      expect(screen.queryByText(lemonPart)).toBeNull();
      expect(screen.getByText(t('ingredientMatch.qtyLabel'))).toBeTruthy();
      expect(included('Buttermilk')).toBe(false);
    });
  });

  describe('the amount to deduct', () => {
    it('is seeded rounded to three decimals, never a fraction', () => {
      renderRow({ name: 'Milk', adjustedQuantity: 0.33333334 });

      expect(screen.getByDisplayValue('0.333')).toBeTruthy();
    });

    it('keeps a half-typed decimal in the field as it is taken', () => {
      const sheet = renderRow({ name: 'Milk', adjustedQuantity: 1 });

      fireEvent.changeText(screen.getByDisplayValue('1'), '1.');
      expect(sheet.held?.adjustedQuantity).toBe(1);
      expect(screen.getByDisplayValue('1.')).toBeTruthy();

      fireEvent.changeText(screen.getByDisplayValue('1.'), '1.5');
      expect(sheet.held?.adjustedQuantity).toBe(1.5);
    });

    it.each(['', 'abc'])('is nothing once the field holds %j', text => {
      const sheet = renderRow({ name: 'Flour' });

      fireEvent.changeText(screen.getByDisplayValue('2'), text);

      expect(sheet.held?.adjustedQuantity).toBe(0);
      expect(screen.queryByDisplayValue('0')).toBeNull();
    });

    it('is reseeded when it changes from outside the field', () => {
      const row = (adjustedQuantity: number) => (
        <IngredientMatchRow
          editableMatch={editableOf({ name: 'Milk', adjustedQuantity }, [])}
          index={0}
          readingSystem="METRIC"
          onUpdate={() => undefined}
        />
      );
      const { rerender } = renderOnDevice(row(1));

      rerender(row(2.5));

      expect(screen.getByDisplayValue('2.5')).toBeTruthy();
    });
  });
});
