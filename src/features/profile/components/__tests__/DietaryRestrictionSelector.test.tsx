'use no memo';
import React from 'react';
import { translateIn } from '#i18n';
import {
  act,
  fireEvent,
  screen,
  userEvent,
} from '@testing-library/react-native';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import {
  Diet,
  Intolerance,
  HealthGoal,
  RestrictionSeverity,
} from '#graphql/generated/schemaTypes';
import { profileTestIDs } from '#features/profile/testIDs';
import { SearchCatalogFoodsDocument } from '#features/profile/hooks/useFoodSearch.generated';
import { SEARCH_QUIET_MS } from '#features/profile/ui/FoodPicker';
import { DietaryRestrictionSelector } from '#features/profile/components/DietaryRestrictionSelector';
import type { DietaryProfileSheet } from '#features/profile/components/DietaryRestrictionSelector';
import { useActiveSheet } from '#hooks/ui/useActiveSheet';

const t = translateIn('profile');

const add = (section: string) =>
  screen.getByLabelText(t('labels.addNamed', { name: section }));

const defaultProps = {
  existingRestrictions: [],
  onAdd: jest.fn().mockResolvedValue(true),
  onRemove: jest.fn(),
  onChangeSeverity: jest.fn().mockResolvedValue('saved'),
  onChangeDiets: jest.fn().mockResolvedValue(true),
};

/** The selector over the one open sheet its screen holds. */
function Selector(
  props: Omit<
    React.ComponentProps<typeof DietaryRestrictionSelector>,
    'sheets'
  >,
) {
  const sheets = useActiveSheet<DietaryProfileSheet>();
  return <DietaryRestrictionSelector {...props} sheets={sheets} />;
}

describe('DietaryRestrictionSelector', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('renders all restriction sections', () => {
    renderOnDevice(<Selector {...defaultProps} />);
    expect(screen.getByText('Diet')).toBeTruthy();
    expect(screen.getByText('Dietary constraints')).toBeTruthy();
    expect(screen.getByText('Allergies & intolerances')).toBeTruthy();
    expect(screen.getByText('Health goals')).toBeTruthy();
  });

  it('shows empty messages when no restrictions exist', () => {
    renderOnDevice(<Selector {...defaultProps} />);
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
    renderOnDevice(
      <Selector {...defaultProps} existingRestrictions={restrictions} />,
    );
    // Lifestyle diet shows (Diet section); constraint shows (Constraints section)
    expect(screen.getByText('Vegan')).toBeTruthy();
    expect(screen.getByText('Gluten free')).toBeTruthy();
  });

  it('keeps one animal-food diet and one eating style', async () => {
    const user = userEvent.setup();
    renderOnDevice(
      <Selector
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

    await user.press(add('Diet'));
    await user.press(screen.getByText(t('recipes.diet.KETO')));
    await user.press(screen.getByText(t('labels.vegan')));
    await user.press(screen.getByRole('button', { name: t('labels.done') }));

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
    renderOnDevice(
      <Selector {...defaultProps} existingRestrictions={restrictions} />,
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
    renderOnDevice(
      <Selector {...defaultProps} existingRestrictions={restrictions} />,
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
    renderOnDevice(
      <Selector {...defaultProps} existingRestrictions={restrictions} />,
    );
    expect(screen.getByText('Low carb')).toBeTruthy();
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
    renderOnDevice(
      <Selector {...defaultProps} existingRestrictions={restrictions} />,
    );
    await user.press(
      screen.getByLabelText(t('a11y.removeNamed', { name: 'Vegetarian' })),
    );
    // The row as shown, so the confirmation can name it.
    expect(defaultProps.onRemove).toHaveBeenCalledWith({
      id: 'r1',
      label: 'Vegetarian',
    });
  });

  it('lists avoided foods by name, saying how strict a stricter one is', () => {
    renderOnDevice(
      <Selector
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
    jest.useFakeTimers();
    const onAdd = jest.fn().mockResolvedValue(true);
    const server = new EdgeServer().answers(SearchCatalogFoodsDocument, {
      searchItemsConnection: {
        edges: [{ node: { id: 'bacon', name: 'Bacon' } }],
      },
    });
    renderOnDevice(<Selector {...defaultProps} onAdd={onAdd} />, {
      link: server.link,
    });

    fireEvent.press(add(t('dietaryProfile.avoidTitle')));
    fireEvent.press(
      screen.getByText(t('dietaryProfile.avoidSeverity.allergy')),
    );
    fireEvent.changeText(
      screen.getByTestId(profileTestIDs.foodSearchInput),
      'bacon',
    );
    // The field's pause, then the 0 ms timer the term it reports sets.
    await act(() => jest.advanceTimersByTimeAsync(SEARCH_QUIET_MS));
    await act(() => jest.advanceTimersByTimeAsync(0));
    await server.requested(SearchCatalogFoodsDocument);
    await server.answered(SearchCatalogFoodsDocument);
    fireEvent.press(screen.getByText('Bacon'));
    await act(async () => {
      await onAdd.mock.results.at(-1)?.value;
    });

    expect(onAdd).toHaveBeenCalledWith(
      [{ item: 'bacon' }],
      RestrictionSeverity.Allergy,
    );
  });
});
