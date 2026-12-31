import React from 'react';
import { View } from 'react-native';
import { useRoute } from '@react-navigation/native';
import { Controller, useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { Icon } from '#components/atoms/Icon';
import { PasswordInput } from '#components/molecules/PasswordInput';
import { Button } from '#components/molecules/Button';
import { ErrorState } from '#components/molecules/ErrorState';
import { Loading } from '#components/molecules/Loading';
import { useResetPasswordLink } from '#features/auth/hooks/useResetPasswordLink';
import { reportValidationErrors } from '#utils/validation/common';
import { resetPasswordSchema } from '#utils/validation/auth';
import { useAuthNavigation } from '#features/auth/screens/useAuthNavigation';
import { Text } from '#components/atoms/Text';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useIsLoggedOut } from '#hooks/auth/useIsLoggedOut';
import { Screen } from '#components/templates/Screen';
import { authTestIDs } from '#features/auth/testIDs';

interface ResetPasswordRouteParams {
  token: string;
}

interface ResetPasswordForm {
  newPassword: string;
  confirmPassword: string;
}

export const ResetPasswordScreen: React.FC = () => {
  const route = useRoute();
  const { token } = (route.params ?? {}) as Partial<ResetPasswordRouteParams>;
  // Another link opened over this one is checked, and filled in, from the start.
  return <ResetPasswordForLink key={token} token={token} />;
};

const ResetPasswordForLink: React.FC<Partial<ResetPasswordRouteParams>> = ({
  token,
}) => {
  const { t } = useTranslation('auth');
  const { goBack } = useAppNavigation();
  const { replaceWithLogin } = useAuthNavigation();
  const isLoggedOut = useIsLoggedOut();

  const { link, checkAgain, resetting, reset } = useResetPasswordLink(token);

  const form = useForm<ResetPasswordForm>({
    resolver: yupResolver(resetPasswordSchema),
    defaultValues: {
      newPassword: '',
      confirmPassword: '',
    },
  });

  const onSubmit = ({ newPassword }: ResetPasswordForm) =>
    reset(newPassword, message => form.setError('newPassword', { message }));

  if (link.status === 'done') {
    return (
      <Screen
        testID={authTestIDs.resetPasswordDoneView}
        header={{ close: goBack }}
        scroll="none"
      >
        <View style={styles.content}>
          <View style={styles.iconContainer}>
            <Icon name="checkmark-circle-outline" size="2xl" tone="success" />
          </View>
          <Text
            role="subheading"
            accessibilityRole="header"
            align="center"
            style={styles.title}
          >
            {t('auth.resetPasswordDoneTitle')}
          </Text>
          <Text
            role="body"
            tone="secondary"
            align="center"
            style={styles.subtitle}
          >
            {t('auth.resetPasswordDoneBody')}
          </Text>

          <Button
            variant="primary"
            onPress={replaceWithLogin}
            style={styles.buttonSpacing}
            testID={authTestIDs.resetPasswordSignInButton}
          >
            {t('auth.signIn')}
          </Button>
        </View>
      </Screen>
    );
  }

  if (link.status === 'invalid') {
    return (
      <Screen
        testID={authTestIDs.resetPasswordInvalidLinkView}
        header={{ close: goBack }}
        scroll="none"
      >
        <View style={styles.content}>
          <View style={styles.iconContainer}>
            <Icon name="close-circle-outline" size="2xl" tone="error" />
          </View>
          <Text
            role="subheading"
            accessibilityRole="header"
            align="center"
            style={styles.title}
          >
            {t('auth.invalidResetLinkTitle')}
          </Text>
          <Text
            role="body"
            tone="secondary"
            align="center"
            style={styles.subtitle}
          >
            {t('auth.invalidResetLinkSubtitle')}
          </Text>

          {/* Signed in, there is no sign-in screen to return to. */}
          <Button
            variant="primary"
            onPress={isLoggedOut ? replaceWithLogin : goBack}
            style={styles.buttonSpacing}
          >
            {isLoggedOut ? t('auth.backToSignIn') : t('labels.goBack')}
          </Button>
        </View>
      </Screen>
    );
  }

  if (link.status === 'unchecked') {
    return (
      <Screen header={{ close: goBack }} scroll="none">
        <ErrorState
          icon="cloud-offline-outline"
          severity="warning"
          title={t('dataState.errorTitle')}
          message={link.reason}
          onRetry={checkAgain}
          alignment="center"
        />
      </Screen>
    );
  }

  if (link.status === 'checking') {
    return (
      <Screen
        testID={authTestIDs.resetPasswordCheckingView}
        header={{ close: goBack }}
        scroll="none"
      >
        <View style={styles.content}>
          <Loading />
        </View>
      </Screen>
    );
  }

  return (
    <Screen testID={authTestIDs.resetPasswordScreen} header={{ close: goBack }}>
      <View style={styles.formContent}>
        <View style={styles.iconContainer}>
          <Icon name="lock-closed-outline" size="2xl" tone="primary" />
        </View>

        <Text
          role="subheading"
          accessibilityRole="header"
          align="center"
          style={styles.title}
        >
          {t('auth.resetPasswordTitle')}
        </Text>
        <Text
          role="body"
          tone="secondary"
          align="center"
          style={styles.subtitle}
        >
          {t('auth.resetPasswordSubtitle')}
        </Text>
        {isLoggedOut ? null : (
          <Text
            role="body"
            tone="secondary"
            align="center"
            style={styles.subtitle}
            testID={authTestIDs.resetPasswordSignsOutNote}
          >
            {t('auth.resetPasswordSignsOutNote')}
          </Text>
        )}

        <View style={styles.form}>
          <View>
            <Text role="bodyStrong" style={styles.label}>
              {t('auth.newPassword')}
            </Text>
            <Controller
              control={form.control}
              name="newPassword"
              // The match rule reports on the confirmation.
              rules={{ deps: ['confirmPassword'] }}
              render={({ field, fieldState }) => (
                <PasswordInput
                  ref={field.ref}
                  purpose="new"
                  accessibilityLabel={t('auth.newPassword')}
                  value={field.value}
                  onChangeText={field.onChange}
                  onBlur={field.onBlur}
                  placeholder={t('auth.newPasswordPlaceholder')}
                  errorMessage={fieldState.error?.message}
                  editable={!resetting}
                  testID={authTestIDs.resetPasswordNewInput}
                  returnKeyType="next"
                  // Hand focus straight to the confirmation without letting
                  // the keyboard drop and re-open in between.
                  submitBehavior="submit"
                  onSubmitEditing={() => form.setFocus('confirmPassword')}
                />
              )}
            />
          </View>

          <View>
            <Text role="bodyStrong" style={styles.label}>
              {t('auth.confirmPassword')}
            </Text>
            <Controller
              control={form.control}
              name="confirmPassword"
              render={({ field, fieldState }) => (
                <PasswordInput
                  ref={field.ref}
                  purpose="new"
                  accessibilityLabel={t('auth.confirmPassword')}
                  returnKeyType="done"
                  value={field.value}
                  onChangeText={field.onChange}
                  onBlur={field.onBlur}
                  placeholder={t('auth.confirmPasswordPlaceholder')}
                  errorMessage={fieldState.error?.message}
                  editable={!resetting}
                  testID={authTestIDs.resetPasswordConfirmInput}
                />
              )}
            />
          </View>

          <Button
            variant="primary"
            onPress={form.handleSubmit(onSubmit, reportValidationErrors)}
            loading={resetting}
            testID={authTestIDs.resetPasswordSubmitButton}
          >
            {t('auth.resetPasswordButton')}
          </Button>
        </View>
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
  // `flexGrow`, not `flex`: inside a scroller `flex: 1` pins the box to the
  // viewport, so taller content overflows instead of scrolling.
  formContent: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: theme.spacing.xl,
  },
  iconContainer: {
    marginBottom: theme.spacing.xl,
  },
  title: {
    marginBottom: theme.spacing.base,
  },
  subtitle: {
    marginBottom: theme.spacing.xl,
  },
  form: {
    width: '100%',
    maxWidth: 320,
    gap: theme.layout.stackGap,
  },
  label: {
    marginBottom: theme.spacing.sm,
  },
  buttonSpacing: {
    marginTop: theme.spacing.base,
  },
}));
