import React, { useEffect, useRef } from 'react';
import { AccessibilityInfo, View, type ViewInstance } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Dialog, DialogBody, DialogFooter } from '#components/templates/Dialog';
import { Button } from '#components/molecules/Button';
import { Link } from '#components/atoms/Link';
import { Text } from '#components/atoms/Text';
import { useUsageConsent } from '#features/profile/hooks/useUsageConsent';
import { profileTestIDs } from '#features/profile/testIDs';
import { useTranslation } from '#i18n';
import { getWebAppUrl } from '#utils/environment';

// Android back is no answer, so the question stands.
const stayOpen = () => undefined;

/**
 * Asks, where the law needs a yes first, whether usage data may name this
 * device. It stands over `children` until answered, signed in or out, and the
 * two answers weigh the same.
 */
export const UsageConsentPrompt: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { t } = useTranslation('profile');
  const { needsAnswer, setUsageConsent } = useUsageConsent();
  const titleRef = useRef<ViewInstance>(null);

  // What it covers is hidden from screen readers, so focus moves to it.
  useEffect(() => {
    const title = titleRef.current;
    if (needsAnswer && title) {
      AccessibilityInfo.sendAccessibilityEvent(title, 'focus');
    }
  }, [needsAnswer]);

  return (
    <>
      <View
        style={styles.app}
        importantForAccessibility={needsAnswer ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={needsAnswer}
      >
        {children}
      </View>
      <Dialog inTree visible={needsAnswer} onRequestClose={stayOpen}>
        <DialogBody>
          <View ref={titleRef} accessible accessibilityRole="header">
            <Text role="heading">{t('usageConsent.title')}</Text>
          </View>
          <Text role="body" tone="secondary">
            {t('usageConsent.message')}
          </Text>
          <Text role="body" tone="secondary">
            {t('usageConsent.changeLater')}
          </Text>
          <Link
            href={getWebAppUrl('/privacy-policy/')}
            testID={profileTestIDs.usageConsentPrivacyLink}
          >
            {t('usageConsent.privacyLink')}
          </Link>
        </DialogBody>
        <DialogFooter>
          <View style={styles.answers}>
            <Button
              variant="secondary"
              fullWidth
              title={t('usageConsent.allow')}
              onPress={() => setUsageConsent(true)}
              testID={profileTestIDs.usageConsentAllow}
            />
            <Button
              variant="secondary"
              fullWidth
              title={t('usageConsent.dontAllow')}
              onPress={() => setUsageConsent(false)}
              testID={profileTestIDs.usageConsentDontAllow}
            />
          </View>
        </DialogFooter>
      </Dialog>
    </>
  );
};

const styles = StyleSheet.create(theme => ({
  app: {
    flex: 1,
  },
  answers: {
    gap: theme.spacing.sm,
  },
}));
