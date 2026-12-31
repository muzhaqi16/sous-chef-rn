import React, { useState } from 'react';
import { useTranslation } from '#i18n';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { OnboardingStepScaffold } from '#features/onboarding/components/OnboardingStepScaffold';
import { CompletionHero } from '#features/onboarding/components/CompletionHero';
import { SetupSummary } from '#features/onboarding/components/SetupSummary';
import { OnboardingOffers } from '#features/onboarding/components/OnboardingOffers';
import { useSelectedHomeId, useUpdateUser, useUser } from '#store/useAppStore';
import { useCompleteOnboarding } from '#features/onboarding/hooks/useCompleteOnboarding';
import { useScreenTransition } from '#hooks/performance/useScreenTransition';
import { Text } from '#components/atoms/Text';
import { onboardingTestIDs } from '#features/onboarding/testIDs';
import { useOnboardingSummary } from '#features/onboarding/hooks/useOnboardingSummary';
import { tutorialSession } from '#hooks/app/tutorialSession';
import { useHouseholdAnswer } from '#features/onboarding/hooks/useHouseholdAnswer';
import { useOnboardingNavigation } from './useOnboardingNavigation';

export const OnboardingCompleteScreen = () => {
  const { t } = useTranslation('onboarding');
  useScreenTransition('OnboardingCompleteScreen');
  const user = useUser();
  const updateUser = useUpdateUser();
  const [isCompleting, setIsCompleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { completeOnboarding } = useCompleteOnboarding(user?.id);
  const summary = useOnboardingSummary();
  const household = useHouseholdAnswer();
  const { changeAnswer } = useOnboardingNavigation();
  const homeId = useSelectedHomeId();

  /** True once onboarding is done; the main app then mounts by itself. */
  const handleComplete = async (): Promise<boolean> => {
    if (!user?.id) {
      setError(t('onBoarding.userNotFoundError'));
      return false;
    }

    setIsCompleting(true);
    setError(null);

    // A failure is alerted by the hook; the inline copy keeps it on screen.
    if (!(await completeOnboarding())) {
      setError(t('onBoarding.completeOnboardingError'));
      setIsCompleting(false);
      return false;
    }

    // Success — RootNavigator auto-navigates to main_app once isOnboarded = true.
    // The app it opens on shows no tip unasked this session.
    tutorialSession.noteOnboardingFinished();
    updateUser({ isOnboarded: true });
    setIsCompleting(false);
    return true;
  };

  // Notifications are asked about once the pantry shows dated food, and the
  // pantry's recipes on Today, not here.
  const handleGetStarted = () => {
    void handleComplete();
  };

  return (
    // The hero carries the title: nothing is behind this screen to go back to.
    <OnboardingStepScaffold
      primary={{
        label: t('labels.getStarted'),
        onPress: handleGetStarted,
        loading: isCompleting,
      }}
      testID={onboardingTestIDs.completeScreen}
    >
      <View style={styles.container}>
        <View style={styles.summary}>
          <CompletionHero
            subtitle={
              summary.homeAndPantry
                ? t('onBoarding.completeSubtitle')
                : t('onBoarding.readyToStart')
            }
          />
          <SetupSummary
            summary={summary}
            onChangeCooksFor={count => {
              void household.answer(count);
            }}
            onChangeDietary={() => changeAnswer('Dietary')}
          />
        </View>

        <OnboardingOffers homeId={homeId} cooksFor={summary.cooksFor} />

        <View style={styles.closing}>
          <Text
            role="caption"
            tone="secondary"
            align="center"
            style={styles.infoText}
          >
            {t('onBoarding.completeInfo')}
          </Text>

          {!!error && (
            <View style={styles.errorContainer}>
              <Text role="error" tone="error" align="center">
                {error}
              </Text>
            </View>
          )}
        </View>
      </View>
    </OnboardingStepScaffold>
  );
};

const styles = StyleSheet.create(theme => ({
  container: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: theme.spacing.xl,
    gap: theme.spacing.xl,
  },
  summary: {
    alignSelf: 'stretch',
  },
  // The note under the offers, and why finishing failed.
  closing: {
    alignSelf: 'stretch',
    gap: theme.spacing.md,
  },
  infoText: {
    paddingHorizontal: theme.spacing.xl,
  },
  errorContainer: {
    paddingHorizontal: theme.spacing.lg,
  },
}));
