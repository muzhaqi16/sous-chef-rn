import React, { useLayoutEffect } from 'react';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { Pressable } from '#components/atoms/themedComponents';
import { Text } from '#components/atoms/Text';
import { ExpandChevron } from '#components/atoms/ExpandChevron';
import { BarActions, type BarAction } from '#components/molecules/BarActions';
import { OfflineStatusPill } from '#components/molecules/OfflineStatusPill';
import type { TitleSwitch } from '#components/molecules/TabScreenHeader';
import { useHeaderOverflow } from '#components/organisms/HeaderActionMenu';
import { kitTestIDs } from '#components/testIDs';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useOfflineStatus } from '#hooks/ui/useOfflineStatus';
import type { ScreenHeaderConfig } from './Screen';

const SwitchableTitle: React.FC<{ title: string; switchable: TitleSwitch }> = ({
  title,
  switchable,
}) => (
  <Pressable
    onPress={switchable.onPress}
    accessibilityRole="button"
    testID={kitTestIDs.headerTitleButton}
    style={styles.switchable}
  >
    <Text role="heading" numberOfLines={1} style={styles.switchableText}>
      {title}
    </Text>
    <ExpandChevron expanded={switchable.open ?? false} tone="textPrimary" />
  </Pressable>
);

/**
 * A standard header handed to the platform's bar, on a route whose navigator
 * shows one; it draws nothing itself. The platform's back button pops the
 * screen; `back` runs only where there is nothing to pop to, a deep link
 * opened alone, which the platform gives none.
 */
export const NativeHeader: React.FC<{ header: ScreenHeaderConfig }> = ({
  header,
}) => {
  const { setHeaderOptions, navigation } = useAppNavigation();
  const { t } = useTranslation();
  const { offline } = useOfflineStatus();
  const actions = useHeaderOverflow(header.actions ?? []);
  const { close, back, switchable } = header;
  const title = header.title ?? '';

  useLayoutEffect(() => {
    const leading: BarAction | undefined = close
      ? {
          icon: 'close',
          accessibilityLabel: t('labels.close'),
          onPress: close,
          testID: kitTestIDs.headerCloseButton,
        }
      : back && !navigation.canGoBack()
      ? {
          icon: 'chevron-back',
          accessibilityLabel: t('labels.goBack'),
          onPress: back,
          testID: kitTestIDs.headerBackButton,
        }
      : undefined;
    setHeaderOptions({
      title,
      headerTitle: switchable
        ? () => <SwitchableTitle title={title} switchable={switchable} />
        : undefined,
      // An empty custom view would still draw iOS's glass capsule.
      headerRight:
        offline || actions.length > 0
          ? () => (
              <BarActions leading={<OfflineStatusPill />} actions={actions} />
            )
          : undefined,
      headerBackVisible: !close,
      headerLeft: leading
        ? () => <BarActions actions={[leading]} />
        : undefined,
    });
  }, [
    setHeaderOptions,
    navigation,
    title,
    switchable,
    offline,
    actions,
    close,
    back,
    t,
  ]);

  return null;
};

const styles = StyleSheet.create(theme => ({
  switchable: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
  },
  // Shrinks before the chevron, so a long title ellipsizes beside it.
  switchableText: {
    flexShrink: 1,
  },
}));
