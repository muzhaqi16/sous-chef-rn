import React, { useEffect } from 'react';
import { View } from 'react-native';
import { Screen } from '#components/templates/Screen';
import { StyleSheet } from 'react-native-unistyles';
import { usePostLoginState } from '#store/useAppStore';
import { useAuthPreferences } from '#hooks/auth/useAuthPreferences';
import { useScreenTransition } from '#hooks/performance/useScreenTransition';
import { BiometricSetupView } from '#components/organisms/biometric/BiometricSetupView';
import { useBiometricSetup } from '#components/organisms/biometric/useBiometricSetup';
import { authTestIDs } from '#features/auth/testIDs';
import { useRememberMe } from './useRememberMe';
import { useTranslation } from '#i18n';

/**
 * The post-login set-up step, as its OWN screen between login and the main app
 * so it never renders as a modal over PantryMain: biometric enrolment, or on a
 * device without biometrics, the offer to remember the sign-in. New users
 * enrol in onboarding, settings uses `BiometricSetupModal`; all share the view.
 */
export const PostLoginBiometricScreen = () => {
  useScreenTransition('PostLoginBiometricScreen');
  const { postLoginCredentials, setNavigationState, setPostLoginCredentials } =
    usePostLoginState();

  const finish = () => {
    setPostLoginCredentials(null);
    setNavigationState('main_app');
  };

  // Landing here without credentials leaves nothing to set up.
  useEffect(() => {
    if (!postLoginCredentials) {
      setNavigationState('main_app');
    }
  }, [postLoginCredentials, setNavigationState]);

  return (
    <Screen testID={authTestIDs.postLoginBiometricScreen}>
      <View style={styles.content}>
        {postLoginCredentials?.offer === 'rememberSignIn' ? (
          <RememberSignInStep
            email={postLoginCredentials.email}
            onDone={finish}
          />
        ) : (
          <BiometricStep
            email={postLoginCredentials?.email ?? ''}
            onDone={finish}
          />
        )}
      </View>
    </Screen>
  );
};

interface StepProps {
  email: string;
  onDone: () => void;
}

const BiometricStep: React.FC<StepProps> = ({ email, onDone }) => {
  const { markBiometricEnabled, markBiometricDeclined } = useAuthPreferences();

  const handleComplete = (enabled: boolean, declined?: boolean) => {
    if (enabled) {
      markBiometricEnabled();
    } else if (declined) {
      markBiometricDeclined();
    }
    onDone();
  };

  const bio = useBiometricSetup({
    mode: 'postLogin',
    userEmail: email,
    onComplete: handleComplete,
  });

  return (
    <BiometricSetupView
      iconName={bio.iconName}
      title={bio.title}
      description={bio.description}
      benefits={bio.benefits}
      footer={bio.footer}
      isEnabling={bio.isEnabling}
      enableLabel={bio.enableLabel}
      skipLabel={bio.skipLabel}
      onEnable={bio.handleEnable}
      onSkip={bio.handleSkip}
      testID={authTestIDs.postLoginBiometricView}
    />
  );
};

const RememberSignInStep: React.FC<StepProps> = ({ email, onDone }) => {
  const { t } = useTranslation('auth');
  const { isSaving, remember, decline } = useRememberMe(onDone);

  return (
    <BiometricSetupView
      iconName="key-outline"
      title={t('rememberMe.title')}
      description={t('rememberMe.body', { email })}
      isEnabling={isSaving}
      enableLabel={t('rememberMe.remember')}
      skipLabel={t('rememberMe.notNow')}
      onEnable={() => {
        void remember(email);
      }}
      onSkip={decline}
      testID={authTestIDs.postLoginRememberView}
    />
  );
};

const styles = StyleSheet.create(theme => ({
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: theme.spacing.xl,
  },
}));
