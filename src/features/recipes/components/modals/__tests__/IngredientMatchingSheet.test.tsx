import React from 'react';
import { screen, userEvent } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { IngredientMatchingSheet } from '#features/recipes/components/modals/IngredientMatchingSheet';
import type {
  EditableMatch,
  MatchSummary,
} from '#features/recipes/hooks/useRecipeIngredientMatching';

/** A line the pantry has nothing for, kept in the cook. */
const lineMatch = (id: string, name: string): EditableMatch => ({
  match: {
    ingredientId: id,
    isAvailable: false,
    suggestedQuantity: 1,
    suggestedUnit: null,
    matchedStackId: null,
    alternativeStackIds: [],
  },
  ingredient: {
    id,
    name,
    quantity: 1,
    unit: null,
    isOptional: false,
    originalText: null,
    item: null,
    imageUrl: null,
    estimatedPrice: null,
    convertedQuantity: null,
  },
  matchedStack: null,
  stackOptions: [],
  selectedStack: null,
  adjustedQuantity: 1,
  adjustedUnitId: null,
  isIncluded: true,
  substitutes: [],
  selectedSubstitute: null,
  includedBeforeSubstitute: true,
});

const SUMMARY: MatchSummary = {
  available: 1,
  partial: 0,
  missing: 1,
  included: 2,
  total: 2,
};

function renderSheet(summary: MatchSummary = SUMMARY) {
  const actions = {
    onUpdate: jest.fn(),
    onConfirm: jest.fn(),
    onSkip: jest.fn(),
    onRecordOnly: jest.fn(),
    onClose: jest.fn(),
  };
  renderOnDevice(
    <IngredientMatchingSheet
      visible
      editableMatches={[lineMatch('i1', 'Sugar'), lineMatch('i2', 'Flour')]}
      matchSummary={summary}
      confirmLoading={false}
      {...actions}
    />,
    { seed: [anAccount({ id: 'user-1' })] },
  );
  return actions;
}

describe('IngredientMatchingSheet', () => {
  it('shows each line, what the pantry covers and how many are drawn on', () => {
    renderSheet();

    expect(screen.getByText('Review Ingredients')).toBeTruthy();
    expect(screen.getByText('Sugar')).toBeTruthy();
    expect(screen.getByText('Flour')).toBeTruthy();
    // One sentence per plural form, not a number glued to a noun label.
    expect(screen.getByText('1 available')).toBeTruthy();
    expect(screen.getByText('1 missing')).toBeTruthy();
    expect(screen.getByText('2/2 included')).toBeTruthy();
  });

  it('deducts what is included, or skips the review', async () => {
    const user = userEvent.setup();
    const actions = renderSheet();

    await user.press(screen.getByText('Confirm & Deduct (2)'));
    await user.press(screen.getByText('Skip Review'));

    expect(actions.onConfirm).toHaveBeenCalledTimes(1);
    expect(actions.onSkip).toHaveBeenCalledTimes(1);
  });

  // Nothing to draw never traps the cook: it can still be recorded, and says
  // so, rather than a confirm that silently does nothing.
  it('offers to record the cook without deducting when nothing is included', async () => {
    const user = userEvent.setup();
    const actions = renderSheet({ ...SUMMARY, included: 0 });

    expect(screen.queryByText(/Confirm & Deduct/)).toBeNull();
    await user.press(screen.getByText('Record cook without deducting'));

    expect(actions.onRecordOnly).toHaveBeenCalledTimes(1);
    expect(actions.onConfirm).not.toHaveBeenCalled();
  });
});
