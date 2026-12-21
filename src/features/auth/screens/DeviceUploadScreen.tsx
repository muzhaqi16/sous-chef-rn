import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Icon } from '#components/atoms/Icon';
import { ProgressBar } from '#components/atoms/ProgressBar';
import { Text } from '#components/atoms/Text';
import { Button } from '#components/molecules/Button';
import { Screen } from '#components/templates/Screen';
import { authTestIDs } from '#features/auth/testIDs';
import { useTranslation } from '#i18n';
import { useDeviceUploadStep } from '../hooks/useDeviceUploadStep';

/**
 * The phone's own data on its way to the account signed in. It has no way
 * past: until the account holds the rows, they are no one's but the phone's.
 */
export const DeviceUploadScreen = () => {
  const { t } = useTranslation();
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
              fullWidth
              testID={authTestIDs.deviceUploadAddButton}
            />
            <Button
              title={t('deviceUpload.leave')}
              onPress={step.leave}
              loading={step.isFinishing}
              variant="secondary"
              fullWidth
              testID={authTestIDs.deviceUploadLeaveButton}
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
            loading={step.isFinishing}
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
              </View>
            ))}
          </View>
        )}
      </Screen>
    );
  }

  const progress = step.progress;
  const progressLabel = progress
    ? t('deviceUpload.progress', {
        answered: progress.answered,
        total: progress.total,
      })
    : '';
  return (
    <Screen testID={authTestIDs.deviceUploadScreen} scroll="scroll">
      <View style={styles.message}>
        <Icon name="cloud-upload-outline" size="2xl" tone="primary" />
        <Text role="title" accessibilityRole="header" align="center">
          {t('deviceUpload.sendingTitle')}
        </Text>
        <Text role="body" tone="secondary" align="center">
          {progress?.waiting
            ? t('deviceUpload.waiting')
            : t('deviceUpload.sendingBody')}
        </Text>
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
