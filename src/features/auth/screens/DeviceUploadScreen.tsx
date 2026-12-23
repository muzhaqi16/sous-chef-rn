import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Icon } from '#components/atoms/Icon';
import { ProgressBar } from '#components/atoms/ProgressBar';
import { Text } from '#components/atoms/Text';
import { Button } from '#components/molecules/Button';
import { Screen } from '#components/templates/Screen';
import { authTestIDs } from '#features/auth/testIDs';
import { useTranslation, type TranslationKey } from '#i18n';
import { useDeviceUploadStep, type Stall } from '../hooks/useDeviceUploadStep';

const STALLED: Record<Stall, TranslationKey<'auth'>> = {
  offline: 'deviceUpload.waiting',
  stuck: 'deviceUpload.stuck',
  stopped: 'deviceUpload.stopped',
};

/**
 * The phone's own data on its way to the account signed in. It has no way
 * past, and a way back before anything is sent or while adding isn't moving:
 * signed out part-way, a later upload may come in as a second home.
 */
export const DeviceUploadScreen = () => {
  const { t } = useTranslation('auth');
  const step = useDeviceUploadStep();

  if (step.stage === 'asking') {
    return (
      <Screen
        testID={authTestIDs.deviceUploadScreen}
        scroll="scroll"
        footer={
          <View style={styles.footer}>
            <Button
              title={t('deviceUpload.add')}
              onPress={step.add}
              disabled={step.ending !== null}
              fullWidth
              testID={authTestIDs.deviceUploadAddButton}
            />
            <Button
              title={t('deviceUpload.leave')}
              onPress={step.leave}
              loading={step.ending === 'leave'}
              disabled={step.ending !== null}
              variant="secondary"
              fullWidth
              testID={authTestIDs.deviceUploadLeaveButton}
            />
            <Button
              title={t('deviceUpload.signOut')}
              onPress={step.signOut}
              loading={step.ending === 'signOut'}
              disabled={step.ending !== null}
              variant="ghost"
              fullWidth
              testID={authTestIDs.deviceUploadSignOutButton}
            />
          </View>
        }
      >
        <View style={styles.message}>
          <Icon name="phone-portrait-outline" size="2xl" tone="primary" />
          <Text role="title" accessibilityRole="header" align="center">
            {t('deviceUpload.askTitle', { email: step.email })}
          </Text>
          <Text role="body" tone="secondary" align="center">
            {t('deviceUpload.askBody')}
          </Text>
          <Text role="body" tone="secondary" align="center">
            {t('deviceUpload.askOther')}
          </Text>
        </View>
      </Screen>
    );
  }

  if (step.stage === 'sent') {
    const allAdded = step.notAdded.length === 0;
    return (
      <Screen
        testID={authTestIDs.deviceUploadScreen}
        scroll="scroll"
        footer={
          <Button
            title={t('labels.done')}
            onPress={step.finish}
            loading={step.ending === 'finish'}
            fullWidth
            testID={authTestIDs.deviceUploadDoneButton}
          />
        }
      >
        <View style={styles.message}>
          <Icon
            name={allAdded ? 'checkmark-circle' : 'alert-circle-outline'}
            size="2xl"
            tone={allAdded ? 'success' : 'warning'}
          />
          <Text role="title" accessibilityRole="header" align="center">
            {allAdded
              ? t('deviceUpload.doneTitle')
              : t('deviceUpload.notAddedTitle')}
          </Text>
          <Text role="body" tone="secondary" align="center">
            {allAdded
              ? t('deviceUpload.doneBody')
              : t('deviceUpload.notAddedBody')}
          </Text>
        </View>
        {allAdded ? null : (
          <View style={styles.notAdded}>
            {step.notAdded.map(row => (
              <View key={row.key} style={styles.notAddedRow}>
                {row.name ? (
                  <>
                    <Text role="footnote" tone="secondary">
                      {row.kind}
                    </Text>
                    <Text role="body">{row.name}</Text>
                  </>
                ) : (
                  <Text role="body">{row.kind}</Text>
                )}
                {row.isPartial ? (
                  <Text role="footnote" tone="secondary">
                    {t('deviceUpload.detailsNotAdded')}
                  </Text>
                ) : null}
              </View>
            ))}
          </View>
        )}
      </Screen>
    );
  }

  const { progress, stall } = step;
  const progressLabel = progress
    ? t('deviceUpload.progress', {
        answered: progress.answered,
        total: progress.total,
      })
    : '';
  return (
    <Screen
      testID={authTestIDs.deviceUploadScreen}
      scroll="scroll"
      footer={
        stall ? (
          <View style={styles.footer}>
            {stall === 'stopped' ? (
              <Button
                title={t('labels.tryAgain')}
                onPress={step.tryAgain}
                fullWidth
                testID={authTestIDs.deviceUploadTryAgainButton}
              />
            ) : null}
            <Button
              title={t('deviceUpload.signOut')}
              onPress={step.signOut}
              loading={step.ending === 'signOut'}
              variant="secondary"
              fullWidth
              testID={authTestIDs.deviceUploadSignOutButton}
            />
          </View>
        ) : undefined
      }
    >
      <View style={styles.message}>
        <Icon
          name={stall ? 'cloud-offline-outline' : 'cloud-upload-outline'}
          size="2xl"
          tone={stall ? 'warning' : 'primary'}
        />
        <Text role="title" accessibilityRole="header" align="center">
          {stall
            ? t('deviceUpload.stalledTitle')
            : t('deviceUpload.sendingTitle')}
        </Text>
        <Text role="body" tone="secondary" align="center">
          {stall ? t(STALLED[stall]) : t('deviceUpload.sendingBody')}
        </Text>
        {stall ? (
          <Text role="body" tone="secondary" align="center">
            {t('deviceUpload.signOutKeeps')}
          </Text>
        ) : null}
        <View style={styles.progress} testID={authTestIDs.deviceUploadProgress}>
          <ProgressBar
            value={
              progress && progress.total > 0
                ? progress.answered / progress.total
                : 0
            }
            style={styles.progressBar}
            accessibilityLabel={progressLabel}
          />
          <Text role="caption" tone="secondary">
            {progressLabel}
          </Text>
        </View>
      </View>
    </Screen>
  );
};

const styles = StyleSheet.create(theme => ({
  message: {
    alignItems: 'center',
    gap: theme.spacing.md,
    paddingTop: theme.spacing.xl,
  },
  footer: {
    gap: theme.spacing.md,
  },
  progress: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
  },
  progressBar: {
    flex: 1,
  },
  notAdded: {
    gap: theme.spacing.sm,
  },
  notAddedRow: {
    gap: theme.spacing.xs,
  },
}));
