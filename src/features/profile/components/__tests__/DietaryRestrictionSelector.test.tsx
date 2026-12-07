'use no memo';
import React from 'react';
import { t } from '#i18n';
import { render, screen, userEvent } from '@testing-library/react-native';
import {
  Diet,
  Intolerance,
  HealthGoal,
  RestrictionSeverity,
} from '#graphql/generated/schemaTypes';
import type { RestrictionSectionProps } from '#features/profile/components/RestrictionSection/RestrictionSection';
import type { MultiSelectChipSheetProps } from '#components/organisms/MultiSelectChipSheet/MultiSelectChipSheet';
import { DietaryRestrictionSelector } from '#features/profile/components/DietaryRestrictionSelector';

const mockAvoidPick: {
  pick?: (
    food: { id: string; name: string },
    severity: string,
  ) => Promise<boolean>;
} = {};
jest.mock('#features/profile/ui/AvoidFoodSheet', () => ({
  AvoidFoodSheet: ({
    onPick,
  }: {
    onPick: (
      food: { id: string; name: string },
      severity: string,
    ) => Promise<boolean>;
  }) => {
    mockAvoidPick.pick = onPick;
    return null;
  },
}));

jest.mock(
  '#features/profile/components/RestrictionSection/RestrictionSection',
  () => {
    const { View, Text, Pressable } = require('react-native');
    return {
      RestrictionSection: ({
        title,
        existingItems,
        onRemove,
        onAddPress,
        emptyMessage,
      }: RestrictionSectionProps) => (
        <View testID={`restriction-section-${title}`}>
          <Text>{title}</Text>
          {existingItems.length === 0 ? (
            <Text>{emptyMessage}</Text>
          ) : (
            existingItems.map(item => (
              <View key={item.id}>
                <Text>{item.label}</Text>
                <Pressable
                  testID={`remove-${item.id}`}
                  onPress={() => onRemove(item)}
                >
                  <Text>Remove</Text>
                </Pressable>
              </View>
            ))
          )}
          <Pressable testID={`add-${title}`} onPress={onAddPress}>
            <Text>Add</Text>
          </Pressable>
        </View>
      ),
    };
  },
);

jest.mock(
  '#components/organisms/MultiSelectChipSheet/MultiSelectChipSheet',
  () => {
    const R = require('react');
    const { View, Text, Pressable } = require('react-native');
    const { useOpening } = require('#hooks/ui/useOpening');
    // One opening's picks, toggled as the real sheet's are, handed to Done.
    const Picks = ({
      title,
      items,
      initialSelected,
      toggle,
      onDone,
    }: MultiSelectChipSheetProps<string>) => {
      const [picked, setPicked] = R.useState([...initialSelected]);
      return (
        <View testID="multi-select-sheet">
          <Text>{title}</Text>
          {items.map(item => (
            <Pressable
              key={item.id}
              onPress={() =>
                setPicked((prev: string[]) =>
                  toggle
                    ? toggle(prev, item.id)
                    : prev.includes(item.id)
                    ? prev.filter(id => id !== item.id)
                    : [...prev, item.id],
                )
              }
            >
              <Text>{item.label}</Text>
            </Pressable>
          ))}
          <Pressable testID="sheet-done" onPress={() => onDone(picked)}>
            <Text>Done</Text>
          </Pressable>
        </View>
      );
    };
    return {
      MultiSelectChipSheet: (props: MultiSelectChipSheetProps<string>) => {
        const opening = useOpening(props.visible);
        return props.visible && opening ? (
          <Picks key={opening.id} {...props} />
        ) : null;
      },
    };
  },
);

const defaultProps = {
  existingRestrictions: [],
  onAdd: jest.fn().mockResolvedValue(true),
  onRemove: jest.fn(),
  onChangeDiets: jest.fn().mockResolvedValue(true),
};

describe('DietaryRestrictionSelector', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders all restriction sections', () => {
    render(<DietaryRestrictionSelector {...defaultProps} />);
    expect(screen.getByText('Diet')).toBeTruthy();
    expect(screen.getByText('Dietary Constraints')).toBeTruthy();
    expect(screen.getByText('Allergies & Intolerances')).toBeTruthy();
    expect(screen.getByText('Health Goals')).toBeTruthy();
  });

  it('shows empty messages when no restrictions exist', () => {
    render(<DietaryRestrictionSelector {...defaultProps} />);
    expect(screen.getByText('No diet selected yet')).toBeTruthy();
    expect(screen.getByText('No constraints added yet')).toBeTruthy();
    expect(screen.getByText('No allergies added yet')).toBeTruthy();
    expect(screen.getByText('No health goals added yet')).toBeTruthy();
  });

  it('renders the lifestyle diet in the Diet section and constraints separately', () => {
    const restrictions = [
      {
        id: 'r1',
        diet: Diet.Vegan,
        intolerance: null,
        healthGoal: null,
        item: null,
        severity: RestrictionSeverity.Preference,
      },
      {
        id: 'r2',
        diet: Diet.GlutenFree,
        intolerance: null,
        healthGoal: null,
        item: null,
        severity: RestrictionSeverity.Preference,
      },
    ];
    render(
      <DietaryRestrictionSelector
        {...defaultProps}
        existingRestrictions={restrictions}
      />,
    );
    // Lifestyle diet shows (Diet section); constraint shows (Constraints section)
    expect(screen.getByText('Vegan')).toBeTruthy();
    expect(screen.getByText('Gluten Free')).toBeTruthy();
  });

  it('keeps one animal-food diet and one eating style', async () => {
    const user = userEvent.setup();
    render(
      <DietaryRestrictionSelector
        {...defaultProps}
        existingRestrictions={[
          {
            id: 'r-veg',
            diet: Diet.Vegetarian,
            intolerance: null,
            healthGoal: null,
            item: null,
            severity: RestrictionSeverity.Preference,
          },
        ]}
      />,
    );

    await user.press(screen.getByTestId('add-Diet'));
    await user.press(screen.getByText(t('recipes.diet.KETO')));
    await user.press(screen.getByText(t('labels.vegan')));
    await user.press(screen.getByTestId('sheet-done'));

    // Keto sits beside the diet held; Vegan replaces Vegetarian.
    expect(defaultProps.onChangeDiets).toHaveBeenCalledWith(
      [Diet.Keto, Diet.Vegan],
      ['r-veg'],
    );
  });

  it('renders existing intolerance restrictions', () => {
    const restrictions = [
      {
        id: 'r3',
        diet: null,
        intolerance: Intolerance.Dairy,
        healthGoal: null,
        item: null,
        severity: RestrictionSeverity.Preference,
      },
    ];
    render(
      <DietaryRestrictionSelector
        {...defaultProps}
        existingRestrictions={restrictions}
      />,
    );
    expect(screen.getByText('Dairy')).toBeTruthy();
  });

  it('says whether an allergen is an allergy or an intolerance', () => {
    const restrictions = [
      {
        id: 'r-peanut',
        diet: null,
        intolerance: Intolerance.Peanut,
        healthGoal: null,
        item: null,
        severity: RestrictionSeverity.Allergy,
      },
      {
        id: 'r-dairy',
        diet: null,
        intolerance: Intolerance.Dairy,
        healthGoal: null,
        item: null,
        severity: RestrictionSeverity.Intolerance,
      },
    ];
    render(
      <DietaryRestrictionSelector
        {...defaultProps}
        existingRestrictions={restrictions}
      />,
    );
    expect(screen.getByText('Peanut (allergy)')).toBeTruthy();
    expect(screen.getByText('Dairy (intolerance)')).toBeTruthy();
  });

  it('renders existing health goal restrictions', () => {
    const restrictions = [
      {
        id: 'r4',
        diet: null,
        intolerance: null,
        healthGoal: HealthGoal.LowCarb,
        item: null,
        severity: RestrictionSeverity.Preference,
      },
    ];
    render(
      <DietaryRestrictionSelector
        {...defaultProps}
        existingRestrictions={restrictions}
      />,
    );
    expect(screen.getByText('Low Carb')).toBeTruthy();
  });

  it('renders add buttons for each section', () => {
    render(<DietaryRestrictionSelector {...defaultProps} />);
    expect(screen.getByTestId('add-Diet')).toBeTruthy();
    expect(screen.getByTestId('add-Dietary Constraints')).toBeTruthy();
    expect(screen.getByTestId('add-Allergies & Intolerances')).toBeTruthy();
    expect(screen.getByTestId('add-Health Goals')).toBeTruthy();
  });

  it('renders remove buttons for existing restrictions', () => {
    const restrictions = [
      {
        id: 'r1',
        diet: Diet.Vegetarian,
        intolerance: null,
        healthGoal: null,
        item: null,
        severity: RestrictionSeverity.Preference,
      },
    ];
    render(
      <DietaryRestrictionSelector
        {...defaultProps}
        existingRestrictions={restrictions}
      />,
    );
    expect(screen.getByTestId('remove-r1')).toBeTruthy();
  });

  it('calls onRemove when remove button is pressed', async () => {
    const user = userEvent.setup();
    const restrictions = [
      {
        id: 'r1',
        diet: Diet.Vegetarian,
        intolerance: null,
        healthGoal: null,
        item: null,
        severity: RestrictionSeverity.Preference,
      },
    ];
    render(
      <DietaryRestrictionSelector
        {...defaultProps}
        existingRestrictions={restrictions}
      />,
    );
    await user.press(screen.getByTestId('remove-r1'));
    // The row as shown, so the confirmation can name it.
    expect(defaultProps.onRemove).toHaveBeenCalledWith({
      id: 'r1',
      label: 'Vegetarian',
    });
  });

  it('lists avoided foods by name, saying how strict a stricter one is', () => {
    render(
      <DietaryRestrictionSelector
        {...defaultProps}
        existingRestrictions={[
          {
            id: 'r-bacon',
            diet: null,
            intolerance: null,
            healthGoal: null,
            item: { id: 'bacon', name: 'Bacon' },
            severity: RestrictionSeverity.Preference,
          },
          {
            id: 'r-shrimp',
            diet: null,
            intolerance: null,
            healthGoal: null,
            item: { id: 'shrimp', name: 'Shrimp' },
            severity: RestrictionSeverity.Allergy,
          },
        ]}
      />,
    );

    expect(screen.getByText('Bacon')).toBeTruthy();
    expect(
      screen.getByText(t('dietaryProfile.avoidAllergy', { name: 'Shrimp' })),
    ).toBeTruthy();
  });

  it('adds a picked food as an avoided item at the chosen severity', async () => {
    const onAdd = jest.fn().mockResolvedValue(true);
    render(<DietaryRestrictionSelector {...defaultProps} onAdd={onAdd} />);

    await expect(
      mockAvoidPick.pick?.(
        { id: 'bacon', name: 'Bacon' },
        RestrictionSeverity.Allergy,
      ),
    ).resolves.toBe(true);
    expect(onAdd).toHaveBeenCalledWith(
      [{ item: 'bacon' }],
      RestrictionSeverity.Allergy,
    );
  });
});
