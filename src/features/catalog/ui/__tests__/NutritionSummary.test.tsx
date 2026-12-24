import React from 'react';
import { Dimensions } from 'react-native';
import { render, screen, userEvent } from '@testing-library/react-native';
import { NutritionSummary } from '#features/catalog/ui/NutritionSummary';
import type { NutritionSummaryFacts } from '#domain/nutrition';

// `Item.nutritionFacts` as the API returns it: flat numbers in canonical units.
const facts: NutritionSummaryFacts = {
  calories: 250,
  protein: 15,
  totalCarbs: 30.4,
  totalFat: 10,
  dietaryFiber: 1,
  totalSugars: 12,
  sodium: 90,
  calcium: null,
  iron: null,
  potassium: null,
  servingSize: 100,
  servingUnitText: 'g',
};

type Rendered = ReturnType<typeof screen.getByText>;

/** The nearest drawn view around `element`. */
const viewAround = (element: Rendered): Rendered => {
  for (let node = element.parent; node; node = node.parent) {
    if (typeof node.type === 'string') return node;
  }
  throw new Error('nothing is drawn around it');
};

describe('NutritionSummary', () => {
  it("renders the API's macro values, not placeholders", () => {
    // `nutritions.calories.amount` on the flat Json mirror, where no nutrient
    // is an object, is undefined, so the summary renders nothing.
    render(<NutritionSummary nutritionFacts={facts} />);
    expect(screen.getByText('Calories')).toBeTruthy();
    expect(screen.getByText('250')).toBeTruthy();
    expect(screen.getByText('Protein')).toBeTruthy();
    expect(screen.getByText('15')).toBeTruthy();
    expect(screen.getByText('Carbs')).toBeTruthy();
    expect(screen.getByText('30.4')).toBeTruthy();
    expect(screen.getByText('Fat')).toBeTruthy();
    expect(screen.getByText('10')).toBeTruthy();
    expect(screen.queryByText('-')).toBeNull();
  });

  it('renders the serving the figures are stated for', () => {
    render(<NutritionSummary nutritionFacts={facts} />);
    expect(screen.getByText('Per 100 g')).toBeTruthy();
  });

  it('renders highlight badges when showHighlights is true', () => {
    render(<NutritionSummary nutritionFacts={facts} showHighlights />);
    expect(screen.getByText('High protein')).toBeTruthy();
  });

  it('does not render highlights when showHighlights is false', () => {
    render(<NutritionSummary nutritionFacts={facts} showHighlights={false} />);
    expect(screen.queryByText('High protein')).toBeNull();
  });

  it('calls onPress from View Details', async () => {
    const user = userEvent.setup();
    const onPress = jest.fn();
    render(<NutritionSummary nutritionFacts={facts} onPress={onPress} />);
    await user.press(screen.getByText('View details'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('renders nothing for an item with no facts', () => {
    const { toJSON } = render(<NutritionSummary nutritionFacts={null} />);
    expect(toJSON()).toBeNull();
  });

  it('grows a ring with its figure, two to a row once text is enlarged', () => {
    const ringAt = (fontScale: number) => {
      jest
        .spyOn(Dimensions, 'get')
        .mockReturnValue({ width: 390, height: 844, scale: 3, fontScale });
      render(<NutritionSummary nutritionFacts={facts} />);
      const ring = viewAround(screen.getByText('250'));
      return { ring, column: viewAround(ring) };
    };

    const usual = ringAt(1);
    expect(usual.ring).toHaveStyle({ width: 56, height: 56 });
    expect(usual.column).not.toHaveStyle({ width: '50%' });
    screen.unmount();

    const enlarged = ringAt(2);
    expect(enlarged.ring).toHaveStyle({ width: 112, height: 112 });
    expect(enlarged.column).toHaveStyle({ width: '50%' });
    jest.restoreAllMocks();
  });
});
