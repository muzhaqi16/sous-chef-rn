import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { displayNames } from '#/test-utils/builders/itemNames';
import { inLanguage } from '#/test-utils/inLanguage';
import { translateIn } from '#i18n';
import type { NutritionFactsValues } from '#domain/nutrition';
import { barcodeTestIDs } from '#features/barcode/testIDs';
import { ScanNutritionSection } from '../ScanNutritionSection';

const t = translateIn('barcode');

const NONE: NutritionFactsValues = {
  calories: null,
  totalFat: null,
  saturatedFat: null,
  transFat: null,
  cholesterol: null,
  sodium: null,
  totalCarbs: null,
  dietaryFiber: null,
  totalSugars: null,
  addedSugars: null,
  protein: null,
  vitaminD: null,
  calcium: null,
  iron: null,
  potassium: null,
  servingSize: null,
  servingUnitText: null,
};

// The Unmeat tuna, per 100 g.
const TUNA: NutritionFactsValues = {
  ...NONE,
  calories: 71,
  protein: 10.6,
  totalCarbs: 5.88,
  totalFat: 0,
  dietaryFiber: 2.4,
};

describe('ScanNutritionSection', () => {
  it('reads the calories and macros a source states as text', () => {
    render(
      <ScanNutritionSection nutrition={{ facts: TUNA, typicalOf: null }} />,
    );
    expect(screen.getByText(t('barcode.nutrition.title'))).toBeTruthy();
    expect(screen.getByText('71 kcal')).toBeTruthy();
    expect(
      screen.getByText('10.6 g protein · 5.9 g carbs · 0 g fat'),
    ).toBeTruthy();
  });

  it('names the serving the figures are for', () => {
    render(
      <ScanNutritionSection
        nutrition={{
          facts: { ...TUNA, servingSize: 100, servingUnitText: 'g' },
          typicalOf: null,
        }}
      />,
    );
    expect(screen.getByText('71 kcal per 100 g')).toBeTruthy();
  });

  it('leads with the macros when no calories are stated', () => {
    render(
      <ScanNutritionSection
        nutrition={{ facts: { ...NONE, protein: 3 }, typicalOf: null }}
      />,
    );
    expect(screen.getByText('3 g protein')).toBeTruthy();
    expect(screen.queryByText(/kcal/)).toBeNull();
  });

  it.each([
    ['no facts', undefined],
    ['facts with no macro', NONE],
  ])('shows nothing for %s', (_label, facts) => {
    render(
      <ScanNutritionSection
        nutrition={facts ? { facts, typicalOf: null } : undefined}
      />,
    );
    expect(screen.queryByTestId(barcodeTestIDs.productNutrition)).toBeNull();
  });

  it('opens every nutrient from the card', () => {
    const onOpenDetails = jest.fn();
    render(
      <ScanNutritionSection
        nutrition={{ facts: TUNA, typicalOf: null }}
        onOpenDetails={onOpenDetails}
      />,
    );
    fireEvent.press(screen.getByText(t('labels.details')));
    expect(onOpenDetails).toHaveBeenCalledTimes(1);
  });

  it('offers no details without a way to open them', () => {
    render(
      <ScanNutritionSection nutrition={{ facts: TUNA, typicalOf: null }} />,
    );
    expect(screen.queryByText(t('labels.details'))).toBeNull();
  });

  // A product whose record states none reads its concept's values, titled as
  // typical and never as the product's own.
  it('titles a concept’s values as typical of it, in the app’s language', async () => {
    render(
      <ScanNutritionSection
        nutrition={{
          facts: TUNA,
          typicalOf: {
            name: 'chipotle peppers in adobo sauce',
            displayNames: displayNames({ es: 'chipotles en adobo' }),
          },
        }}
      />,
    );
    expect(
      screen.getByText(
        t('labels.typicalFor', { concept: 'chipotle peppers in adobo sauce' }),
      ),
    ).toBeTruthy();
    expect(screen.queryByText(t('barcode.nutrition.title'))).toBeNull();
    expect(screen.getByText('71 kcal')).toBeTruthy();
    await inLanguage('es', () => {
      expect(
        screen.getByText(
          t('labels.typicalFor', { concept: 'chipotles en adobo' }),
        ),
      ).toBeTruthy();
    });
  });
});
