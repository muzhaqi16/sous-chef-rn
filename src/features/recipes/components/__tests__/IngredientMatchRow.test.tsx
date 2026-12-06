'use no memo';
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { t } from '#i18n';
import type { IngredientUnit } from '#entities/recipe/domain/recipe';
import type {
  CookSubstitute,
  EditableMatch,
  PantryStackOption,
} from '#features/recipes/hooks/useRecipeIngredientMatching';
import { pantryStackRow } from '#/test-utils/fixtures/pantryItemFixtures';
import { IngredientMatchRow } from '../IngredientMatchRow';

/** A stack holding `amount` of `symbol`, read the same in both systems. */
const stack = (
  id: string,
  itemName: string,
  amount: number,
  symbol = 'mL',
  displayAsFraction = false,
): PantryStackOption => {
  const row = pantryStackRow({ id, itemName, quantity: amount });
  const reading = {
    ...row.amountLeft.metric,
    value: amount,
    unitId: symbol,
    symbol,
    localizedSymbol: symbol,
    displayAsFraction,
  };
  return {
    ...row,
    storageLocationId: null,
    amountLeft: {
      ...row.amountLeft,
      value: amount,
      unitId: symbol,
      metric: reading,
      imperial: reading,
    },
  };
};

const unitOf = (symbol: string): IngredientUnit => ({
  id: `unit-${symbol}`,
  name: symbol,
  symbol,
  localizedSymbolForms: { one: symbol, other: symbol },
});

/**
 * The cook's review of a line the recipe states 2 of: `matched` is the
 * server's pick, `alternatives` the other stacks that serve it.
 */
const lineMatch = (
  name: string,
  {
    matched = null,
    alternatives = [],
    isAvailable = false,
    isOptional = false,
    ...state
  }: Partial<Omit<EditableMatch, 'match' | 'ingredient'>> & {
    matched?: PantryStackOption | null;
    alternatives?: PantryStackOption[];
    isAvailable?: boolean;
    isOptional?: boolean;
  } = {},
): EditableMatch => ({
  match: {
    ingredientId: 'i1',
    isAvailable,
    suggestedQuantity: 2,
    suggestedUnit: null,
    matchedStackId: matched?.id ?? null,
    alternativeStackIds: alternatives.map(option => option.id),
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
  matchedStack: matched,
  stackOptions: matched ? [matched, ...alternatives] : [],
  selectedStack: matched,
  adjustedQuantity: 2,
  adjustedUnitId: null,
  isIncluded: true,
  substitutes: [],
  selectedSubstitute: null,
  includedBeforeSubstitute: true,
  ...state,
});

/** The row under the sheet that holds its match, as the cook review does. */
function renderRow(initial: EditableMatch) {
  const sheet = { held: initial };
  const Sheet = () => {
    const [editableMatch, setEditableMatch] = React.useState(initial);
    sheet.held = editableMatch;
    return (
      <IngredientMatchRow
        editableMatch={editableMatch}
        index={0}
        readingSystem="METRIC"
        onUpdate={(_, updates) =>
          setEditableMatch(current => ({ ...current, ...updates }))
        }
      />
    );
  };
  render(<Sheet />);
  return sheet;
}

const included = (name: string) =>
  screen.getByRole('switch', { name }).props.accessibilityState.checked;

describe('IngredientMatchRow', () => {
  it('shows the line, the amount it deducts, and that the pantry has none', () => {
    renderRow(lineMatch('Sugar'));

    expect(screen.getByText('Sugar')).toBeTruthy();
    expect(screen.getByText(t('ingredientMatch.qtyLabel'))).toBeTruthy();
    expect(screen.getByDisplayValue('2')).toBeTruthy();
    expect(screen.getByText(t('labels.missing'))).toBeTruthy();
    expect(included('Sugar')).toBe(true);
  });

  it('marks an optional line as optional', () => {
    renderRow(lineMatch('Garnish', { isOptional: true }));

    expect(screen.getByText(t('ingredientMatch.optional'))).toBeTruthy();
  });

  it('labels the amount with the unit the server suggests', () => {
    const match = lineMatch('Flour');
    renderRow({
      ...match,
      match: { ...match.match, suggestedUnit: unitOf('cups') },
    });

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
      renderRow(
        lineMatch('Sugar', {
          matched: stack('p1', 'White Sugar', amount, symbol, asFraction),
        }),
      );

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
    const evoo = stack('p2', 'Extra virgin olive oil', 500);
    const sheet = renderRow(
      lineMatch('Olive oil', {
        matched: stack('p1', 'Olive oil', 1000),
        alternatives: [evoo],
        isAvailable: true,
      }),
    );
    expect(screen.getByText(t('labels.available'))).toBeTruthy();

    fireEvent.press(
      screen.getByRole('button', { name: /Extra virgin olive oil/ }),
    );

    expect(
      screen.getByRole('button', { name: /Extra virgin olive oil/ }),
    ).toBeSelected();
    expect(screen.queryByText(t('labels.available'))).toBeNull();
    expect(sheet.held.selectedStack?.id).toBe('p2');
  });

  describe('a swap for a line the pantry does not cover', () => {
    const swap = (id: string, label: string): CookSubstitute => ({
      id,
      label,
      parts: [
        {
          key: 'milk',
          text: '1 cup milk',
          stack: stack('p-milk', 'Whole Milk', 1000),
          quantity: 1,
          unitId: 'u-cup',
        },
        {
          key: 'lemon',
          text: '1 tbsp lemon juice',
          stack: stack('p-lemon', 'Lemon Juice', 250),
          quantity: 1,
          unitId: 'u-tbsp',
        },
      ],
    });
    const MILK_LEMON = swap('s-milk-lemon', '1 cup milk, 1 tbsp lemon juice');
    const YOGURT = swap('s-yogurt', '1 cup yogurt');
    const lemonPart = t('ingredientMatch.substitutePart', {
      part: '1 tbsp lemon juice',
      name: 'Lemon Juice',
      amount: '250 mL',
    });
    const press = (label: string) =>
      fireEvent.press(screen.getByRole('button', { name: label }));

    it("is taken in, naming each part's stack in place of the line's amount", () => {
      renderRow(
        lineMatch('Buttermilk', {
          isIncluded: false,
          substitutes: [MILK_LEMON],
        }),
      );
      expect(screen.getByText(t('ingredientMatch.useInstead'))).toBeTruthy();

      press(MILK_LEMON.label);

      expect(screen.getByText(lemonPart)).toBeTruthy();
      expect(screen.queryByText(t('ingredientMatch.qtyLabel'))).toBeNull();
      expect(included('Buttermilk')).toBe(true);
    });

    it('puts the line back as it was before any swap on a second press, after switching swaps', () => {
      renderRow(
        lineMatch('Buttermilk', {
          isIncluded: false,
          substitutes: [MILK_LEMON, YOGURT],
        }),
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
      renderRow({ ...lineMatch('Milk'), adjustedQuantity: 0.33333334 });

      expect(screen.getByDisplayValue('0.333')).toBeTruthy();
    });

    it('keeps a half-typed decimal in the field as it is taken', () => {
      const sheet = renderRow({ ...lineMatch('Milk'), adjustedQuantity: 1 });

      fireEvent.changeText(screen.getByDisplayValue('1'), '1.');
      expect(sheet.held.adjustedQuantity).toBe(1);
      expect(screen.getByDisplayValue('1.')).toBeTruthy();

      fireEvent.changeText(screen.getByDisplayValue('1.'), '1.5');
      expect(sheet.held.adjustedQuantity).toBe(1.5);
    });

    it.each(['', 'abc'])('is nothing once the field holds %j', text => {
      const sheet = renderRow(lineMatch('Flour'));

      fireEvent.changeText(screen.getByDisplayValue('2'), text);

      expect(sheet.held.adjustedQuantity).toBe(0);
      expect(screen.queryByDisplayValue('0')).toBeNull();
    });

    it('is reseeded when it changes from outside the field', () => {
      const match = { ...lineMatch('Milk'), adjustedQuantity: 1 };
      const row = (editableMatch: EditableMatch) => (
        <IngredientMatchRow
          editableMatch={editableMatch}
          index={0}
          readingSystem="METRIC"
          onUpdate={() => undefined}
        />
      );
      const { rerender } = render(row(match));

      rerender(row({ ...match, adjustedQuantity: 2.5 }));

      expect(screen.getByDisplayValue('2.5')).toBeTruthy();
    });
  });
});
