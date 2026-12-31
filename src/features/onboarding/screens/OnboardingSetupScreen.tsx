import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { Text } from '#components/atoms/Text';
import { Button } from '#components/molecules/Button';
import { OnboardingErrorBoundary } from '#components/providers/ScreenErrorBoundary';
import { useScreenTransition } from '#hooks/performance/useScreenTransition';
import { OnboardingStepScaffold } from '#features/onboarding/components/OnboardingStepScaffold';
import { InviteCard } from '#features/onboarding/components/InviteCard';
import { useAcceptInvite } from '#features/onboarding/hooks/useAcceptInvite';
import {
  startOnboardingSetup,
  useOnboardingSetup,
} from '#features/onboarding/hooks/useOnboardingSetup';
import { onboardingTestIDs } from '#features/onboarding/testIDs';
import { useOnboardingNavigation } from './useOnboardingNavigation';
import { useOnboardingInvites } from '#features/onboarding/hooks/useOnboardingInvites';

const OnboardingSetupScreenComponent = () => {
  const { t } = useTranslation('onboarding');
  useScreenTransition('OnboardingSetupScreen');
  const setup = useOnboardingSetup();
  const { invites, refetch } = useOnboardingInvites();
  const { navigateToNextStep } = useOnboardingNavigation();
  const { accept, accepting } = useAcceptInvite({
    onJoined: () => navigateToNextStep('OnboardingSetup'),
    onRefused: refetch,
  });
  // An accepted invitation is not pending while its home is read in.
  const shown =
    accepting && !invites.some(invite => invite.id === accepting.id)
      ? [accepting, ...invites]
      : invites;

  // Setup runs on while the questions are answered.
  const choose = (createMissingHome: boolean) => {
    startOnboardingSetup(setup.run, createMissingHome);
    navigateToNextStep('OnboardingSetup');
  };

  return (
    <OnboardingStepScaffold
      title={t('onBoarding.pendingInvitesTitle')}
      question={t('onBoarding.pendingInvitesSubtitle')}
      primary={{
        label: t('onBoarding.createOwnHome'),
        onPress: () => choose(true),
        variant: 'secondary',
        disabled: !!accepting,
        testID: onboardingTestIDs.setupCreateHome,
      }}
      testID={onboardingTestIDs.setupScreen}
    >
      {shown.length > 0 ? (
        <View style={styles.invites}>
          <Text role="bodyStrong">{t('labels.pendingInvitations')}</Text>
          {shown.map(invite => (
            <InviteCard
              key={invite.id}
              invite={invite}
              onAccept={() => {
                void accept(invite);
              }}
              accepting={accepting?.id === invite.id}
              disabled={!!accepting}
            />
          ))}
        </View>
      ) : null}
      <Button
        title={t('onBoarding.skipForNow')}
        onPress={() => choose(false)}
        variant="ghost"
        disabled={!!accepting}
        testID={onboardingTestIDs.setupSkipHome}
      />
    </OnboardingStepScaffold>
  );
};

/**
 * Opened by the setup runner when the account has no home and invitations
 * wait: join one, make a home of one's own, or neither for now.
 */
export const OnboardingSetupScreen = () => (
  <OnboardingErrorBoundary>
    <OnboardingSetupScreenComponent />
  </OnboardingErrorBoundary>
);

const styles = StyleSheet.create(theme => ({
  invites: {
    marginVertical: theme.spacing.lg,
    gap: theme.spacing.md,
  },
}));
