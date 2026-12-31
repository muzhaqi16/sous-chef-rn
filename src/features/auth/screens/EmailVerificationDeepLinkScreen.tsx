import React, { useEffect } from 'react';
import { useTranslation } from '#i18n';
import { View } from 'react-native';
import { Button } from '#components/molecules/Button';
import { useRoute } from '@react-navigation/native';
import { StyleSheet } from 'react-native-unistyles';
import { Icon } from '#components/atoms/Icon';
import { useAccountUser } from '#store/useAppStore';
import { useAuthNavigation } from '#features/auth/screens/useAuthNavigation';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useVerifyEmailLink } from '#features/auth/hooks/useVerifyEmailLink';
import { SousChefLoader } from '#components/atoms/SousChefLoader';
import { Text } from '#components/atoms/Text';
import { Screen } from '#components/templates/Screen';
import { authTestIDs } from '#features/auth/testIDs';

interface EmailVerificationRouteParams {
  token: string;
}

/** Long enough for the success state to register before the screen changes. */
const HANDOFF_DELAY_MS = 1500;

export const EmailVerificationDeepLinkScreen: React.FC = () => {
  const { t } = useTranslation('auth');
  const route = useRoute();
  // The facade's `goBack` is guarded; the raw one logs "GO_BACK was not handled"
  // when this screen is the only route, the normal shape for a cold link start.
  const { goBack: dismiss } = useAppNavigation();
  const { navigateToLogin, replaceWithLogin } = useAuthNavigation();
  const user = useAccountUser();

  const { token } = (route.params ??
    {}) as Partial<EmailVerificationRouteParams>;

  const { outcome, isRetrying, retry } = useVerifyEmailLink(token);
  const isVerified = outcome?.status === 'verified';
  const userId = user?.id;

  // Held briefly so the success state registers; the cleanup cancels the pending
  // hand-off, so dismissing the screen doesn't navigate a second later.

  // `verifyEmail` returns the user but no tokens, so a link from the registration
  // mail activates the account with no session and signing in is next; a user who
  // already had one is moved along by the root navigator re-deriving its target.

  // Both branches REMOVE this screen rather than navigate over it. The deep-link
  // group has no `if`, so left on the stack it outlives the `Auth` group and
  // resurfaces as the top route after login, with nothing beneath it.
  useEffect(() => {
    if (!isVerified) return;
    const id = setTimeout(() => {
      if (!userId) {
        replaceWithLogin();
        return;
      }
      dismiss();
    }, HANDOFF_DELAY_MS);
    return () => clearTimeout(id);
  }, [isVerified, userId, replaceWithLogin, dismiss]);

  return (
    <Screen header={{ close: dismiss }} scroll="none">
      <View style={styles.content}>
        {outcome === null && (
          <>
            <SousChefLoader
              size="small"
              showBrand={false}
              message={t('auth.verifyingEmail')}
            />
            <Text
              role="body"
              tone="secondary"
              align="center"
              style={styles.subtitle}
            >
              {t('auth.verifyingEmailSubtitle')}
            </Text>
          </>
        )}

        {!!isVerified && (
          <>
            <View style={styles.iconContainer}>
              <Icon name="checkmark-circle" size="2xl" tone="success" />
            </View>
            <Text
              role="subheading"
              accessibilityRole="header"
              align="center"
              style={styles.title}
            >
              {t('auth.emailVerifiedTitle')}
            </Text>
            <Text
              role="body"
              tone="secondary"
              align="center"
              style={styles.subtitle}
            >
              {t('auth.emailVerifiedDescription')}
              {/* Verification opens no session, so a link followed from the
                  registration mail has no user to describe the next step for —
                  that account signs in from here. */}
              {!userId
                ? t('auth.emailVerifiedSignIn')
                : user.isOnboarded
                ? t('auth.emailVerifiedCanAccess')
                : t('auth.emailVerifiedCompleteSetup')}
            </Text>

            {!userId && (
              <View style={styles.actions}>
                <Button
                  title={t('auth.signIn')}
                  onPress={navigateToLogin}
                  testID={authTestIDs.emailVerifiedSignInButton}
                />
              </View>
            )}
          </>
        )}

        {outcome?.status === 'failed' && (
          <>
            <View style={styles.iconContainer}>
              <Icon name="close-circle-outline" size="2xl" tone="error" />
            </View>
            <Text
              role="subheading"
              accessibilityRole="header"
              align="center"
              style={styles.title}
            >
              {t('auth.verificationFailedTitle')}
            </Text>
            <Text
              role="body"
              tone="secondary"
              align="center"
              style={styles.subtitle}
            >
              {outcome.reason}
            </Text>

            <View style={styles.actions}>
              <Button
                title={t('auth.tryAgain')}
                onPress={retry}
                loading={isRetrying}
                testID={authTestIDs.emailVerificationRetryButton}
              />
            </View>
          </>
        )}
      </View>
    </Screen>
  );
};

const styles = StyleSheet.create(theme => ({
  content: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: theme.spacing.xl,
  },
  iconContainer: {
    marginBottom: theme.spacing.xl,
  },
  title: {
    marginTop: theme.spacing.md,
  },
  subtitle: {
    marginTop: theme.spacing.base,
  },
  actions: {
    marginTop: theme.spacing.xl,
    width: '100%',
  },
}));
