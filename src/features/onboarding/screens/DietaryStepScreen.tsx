import React, { useState } from 'react';
import { View } from 'react-native';
import type { StaticScreenProps } from '@react-navigation/native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import type { Intolerance } from '#domain/diet';
import type { ReligiousDiet } from '#entities/account/domain/account';
import { Reveal } from '#components/atoms/Reveal';
import { ReligiousDietPicker } from '#features/profile/ui/ReligiousDietPicker';
import { Text } from '#components/atoms/Text';
import { Chip } from '#components/molecules/Chip';
import { Button } from '#components/molecules/Button';
import { SegmentedControl } from '#components/molecules/SegmentedControl';
import { useScreenTransition } from '#hooks/performance/useScreenTransition';
import {
  INTOLERANCE_OPTIONS_MAJOR_FIRST,
  LIFESTYLE_DIET_OPTIONS,
  SEVERITY_LABEL_KEYS,
  withDietToggled,
} from '#domain/dietary';
import { useDietarySharing } from '#features/profile/hooks/useDietarySharing';
import { AvoidFoodSheet } from '#features/profile/ui/AvoidFoodSheet';
import { OnboardingStepScaffold } from '#features/onboarding/components/OnboardingStepScaffold';
import {
  useDietaryIntake,
  type IntakeOutcome,
} from '#features/onboarding/hooks/useDietaryIntake';
import type {
  AllergenSeverity,
  DietarySelection,
  HeldAnswers,
} from '#features/onboarding/domain/dietarySelection';
import { useUsesWithoutAccount } from '#store/useAppStore';
import { onboardingTestIDs } from '#features/onboarding/testIDs';
import { useOnboardingNavigation } from './useOnboardingNavigation';

/** An allergen's choice: allergy (stricter, so the default) or intolerance. */
const ALLERGEN_SEVERITIES: readonly AllergenSeverity[] = [
  'ALLERGY',
  'INTOLERANCE',
];

/** Opened from the completion summary, the step saves and returns there. */
type DietaryStepParams = { returnTo?: 'OnboardingComplete' } | undefined;

/**
 * Allergies, diets and foods to avoid, tapped, never typed except for the food
 * search. Only what the profile already holds starts selected, and nothing
 * is saved until Continue.
 */
export const DietaryStepScreen = ({
  route,
}: Partial<StaticScreenProps<DietaryStepParams>>) => {
  const { t } = useTranslation('onboarding');
  useScreenTransition('DietaryStepScreen');
  const { navigateToNextStep, navigateToPreviousStep, backToSummary } =
    useOnboardingNavigation();
  const fromSummary = route?.params?.returnTo === 'OnboardingComplete';
  const onDone = () =>
    fromSummary ? backToSummary() : navigateToNextStep('Dietary');
  const { save, held } = useDietaryIntake();
  const { homes } = useDietarySharing();
  const withoutAccount = useUsesWithoutAccount();
  const [allergens, setAllergens] = useState<DietarySelection['allergens']>([]);
  const [diets, setDiets] = useState<DietarySelection['diets']>([]);
  const [religiousDiet, setReligiousDiet] = useState<ReligiousDiet | null>(
    null,
  );
  const [foods, setFoods] = useState<DietarySelection['foods']>([]);
  const [avoidSheetVisible, setAvoidSheetVisible] = useState(false);
  const [saving, setSaving] = useState(false);
  const [outcome, setOutcome] = useState<IntakeOutcome | null>(null);
  // What was saved before (a return after a restart) starts selected, unless
  // the user has already picked something.
  const [shown, setShown] = useState<HeldAnswers | null>(null);
  if (
    held &&
    !shown &&
    allergens.length === 0 &&
    diets.length === 0 &&
    foods.length === 0 &&
    religiousDiet === null
  ) {
    setShown(held);
    setAllergens(held.allergens);
    setDiets(held.diets);
    setFoods(held.foods);
    setReligiousDiet(held.religiousDiet);
  }

  const toggleAllergen = (value: Intolerance) =>
    setAllergens(current =>
      current.some(allergen => allergen.value === value)
        ? current.filter(allergen => allergen.value !== value)
        : [...current, { value, severity: 'ALLERGY' }],
    );
  const setSeverity = (value: Intolerance, severity: AllergenSeverity) =>
    setAllergens(current =>
      current.map(allergen =>
        allergen.value === value ? { ...allergen, severity } : allergen,
      ),
    );

  const choices =
    allergens.length + diets.length + foods.length + (religiousDiet ? 1 : 0);

  /** The step starts again from what the profile holds now. */
  const showLatest = () => {
    setShown(null);
    setAllergens([]);
    setDiets([]);
    setFoods([]);
    setReligiousDiet(null);
  };

  const handleContinue = async () => {
    setSaving(true);
    setOutcome(null);
    const left = await save({ allergens, diets, foods, religiousDiet }, shown);
    setSaving(false);
    setOutcome(left);
    if (left === 'saved') onDone();
    if (left === 'changed') showLatest();
  };

  const sharedHomes = homes.filter(home => home.shared).map(home => home.name);

  return (
    <OnboardingStepScaffold
      title={t('onBoarding.dietaryTitle')}
      question={t('onBoarding.dietarySubtitle')}
      onBack={() =>
        fromSummary ? backToSummary() : navigateToPreviousStep('Dietary')
      }
      onSkip={fromSummary ? undefined : () => navigateToNextStep('Dietary')}
      primary={{
        // Says what the tap does with the answers given.
        label:
          choices === 0
            ? t('onBoarding.dietaryNothingToAvoid')
            : t('onBoarding.dietarySaveChoices', { count: choices }),
        onPress: () => {
          void handleContinue();
        },
        loading: saving,
      }}
      testID={onboardingTestIDs.dietaryScreen}
    >
      <View style={styles.sections}>
        <View style={styles.section}>
          <Text role="bodyStrong">{t('onBoarding.dietaryAllergensTitle')}</Text>
          <View style={styles.chips}>
            {INTOLERANCE_OPTIONS_MAJOR_FIRST.map(option => (
              <Chip
                key={option.value}
                label={t(option.labelKey)}
                selected={allergens.some(
                  allergen => allergen.value === option.value,
                )}
                onPress={() => toggleAllergen(option.value)}
              />
            ))}
          </View>
          {/* Each opens as its allergen is picked, so what follows slides
              rather than jumps; a closed one takes no space, so the spacing
              sits inside each. */}
          <View>
            {INTOLERANCE_OPTIONS_MAJOR_FIRST.map(option => {
              const allergen = allergens.find(
                picked => picked.value === option.value,
              );
              return (
                <Reveal key={option.value} open={!!allergen}>
                  {allergen ? (
                    <View style={styles.severity}>
                      <SegmentedControl
                        label={t(option.labelKey)}
                        options={ALLERGEN_SEVERITIES}
                        value={allergen.severity}
                        onChange={severity =>
                          setSeverity(allergen.value, severity)
                        }
                        formatLabel={severity => {
                          const key = SEVERITY_LABEL_KEYS[severity];
                          return key ? t(key) : t('labels.unknown');
                        }}
                        size="compact"
                        testID={onboardingTestIDs.dietarySeverity(
                          allergen.value,
                        )}
                      />
                    </View>
                  ) : null}
                </Reveal>
              );
            })}
          </View>
        </View>

        <View style={styles.section}>
          <Text role="bodyStrong">{t('onBoarding.dietaryDietTitle')}</Text>
          <View style={styles.chips}>
            {LIFESTYLE_DIET_OPTIONS.map(option => (
              <Chip
                key={option.value}
                label={t(option.labelKey)}
                selected={diets.includes(option.value)}
                onPress={() =>
                  setDiets(current => withDietToggled(current, option.value))
                }
              />
            ))}
          </View>

          <ReligiousDietPicker
            value={religiousDiet}
            onChange={setReligiousDiet}
          />
        </View>

        {/* Foods to avoid are found on the server. */}
        {withoutAccount ? null : (
          <View style={styles.section}>
            <Text role="bodyStrong">{t('dietaryProfile.avoidTitle')}</Text>
            {foods.length > 0 ? (
              <View style={styles.chips}>
                {foods.map(food => (
                  <Chip
                    key={food.id}
                    label={food.name}
                    selected
                    onPress={() =>
                      setFoods(current =>
                        current.filter(picked => picked.id !== food.id),
                      )
                    }
                  />
                ))}
              </View>
            ) : null}
            <Button
              title={t('dietaryProfile.avoidSheetTitle')}
              icon="add"
              onPress={() => setAvoidSheetVisible(true)}
              variant="outline"
              testID={onboardingTestIDs.dietaryAddFood}
            />
          </View>
        )}

        {/* The notices follow the choices, just above the step's button. */}
        <View style={styles.notices}>
          <Text role="body">{t('dietaryAlerts.checkLabel')}</Text>
          {withoutAccount ? null : (
            <Text role="body" tone="secondary">
              {sharedHomes.length > 0
                ? t('onBoarding.dietarySharedWith', {
                    homes: sharedHomes.join(', '),
                  })
                : t('onBoarding.dietarySharingGeneric')}
            </Text>
          )}
        </View>

        {outcome === 'changed' || outcome === 'failed' ? (
          <Text role="error" tone="error">
            {t(
              outcome === 'changed'
                ? 'errors.changedElsewhereLatestShown'
                : 'onBoarding.dietarySaveFailed',
            )}
          </Text>
        ) : null}
      </View>
      {/* A sheet, so the search's results stay above the keyboard. */}
      <AvoidFoodSheet
        visible={avoidSheetVisible}
        onDismiss={() => setAvoidSheetVisible(false)}
        avoided={new Map(foods.map(food => [food.id, food.severity]))}
        onPick={(food, severity) => {
          setFoods(current => [
            ...current.filter(picked => picked.id !== food.id),
            { id: food.id, name: food.name, severity },
          ]);
          return Promise.resolve(true);
        }}
      />
    </OnboardingStepScaffold>
  );
};

const styles = StyleSheet.create(theme => ({
  sections: {
    gap: theme.spacing.lg,
  },
  section: {
    gap: theme.spacing.sm,
  },
  notices: {
    gap: theme.spacing.sm,
  },
  // The control carries no margin, so its reveal holds the space on both sides.
  severity: {
    paddingVertical: theme.spacing.sm,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.sm,
  },
}));
