import React from 'react';
import { Dimensions } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { translateIn } from '#i18n';
import {
  DietaryAlertState,
  RestrictionSeverity,
} from '#graphql/generated/schemaTypes';
import type { HouseholdAlert } from '#domain/dietary';
import type { RecipeIngredient } from '#entities/recipe/domain/recipe';
import { recipesTestIDs } from '#features/recipes/testIDs';
import { IngredientTile } from '../IngredientTile';

const t = translateIn('recipes');

const unitOf = (symbol: string) => ({
  id: `unit-${symbol}`,
  name: symbol,
  symbol,
});

const PRICE = { amount: 1.5, currencyCode: 'USD' };

const ingredient = (
  quantity: number,
  symbol: string | null,
  overrides: Partial<RecipeIngredient> = {},
): RecipeIngredient => ({
  id: 'ingredient-1',
  name: 'monk fruit extract',
  quantity,
  originalText: null,
  estimatedPrice: null,
  imageUrl: null,
  isOptional: false,
  item: null,
  unit: symbol ? unitOf(symbol) : null,
  convertedQuantity: null,
  ...overrides,
});

/** The tile's photo, beside its name and so passed by screen readers. */
const photo = () =>
  screen.queryByTestId(recipesTestIDs.ingredientPhoto('tile'));

const renderRow = (value: RecipeIngredient, showPrice = true) =>
  render(
    <IngredientTile
      showPrice={showPrice}
      ingredient={value}
      isAdded={false}
      isMissing={false}
      alerts={[]}
      onPress={jest.fn()}
      testID="tile"
    />,
  );

const alert = (
  id: string,
  memberName: string,
  severity: RestrictionSeverity,
): HouseholdAlert => ({
  id,
  memberName,
  what: 'Bacon',
  state: DietaryAlertState.Contains,
  severity,
  isDiet: false,
});

describe('IngredientTile', () => {
  it('rounds an amount to three decimals', () => {
    renderRow(ingredient(177.4412, 'ml'));
    expect(screen.getByText('177.441 ml')).toBeTruthy();
  });

  it('shows a cooking fraction where one fits', () => {
    renderRow(ingredient(1.25, 'cup'));
    expect(screen.getByText('1 1/4 cups')).toBeTruthy();
  });

  it('shows only the name for an unmeasured ingredient', () => {
    renderRow(ingredient(0, null));
    expect(screen.getByText('monk fruit extract')).toBeTruthy();
    expect(screen.queryByText('0')).toBeNull();
  });

  it("shows the server's conversion in the reader's own system", () => {
    renderRow(
      ingredient(1, 'cup', {
        convertedQuantity: {
          value: 236.588,
          unit: unitOf('ml'),
        },
      }),
    );
    expect(screen.getByText('236.588 ml')).toBeTruthy();
  });

  it('shows an estimated price under the name once the recipe has one', () => {
    renderRow(ingredient(1, 'cup', { estimatedPrice: PRICE }));
    expect(screen.getByText(/1\.50/)).toBeTruthy();
    expect(screen.getByTestId('tile').props.accessibilityLabel).toMatch(
      /1\.50/,
    );
  });

  it('shows and reads out no price with Budget & prices off', () => {
    renderRow(ingredient(1, 'cup', { estimatedPrice: PRICE }), false);
    expect(screen.queryByText(/1\.50/)).toBeNull();
    expect(screen.getByTestId('tile').props.accessibilityLabel).not.toMatch(
      /1\.50/,
    );
  });

  it('shows its photo, and none without one', () => {
    const uri = 'https://example.com/item.jpg';
    const { unmount } = renderRow(ingredient(1, 'cup', { imageUrl: uri }));
    expect(photo()).toHaveProp('source', { uri });
    unmount();

    renderRow(ingredient(1, 'cup'));
    expect(photo()).not.toBeOnTheScreen();
  });

  it('adds a plain ingredient on a tap', () => {
    const onPress = jest.fn();
    render(
      <IngredientTile
        showPrice
        ingredient={ingredient(1, 'cup')}
        isAdded={false}
        isMissing={false}
        alerts={[]}
        onPress={onPress}
        testID="tile"
      />,
    );

    fireEvent.press(screen.getByTestId('tile'));

    expect(onPress).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('tile').props.accessibilityHint).toBe(
      t('labels.addToShoppingList'),
    );
  });

  // "You: contains bacon" in grey said nothing; the badge names how serious.
  it('badges a flagged ingredient by its most serious alert, and opens it', () => {
    const onPress = jest.fn();
    render(
      <IngredientTile
        showPrice
        ingredient={ingredient(8, 'slice')}
        isAdded={false}
        isMissing={false}
        alerts={[
          alert('r-you', 'You', RestrictionSeverity.Preference),
          alert('r-ana', 'Ana', RestrictionSeverity.Allergy),
        ]}
        onPress={onPress}
        testID="tile"
      />,
    );

    const label = t('dietaryAlerts.andMore', {
      label: t('dietaryProfile.avoidSeverity.allergy'),
      count: 1,
    });
    expect(screen.getByText(label)).toBeTruthy();
    const tile = screen.getByTestId('tile');
    expect(tile.props.accessibilityLabel).toContain(label);
    expect(tile.props.accessibilityHint).toBe(
      t('recipes.ingredientAlerts.hint'),
    );

    fireEvent.press(tile);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('says an avoided food is avoided', () => {
    render(
      <IngredientTile
        showPrice
        ingredient={ingredient(8, 'slice')}
        isAdded={false}
        isMissing={false}
        alerts={[alert('r-you', 'You', RestrictionSeverity.Preference)]}
        onPress={jest.fn()}
      />,
    );

    expect(
      screen.getByText(t('dietaryProfile.avoidSeverity.preference')),
    ).toBeTruthy();
  });

  it('stays open once added when flagged, so its sheet can still be read', () => {
    render(
      <IngredientTile
        showPrice
        ingredient={ingredient(8, 'slice')}
        isAdded
        isMissing={false}
        alerts={[alert('r-ana', 'Ana', RestrictionSeverity.Allergy)]}
        onPress={jest.fn()}
        testID="tile"
      />,
    );

    expect(screen.getByTestId('tile')).not.toBeDisabled();
  });

  // At the phone's 200% text, "Missing" broke inside the word in a fixed tile.
  it('grows with the text, so a word never breaks inside the tile', () => {
    const renderAt = (fontScale: number) => {
      jest
        .spyOn(Dimensions, 'get')
        .mockReturnValue({ width: 390, height: 844, scale: 3, fontScale });
      return renderRow(ingredient(1, 'cup'));
    };

    const { unmount } = renderAt(1);
    expect(screen.getByTestId('tile')).toHaveStyle({ width: 112 });
    unmount();

    renderAt(2);
    expect(screen.getByTestId('tile')).toHaveStyle({ width: 224 });
  });
});
